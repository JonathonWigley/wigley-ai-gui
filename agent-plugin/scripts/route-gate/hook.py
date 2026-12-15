"""The manager route gate for app sessions: `hook.py stop` asks the app's `managers.routeGate` hook handler whether a
manager may end its turn while a message the user sent it is still captured and not routed, and prints the block the
app's reminder text makes. It prints one JSON line or nothing, and always exits 0; a session with no app row, a
subagent, and a session whose app is away or does not answer within HOOK_DEADLINE_SECONDS get nothing. A stop that
continues a block asks again, since the gate's second nudge comes on it. relay/README.md § The relay holds the wire.
Standard library only.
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

ROUTE_GATE_HOOK = "managers.routeGate"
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
    """Whether this stop asks the app at all: an app session's main agent."""
    is_app_session = bool(env.get("WIGLEY_SESSION_ROW"))
    agent_id = hook_input.get("agent_id")
    is_subagent = isinstance(agent_id, str) and bool(agent_id)
    return is_app_session and not is_subagent


def main(argv: list[str], stdin, stdout, env) -> int:
    """Runs the hook for `argv[0]` (`stop`) on the JSON input in `stdin` (text or bytes); always returns 0, an
    exception reported on stderr only."""
    deadline = time.monotonic() + HOOK_DEADLINE_SECONDS
    try:
        output = _hook_output(argv, stdin, env, deadline)
    except Exception as error:
        print(f"route-gate hook: {error!r}", file=sys.stderr)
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
    hello = hook_client.session_hello(ROUTE_GATE_HOOK, hook_input, env)
    return decide(hook_client.ask_app_reply(channel, hello, {"mode": "stop"}, deadline))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], sys.stdin.buffer, sys.stdout, os.environ))
