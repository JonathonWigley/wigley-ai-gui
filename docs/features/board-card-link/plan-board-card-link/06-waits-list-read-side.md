# 06 — The waits list on the read side and Needs you

Status: done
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
  `<reasonText>: ` when there are two or more reasons and the text does not already start with that. Every card shares one head rule today (`.managers-initiative-head`, `layout.css`
  about lines 106-121); `drawNeedsYouCard` adds a second class, `managers-needs-you-head`, to its head, and a new rule
  for that class adds `flex-wrap: wrap` and gives the title a `min-width` (about a third of the card) so it keeps its
  ellipsis. Other cards' heads are unchanged; no new colours.
- **demo-steps.ts.** The sample cards' `waits` become lists. Add one sample card: title `Board card moves`, state
  `routed`, waits `review` (`plan ready for review`) and `answer` (`Board card moves: who decides`), its id following
  the file's existing sample-id scheme. `demo-steps.test.ts` lists every shown card one line each (about
  lines 127-152), so the new card adds a line there; `hub-sections.test.ts` builds its own fixtures and is untouched
  by the demo.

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

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `readLedgerShow` exists and reads show version 2 only today | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/intake-state.ts` 90–98 (`readVersion(stdout, 2)`) |
| An unknown show version shows nothing and logs once today | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 423–426 (`<name> has version <v>; showing nothing`, logKey); `src/plugins/managers/main/initiatives-watch.test.ts` 300–310 ("version 1 shows nothing, logged once") |
| `readWaits` exists and a bad waits fails the item today | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/intake-state.ts` 217–220, 258–284 |
| A waits text `""` reads as null today | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/intake-state.ts` 282 |
| `unrouted` is `state === 'captured' && isUnroutedWaits(waits)` today | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/intake-state.ts` 253 |
| 03 produces `Initiative.waits: readonly InitiativeWaits[]`, `INITIATIVE_WAITS_KINDS` in the tool's order, `isUnroutedWaits(waits: InitiativeWaits)`, `needsYou` (`waits.length > 0`) | plan | sibling | holds | `03-board-writer-runner.md` Produces and What changes (contract.ts); plan.md § File Structure shared names |
| The tool's show JSON version 3 prints `waits` as a list, one entry per kind, in the order answer, review, input, install, pick, `[]` for nothing | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 79, 325–346 (at 528fff9e1) |
| The unrouted entry's text starts `Unrouted: ` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/contract.ts` 97–104 (`UNROUTED_PREFIX`, `UNROUTED_WAITS.text` `Unrouted: your manager has not sorted this message yet`) |
| A card that is not captured keeps `input` for an entry with the unrouted text, as today | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/page/initiatives-model.ts` 46 (reason from `unrouted`, else `waits.kind`); `src/plugins/managers/main/intake-state.ts` 253 |
| `initiatives-model.ts` has a Needs you entry with one `reason` and groups through contract's `needsYou` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/page/initiatives-model.ts` 1–13, 41–50 |
| `NeedsYouReason` is waits kinds plus `unrouted` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/page/initiatives-model.ts` 8; `src/plugins/managers/layouts/layout.d.ts` 62–68 |
| `REASON_TEXTS` in hub-sections maps each reason to its word (`Unrouted` for unrouted) | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/page/hub-sections.ts` 123–130 |
| hub-sections builds each Needs you card's `reason`, `reasonText`, `waitsText` from the item | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/page/hub-sections.ts` 234–244 |
| The hub's summary counts one per Needs you card | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/page/hub-sections.ts` 152 (`needsYou.items.length`) |
| `NeedsYouCardInput` in `layout.d.ts` holds `reason`, `reasonText`, `waitsText` under a doc comment | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/layouts/layout.d.ts` 70–82 |
| `drawNeedsYouCard` draws `kit.tag(head, reasonText, 'warning')` after the title, then the from line, then one quiet waits line | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/layouts/default/layout.js` 112–119 (drawCard), 128–137 |
| `kit.tag` takes a `warning` tone | wigley-ai-gui@board-card-link | tree | holds | `src/shared/page/layout-host/kit.d.ts` 5–14, 330 |
| `layout.css` holds a Needs you card's head rule to take `flex-wrap: wrap` and a title `min-width` | wigley-ai-gui@board-card-link | tree | holds | Fixed in the task after the re-check, which found it false: `src/plugins/managers/layouts/default/layout.css` 106–121: the only head rule is `.managers-initiative-head` (and its `.managers-initiative-title` at `flex: 1 1 0; min-width: 0`), shared by every card `drawCard` draws (`src/plugins/managers/layouts/default/layout.js` 112–119), In progress cards included; no Needs-you-only rule exists, so the change either lands on all cards or needs a new Needs-you class |
| `selftest-fixture.ts`'s fake `intake` prints a version 2 show about line 97 | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/selftest-fixture.ts` 97 (and comment 64) |
| `initiatives-watch.test.ts` has version 2 shows about lines 68 and 395 and a `waits: null` factory about line 975 | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/initiatives-watch.test.ts` 68, 395, 975 |
| `manager-flow.test.ts` has a `waits: null` factory about line 10 | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/manager-flow.test.ts` 10, 29 |
| `page/start.test.ts` has `waits: null` about line 96 and a single `waits` about line 1081 | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/page/start.test.ts` 96, 1081 |
| `main/start.test.ts` holds the same shapes and is 07's file | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.test.ts` 1251, 5713; plan.md § File Structure lists it under 07 |
| `intake-state.test.ts` has `readLedgerShow_ReadsVersionTwo` and unrouted rows | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/intake-state.test.ts` 364–410, 560 |
| `initiatives-model.test.ts` has `needsYou ($state, open $open, unrouted $unrouted, waits $waits)` and reason rows | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/page/initiatives-model.test.ts` 58–79, 105–121, 213–215 |
| `hub-sections.test.ts` has `hubSections_Initiatives` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/page/hub-sections.test.ts` 702 |
| `layout.test.ts` has `initiatives_DrawsEachGroupAndFold` over Needs you card inputs | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/layouts/default/layout.test.ts` 110–130, 331 |
| `demo-steps.test.ts` has an `initiatives` helper that prints each card's waits | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/page/demo-steps.test.ts` 9–11, 44–45 (prints `waits?.kind ?? 'none'` per shown card) |
| `demo-steps.ts` sample cards carry `waits` and follow an `I<n>` sample-id scheme | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/page/demo-steps.ts` 50–64 (`sampleInitiative`), 83–115 (I52, I29, I47, I53, …) |
| Count assertions over the demo's Needs you cards exist in the demo-steps and hub-sections tests, and the new sample shows "in Needs you" there | wigley-ai-gui@board-card-link | tree | holds | Fixed in the task after the re-check, which found it false: `src/plugins/managers/page/demo-steps.test.ts` 127–152: the test asserts the full list of shown cards (`shownInitiatives`, one line per card, every group), with no Needs you count; the new card adds a line (`b1: routed - Board card moves answer+review`). `src/plugins/managers/page/hub-sections.test.ts` builds its own `initiative(...)` fixtures (e.g. 380–400) and never reads the demo samples |
| design.md § The manager's side pane (c047dba29) gives one warning tag per entry in the tool's kind order ending the first line, `Unrouted` in place of `Input`, each text on its own quiet line led by its tag's word when more than one | wigley-ai-gui@board-card-link | tree | holds | `docs/features/managers/design.md` 485–521 at c047dba29 (Needs you bullet); § Initiatives 156–224 ("shows a reason tag for each entry") |
| Form 1797349114-aca3f4ff Q1 chose one entry per kind with Needs you showing every reason, as recommended | world | world | holds | `/Users/jonathonwigley/.agents/wigley-forms/rounds/1797349114-aca3f4ff.json`: Q1 `recommend` 1, answer index 1 `choice` 1 |
| The repo's npm test script runs filtered | wigley-ai-gui@board-card-link | tree | holds | `package.json` 23 (`"test": "vitest run"`, takes a file filter) |
| The main clone exists and is on origin/main for the reference render | wigley-ai-gui@board-card-link | tree | holds | `/Users/jonathonwigley/Documents/wigley-ai-gui` on `main` at bb447aba6, equal to its local `origin/main`, working tree clean (origin not fetched in this check) |
| The branch's read side is unchanged from main | wigley-ai-gui@board-card-link | tree | holds | `git diff --stat bb447aba6 ccde61267 -- src/` is empty |
| The branch's typecheck is red from 03 until 07 | plan | sibling | holds | `03-board-writer-runner.md` Done when |
| The managers demo step can be rendered through the `drive` skill | wigley-ai-gui@board-card-link | tree | holds | `.agents/skills/drive/SKILL.md` 3, 173–174 (`screenshot`); `docs/features/demo/design.md` 82, 144 (steps run in a drive run, `demo.goTo`); `src/plugins/managers/page/demo-steps.ts` 172 (`managers.section`) |

## Proof

Commit cbefe9781 · proof: Diff read: readLedgerShow version 3, NeedsYouEntry.reasons, NeedsYouReasonInput and reasons in layout.d.ts, managers-needs-you-head class and CSS rule, demo I54 present; typecheck clean on the group's 16 files (remaining errors are 04/05/07 files, as planned); oxfmt and oxlint clean · concerns: hub-sections pairs reasons[index] with waits[index].text by position; start.test.ts (07) still prints version 2 shows; title min-width 33% to tune at the look
