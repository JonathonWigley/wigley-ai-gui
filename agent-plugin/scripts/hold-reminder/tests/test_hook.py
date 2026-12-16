"""hook.py: the block printed for the app's reply, the stops that ask no app, a main that always exits 0, and the
hello and request a fake app receives."""

import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import hook

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "relay" / "tests"))

from fake_hook_app import FakeHookApp  # noqa: E402

TEST_DEADLINE_SECONDS = 0.5
ROW_ENV = {"WIGLEY_SESSION_ROW": "row-7"}
STOP_INPUT = {"session_id": "session-1", "cwd": "/w", "hook_event_name": "Stop", "stop_hook_active": False}
BLOCK = json.dumps({"decision": "block", "reason": "T"}) + "\n"


class MainTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dir = Path(folder.name)
        self.env = {**ROW_ENV, "WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir)}

    def start_app(self, name: str, answer: dict) -> FakeHookApp:
        channel = str(self.dir / f"{name}.sock")
        app = FakeHookApp(channel, "answer", answer)
        self.addCleanup(app.stop)
        endpoint = {"protocol": 1, "channel": channel, "launch": {"command": ["npm", "start"], "cwd": "/app"}}
        (self.dir / "endpoint.json").write_text(json.dumps(endpoint), encoding="utf-8")
        return app

    def run_main(self, hook_input, env: dict) -> tuple[int, str]:
        stdout = io.StringIO()
        with mock.patch("sys.stderr", io.StringIO()), \
                mock.patch.object(hook.hook_client, "HOOK_DEADLINE_SECONDS", TEST_DEADLINE_SECONDS):
            code = hook.main(["stop"], io.StringIO(json.dumps(hook_input)), stdout, env)
        return code, stdout.getvalue()

    def test_stop_output_for_the_app_reply(self):
        rows = [
            ("remind with text", {"ok": True, "reply": {"remind": True, "text": "T"}}, BLOCK),
            ("remind with blank text", {"ok": True, "reply": {"remind": True, "text": "  "}}, ""),
            ("remind with no text", {"ok": True, "reply": {"remind": True}}, ""),
            ("remind not a bool", {"ok": True, "reply": {"remind": "true", "text": "T"}}, ""),
            ("no remind", {"ok": True, "reply": {"remind": False}}, ""),
            ("not ok", {"ok": False}, ""),
        ]
        for index, (name, answer, expected) in enumerate(rows):
            with self.subTest(name):
                app = self.start_app(f"app-{index}", answer)
                self.assertEqual(self.run_main(STOP_INPUT, self.env), (0, expected))
                hello, request = app.next_received()
                self.assertEqual((hello["hook"], hello["row_id"]), ("managers.holdReminder", "row-7"))
                self.assertEqual(request, {"mode": "stop"})

    def test_request_carries_the_last_assistant_text(self):
        rows = [
            ("text", {**STOP_INPUT, "last_assistant_message": "Done."}, {"mode": "stop", "reply": "Done."}),
            ("empty text", {**STOP_INPUT, "last_assistant_message": ""}, {"mode": "stop", "reply": ""}),
            ("not text", {**STOP_INPUT, "last_assistant_message": None}, {"mode": "stop"}),
        ]
        for index, (name, hook_input, expected) in enumerate(rows):
            with self.subTest(name):
                app = self.start_app(f"reply-{index}", {"ok": True, "reply": {"remind": False}})
                self.assertEqual(self.run_main(hook_input, self.env), (0, ""))
                self.assertEqual(app.next_received()[1], expected)

    def test_stops_that_ask_no_app(self):
        app = self.start_app("app", {"ok": True, "reply": {"remind": True, "text": "T"}})
        rows = [
            ("repeated stop", {**STOP_INPUT, "stop_hook_active": True}, self.env),
            ("subagent", {**STOP_INPUT, "agent_id": "agent-1"}, self.env),
            ("no session row", STOP_INPUT, {"WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir)}),
            ("no app endpoint", STOP_INPUT, {**ROW_ENV, "WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir / "gone")}),
        ]
        for name, hook_input, env in rows:
            with self.subTest(name):
                self.assertEqual(self.run_main(hook_input, env), (0, ""))
        self.assertTrue(app.received.empty())

    def test_main_exits_zero(self):
        rows = [("stdin not JSON", "not json"), ("stdin not an object", "[]")]
        for name, stdin_text in rows:
            with self.subTest(name):
                stdout = io.StringIO()
                self.assertEqual(hook.main(["stop"], io.StringIO(stdin_text), stdout, self.env), 0)
                self.assertEqual(stdout.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
