"""The manager agent guard for app sessions: `hook.py` runs before each Agent call and, when the app's
`managers.agentGuard` hook handler says the session is a manager, rewrites a foreground call (`run_in_background` not
true) to run in the background, so a manager's turn is never held by a subagent (managers/D33). It prints one JSON line
or nothing, and always exits 0; a background call, a session with no app row, a subagent, and a session whose app is
away or does not answer within HOOK_DEADLINE_SECONDS get nothing. relay/README.md § The relay holds the wire. Standard
library only.
"""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "relay"))

import hook_client  # noqa: E402
from hook_client import HOOK_DEADLINE_SECONDS  # noqa: E402

AGENT_GUARD_HOOK = "managers.agentGuard"

CONTEXT_TEXT = (
    "This Agent call was moved to the background: a manager never blocks on a subagent (managers/D33). Its result "
    "arrives as a completion notice; carry on with the user meanwhile."
)


def rewrite(tool_input: dict) -> dict:
    """The PreToolUse output that runs the call `tool_input` describes in the background, its other fields kept."""
    return {
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "updatedInput": {**tool_input, "run_in_background": True},
            "additionalContext": CONTEXT_TEXT,
        }
    }


def foreground_input(hook_input: dict, env) -> dict | None:
    """The tool input of an app session's main-agent Agent call that would run in the foreground; None otherwise."""
    is_app_session = bool(env.get("WIGLEY_SESSION_ROW"))
    agent_id = hook_input.get("agent_id")
    is_subagent = isinstance(agent_id, str) and bool(agent_id)
    tool_input = hook_input.get("tool_input")
    if hook_input.get("tool_name") != "Agent" or not isinstance(tool_input, dict):
        return None
    if not is_app_session or is_subagent or tool_input.get("run_in_background") is True:
        return None
    return tool_input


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


def _hook_output(stdin, env, deadline: float) -> dict | None:
    try:
        hook_input = json.loads(stdin.read())
    except ValueError:
        return None
    if not isinstance(hook_input, dict):
        return None
    tool_input = foreground_input(hook_input, env)
    if tool_input is None:
        return None
    channel = hook_client.app_channel(env)
    if channel is None:
        return None
    hello = hook_client.session_hello(AGENT_GUARD_HOOK, hook_input, env)
    reply = hook_client.ask_app_reply(channel, hello, {"mode": "agent"}, deadline)
    if not isinstance(reply, dict) or reply.get("background") is not True:
        return None
    return rewrite(tool_input)


if __name__ == "__main__":
    sys.exit(main(sys.stdin.buffer, sys.stdout, os.environ))
