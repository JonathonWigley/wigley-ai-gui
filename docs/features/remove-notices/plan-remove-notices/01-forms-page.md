# 01 — Forms page drops the notice

Status: not started
Type: Task
Rung: hard · one causal chain (the notices rail stop, its line cursor, pane, card and commands) across about 20 interacting page files, plus the page-facing contract and manifest members 02 builds on
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/forms/contract.ts` (only the members named under Produces; 02 owns the rest)
- modify `src/plugins/forms/manifest.ts` (only the command entries and labels named below; 02 owns the rest)
- delete `src/plugins/forms/page/kinds/notice/notice-card.ts`
- modify `src/plugins/forms/page/kinds/formats.ts`
- modify `src/plugins/forms/page/kinds/page-kinds.ts`
- modify `src/plugins/forms/page/kinds/item-format.ts`
- modify `src/plugins/forms/page/round-model.ts`
- modify `src/plugins/forms/page/round-draft.ts`
- modify `src/plugins/forms/page/round-answers.ts`
- modify `src/plugins/forms/page/form-state.ts`
- modify `src/plugins/forms/page/boxes.ts`
- modify `src/plugins/forms/page/view-model.ts`
- modify `src/plugins/forms/page/forms-commands.ts`
- modify `src/plugins/forms/page/round-view.ts`
- modify `src/plugins/forms/page/demo-steps.ts`
- modify `src/plugins/forms/page/forms.css`
- modify `src/plugins/forms/page/test-rounds.ts`
- modify `src/plugins/forms/page/layout/layout-panes.ts`
- modify `src/plugins/forms/page/layout/layout-resolver.ts`
- modify `src/plugins/forms/page/layout/read-layout.ts`
- modify `src/plugins/forms/page/layout/card-kit.ts`
- modify `src/plugins/forms/layouts/layout.d.ts`
- modify `src/plugins/forms/layouts/default/layout.js`
- modify `src/plugins/forms/layouts/default/layout.css`
- modify `src/plugins/keymap.ts`
- test `src/plugins/forms/page/boxes.test.ts`
- test `src/plugins/forms/page/demo-steps.test.ts`
- test `src/plugins/forms/page/form-state.test.ts`
- test `src/plugins/forms/page/forms-commands.test.ts`
- test `src/plugins/forms/page/forms-view.test.ts`
- test `src/plugins/forms/page/start.test.ts`
- test `src/plugins/forms/page/kinds/card-input.test.ts`
- test `src/plugins/forms/page/kinds/formats.test.ts`
- test `src/plugins/forms/page/kinds/page-kinds.test.ts`
- test `src/plugins/forms/page/layout/card-kit.test.ts`
- test `src/plugins/forms/page/layout/layout-cards.test.ts`
- test `src/plugins/forms/page/layout/layout-panes.test.ts`
- test `src/plugins/forms/page/layout/layout-resolver.test.ts`
- test `src/plugins/forms/page/layout/read-layout.test.ts`
- test `src/plugins/forms/page/round-answers.test.ts`
- test `src/plugins/forms/page/round-draft.test.ts`
- test `src/plugins/forms/page/round-model.test.ts`
- test `src/plugins/forms/page/round-view.test.ts`
- test `src/plugins/forms/page/view-model.test.ts`

Trees:     wigley-ai-gui@main
Consumes:  nothing (`item-kinds.ts`, `main/**` and the rest of `contract.ts` and `manifest.ts` stay as they are until 02)
Produces:  the forms page registers no `notice` page kind: `BUILT_IN_PAGE_KINDS` in `src/plugins/forms/page/kinds/formats.ts` is `[findingPageKind, memoryReviewPageKind, questionPageKind]`
           `export type BuiltInCard = Exclude<BuiltInItemKind, 'notice'>;` in `src/plugins/forms/page/kinds/item-format.ts`, so no page Record keyed by `BuiltInCard` holds a `notice` key and 02 can narrow `BuiltInItemKind` without touching the page
           `RailItem` in `src/plugins/forms/page/round-model.ts` is `RoundItem` alone (no `NoticesStop`, no `isNoticesStop`)
           `Layout` and `CompleteLayout` in `src/plugins/forms/layouts/layout.d.ts` with no `notices` pane, `LayoutCards` with no `notice` card
           `RoundPlace` in `src/plugins/forms/contract.ts` with no `noticeLine` field (`focus`, `reviewRow`, `view`, `confirmReturnView`)
           `PageKind.railOrder: number` in `src/plugins/forms/contract.ts` (no `null` case)
           `src/plugins/forms/contract.ts` without `formsToggleNoticeAtCommand` and `formsFocusNoticeAtCommand`
           `formsManifest.commands` in `src/plugins/forms/manifest.ts` without `toggleNotice`, `toggleNoticeAt`, `focusNoticeAt`; `nextLine` and `prevLine` kept under those names

## What goes

The notices rail stop and everything that draws or drives it:

- **Kind**: `notice-card.ts` is deleted; `formats.ts` drops it from `BUILT_IN_PAGE_KINDS`. With no page registration,
  main's notice items (still sent until 02) become a held kind (`round-model.ts` `HeldEntries`): never drawn, their
  `notice_comments` written back unchanged by `buildBody`. This is the existing path for any kind the page lacks.
- **Kind registry** (`page-kinds.ts`): `NOTICES_STOP_ID`, `NOTICE_KIND_ID`, the reserved-id check and the null
  rail-order check go (the type now forbids null); `pageKindTable` sorts every kind by `railOrder`.
- **Round model** (`round-model.ts`): `NoticesStop`, `isNoticesStop`, `NoticeAnswer`, `NOTICE_KIND`, `noticeCount`,
  the `openNotices` and `noticeLine` fields of `RoundState`, and the notices stop appended by `railItems`.
  `sameRailItem` compares kind and index only.
- **Draft** (`round-draft.ts`): the `openNotices` / `noticeLine` seeding goes.
- **Form state** (`form-state.ts`): the `toggleNotice`, `moveNoticeLine` and `focusNotice` actions and their reducers,
  `isNoticeInRange`, `restoredNoticeLine`, and `noticeLine` in the place it writes to and restores from
  `formsPlaceSlot`.
- **Contract** (`contract.ts`, these members only): `RoundPlace.noticeLine` and its comment clause ("the notices
  stop's line cursor …"); `formsToggleNoticeAtCommand`, `formsFocusNoticeAtCommand` and their comments;
  `PageKind.railOrder` becomes `number`, its comment dropping "null only for `notice` …"; the `FormsPageExports`
  comment drops "the id `notices`, a null `railOrder` on any id but `notice`," from what `registerKind` throws on.
  Saved places written before the change may hold `noticeLine`; the restore reads only the fields it names.
- **Manifest** (`manifest.ts`, these entries only): the `toggleNotice`, `toggleNoticeAt`, `focusNoticeAt` commands;
  the labels of `nextLine`, `prevLine` and `acceptRecommendation` (pinned below). The settle-audit setting description
  stays for 02.
- **Boxes** (`boxes.ts`): the notices-stop branch of the shown boxes and the `focusNotice` box mapping for a kind with
  no rail order.
- **Answers** (`round-answers.ts`): the notices-stop guards.
- **View model** (`view-model.ts`): the `'notices'` status and rail label/title (`N`, `Notices · <count>`),
  `noticeToggledLine`, `toggleNoticeLine`, `lineCursorLine`, the `notices` log name.
- **Commands** (`forms-commands.ts`): the `toggleNotice`, `toggleNoticeAt`, `focusNoticeAt` handlers, `noticesStop`,
  `toggleCursorLine`, `focusCursorLineBox`, `focusNamedNotice`, `toggleNamedNotice`; `ANSWER_FIELDS` becomes
  `['notes']`; `acceptRecommendation`, `editNotes`, `moveItem`, `focusedAnswer` lose their notices-stop branches;
  `moveLine` (behind `nextLine` / `prevLine`) always moves by item, as `nextItem` / `prevItem` do.
- **Panes and layouts**: `buildNoticesPane`, `drawNotices`, `drawNoticeLine`, `NoticesDraw`, `NoticeLine` and the
  notices rail-entry status in `layout-panes.ts`; the `notices` pane pick, `noticeCards` picks and changes, and the
  null-rail-order item collection in `layout-resolver.ts`; the notices-pane redraw in `round-view.ts`;
  `notices` and `notice` in `read-layout.ts`'s `FUNCTION_PARTS` / `CARD_KINDS`; the `notice` entry of
  `BUILT_IN_KITS` in `card-kit.ts` and its comment.
- **Layout contract** (`layouts/layout.d.ts`, served to layout authors by `main/start.ts` as raw text): `NoticeCard`,
  `LayoutCards.notice`, `NoticeLineInput`, `NoticesInput`, `NoticesKit`, `Layout.notices`, `CompleteLayout.notices`,
  and every comment naming notices, the notices stop, `N`, `forms.focusNoticeAt` / `forms.toggleNoticeAt`, or the
  `comment` box field.
- **Default layout** (`layouts/default/layout.js`): `NOTICE_TONES`, `cards.notice`, the `notices` pane, the two
  header-comment bullets (notice card, notices pane); `layout.css` the `/* Notices */` block and the header comment's
  "the notices lines".
- **Styles** (`page/forms.css`): the `/* Notices … */` block (`.notice-line*` rules).
- **Keymap** (`src/plugins/keymap.ts`): the line `{ keys: 'za', scope: 'forms.forms', command: 'forms.toggleNotice' }`.
- **Demo step** (`demo-steps.ts`) caption.
- **Test helpers** (`test-rounds.ts`): the `notice()` builder, the `notices` round part, `noticeComments`.

## Decisions

- The notice kind goes entirely (plan.md § Decisions, "The forms tool loses the notice kind entirely").
- 01 owns the page-facing members of `contract.ts` and `manifest.ts` listed above: `formsCommandHandlers` returns
  `PageStart<typeof formsManifest>['commands']` (`src/contracts/plugin.ts` `PageStart`), which requires a handler for
  every page command the manifest declares, so the notice commands and their handlers go together. 01 edits nothing
  else in those two files, and nothing in `item-kinds.ts` or `main/**`.
- `BuiltInCard = Exclude<BuiltInItemKind, 'notice'>` while `BuiltInItemKind` still holds `'notice'`; 02 narrows
  `BuiltInItemKind` and may set `BuiltInCard` back to `BuiltInItemKind`.
- `nextLine` / `prevLine` stay commands under those names (keys `j` / `k`; 02's self-test key steps use them) and
  move by item.
- A user layout that still defines `notices` or `cards.notice` now fails to load with the existing
  `layout <name>: notices is not a layout part` error: local tool, no backwards compatibility (plan.md § Decisions).
- Between 01 and 02 an agent's notices are not drawn; nothing reads that state but the same run.

Pinned values:
- `demo-steps.ts` caption: `'Forms: an agent asks its questions and findings in one form'`
- manifest labels: `nextLine` `'next item'`, `prevLine` `'previous item'`, `acceptRecommendation`
  `'accept the recommendation'`

GIVEN a round main sends with notices and one question WHEN the page shows it THEN the rail holds only the question's
stop, no notices pane draws, and `buildBody` writes the round's `notice_comments` entries back unchanged.
GIVEN the forms view on any item WHEN `j` runs THEN focus moves to the next item.
GIVEN the forms manifest WHEN its commands are listed THEN `toggleNotice`, `toggleNoticeAt` and `focusNoticeAt` are
absent and no key binds `forms.toggleNotice`.
GIVEN a saved place holding `noticeLine: 2` from before the change WHEN the round restores THEN focus, review row and
view restore as saved.
GIVEN a layout module defining `notices` WHEN read THEN `readLayout` throws `layout <name>: notices is not a layout part`.

## Tests

Delete (they only assert notice behaviour):
- `form-state.test.ts` the `describe('notice lines')` block; the row "jumps from the notices stop in the rail to the
  notices page, keeping the review cursor"; the `placeRestored` table rows "a line inside the notices", "a line past
  the last notice", "line 0 on a round with notices" and the test "restores the notice line held to the notices: $case".
- `forms-commands.test.ts` every case of the notice-line table (`toggleNotice …`, `toggleNoticeAt …`,
  `focusNoticeAt …`, `nextLine`/`prevLine` on the notices stop, "leaves the box with the cursor line closed") and the
  `toggleNotice on Alpha changes nothing` row.
- `layout-panes.test.ts` the `describe('notices pane')` block (`noticesPane_*`, `noticesLine_HeadClick_RunsToggleNoticeAt`)
  and `railPane_NoticesStop_EntryIsLastWithItsLabelAndTitle`; helpers `drawNoticesPane`, `noticeLines`, `noticesState`.
- `round-view.test.ts` `rebuild_OpenNoticeLine_KeepsItOpenItsCursorAndItsFocusedBox`,
  `setLayouts_NoticeCardChanged_RedrawsOnlyTheNoticesPane`.
- `card-input.test.ts` `noticeCardInput_CarriesIndexAndBadge`.
- `round-answers.test.ts` the three "does nothing on the notices stop" rows and "runs from the first or last
  question with the notices stop focused".
- `round-draft.test.ts` the "no notices" / notice-count table of open lines and cursor.
- `view-model.test.ts` "logs a click on the notices stop as a jump to notices".
- `read-layout.test.ts` rows "only a notices pane" and "a notices pane that is not a function".

Change:
- `layout-resolver.test.ts` `pickRoundLayouts_CardsPerStop_NoticeCardsByNotice_PanesWithoutItem` becomes
  `pickRoundLayouts_CardsPerStop_PanesWithoutItem` without its notice cards; `changedPicks` loses its `noticeCards`
  rows; `itemLayout_ReadsEachKindsItem`, `roundLayoutNames_RoundAndItems_UniqueWithoutNulls` and
  `pickRoundLayouts_PanesSkipTheItemLayout` drop their notice items.
- `round-draft.test.ts` "restores choices, text, dont ask, notice comments and the note" becomes "restores choices,
  text, dont ask and the note"; "writes every question and notice with its 1-based index" becomes "writes every
  question with its 1-based index". A held kind's pass-through that used `notice_comments` switches to a plugin
  kind's key (`poll`), so the page tests name no notice.
- `view-model.test.ts` "shows the notices stop and a stop of a kind with no answer as idle" becomes "shows a stop of a
  kind with no answer as idle"; the rail-entry and `pagerInput` cases drop their notices.
- `read-layout.test.ts` "every card kind and a head" drops `notice`.
- `formats.test.ts`: the label test iterates `['finding', 'memory_review', 'question']` and expects 3 distinct labels.
- `page-kinds.test.ts`: the `an id already added` table drops the `notices` reserved-id and null-rail-order rows.
- `round-model.test.ts`: "the findings, then the questions, then the notices stop" becomes "the findings, then the
  questions", with no notices stop.
- `forms-view.test.ts` (`restoredRound_AddsItsPopupRestored_NewRoundDoesNot`, line ~456) and `page/start.test.ts`
  (line ~157): drop `noticeLine: 0` from their `RoundPlace` literals; `form-state.test.ts` place tests (~793, ~810)
  drop `noticeLine` from the places they save and compare.
- `layout-panes.test.ts` `reviewRow_CursorRow_HoldsTheJumpPrompt` and the `rail` block, `layout-cards.test.ts`
  `buildLayoutCard_WithRollback_RecordsItsDispose`, `card-kit.test.ts` `choiceGroups_UnofferedAction_LabelsValue`,
  `boxes.test.ts` (`roundViewBoxes`, the notes-box rows), `form-state.test.ts` "mixed round" and "navigation and views
  are not edits", `demo-steps.test.ts`: drop the notices from their sample rounds and any `toggleNotice` /
  `moveNoticeLine` action; assertions on the remaining items stay.

No test is added: the removals leave nothing new to pin.

Stay until 02 (they build a `FormBody`, whose `notice_comments` 02 removes): `presented-round.test.ts:20` and
`form-state.test-support.ts:100` (`notice_comments: []`).

## Done when

- `npm run typecheck` and `npm run lint` pass.
- `npm test -- src/plugins/forms/page src/plugins/forms/layouts src/main/keybindings.test.ts src/main/config/user-keymap.test.ts` passes.
- `npm test -- src/plugins/forms/main` still passes unchanged (claims: no file under `main/` imports from `page/`,
  reads `RoundPlace`, `formsToggleNoticeAtCommand` or `formsFocusNoticeAtCommand`, or reads `layouts/layout.d.ts`
  except `main/start.ts`'s `?raw` import, which no test compares).
- `git grep -n -i notice -- src/plugins/forms/page src/plugins/forms/layouts src/plugins/keymap.ts` prints only
  `Exclude<BuiltInItemKind, 'notice'>` in `item-format.ts` and the two "stay until 02" test lines above.
- `git grep -n -E "toggleNotice|focusNotice|noticeLine|notice line" -- src/plugins/forms/contract.ts src/plugins/forms/manifest.ts`
  prints nothing.
- The forms self-test is not run here: `main/selftest-script.ts` layouts still define `cards.notice` (which
  `readLayout` now refuses) and its key steps describe notice lines; 02 updates them and 11 (Final verification) runs
  the self-test.
- Live checks: none of its own; 11 (Final verification) covers the run.

Commit:    one commit for the group

## Premises

## Proof
