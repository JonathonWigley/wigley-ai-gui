# 02 — The Memory Review card draws no record id

Status: done
Type: Task
Rung: standard · removes one input field; follows `findingCard`'s input pattern in `src/shared/page/ui/finding-card.ts`
Wave: 2 · Depends on: 01 (both edit `agent-plugin/scripts/relay/README.md` and `CHANGELOG.md`)
Plan: [plan.md](plan.md)

Files:
- modify `src/shared/page/ui/memory-review-card.ts`
- modify `src/shared/page/layout-host/kit.d.ts`
- modify `src/plugins/forms/page/kinds/memory-review/memory-review-card.ts`
- modify `src/plugins/factory/page/factory-model.ts`
- modify `src/plugins/gallery/page/gallery-view.ts`
- modify `src/plugins/forms/main/selftest-script.ts`
- modify `src/plugins/forms/main/kinds/memory-review/memory-review-format.ts`
- modify `agent-plugin/scripts/relay/README.md`
- modify `agent-plugin/skills/forms/SKILL.md`
- modify `docs/features/factory/design.md`
- modify `CHANGELOG.md`
- test `src/shared/page/ui/memory-review-card.test.ts`
- test `src/shared/page/layout-host/base-kit.test.ts`
- test `src/plugins/forms/page/kinds/memory-review/memory-review-card.test.ts`
- test `src/plugins/factory/page/factory-model.test.ts`
Consumes:  nothing
Produces:  `MemoryReviewCardInput` without `record`, in `src/shared/page/ui/memory-review-card.ts` and `src/shared/page/layout-host/kit.d.ts`

Decisions:

- Remove `record` from `MemoryReviewCardInput` in both files (the type test
  `src/shared/page/layout-host/memory-review-card.test-d.ts` holds them equal). Update both comments: `name` alone is
  plain text.
- `recordBlock` keeps its section, its `Record` title and its `ui-memory-review-card-tags` row, holding only
  `tag('Possibly stale', 'warning')`. It takes no `record` argument.
- The builders stop passing `record`: the forms kind (`memory-review-card.ts` line 86, measured at plan time), the
  factory model (`factory-model.ts` line 632) and the gallery samples (`gallery-view.ts` lines 1208 and 1219). The
  `record` field stays on the `memory_review` item, its saved answer and the factory candidate: agents read it there.
- Doc lines that say the card draws the id, each rewritten to the card drawing If discarded beside the Record
  block's Possibly stale tag:
  - `kit.d.ts` `memoryReviewCard` comment (line 362)
  - `memory-review-card.ts` `memoryReviewCard` comment (line 39)
  - `selftest-script.ts` group `why` (line 210)
  - relay README, the memory review paragraph ("a row of If discarded beside the record id", line 146)
  - forms `SKILL.md` § Memory reviews ("a row of If discarded beside the record id")
  - `docs/features/factory/design.md` line 164 ("beside the Record block (the decision id)")
  - the `memory_reviews` tool description in `memory-review-format.ts` (line 75, "If discarded beside the
    record"): it becomes "If discarded beside Possibly stale"
- The `record` field descriptions stay as written: they describe data agents read, and it stays true. This covers
  `memory-review-format.ts` (lines 143 and 337), the relay README (line 138) and forms `SKILL.md` (line 249).
- The `FactoryMemoryReview` fixtures (`factory-card.test-support.ts`, `selftest-fixture.ts`) keep `record`: it is
  data on the candidate.
- `CHANGELOG.md`, under `## Unreleased` › `### Changed`: task 01 adds that heading. Add one line under it, pinned
  below.

Pinned values:

- Changelog line: `- The Memory Review card no longer shows the rule's decision id; its Record block shows only Possibly stale.`

GIVEN any memory review WHEN the card draws THEN its tags row holds exactly `Possibly stale`.

Tests:

- `memory-review-card.test.ts` (shared ui): rename `memoryReviewCard_Record_DrawsTheIdAndPossiblyStaleTags` to
  `memoryReviewCard_Record_DrawsOnlyPossiblyStale`; it asserts the tags row texts equal `['Possibly stale']`. Drop
  `record` from `cardInput`.
- `base-kit.test.ts`: drop `record` from `MEMORY_REVIEW`.
- forms kind `memory-review-card.test.ts`: `memoryReviewCardInput_MapsTheItemToTheCard` no longer expects `record`.
- `factory-model.test.ts`: drop `record` from the `reviewCard` expectation (near line 802, measured at plan time).

Done when: compiles; the test gate runs the tests above; `npm run lint` passes.
Commit: one commit for the group

## Proof

Commit 5d2f71c98, c1f6a3e99 · proof: diff read: MemoryReviewCardInput without record in both files, builders stop passing it, doc lines rewritten; typecheck passed after the quoting fix · concerns: doc wording beside the Record block's Possibly stale tag chosen by implementer
