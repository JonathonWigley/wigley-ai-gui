"""hook_client.py: the reply object of one hook call against a fake app on a temp Unix socket, None on every failure
within the deadline, and the hook hello's fields."""

import importlib.util
import io
import json
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import endpoint
import hook_client
from tests.fake_hook_app import FakeHookApp

TEST_DEADLINE_SECONDS = 0.5
DEADLINE_MARGIN_SECONDS = 0.4

HELLO = {"protocol": 2, "session_id": "session-1", "project_dir": "/w", "harness": "claude", "config_dir": None,
         "row_id": "row-7", "hook": "workflow.checklist"}
REQUEST = {"mode": "edit"}
SCRIPTS = Path(__file__).resolve().parents[2]
STOP_HOOKS = [("route-gate", "managers.routeGate"), ("stale-list-gate", "workflow.staleListGate"),
              ("stop-gate", "managers.stopGate")]
ROW_ENV = {"WIGLEY_SESSION_ROW": "row-7"}
STOP_INPUT = {"session_id": "session-1", "cwd": "/w", "hook_event_name": "Stop", "stop_hook_active": False}
REMIND = {"ok": True, "reply": {"remind": True, "text": "T"}}
BLOCK = json.dumps({"decision": "block", "reason": "T"}) + "\n"
REPLY = {"reported": True, "open": 2, "items": [{"text": "Write the hook", "done": False}]}


class AskAppReplyTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dir = Path(folder.name)

    def start_app(self, name: str, mode: str, answer: dict | None = None) -> tuple[str, FakeHookApp]:
        channel = str(self.dir / f"{name}.sock")
        app = FakeHookApp(channel, mode, answer)
        self.addCleanup(app.stop)
        return channel, app

    def test_ask_app_reply_against_a_fake_app(self):
        rows = [
            ("answered", "answer", {"ok": True, "reply": REPLY}, REPLY),
            ("refused", "answer", {"ok": False, "error": "no live session"}, None),
            ("ok with no reply object", "answer", {"ok": True, "reply": "text"}, None),
            ("channel closed", "close", None, None),
            ("silent past the deadline", "silent", None, None),
            ("line not complete by the deadline", "drip", None, None),
        ]
        for index, (name, mode, answer, expected) in enumerate(rows):
            with self.subTest(name):
                channel, app = self.start_app(str(index), mode, answer)
                started = time.monotonic()
                reply = hook_client.ask_app_reply(channel, HELLO, REQUEST, started + TEST_DEADLINE_SECONDS)
                self.assertEqual(reply, expected)
                self.assertLess(time.monotonic() - started, TEST_DEADLINE_SECONDS + DEADLINE_MARGIN_SECONDS)
                if mode == "answer":
                    self.assertEqual(app.next_received(), (HELLO, REQUEST))

    def test_ask_app_reply_with_no_app_listening(self):
        channel = str(self.dir / "none.sock")
        self.assertIsNone(hook_client.ask_app_reply(channel, HELLO, REQUEST, time.monotonic() + 0.5))


class SessionHelloTests(unittest.TestCase):
    def test_session_hello(self):
        hook_input = {"session_id": "session-1", "cwd": "/w/sub"}
        rows = [
            ("app session", {"WIGLEY_SESSION_ROW": "row-7", "CLAUDE_PROJECT_DIR": "/w"},
             {**HELLO, "hook": "board.pre"}),
            ("no row, no project dir", {}, {**HELLO, "hook": "board.pre", "row_id": None, "project_dir": "/w/sub"}),
        ]
        for name, env, expected in rows:
            with self.subTest(name):
                self.assertEqual(hook_client.session_hello("board.pre", hook_input, env), expected)
        self.assertEqual(HELLO["protocol"], endpoint.HOOK_PROTOCOL)


class StopHookTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dir = Path(folder.name)
        self.env = {**ROW_ENV, "WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir)}
        patch = mock.patch.object(hook_client, "HOOK_DEADLINE_SECONDS", TEST_DEADLINE_SECONDS)
        patch.start()
        self.addCleanup(patch.stop)

    def start_app(self, name: str, answer: dict) -> FakeHookApp:
        channel = str(self.dir / f"{name}.sock")
        app = FakeHookApp(channel, "answer", answer)
        self.addCleanup(app.stop)
        endpoint_file = {"protocol": 1, "channel": channel, "launch": {"command": ["npm", "start"], "cwd": "/app"}}
        (self.dir / "endpoint.json").write_text(json.dumps(endpoint_file), encoding="utf-8")
        return app

    def run_stop(self, hook_id: str, argv: list[str], stdin_text: str, env: dict,
                 once: bool = False) -> tuple[int, str]:
        stdout = io.StringIO()
        with mock.patch("sys.stderr", io.StringIO()):
            code = hook_client.run_stop_hook(hook_id, "label", argv, io.StringIO(stdin_text), stdout, env, once=once)
        return code, stdout.getvalue()

    # Breaks if a stop hook blocks on anything but `remind: true` with text, skips a stop that continues a block,
    # sends the turn's last text, or sends another hook name or request.
    def test_stop_output_for_the_app_reply(self):
        rows = [
            ("remind with text", STOP_INPUT, REMIND, BLOCK),
            ("remind on a repeated stop", {**STOP_INPUT, "stop_hook_active": True}, REMIND, BLOCK),
            ("remind with the turn's last text", {**STOP_INPUT, "last_assistant_message": "Done."}, REMIND, BLOCK),
            ("remind with blank text", STOP_INPUT, {"ok": True, "reply": {"remind": True, "text": "  "}}, ""),
            ("remind with no text", STOP_INPUT, {"ok": True, "reply": {"remind": True}}, ""),
            ("remind not a bool", STOP_INPUT, {"ok": True, "reply": {"remind": "true", "text": "T"}}, ""),
            ("no remind", STOP_INPUT, {"ok": True, "reply": {"remind": False, "text": "T"}}, ""),
            ("empty reply", STOP_INPUT, {"ok": True, "reply": {}}, ""),
            ("not ok", STOP_INPUT, {"ok": False, "error": "no handler"}, ""),
        ]
        for _, hook_id in STOP_HOOKS:
            for index, (name, hook_input, answer, expected) in enumerate(rows):
                with self.subTest(f"{hook_id} {name}"):
                    app = self.start_app(f"{hook_id}-{index}", answer)
                    self.assertEqual(self.run_stop(hook_id, ["stop"], json.dumps(hook_input), self.env),
                                     (0, expected))
                    hello, request = app.next_received()
                    self.assertEqual((hello["hook"], hello["row_id"]), (hook_id, "row-7"))
                    self.assertEqual(request, {"mode": "stop"})

    # Breaks if a subagent's stop, another mode, a session with no app row or endpoint, or a repeated stop under
    # `once` asks the app.
    def test_stops_that_ask_no_app(self):
        app = self.start_app("app", REMIND)
        rows = [
            ("subagent", ["stop"], self.env, {**STOP_INPUT, "agent_id": "agent-1"}, False),
            ("no session row", ["stop"], {"WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir)}, STOP_INPUT, False),
            ("no app endpoint", ["stop"], {**ROW_ENV, "WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir / "gone")},
             STOP_INPUT, False),
            ("unknown mode", ["other"], self.env, STOP_INPUT, False),
            ("no mode", [], self.env, STOP_INPUT, False),
            ("repeated stop with once", ["stop"], self.env, {**STOP_INPUT, "stop_hook_active": True}, True),
        ]
        for _, hook_id in STOP_HOOKS:
            for name, argv, env, hook_input, once in rows:
                with self.subTest(f"{hook_id} {name}"):
                    self.assertEqual(self.run_stop(hook_id, argv, json.dumps(hook_input), env, once), (0, ""))
        self.assertTrue(app.received.empty())

    # Breaks if a bad stdin or an exception in the app call makes a stop hook exit non-zero or print.
    def test_run_stop_hook_exits_zero(self):
        for _, hook_id in STOP_HOOKS:
            for name, stdin_text in [("stdin not JSON", "not json"), ("stdin not an object", "[]")]:
                with self.subTest(f"{hook_id} {name}"):
                    self.assertEqual(self.run_stop(hook_id, ["stop"], stdin_text, self.env), (0, ""))
            with self.subTest(f"{hook_id} app call raises"), \
                    mock.patch.object(hook_client, "app_channel", return_value="channel"), \
                    mock.patch.object(hook_client, "ask_app_reply", side_effect=RuntimeError("app call failed")):
                self.assertEqual(self.run_stop(hook_id, ["stop"], json.dumps(STOP_INPUT), self.env), (0, ""))

    # Breaks if a hook.py shim names another hook id or stops forwarding to run_stop_hook.
    def test_each_hook_script_runs_its_hook_id(self):
        for folder, hook_id in STOP_HOOKS:
            with self.subTest(folder):
                spec = importlib.util.spec_from_file_location(f"{folder}_hook", SCRIPTS / folder / "hook.py")
                module = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(module)
                app = self.start_app(folder, REMIND)
                stdout = io.StringIO()
                self.assertEqual(module.main(["stop"], io.StringIO(json.dumps(STOP_INPUT)), stdout, self.env), 0)
                self.assertEqual(stdout.getvalue(), BLOCK)
                self.assertEqual(app.next_received()[0]["hook"], hook_id)


if __name__ == "__main__":
    unittest.main()
