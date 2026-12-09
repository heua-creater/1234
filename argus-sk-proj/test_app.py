import json
import unittest
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

try:
    from streamlit.testing.v1 import AppTest
except ModuleNotFoundError as exc:
    if exc.name != "streamlit":
        raise
    raise unittest.SkipTest("Install the project dependencies to run dashboard integration tests.") from exc


class DashboardTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.alerts = self.root / "alerts.json"
        self.archives = self.root / "archives.json"
        self.alerts.write_text(json.dumps({
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "rule": {"level": 6, "description": "Live fixture only"},
            "agent": {"name": "live-fixture-sk-proj"},
        }) + "\n", encoding="utf-8")
        import runtime

        self.enterContext(patch.multiple(runtime,
                                        STATE=self.root,
                                        DEMO=self.root / "demo-sk-proj"))
        self.enterContext(patch.dict("os.environ", {
            "ARGUS_ALERTS_PATH": str(self.alerts),
            "ARGUS_ARCHIVES_PATH": str(self.archives),
            "ARGUS_PROTECTED_IPS": "",
        }))
        self.app = AppTest.from_file(str(Path(__file__).with_name("app.py")))

    def run_app(self):
        self.app.run()
        self.assertFalse(self.app.exception)

    def widget(self, group, label):
        return next(widget for widget in getattr(self.app, group) if widget.label == label)

    def test_demo_search_and_live_data_are_isolated(self):
        self.run_app()
        self.assertEqual(self.widget("metric", "필터 결과").value, "24")
        self.widget("text_input", "IP·사용자·이벤트 검색").set_value("192.168.100.134")
        self.run_app()
        self.assertEqual(self.widget("metric", "필터 결과").value, "15")
        self.widget("radio", "데이터 환경").set_value("live")
        self.run_app()
        self.assertEqual(self.widget("metric", "필터 결과").value, "1")
        self.assertTrue(self.app.dataframe[0].value["이벤트"].str.contains("Live fixture only").all())
        self.assertEqual(self.widget("metric", "수집 파일").value, "1 / 2")

    def test_demo_policy_request_approval_and_verification(self):
        from runtime import database

        self.run_app()
        event = database("demo").events()[0]
        self.widget("selectbox", "조사할 이벤트").set_value(f"{event['source']}:{event['fingerprint']}")
        self.run_app()
        self.widget("button", "모의 대응 검토 요청").click()
        self.run_app()
        self.assertEqual(self.app.success[0].value, "승인 대기")
        self.widget("selectbox", "검토할 요청").select_index(0)
        self.run_app()
        self.widget("text_input", "승인자 이름").set_value("Review Operator")
        self.widget("button", "모의 승인").click()
        self.run_app()
        self.widget("button", "정책·만료 재검증").click()
        self.run_app()
        self.assertTrue(any(message.value == "모의 검증 완료" for message in self.app.info))


if __name__ == "__main__":
    unittest.main()
