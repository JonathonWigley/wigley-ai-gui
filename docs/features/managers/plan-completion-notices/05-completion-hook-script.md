# 05 — Completion-check Stop hook script

Status: not started
Type: Task
Rung: standard · follows `agent-plugin/scripts/look-checks/hook.py` and `scripts/checklist/hook.py stop`; the reply shape is pinned
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `agent-plugin/scripts/completion-check/hook.py` · test `agent-plugin/scripts/completion-check/tests/test_hook.py` · modify `agent-plugin/hooks/hooks.json`
Consumes:  `hook_client.app_channel`, `session_hello`, `ask_app_reply` (`agent-plugin/scripts/relay/hook_client.py`); handler name `managers.completionCheck` and reply `{ remind, text? }` (pinned in plan.md, built in 03)
Produces:  none
Decisions:
- Re-read https://code.claude.com/docs/en/hooks § Stop first and confirm the block output and `stop_hook_active`
  (plan.md Preconditions); a difference changes this task before code is written.
- `hook.py stop`: gated like `checklist/hook.py`'s `is_gated` for stop — `WIGLEY_SESSION_ROW` set, not a subagent
  (`agent_id` absent), and `stop_hook_active` not `true` (so it blocks at most once in a row). Gated in: ask the app
  with `{ "mode": "stop" }` under handler `managers.completionCheck` within `HOOK_DEADLINE_SECONDS`; when the reply has
  `remind: true` and a non-blank `text`, print `{"decision": "block", "reason": <text>}`. Every other path —
  gated out, no channel, no reply, `ok: false`, malformed reply — prints nothing. Always exit 0, stdlib only.
- `hooks.json`: a second command in the existing `Stop` entry's `hooks` array:
  `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/completion-check/hook.py" stop || true`, `timeout: 5`.
GIVEN a manager stop and an app reply `{remind: true, text: "T"}` WHEN the hook runs THEN stdout is `{"decision": "block", "reason": "T"}`
GIVEN reply `{remind: false}` WHEN it runs THEN stdout is empty
GIVEN `stop_hook_active: true` WHEN it runs THEN the app is not asked and stdout is empty
GIVEN a subagent stop (`agent_id` set) WHEN it runs THEN the app is not asked and stdout is empty
GIVEN no app channel WHEN it runs THEN stdout is empty and exit code 0
Tests:     `tests/test_hook.py`, one table over the five cases with `FakeHookApp` from `relay/tests/fake_hook_app.py`, as `checklist/tests/test_hook.py` does
Done when: `python3 -m unittest discover -s agent-plugin/scripts/completion-check/tests` passes; `npm test -- scripts/readme-coverage` passes (the README row is already written); `npm run lint` passes
Commit:    one commit for the group

## Proof
