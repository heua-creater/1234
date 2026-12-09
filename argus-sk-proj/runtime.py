"""Project paths and a standalone live collector entry point."""
import argparse
import os
import time
from pathlib import Path

from core import Database
from demo import append_demo


ROOT = Path(__file__).resolve().parent
STATE = Path(os.environ.get("ARGUS_STATE_DIR", ROOT / "state-sk-proj")).resolve()
DEMO = STATE / "demo-sk-proj"


def sources(mode):
    if mode == "demo":
        return {kind: DEMO / f"{kind}.json" for kind in ("alerts", "archives")}
    return {
        "alerts": Path(os.environ.get("ARGUS_ALERTS_PATH", "/var/ossec/logs/alerts/alerts.json")),
        "archives": Path(os.environ.get("ARGUS_ARCHIVES_PATH", "/var/ossec/logs/archives/archives.json")),
    }


def database(mode):
    STATE.mkdir(mode=0o700, parents=True, exist_ok=True)
    if mode == "demo" and not (DEMO / "alerts.json").exists():
        append_demo(DEMO, 24)
    return Database(STATE / f"{mode}.sqlite3")


def collect(db, mode):
    return [db.collect(kind, path) for kind, path in sources(mode).items()]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="ARGUS JSONL collector")
    parser.add_argument("--mode", choices=["demo", "live"], default="demo")
    parser.add_argument("--watch", action="store_true")
    args = parser.parse_args()
    connection = database(args.mode)
    while True:
        for result in collect(connection, args.mode):
            print(result, flush=True)
        if not args.watch:
            break
        time.sleep(3)
