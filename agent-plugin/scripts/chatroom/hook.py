"""Kept one release so a live session whose `hooks.json` was read before the update, and so still runs this path from
the new plugin root, keeps working: `scripts/board/hook.py` replaced it. Reads no stdin, prints nothing, exits 0.
"""

import sys

if __name__ == "__main__":
    sys.exit(0)
