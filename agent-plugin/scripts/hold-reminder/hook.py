"""The stop hold's reminder hook for app sessions: `hook.py stop` asks the app's `managers.holdReminder` hook handler,
with the turn's last assistant text as `reply` when Claude Code gives one, whether a held manager's reply named the
stop hold, so a reply that did not is sent back once, and prints the block the app's reminder text makes. It
prints one JSON line or nothing, and always exits 0; a session with no app row, a subagent, a repeated
stop, and a session whose app is away or does not answer within HOOK_DEADLINE_SECONDS get nothing. The run is
`relay/hook_client.py`'s `run_stop_hook` with `once`; relay/README.md § The relay holds the wire. Standard library
only.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "relay"))

import hook_client  # noqa: E402

HOLD_REMINDER_HOOK = "managers.holdReminder"


def main(argv: list[str], stdin, stdout, env) -> int:
    """Runs the hook for `argv[0]` (`stop`) on the JSON input in `stdin`; always returns 0."""
    return hook_client.run_stop_hook(HOLD_REMINDER_HOOK, "hold-reminder", argv, stdin, stdout, env, once=True,
                                     request_of=request_of)


def request_of(hook_input: dict) -> dict:
    """The request line: the stop mode, and the turn's last assistant text as `reply` when the input carries one."""
    reply = hook_input.get("last_assistant_message")
    return {"mode": "stop", "reply": reply} if isinstance(reply, str) else {"mode": "stop"}


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], sys.stdin.buffer, sys.stdout, os.environ))
