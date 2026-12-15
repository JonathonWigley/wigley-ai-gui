# 04 — Final verification

Status: not started
Type: Task
Wave: 3 · Depends on: 03 (runs after the test gate)
Plan: [plan.md](plan.md)

Live checks, at the change's risk tier (a drawn card and a notice's text, no save write):

- `npm run selftest -- --plugin forms` — expected: passes, the memory review group included. Read the screenshot
  `.selftest/screenshots/forms-preview-memory-review.png`: the Record block shows only the Possibly stale tag.
- `npm run selftest -- --plugin factory` — expected: passes. Read its `memory-review` screenshot under
  `.selftest/screenshots/` (the step in `src/plugins/factory/main/selftest-script.ts` near line 130): the Record
  block shows only the Possibly stale tag.

Dropped:

- The settle notice's text: pinned by `round.test.ts` `describe('settledRound')` (task 01).
- The tags row: pinned by `memoryReviewCard_Record_DrawsOnlyPossiblyStale` (task 02).

Done when: both self-test runs pass and the screenshot shows no id.
