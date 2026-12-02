"""Generate reproducible Wazuh-shaped data inside the demo directory."""
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path


SCENARIOS = [
    ("archives", 0, "ubuntu-client-sk-proj", "", "", "Service heartbeat"),
    ("archives", 2, "ubuntu-master-sk-proj", "", "", "Scheduled inventory"),
    ("alerts", 4, "rocky-linux-sk-proj", "192.168.100.128", "student", "SSH login accepted"),
    ("alerts", 6, "rocky-linux-sk-proj", "192.168.100.134", "demo", "SSH login failed"),
    ("alerts", 8, "rocky-linux-sk-proj", "192.168.100.134", "demo", "Repeated SSH login failures"),
    ("alerts", 10, "rocky-linux-sk-proj", "192.168.100.134", "demo", "Authentication anomaly"),
    ("alerts", 12, "rocky-linux-sk-proj", "192.168.100.134", "demo", "Privileged login anomaly"),
    ("alerts", 15, "rocky-linux-sk-proj", "192.168.100.134", "demo", "Synthetic incident escalation"),
]


def append_demo(directory: Path, count: int = 1) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    paths = {kind: directory / f"{kind}.json" for kind in ("alerts", "archives")}
    for path in paths.values():
        path.touch(exist_ok=True)
    now = datetime.now(timezone.utc)
    for i in range(count):
        index = i % len(SCENARIOS) if count > 1 else now.second % len(SCENARIOS)
        kind, level, host, address, user, message = SCENARIOS[index]
        timestamp = now - timedelta(seconds=(count - i - 1) * 11)
        row = {
            "id": f"demo-{timestamp.timestamp()}",
            "timestamp": timestamp.isoformat(),
            "agent": {"name": host},
            "rule": {"level": level, "id": str(1000 + index), "description": message},
            "data": {"srcip": address, "dstuser": user},
            "full_log": message,
        }
        with paths[kind].open("a", encoding="utf-8") as output:
            output.write(json.dumps(row) + "\n")
