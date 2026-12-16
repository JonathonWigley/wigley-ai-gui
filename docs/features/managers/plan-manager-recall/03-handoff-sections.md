# 03 — Presenter route hand-off sections

Status: not started
Type: Task
Rung: hard · adds the `PresenterSection` contract that 04 consumes, with an async wait in the hold
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/contracts/presenter-route.ts` · modify `src/plugins/forms/main/review.ts` ·
           test `src/plugins/forms/main/review.test.ts`
Trees:     wigley-ai-gui@main
Consumes:  `withinDeadline`, `TIMED_OUT` in `src/shared/within-deadline.ts` (tree)
Produces:  in `src/contracts/presenter-route.ts`:
           `export interface HandOffItem { label: string; text: string; cited: readonly string[] }`
           `export interface PresenterSection { heading: string; lines(event: PresenterFormStop, items: readonly HandOffItem[], signal: AbortSignal): Promise<readonly string[]> }`
           `PresenterRoute.sections?: readonly PresenterSection[]`
Decisions:
- `HandOffItem.label` is the label the Research line uses: `<kind noun> <n> "<title>"` (as `researchLinesOf` builds
  it). `text` is the title, then the kind's `reviewText` when it has one, joined by a space. `cited` is the item's
  research `findings`, `[]` when it has no research. One `HandOffItem` per item of every kind, in kind then item order.
- Sections run only for the `before-user` hand-off (`heldRound`). In `heldRound`, start every section of the route
  (`sessions.presenterOf(owner)?.sections ?? []`) in parallel with the send-backs read, each under
  `withinDeadline(…, timers, 5000)` and one shared `AbortController` aborted at the deadline or when the hold ends.
  A section that times out or rejects gives no lines and logs `hand-off section <heading> skipped for <formId>:
  <why>` once. Send the hand-off once every section and the send-backs read settle, only while the hold is the same.
  The deps of the review module get `timers` if they lack it (follow how other forms main modules take `Timers`).
- `HandOff` gains `sections: readonly { heading: string; lines: readonly string[] }[]`. `handOffText` writes each
  section with lines after `Research:` and before `Images:`, as `block(heading, lines)` does. A section with no lines
  is left out.
- Over the cap (`HAND_OFF_MAX_POINTS`): the pointer form first, as now. If still over, cut section lines from the end
  before any image line is cut, closing each cut section with `- <n> more lines not shown`. Research lines and look
  image lines are never cut. Extend `pointerText` or wrap it; keep one cut order.
- `answersHeld` and the `turn-end` stop do not run sections.
GIVEN a route with a section that returns two lines WHEN a worker's form is held THEN the hand-off holds
`<heading>` and both lines between the Research and Images blocks
GIVEN a section that does not settle in 5 s THEN the hand-off goes out without it, after 5 s
GIVEN a hand-off over the cap with section lines THEN section lines are cut before image lines
Tests:
- `review.test.ts` `describe('handOffText')`: add rows for a section block and an empty section;
  `handOffText_OverCap_CutsSectionLinesBeforeImages`.
- hold tests (search `hold_` in `review.test.ts`): `hold_SectionLines_ReachTheHandOff`;
  `hold_SectionPastDeadline_SendsWithoutIt` (fake timers); `hold_SectionRejects_SendsWithoutItAndLogs`.
Done when: typecheck passes; the test gate runs the tests above.
Commit:    one commit: "Forms: a presenter route may add sections to the form hand-off, each with a 5 s deadline"

## Premises

## Proof
