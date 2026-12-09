import csv
import io
import json
import sqlite3
import unittest

from exports import csv_bytes, json_bytes, pdf_bytes


class ExportTests(unittest.TestCase):
    def test_csv_guards_formula_and_preserves_delimiters(self):
        records = [
            {"user": "  =2+2", "message": '로그, "인용"\n두 번째 줄', "score": 20},
            {"user": "\tplain", "message": "＝1", "score": 0, "source": "archives"},
        ]
        payload = csv_bytes(records)
        self.assertTrue(payload.startswith(b"\xef\xbb\xbf"))
        exported = list(csv.DictReader(io.StringIO(payload.decode("utf-8-sig"))))
        self.assertEqual(exported[0]["message"], records[0]["message"])
        self.assertEqual(exported[0]["user"], "'  =2+2")
        self.assertEqual(exported[1]["user"], "'\tplain")
        self.assertEqual(exported[1]["message"], "'＝1")
        self.assertEqual(exported[1]["source"], "archives")

    def test_json_is_utf8_and_preserves_values(self):
        record = {"score": 87, "reasons": ["같은 IP의 반복 경보"], "wazuh_level": None}
        payload = json_bytes(iter([record]))
        self.assertIn("반복".encode("utf-8"), payload)
        self.assertEqual(json.loads(payload), [record])
        self.assertEqual(json_bytes([]), b"[]")

    def test_sqlite_rows_can_be_exported(self):
        connection = sqlite3.connect(":memory:")
        try:
            connection.row_factory = sqlite3.Row
            rows = connection.execute("SELECT 'alerts' AS source, 42 AS score")
            self.assertEqual(json.loads(json_bytes(rows)), [{"source": "alerts", "score": 42}])
        finally:
            connection.close()

    def test_pdf_escapes_log_markup_and_supports_multiple_pages(self):
        event = {
            "timestamp": "2026-12-02T01:02:03+00:00",
            "level": "CRITICAL",
            "source": "alerts",
            "host": "Rocky-Linux-sk-proj",
            "message": '<a href="https://example.invalid">경보</a> & 확인\x00',
            "score": 91,
            "reasons": ["Wazuh 13단계", "반복 경보"],
        }
        payload = pdf_bytes([event] * 50, mode="데모")
        self.assertTrue(payload.startswith(b"%PDF-"))
        self.assertGreater(payload.count(b"/Type /Page\n"), 1)
        self.assertNotIn(b"/URI", payload)
        self.assertTrue(payload.rstrip().endswith(b"%%EOF"))
        self.assertTrue(pdf_bytes([], mode="실제").startswith(b"%PDF-"))


if __name__ == "__main__":
    unittest.main()
