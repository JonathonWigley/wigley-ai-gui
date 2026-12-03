"""The look-checks hook: denies an ask_round form whose images fail a look check or whose design question shows a
render with no reference; see README.md. Standard library only."""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

import looks

# Spent on the pixel checks, inside the hook's 5-second timeout.
LOOKS_BUDGET_SECONDS = 2


def main(stdin, stdout, env, state_dir: Path | None = None, clock=time.monotonic,
         thumbnail=looks.sips_thumbnail) -> int:
    """Prints the deny line for an `ask_round` call that fails a look check, and nothing otherwise; always returns 0,
    an exception reported on stderr only. A `state_dir` of None keeps the once-per-heading state under the system temp
    folder."""
    try:
        reason = looks.denial(json.loads(stdin.read()), state_dir, LOOKS_BUDGET_SECONDS, clock, thumbnail)
    except Exception as error:
        print(f"look-checks hook: {error!r}", file=sys.stderr)
        return 0
    if reason is not None:
        stdout.write(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse",
                                                        "permissionDecision": "deny",
                                                        "permissionDecisionReason": reason}}) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.stdin.buffer, sys.stdout, os.environ))
