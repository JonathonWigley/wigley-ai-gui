"""The manager completion hook for app sessions: `hook.py stop` asks the app's `managers.completionCheck` hook handler,
with the turn's last assistant text as `reply` when Claude Code gives one, whether the turn that just ended should be
sent back once (to tell the user, or to name a stop hold), and prints the block the app's reminder text makes. It
prints one JSON line or nothing, and always exits 0; a session with no app row, a subagent, a repeated
stop, and a session whose app is away or does not answer within HOOK_DEADLINE_SECONDS get nothing. relay/README.md
§ The relay holds the wire. Standard library only.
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

COMPLETION_CHECK_HOOK = "managers.completionCheck"
MODES = ("stop",)


def decide(reply) -> dict | None:
    """The Stop block for the app's `reply`, or None when it is not `remind: true` with a non-blank `text`."""
    if not isinstance(reply, dict) or reply.get("remind") is not True:
        return None
    text = reply.get("text")
    if not isinstance(text, str) or not text.strip():
        return None
    return {"decision": "block", "reason": text}


def is_gated(hook_input: dict, env) -> bool:
    """Whether this stop asks the app at all: an app session's main agent, on a first stop in a row."""
    is_app_session = bool(env.get("WIGLEY_SESSION_ROW"))
    agent_id = hook_input.get("agent_id")
    is_subagent = isinstance(agent_id, str) and bool(agent_id)
    is_repeated_stop = hook_input.get("stop_hook_active") is True
    return is_app_session and not is_subagent and not is_repeated_stop


def main(argv: list[str], stdin, stdout, env) -> int:
    """Runs the hook for `argv[0]` (`stop`) on the JSON input in `stdin` (text or bytes); always returns 0, an
    exception reported on stderr only."""
    deadline = time.monotonic() + HOOK_DEADLINE_SECONDS
    try:
        output = _hook_output(argv, stdin, env, deadline)
    except Exception as error:
        print(f"completion-check hook: {error!r}", file=sys.stderr)
        return 0
    if output is not None:
        stdout.write(json.dumps(output) + "\n")
    return 0


def _hook_output(argv: list[str], stdin, env, deadline: float) -> dict | None:
    if not argv or argv[0] not in MODES:
        return None
    try:
        hook_input = json.loads(stdin.read())
    except ValueError:
        return None
    if not isinstance(hook_input, dict) or not is_gated(hook_input, env):
        return None
    channel = hook_client.app_channel(env)
    if channel is None:
        return None
    hello = hook_client.session_hello(COMPLETION_CHECK_HOOK, hook_input, env)
    return decide(hook_client.ask_app_reply(channel, hello, request_of(hook_input), deadline))


def request_of(hook_input: dict) -> dict:
    """The request line: the stop mode, and the turn's last assistant text as `reply` when the input carries one."""
    reply = hook_input.get("last_assistant_message")
    return {"mode": "stop", "reply": reply} if isinstance(reply, str) else {"mode": "stop"}


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], sys.stdin.buffer, sys.stdout, os.environ))
