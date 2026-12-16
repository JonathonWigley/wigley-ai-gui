# 03 — Presenter route hand-off sections

Status: done
Type: Task
Rung: deep · adds the `PresenterSection` contract that 04 consumes, with an async wait and an abort lifecycle across a
hold that can end or move
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/contracts/presenter-route.ts` · modify `src/plugins/forms/main/review.ts` ·
           modify `src/plugins/forms/main/start.ts` · test `src/plugins/forms/main/review.test.ts`
Trees:     wigley-ai-gui@main
Consumes:  `withinDeadline`, `TIMED_OUT` in `src/shared/within-deadline.ts` (tree) · `Timers` (tree) ·
           `fakeTimers()` in `src/shared/fake-timers.test-support.ts` (tree)
Produces:  in `src/contracts/presenter-route.ts`:
           `export interface HandOffItem { label: string; text: string; cited: readonly string[] }`
           `export interface PresenterSection { heading: string; lines(event: PresenterFormStop, items: readonly HandOffItem[], signal: AbortSignal): Promise<readonly string[]> }`
           `PresenterRoute.sections?: readonly PresenterSection[]`
Decisions:
- Items. Add one helper `handOffItemsOf(kinds, round)` in `review.ts`, and use it in `researchLinesOf` and
  `imageLinesOf` too, so one rule builds every item label:
  - title: `kind.research(item).title` when the kind has `research`, else `item.title` when it is a string, else none.
  - label: `<kind noun> <n>` (n counts from 1 within the kind), then ` "<title>"` when there is a title. This is the
    label `researchLinesOf` and `imageLinesOf` write today; the helper must not change either block's text.
  - text: the kind's `reviewText` when it has one, else the title, else `""`. When `reviewText` does not start with
    the title (`"<title>"` or `<title>`), prefix the title and a space. 04 sends `text` to `decision search`, so the
    title appears once.
  - cited: the item's research `findings`, `[]` when the kind has no research.
  - One `HandOffItem` per item of every kind, in kind then item order.
- Contract. `PresenterSection.lines` is called only with `event.stop === 'before-user'`. Say so in the interface's
  doc comment. 04's fakes pass a `before-user` event.
- Where sections run: only in `heldRound` (the `before-user` hand-off). `answersHeld` and the `turn-end` stop run no
  section.
- A route with no sections (`sessions.presenterOf(owner)?.sections` absent or empty) keeps today's path exactly: with
  no look round the hand-off is sent synchronously, as `holding.sendHandOff(new Map())` does now. Every existing hold
  test stays as written.
- A route with sections: `holdAt` hands its own `event` object to the sections start (reuse it; do not build a second
  one). Build the items and start the sections inside the same guarded path `sendHandOff` uses: a throw from
  `reviewText` or `research` logs `handOffFailure` and releases the hold if it is still held, as today. Start every
  section in parallel with the send-backs read (when there is a look round), each under
  `withinDeadline(section.lines(event, items, signal), timers, 5000)`. Catch a rejection: `withinDeadline` passes a
  rejection through. A section that times out or rejects gives no lines and logs `hand-off section <heading> skipped
  for <formId>: <why>` once (`<why>` is `timed out` or the error message). Send the hand-off once every section and
  the send-backs read settle, and only while `holds.get(formId)` is the same Hold object.
- Abort. Keep a `Map<formId, AbortController>` beside `holds`. `holdAt` aborts and replaces any controller for that
  formId before it sets the new Hold. `leave(formId)` aborts and deletes it. A section that times out aborts the
  controller (all sections share one start and one deadline). Delete the controller when the hand-off is sent.
- Timers. `createReviewHold`'s deps gain `timers: Timers`. `src/plugins/forms/main/start.ts` passes
  `services.timers`, as it does for `createAgentFormService` (search `timers: services.timers`).
- `HandOff` gains `sections: readonly { heading: string; lines: readonly string[] }[]`. `handOffText` writes each
  section with lines after the `Research:` block and before `Images:`, as `block(heading, lines)` does, in route
  order. A section with no lines is left out.
- Over the cap (`HAND_OFF_MAX_POINTS`, code points of the whole text):
  1. The pointer form, as now (sections are still written).
  2. If still over: cut one line at a time from the last line of the last section that has lines, then the section
     before it. A cut section ends with `- <n> more lines not shown`; that line counts toward the cap, and its heading
     stays. Stop when the text is at or under the cap, or when every section holds only its closing line.
  3. If still over: cut image lines through the existing `pointerText` order.
  Research lines and look image lines are never cut. Change `pointerText`'s `write(images)` callback to
  `write(images, sections)` so one function holds the cut order.
GIVEN a route with a section that returns two lines WHEN a worker's form is held THEN the hand-off holds
`<heading>` and both lines between the Research and Images blocks
GIVEN a section that does not settle in 5 s THEN the hand-off goes out without it, after 5 s, and the section's signal
is aborted
GIVEN a hand-off over the cap with section lines THEN section lines are cut before image lines
Tests:
- `review.test.ts` `describe('handOffText')`: rows for a section block, an empty section, and two sections in route
  order; `handOffText_OverCap_CutsSectionLinesBeforeImages`; a cap boundary table: text at exactly 4000 code points
  keeps every line; one point over cuts one section line and adds the closing line.
- `describe('handOffItemsOf')`: a question with research (label, text without a repeated title, cited), a finding
  with a string title and no research, an item with no title.
- hold tests (search `hold_` in `review.test.ts`). `reviewHoldOf` gains a `timers` option; the deadline tests pass
  `fakeTimers()` and advance it with `runAfter`:
  - `hold_SectionLines_ReachTheHandOff`
  - `hold_NoSections_SendsSynchronously`
  - `hold_SectionPastDeadline_SendsWithoutItAndAborts` (asserts the log line and `signal.aborted`)
  - `hold_SectionRejects_SendsWithoutItAndLogs`
  - `hold_SectionTimesOut_OtherSectionKept`
  - `hold_SectionStillPending_HoldEnds_SendsNothingAndAborts` (both `leave` and a moved hold)
  - `hold_LookRound_WaitsForSectionsAndCount` (whichever settles last sends)
  - `hold_AfterUser_RunsNoSection`
  - `hold_ItemBuildThrows_LogsAndReleases`
Done when: typecheck passes; the test gate runs the tests above.
Commit:    one commit: "Forms: a presenter route may add sections to the form hand-off, each with a 5 s deadline"

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `src/contracts/presenter-route.ts` exists with `PresenterRoute` (`presentIn`, `reviews`, `hooks`) and no `sections` yet | wigley-ai-gui@main | tree | holds | `src/contracts/presenter-route.ts` 33–41 |
| `PresenterFormStop` exists for the section's `event` parameter and covers `before-user` | wigley-ai-gui@main | tree | holds | `src/contracts/presenter-route.ts` 6–12: `stop: 'before-user' \| 'after-user'`, owner, presentIn, formId, heading |
| `withinDeadline` and `TIMED_OUT` are exported from `src/shared/within-deadline.ts`, taking `(work, timers, ms)` | wigley-ai-gui@main | tree | holds | `src/shared/within-deadline.ts` 3–24; a rejection in time rejects, so the caller must catch it to log `rejects` |
| `src/plugins/forms/main/review.ts` holds `heldRound`, `answersHeld`, `handOffText`, `HandOff`, `pointerText`, `researchLinesOf`, `HAND_OFF_MAX_POINTS` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review.ts` 67, 83–92, 134, 168, 246, 836, 863 |
| `heldRound` reads send-backs and sends the hand-off only while the hold is the same | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review.ts` 836–861: `sendBacksUsedOf(...).then` guarded by `isStillHeld()`; with no look titles it sends at once (849–851) |
| `sessions.presenterOf(owner)` returns `PresenterRoute \| null` in the review deps | wigley-ai-gui@main | tree | holds | `src/plugins/sessions/contract.ts` 476; `src/plugins/forms/main/review.ts` 586–588, 751 |
| `HandOff` has no `sections` field today; `handOffText` writes Research then Images blocks through `block(heading, lines)`, which omits an empty block | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review.ts` 83–92, 209–224 |
| Over the cap: the pointer form first, then `pointerText` cuts non-look image lines from the end; Research and look image lines are never cut | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review.ts` 225–268 |
| `researchLinesOf` builds the label `<kind noun> <n> "<title>"` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review.ts` 154–156; its title comes from `kind.research(item).title`, which only research kinds carry (`src/plugins/forms/contract.ts` 726–729), so for items of other kinds the label's title has to come from `item.title`, as `imageLinesOf` reads it (`src/plugins/forms/main/review.ts` 115–119) |
| A kind's optional `reviewText` and an item's research `findings` exist for `HandOffItem.text` and `cited` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/contract.ts` 725, 729; `src/plugins/forms/main/review.ts` 140–147 (`research === undefined` when the item has none) |
| The review module's deps lack `timers` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review.ts` 584–603; `src/plugins/forms/main/start.ts` 246–268 passes none |
| Other forms main modules take `Timers` (the pattern to follow) | wigley-ai-gui@main | tree | holds | no module under `src/plugins/forms/main` takes `Timers` itself; the pattern is in `src/plugins/forms/main/start.ts` 292, 311, 326, which passes `timers: services.timers` into `createAgentFormService` deps typed `timers: Timers` (`src/shared/agent-forms/form-service.ts` 58, 177) |
| The `turn-end` stop is a separate path that does not go through `heldRound` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/stop-reports.ts` 699; `review.ts` handles only `before-user` and `after-user` |
| `review.test.ts` has `describe('handOffText')` with table rows, and `hold_` tests | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review.test.ts` 186 (`it.each` rows), 1521–1674 (`hold_…`); harness `reviewHoldOf` 983, `settle` 1147 |
| Fake timers exist for `hold_SectionPastDeadline_SendsWithoutIt` | wigley-ai-gui@main | tree | holds | `src/shared/fake-timers.test-support.ts` 6: `fakeTimers()` with `runAfter(ms)`; `review.test.ts` does not use it yet, and `reviewHoldOf` passes no timers |
| Forms gains no dependency on managers (boundary rule) | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review.ts` 1–60 imports nothing from managers; the section type lives in `src/contracts/` |
| `PresenterSection` and `HandOffItem` are consumed by task 04 with this shape | plan | sibling | holds | `plan.md` File Structure, Shared names: "`PresenterSection` and `HandOffItem` in `src/contracts/presenter-route.ts` (03 produces, 04 consumes)" |

## Proof

Commit app 4e0f60ba2 · proof: diff read: HandOffItem, PresenterSection, PresenterRoute.sections present in presenter-route.ts; wave 1 typecheck passed; tests run at the test gate · concerns: a section rejecting after its hold ended still logs skipped (withinDeadline has no cancel); a sibling section may log its abort error rather than timed out; AGENTS.md presenter route entry and managers design.md line 1185 now stale (task 07)
