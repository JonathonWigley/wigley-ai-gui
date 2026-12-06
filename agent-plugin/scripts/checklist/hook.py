"""The task-list hook for app sessions: `hook.py edit` denies an edit until the session has written a task list with
`intake task`, `hook.py bash` denies a subagent's `intake task` write
(a subagent's shell inherits its main agent's `WIGLEY_SESSION_ROW`, and only the hook input's `agent_id` tells the two
apart), `hook.py stop` reminds the agent at the end of a turn the
app says is due one, and `hook.py compact` shows the workflow step and the list again after a compaction; a session the
app answers `tracked: false` for gets none of them. It asks the app's `workflow.checklist` hook handler over the relay's
hook protocol, prints one JSON line or nothing, and always exits 0; a session with no app row, a subagent, and a session
whose app is away or does not answer within HOOK_DEADLINE_SECONDS get nothing. relay/README.md § The relay holds the
wire. Standard library only.
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "relay"))

import hook_client  # noqa: E402
from hook_client import HOOK_DEADLINE_SECONDS  # noqa: E402

CHECKLIST_HOOK = "workflow.checklist"
MODES = ("edit", "bash", "stop", "compact")
# An `intake task` subcommand that writes a ledger, at the start of a command or after a shell separator or a path.
TASK_WRITE = re.compile(
    r"(?:^|[\s;&|(`/])intake\s+task\s+(?:--session(?:=|\s+)\S+\s+)?"
    r"(?:add|start|done|drop|reopen|note|reword|batch|run)\b"
)
# Claude Code's cap on one hook's additionalContext.
CONTEXT_CAP = 10_000

CHECKLIST_DENIAL = (
    "auri: this app session has written no task list for this task yet. Before any edit, write the work's items with "
    "intake task (intake task batch, or intake task add --text …; the auri:workflows-and-checklist skill), then make "
    "this edit again."
)
SUBAGENT_TASK_WRITE_DENIAL = (
    "auri: only the main agent writes the session task list, so a subagent's intake task write is refused: this "
    "shell's WIGLEY_SESSION_ROW names the main agent's list. Leave the list alone and name what finished in your "
    "report; the main agent updates it."
)
CHECKLIST_REMINDER_RUNNING = (
    "auri: this turn did work and left the task list as it was. In progress: {running}. Run intake task done <id> for "
    "each one that finished. If the work waits on the user or a later turn, change nothing and leave the list out of "
    "your reply: the app shows it. Say only what the work waits on."
)
CHECKLIST_REMINDER = (
    "auri: this turn did work and left the task list as it was, with {open} open {noun}. Mark what finished with "
    "intake task done <id>. If the work waits on the user or a later turn, change nothing and leave the list out of "
    "your reply: the app shows it. Say only what the work waits on."
)
PLAN_REMINDER_RUNNING = (
    "auri: this turn did work and left the plan's tasks as they were. In progress: {running}. Set the Status and tick "
    "the box of each one that finished in the plan. If the work waits on the user or a later turn, change nothing and "
    "leave the plan out of your reply: the app shows its tasks. Say only what the work waits on."
)
PLAN_REMINDER = (
    "auri: this turn did work and left the plan's tasks as they were, with {open} open {noun}. Set the Status and tick "
    "the box of each finished task in the plan. If the work waits on the user or a later turn, change nothing and leave "
    "the plan out of your reply: the app shows its tasks. Say only what the work waits on."
)
COMPACT_STEP = "auri: this session's workflow step before the compaction: {step}."
COMPACT_LIST_HEADER = "auri: this session's task list before the compaction:"
COMPACT_LIST_FOOTER = (
    "Run intake task show when the list no longer matches the work in hand, and change it with intake task."
)
COMPACT_STEP_FOOTER = (
    "Report the step that matches the work in hand with set_workflow_step, and change the task list with intake task, "
    "in the same message as the next call."
)
COMPACT_PLAN_FOOTER = (
    "The plan's tasks are the list: set the Status and tick the box of each finished task in the plan, and write no "
    "session items."
)
COMPACT_PLAN_STEP_FOOTER = (
    "Report the step that matches the work in hand with set_workflow_step, and tick each finished task in the plan, "
    "in the same message as the next call."
)
COMPACT_LIST_CUT = "…"
COMPACT_NONE = "auri: this session has written no task list yet. Write it with intake task before your first edit."


def decide(mode: str, hook_input: dict, env, reply: dict | None) -> dict | None:
    """The hook output for `mode` given the app's `reply`, or None when this call prints nothing: no app row, a
    subagent, a repeated stop, a SessionStart other than a compaction, no well-formed reply, a stop the app says is due
    no reminder, or a list the session's workflow does not track."""
    if not is_gated(mode, hook_input, env) or not _is_checklist_reply(reply):
        return None
    if mode == "edit":
        return _deny(CHECKLIST_DENIAL) if reply["tracked"] and not reply["reported"] else None
    if mode == "stop":
        return _context("Stop", reminder_text(reply)) if reply["remind"] else None
    return _context("SessionStart", compact_text(reply)) if reply["tracked"] else None


def decide_bash(hook_input: dict) -> dict | None:
    """The denial of a subagent's Bash call that writes with `intake task`, or None for any other call. It needs no app
    and no row: every session ledger is a main agent's list."""
    tool_input = hook_input.get("tool_input")
    command = tool_input.get("command") if isinstance(tool_input, dict) else None
    if not _is_subagent(hook_input) or not isinstance(command, str) or not TASK_WRITE.search(command):
        return None
    return _deny(SUBAGENT_TASK_WRITE_DENIAL)


def reminder_text(reply: dict) -> str:
    """The turn-end reminder for a well-formed `reply`: the plan's texts when its list is the plan, else the list's;
    the running text naming every item in progress, else the open count. A running list item with no id goes unnamed,
    since only a ledger id names it to `intake task done`."""
    if reply["plan"]:
        named = [f"Task {entry['number']} \"{entry['text']}\"" for entry in reply["running"]]
    else:
        named = [f"{entry['id']} \"{entry['text']}\"" for entry in reply["running"] if entry.get("id") is not None]
    if named:
        template = PLAN_REMINDER_RUNNING if reply["plan"] else CHECKLIST_REMINDER_RUNNING
        return template.format(running=", ".join(named))
    template = PLAN_REMINDER if reply["plan"] else CHECKLIST_REMINDER
    noun = ("task" if reply["plan"] else "item") + ("" if reply["open"] == 1 else "s")
    return template.format(open=reply["open"], noun=noun)


def is_gated(mode: str, hook_input: dict, env) -> bool:
    """Whether this call asks the app at all: an app session's main agent, on a first stop or a compaction."""
    is_app_session = bool(env.get("WIGLEY_SESSION_ROW"))
    is_subagent = _is_subagent(hook_input)
    is_repeated_stop = mode == "stop" and hook_input.get("stop_hook_active") is True
    is_other_session_start = mode == "compact" and hook_input.get("source") != "compact"
    return is_app_session and not is_subagent and not is_repeated_stop and not is_other_session_start


def _is_subagent(hook_input: dict) -> bool:
    """Whether the call comes from a subagent: Claude Code sets `agent_id` in a subagent's hook input only."""
    agent_id = hook_input.get("agent_id")
    return isinstance(agent_id, str) and bool(agent_id)


def compact_text(reply: dict) -> str:
    """The compaction reminder for a well-formed `reply`: the step line when the session is on a reportable step,
    then the task list, or COMPACT_NONE when none was sent."""
    step = reply.get("step")
    opening = [COMPACT_STEP.format(step=step)] if step is not None else []
    if not reply["reported"]:
        footer = [] if step is None else [COMPACT_STEP_FOOTER]
        return "\n".join([*opening, COMPACT_NONE, *footer])
    if reply.get("plan"):
        footer = COMPACT_PLAN_FOOTER if step is None else COMPACT_PLAN_STEP_FOOTER
    else:
        footer = COMPACT_LIST_FOOTER if step is None else COMPACT_STEP_FOOTER
    return compact_list(reply["items"], opening, footer)


def compact_list(items: list[dict], opening: list[str], footer: str) -> str:
    """The `opening` lines, the list of `items` and `footer`, within CONTEXT_CAP: items dropped from the end, with one
    COMPACT_LIST_CUT line before the footer, when the whole text would pass it. A ledger item's note follows it on its
    own line."""
    lines = [item_line(item) + (f"\n  note: {item['note']}" if item.get("note") else "") for item in items]
    whole = "\n".join([*opening, COMPACT_LIST_HEADER, *lines, footer])
    if len(whole) <= CONTEXT_CAP:
        return whole
    kept = [*opening, COMPACT_LIST_HEADER]
    length = len("\n".join(kept)) + 1 + len(COMPACT_LIST_CUT) + 1 + len(footer)
    for line in lines:
        if length + len(line) + 1 > CONTEXT_CAP:
            break
        kept.append(line)
        length += len(line) + 1
    return "\n".join([*kept, COMPACT_LIST_CUT, footer])


def item_line(item: dict) -> str:
    """`- [<id> <state>] <text>` for a ledger item, `- [x] <text>`, `- [ ] <text> (in progress)` or `- [ ] <text>` for a
    plan task."""
    if item.get("id") is None:
        if item["done"]:
            return f"- [x] {item['text']}"
        return f"- [ ] {item['text']} (in progress)" if item.get("running") is True else f"- [ ] {item['text']}"
    state = "done" if item["done"] else "in progress" if item.get("running") is True else "pending"
    return f"- [{item['id']} {state}] {item['text']}"


def main(argv: list[str], stdin, stdout, env) -> int:
    """Runs the hook for `argv[0]` (`edit`, `bash`, `stop` or `compact`) on the JSON input in `stdin` (text or bytes);
    always returns 0, an exception reported on stderr only."""
    deadline = time.monotonic() + HOOK_DEADLINE_SECONDS
    try:
        output = _hook_output(argv, stdin, env, deadline)
    except Exception as error:
        print(f"checklist hook: {error!r}", file=sys.stderr)
        return 0
    if output is not None:
        stdout.write(json.dumps(output) + "\n")
    return 0


def _hook_output(argv: list[str], stdin, env, deadline: float) -> dict | None:
    mode = argv[0] if argv else None
    if mode not in MODES:
        return None
    try:
        hook_input = json.loads(stdin.read())
    except ValueError:
        return None
    if not isinstance(hook_input, dict):
        return None
    if mode == "bash":
        return decide_bash(hook_input)
    if not is_gated(mode, hook_input, env):
        return None
    channel = hook_client.app_channel(env)
    if channel is None:
        return None
    hello = hook_client.session_hello(CHECKLIST_HOOK, hook_input, env)
    reply = hook_client.ask_app_reply(channel, hello, {"mode": mode}, deadline)
    return decide(mode, hook_input, env, reply)


def _is_checklist_reply(reply) -> bool:
    """Whether `reply` holds bools `reported`, `tracked`, `remind` and `plan`, an int `open`, a list of items each with
    a str `text`, a bool `done`, and an optional bool `running`, str `id` and str-or-None `note`, a `step` that is a
    str or None (an app from before `step` sends none), and a `running` list whose every entry has an int `number`, a
    str `text` and an optional `id` that is a str or None."""
    if not isinstance(reply, dict):
        return False
    items = reply.get("items")
    are_flags = all(isinstance(reply.get(key), bool) for key in ("reported", "tracked", "remind", "plan"))
    is_open_count = _is_int(reply.get("open"))
    is_item_list = isinstance(items, list) and all(_is_item(item) for item in items)
    is_step = reply.get("step") is None or isinstance(reply.get("step"), str)
    running = reply.get("running")
    is_running = isinstance(running, list) and all(_is_running(entry) for entry in running)
    return are_flags and is_open_count and is_item_list and is_step and is_running


def _is_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_running(running) -> bool:
    return (
        isinstance(running, dict)
        and _is_int(running.get("number"))
        and isinstance(running.get("text"), str)
        and _is_str_or_none(running.get("id"))
    )


def _is_item(item) -> bool:
    return (
        isinstance(item, dict)
        and isinstance(item.get("text"), str)
        and isinstance(item.get("done"), bool)
        and isinstance(item.get("running", False), bool)
        and ("id" not in item or isinstance(item["id"], str))
        and _is_str_or_none(item.get("note"))
    )


def _is_str_or_none(value) -> bool:
    return value is None or isinstance(value, str)


def _deny(reason: str) -> dict:
    return {"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                                   "permissionDecisionReason": reason}}


def _context(event: str, text: str) -> dict:
    return {"hookSpecificOutput": {"hookEventName": event, "additionalContext": text}}


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], sys.stdin.buffer, sys.stdout, os.environ))
