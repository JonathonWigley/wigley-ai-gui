"""The manager agent guard for app sessions: `hook.py` runs before each Agent, Bash, Edit, Write, MultiEdit,
NotebookEdit, Read, Grep, Glob, WebSearch and WebFetch call and asks the app's `managers.agentGuard` hook handler, which
guards only a real manager's main agent. A session whose environment carries `WIGLEY_SESSION_WORKER` (the worker
role's `claude.settings.json` `env` sets it) asks nothing, so a worker's call makes no round trip, unless its row is
listed in the app's `manager-rows.json`, `{"rows": [row id, ...]}` in the endpoint folder: a session tagged manager
while its process runs keeps the flag until it restarts. A session without the flag asks, so a missing role file
leaves a manager guarded. For an Agent call that would run in the foreground (`run_in_background` not
true) it rewrites the call to run in the background when the app says so, so a manager's turn is never held by a
subagent (managers/D33). A Bash call running git, `wigley-push` or transport, and a file edit, can be denied with the
app's `refuse` text, so a manager does no repo work itself; a Bash line naming a lookup program is sent to the app to be
counted. A Read, Grep, Glob, WebSearch or WebFetch call asks in `lookup` mode; for it and for a Bash lookup the app
counts the turn's lookups, and past the manager's limit answers a `nudge` once per turn, which the hook adds to the
agent's context without deciding the call.
It prints one JSON line or nothing, and always exits 0; a session with no app row, a subagent, a call with nothing to
ask about, and a session whose app is away or does not answer within HOOK_DEADLINE_SECONDS get nothing.
relay/README.md § The relay holds the wire. Standard library only.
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
import start_app  # noqa: E402
from hook_client import HOOK_DEADLINE_SECONDS  # noqa: E402

AGENT_GUARD_HOOK = "managers.agentGuard"

# Set, by the worker role's settings, in every session that starts as no manager; the guard asks nothing there unless
# MANAGER_ROWS_FILE lists the row.
WORKER_ENV = "WIGLEY_SESSION_WORKER"
MANAGER_ROWS_FILE = "manager-rows.json"

CONTEXT_TEXT = (
    "This Agent call was moved to the background: a manager never blocks on a subagent (managers/D33). Its result "
    "arrives as a completion notice; carry on with the user meanwhile."
)

# A Bash command asks the app only when it holds one of these words; the app's command matcher decides. Each program
# of agent-guard.ts GUARDED_COMMANDS and LOOKUP_COMMANDS must be here.
GUARDED_WORDS = re.compile(
    r"\b(git|wigley-push|transport|cat|head|tail|sed|grep|rg|find|ls|wc|jq|transcript-recall|transcript-search"
    r"|research|decision|intake)\b"
)

# Each file-edit tool and the `tool_input` field naming the file it writes.
WRITE_TOOLS = {"Edit": "file_path", "Write": "file_path", "MultiEdit": "file_path", "NotebookEdit": "notebook_path"}

# The tools whose every call is a lookup.
LOOKUP_TOOLS = {"Read", "Grep", "Glob", "WebSearch", "WebFetch"}


def rewrite(tool_input: dict) -> dict:
    """The PreToolUse output that runs the call `tool_input` describes in the background, its other fields kept."""
    return {
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "updatedInput": {**tool_input, "run_in_background": True},
            "additionalContext": CONTEXT_TEXT,
        }
    }


def deny(reason: str) -> dict:
    """The PreToolUse output that refuses the call, giving the agent `reason`."""
    return {"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                                   "permissionDecisionReason": reason}}


def nudge(text: str) -> dict:
    """The PreToolUse output that adds `text` to the agent's context and leaves the call to run as asked."""
    return {"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": text}}


def foreground_input(hook_input: dict, env) -> dict | None:
    """The tool input of an app session's main-agent Agent call that would run in the foreground; None otherwise."""
    tool_input = hook_input.get("tool_input")
    if hook_input.get("tool_name") != "Agent" or not isinstance(tool_input, dict):
        return None
    if not _is_main_agent_of_app_session(hook_input, env) or tool_input.get("run_in_background") is True:
        return None
    return tool_input


def guard_request(hook_input: dict, env) -> dict | None:
    """The app request for an app session's main-agent Bash call holding a guarded word, `{"mode": "bash", "command",
    "cwd"}`, file edit, `{"mode": "write", "path"}` with a relative path joined onto the input's `cwd`, or lookup tool
    call, `{"mode": "lookup"}`; None for any other call, and for one with no command or path."""
    tool_input = hook_input.get("tool_input")
    if not isinstance(tool_input, dict) or not _is_main_agent_of_app_session(hook_input, env):
        return None
    tool_name = hook_input.get("tool_name")
    if tool_name in LOOKUP_TOOLS:
        return {"mode": "lookup"}
    cwd = hook_input.get("cwd")
    if tool_name == "Bash":
        command = tool_input.get("command")
        if not isinstance(command, str) or not GUARDED_WORDS.search(command):
            return None
        return {"mode": "bash", "command": command, "cwd": cwd}
    field = WRITE_TOOLS.get(tool_name) if isinstance(tool_name, str) else None
    path = tool_input.get(field) if field is not None else None
    if not isinstance(path, str) or not path:
        return None
    if not os.path.isabs(path) and isinstance(cwd, str):
        path = os.path.join(cwd, path)
    return {"mode": "write", "path": path}


def main(stdin, stdout, env) -> int:
    """Runs the hook on the JSON input in `stdin` (text or bytes); always returns 0, an exception reported on stderr
    only."""
    deadline = time.monotonic() + HOOK_DEADLINE_SECONDS
    try:
        output = _hook_output(stdin, env, deadline)
    except Exception as error:
        print(f"agent-guard hook: {error!r}", file=sys.stderr)
        return 0
    if output is not None:
        stdout.write(json.dumps(output) + "\n")
    return 0


def _is_main_agent_of_app_session(hook_input: dict, env) -> bool:
    agent_id = hook_input.get("agent_id")
    is_subagent = isinstance(agent_id, str) and bool(agent_id)
    if not env.get("WIGLEY_SESSION_ROW") or is_subagent:
        return False
    return not env.get(WORKER_ENV) or _is_listed_manager(env)


def _is_listed_manager(env) -> bool:
    try:
        listed = json.loads((start_app.endpoint_dir(env) / MANAGER_ROWS_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    rows = listed.get("rows") if isinstance(listed, dict) else None
    return isinstance(rows, list) and env.get("WIGLEY_SESSION_ROW") in rows


def _hook_output(stdin, env, deadline: float) -> dict | None:
    try:
        hook_input = json.loads(stdin.read())
    except ValueError:
        return None
    if not isinstance(hook_input, dict):
        return None
    tool_input = foreground_input(hook_input, env)
    request = {"mode": "agent"} if tool_input is not None else guard_request(hook_input, env)
    if request is None:
        return None
    channel = hook_client.app_channel(env)
    if channel is None:
        return None
    hello = hook_client.session_hello(AGENT_GUARD_HOOK, hook_input, env)
    reply = hook_client.ask_app_reply(channel, hello, request, deadline)
    if not isinstance(reply, dict):
        return None
    if tool_input is not None:
        return rewrite(tool_input) if reply.get("background") is True else None
    refuse = reply.get("refuse")
    if isinstance(refuse, str) and refuse.strip():
        return deny(refuse)
    text = reply.get("nudge")
    return nudge(text) if isinstance(text, str) and text.strip() else None


if __name__ == "__main__":
    sys.exit(main(sys.stdin.buffer, sys.stdout, os.environ))
