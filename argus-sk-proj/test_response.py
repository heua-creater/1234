import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import response


EVENT = {
    "fingerprint": "secret-fingerprint",
    "source": "alerts",
    "src_ip": "192.168.100.134",
    "level": "ALERT",
    "score": 94,
    "user": "sensitive-user",
    "host": "sensitive-host",
    "message": "do not send this raw message",
}


class PolicyTests(unittest.TestCase):
    def setUp(self):
        storage = tempfile.TemporaryDirectory()
        self.addCleanup(storage.cleanup)
        self.db = Path(storage.name) / "response.sqlite3"
        self.store = response.ResponseStore(self.db, response.Policy(ttl_seconds=20))

    def test_review_requires_approval_and_duplicate_proposal_preserves_identity(self):
        with patch("response.time", return_value=100):
            pending = self.store.propose(EVENT)
            action_id = pending["id"]
            self.assertEqual(self.store.verify(action_id)["status"], "pending")
            approved = self.store.approve(action_id, " 실습 담당자 ")
            self.assertEqual(approved["reviewer"], "실습 담당자")
            self.assertEqual(approved["status"], "approved")
            self.assertEqual(self.store.approve(action_id, "다른 사람"), approved)
            verified = self.store.verify(action_id)
            self.assertEqual(verified["status"], "verified")
            self.assertEqual(verified["mode"], "dry_run")
            self.assertEqual(self.store.propose(EVENT), verified)
        with patch("response.time", return_value=120):
            expired = self.store.list()[0]
            self.assertEqual(expired["status"], "expired")
            self.assertEqual(self.store.verify(action_id), expired)

    def test_policy_blocks_protected_ips_low_scores_and_archive_events(self):
        variants = [
            {"src_ip": "192.168.100.150"}, {"src_ip": "::ffff:192.168.100.150"},
            {"src_ip": "127.24.1.1"}, {"src_ip": "224.1.2.3"},
            {"src_ip": "invalid"}, {"src_ip": "255.255.255.255"},
            {"score": 69}, {"source": "archives"},
        ]
        for variant in variants:
            with self.subTest(variant=variant):
                with self.assertRaises(ValueError):
                    self.store.propose({**EVENT, **variant})
        self.assertEqual(self.store.list(), [])

    def test_policy_rechecked_after_approval(self):
        action_id = self.store.propose(EVENT)["id"]
        self.assertEqual(self.store.approve(action_id, "analyst")["status"], "approved")
        stricter = response.ResponseStore(
            self.db, response.Policy(protected=("192.168.100.128/25",))
        )
        self.assertEqual(stricter.verify(action_id)["status"], "policy_denied")


class IntegrationTests(unittest.TestCase):
    def test_aggregate_drops_free_text_and_only_keeps_expected_values(self):
        summary = response.sanitized_summary(
            [EVENT, {**EVENT, "source": "secret", "level": "secret", "score": "secret"}]
        )
        self.assertEqual(summary["events"], 2)
        self.assertEqual(summary["severity_counts"]["ALERT"], 1)
        self.assertEqual(summary["severity_counts"]["UNKNOWN"], 1)
        self.assertEqual(summary["source_counts"]["unknown"], 1)
        self.assertEqual(summary["high_risk_events"], 1)
        self.assertEqual(summary["maximum_score"], 94)
        serialized = json.dumps(summary)
        for sensitive in (EVENT["src_ip"], EVENT["fingerprint"], EVENT["user"], EVENT["host"],
                          EVENT["message"], "secret"):
            self.assertNotIn(sensitive, serialized)

    @patch("response._post")
    def test_claude_analysis_and_shuffle_notification_use_aggregates(self, send):
        env = {
            "ANTHROPIC_API_KEY": "test",
            "ARGUS_CLAUDE_MODEL": "example",
            "ARGUS_SHUFFLE_WEBHOOK": "https://example.com/notify",
        }
        with patch.dict(os.environ, env, clear=True):
            send.return_value = {"content": [{"type": "text", "text": "분석 결과"}]}
            self.assertEqual(response.analyze_with_claude([EVENT]), "분석 결과")
            claude_payload = send.call_args.args[1]
            self.assertNotIn("tools", claude_payload)
            self.assertNotIn(EVENT["src_ip"], json.dumps(claude_payload))
            response.notify_shuffle([EVENT])
            shuffle_payload = send.call_args.args[1]
            self.assertEqual(shuffle_payload["mode"], "dry_run")
            self.assertNotIn(EVENT["src_ip"], json.dumps(shuffle_payload))

    @patch("response._post")
    def test_disabled_connectors_do_not_send(self, send):
        with patch.dict(os.environ, {"ARGUS_SHUFFLE_WEBHOOK": "http://example.com"}, clear=True):
            with self.assertRaises(response.IntegrationError):
                response.notify_shuffle([EVENT])
            with self.assertRaises(response.IntegrationError):
                response.analyze_with_claude([EVENT])
        send.assert_not_called()


if __name__ == "__main__":
    unittest.main()
