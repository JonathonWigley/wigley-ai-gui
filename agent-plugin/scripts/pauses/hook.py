from __future__ import annotations

import os
import sys

TOOL_ENDED_HOOK = "pauses.toolEnded"


def main(stdin, stdout, env) -> int:
    try:
        raw_input = stdin.read()
        if env.get("WIGLEY_SESSION_ROW"):
            _add_owed_text(raw_input, stdout, env)
    except Exception as error:
        print(f"pauses hook: {error!r}", file=sys.stderr)
    return 0


def _add_owed_text(raw_input, stdout, env) -> None:
    import json

    try:
        hook_input = json.loads(raw_input)
    except ValueError:
        return
    if not isinstance(hook_input, dict):
        return
    tool_use_id = hook_input.get("tool_use_id")
    if not isinstance(tool_use_id, str) or not tool_use_id:
        return

    sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), os.pardir, "relay"))
    import time

    import hook_client

    deadline = time.monotonic() + hook_client.HOOK_DEADLINE_SECONDS
    channel = hook_client.app_channel(env)
    if channel is None:
        return
    hello = hook_client.session_hello(TOOL_ENDED_HOOK, hook_input, env)
    request = {"toolUseId": tool_use_id, "tool": hook_input.get("tool_name"),
               "durationMs": hook_input.get("duration_ms")}
    reply = hook_client.ask_app_reply(channel, hello, request, deadline)
    text = None if reply is None else reply.get("text")
    if not isinstance(text, str) or not text:
        return
    output = {"hookEventName": hook_input.get("hook_event_name"), "additionalContext": text}
    stdout.write(json.dumps({"hookSpecificOutput": output}) + "\n")


if __name__ == "__main__":
    sys.exit(main(sys.stdin.buffer, sys.stdout, os.environ))
