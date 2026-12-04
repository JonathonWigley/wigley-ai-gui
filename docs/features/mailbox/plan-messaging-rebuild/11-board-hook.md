# 11 — Board hook in the agent plugin

Status: done
Type: Task
Rung: standard · follows `agent-plugin/scripts/chatroom/hook.py` line for line under new names; adds nothing another task consumes
Wave: 1 · Depends on: none (it imports no app code: the hook names are strings pinned in plan.md, and its tests pin `hooks.json` and the Python script only; the app ships the whole plan in one install, so the hook never runs against a build without the board's handlers)
Plan: [plan.md](plan.md)

The `auri` plugin's PreToolUse and PostToolUse hooks move from the chatroom's script to the board's
(`docs/features/board/design.md` § The edit warning). The old path keeps a stub for one release: a live session
whose `hooks.json` was read before the update still runs `scripts/chatroom/hook.py` from the new plugin root, and a
missing script there would fail every Edit and Bash call it hooks.

Files:
- create `agent-plugin/scripts/board/hook.py`
- create `agent-plugin/scripts/board/tests/__init__.py`
- create `agent-plugin/scripts/board/tests/test_hook.py`
- modify `agent-plugin/scripts/chatroom/hook.py`
- delete `agent-plugin/scripts/chatroom/tests/test_hook.py`
- delete `agent-plugin/scripts/chatroom/tests/__init__.py`
- modify `agent-plugin/hooks/hooks.json`
- modify `src/shared/agent-plugin.test.ts`
- modify `agent-plugin/scripts/relay/tests/test_hook_client.py`

Consumes:  the hook names `board.pre`, `board.post`, as plan.md § File Structure pins them (03 declares them as `BOARD_HOOK_PRE`, `BOARD_HOOK_POST`; this task writes the same strings in Python)
Produces:  `agent-plugin/scripts/board/hook.py` run as `hook.py pre` and `hook.py post`

Decisions:
- `scripts/board/hook.py` is today's `scripts/chatroom/hook.py` (git-move it, so history follows) with
  `HOOK_NAMES = {"pre": "board.pre", "post": "board.post"}`, the docstring's first sentence naming the board's edit
  warning, and the stderr prefix `board hook:`. Everything else stays: the request shape (it is the
  `BoardHookRequest` wire of 03's contract), the commit path reading, the deadline, `output_for`, the relay import
  through `hook_client.py`, exit 0 always.
- `scripts/chatroom/hook.py` becomes a stub: a docstring saying it is kept one release so sessions holding the old
  `hooks.json` keep working and `scripts/board/hook.py` replaced it, then `import sys` and `sys.exit(0)` under the
  main guard. It reads no stdin and prints nothing. Task 12 leaves it; its removal is a later release's.
- `hooks.json`: the PreToolUse entry (matcher `Edit|Write|MultiEdit|NotebookEdit|Bash`) and the PostToolUse entry
  (matcher `Edit|Write|MultiEdit|NotebookEdit`) run
  `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/board/hook.py" pre || true` and `… post || true`, timeout 5, in the same
  positions; the description's `the chatroom's edit and commit warnings` becomes `the board's edit and commit warnings`.
- `scripts/board/tests/test_hook.py` is today's `scripts/chatroom/tests/test_hook.py` moved, with the sample hello's
  `"hook": "board.pre"` and the sample reply text in the board's wording:
  `Board: src/a.ts is claimed by "Shop Revamp" (refactor; 12 min left) — ask them with send_message before you change it.`
  It finds `fake_hook_app` through `parents[2] / "relay" / "tests"` as today, which holds from the new folder.
- `test_hook_client.py` (~63-68): its sample hook name `chatroom.pre` becomes `board.pre`.
- `src/shared/agent-plugin.test.ts` `HOOK_ROWS` (~109, ~116): the two rows' `script` becomes `scripts/board/hook.py`.
  The test stays a pin on `hooks.json`; the stub is not in `hooks.json`, so no row names it.
- `agent-plugin/scripts/relay/README.md` (~719) names the hook script; it is a doc written ahead, so this task leaves it.

GIVEN the shipped `hooks.json` WHEN `agentPluginHooks_CommandsNameExistingScripts` runs THEN both board rows match
and `scripts/board/hook.py` exists
GIVEN any stdin WHEN `python3 agent-plugin/scripts/chatroom/hook.py pre` runs THEN it exits 0 and prints nothing

Tests:
- `src/shared/agent-plugin.test.ts` `HOOK_ROWS` rows changed as above.
- `agent-plugin/scripts/board/tests/test_hook.py`, moved, every case kept, plus one row in its `main` table:
  `test_hook_names` — `pre` and `post` hellos carry `board.pre` and `board.post` (breaks if a name is left at the
  chatroom's).
- `agent-plugin/scripts/relay/tests/test_hook_client.py` `SessionHelloTests` rows renamed.
- The stub earns no test: it has no logic, and a run of it is in Done when.

Done when: `npm test -- src/shared/agent-plugin.test.ts` passes; `python3 -m unittest discover` passes from
`agent-plugin/scripts/board` and from `agent-plugin/scripts/relay`; `echo '{}' | python3 agent-plugin/scripts/chatroom/hook.py pre`
prints nothing and exits 0; `npm run lint` passes (the changelog line is written ahead). The live check, a real
Claude session's Edit of a claimed file showing the warning through this script, is in `17-final-verification.md`.

Commit:    one commit for the group

## Proof

Commit f3c00cb14 · proof: diff read: Produces present; wave 1 typecheck and lint pass (after cd31f953f, a46d8c079 oxfmt) · concerns: none
