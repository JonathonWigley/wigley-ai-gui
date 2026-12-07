# 09 — Final verification

Status: done
Type: Task
Wave: 5 · Depends on: 08 (runs after the test gate, on the finished branch)
Plan: [plan.md](plan.md)

Live checks, run by `wigley:make` in its own session after the test gate. The installed app is built only from
`main` (auri-engine D66), so every check runs the **dev app from this branch** through the drive
(`.agents/skills/drive/SKILL.md`), never an install. Risk tier: the gate can block every worker's stop, so each
blocking path is checked live, not only in unit tests.

1. **Config loads** (expected). Point the dev app at the `ai` worktree's wigley plugin from 07 (or a fixture plugin
   folder holding the same `checks` section, if the drive cannot read an uninstalled plugin) and confirm, by
   `screenshot` of the title bar (or `query` of its config-problem element), that no config problem names `wigley`.
2. **The gate blocks and lets through** (low-confidence: needs the real CLI). Steps 2–5 run under
   `npm run drive -- start --harness claude` (the drive skill: only the real Claude CLI runs Bash tools and Stop hooks;
   the fake harness runs neither), and the Proof names the harness that ran. Set up a temp clone first: `git init`,
   an `origin` remote whose URL ends `/wigley-ai-gui.git` (so `originRepoName` reads `wigley-ai-gui` and 07's entries
   apply), a `package.json` whose `test` script is `exit 1`, one commit. Seed a manager with one worker in that clone;
   have the worker write `src/x.ts` (matches `tests`' `src/**`) and run `npm test`; stop it three times. Expect:
   blocked with the unreported line, the `tests failed` line and `1 of 2`; then `2 of 2`; then through.
   A hand-run `agent-plugin/scripts/stop-gate/hook.py stop` with a crafted payload checks only the hook's wire
   (blocks on `remind: true`): it has no chat events, so it cannot show the gate's lines and never stands in for this
   step.
3. **The manager's event** (expected). After step 2, read the manager's mail with `read_messages` from the seeded
   manager session, or by `screenshot` of its Messages section: one `worker-stopped` with `Checks: tests failed …`,
   `Stop gate: let through after 2 nudges…` and `Flagged stops in a row: 1.`, and `data.facts.roots[0].diff` set.
4. **Fresh pass clears it** (expected). In the same worker: edit the `test` script to `exit 0`, run `npm test`, then
   send a `result`, then stop (the edit comes before the run, so the run is fresh): through on the first stop; the
   next event shows `tests passed` and no flagged line.
5. **Freshness by content** (expected). After a passing run, commit the tested content without editing: the state
   stays `passed`; then edit only a `docs/` file: `tests` stays `passed`.

Dropped (covered by tests): deleted and skipped test detection (`session-facts.test.ts`), the subagent and
non-worker passes (`stop-gate.test.ts`, `test_hook.py`), the repo scoping of command entries (`check-runs.test.ts`).

No UX flow route: no screen changes.

## Proof

Commit 86aa341f4 · proof: Live under --harness claude: 1 PASS (scratch profile lists the ai worktree's wigley at 99.0.0, no config problem); 2 PASS (blocked 1 of 2, 2 of 2, then through); 3 PASS (event: tests failed, let through after 2 nudges, Flagged stops in a row: 1, roots[0].diff set); 4 PASS (through first stop, tests/typecheck/lint passed, no flag); 5 PASS (commit then docs-only edit stay passed) · concerns: skip-marker text inside test data shows as Skipped tests (follow-up filed); managers.seed needs a domain before attaching a worker
