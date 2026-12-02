"""Read Wazuh JSON line files into SQLite without changing their contents."""

import hashlib
import ipaddress
import json
import os
import sqlite3
import stat
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path


LEVELS = ("DEBUG", "INFO", "NOTICE", "WARNING", "ERROR", "CRITICAL", "ALERT", "EMERGENCY")
LEVEL_THRESHOLDS = (0, 1, 3, 5, 7, 10, 12, 15)
SOURCES = ("alerts", "archives")
MAX_LINE = 1024 * 1024
ANCHOR_SIZE = 128


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _object(value):
    return value if isinstance(value, dict) else {}


def _string(*values, maximum=250):
    for value in values:
        if isinstance(value, (str, int)) and not isinstance(value, bool):
            value = str(value).strip()
            if value:
                return value[:maximum].encode("utf-8", errors="replace").decode("utf-8")
    return ""


def _timestamp(value):
    if not isinstance(value, str):
        raise ValueError("Missing event timestamp")
    timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if timestamp.tzinfo is None:
        timestamp = timestamp.replace(tzinfo=timezone.utc)
    return timestamp.astimezone(timezone.utc)


def _ip(value):
    try:
        return str(ipaddress.ip_address(value))
    except ValueError:
        return ""


def parse_event(payload, source):
    if not isinstance(payload, dict) or source not in SOURCES:
        raise ValueError("Expected an alerts or archives JSON object")
    stamp = _timestamp(payload.get("timestamp"))
    rule = _object(payload.get("rule"))
    agent = _object(payload.get("agent"))
    predecoder = _object(payload.get("predecoder"))
    data = _object(payload.get("data"))
    win = _object(_object(data.get("win")).get("eventdata"))
    raw_level = rule.get("level")
    if isinstance(raw_level, str) and raw_level.isascii() and raw_level.isdecimal() and len(raw_level) <= 2:
        raw_level = int(raw_level)
    wazuh_level = raw_level if type(raw_level) is int and 0 <= raw_level <= 15 else None
    level = "INFO" if wazuh_level is None else LEVELS[
        max(i for i, minimum in enumerate(LEVEL_THRESHOLDS) if wazuh_level >= minimum)
    ]
    event_id = _string(payload.get("id"))
    host = _string(agent.get("name"), predecoder.get("hostname"), "unknown")
    identity = (
        [event_id, host, _string(agent.get("id")), stamp.isoformat()]
        if event_id else payload
    )
    fingerprint = hashlib.sha256(
        json.dumps(identity, sort_keys=True, ensure_ascii=True).encode()
    ).hexdigest()
    src_ip = _ip(_string(data.get("srcip"), data.get("src_ip"), win.get("ipAddress")))
    user = _string(
        data.get("srcuser"), data.get("dstuser"), data.get("user"), win.get("targetUserName")
    )
    score = 6 * (wazuh_level or 0)
    reasons = [
        f"Wazuh level {wazuh_level}/15: +{score}"
        if wazuh_level is not None else "No valid Wazuh rule level: +0"
    ]
    return {
        "fingerprint": fingerprint,
        "timestamp": stamp.isoformat(),
        "epoch": stamp.timestamp(),
        "source": source,
        "host": host,
        "level": level,
        "wazuh_level": wazuh_level,
        "src_ip": src_ip,
        "user": user,
        "rule_id": _string(rule.get("id")),
        "message": _string(rule.get("description"), payload.get("full_log"), maximum=1500),
        "score": score,
        "reasons": reasons,
    }


SCHEMA = """
CREATE TABLE IF NOT EXISTS events (
    fingerprint TEXT NOT NULL, source TEXT NOT NULL, timestamp TEXT NOT NULL,
    epoch REAL NOT NULL, host TEXT NOT NULL, level TEXT NOT NULL, wazuh_level INTEGER,
    src_ip TEXT NOT NULL, user TEXT NOT NULL, rule_id TEXT NOT NULL,
    message TEXT NOT NULL, score INTEGER NOT NULL, reasons TEXT NOT NULL,
    PRIMARY KEY (source, fingerprint)
);
CREATE INDEX IF NOT EXISTS events_time ON events(epoch);
CREATE INDEX IF NOT EXISTS events_correlation ON events(host, src_ip, epoch);
CREATE TABLE IF NOT EXISTS cursors (
    source TEXT NOT NULL, path TEXT NOT NULL, device TEXT NOT NULL,
    inode TEXT NOT NULL, position INTEGER NOT NULL, anchor BLOB NOT NULL,
    oversize INTEGER NOT NULL, PRIMARY KEY (source, path)
);
CREATE TABLE IF NOT EXISTS statuses (
    source TEXT PRIMARY KEY, path TEXT NOT NULL, status TEXT NOT NULL,
    added INTEGER NOT NULL, skipped INTEGER NOT NULL, last_event TEXT,
    backlog INTEGER NOT NULL, checked_at TEXT NOT NULL, rotated INTEGER NOT NULL
);
"""


class Database:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.transaction() as connection:
            connection.executescript(SCHEMA)

    @contextmanager
    def transaction(self):
        connection = sqlite3.connect(self.path, timeout=15)
        connection.row_factory = sqlite3.Row
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def _insert(self, connection, event):
        if event["src_ip"] and (event["wazuh_level"] or 0) >= 5:
            count = connection.execute(
                """SELECT COUNT(DISTINCT fingerprint) FROM events
                   WHERE host = ? AND src_ip = ? AND epoch BETWEEN ? AND ?
                    AND fingerprint <> ? AND wazuh_level >= 5""",
                (event["host"], event["src_ip"], event["epoch"] - 300,
                 event["epoch"], event["fingerprint"]),
            ).fetchone()[0]
            if count >= 2:
                bonus = min(100 - event["score"], 15)
                event["score"] += bonus
                event["reasons"].append(
                    f"{count} earlier Wazuh level 5+ events from same IP/host in 5 min: +{bonus}"
                )
        fields = {**event, "reasons": json.dumps(event["reasons"])}
        columns = ", ".join(fields)
        values = ", ".join(":" + name for name in fields)
        return connection.execute(
            f"INSERT OR IGNORE INTO events ({columns}) VALUES ({values})", fields
        ).rowcount

    def collect(self, source, path, limit=1000):
        if source not in SOURCES or limit < 1:
            raise ValueError("Invalid collector source or batch limit")
        path = Path(path).absolute()
        result = dict(
            source=source, path=str(path), status="ready", added=0, skipped=0,
            last_event=None, backlog=0, checked_at=utc_now(), rotated=0,
        )
        with self.transaction() as connection:
            connection.execute("BEGIN IMMEDIATE")
            try:
                if not stat.S_ISREG(path.stat().st_mode):
                    raise OSError("Expected a regular file")
                with path.open("rb") as stream:
                    self._read_batch(connection, stream, result, limit)
            except FileNotFoundError:
                result["status"] = "missing"
            except PermissionError:
                result["status"] = "permission_denied"
            except OSError:
                result["status"] = "read_error"
            last = connection.execute(
                "SELECT timestamp FROM events WHERE source = ? ORDER BY epoch DESC LIMIT 1",
                (source,),
            ).fetchone()
            result["last_event"] = last["timestamp"] if last else None
            connection.execute(
                """INSERT OR REPLACE INTO statuses VALUES
                   (:source, :path, :status, :added, :skipped, :last_event,
                    :backlog, :checked_at, :rotated)""",
                result,
            )
        return result

    def _read_batch(self, connection, stream, result, limit):
        info = os.fstat(stream.fileno())
        identity = (str(info.st_dev), str(info.st_ino))
        key = (result["source"], result["path"])
        previous = connection.execute(
            "SELECT * FROM cursors WHERE source = ? AND path = ?", key
        ).fetchone()
        oversize = False
        if previous:
            position = previous["position"]
            stream.seek(max(0, position - ANCHOR_SIZE))
            if (
                identity == (previous["device"], previous["inode"])
                and position <= info.st_size
                and stream.read(min(position, ANCHOR_SIZE)) == previous["anchor"]
            ):
                stream.seek(position)
                oversize = bool(previous["oversize"])
            else:
                stream.seek(0)
                result["rotated"] = 1
        for _ in range(limit):
            start = stream.tell()
            line = stream.readline(MAX_LINE + 1)
            if not line:
                break
            complete = line.endswith(b"\n")
            if oversize or len(line) > MAX_LINE:
                if not oversize:
                    result["skipped"] += 1
                oversize = not complete
                continue
            if not complete:
                stream.seek(start)
                break
            if not line.strip():
                continue
            try:
                event = parse_event(json.loads(line), result["source"])
            except (ValueError, TypeError, OverflowError, RecursionError, UnicodeError):
                result["skipped"] += 1
                continue
            result["added"] += self._insert(connection, event)
        position = stream.tell()
        result["backlog"] = max(0, info.st_size - position)
        stream.seek(max(0, position - ANCHOR_SIZE))
        anchor = stream.read(min(position, ANCHOR_SIZE))
        connection.execute(
            "INSERT OR REPLACE INTO cursors VALUES (?, ?, ?, ?, ?, ?, ?)",
            (*key, *identity, position, anchor, oversize),
        )

    def events(self, limit=5000):
        with self.transaction() as connection:
            rows = connection.execute(
                "SELECT * FROM events ORDER BY epoch DESC, source, fingerprint LIMIT ?",
                (limit,),
            ).fetchall()
        return [{**dict(row), "reasons": json.loads(row["reasons"])} for row in rows]

    def statuses(self):
        with self.transaction() as connection:
            return [
                dict(row) for row in
                connection.execute("SELECT * FROM statuses ORDER BY source")
            ]
