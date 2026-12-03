# 02 — PreCompact steering hook

Status: done
Type: Task
Rung: standard · follows the hook pattern of `agent-plugin/scripts/ask-user-question/hook.py`, no seam another task consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `agent-plugin/scripts/precompact/hook.py` · create `agent-plugin/scripts/precompact/tests/__init__.py` · test `agent-plugin/scripts/precompact/tests/test_hook.py` · modify `agent-plugin/hooks/hooks.json` · test `src/shared/agent-plugin.test.ts`
Consumes:  nothing
Produces:  a `PreCompact` entry in `agent-plugin/hooks/hooks.json`; `main(stdin, stdout, env) -> int` in `agent-plugin/scripts/precompact/hook.py`

## What it does

Claude Code runs a PreCompact hook before a compaction; the hook's plain stdout, on exit 0, becomes instructions for
the compaction summary (Claude Code hooks reference, PreCompact; checked 2026-12-03). The hook prints steering text so
the summary keeps the state a manager or a worker needs after the compaction (R33 G6).

- In an app session (`WIGLEY_SESSION_ROW` set and not empty in `env`), print the text below and return 0.
- Otherwise print nothing and return 0.
- Read stdin and ignore it, so the pipe never blocks. Any exception prints to stderr and returns 0.

The text, verbatim, written as one string with one trailing newline (a module constant `STEERING_TEXT`):

```text
Keep these in the summary, with every id and path exactly as written:
- every intake id this session opened or changed, with its request and state
- every form round id this session sent, holds or reviews, with its state (held, passed, answered, sent back) and the look attempt count recorded for it
- for look work in hand: the reference and layout-mock paths, the last render paths, and the critic's last verdict line
- the workflow step, the plan folder path, and each open question to another session with its answer-by time
```

## Decisions

- The hooks.json entry has no `matcher`, so it runs on both `manual` and `auto`. Command
  `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/precompact/hook.py" || true`, `timeout` 5, the same shape as the
  ask-user-question entry.
- The hook never blocks a compaction: it never exits 2 and prints no JSON.
- `README.md` already holds the PreCompact row (docs written ahead); this task does not edit it.
- `src/shared/agent-plugin.test.ts` (`agentPluginHooks_CommandsNameExistingScripts`) pins every hooks.json entry in
  `HOOK_ROWS` and asserts the count. Add the row `{event: 'PreCompact', matcher: undefined, script:
  'scripts/precompact/hook.py', mode: '', timeout: 5}`. At plan time `HOOK_ROWS` held 6 rows and hooks.json 7: the
  checklist `bash` PreToolUse entry (`matcher: 'Bash'`, mode `bash`, timeout 5) had no row. When the base still lacks
  it, add that row too (measured at plan time, re-verify).

## Tests

`test_hook.py`, one table test `test_prints_steering_only_in_an_app_session`. Every row returns 0.

- `WIGLEY_SESSION_ROW` set → the whole output equals `STEERING_TEXT`
- unset → empty output
- set to `""` → empty output
- set, with a stdin object whose `read` raises → empty output, and stderr is not empty

Done when: the test passes under `(cd agent-plugin/scripts/precompact && python3 -m unittest discover -s tests)`, and
`npm test -- scripts/readme-coverage.test.mts src/shared/agent-plugin.test.ts` passes.
Commit: one commit for the group.

## Proof

Commit 923802fc · proof: diff read: Produces present; wave 1 compile (py_compile, tsc, boundary) passed · concerns: none
