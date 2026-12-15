# 05 — Final verification

Status: done
Type: Task
Wave: 4 · Depends on: 04 (runs after the test gate)
Plan: [plan.md](plan.md)

Rung: standard · runs the test gate and records the dropped live checks

Risk tier: Medium — the change alters what every workflow stage rule and every plugin's served contributions do at runtime.

Live checks: none.

Dropped:

- The dev app reading the edited wigley `auri.json`: the app scans installed plugins only (`src/plugins/contributions/main/sources.ts`), so a dev run cannot load the `ai` worktree's file without touching the user's installed plugin; 03's check makes its `workflows` section equal JSON to `sample-auri.json`, which `workflows-reader.test.ts` reads.
- Plan ready skipping a started plan, and a started plan entering make: pinned by 01's `sample-large.test.ts` rows.
- A refused section serving the last good copy: pinned by 02's `registry.test.ts` table.

## Proof

Commit 9b693d0f3 · proof: test gate passed at Medium (typecheck, lint, whole npm test 25549, relay unittest); live checks dropped: the dev app scans installed plugins only, and the other two are pinned by tests · concerns: none
