# 03 — The tool hook

Status: done
Rung: standard · default
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `agent-plugin/scripts/pauses/hook.py` · create `agent-plugin/scripts/pauses/tests/__init__.py` · test `agent-plugin/scripts/pauses/tests/test_hook.py` · modify `agent-plugin/hooks/hooks.json` · modify `agent-plugin/scripts/relay/README.md` · modify `README.md`
Trees:     wigley-ai-gui@main
Consumes:  `hook_client.app_channel`, `session_hello` and `ask_app_reply` in `agent-plugin/scripts/relay/hook_client.py`
Produces:  the hook `pauses.toolEnded`, request `{ "toolUseId": str, "tool": str }`, reply `{ "text"?: str }`, in `agent-plugin/scripts/pauses/hook.py`
Decisions:
- It runs on `PostToolUse` and `PostToolUseFailure` with no matcher, so on every tool, in the shape of the other
  entries: `python3 … || true`, timeout 5.
- It asks only with `WIGLEY_SESSION_ROW` set and a non-empty `tool_use_id`, subagents included, and prints
  `{"hookSpecificOutput": {"hookEventName": <the input's hook_event_name>, "additionalContext": <text>}}` for a non-empty
  `text`. Else it prints nothing. It always exits 0.
- `hooks.json`'s description, the relay README's list of hooks and the README's hook table name it, the last with both
  events and `scripts/pauses/` in backticks (`scripts/readme-coverage.test.mts` checks it).

## Checks

- C1: the reply's text comes out under the event that fired, for both events and with an `agent_id` · shown by: cases in `test_hook.py`
  Proof: test_the_reply_text_comes_out_under_the_event_that_fired, both events, one with an agent_id
  Review: proven · test_hook.py compares the whole output for both events, one with an agent_id; 3 tests pass · reviewer
- C2: no app, no reply, a refused reply and a session the app did not start each print nothing and exit 0 · shown by: cases in `test_hook.py`
  Proof: test_asks_nothing and test_no_text_from_the_app_prints_nothing
  Review: proven · test_hook.py: seven inputs ask nothing and six answers print nothing, each with exit 0 · reviewer
- C3: it adds under 100 ms to a tool call when nothing is owed · shown by: the median of 20 timed runs against a live channel in 05
  Proof: 46 ms median of 20 against a stand-in channel; the live channel is timed in 05
  Proof: live channel timing: see 05 C3, median 42 to 50 ms
  Review: proven · 05 C3's live timing, median 42 to 50 ms at normal load; 20 runs of my own with no app took 38 ms, so nearly all of it is Python starting · reviewer, live run
