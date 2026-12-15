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
           modify `src/plugins/managers/page/demo-steps.ts` · test `src/plugins/managers/page/demo-steps.test.ts` ·
           modify `src/plugins/managers/main/selftest-fixture.ts` (its fake `intake` prints a version 2 show, about
           line 97) · test `src/plugins/managers/main/initiatives-watch.test.ts` (version 2 shows, about lines 68 and
           395; a `waits: null` factory, about line 975) · test `src/plugins/managers/main/manager-flow.test.ts` (a
           `waits: null` factory, about line 10) · test `src/plugins/managers/page/start.test.ts` (`waits: null`, about
           line 96; a single `waits`, about line 1081). `src/plugins/managers/main/start.test.ts` holds the same shapes
           and is 07's file. Lines measured at plan time, re-verify
Trees:     wigley-ai-gui@board-card-link · ai@board-card-link (the intake README, show JSON version 3)
Consumes:  `Initiative.waits: readonly InitiativeWaits[]`, `INITIATIVE_WAITS_KINDS`, `isUnroutedWaits(waits:
           InitiativeWaits)`, `needsYou` ← 03
Produces:  `readLedgerShow` reads version 3 · `NeedsYouCardInput.reasons: readonly NeedsYouReasonInput[]` with
           `interface NeedsYouReasonInput { reason: NeedsYouReason; reasonText: string; waitsText: string | null }`
           in `layouts/layout.d.ts`, replacing `reason`, `reasonText` and `waitsText` (its doc comment rewritten)
Decisions: one entry per kind; Needs you shows every reason (form 1797349114-aca3f4ff Q1) · the card draws one warning
           tag per entry in the tool's kind order ending its first line, `Unrouted` in place of an unrouted card's
           `Input`; each entry's text on its own quiet line, led by its tag's word and `: ` when the card holds more
           than one entry (design.md § The manager's side pane, as committed in c047dba29) · the prefix is left off a
           line whose text already starts with `<reasonText>: ` (the unrouted entry's text starts `Unrouted: `) ·
           the head stays one line while it fits: the title keeps a minimum width and the head wraps, so tags that do
           not fit drop under the title rather than squeezing it away
Look target: reference — the hub's Needs you card as drawn today, one reason, rendered by `wigley:make` (the lead, not
           the implementer) from the main clone `~/Documents/wigley-ai-gui` at origin/main before this task starts (the
           branch's tree has a red typecheck from 03 until 07, and the read side there is unchanged from main), from
           the managers demo step (`drive` skill, the live app window size, real 2x pixels), saved under the session
           scratchpad as `needs-you-before.png`; when the main clone is not on origin/main or the app does not start
           there, the sign-off goes out with the design.md text as its reference and says why. No artist layout
           exists, so the design.md text above is the layout; renders the user signs off — the Needs you group showing
           a card with two entries (`Review` with text, `Answer` with text), a card with one entry, and an unrouted
           card, cropped tight to the group
Look sign-off: once this group commits, `wigley:make` renders the look target's renders and sends a `look` question
           (sign_off) beside the reference; 07 starts only after the sign-off (05 runs meanwhile); a send-back fixes
           this task's layout before 07 runs
Done when: the test files above pass (npm test script, filtered); the look is signed off
Commit:    one commit for the group

## What changes

- **intake-state.ts.** Accept `version` 3 only (2 shows nothing and logs once, as an unknown version does today).
  `readWaits` reads a list:
  - null or a missing `waits` reads as `[]`; any other non-list value fails the item, as today's bad waits does
  - an element that is not an object, a `text` that is neither a string nor null, or a `kind` that is not a string
    fails the item
  - an element whose `kind` is a string but not a known kind is dropped (the item stays); text `""` reads as null
  - a second entry of a kind already read is dropped (the first stays)
  - the kept entries are sorted into `INITIATIVE_WAITS_KINDS` order, whatever order the show printed
  - `unrouted` is `state === 'captured' && waits.some(isUnroutedWaits)`.
- **initiatives-model.ts.** A Needs you item carries `reasons: NeedsYouReason[]`, one per entry in list order. On a
  card whose `unrouted` is true, the entry for which `isUnroutedWaits(entry)` holds maps to `'unrouted'`; every other
  entry maps to its kind. A card that is not captured keeps `input` for an entry with the unrouted text, as today.
  `needsYou` grouping uses contract's `needsYou`.
- **hub-sections.ts.** Each Needs you card's `reasons` list from the item's entries: `reasonText` from `REASON_TEXTS`,
  `waitsText` the entry's text. The summary count stays one per card.
- **layout.d.ts / layout.js / layout.css.** `drawNeedsYouCard` draws one `kit.tag(head, reasonText, 'warning')` per
  reason after the title, then the `from` line, then one quiet line per reason with a `waitsText`, prefixed
  `<reasonText>: ` when there are two or more reasons and the text does not already start with that. In the
  Needs you card's head rule in `layout.css`, add `flex-wrap: wrap` and give the title a `min-width` (about a third of
  the card) so it keeps its ellipsis; no new colours.
- **demo-steps.ts.** The sample cards' `waits` become lists. Add one sample card: title `Board card moves`, state
  `routed`, waits `review` (`plan ready for review`) and `answer` (`Board card moves: who decides`), its id following
  the file's existing sample-id scheme. Every count assertion over the demo's Needs you cards (demo-steps and
  hub-sections tests) rises by one.

## Tests

- `intake-state.test.ts`: `readLedgerShow_ReadsVersionTwo` → `readLedgerShow_ReadsVersionThree ($case)`; the waits rows
  become: none (`[]`), null and missing (`[]`), each kind with and without text, two kinds printed out of kind order
  (read back in kind order), an unknown kind dropped, a duplicate kind (first kept), a non-list fails the item, a
  non-object element fails the item, version 2 shows nothing; the unrouted rows read a list.
- `initiatives-model.test.ts`: `needsYou ($state, open $open, unrouted $unrouted, waits $waits)` rows with lists
  (empty, one, two); `reasons` rows: waits `[answer, review]` → `['answer', 'review']`; a captured unrouted card that also waits on `answer` → `['answer', 'unrouted']`; a routed card whose
  `input` text starts `Unrouted: ` → `['input']`.
- `hub-sections.test.ts`: `hubSections_Initiatives` case for a two-entry card (both reasons, both texts) and the
  summary counting it once.
- `layout.test.ts`: `initiatives_DrawsEachGroupAndFold` rows:
  - a card with `review` (`plan ready`) and `answer` (`which look`): tags `Answer`, `Review` in that order after the
    title, then the from line, then `Answer: which look`, `Review: plan ready`
  - an unrouted card that also waits on `answer`: its unrouted line shows its text once, not `Unrouted: Unrouted: …`
  - a one-reason card: one tag, its line with no prefix
- `demo-steps.test.ts`: the test's `initiatives` helper prints each card's waits as its kinds joined by `+`; the new
  sample appears in Needs you as `answer+review`.

## Premises

## Proof
