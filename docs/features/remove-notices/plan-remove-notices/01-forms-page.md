# 01 — Forms page drops the notice

Status: done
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
- modify `src/plugins/forms/page/form-state.test-support.ts`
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
           `export type BuiltInCard = Exclude<BuiltInItemKind, 'notice'>;` in `src/plugins/forms/page/kinds/item-format.ts`, so no page Record keyed by `BuiltInCard` holds a `notice` key; 02 narrows `BuiltInItemKind`, sets this alias back to `BuiltInItemKind` and removes the `kind !== 'notice'` narrowing in `layout-resolver.ts`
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
  (`form-state.test-support.ts`): its `Notice` import, its own `notice()` builder, the `notices: [notice('N1')]` parts
  of `mixedRound` / `findingRound` (~117-132) and their "the notices stop" comments; its importers
  (`form-state.test.ts`, `round-answers.test.ts`, `round-draft.test.ts`, `round-model.test.ts`) stop importing
  `notice`. `demo-steps.test.ts`, `layout/card-kit.test.ts`, `layout/layout-cards.test.ts`, `view-model.test.ts`,
  `boxes.test.ts`, `forms-commands.test.ts`, `round-view.test.ts`, `layout/layout-panes.test.ts` and
  `kinds/card-input.test.ts` import `notice` from `test-rounds.ts` and drop it with that file's builder.

## Decisions

- The notice kind goes entirely (plan.md § Decisions, "The forms tool loses the notice kind entirely").
- 01 owns the page-facing members of `contract.ts` and `manifest.ts` listed above: `formsCommandHandlers` returns
  `PageStart<typeof formsManifest>['commands']` (`src/contracts/plugin.ts` `PageStart`), which requires a handler for
  every page command the manifest declares, so the notice commands and their handlers go together. 01 edits nothing
  else in those two files, and nothing in `item-kinds.ts` or `main/**`.
- `BuiltInCard = Exclude<BuiltInItemKind, 'notice'>` while `BuiltInItemKind` still holds `'notice'`; 02 narrows
  `BuiltInItemKind` and may set `BuiltInCard` back to `BuiltInItemKind`. `layout-resolver.ts` indexes `LayoutCards` by
  `BuiltInCard` too (~51 `LayoutCards[BuiltInItemKind]`, and the `cards?.[kind]` lookup ~183 after
  `isBuiltInItemKind`, narrowed with `kind !== 'notice'`), since `LayoutCards` loses `notice` here and `item-kinds.ts`
  is 02's.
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
  kind with no answer as idle"; the rail-entry and `pagerInput` cases drop their notices; the "no notices" comments
  (~37, ~646) go.
- `read-layout.test.ts` "every card kind and a head" drops `notice`; the row "a card that is not a function" (~46)
  becomes `cards: { finding: card, question: 'plain' }`, `names: 'cards.question'`, so it still reaches the
  not-a-function path.
- `formats.test.ts`: the label test iterates `['finding', 'memory_review', 'question']` and expects 3 distinct labels.
- `page-kinds.test.ts`: the `an id already added` table drops the `notices` reserved-id and null-rail-order rows.
- `round-model.test.ts`: "the findings, then the questions, then the notices stop" becomes "the findings, then the
  questions", with no notices stop.
- `forms-view.test.ts` (`restoredRound_AddsItsPopupRestored_NewRoundDoesNot`, line ~456) and `page/start.test.ts`
  (line ~157): drop `noticeLine: 0` from their `RoundPlace` literals; `form-state.test.ts` place tests (~793, ~810)
  drop `noticeLine` from the places they save and compare.
- `layout-cards.test.ts` `buildLayoutCard_WithRollback_RecordsItsDispose` (~177-217) is rebuilt on the default
  layout's question card: a round of one question, item `{ kind: 'question', index: 1 }`, released box
  `{ field: 'notes', item: { kind: 'question', index: 1 } }`; it still pins "records its dispose, releases once".
- `layout-panes.test.ts` `reviewRow_CursorRow_HoldsTheJumpPrompt` and the `rail` block, `card-kit.test.ts` `choiceGroups_UnofferedAction_LabelsValue`,
  `boxes.test.ts` (`roundViewBoxes`, the notes-box rows), `form-state.test.ts` "mixed round" and "navigation and views
  are not edits", `demo-steps.test.ts`: drop the notices from their sample rounds and any `toggleNotice` /
  `moveNoticeLine` action; assertions on the remaining items stay.

Add, one row each beside its neighbours:
- `round-model.test.ts` (or `round-view` where `railItems` / `buildBody` are tested): a round of one question plus a
  main-style `notice` item with `bodyKeys.notice = 'notice_comments'` gives `railItems` of the question only and a
  `buildBody` that returns the held entries unchanged — catches a page that still draws or drops main's notices
  before 02.
- the `placeRestored` place table: a saved place holding `noticeLine: 2` restores focus, `reviewRow` and view —
  catches a restore that breaks on an old saved place.
- `read-layout.test.ts` throws table: `{ module: { default: { notices: card } }, names: 'notices is not a layout part' }`
  — catches a layout reader that still accepts a notices pane.

Stay until 02 (they build a `FormBody`, whose `notice_comments` 02 removes, or compare `buildBody` output, which writes
a held `notice_comments` while `BUILT_IN_KIND_SPECS` keeps the notice kind): `presented-round.test.ts:20`,
`form-state.test-support.ts:100` (`notice_comments: []`), and `round-draft.test.ts` ~534 (`const body: FormBody`) and
its `buildBody` comparisons ~403-408 and ~616-621. `form-state.test.ts` `REVIEW_ROW_TWO` (~735) drops `noticeLine`
with the place tests that spread it.

## Done when

- `npm run typecheck` and `npm run lint` pass.
- `npm test -- src/plugins/forms/page src/plugins/forms/layouts src/main/keybindings.test.ts src/main/config/user-keymap.test.ts` passes.
- `npm test -- src/plugins/forms/main` still passes unchanged (claims: no file under `main/` imports from `page/`,
  reads `RoundPlace`, `formsToggleNoticeAtCommand` or `formsFocusNoticeAtCommand`, or reads `layouts/layout.d.ts`
  except `main/start.ts`'s `?raw` import, which no test compares).
- `git grep -n -i notice -- src/plugins/forms/page src/plugins/forms/layouts src/plugins/keymap.ts` prints only
  `Exclude<BuiltInItemKind, 'notice'>` in `item-format.ts`, the `kind !== 'notice'` narrowing in `layout-resolver.ts`,
  the five "stay until 02" test lines above (`presented-round.test.ts` ~20, `form-state.test-support.ts` ~100,
  `round-draft.test.ts` ~407, ~557, ~621), and the three added rows' old-input lines (main's `notice` item,
  `noticeLine: 2`, the `notices` layout part).
- `git grep -n -E "toggleNotice|focusNotice|noticeLine|notice line" -- src/plugins/forms/contract.ts src/plugins/forms/manifest.ts`
  prints nothing.
- The forms self-test is not run here: `main/selftest-script.ts` layouts still define `cards.notice` (which
  `readLayout` now refuses) and its key steps describe notice lines; 02 updates them and 11 (Final verification) runs
  the self-test.
- Live checks: none of its own; 11 (Final verification) covers the run.

Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| Every file in Files exists (26 source files incl. `notice-card.ts`, 19 tests) | wigley-ai-gui@main | tree | holds | `git cat-file -e b4058b8ea:<path>` passed for every listed path; every page/layouts/keymap file with a notice hit is in Files except `src/plugins/forms/page/presented-round.test.ts`, which the task keeps until 02 |
| `BUILT_IN_PAGE_KINDS` is `[noticePageKind, findingPageKind, memoryReviewPageKind, questionPageKind]`, so dropping notice leaves the Produces order | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/kinds/formats.ts` 6, 12–17 |
| `BuiltInCard = BuiltInItemKind` in item-format.ts, keying `CardInputs` / `CardKits`, and `BUILT_IN_KITS` in card-kit.ts | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/kinds/item-format.ts` 46–54; `src/plugins/forms/page/layout/card-kit.ts` 163–168 |
| `BuiltInItemKind` still holds `'notice'` (02 narrows it) | wigley-ai-gui@main | tree | holds | `src/plugins/forms/contract.ts` 22 |
| layout-resolver.ts indexes `LayoutCards` by `BuiltInItemKind` at ~51 and `cards?.[kind]` after `isBuiltInItemKind` at ~183 | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/layout/layout-resolver.ts` 51, 183 |
| A kind main gave a bodyKey for and the page lacks becomes `HeldEntries`, written back unchanged by `buildBody` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/round-draft.ts` 23–44, 111–115; `src/plugins/forms/page/round-model.ts` 44 |
| Main sends a `notice` bodyKey `notice_comments` with each round | wigley-ai-gui@main | tree | holds | `src/plugins/forms/item-kinds.ts` 8–12 |
| page-kinds.ts holds `NOTICES_STOP_ID`, `NOTICE_KIND_ID`, the reserved-id and null-rail-order checks, and a null-filtering sort | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/kinds/page-kinds.ts` 6, 9, 75–83, 97–98 |
| round-model.ts holds `NoticesStop`, `isNoticesStop`, `NoticeAnswer`, `NOTICE_KIND`, `noticeCount`, `openNotices`, `noticeLine`, the appended stop and `sameRailItem`'s notices branch; `RailItem = RoundItem \| NoticesStop` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/round-model.ts` 20–26, 38, 59, 62, 79, 99–103, 120–123, 133–134 |
| round-draft.ts seeds `openNotices` / `noticeLine` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/round-draft.ts` 125–133 |
| form-state.ts holds `toggleNotice`, `moveNoticeLine`, `focusNotice`, `isNoticeInRange`, `restoredNoticeLine`, and `noticeLine` in the place it writes and restores | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/form-state.ts` 40–44, 152–167, 186–198, 215, 303–349 (the place reaches `formsPlaceSlot` through `src/plugins/forms/page/start.ts` 209) |
| The restore reads named `RoundPlace` fields, so an old saved `noticeLine` is ignored once its read goes | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/form-state.ts` 186–198 |
| `RoundPlace` is `focus`, `reviewRow`, `noticeLine`, `view`, `confirmReturnView`, with the "notices stop's line cursor" comment clause | wigley-ai-gui@main | tree | holds | `src/plugins/forms/contract.ts` 1121–1133 |
| `formsToggleNoticeAtCommand` and `formsFocusNoticeAtCommand` exist | wigley-ai-gui@main | tree | holds | `src/plugins/forms/contract.ts` 198, 205 |
| `PageKind.railOrder: number \| null` with "null only for `notice` …" | wigley-ai-gui@main | tree | holds | `src/plugins/forms/contract.ts` 840–841 |
| The `FormsPageExports` comment names "the id `notices`, a null `railOrder` on any id but `notice`," | wigley-ai-gui@main | tree | holds | `src/plugins/forms/contract.ts` 1101–1102 |
| Manifest declares `toggleNotice`, `toggleNoticeAt`, `focusNoticeAt`; `nextLine`, `prevLine`, `acceptRecommendation` labels name notice lines | wigley-ai-gui@main | tree | holds | `src/plugins/forms/manifest.ts` 25–36, 61–62, 119–126 |
| The settle-audit setting description names Decided notices (stays for 02) | wigley-ai-gui@main | tree | holds | `src/plugins/forms/manifest.ts` 298 |
| `formsCommandHandlers` returns `PageStart<typeof formsManifest>['commands']` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/forms-commands.ts` 120–122; `src/contracts/plugin.ts` 1010 |
| forms-commands.ts holds `ANSWER_FIELDS = ['notes', 'comment']`, `focusNamedNotice`, `toggleNamedNotice`, `noticesStop`, `toggleCursorLine`, `focusCursorLineBox`, and `moveLine` falling back to `moveItem` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/forms-commands.ts` 97, 509, 527, 594–671 |
| boxes.ts has the notices-stop branch and the `focusNotice` mapping for a kind with no rail order | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/boxes.ts` 71–91, 132–153 |
| round-answers.ts has notices-stop guards | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/round-answers.ts` 20, 181, 247–251 |
| view-model.ts has the `'notices'` status, `N` label, `Notices · <count>` title, `noticeToggledLine`, `toggleNoticeLine`, `lineCursorLine`, the `notices` log name | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/view-model.ts` 126, 205–220, 260, 269–295 |
| layout-panes.ts has `buildNoticesPane`, `drawNotices`, `drawNoticeLine`, `NoticesDraw`, `NoticeLine`, the `'notices'` rail-entry status | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/layout/layout-panes.ts` 198, 522–640, 764–766 |
| layout-resolver.ts has the `notices` pane pick, `noticeCards` picks and changes, the null-rail-order item collection | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/layout/layout-resolver.ts` 28, 63–95, 209–227, 258–285 |
| round-view.ts has the notices-pane draw and redraw | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/round-view.ts` 54, 64, 167–174, 467–502, 536–539, 618 |
| read-layout.ts lists `notices` in `FUNCTION_PARTS` and `notice` in `CARD_KINDS` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/layout/read-layout.ts` 16, 25 |
| layout.d.ts declares `NoticeCard`, `LayoutCards.notice`, `NoticeLineInput`, `NoticesInput`, `NoticesKit`, `Layout.notices`, `CompleteLayout.notices`, and comments naming the two commands and the `comment` box field | wigley-ai-gui@main | tree | holds | `src/plugins/forms/layouts/layout.d.ts` 47–51, 128, 137, 255, 289–299, 397–401, 459–460, 504–505 |
| Default layout.js holds `NOTICE_TONES`, `cards.notice`, the `notices` pane, two header bullets; layout.css the `/* Notices */` block and "the notices lines" | wigley-ai-gui@main | tree | holds | `src/plugins/forms/layouts/default/layout.js` 12, 22, 34–36, 72–73, 153–160; `src/plugins/forms/layouts/default/layout.css` 1, 161–162 |
| forms.css holds the `/* Notices … */` `.notice-line*` block | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/forms.css` 445–481 |
| keymap.ts binds `za` to `forms.toggleNotice`, `j` / `k` to `forms.nextLine` / `forms.prevLine` | wigley-ai-gui@main | tree | holds | `src/plugins/keymap.ts` 456, 458, 473 |
| The key tests name no notice command | wigley-ai-gui@main | tree | holds | no `notice` hit in `src/main/keybindings.test.ts` or `src/main/config/user-keymap.test.ts` |
| demo-steps.ts caption names notices today | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/demo-steps.ts` 41 |
| test-rounds.ts has `notice()`, the `notices` round part, `noticeComments`; `roundOf` takes bodyKeys from `BUILT_IN_KIND_SPECS` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/test-rounds.ts` 36, 114, 121–136, 240 |
| form-state.test-support.ts holds a `Notice` import, its own `notice()`, and `notices: [notice('N1')]` in `mixedRound` / `findingRound` (~117–132) with "notices stop" comments | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/form-state.test-support.ts` 6, 37–44, 117–132 |
| `form-state.test-support.ts`'s `notice` is imported by `form-state.test.ts`, `round-answers.test.ts`, `round-draft.test.ts`, `round-model.test.ts`, which stop importing it | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/form-state.test.ts` 12, `src/plugins/forms/page/round-answers.test.ts` 12, `src/plugins/forms/page/round-draft.test.ts` 23, `src/plugins/forms/page/round-model.test.ts` 13; the other two test-support importers take only `active` (`src/plugins/forms/page/demo-steps.test.ts` 11) or `active, run` (`src/plugins/forms/page/layout/card-kit.test.ts` 19) |
| `demo-steps.test.ts`, `layout/card-kit.test.ts`, `layout/layout-cards.test.ts` and `view-model.test.ts` import `notice` from `test-rounds.ts` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/demo-steps.test.ts` 19, `src/plugins/forms/page/layout/card-kit.test.ts` 32, `src/plugins/forms/page/layout/layout-cards.test.ts` 22, `src/plugins/forms/page/view-model.test.ts` 13 |
| Those nine are every importer of `test-rounds.ts`'s `notice` that must drop it with the builder | wigley-ai-gui@main | tree | holds | the first four, and five more: `src/plugins/forms/page/boxes.test.ts` 19, `src/plugins/forms/page/forms-commands.test.ts` 38, `src/plugins/forms/page/round-view.test.ts` 39, `src/plugins/forms/page/layout/layout-panes.test.ts` 23, `src/plugins/forms/page/kinds/card-input.test.ts` 6. All five are in Files and their notice cases are already under Delete/Change, so typecheck finds them; the list names all nine since 7281de44d's follow-up edit |
| `readLayout` throws `layout <name>: notices is not a layout part` for an unlisted part, and the throws table matches `mine.*<names>` | wigley-ai-gui@main | tree | holds | `src/shared/page/layout-host/read-layout-module.ts` 35–50; `src/plugins/forms/page/layout/read-layout.test.ts` 87–90 |
| The row `cards: { finding: card, question: 'plain' }`, `names: 'cards.question'` still reaches the not-a-function path | wigley-ai-gui@main | tree | holds | `question` is in `CARD_KINDS` (`src/plugins/forms/page/layout/read-layout.ts` 23); `requireLayoutParts` then throws `cards.question is not a function` (`src/shared/page/layout-host/read-layout-module.ts` 52–57) |
| No file under `main/` imports `page/`, reads `RoundPlace` or the two notice commands, or reads layout.d.ts but `start.ts`'s `?raw`, and no test compares it | wigley-ai-gui@main | tree | holds | only hit `src/plugins/forms/main/start.ts` 72 (used at 692); no forms test names `layoutTypes` |
| The self-test layouts define `cards.notice` and its steps describe notices | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 96–150, 252–253 |
| Each test named under Delete exists | wigley-ai-gui@main | tree | holds | `form-state.test.ts` 118, 349, 767–777; `forms-commands.test.ts` 378–606; `layout/layout-panes.test.ts` 321–358, 416, 564–761; `round-view.test.ts` 310, 566; `kinds/card-input.test.ts` 168; `round-answers.test.ts` 123, 447, 490, 643; `round-draft.test.ts` 105; `view-model.test.ts` 742; `layout/read-layout.test.ts` 11, 77 |
| Each test named under Change exists at the stated place | wigley-ai-gui@main | tree | holds | `layout/layout-resolver.test.ts` 156, 170, 183, 219, 251; `round-draft.test.ts` 75, 385; `view-model.test.ts` 405, 447; `layout/read-layout.test.ts` 13–15, 47–49; `kinds/formats.test.ts` 10, 13; `kinds/page-kinds.test.ts` 14–22; `round-model.test.ts` 31; `forms-view.test.ts` 452–456; `start.test.ts` 157; `form-state.test.ts` 735, 793, 810; `layout/layout-cards.test.ts` 180–214; `layout/layout-panes.test.ts` 258; `layout/card-kit.test.ts` 160; `boxes.test.ts` |
| A plugin kind's bodyKey (`poll`) is available for the held-kind pass-through | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/kinds/plugin-page-kind.test-support.ts` 44–55 (`bodyKey` defaults to `<id>_answers`) |
| `presented-round.test.ts:20`, `form-state.test-support.ts:100`, `round-draft.test.ts` ~534 body and ~403–408 / ~616–621 comparisons hold `notice_comments` and must stay until 02 | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/presented-round.test.ts` 20; `src/plugins/forms/page/form-state.test-support.ts` 100; `src/plugins/forms/page/round-draft.test.ts` 407, 534–557, 621; `FormBody.notice_comments` required at `src/plugins/forms/contract.ts` 508 |
| `round-draft.test.ts`'s saved-shapes tests (~560–621) keep their `buildBody` check once their `notices: [notice('N1')]` parts (569, 605) and `noticeComments(round)` check (592) go, which typecheck forces | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/round-draft.test.ts` 534–621; `roundOf` keeps every built-in bodyKey (`src/plugins/forms/page/test-rounds.ts` 121–136), so the saved `notice_comments` comes back as held entries and 557 / 621 still match |
| The five "stay until 02" lines hold `notice`: `presented-round.test.ts` ~20, `form-state.test-support.ts` ~100, `round-draft.test.ts` ~407, ~557, ~621 | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/presented-round.test.ts` 20; `src/plugins/forms/page/form-state.test-support.ts` 100; `src/plugins/forms/page/round-draft.test.ts` 407, 557, 621 |
| `view-model.test.ts` holds "no notices" comments at ~37 and ~646 | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/view-model.test.ts` 37 ("no notices, so"), 646 ("two questions and no notices") |
| After the change `git grep -i notice` over page/layouts/keymap prints only the `Exclude` line, the `kind !== 'notice'` narrowing, the five stay-until-02 lines and the three added rows' inputs | wigley-ai-gui@main | tree | holds | every one of the 43 files with a hit today (`git grep -c -i notice` at 7281de44d) is in Files or is `src/plugins/forms/page/presented-round.test.ts` (line 20 only); each remaining hit is named under What goes, Tests or the stay list |
| `npm run typecheck`, `npm run lint`, `npm test` scripts exist | wigley-ai-gui@main | tree | holds | `package.json` 17, 22, 23 |
| 02 narrows `BuiltInItemKind`, takes 01's `nextLine`/`prevLine`, uses them in self-test key steps | plan | sibling | holds | `02-forms-main.md` 44, 53, 99, 200 (its self-test steps keep the round-layout `j` / `k` keys) |
| The notice kind goes entirely; layouts carry no backwards compatibility | plan | sibling | holds | `plan.md` 78–83 |

## Proof

Commit ed2ee6e48 71b1084d1 · proof: diff read: Produces present, no notice names left in source; wave 1 compile passed: app typecheck, oxlint and oxfmt (after lint fix 71b1084d1; changelog entry pending wave 4) · concerns: round-model and read-layout added rows put notice on several lines each by design; layout-cards rollback test now on the question card (unrun); unused formById import fixed in 71b1084d1
