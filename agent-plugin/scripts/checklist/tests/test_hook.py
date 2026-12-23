"""hook.py: the output each mode prints for the app's reply, the calls that print nothing, the compaction list cut at
Claude Code's cap, a main that always exits 0, and the hello and request a fake app receives."""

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

DENIAL = ("auri: this app session has written no task list for this task yet. Before any edit, write the work's items "
          "with intake task (intake task batch, or intake task add --text …; the auri:workflows-and-checklist skill), "
          "then make this edit again.")
REMINDER_RUNNING = ("auri: this turn did work and left the task list as it was. In progress: T2 \"Write the hook\". "
                    "Run intake task done <id> for each one that finished. If the work waits on the user or a later "
                    "turn, change nothing and leave the list out of your reply: the app shows it. Say only what the "
                    "work waits on.")
REMINDER_TWO_RUNNING = REMINDER_RUNNING.replace("\"Write the hook\".", "\"Write the hook\", T3 \"Run the tests\".")
REMINDER_TWO_OPEN = ("auri: this turn did work and left the task list as it was, with 2 open items. Mark what "
                     "finished with intake task done <id>. If the work waits on the user or a later turn, change "
                     "nothing and leave the list out of your reply: the app shows it. Say only what the work waits on.")
PLAN_REMINDER_RUNNING = ("auri: this turn did work and left the plan's tasks as they were. In progress: Task 2 "
                         "\"Write the hook\", Task 3 \"Run the tests\". Set the Status and tick the box of each one "
                         "that finished in the plan. If the work waits on the user or a later turn, change nothing and "
                         "leave the plan out of your reply: the app shows its tasks. Say only what the work waits on.")
PLAN_REMINDER_TWO_OPEN = ("auri: this turn did work and left the plan's tasks as they were, with 2 open tasks. Set the "
                          "Status and tick the box of each finished task in the plan. If the work waits on the user "
                          "or a later turn, change nothing and leave the plan out of your reply: the app shows its tasks. "
                          "Say only what the work waits on.")
COMPACT_LIST = ("auri: this session's task list before the compaction:\n"
                "- [T1 done] Read the relay\n"
                "- [T2 in progress] Write the hook\n"
                "  note: waits on the relay\n"
                "- [T3 pending] Run the tests\n"
                "Run intake task show when the list no longer matches the work in hand, and change it with intake "
                "task.")
COMPACT_NONE = "auri: this session has written no task list yet. Write it with intake task before your first edit."
STEP_LINE = "auri: this session's workflow step before the compaction: cold_read.\n"
STEP_FOOTER = ("Report the step that matches the work in hand with set_workflow_step, and change the task list with "
               "intake task, in the same message as the next call.")
COMPACT_STEP_LIST = STEP_LINE + COMPACT_LIST.rsplit("\n", 1)[0] + "\n" + STEP_FOOTER
COMPACT_PLAN_LIST = ("auri: this session's task list before the compaction:\n"
                     "- [x] Read the relay\n"
                     "- [ ] Write the hook (in progress)\n"
                     "- [ ] Run the tests\n" + hook.COMPACT_PLAN_FOOTER)

ITEMS = [{"id": "T1", "text": "Read the relay", "done": True},
         {"id": "T2", "text": "Write the hook", "done": False, "running": True, "note": "waits on the relay"},
         {"id": "T3", "text": "Run the tests", "done": False, "running": False, "note": None}]
REMINDER_ONE_OPEN = REMINDER_TWO_OPEN.replace("2 open items", "1 open item")
PLAN_ITEMS = [{"text": "Read the relay", "done": True},
              {"text": "Write the hook", "done": False, "running": True},
              {"text": "Run the tests", "done": False, "running": False}]
RUNNING_T2 = {"id": "T2", "number": 2, "text": "Write the hook"}
RUNNING_T3 = {"id": "T3", "number": 3, "text": "Run the tests"}
REPORTED = {"reported": True, "open": 2, "items": ITEMS, "step": None, "tracked": True, "remind": True,
            "plan": False, "running": [RUNNING_T2]}
REPORTED_NONE_RUNNING = {**REPORTED, "running": []}
REPORTED_ON_STEP = {**REPORTED, "step": "cold_read"}
REPORTED_ONE_OPEN = {**REPORTED_NONE_RUNNING, "open": 1, "items": ITEMS[:2]}
PLAN_REPORTED = {**REPORTED, "plan": True, "items": PLAN_ITEMS, "running": [{**RUNNING_T2, "id": None}]}
NOT_REPORTED = {"reported": False, "open": 0, "items": [], "step": None, "tracked": True, "remind": False,
                "plan": False, "running": []}
CARRIED_OVER = {**NOT_REPORTED, "open": 2, "items": ITEMS}
UNTRACKED = {**NOT_REPORTED, "tracked": False}

EDIT_INPUT = {"session_id": "session-1", "cwd": "/w", "hook_event_name": "PreToolUse", "tool_name": "Edit",
              "tool_input": {"file_path": "/w/a.ts"}}
STOP_INPUT = {"session_id": "session-1", "cwd": "/w", "hook_event_name": "Stop", "stop_hook_active": False}
COMPACT_INPUT = {"session_id": "session-1", "cwd": "/w", "hook_event_name": "SessionStart", "source": "compact"}
INPUTS = {"edit": EDIT_INPUT, "stop": STOP_INPUT, "compact": COMPACT_INPUT}


def deny(reason):
    return {"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                                   "permissionDecisionReason": reason}}


def context(event, text):
    return {"hookSpecificOutput": {"hookEventName": event, "additionalContext": text}}


class DecideTests(unittest.TestCase):
    def test_decide(self):
        rows = [
            ("edit, no list sent", "edit", EDIT_INPUT, ROW_ENV, NOT_REPORTED, deny(DENIAL)),
            ("edit, no list sent, open items carried over", "edit", EDIT_INPUT, ROW_ENV, CARRIED_OVER, deny(DENIAL)),
            ("edit, list sent", "edit", EDIT_INPUT, ROW_ENV, REPORTED, None),
            ("edit, list not tracked", "edit", EDIT_INPUT, ROW_ENV, UNTRACKED, None),
            ("stop, list item running", "stop", STOP_INPUT, ROW_ENV, REPORTED, context("Stop", REMINDER_RUNNING)),
            ("stop, two list items running", "stop", STOP_INPUT, ROW_ENV,
             {**REPORTED, "running": [RUNNING_T2, RUNNING_T3]}, context("Stop", REMINDER_TWO_RUNNING)),
            ("stop, list 2 open, none running", "stop", STOP_INPUT, ROW_ENV, REPORTED_NONE_RUNNING,
             context("Stop", REMINDER_TWO_OPEN)),
            ("stop, list 1 open", "stop", STOP_INPUT, ROW_ENV, REPORTED_ONE_OPEN, context("Stop", REMINDER_ONE_OPEN)),
            ("stop, list items running with no id", "stop", STOP_INPUT, ROW_ENV,
             {**REPORTED, "running": [{**RUNNING_T2, "id": None}, {**RUNNING_T3, "id": None}]},
             context("Stop", REMINDER_TWO_OPEN)),
            ("stop, list items running, one with an id and one without", "stop", STOP_INPUT, ROW_ENV,
             {**REPORTED, "running": [RUNNING_T2, {**RUNNING_T3, "id": None}]}, context("Stop", REMINDER_RUNNING)),
            ("stop, plan tasks 2 and 3 running", "stop", STOP_INPUT, ROW_ENV,
             {**PLAN_REPORTED, "running": [{**RUNNING_T2, "id": None}, {**RUNNING_T3, "id": None}]},
             context("Stop", PLAN_REMINDER_RUNNING)),
            ("stop, plan 2 open", "stop", STOP_INPUT, ROW_ENV, {**PLAN_REPORTED, "running": []},
             context("Stop", PLAN_REMINDER_TWO_OPEN)),
            ("stop, no reminder due", "stop", STOP_INPUT, ROW_ENV, {**REPORTED, "remind": False}, None),
            ("stop, an empty reply", "stop", STOP_INPUT, ROW_ENV, {}, None),
            ("compact, list not tracked", "compact", COMPACT_INPUT, ROW_ENV, {**REPORTED, "tracked": False}, None),
            ("compact, list sent", "compact", COMPACT_INPUT, ROW_ENV, REPORTED, context("SessionStart", COMPACT_LIST)),
            ("compact, plan task running", "compact", COMPACT_INPUT, ROW_ENV, PLAN_REPORTED,
             context("SessionStart", COMPACT_PLAN_LIST)),
            ("compact, no list sent", "compact", COMPACT_INPUT, ROW_ENV, NOT_REPORTED,
             context("SessionStart", COMPACT_NONE)),
            ("compact, list sent on a step", "compact", COMPACT_INPUT, ROW_ENV, REPORTED_ON_STEP,
             context("SessionStart", COMPACT_STEP_LIST)),
            ("compact, no list sent on a step", "compact", COMPACT_INPUT, ROW_ENV,
             {**NOT_REPORTED, "step": "cold_read"},
             context("SessionStart", STEP_LINE + COMPACT_NONE + "\n" + STEP_FOOTER)),
            ("compact, a reply with no step", "compact", COMPACT_INPUT, ROW_ENV,
             {key: value for key, value in REPORTED.items() if key != "step"}, context("SessionStart", COMPACT_LIST)),
            ("step not a string", "compact", COMPACT_INPUT, ROW_ENV, {**REPORTED, "step": 3}, None),
            ("no row env", "edit", EDIT_INPUT, {}, NOT_REPORTED, None),
            ("empty row env", "edit", EDIT_INPUT, {"WIGLEY_SESSION_ROW": ""}, NOT_REPORTED, None),
            ("a subagent", "edit", {**EDIT_INPUT, "agent_id": "agent-1"}, ROW_ENV, NOT_REPORTED, None),
            ("stop_hook_active", "stop", {**STOP_INPUT, "stop_hook_active": True}, ROW_ENV, REPORTED, None),
            ("source startup", "compact", {**COMPACT_INPUT, "source": "startup"}, ROW_ENV, NOT_REPORTED, None),
            ("reply None", "edit", EDIT_INPUT, ROW_ENV, None, None),
            ("reported a string", "edit", EDIT_INPUT, ROW_ENV, {**NOT_REPORTED, "reported": "false"}, None),
            ("items not a list", "compact", COMPACT_INPUT, ROW_ENV, {**REPORTED, "items": "Read the relay"}, None),
            ("an item with no text", "compact", COMPACT_INPUT, ROW_ENV, {**REPORTED, "items": [{"done": True}]},
             None),
            ("a reply with no remind", "stop", STOP_INPUT, ROW_ENV,
             {key: value for key, value in REPORTED.items() if key != "remind"}, None),
            ("a reply with no plan", "stop", STOP_INPUT, ROW_ENV,
             {key: value for key, value in REPORTED.items() if key != "plan"}, None),
            ("running not a list", "stop", STOP_INPUT, ROW_ENV, {**REPORTED, "running": None}, None),
            ("running with no number", "stop", STOP_INPUT, ROW_ENV, {**REPORTED, "running": [{"text": "a"}]}, None),
            ("running id not a string", "stop", STOP_INPUT, ROW_ENV,
             {**REPORTED, "running": [{**RUNNING_T2, "id": 2}]}, None),
            ("an item id not a string", "compact", COMPACT_INPUT, ROW_ENV,
             {**REPORTED, "items": [{"id": 1, "text": "a", "done": False}]}, None),
            ("an item note not a string", "compact", COMPACT_INPUT, ROW_ENV,
             {**REPORTED, "items": [{"id": "T1", "text": "a", "done": False, "note": 3}]}, None),
        ]
        for name, mode, hook_input, env, reply, expected in rows:
            with self.subTest(name):
                self.assertEqual(hook.decide(mode, hook_input, env, reply), expected)

    def test_compact_list_cut_at_cap(self):
        items = [{"text": f"item {index:015d}", "done": index % 2 == 0} for index in range(900)]
        text = hook.compact_text({"reported": True, "open": 450, "items": items, "step": "cold_read"})
        self.assertLessEqual(len(text), 10_000)
        list_start = STEP_LINE + "auri: this session's task list before the compaction:\n- [x] item "
        self.assertTrue(text.startswith(list_start))
        self.assertEqual(text.splitlines()[-2:], ["…", STEP_FOOTER])

    def test_compact_plan_footer_names_no_intake_task(self):
        for step in (None, "cold_read"):
            with self.subTest(step):
                text = hook.compact_text({**PLAN_REPORTED, "step": step})
                self.assertNotIn("intake task", text)
                self.assertIn("plan", text.splitlines()[-1])


class DecideBashTests(unittest.TestCase):
    def test_decide_bash(self):
        denied = deny(hook.SUBAGENT_TASK_WRITE_DENIAL)
        rows = [
            ("subagent, task add", "intake task add --text a", "agent-1", denied),
            ("subagent, task done", "intake task done T2", "agent-1", denied),
            ("subagent, batch from a pipe", "echo '[]' | intake task batch", "agent-1", denied),
            ("subagent, after a separator", "cd /w && intake task start T1", "agent-1", denied),
            ("subagent, by path", "~/.local/bin/intake task drop T1 --why x", "agent-1", denied),
            ("subagent, session flag first", "intake task --session row-7 reword T1 --text b", "agent-1", denied),
            ("subagent, task run", "intake task run --label x", "agent-1", denied),
            ("subagent, task run with the session flag first", "intake task --session row-7 run --label x", "agent-1",
             denied),
            ("subagent, task show", "intake task show --json", "agent-1", None),
            ("subagent, task path", "intake task path", "agent-1", None),
            ("subagent, other command", "grep -n 'intake task add' README.md", "agent-1", None),
            ("subagent, domain intake", "intake add harness --text a", "agent-1", None),
            ("main agent, task add", "intake task add --text a", None, None),
            ("empty agent id, task add", "intake task add --text a", "", None),
        ]
        for name, command, agent_id, expected in rows:
            hook_input = {"tool_name": "Bash", "tool_input": {"command": command}}
            if agent_id is not None:
                hook_input["agent_id"] = agent_id
            with self.subTest(name):
                self.assertEqual(hook.decide_bash(hook_input), expected)

    def test_main_bash_needs_no_app(self):
        hook_input = {"agent_id": "agent-1", "tool_name": "Bash", "tool_input": {"command": "intake task done T1"}}
        stdout = io.StringIO()
        code = hook.main(["bash"], io.StringIO(json.dumps(hook_input)), stdout, {})
        self.assertEqual((code, stdout.getvalue()), (0, json.dumps(deny(hook.SUBAGENT_TASK_WRITE_DENIAL)) + "\n"))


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

    def run_main(self, mode: str, stdin_text: str, env: dict) -> tuple[int, str]:
        stdout = io.StringIO()
        with mock.patch("sys.stderr", io.StringIO()), \
                mock.patch.object(hook, "HOOK_DEADLINE_SECONDS", TEST_DEADLINE_SECONDS):
            code = hook.main([mode], io.StringIO(stdin_text), stdout, env)
        return code, stdout.getvalue()

    def test_main_against_a_fake_app(self):
        rows = [
            ("edit", NOT_REPORTED, json.dumps(deny(DENIAL)) + "\n"),
            ("stop", REPORTED, json.dumps(context("Stop", REMINDER_RUNNING)) + "\n"),
            ("compact", REPORTED_ON_STEP, json.dumps(context("SessionStart", COMPACT_STEP_LIST)) + "\n"),
        ]
        for mode, reply, expected in rows:
            with self.subTest(mode):
                app = self.start_app(mode, {"ok": True, "reply": reply})
                self.assertEqual(self.run_main(mode, json.dumps(INPUTS[mode]), self.env), (0, expected))
                hello, request = app.next_received()
                self.assertEqual((hello["hook"], hello["row_id"]), ("workflow.checklist", "row-7"))
                self.assertEqual(request, {"mode": mode})

    def test_main_exits_zero(self):
        self.start_app("app", {"ok": True, "reply": NOT_REPORTED})

        def raising_decide(mode, hook_input, env, reply):
            raise RuntimeError("decide exploded")

        away_env = {**ROW_ENV, "WIGLEY_AI_GUI_ENDPOINT_DIR": str(self.dir / "gone")}
        rows = [
            ("stdin not JSON", "not json", self.env, None),
            ("stdin not an object", "[]", self.env, None),
            ("an exception in decide", json.dumps(EDIT_INPUT), self.env, raising_decide),
            ("no app endpoint", json.dumps(EDIT_INPUT), away_env, None),
        ]
        for name, stdin_text, env, decide in rows:
            with self.subTest(name), mock.patch.object(hook, "decide", decide or hook.decide):
                self.assertEqual(self.run_main("edit", stdin_text, env), (0, ""))


if __name__ == "__main__":
    unittest.main()
