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
READ_INPUT = {**AGENT_INPUT, "tool_name": "Read", "tool_input": {"file_path": "/r/a.ts"}}
AGENT_REQUEST = {"mode": "agent"}
BASH_REQUEST = {"mode": "bash", "command": "git push", "cwd": "/w"}
EDIT_REQUEST = {"mode": "write", "path": "/r/a.ts"}
LOOKUP_REQUEST = {"mode": "lookup"}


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
            ("bash with no guarded word", {**BASH_INPUT, "tool_input": {"command": "pwd && digit=1"}}, self.env),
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

    # Breaks if a lookup tool's call does not ask the app in `lookup` mode, so a manager's reads go uncounted.
    def test_lookup_tools_ask_lookup_mode(self):
        for index, tool_name in enumerate(["Read", "Grep", "Glob", "WebSearch", "WebFetch"]):
            with self.subTest(tool_name):
                app = self.start_app(f"app-{index}", {"ok": True, "reply": {}})
                hook_input = {**AGENT_INPUT, "tool_name": tool_name, "tool_input": {"pattern": "x"}}
                self.assertEqual(self.run_main(hook_input, self.env), (0, ""))
                hello, request = app.next_received()
                self.assertEqual((hello["hook"], hello["row_id"]), ("managers.agentGuard", "row-7"))
                self.assertEqual(request, LOOKUP_REQUEST)

    # Breaks if a nudge reply is dropped, or it carries a permission decision that would allow or deny the call.
    def test_nudge_reply_adds_context_without_decision(self):
        expected = json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": "N"}}) + "\n"
        rows = [("lookup tool", READ_INPUT), ("bash lookup", {**BASH_INPUT, "tool_input": {"command": "grep x a.ts"}})]
        for index, (name, hook_input) in enumerate(rows):
            with self.subTest(name):
                self.start_app(f"app-{index}", {"ok": True, "reply": {"nudge": "N"}})
                self.assertEqual(self.run_main(hook_input, self.env), (0, expected))

    # Breaks if a blank or non-string nudge prints an empty reminder or crashes the hook.
    def test_empty_or_non_string_nudge_prints_nothing(self):
        for index, value in enumerate(["", 3, None, ["N"], {"text": "N"}]):
            with self.subTest(repr(value)):
                self.start_app(f"app-{index}", {"ok": True, "reply": {"nudge": value}})
                self.assertEqual(self.run_main(READ_INPUT, self.env), (0, ""))

    # Breaks if a lookup program missing from GUARDED_WORDS keeps a manager's Bash lookup from reaching the app.
    def test_bash_lookup_word_asks_bash_mode(self):
        commands = [
            "cat a.ts", "head a.ts", "tail a.ts", "sed -n 1p a.ts", "grep x a.ts", "rg x", "find . -name x", "ls -la",
            "wc -c a.ts", "jq . a.json", "transcript-recall abc", "transcript-search --text x", "research search x",
            "decision show D1", "intake history I1",
        ]
        for command in commands:
            with self.subTest(command):
                hook_input = {**BASH_INPUT, "tool_input": {"command": command}}
                self.assertEqual(hook.guard_request(hook_input, ROW_ENV),
                                 {"mode": "bash", "command": command, "cwd": "/w"})

    # Breaks if a worker-role session's call costs a round trip, or a session without the flag goes unguarded.
    def test_session_with_the_worker_flag_asks_nothing(self):
        app = self.start_app("app", {"ok": True, "reply": {"nudge": "N"}})
        worker_env = {**self.env, "WIGLEY_SESSION_WORKER": "1"}
        for name, hook_input in [("lookup", READ_INPUT), ("agent", AGENT_INPUT), ("bash", BASH_INPUT), ("edit", EDIT_INPUT)]:
            with self.subTest(name):
                self.assertEqual(self.run_main(hook_input, worker_env), (0, ""))
        self.assertTrue(app.received.empty())

    def test_flagged_session_listed_as_manager_asks_the_app(self):
        app = self.start_app("app", {"ok": True, "reply": {"refuse": "no"}})
        (self.dir / "manager-rows.json").write_text(json.dumps({"rows": ["row-2", "row-7"]}), encoding="utf-8")
        flagged_env = {**self.env, "WIGLEY_SESSION_WORKER": "1"}
        self.assertEqual(self.run_main(EDIT_INPUT, flagged_env), (0, denied("no")))
        hello, request = app.next_received()
        self.assertEqual((hello["row_id"], request), ("row-7", EDIT_REQUEST))

    def test_flagged_session_not_listed_asks_nothing(self):
        app = self.start_app("app", {"ok": True, "reply": {"refuse": "no"}})
        flagged_env = {**self.env, "WIGLEY_SESSION_WORKER": "1"}
        rows_file = self.dir / "manager-rows.json"
        rows = [
            ("others listed", '{"rows": ["row-2", "row-70"]}'),
            ("file missing", None),
            ("not JSON", "not json"),
            ("not an object", "[]"),
            ("rows not a list", '{"rows": 3}'),
        ]
        for name, text in rows:
            with self.subTest(name):
                rows_file.unlink(missing_ok=True)
                if text is not None:
                    rows_file.write_text(text, encoding="utf-8")
                self.assertEqual(self.run_main(EDIT_INPUT, flagged_env), (0, ""))
        self.assertTrue(app.received.empty())

    # Breaks if a subagent's lookup costs a round trip, though only a manager's main agent is counted.
    def test_subagent_lookup_asks_nothing(self):
        app = self.start_app("app", {"ok": True, "reply": {"nudge": "N"}})
        self.assertEqual(self.run_main({**READ_INPUT, "agent_id": "agent-1"}, self.env), (0, ""))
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
