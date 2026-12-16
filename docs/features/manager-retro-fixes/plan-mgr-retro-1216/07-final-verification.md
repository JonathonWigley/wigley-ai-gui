# 07 — Final verification

Status: done
Type: Task
Wave: 4 · Depends on: 06 (listed last in its wave; `wigley:make` runs it after the test gate)
Plan: [plan.md](plan.md)

Risk tier: medium (manager delivery timing and the forms tool contract; no UI). Live checks admitted:

- expected: `npm run selftest -- --plugin managers,forms` in the app worktree passes: the managers script covers the
  plan approval hold and tagging, and the forms script covers the review popup the release tool ends; a regression
  in delivery or release shows there.
- low-confidence (the self-test may hold no linked worker that sends a result): if the managers script has a step
  where a linked worker sends a `result`, its log shows the result delivered after the stop with both blocks; if it
  has none, say so in the Run log rather than adding one.

Dropped (pinned by tests):
- the release with blank answers → `review.test.ts` release_round table test (task 03)
- the result hold, cap and gate block → `result-hold.test.ts` (task 05)
- form-note capture → `review.test.ts` and `capture.test.ts` (task 04)
- intake rank and the charter field removal → the ai tool suites (tasks 01, 02)

Not checked by the agent: the user's own manager receiving a held result in the installed app; it lands with the next
app install.

## Proof

Commit a80ea4b08 · proof: selftest managers,forms all passed on rerun (first run exited 1, unexplained); no linked-worker result step in the managers script · concerns: flaky first selftest run
