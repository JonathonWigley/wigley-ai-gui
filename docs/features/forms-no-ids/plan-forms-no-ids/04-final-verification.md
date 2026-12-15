# 04 — Final verification

Status: done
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

## Proof

Commit 8f888e8a9 · proof: selftest --plugin forms,factory: every forms and factory step passed but one pre-existing gallery fit check (tool-row and finding-card diff samples, untouched in range); factory-memory-review.png Record block shows only Possibly stale; forms-preview-memory-review.png stops above the Record block, covered by memoryReviewCard_Record_DrawsOnlyPossiblyStale; dropped: notice text and tags row, pinned by tests · concerns: gallery minimum-width fit failure pre-existing, outside this change
