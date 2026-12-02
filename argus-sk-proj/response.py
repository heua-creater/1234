"""Local response simulations and explicitly requested aggregate integrations."""

import ipaddress
import json
import os
import sqlite3
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from time import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

DEFAULT_PROTECTED = (
    "127.0.0.0/8", "::1/128", "169.254.0.0/16", "fe80::/10",
    "192.168.100.1", "192.168.100.2", "192.168.100.128",
    "192.168.100.130", "192.168.100.150",
)
SEVERITIES = ("DEBUG", "INFO", "NOTICE", "WARNING", "ERROR", "CRITICAL", "ALERT", "EMERGENCY")


def score_is_valid(value):
    return type(value) is int and 0 <= value <= 100


def normalized_ip(value):
    if not isinstance(value, str) or "%" in value:
        raise ValueError("유효한 출발지 IP가 필요합니다.")
    try:
        address = ipaddress.ip_address(value)
    except ValueError:
        raise ValueError("유효한 출발지 IP가 필요합니다.") from None
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped:
        address = address.ipv4_mapped
    return address


@dataclass(frozen=True)
class Policy:
    min_score: int = 70
    ttl_seconds: int = 900
    protected: tuple[str, ...] = ()

    def __post_init__(self):
        if not score_is_valid(self.min_score) or self.min_score == 0:
            raise ValueError("정책 최소 점수는 1~100 사이여야 합니다.")
        if type(self.ttl_seconds) is not int or not 1 <= self.ttl_seconds <= 86400:
            raise ValueError("정책 만료 시간은 1~86400초 사이여야 합니다.")
        try:
            networks = tuple(
                ipaddress.ip_network(value) for value in (*DEFAULT_PROTECTED, *self.protected)
            )
        except ValueError:
            raise ValueError("보호 주소는 IP 또는 CIDR로 입력하세요.") from None
        object.__setattr__(self, "_protected_networks", networks)

    def check(self, src_ip, score, source):
        if source != "alerts":
            raise ValueError("alerts 이벤트만 대응 모의 검토 대상으로 삼습니다.")
        if not score_is_valid(score) or score < self.min_score:
            raise ValueError(f"위험 점수가 대응 검토 기준({self.min_score}점) 미만입니다.")
        address = normalized_ip(src_ip)
        if (
            address.is_unspecified or address.is_loopback or address.is_link_local
            or address.is_multicast or address.is_reserved
            or address == ipaddress.ip_address("255.255.255.255")
            or any(address in network for network in self._protected_networks)
        ):
            raise ValueError("보호 대상 또는 응답 대상에서 제외된 주소입니다.")
        return str(address)


class ResponseStore:
    """Persist simulation proposals, local reviewer decisions, and policy checks."""

    def __init__(self, path, policy=None):
        self.path = path
        self.policy = policy or Policy()
        with self._transaction() as db:
            db.execute(
                """CREATE TABLE IF NOT EXISTS response_actions (
                    id INTEGER PRIMARY KEY, fingerprint TEXT NOT NULL UNIQUE,
                    src_ip TEXT NOT NULL, score INTEGER NOT NULL, source TEXT NOT NULL,
                    status TEXT NOT NULL, reviewer TEXT, created_at REAL NOT NULL,
                    expires_at REAL NOT NULL, approved_at REAL, verified_at REAL,
                    note TEXT
                )"""
            )

    @contextmanager
    def _transaction(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            with db:
                db.execute("BEGIN IMMEDIATE")
                yield db
        finally:
            db.close()

    @staticmethod
    def _expired(db, now):
        db.execute(
            """UPDATE response_actions SET status = 'expired'
               WHERE expires_at <= ? AND status IN ('pending', 'approved', 'verified')""",
            (now,),
        )

    @staticmethod
    def _public(row):
        action = dict(row)
        for field in ("created_at", "expires_at", "approved_at", "verified_at"):
            if action[field] is not None:
                action[field] = datetime.fromtimestamp(action[field], timezone.utc).isoformat(
                    timespec="seconds"
                )
        action["mode"] = "dry_run"
        return action

    def propose(self, event):
        fingerprint = event.get("fingerprint")
        if not isinstance(fingerprint, str) or not 1 <= len(fingerprint) <= 256:
            raise ValueError("수집된 이벤트를 선택하세요.")
        score, source = event.get("score"), event.get("source")
        address = self.policy.check(event.get("src_ip"), score, source)
        with self._transaction() as db:
            now = time()
            self._expired(db, now)
            db.execute(
                """INSERT INTO response_actions
                   (fingerprint, src_ip, score, source, status, created_at, expires_at)
                   VALUES (?, ?, ?, ?, 'pending', ?, ?)
                   ON CONFLICT(fingerprint) DO NOTHING""",
                (fingerprint, address, score, source, now, now + self.policy.ttl_seconds),
            )
            row = db.execute(
                "SELECT * FROM response_actions WHERE fingerprint = ?", (fingerprint,)
            ).fetchone()
        return self._public(row)

    def approve(self, action_id, reviewer):
        reviewer = reviewer.strip() if isinstance(reviewer, str) else ""
        if not 1 <= len(reviewer) <= 80 or not reviewer.isprintable():
            raise ValueError("승인자 이름을 1~80자의 표시 가능한 문자로 입력하세요.")
        return self._advance(action_id, reviewer)

    def verify(self, action_id):
        return self._advance(action_id, None)

    def _advance(self, action_id, reviewer):
        with self._transaction() as db:
            now = time()
            self._expired(db, now)
            row = db.execute("SELECT * FROM response_actions WHERE id = ?", (action_id,)).fetchone()
            if row is None:
                raise ValueError("대응 검토 기록을 찾지 못했습니다.")
            expected = ("approved", "verified") if reviewer is None else ("pending",)
            if row["status"] in expected:
                try:
                    self.policy.check(row["src_ip"], row["score"], row["source"])
                except ValueError as error:
                    db.execute(
                        "UPDATE response_actions SET status = 'policy_denied', note = ? WHERE id = ?",
                        (str(error), action_id),
                    )
                else:
                    if reviewer is None:
                        db.execute(
                            """UPDATE response_actions SET status = 'verified',
                               verified_at = ? WHERE id = ?""",
                            (now, action_id),
                        )
                    else:
                        db.execute(
                            """UPDATE response_actions SET status = 'approved',
                               reviewer = ?, approved_at = ? WHERE id = ?""",
                            (reviewer, now, action_id),
                        )
            row = db.execute("SELECT * FROM response_actions WHERE id = ?", (action_id,)).fetchone()
        return self._public(row)

    def list(self):
        with self._transaction() as db:
            self._expired(db, time())
            rows = db.execute("SELECT * FROM response_actions ORDER BY id DESC LIMIT 200").fetchall()
        return [self._public(row) for row in rows]


def sanitized_summary(events):
    """Build aggregates from closed vocabularies and bounded integers only."""
    severity_counts = dict.fromkeys((*SEVERITIES, "UNKNOWN"), 0)
    source_counts = {"alerts": 0, "archives": 0, "unknown": 0}
    total = high_risk = max_score = 0
    for event in events:
        total += 1
        level, source, score = event.get("level"), event.get("source"), event.get("score")
        severity_counts[level if isinstance(level, str) and level in SEVERITIES else "UNKNOWN"] += 1
        source_counts[source if source in ("alerts", "archives") else "unknown"] += 1
        if score_is_valid(score):
            high_risk += score >= 70
            max_score = max(max_score, score)
    return {
        "events": total,
        "severity_counts": severity_counts,
        "source_counts": source_counts,
        "high_risk_events": high_risk,
        "maximum_score": max_score,
    }


class IntegrationError(RuntimeError):
    """An integration failed without exposing secrets or payload details."""


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _post(url, payload, headers=None, read_response=False):
    try:
        request = Request(
            url, data=json.dumps(payload).encode("utf-8"), method="POST",
            headers={"Content-Type": "application/json", **(headers or {})},
        )
        with build_opener(_NoRedirect()).open(request, timeout=10) as response:
            if read_response:
                return json.loads(response.read(128 * 1024))
    except HTTPError as error:
        error.close()
        raise IntegrationError(f"연동 서버가 HTTP {error.code} 응답을 보냈습니다.") from None
    except (URLError, OSError, ValueError):
        raise IntegrationError("연동 요청 또는 응답 처리에 실패했습니다.") from None
    return None


def analyze_with_claude(events):
    key = os.getenv("ANTHROPIC_API_KEY")
    model = os.getenv("ARGUS_CLAUDE_MODEL")
    if not key or not model:
        raise IntegrationError("ANTHROPIC_API_KEY와 ARGUS_CLAUDE_MODEL을 설정하세요.")
    summary = sanitized_summary(events)
    if not summary["events"]:
        raise IntegrationError("분석할 이벤트가 없습니다.")
    result = _post(
        "https://api.anthropic.com/v1/messages",
        {
            "model": model, "max_tokens": 400,
            "system": (
                "보안관제 집계 수치를 한국어로 분석하세요. 집계에서 확인되는 내용과 "
                "추가로 살펴볼 점을 구분하세요. 도구 호출, 명령어, 대응 실행은 제외하세요."
            ),
            "messages": [{"role": "user", "content": json.dumps(summary)}],
        },
        {"x-api-key": key, "anthropic-version": "2023-06-01"},
        read_response=True,
    )
    blocks = result.get("content") if isinstance(result, dict) else None
    if not isinstance(blocks, list):
        raise IntegrationError("Claude 분석 응답을 읽을 수 없습니다.")
    text = "\n".join(
        block["text"] for block in blocks
        if isinstance(block, dict) and block.get("type") == "text"
        and isinstance(block.get("text"), str)
    ).strip()
    if not text:
        raise IntegrationError("Claude가 표시할 분석 문장을 반환하지 않았습니다.")
    return text


def notify_shuffle(events):
    url = os.getenv("ARGUS_SHUFFLE_WEBHOOK", "")
    try:
        target = urlsplit(url)
        valid = (
            target.scheme == "https" and target.hostname and target.username is None
            and target.password is None and not target.fragment
        )
    except ValueError:
        valid = False
    if not valid:
        raise IntegrationError("ARGUS_SHUFFLE_WEBHOOK에 HTTPS 알림 웹훅을 설정하세요.")
    summary = sanitized_summary(events)
    if not summary["events"]:
        raise IntegrationError("알림에 포함할 이벤트가 없습니다.")
    authorization = os.getenv("ARGUS_SHUFFLE_AUTHORIZATION")
    headers = {"Authorization": authorization} if authorization else {}
    _post(
        url,
        {"kind": "argus_summary", "mode": "dry_run", "summary": summary},
        headers,
    )
