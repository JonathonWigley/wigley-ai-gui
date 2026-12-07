# 09 — Final verification

Status: not started
Type: Task
Wave: 5 · Depends on: 08 (runs after the test gate, on the finished branch)
Plan: [plan.md](plan.md)

Live checks, run by `wigley:make` in its own session after the test gate. The installed app is built only from
`main` (auri-engine D66), so every check runs the **dev app from this branch** through the drive
(`.agents/skills/drive/SKILL.md`), never an install. Risk tier: the gate can block every worker's stop, so each
blocking path is checked live, not only in unit tests.

1. **Config loads** (expected). Point the dev app at the `ai` worktree's wigley plugin from 07 (or a fixture plugin
   folder holding the same `checks` section, if the drive cannot read an uninstalled plugin) and confirm the title bar
   shows no config problem and `checks` lists in the feature contributions.
2. **The gate blocks and lets through** (low-confidence: depends on the fake harness running a Stop hook; when it
   cannot, run `agent-plugin/scripts/stop-gate/hook.py stop` by hand against the dev app's relay with a crafted Stop
   payload and `WIGLEY_SESSION_ROW` of a seeded worker row, as completion-check's verification did). Seed a manager
   with one worker in a temp clone; have the worker write a file and run a failing `npm test`-matching command; stop
   it three times. Expect: blocked with the unreported and `tests failed` lines and `1 of 2`, then `2 of 2`, then
   through.
3. **The manager's event** (expected). After step 2, read the manager's mailbox (`mailbox` drive query or
   `read_messages` from the seeded manager): one `worker-stopped` with `Checks: tests failed …`,
   `Stop gate: let through after 2 nudges…` and `Flagged stops in a row: 1.`, and `data.facts.roots[0].diff` set.
4. **Fresh pass clears it** (expected). In the same worker, run the check so it passes, send a `result`, stop:
   through on the first stop; the next event shows `tests passed` and no flagged line.
5. **Freshness by content** (expected). After a passing run, commit the tested content without editing: the state
   stays `passed`.

Dropped (covered by tests): deleted and skipped test detection (`session-facts.test.ts`), the subagent and
non-worker passes (`stop-gate.test.ts`, `test_hook.py`), the repo scoping of command entries (`check-runs.test.ts`).

No UX flow route: no screen changes.

## Proof

