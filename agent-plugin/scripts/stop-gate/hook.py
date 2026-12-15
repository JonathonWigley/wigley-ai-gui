"""The worker stop gate for app sessions: `hook.py stop` asks the app's `managers.stopGate` hook handler whether a
manager's worker may stop, and prints the block the app's reason text makes. It prints one JSON line or nothing, and
always exits 0; a session with no app row, a subagent, and a session whose app is away or does not answer within
HOOK_DEADLINE_SECONDS get nothing. A stop that continues a block asks again, since the gate's second nudge comes on
it. The run is `relay/hook_client.py`'s `run_stop_hook`; relay/README.md § The relay holds the wire. Standard library
only.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "relay"))

import hook_client  # noqa: E402

STOP_GATE_HOOK = "managers.stopGate"


def main(argv: list[str], stdin, stdout, env) -> int:
    """Runs the hook for `argv[0]` (`stop`) on the JSON input in `stdin`; always returns 0."""
    return hook_client.run_stop_hook(STOP_GATE_HOOK, "stop-gate", argv, stdin, stdout, env)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], sys.stdin.buffer, sys.stdout, os.environ))
