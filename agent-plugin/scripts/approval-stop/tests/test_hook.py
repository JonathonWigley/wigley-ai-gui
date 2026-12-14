"""hook.py: the request each mode sends a fake app, the block printed for the app's stop reply, the calls that ask no
app, and a main that always exits 0."""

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
DENIED_INPUT = {
    "session_id": "session-1",
    "cwd": "/w",
    "hook_event_name": "PermissionDenied",
    "tool_name": "Bash",
    "tool_input": {"command": "git push"},
    "reason": "pushes to a protected branch",
}
STOP_INPUT = {"session_id": "session-1", "cwd": "/w", "hook_event_name": "Stop", "stop_hook_active": False}
INPUTS = {"denied": DENIED_INPUT, "stop": STOP_INPUT}
REMIND = {"ok": True, "reply": {"remind": True, "text": "T"}}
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

    def run_main(self, argv: list[str], stdin_text: str, env: dict) -> tuple[int, str]:
        stdout = io.StringIO()
        with mock.patch("sys.stderr", io.StringIO()), \
                mock.patch.object(hook, "HOOK_DEADLINE_SECONDS", TEST_DEADLINE_SECONDS):
            code = hook.main(argv, io.StringIO(stdin_text), stdout, env)
        return code, stdout.getvalue()

    def test_denied_request_names_the_tool(self):
        rows = [("app reminds", REMIND), ("app answers nothing", {"ok": True, "reply": {}})]
        for index, (name, answer) in enumerate(rows):
            with self.subTest(name):
                app = self.start_app(f"denied-{index}", answer)
                self.assertEqual(self.run_main(["denied"], json.dumps(DENIED_INPUT), self.env), (0, ""))
                hello, request = app.next_received()
                self.assertEqual((hello["hook"], hello["row_id"]), ("workflow.approvalStop", "row-7"))
                self.assertEqual(request, {"mode": "denied", "tool": "Bash"})

    def test_stop_output_for_the_app_reply(self):
        rows = [
            ("remind with text", REMIND, BLOCK),
            ("remind false", {"ok": True, "reply": {"remind": False, "text": "T"}}, ""),
            ("remind with blank text", {"ok": True, "reply": {"remind": True, "text": "  "}}, ""),
            ("empty reply", {"ok": True, "reply": {}}, ""),
            ("no reply", {"ok": False, "error": "no handler"}, ""),
        ]
        for index, (name, answer, expected) in enumerate(rows):
            with self.subTest(name):
                app = self.start_app(f"stop-{index}", answer)
                self.assertEqual(self.run_main(["stop"], json.dumps(STOP_INPUT), self.env), (0, expected))
                hello, request = app.next_received()
                self.assertEqual((hello["hook"], hello["row_id"]), ("workflow.approvalStop", "row-7"))
                self.assertEqual(request, {"mode": "stop"})

    def test_stop_asks_on_a_continued_stop(self):
        app = self.start_app("app", REMIND)
        continued = {**STOP_INPUT, "stop_hook_active": True}
        self.assertEqual(self.run_main(["stop"], json.dumps(continued), self.env), (0, BLOCK))
        self.assertEqual(app.next_received()[1], {"mode": "stop"})

    def test_calls_that_ask_no_app(self):
        app = self.start_app("app", REMIND)
        no_row_env = {"WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir)}
        for mode, hook_input in INPUTS.items():
            rows = [
                ("no session row", [mode], json.dumps(hook_input), no_row_env),
                ("subagent", [mode], json.dumps({**hook_input, "agent_id": "agent-1"}), self.env),
                ("input not JSON", [mode], "not json", self.env),
                ("unknown mode", ["other"], json.dumps(hook_input), self.env),
                ("no mode", [], json.dumps(hook_input), self.env),
            ]
            for name, argv, stdin_text, env in rows:
                with self.subTest(f"{mode}: {name}"):
                    self.assertEqual(self.run_main(argv, stdin_text, env), (0, ""))
        self.assertTrue(app.received.empty())

    def test_main_exits_zero(self):
        for mode, hook_input in INPUTS.items():
            with self.subTest(mode), \
                    mock.patch.object(hook.hook_client, "app_channel", return_value="channel"), \
                    mock.patch.object(hook.hook_client, "ask_app_reply", side_effect=RuntimeError("app call failed")):
                self.assertEqual(self.run_main([mode], json.dumps(hook_input), self.env), (0, ""))


if __name__ == "__main__":
    unittest.main()
