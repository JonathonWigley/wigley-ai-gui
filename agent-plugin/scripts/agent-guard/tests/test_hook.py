"""hook.py: the rewrite or denial printed for the app's reply, the request each tool sends, the calls that ask no app, a
main that always exits 0, and the hello and request a fake app receives."""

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
TOOL_INPUT = {"description": "Read research", "prompt": "P", "subagent_type": "Explore", "run_in_background": False}
AGENT_INPUT = {
    "session_id": "session-1",
    "cwd": "/w",
    "hook_event_name": "PreToolUse",
    "tool_name": "Agent",
    "tool_input": TOOL_INPUT,
}
BASH_INPUT = {**AGENT_INPUT, "tool_name": "Bash", "tool_input": {"command": "git push"}}
EDIT_INPUT = {**AGENT_INPUT, "tool_name": "Edit", "tool_input": {"file_path": "/r/a.ts", "old_string": "a"}}
AGENT_REQUEST = {"mode": "agent"}
BASH_REQUEST = {"mode": "bash", "command": "git push", "cwd": "/w"}
EDIT_REQUEST = {"mode": "write", "path": "/r/a.ts"}


def denied(reason: str) -> str:
    return json.dumps({
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": reason,
        }
    }) + "\n"


def rewritten(tool_input: dict) -> str:
    return json.dumps({
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "updatedInput": {**tool_input, "run_in_background": True},
            "additionalContext": hook.CONTEXT_TEXT,
        }
    }) + "\n"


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
                mock.patch.object(hook, "HOOK_DEADLINE_SECONDS", TEST_DEADLINE_SECONDS):
            code = hook.main(io.StringIO(json.dumps(hook_input)), stdout, env)
        return code, stdout.getvalue()

    # Breaks if a manager's foreground call is not moved to the background, its other fields are lost, or a reply
    # that is not a plain `background: true` moves it; or if a refused Bash or Edit call is not denied with the app's
    # text, or a blank or missing `refuse` denies it.
    def test_output_for_the_app_reply(self):
        no_flag = {key: value for key, value in TOOL_INPUT.items() if key != "run_in_background"}
        rows = [
            ("manager, foreground", AGENT_INPUT, {"ok": True, "reply": {"background": True}}, rewritten(TOOL_INPUT),
             AGENT_REQUEST),
            ("manager, flag left out", {**AGENT_INPUT, "tool_input": no_flag},
             {"ok": True, "reply": {"background": True}}, rewritten(no_flag), AGENT_REQUEST),
            ("not a manager", AGENT_INPUT, {"ok": True, "reply": {"background": False}}, "", AGENT_REQUEST),
            ("background not a bool", AGENT_INPUT, {"ok": True, "reply": {"background": "true"}}, "", AGENT_REQUEST),
            ("not ok", AGENT_INPUT, {"ok": False}, "", AGENT_REQUEST),
            ("bash refused", BASH_INPUT, {"ok": True, "reply": {"refuse": "no"}}, denied("no"), BASH_REQUEST),
            ("edit refused", EDIT_INPUT, {"ok": True, "reply": {"refuse": "no"}}, denied("no"), EDIT_REQUEST),
            ("refuse blank", BASH_INPUT, {"ok": True, "reply": {"refuse": ""}}, "", BASH_REQUEST),
            ("no refuse", EDIT_INPUT, {"ok": True, "reply": {}}, "", EDIT_REQUEST),
        ]
        for index, (name, hook_input, answer, expected, sent) in enumerate(rows):
            with self.subTest(name):
                app = self.start_app(f"app-{index}", answer)
                self.assertEqual(self.run_main(hook_input, self.env), (0, expected))
                hello, request = app.next_received()
                self.assertEqual((hello["hook"], hello["row_id"]), ("managers.agentGuard", "row-7"))
                self.assertEqual(request, sent)

    # Breaks if a tool sends the wrong mode, drops the command or the cwd, reads the wrong path field, or sends a
    # relative path the app cannot place.
    def test_request_for_each_tool(self):
        def call(tool_name: str, tool_input: dict) -> dict:
            return {**AGENT_INPUT, "tool_name": tool_name, "tool_input": tool_input}

        rows = [
            ("Bash", call("Bash", {"command": "cd /r && git commit -m x"}),
             {"mode": "bash", "command": "cd /r && git commit -m x", "cwd": "/w"}),
            ("Edit", call("Edit", {"file_path": "/r/a.ts"}), {"mode": "write", "path": "/r/a.ts"}),
            ("Write", call("Write", {"file_path": "/r/a.ts", "content": "x"}), {"mode": "write", "path": "/r/a.ts"}),
            ("MultiEdit", call("MultiEdit", {"file_path": "/r/a.ts"}), {"mode": "write", "path": "/r/a.ts"}),
            ("NotebookEdit", call("NotebookEdit", {"notebook_path": "/r/n.ipynb"}),
             {"mode": "write", "path": "/r/n.ipynb"}),
            ("relative path", call("Edit", {"file_path": "src/a.ts"}), {"mode": "write", "path": "/w/src/a.ts"}),
        ]
        for name, hook_input, expected in rows:
            with self.subTest(name):
                self.assertEqual(hook.guard_request(hook_input, ROW_ENV), expected)

    # Breaks if a call that cannot block a manager's turn, or one outside an app session, costs a round trip.
    def test_calls_that_ask_no_app(self):
        app = self.start_app("app", {"ok": True, "reply": {"background": True}})
        rows = [
            ("already background", {**AGENT_INPUT, "tool_input": {**TOOL_INPUT, "run_in_background": True}},
             self.env),
            ("subagent", {**AGENT_INPUT, "agent_id": "agent-1"}, self.env),
            ("another tool", {**AGENT_INPUT, "tool_name": "Bash"}, self.env),
            ("tool input not an object", {**AGENT_INPUT, "tool_input": "x"}, self.env),
            ("no session row", AGENT_INPUT, {"WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir)}),
            ("no app endpoint", AGENT_INPUT, {**ROW_ENV, "WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir / "gone")}),
            ("bash with no guarded word", {**BASH_INPUT, "tool_input": {"command": "ls -la && digit=1"}}, self.env),
            ("subagent's bash", {**BASH_INPUT, "agent_id": "agent-1"}, self.env),
            ("subagent's edit", {**EDIT_INPUT, "agent_id": "agent-1"}, self.env),
            ("bash with no session row", BASH_INPUT, {"WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir)}),
            ("edit with no session row", EDIT_INPUT, {"WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir)}),
            ("edit with no file_path", {**EDIT_INPUT, "tool_input": {"old_string": "a"}}, self.env),
        ]
        for name, hook_input, env in rows:
            with self.subTest(name):
                self.assertEqual(self.run_main(hook_input, env), (0, ""))
        self.assertTrue(app.received.empty())

    # Breaks if an app that takes the call and never answers holds the call past the deadline or changes it.
    def test_silent_app_passes_the_call(self):
        channel = str(self.dir / "silent.sock")
        app = FakeHookApp(channel, "silent", None)
        self.addCleanup(app.stop)
        endpoint = {"protocol": 1, "channel": channel, "launch": {"command": ["npm", "start"], "cwd": "/app"}}
        (self.dir / "endpoint.json").write_text(json.dumps(endpoint), encoding="utf-8")
        self.assertEqual(self.run_main(AGENT_INPUT, self.env), (0, ""))

    def test_main_exits_zero(self):
        rows = [("stdin not JSON", "not json"), ("stdin not an object", "[]")]
        for name, stdin_text in rows:
            with self.subTest(name):
                stdout = io.StringIO()
                self.assertEqual(hook.main(io.StringIO(stdin_text), stdout, self.env), 0)
                self.assertEqual(stdout.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
