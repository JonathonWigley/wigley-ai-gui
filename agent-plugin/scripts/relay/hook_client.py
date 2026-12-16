"""The client side of a relay hook call, shared by the `auri` hook scripts: the hook hello, the app's channel, and one
request answered by one reply line within a deadline. README.md § The relay (Hook calls) holds the wire. Standard
library only.
"""

from __future__ import annotations

import json
import sys
import time

import endpoint
import start_app

HOOK_DEADLINE_SECONDS = 3.0


def app_channel(env) -> str | None:
    """The channel the app's endpoint file names, or None when there is no readable endpoint file."""
    return endpoint.channel_path(start_app.endpoint_dir(env))


def session_hello(hook: str, hook_input: dict, env) -> dict:
    """The hook hello for the session `hook_input` and `env` describe, asking the handler named `hook`."""
    session_id = hook_input.get("session_id")
    return {
        "protocol": endpoint.HOOK_PROTOCOL,
        "session_id": session_id if isinstance(session_id, str) else None,
        "project_dir": env.get("CLAUDE_PROJECT_DIR") or hook_input.get("cwd"),
        "harness": "claude",
        "config_dir": env.get("CLAUDE_CONFIG_DIR") or None,
        "row_id": env.get("WIGLEY_SESSION_ROW") or None,
        "hook": hook,
    }


def ask_app_reply(channel: str, hello: dict, request: dict, deadline: float) -> dict | None:
    """Sends `hello` and `request` on `channel` and returns the `reply` object of the app's `{"ok": true, "reply":
    {...}}` line; None when the app refuses, the channel fails, or the line is not complete by `deadline` (a
    time.monotonic() value)."""
    time_left = deadline - time.monotonic()
    if time_left <= 0:
        return None
    try:
        connection = endpoint.open_channel(channel, timeout=time_left)
    except OSError:
        return None
    try:
        for message in (hello, request):
            if not _set_time_left(connection, deadline):
                return None
            connection.write(json.dumps(message).encode() + b"\n")
        line = _read_line(connection, deadline)
    except OSError:
        return None
    finally:
        connection.close()
    return None if line is None else _reply_object(line)


def _set_time_left(connection, deadline: float) -> bool:
    """Bounds the channel's next call by the time left; False when none is left."""
    time_left = deadline - time.monotonic()
    if time_left <= 0:
        return False
    connection.set_timeout(time_left)
    return True


def _read_line(connection, deadline: float) -> bytes | None:
    """The first line the app sends, without its newline; None when the channel closes or `deadline` passes first."""
    received = b""
    while b"\n" not in received:
        if not _set_time_left(connection, deadline):
            return None
        chunk = connection.read()
        if not chunk:
            return None
        received += chunk
    return received.split(b"\n", 1)[0]


def _reply_object(line: bytes) -> dict | None:
    try:
        answer = json.loads(line)
    except ValueError:
        return None
    is_answered = isinstance(answer, dict) and answer.get("ok") is True and isinstance(answer.get("reply"), dict)
    return answer["reply"] if is_answered else None


def decide_stop(reply) -> dict | None:
    """The Stop block for the app's `reply`, or None when it is not `remind: true` with a non-blank `text`."""
    if not isinstance(reply, dict) or reply.get("remind") is not True:
        return None
    text = reply.get("text")
    if not isinstance(text, str) or not text.strip():
        return None
    return {"decision": "block", "reason": text}


def is_gated_stop(hook_input: dict, env, once: bool = False) -> bool:
    """Whether a stop asks the app at all: an app session's main agent, and with `once` only on a stop that does not
    continue a block (`stop_hook_active` not true)."""
    is_app_session = bool(env.get("WIGLEY_SESSION_ROW"))
    agent_id = hook_input.get("agent_id")
    is_subagent = isinstance(agent_id, str) and bool(agent_id)
    is_skipped_repeat = once and hook_input.get("stop_hook_active") is True
    return is_app_session and not is_subagent and not is_skipped_repeat


def stop_request(hook_input: dict) -> dict:
    """The Stop request line `run_stop_hook` sends by default: the stop mode alone."""
    return {"mode": "stop"}


def run_stop_hook(hook_id: str, label: str, argv: list[str], stdin, stdout, env, once: bool = False,
                  request_of=stop_request) -> int:
    """Runs a Stop hook for `argv[0]` (`stop`) on the JSON input in `stdin` (text or bytes): asks the app's `hook_id`
    handler with the request `request_of(hook_input)` builds and prints the block its reply makes, one JSON line or
    nothing. With `once`, a stop that continues a block (`stop_hook_active` true) asks nothing. Always returns 0; an
    exception is reported on stderr as `label hook: ...` only."""
    deadline = time.monotonic() + HOOK_DEADLINE_SECONDS
    try:
        output = _stop_output(hook_id, argv, stdin, env, deadline, once, request_of)
    except Exception as error:
        print(f"{label} hook: {error!r}", file=sys.stderr)
        return 0
    if output is not None:
        stdout.write(json.dumps(output) + "\n")
    return 0


def _stop_output(hook_id: str, argv: list[str], stdin, env, deadline: float, once: bool, request_of) -> dict | None:
    if not argv or argv[0] != "stop":
        return None
    try:
        hook_input = json.loads(stdin.read())
    except ValueError:
        return None
    if not isinstance(hook_input, dict) or not is_gated_stop(hook_input, env, once):
        return None
    channel = app_channel(env)
    if channel is None:
        return None
    hello = session_hello(hook_id, hook_input, env)
    return decide_stop(ask_app_reply(channel, hello, request_of(hook_input), deadline))
