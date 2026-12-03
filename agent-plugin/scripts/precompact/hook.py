"""The PreCompact hook for app sessions: prints steering text that Claude Code adds to the compaction instructions, so
the summary keeps the intake, form round, look and workflow state a manager or worker needs afterwards. A session with
no app row (`WIGLEY_SESSION_ROW`) gets nothing. It never blocks a compaction: it prints no JSON and always exits 0.
Standard library only.
"""

from __future__ import annotations

import os
import sys

STEERING_TEXT = (
    "Keep these in the summary, with every id and path exactly as written:\n"
    "- every intake id this session opened or changed, with its request and state\n"
    "- every form round id this session sent, holds or reviews, with its state (held, passed, answered, sent back) "
    "and the look attempt count recorded for it\n"
    "- for look work in hand: the reference and layout-mock paths, the last render paths, and the critic's last "
    "verdict line\n"
    "- the workflow step, the plan folder path, and each open question to another session with its answer-by time\n"
)


def main(stdin, stdout, env) -> int:
    """Prints the steering text for an app session and nothing otherwise; always returns 0."""
    try:
        stdin.read()
        if env.get("WIGLEY_SESSION_ROW"):
            stdout.write(STEERING_TEXT)
    except Exception as error:
        print(f"precompact hook: {error}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.stdin.buffer, sys.stdout, os.environ))
