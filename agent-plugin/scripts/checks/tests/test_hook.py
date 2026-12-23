import io
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import hook

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "relay" / "tests"))

from fake_hook_app import FakeHookApp  # noqa: E402

TEST_DEADLINE_SECONDS = 0.5
DEADLINE_MARGIN_SECONDS = 0.4


def hook_input(tool_name="Bash", **fields):
    return {"session_id": "session-1", "cwd": "/w/sub", "hook_event_name": "PreToolUse", "tool_name": tool_name,
            "tool_input": {"command": "npm test"}, "tool_use_id": "toolu_1", **fields}


def without(field):
    return {key: value for key, value in hook_input().items() if key != field}


class MainTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dir = Path(folder.name)
        self.env = {"WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir), "WIGLEY_SESSION_ROW": "row-7"}

    def start_app(self, mode: str, answer: dict | None = None) -> FakeHookApp:
        channel = str(self.dir / "app.sock")
        app = FakeHookApp(channel, mode, answer)
        self.addCleanup(app.stop)
        self.write_endpoint(channel)
        return app

    def write_endpoint(self, channel: str) -> None:
        endpoint = {"protocol": 1, "channel": channel, "launch": {"command": ["npm", "start"], "cwd": "/app"}}
        (self.dir / "endpoint.json").write_text(json.dumps(endpoint), encoding="utf-8")

    def run_main(self, stdin_text: str, env: dict) -> tuple[int, str]:
        with mock.patch("sys.stdout", io.StringIO()) as stdout, mock.patch("sys.stderr", io.StringIO()):
            code = hook.main(io.StringIO(stdin_text), env)
        return code, stdout.getvalue()

    def test_a_bash_call_sends_its_id_and_folder(self):
        app = self.start_app("answer", {"ok": True, "reply": {"text": "ignored"}})
        self.assertEqual(self.run_main(json.dumps(hook_input()), self.env), (0, ""))
        hello, request = app.next_received()
        self.assertEqual((hello["protocol"], hello["hook"], hello["row_id"], hello["session_id"]),
                         (2, "checks.bashCall", "row-7", "session-1"))
        self.assertEqual(request, {"toolUseId": "toolu_1", "cwd": "/w/sub"})

    def test_sends_nothing(self):
        app = self.start_app("answer", {"ok": True, "reply": {}})
        app_away = {"WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir / "gone")}
        rows = [
            ("another tool", json.dumps(hook_input("Edit")), self.env),
            ("no tool_use_id", json.dumps(without("tool_use_id")), self.env),
            ("tool_use_id not a string", json.dumps(hook_input(tool_use_id=7)), self.env),
            ("empty tool_use_id", json.dumps(hook_input(tool_use_id="")), self.env),
            ("no cwd", json.dumps(without("cwd")), self.env),
            ("cwd not a string", json.dumps(hook_input(cwd=["/w"])), self.env),
            ("empty cwd", json.dumps(hook_input(cwd="")), self.env),
            ("input not an object", json.dumps(["Bash"]), self.env),
            ("stdin not JSON", "not json", self.env),
            ("app away", json.dumps(hook_input()), app_away),
        ]
        for name, stdin_text, env in rows:
            with self.subTest(name):
                self.assertEqual(self.run_main(stdin_text, env), (0, ""))
                self.assertTrue(app.received.empty())

    def test_a_channel_failure_exits_0_and_prints_nothing(self):
        rows = [("nothing listening", None), ("silent", "silent"), ("close", "close")]
        for name, mode in rows:
            with self.subTest(name), mock.patch.object(hook, "HOOK_DEADLINE_SECONDS", TEST_DEADLINE_SECONDS):
                if mode is None:
                    self.write_endpoint(str(self.dir / "none.sock"))
                else:
                    (self.dir / "app.sock").unlink(missing_ok=True)
                    self.start_app(mode)
                started = time.monotonic()
                self.assertEqual(self.run_main(json.dumps(hook_input()), self.env), (0, ""))
                self.assertLess(time.monotonic() - started, TEST_DEADLINE_SECONDS + DEADLINE_MARGIN_SECONDS)


if __name__ == "__main__":
    unittest.main()
