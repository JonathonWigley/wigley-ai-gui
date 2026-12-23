from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "relay"))

import hook_client  # noqa: E402
from hook_client import HOOK_DEADLINE_SECONDS  # noqa: E402

BASH_CALL_HOOK = "checks.bashCall"


def request_from_input(hook_input: dict) -> dict | None:
    if not isinstance(hook_input, dict) or hook_input.get("tool_name") != "Bash":
        return None
    tool_use_id = hook_input.get("tool_use_id")
    cwd = hook_input.get("cwd")
    has_tool_use_id = isinstance(tool_use_id, str) and bool(tool_use_id)
    has_cwd = isinstance(cwd, str) and bool(cwd)
    if not has_tool_use_id or not has_cwd:
        return None
    return {"toolUseId": tool_use_id, "cwd": cwd}


def main(stdin, env) -> int:
    deadline = time.monotonic() + HOOK_DEADLINE_SECONDS
    try:
        _report_bash_call(stdin, env, deadline)
    except Exception as error:
        print(f"checks hook: {error!r}", file=sys.stderr)
    return 0


def _report_bash_call(stdin, env, deadline: float) -> None:
    try:
        hook_input = json.loads(stdin.read())
    except ValueError:
        return
    channel = hook_client.app_channel(env)
    if channel is None:
        return
    request = request_from_input(hook_input)
    if request is None:
        return
    hello = hook_client.session_hello(BASH_CALL_HOOK, hook_input, env)
    hook_client.ask_app_reply(channel, hello, request, deadline)


if __name__ == "__main__":
    sys.exit(main(sys.stdin.buffer, os.environ))
