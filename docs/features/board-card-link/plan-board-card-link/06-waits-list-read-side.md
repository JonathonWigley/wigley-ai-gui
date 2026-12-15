# 06 — The waits list on the read side and Needs you

Status: not started
Type: Task
Rung: hard · changes a layout contract and the hub's look, which the user signs off
Wave: 2 · Depends on: 03
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/intake-state.ts` · test `src/plugins/managers/main/intake-state.test.ts` ·
           modify `src/plugins/managers/page/initiatives-model.ts` · test `src/plugins/managers/page/initiatives-model.test.ts` ·
           modify `src/plugins/managers/page/hub-sections.ts` · test `src/plugins/managers/page/hub-sections.test.ts` ·
           modify `src/plugins/managers/layouts/layout.d.ts` · modify `src/plugins/managers/layouts/default/layout.js` ·
           modify `src/plugins/managers/layouts/default/layout.css` · test `src/plugins/managers/layouts/default/layout.test.ts` ·
           modify `src/plugins/managers/page/demo-steps.ts` · test `src/plugins/managers/page/demo-steps.test.ts`
Trees:     wigley-ai-gui@board-card-link · ai@board-card-link (the intake README, show JSON version 3)
Consumes:  `Initiative.waits: readonly InitiativeWaits[]`, `INITIATIVE_WAITS_KINDS`, `isUnroutedWaits(waits:
           InitiativeWaits)`, `needsYou` ← 03
Produces:  `readLedgerShow` reads version 3 · `NeedsYouCardInput.reasons: readonly NeedsYouReasonInput[]` with
           `interface NeedsYouReasonInput { reason: NeedsYouReason; reasonText: string; waitsText: string | null }`
           in `layouts/layout.d.ts`, replacing `reason`, `reasonText` and `waitsText`
Decisions: one entry per kind; Needs you shows every reason (form 1797349114-aca3f4ff Q1) · the card draws one warning
           tag per entry in the tool's kind order ending its first line, `Unrouted` in place of an unrouted card's
           `Input`; each entry's text on its own quiet line, led by its tag's word and `: ` when the card holds more
           than one entry (design.md § The manager's side pane, as committed in c047dba29)
Look target: reference — the hub's Needs you card as drawn today, one reason, rendered from the managers demo step
           before this task's edit (`drive` skill, the live app window size, real 2x pixels) and saved under the
           session scratchpad as `needs-you-before.png`; no artist layout exists, so the design.md text above is the
           layout; renders the user signs off — the Needs you group showing a card with two entries (`Review` with text,
           `Answer` with text), a card with one entry, and an unrouted card, cropped tight to the group
Look sign-off: once this group commits, `wigley:make` renders the look target's renders and sends a `look` question
           (sign_off) beside the reference, before wave 3 starts; a send-back fixes this task's layout before 07 runs
Done when: the six test files pass (npm test script, filtered); the look is signed off
Commit:    one commit for the group

## What changes

- **intake-state.ts.** Accept `version` 3 only (2 shows nothing and logs once, as an unknown version does today).
  `readWaits` reads a list: each element `{kind, text}` with a known kind kept (text `""` → null), an unknown kind
  dropped from the list (the item stays), a non-list value fails the item as today's bad waits does. `unrouted` is
  `state === 'captured' && waits.some(isUnroutedWaits)`.
- **initiatives-model.ts.** A Needs you item carries `reasons: NeedsYouReason[]`, one per entry in list order, an
  unrouted card's unrouted entry mapped to `'unrouted'`. `needsYou` grouping uses contract's `needsYou`.
- **hub-sections.ts.** Each Needs you card's `reasons` list from the item's entries: `reasonText` from `REASON_TEXTS`,
  `waitsText` the entry's text. The summary count stays one per card.
- **layout.d.ts / layout.js / layout.css.** `drawNeedsYouCard` draws one `kit.tag(head, reasonText, 'warning')` per
  reason after the title, then the `from` line, then one quiet line per reason with a `waitsText`, prefixed
  `<reasonText>: ` when there are two or more reasons. Tags wrap with the first line's existing gap; no new colours.
- **demo-steps.ts.** The sample cards: `waits` lists; add one sample card waiting on `review` (`plan ready for
  review`) and `answer` (`Board card moves: who decides`), so the demo and the look render show two tags.

## Tests

- `intake-state.test.ts`: `readLedgerShow_ReadsVersionTwo` → `readLedgerShow_ReadsVersionThree ($case)`; the waits rows
  become: none (`[]`), each kind with and without text, two kinds, an unknown kind dropped, a non-list fails the
  item, version 2 shows nothing; the unrouted rows read a list.
- `initiatives-model.test.ts`: `needsYou ($state, open $open, unrouted $unrouted, waits $waits)` rows with lists
  (empty, one, two); a row asserting the reasons order.
- `hub-sections.test.ts`: `hubSections_Initiatives` case for a two-entry card (both reasons, both texts).
- `layout.test.ts`: `initiatives_DrawsEachGroupAndFold` row with a two-reason card: two warning tags, two prefixed
  quiet lines; a one-reason row with no prefix.
- `demo-steps.test.ts`: the new sample appears in Needs you.

## Premises

## Proof
