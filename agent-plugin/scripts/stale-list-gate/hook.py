"""The stale-list gate for app sessions: `hook.py stop` asks the app's `workflow.staleListGate` hook handler whether the
main agent may end its turn while its task list is stale, and prints the block the app's reminder text makes. It
prints one JSON line or nothing, and always exits 0; a session with no app row, a subagent, and a session whose app is
away or does not answer within HOOK_DEADLINE_SECONDS get nothing. A stop that continues a block asks again, since the
app keeps the streak. The run is `relay/hook_client.py`'s `run_stop_hook`; relay/README.md § The relay holds the wire.
Standard library only.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "relay"))

import hook_client  # noqa: E402

STALE_LIST_GATE_HOOK = "workflow.staleListGate"


def main(argv: list[str], stdin, stdout, env) -> int:
    """Runs the hook for `argv[0]` (`stop`) on the JSON input in `stdin`; always returns 0."""
    return hook_client.run_stop_hook(STALE_LIST_GATE_HOOK, "stale-list-gate", argv, stdin, stdout, env)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], sys.stdin.buffer, sys.stdout, os.environ))
