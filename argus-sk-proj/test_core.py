import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import core
from core import Database, LEVELS, parse_event


def payload(index, level=6):
    now = datetime(2026, 1, 1, tzinfo=timezone.utc) + timedelta(seconds=index)
    return {
        "id": str(index),
        "timestamp": now.isoformat(),
        "agent": {"name": "rocky-linux-sk-proj"},
        "rule": {"level": level, "id": "5710", "description": "Synthetic test event"},
        "data": {"srcip": "192.0.2.42", "dstuser": "sample"},
    }


def line(index, level=6):
    return (json.dumps(payload(index, level)) + "\n").encode("utf-8")


class CollectorTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "alerts.json"
        self.db = Database(Path(directory.name) / "sample.sqlite3")

    def test_levels_and_missing_rule(self):
        for index, level in enumerate((0, 1, 3, 5, 7, 10, 12, 15)):
            self.assertEqual(parse_event(payload(index, level), "alerts")["level"], LEVELS[index])
        event = parse_event({"timestamp": "2026-01-01T09:00:00.000+0900"}, "archives")
        self.assertEqual(event["timestamp"], "2026-01-01T00:00:00+00:00")
        self.assertEqual((event["level"], event["score"]), ("INFO", 0))

    def test_persisted_cursor_defers_incomplete_lines(self):
        pending = line(2)
        self.path.write_bytes(line(1) + b"invalid\n" + pending[:15])
        result = self.db.collect("alerts", self.path)
        self.assertEqual((result["added"], result["skipped"], result["backlog"]), (1, 1, 15))
        with self.path.open("ab") as stream:
            stream.write(pending[15:])
        reopened = Database(self.db.path)
        self.assertEqual(reopened.collect("alerts", self.path)["added"], 1)
        self.assertEqual(reopened.collect("alerts", self.path)["added"], 0)

    def test_truncate_and_rotation_with_replayed_event(self):
        self.path.write_bytes(line(1) + line(2))
        self.db.collect("alerts", self.path)
        self.path.write_bytes(line(1))
        result = self.db.collect("alerts", self.path)
        self.assertEqual((result["rotated"], result["added"]), (1, 0))
        self.path.rename(self.path.with_suffix(".old"))
        self.path.write_bytes(line(3))
        result = self.db.collect("alerts", self.path)
        self.assertEqual((result["rotated"], result["added"]), (1, 1))

    def test_skip_oversized_line_across_batches(self):
        self.path.write_bytes(b"x" * 1000 + b"\n" + line(1))
        with patch.object(core, "MAX_LINE", 512):
            self.assertEqual(self.db.collect("alerts", self.path, limit=1)["skipped"], 1)
            result = self.db.collect("alerts", self.path)
        self.assertEqual((result["skipped"], result["added"]), (0, 1))

    def test_missing_status_and_correlation_across_streams(self):
        self.assertEqual(self.db.collect("alerts", self.path)["status"], "missing")
        self.path.write_bytes(line(1))
        self.db.collect("alerts", self.path)
        self.db.collect("archives", self.path)
        with self.path.open("ab") as stream:
            stream.write(line(2) + line(3, 15))
        self.db.collect("alerts", self.path)
        event3, event2, *_ = self.db.events()
        self.assertEqual(event2["score"], 36)
        self.assertEqual(event3["score"], 100)
        self.assertTrue(event3["reasons"][-1].endswith("+10"))


if __name__ == "__main__":
    unittest.main()
