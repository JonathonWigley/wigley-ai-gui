import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import hook

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "relay"))
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "relay" / "tests"))

import hook_client  # noqa: E402
from fake_hook_app import FakeHookApp  # noqa: E402

TEST_DEADLINE_SECONDS = 0.5
TEXT = "Paused 15m 25s: the Mac was asleep. This command ran for 1s."


def hook_input(**fields):
    return {"session_id": "session-1", "cwd": "/w", "hook_event_name": "PostToolUse", "tool_name": "Bash",
            "tool_input": {"command": "npm test"}, "tool_use_id": "toolu_1", "duration_ms": 1200, **fields}


class MainTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dir = Path(folder.name)
        self.env = {"WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir), "WIGLEY_SESSION_ROW": "row-7"}

    def start_app(self, mode: str, answer: dict | None = None) -> FakeHookApp:
        channel = str(self.dir / "app.sock")
        Path(channel).unlink(missing_ok=True)
        app = FakeHookApp(channel, mode, answer)
        self.addCleanup(app.stop)
        self.write_endpoint(channel)
        return app

    def write_endpoint(self, channel: str) -> None:
        endpoint = {"protocol": 1, "channel": channel, "launch": {"command": ["npm", "start"], "cwd": "/app"}}
        (self.dir / "endpoint.json").write_text(json.dumps(endpoint), encoding="utf-8")

    def run_main(self, stdin_text: str, env: dict) -> tuple[int, str]:
        stdout = io.StringIO()
        with mock.patch("sys.stderr", io.StringIO()):
            code = hook.main(io.StringIO(stdin_text), stdout, env)
        return code, stdout.getvalue()

    def test_the_reply_text_comes_out_under_the_event_that_fired(self):
        app = self.start_app("answer", {"ok": True, "reply": {"text": TEXT}})
        rows = [
            ("main agent, success", "PostToolUse", "Bash", {}),
            ("subagent, failure", "PostToolUseFailure", "Read", {"agent_id": "agent-3"}),
        ]
        for name, event, tool, extra in rows:
            with self.subTest(name):
                stdin_text = json.dumps(hook_input(hook_event_name=event, tool_name=tool, **extra))
                code, out = self.run_main(stdin_text, self.env)
                self.assertEqual(code, 0)
                self.assertEqual(json.loads(out),
                                 {"hookSpecificOutput": {"hookEventName": event, "additionalContext": TEXT}})
                hello, request = app.next_received()
                self.assertEqual((hello["protocol"], hello["hook"], hello["row_id"], hello["session_id"]),
                                 (2, "pauses.toolEnded", "row-7", "session-1"))
                self.assertEqual(request, {"toolUseId": "toolu_1", "tool": tool, "durationMs": 1200})

    def test_asks_nothing(self):
        app = self.start_app("answer", {"ok": True, "reply": {"text": TEXT}})
        no_row = {key: value for key, value in self.env.items() if key != "WIGLEY_SESSION_ROW"}
        without_id = {key: value for key, value in hook_input().items() if key != "tool_use_id"}
        rows = [
            ("a session the app did not start", json.dumps(hook_input()), no_row),
            ("an empty session row", json.dumps(hook_input()), {**self.env, "WIGLEY_SESSION_ROW": ""}),
            ("no tool_use_id", json.dumps(without_id), self.env),
            ("empty tool_use_id", json.dumps(hook_input(tool_use_id="")), self.env),
            ("input not an object", json.dumps(["Bash"]), self.env),
            ("stdin not JSON", "not json", self.env),
            ("no app", json.dumps(hook_input()), {**self.env, "WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir / "gone")}),
        ]
        for name, stdin_text, env in rows:
            with self.subTest(name):
                self.assertEqual(self.run_main(stdin_text, env), (0, ""))
                self.assertTrue(app.received.empty())

    def test_no_text_from_the_app_prints_nothing(self):
        rows = [
            ("nothing listening", None, None),
            ("silent", "silent", None),
            ("closed", "close", None),
            ("refused, as by an app with no such hook", "answer", {"ok": False, "error": "unknown hook"}),
            ("nothing owed", "answer", {"ok": True, "reply": {}}),
            ("empty text", "answer", {"ok": True, "reply": {"text": ""}}),
        ]
        for name, mode, answer in rows:
            with self.subTest(name), mock.patch.object(hook_client, "HOOK_DEADLINE_SECONDS", TEST_DEADLINE_SECONDS):
                if mode is None:
                    self.write_endpoint(str(self.dir / "none.sock"))
                else:
                    self.start_app(mode, answer)
                self.assertEqual(self.run_main(json.dumps(hook_input()), self.env), (0, ""))


if __name__ == "__main__":
    unittest.main()
