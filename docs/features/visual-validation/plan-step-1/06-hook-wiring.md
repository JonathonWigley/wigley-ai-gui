# 06 — Wire the look checks into the ask_round hook

Status: done
Type: Task
Rung: standard · a call added at the top of recall's `_hook_output` in `agent-plugin/scripts/recall/hook.py`, following recall's own deny path there, with rows in its existing test
Wave: 2 · Depends on: 01, 02
Plan: [plan.md](plan.md)

Files:     modify `agent-plugin/scripts/recall/hook.py` · test `agent-plugin/scripts/recall/tests/test_hook.py` · modify `agent-plugin/hooks/hooks.json` · modify `agent-plugin/scripts/recall/README.md` · modify `README.md` · test `src/shared/agent-plugin.test.ts`
Consumes:  `looks.denial(hook_input: dict, state_dir: Path | None, budget_seconds: float, clock, thumbnail) -> str | None` ← 01 · the PreCompact entry in `agent-plugin/hooks/hooks.json` ← 02 (same file)
Produces:  nothing another task consumes

## What changes

**`hook.py`.** In `_hook_output`, right after `hook_input = json.loads(stdin.read())` and before the `agent_id` check:

1. Call `looks.denial(hook_input, state_dir, LOOKS_BUDGET_SECONDS, clock, thumbnail)`, with a new constant
   `LOOKS_BUDGET_SECONDS = 2`.
2. When it returns a reason, return the deny output with that reason. Extract recall's inline deny dict into
   `_deny(reason: str) -> dict` in `hook.py`, and use it on both paths. Recall's state file is not read or written on
   this path.
3. When `looks.denial` raises, print `recall hook: looks: <error!r>` to stderr and go on to recall's own checks.
4. After the looks call, set recall's `start = clock()` again, so recall keeps its full `TOTAL_BUDGET_SECONDS` (7).
   The worst case is then about 3 s of looks (2 s budget plus one 1 s `sips` overrun) and 7 s of recall, inside the
   12-second timeout.

`main` gains a keyword parameter `thumbnail=looks.sips_thumbnail`, passed through to `_hook_output`, so tests pass a
fake. `import looks` sits with the other imports (the script's folder is on `sys.path` when Claude Code runs it).

**`hooks.json`.** The `mcp__plugin_auri_auri__ask_round` entry's `timeout` goes from 10 to 12. Recall's comment
`# Spent across all of a form's searches, inside the hook's 10-second timeout.` changes to 12-second.

**`src/shared/agent-plugin.test.ts`.** The ask_round row in `HOOK_ROWS` gets `timeout: 12`.

**Text that turns untrue.** Look checks run for subagents too; the subagent exemption is recall's search only. Edit
each line that says otherwise: the `hook.py` module docstring (a subagent's call gets nothing), and in
`scripts/recall/README.md` the line that says the hook runs in no subagent, the Failing open bullet on a subagent's
call, and the 10-second timeout.

**`scripts/recall/README.md`.** Add a section `## Look checks` after the section that describes the deny: what
`looks.py` checks (the reference gate and the six image checks), which deny every time and which once per heading,
its own state file `looks-<session id>.json`, the `sips` thumbnail and its fallback, and the 2-second budget. Add the
section to the README's Contents line list.

**`README.md`.** The Hooks table row for `mcp__plugin_auri_auri__ask_round` (recall's row) gets, at the start of its
What it does cell: `Refuses a look sign-off with no reference or mock image, and an image that is missing, blank,
tiny, stale or mostly margin; then`, with recall's own text after it.

## Decisions

- Look checks before recall, for every caller, subagents included (plan.md Decisions).
- A look deny never touches recall's state (Research Recall Make, chatroom 5028).

## Tests

In `test_hook.py`, a table test `test_look_denial_comes_first`:

- a form whose design question has a render and no reference, with a fake search that would hit → the deny reason is
  the looks reason, and recall's state file does not exist afterwards
- the same form from a subagent (`agent_id` set) → denied by looks
- a form where `looks.denial` raises (`unittest.mock.patch.object(hook.looks, "denial", side_effect=…)`) → recall's
  own deny comes back, and stderr holds `recall hook: looks:`
- a fake `looks.denial` that advances the fake clock by 5 s and returns None, with a fake search that would hit →
  recall still searches and denies (its budget restarted after looks)
- a clean form → recall's behaviour as before (an existing row covers it; no new row)

Done when: `(cd agent-plugin/scripts/recall && python3 -m unittest discover -s tests)` passes, and
`npm test -- scripts/readme-coverage.test.mts src/shared/agent-plugin.test.ts` passes.
Commit: one commit for the group.

## Proof

Commit e7aae3ab5 · proof: diff read: own hook.py in scripts/look-checks/, hooks.json ask_round entry timeout 5, recall/ identical to origin/main; look-checks 10 and recall 9 unittests OK; npm lint and readme-coverage + agent-plugin tests (260) pass · concerns: looks.py state folder renamed auri-recall to auri-look-checks; README Hooks table re-padded by oxfmt
