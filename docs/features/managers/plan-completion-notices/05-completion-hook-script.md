# 05 — Completion-check Stop hook script

Status: done
Type: Task
Rung: standard · follows `agent-plugin/scripts/look-checks/hook.py` and `scripts/checklist/hook.py stop`; the reply shape is pinned
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `agent-plugin/scripts/completion-check/hook.py` · test `agent-plugin/scripts/completion-check/tests/test_hook.py` · create `agent-plugin/scripts/completion-check/tests/__init__.py` · modify `agent-plugin/hooks/hooks.json` · test `src/shared/agent-plugin.test.ts` · modify `agent-plugin/scripts/relay/README.md`
Consumes:  `hook_client.app_channel`, `session_hello`, `ask_app_reply` (`agent-plugin/scripts/relay/hook_client.py`); handler name `managers.completionCheck` and reply `{ remind, text? }` (pinned in plan.md, built in 03)
Produces:  none
Decisions:
- The block output and `stop_hook_active` are as make's preflight confirmed (plan.md Preconditions).
- `hook.py` defines `COMPLETION_CHECK_HOOK = "managers.completionCheck"` and passes it to `session_hello`.
- The checklist hook and this one are two commands of one `Stop` entry, run on the same stop, their outputs independent:
  the checklist reminder reaches the agent on the first stop. On the stop after a block both gate out on
  `stop_hook_active`, so a checklist reminder first due then is skipped; accepted, since it comes back at the next turn's
  stop.
- `hook.py stop`: gated like `checklist/hook.py`'s `is_gated` for stop — `WIGLEY_SESSION_ROW` set, not a subagent
  (`agent_id` absent), and `stop_hook_active` not `true` (so it blocks at most once in a row). Gated in: ask the app
  with `{ "mode": "stop" }` under handler `managers.completionCheck` within `HOOK_DEADLINE_SECONDS`; when the reply has
  `remind: true` and a non-blank `text`, print `{"decision": "block", "reason": <text>}`. Every other path —
  gated out, no channel, no reply, `ok: false`, malformed reply — prints nothing. Always exit 0, stdlib only.
- `hooks.json`: a second command in the existing `Stop` entry's `hooks` array:
  `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/completion-check/hook.py" stop || true`, `timeout: 5`; the file's top
  `description` gains "a manager's reminder to tell the user".
- `src/shared/agent-plugin.test.ts` `HOOK_ROWS` gains `{ event: 'Stop', matcher: undefined, script:
  'scripts/completion-check/hook.py', mode: 'stop', timeout: 5 }` (the test pins `hooks.json` exactly).
- `agent-plugin/scripts/relay/README.md` § hook clients lists this client: hook `managers.completionCheck`, request
  `{ mode: 'stop' }`, reply `{ remind, text? }`.
- The hook's `CHANGELOG.md` line is task 07's (02 holds `CHANGELOG.md` in this wave).
GIVEN a manager stop with `WIGLEY_SESSION_ROW=row-7` WHEN the hook runs THEN the app gets hello `("managers.completionCheck", "row-7")` and request `{"mode": "stop"}`
GIVEN a manager stop and an app reply `{remind: true, text: "T"}` WHEN the hook runs THEN stdout is `{"decision": "block", "reason": "T"}`
GIVEN reply `{remind: true, text: "  "}`, `{remind: true}`, `{remind: "true", text: "T"}` or `ok: false` WHEN it runs THEN stdout is empty
GIVEN reply `{remind: false}` WHEN it runs THEN stdout is empty
GIVEN `stop_hook_active: true` WHEN it runs THEN the app is not asked and stdout is empty
GIVEN a subagent stop (`agent_id` set) WHEN it runs THEN the app is not asked and stdout is empty
GIVEN no app channel WHEN it runs THEN stdout is empty and exit code 0
Tests:     `tests/test_hook.py`, one table over the cases above with `FakeHookApp` from `relay/tests/fake_hook_app.py`, as `checklist/tests/test_hook.py` does; the `HOOK_ROWS` row
Done when: `(cd agent-plugin/scripts/completion-check && python3 -m unittest discover)` passes (the tests `import hook`, so the folder is the cwd); `npm test -- src/shared/agent-plugin.test.ts scripts/readme-coverage` passes (the README row is already written); `npm run lint` passes
Commit:    one commit for the group

## Proof

Commit 82d645444 · proof: diff read: hook.py stop gate, block on remind+text, second Stop command in hooks.json, HOOK_ROWS row, relay README entry; wave lint passed · concerns: nothing run by the worker
