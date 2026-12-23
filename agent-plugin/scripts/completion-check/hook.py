"""The manager completion hook for app sessions: `hook.py stop` asks the app's `managers.completionCheck` hook handler
whether a manager's turn that took in a worker's done or blocked result should be sent back once to tell the user, and
prints the block the app's reminder text makes. It prints one JSON line or nothing, and always exits 0; a session with
no app row, a subagent, a repeated stop, and a session whose app is away or does not answer within
HOOK_DEADLINE_SECONDS get nothing. The run is `relay/hook_client.py`'s `run_stop_hook` with `once`; relay/README.md
§ The relay holds the wire. Standard library only.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "relay"))

import hook_client  # noqa: E402

COMPLETION_CHECK_HOOK = "managers.completionCheck"


def main(argv: list[str], stdin, stdout, env) -> int:
    """Runs the hook for `argv[0]` (`stop`) on the JSON input in `stdin`; always returns 0."""
    return hook_client.run_stop_hook(COMPLETION_CHECK_HOOK, "completion-check", argv, stdin, stdout, env, once=True)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], sys.stdin.buffer, sys.stdout, os.environ))
