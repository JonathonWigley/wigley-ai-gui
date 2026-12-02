# 02 — Sessions side bar seams and presenter route

Status: done
Type: Task
Rung: hard · many parts (order, view, layout contract, kit, keys, main routes) and interfaces 05, 06 and 07 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/contracts/tag-tone.ts` · `src/contracts/presenter-route.ts`
- modify `src/shared/page/ui/tag.ts` · `src/shared/page/ui/tag.css` · `src/shared/page/layout-host/kit.d.ts` ·
  `src/plugins/gallery/page/gallery-view.ts`
- modify `src/plugins/sessions/contract.ts` · `src/plugins/sessions/manifest.ts` · `src/plugins/keymap.ts`
- modify `src/plugins/sessions/main/start.ts` · `src/plugins/sessions/main/consumer-view.ts` ·
  `src/plugins/sessions/main/session-list.ts`
- create `src/plugins/sessions/main/presenter-routes.ts` · `src/plugins/sessions/main/selftest-nesting-script.ts`
- modify `src/plugins/sessions/page/sidebar-order.ts` · `src/plugins/sessions/page/sidebar-view.ts` ·
  `src/plugins/sessions/page/sessions-view.ts` · `src/plugins/sessions/page/start.ts` ·
  `src/plugins/sessions/page/consumer-view.ts` · `src/plugins/sessions/page/preview.ts` ·
  `src/plugins/sessions/page/layout/sessions-parts.ts`
- create `src/plugins/sessions/page/row-folds.ts` · `src/plugins/sessions/page/row-tags.ts` ·
  `src/plugins/sessions/page/selftest-nesting.ts`
- modify `src/plugins/sessions/layouts/layout.d.ts` · `src/plugins/sessions/layouts/default/layout.js` ·
  `src/plugins/sessions/layouts/default/layout.css`
- modify `DESIGN.md` · `docs/keymap.md` · `docs/features/session-groups/design.md`
- modify `src/plugins/sessions/page/sessions-view-fakes.ts` (the view tests' deps gain `folds` and `runFoldRowAt`)
- test, create `src/shared/page/layout-host/tag-tone.test-d.ts`
- test `src/plugins/sessions/page/sidebar-order.test.ts` · `src/plugins/sessions/page/sessions-view.test.ts` ·
  `src/plugins/sessions/page/preview.test.ts` · `src/plugins/sessions/page/layout/sessions-parts.test.ts` ·
  `src/plugins/sessions/page/start.test.ts` · `src/plugins/sessions/page/consumer-view.test.ts` ·
  `src/plugins/sessions/main/start.test.ts`
- test, create `src/plugins/sessions/main/presenter-routes.test.ts` · `src/plugins/sessions/page/row-folds.test.ts` ·
  `src/plugins/sessions/page/row-tags.test.ts`

(In the rest of this document, `page/`, `main/` and `layouts/` stand for `src/plugins/sessions/page/`, `main/` and
`layouts/`.)

Bookkeeping: add this task's own line to `CHANGELOG.md` (Decisions, the changelog bullet)

Consumes:  nothing from another task. The tree's `SidebarSection` (`contract.ts:621`), `drawnRows` and
           `sidebarSections` (`page/sidebar-order.ts`), `ProjectNamerHandle` and `addProjectNamer`
           (`contract.ts:277`, `main/session-list.ts:1099`) as the pattern for the route handle.
Produces (exact, as plan.md's File Structure; 05, 06 and 07 consume them):
- In `src/plugins/sessions/contract.ts`:
  - `SidebarSection.placement?: 'top' | 'end'` and `SidebarSection.parentOf?(row: SessionRow): string | null`
  - `interface RowTag { text: string; tone: TagTone }`
  - `SessionsPageExports.setRowTag(sessionId: string, sourceId: string, tag: RowTag | null): void`
  - `SessionsPageExports.rowInFocus(): string | null`
  - `interface PresenterRoute { presentIn: string; reviews: boolean; answers: boolean; reviewNote: string }`,
    written once in `src/contracts/presenter-route.ts` and re-exported here (Ruling C14; see Decisions)
  - `interface PresenterRouteHandle extends Disposable { changed(): void }`
  - `SessionsMainExports.addPresenterRoute(route: (ownerSessionId: string) => PresenterRoute | null): PresenterRouteHandle`
  - `SessionsMainExports.presenterOf(ownerSessionId: string): PresenterRoute | null`
  - `SessionsMainExports.onPresenterChanged(listener: () => void): Disposable`
  - `sessionsFoldRowAtCommand: CommandKey<string, 'sessions.foldRowAt'>` (drafter addition, below)
- In `src/plugins/sessions/layouts/layout.d.ts`: `SessionRowInput.depth: number`,
  `SessionRowInput.fold: 'open' | 'folded' | null`, `SessionRowInput.tags: readonly RowTag[]` (a `RowTag` declared in
  this file with the contract's shape), `SectionInput.placement: 'top' | 'end' | null`, `RowKit.foldToggle(parent:
  HTMLElement): HTMLElement`.
- In `src/plugins/sessions/page/layout/sessions-parts.ts`: `interface DrawnRow extends SessionsPart { foldToggle:
  HTMLElement | null }`.
- `TagTone` in `src/contracts/tag-tone.ts`, with `'accent-outline'`.
- Commands `sessions.listFold` (key `za`, scope `sessions.sidebar`) and `sessions.foldRowAt` (no key).
- The page log lines a fold writes, verbatim (Ruling R8; task 07's self-test expects them for its manager row):
  `[sessions] folded <label>` and `[sessions] unfolded <label>`, `<label>` the row's side bar label
  (`SessionRow.label`).

Decisions:
- **Top sections** (plan): a section with `placement: 'top'` draws before Favorites, in `sidebar-view.ts` `render` and
  in `drawnRows`, so the list cursor, the step keys, the split picker (`orderedRows`) and `showOnly` keep drawn order.
  `'end'` (the default when left out) draws after Recent, as today. Among top sections, and among end sections: by
  `order`, a tie in registration order, as today.
- **Nesting** (plan, with drafter rules for the cases the plan leaves open):
  - A claimed row nests (depth 1) under the row its section's `parentOf` names when that parent is a row the same
    section claims and the parent is itself a top row of the section: its own `parentOf` answers null, or names a row
    the section does not claim. Every other claimed row is a top row (depth 0). So a chain draws one level deep, and
    a cycle draws both rows as top rows.
  - Draw order inside a section: top rows newest first (today's `byNewest`), each top row followed by its children,
    newest first.
  - A `parentOf` that throws counts as null for that row, and its section logs
    `section <id> parentOf failed: <error text>` once per draw, as `guardedSections` does for `claims`.
  - A row of a project group (Favorites, Recent) has depth 0, fold null and no parent.
  - Sessions code names no manager or worker (plan boundary rule).
- **Folding** (plan):
  - A row's `fold` is `'open'` or `'folded'` when the row has at least one child, else null.
  - The folded rows are a list of row ids in the sessions page's `uiState` under key `folded` (an array of strings;
    any other value reads as none and is replaced at the first change). An id stays in the list while its row has
    no children.
  - A folded parent's children stay in `ClaimedSection.rows` and leave `drawnRows`, so they leave the cursor, the
    step keys and the split picker.
  - **A fold that hides the focused pane's session** (ruling C9): when a fold hides the row the focused pane shows
    (`panes.focusedSessionId()`), the view activates the folded parent through `deps.activate(parentId)`, as a row
    click does, so the selection moves to the parent. This holds whatever folded it (`za` or a chevron click). A fold
    that hides a row only another pane shows activates nothing.
  - **Step keys never jump to the list ends** (ruling C9): a selected row can still be hidden (a reload restores a
    fold over the selected child; a command activates a hidden child). `orderedRows()` lists the focused pane's
    session at its place in its section's full order even while a fold hides it, and lists no other hidden row.
    `stepSession` never skips the selected row, so a step from it lands on the drawn row after it (`1`) or before it
    (`-1`, the folded parent). The split picker reads `orderedRows()` too; `pickerRows` drops the rows a pane shows,
    so the hidden focused row never shows there.
  - **`enter()` on a hidden selected row** (ruling C9): the cursor lands on the selected row when it is drawn; when
    a fold hides it, on its folded parent; else on the first drawn row, as today.
  - An id leaves the list when its row leaves the rows (`render`'s removed rows), and, once the page's restore window
    settles, when main's rows (`sessionsRowsSlot`) do not hold it (beside the `places` prune in `page/start.ts`).
  - `sessions.listFold` (page, group `list`, scope `sessions.sidebar`, key `za`, label
    `fold or unfold the row's nested rows`) acts on the list cursor's row: on a row with children it folds or
    unfolds it; on a child it folds the child's parent and moves the cursor to the parent; on any other row it logs
    `<label> has no nested rows`.
  - The split between the two commands (ruling C10): `SessionsView.toggleFold(sessionId)` acts only on a row with
    children; on any other row (a child included) it does nothing and logs nothing. `SessionsView.listFold(sessionId)`
    holds the `listFold` rules above: on a child it calls `toggleFold(<parent id>)`, which folds the parent and moves
    the cursor to it; on a row with no children and no parent it logs `<label> has no nested rows`. The `listFold`
    handler calls `view.listFold`; the `foldRowAt` handler calls `view.toggleFold`.
  - Folding a parent while the list holds the keys and the cursor sits on one of its children moves the cursor to the
    parent, whatever folded it (the key or a chevron click). The cursor move reports through `cursorMoved`, which
    logs `list cursor on <label>`.
  - Log lines (page log, `[sessions]` prefix): `folded <label>`, `unfolded <label>`, `<label> has no nested rows`,
    `fold ignored: the layout preview shows` (a fold while the preview shows changes nothing).
  - A click on the chevron runs `sessions.foldRowAt` with the row id (drafter, from AGENTS.md § Intent "every user
    action runs as a command", as a star's click runs `sessions.favoriteProjectAt`): page, group `list`, `arg:
    'string'`, label `fold or unfold the named row`, no key. It does what `listFold` does on a row with children.
    On any other row, a child included, it does nothing and logs nothing (ruling C10): an agent's `run_command` with a
    child's id folds nothing. The click never activates the row.
- **Cursor prompt** (plan): on a row with `fold` non-null the prompt starts with
  `{ command: 'sessions.listFold', label: 'fold' }` (`'unfold'` on a folded row), before the favorite or other
  actions. A row with no children shows no fold action. This anchors `za` for the placement check.
- **Row tags** (plan): a page store per source; tags of one row in the order each source first set a non-null tag in
  this page's life; `null` removes the source's tag; setting an equal tag (same text and tone) draws nothing; a tag set
  before its row arrives shows once it does; a row leaving drops its tags; every page load starts with none. The
  consumer view clears each tag a dependent still holds when it stops, as it does for activities.
- **Row in focus** (plan): `rowInFocus()` is the list cursor's row while the side bar list holds the keys and the
  cursor sits on main's row; null while the list holds the keys on a preview row or on no row; else the focused
  pane's session as `shownSessionId()` reads it (null while Sessions mode is hidden).
- **Look** (plan, `mock.md`): the default layout draws a row with `fold` non-null with the chevron first on its title
  line (`chevron-down` open, `chevron-right` folded), a nested row indented behind a vertical rule, and the row's
  tags on the title line before the activity label, in the trailing slot. A top section's rows draw as plain session
  cards, not the muted claimed look (drafter, from `mock.md`: "A manager row is a normal session card" and "Workers
  are normal session cards"); for that, `SectionInput` gains `placement` (not in plan.md's File Structure; no other
  task reads it). Task 09 judges the look.
- **`accent-outline` tone** (plan): a 1px `--wg-accent` border, `--wg-accent` text, no fill.
- **`TagTone` home** (drafter, from `scripts/check-layers.mts`: the sessions contract may import `src/shared` and
  `src/contracts`, never `src/shared/page`): the page's `TagTone` moves to `src/contracts/tag-tone.ts`;
  `src/shared/page/ui/tag.ts` imports it and re-exports it (`export type { TagTone }`), so its importers keep
  working. `kit.d.ts` keeps its own copy: the app writes that file standalone for user layouts. Both lists gain
  `'accent-outline'`. A type test makes a drift between the two a test failure (ruling C8; see Tests).
- **Presenter routes** (plan): routes are asked latest registration first; the first non-null answer wins; an answer
  whose `presentIn` equals the owner counts as null and the next route is asked; a route that throws is logged
  `presenter route failed: <error text>` and counts as null; `presenterOf` is null when no route answers. Adding a
  route fires nothing (as `addProjectNamer` asks nothing on add); the handle's `changed()` fires every listener while
  the route is registered and does nothing after its dispose; the first `dispose` removes the route and fires every
  listener, a second does nothing. A listener that throws is logged `presenter listener failed: <error text>` and
  the others still run. A listener's `Disposable` stops it. The consumer view files each route and each listener
  under the dependent, so a dependent's stop removes its route (firing the listeners) and its listeners.
- **`reviewNote`** (plan decision, Ruling R2): a line of text the route's owner supplies for the review hand-off
  message; forms sends it as it is (task 06). The contract comment says: "`reviewNote`: a line the presenting
  session's agent reads first in a review hand-off, such as a pointer to the guide it follows; '' for none."
  Sessions never reads it.
- **`PresenterRoute` home** (Ruling C14: one truth for a shape that sessions and the shared agent-forms routing
  both use): create `src/contracts/presenter-route.ts` holding
  `export interface PresenterRoute { presentIn: string; reviews: boolean; answers: boolean; reviewNote: string }`
  with the member comments this task pins (the `reviewNote` comment above). `src/plugins/sessions/contract.ts`
  re-exports it (`export type { PresenterRoute } from '../../contracts/presenter-route';`), as
  `src/shared/page/ui/tag.ts` re-exports `TagTone` from `src/contracts/tag-tone.ts`. `main/presenter-routes.ts` and the main exports use it by that name. Task 06's
  `src/shared/agent-forms/presenter-routing.ts` imports it from `src/contracts/presenter-route.ts`. No file
  restates its shape.
- **`SessionList`** (drafter, from the tree: `main/session-list.ts` declares `SessionList extends
  Omit<SessionsMainExports, 'holdConnects' | 'activate' | 'offlineEnv' | 'replayCalls' | 'addHookHandler'>`, and
  `main/start.ts` builds the exports member by member): add `'addPresenterRoute' | 'presenterOf' |
  'onPresenterChanged'` to that `Omit`, so the list does not implement the routes.
- **Changelog** (plan decision "Changelog and README per task", Ruling R3, and ruling C12): this task adds its own
  line, so its lint does not wait on task 01. The main agent makes this edit at the group's commit
  (`Bookkeeping:`); the worker leaves `CHANGELOG.md` alone. Under `## Unreleased` in `CHANGELOG.md`, under the heading `### Added`
  (add the heading when it is not there yet; a wave-mate may have added it first), add this line, verbatim:
  ``- The Sessions side bar can show a plugin's section above Favorites, with rows nested under a parent row that `za` in the Sessions list or the row's chevron folds and unfolds, and plugins can put tags on a row.``
  Task 10 does not repeat it.
- **Existing callers** (plan): `demo` (`src/plugins/demo/page/start.ts:409`), `scheduling`
  (`src/plugins/scheduling/page/run-rows.ts:37`) and `auto-retro` (`src/plugins/auto-retro/page/start.ts:97`) set
  no `placement` or `parentOf`, so they keep drawing after Recent, flat, in today's order. Do not edit them.

GIVEN a section with `placement: 'top'` claiming `t1` WHEN the side bar draws THEN `t1` draws before every Favorites
  row and `drawnRows` lists it first
GIVEN a section claiming `p1`, `c1`, `c2` with `parentOf(c1) = parentOf(c2) = 'p1'` WHEN it draws THEN `c1` and `c2`
  draw right after `p1`, newest first, with depth 1, and `p1` has fold `'open'`
GIVEN `parentOf` names a row the section does not claim WHEN it draws THEN the row is a top row
GIVEN `p1` folded WHEN the side bar draws THEN `c1` and `c2` do not draw, `drawnRows` skips them, and `p1` has fold
  `'folded'` and the `chevron-right` toggle
GIVEN the list cursor on `c1` WHEN `za` runs THEN `p1` folds, the cursor sits on `p1`, and the log holds
  `folded <p1 label>` and `list cursor on <p1 label>`
GIVEN the list cursor on `p1` folded WHEN `za` runs THEN `p1` unfolds and the log holds `unfolded <p1 label>`
GIVEN the list cursor on a row with no children and no parent WHEN `za` runs THEN nothing folds and the log holds
  `<label> has no nested rows`
GIVEN a click on `p1`'s chevron WHEN it lands THEN `sessions.foldRowAt` runs with `p1`'s id and `p1` is not activated
GIVEN `sessions.foldRowAt` with `c1`'s id or a childless row's id WHEN it runs THEN nothing folds and nothing logs
GIVEN the focused pane shows `c1` WHEN `p1` folds THEN `p1` is activated; GIVEN only another pane shows `c1` THEN
  nothing is activated
GIVEN `p1` folded and the focused pane showing `c1` WHEN the next-session key runs THEN the row drawn after `p1`'s
  block is activated, and the previous-session key activates `p1`
GIVEN `p1` folded and the focused pane showing `c1` WHEN the list takes the keys THEN the cursor sits on `p1`
GIVEN `p1` folded WHEN the page reloads THEN `p1` is still folded; WHEN `p1`'s row leaves THEN `folded` drops `p1`
GIVEN two sources set tags on a row WHEN it draws THEN the tags draw in the order each source first set one, before
  the activity label; WHEN the row leaves THEN its tags are gone
GIVEN the list holds the keys on main's row `r` WHEN `rowInFocus()` runs THEN it returns `r`; GIVEN the list does not
  hold the keys THEN it returns the focused pane's session
GIVEN routes A then B registered, both answering WHEN `presenterOf(owner)` runs THEN it returns B's answer; GIVEN B
  answers `presentIn: owner` THEN it returns A's answer
GIVEN a route's `changed()` or first `dispose` WHEN it runs THEN every `onPresenterChanged` listener runs once

Tests (Vitest, `it.each` tables, the existing fakes in `page/sessions-view-fakes.ts` and `page/session-fakes.ts`):
- `sidebarSections` in `page/sidebar-order.test.ts` — the table gains a `folded?: string[]` input (default none),
  `placement` and `parentOf` on its `sections` entries, and an `expectedTop?: string[]` column, in the
  `'<section id>: <row ids>'` form `expectedPlugins` uses. Every existing call gains `new Set()` as the `folded`
  argument. New rows, each naming the break it catches:
  - `'a top section draws before favorites'`: rows `t1` (claimed by top section `top`), `f1` in favorite `fav`,
    `r1`; end section `end` claims `e1` → `expectedTop ['top: t1']`, `expectedDrawn ['t1', 'f1', 'r1', 'e1']`
    (catches a top section drawn at the end).
  - `'children draw newest first under their parent'`: section claims `p1 p2 c1 c2 c3`, `parentOf` c1→p1, c2→p1,
    c3→p2; stamps `p1:1 p2:2 c1:3 c2:4 c3:5` → rows `p2 c3 p1 c2 c1`, drawn the same.
  - `'a parent the section does not claim makes a top row'`: `c1` parentOf `x`, `x` in Recent → `c1` top, depth 0.
  - `'a chain nests one level'`: `a ← b ← c` (b's parent a, c's parent b), stamps `a:1 b:2 c:3` → rows `c a b`, depths
    `0 0 1`.
  - `'a cycle draws both as top rows'`: `a` parentOf `b`, `b` parentOf `a` → both depth 0.
  - `'a folded parent hides its children from the drawn order'`: as the children row with `folded ['p1']` → section
    rows unchanged, `expectedDrawn` without `c1 c2`, `p1` fold `'folded'`, `p2` fold `'open'`, `c3` fold null.
  - `'a folded id on a row with no children folds nothing'`: `folded ['c3']` → `c3` fold null, drawn unchanged.
  - `'top sections order by order, a tie in registration order'`: top section `tb` (order 1) claims `b1`, then top
    section `ta` (order 0) claims `a1`, then top section `tc` (order 0) claims `c1`, registered in that order →
    `expectedTop ['ta: a1', 'tc: c1', 'tb: b1']` (catches top sections drawn in registration order only, or a tie
    broken by id).
  A second assertion in the same test reads `nests` as `'<id>:<depth>:<fold or ->'` strings, so depth and fold are
  checked in the same rows.
- `onlySection` in `page/sidebar-order.test.ts` — new row `'a held top section returns in top'`: a registered
  section with `placement: 'top'` held → `top` holds it, `plugins` is empty.
- `page/row-folds.test.ts` (new), `describe('row folds')`, one `it.each` over the store's rules: a missing or
  non-string-array `folded` value reads as none; `toggle` saves the list to `uiState` key `folded` and returns the new
  state; `forget(['a'])` drops `a` and saves; `keepOnly((id) => id === 'b')` drops every other id and saves only
  when one dropped. Catches a fold that does not outlive a reload, and one that outlives its row.
- `page/row-tags.test.ts` (new), `describe('row tags')`: sources ordered by first non-null set (set `b` then `a` on
  row 1, then `a` on row 2 → row 2's tags list `a` after any `b` it holds, never reordered by later sets); `null`
  removes; an equal set returns false (no redraw); `forget` drops the row's tags. Catches tags drawn in set order
  rather than source order.
- `page/sessions-view.test.ts`, `describe('sessions view side bar')` — new tests:
  - `sessionsView_TopSection_DrawsBeforeFavoritesWithNestedRows` — a top section with `parentOf` and one favorite:
    the drawn rows' labels in order, the child row carries `session-row--nested`, the parent `session-row--foldable`.
  - `sessionsView_ParentOfThrows_RowDrawsTopAndLogsOnce` — like `sessionsView_ClaimsThrows_RowStaysInItsGroupAndLogs`:
    one log line `section <id> parentOf failed: <text>`, the row drawn at depth 0.
  - `sessionsView_ChevronClick_RunsFoldRowAtAndNotActivate` — the fake deps record `runFoldRowAt('p1')` and no
    `activate`. In `sessions-view-fakes.ts`, `sessionsViewSetup` hands `folds: createRowFolds(uiState)` and a
    `runFoldRowAt(sessionId)` that pushes `['sessions.foldRowAt', sessionId]` to `runs` and then calls
    `view.toggleFold(sessionId)`, as its `runFavorite` does; update the setup's comment.
  - `sessionsView_CursorPrompt_FoldActionFirstOnANestingRow` (`it.each`), reading the cursor row's
    `session-row-actions` hints as `drawnList` does: cursor on `p1` open → its first hint is `sessions.listFold`
    labelled `fold`; on `p1` folded → `unfold`; on a row with no children → no `sessions.listFold` hint. Catches a
    fold action drawn on a row with nothing to fold, and a missing `za` anchor for the placement check.
  - `sessionsView_FoldedRowLeaves_FoldedDropsItsId` — fold `p1`, then `render` a state without `p1` → the fake
    `uiState`'s `folded` value no longer holds `p1`. Catches a fold kept for a row gone from the list.
  - `sessionsView_FoldHidingTheFocusedSession_ActivatesTheParent` (`it.each`): the focused pane shows `c1`, `p1`
    folds → `activated` is `['p1']`; another pane shows `c1` and the focused pane shows `x` → `activated` is `[]`.
    Catches a fold that leaves the focused pane on a hidden row.
  - `sessionsView_OrderedRows_KeepsTheFocusedHiddenRowAtItsPlace` (`it.each`), rows `p1`, child `c1`, Recent row
    `x`, `p1` folded: focused pane shows `c1` → `orderedRows()` ids `['p1', 'c1', 'x']`; focused pane shows `x` →
    `['p1', 'x']`. Catches a step key from a hidden row jumping to the list ends.
  - `sessionsView_SetRowTag_DrawsTagsBeforeTheActivityAndDropsWithTheRow`.
  - `sessionsView_FoldWhilePreviewShows_LogsAndFoldsNothing`.
- `page/sessions-view.test.ts`, `describe('the sessions list')` — new
  `sessionList_Fold_SkipsHiddenRowsAndMovesTheCursorToTheParent`, an `it.each` over: fold from a child (cursor to the
  parent, `folded` and `list cursor on` lines, `cursorMoved` called with the parent row), unfold (line `unfolded`),
  a row with no nest (line `has no nested rows`), `move(1)` from a folded parent landing past its children, and
  `enter()` while a fold hides the selected row (the cursor lands on its folded parent).
- `page/preview.test.ts` — `preview_SampleRows_CoverEveryRowState` also asserts `previewSections(PREVIEW_STATE).top`
  holds rows `preview-7 preview-8 preview-9 preview-10 preview-11`, `drawnRows` of the preview leaves out
  `preview-11`, and `previewRowState` of `preview-7` holds the `accent-outline` tag.
- `sessions parts` in `page/layout/sessions-parts.test.ts` — two rows in the fallback table: `'row places
  foldToggle twice'` and `'row places foldToggle on a row with no nested rows'`, each drawn by `default`.
- `page/start.test.ts`, `describe('sessions page part')` — new `rowInFocus_ReadsTheCursorRowElseTheFocusedPane`
  (`it.each`: list holds keys on main's row; list holds keys on no row → null; list not holding keys → focused pane's
  session), `foldRowAt_TogglesTheNamedRow` (`it.each`: a parent's id → it folds and the log holds
  `[sessions] folded <label>`; a child's id → nothing folds and no line is logged; a childless row's id → nothing
  folds and no line is logged), and `prune_DropsFoldsOfRowsMainDoesNotHold` (as
  `prune_WaitsForTheRestoresToSettle`: the drop waits for the restore window).
- `page/consumer-view.test.ts` — new `clears each row tag the consumer still holds when its registrations dispose`
  and `forgets a removed session's row tags`, as the two activity tests do.
- `src/shared/page/layout-host/tag-tone.test-d.ts` (new), as `src/renderer/shell/toast-tone.test-d.ts`:
  `describe('TagTone')`, `TagTone_TwoDeclarations_AreMutuallyAssignable` asserts
  `expectTypeOf<ContractTagTone>().toEqualTypeOf<KitTagTone>()` and the reverse, `ContractTagTone` imported from
  `src/contracts/tag-tone.ts` and `KitTagTone` from `./kit` (ruling C8). Vitest runs `*.test-d.ts` with
  `typecheck.enabled` (`vitest.config.mts`). Catches a tone added to one list only.
- `main/presenter-routes.test.ts` (new), `describe('presenter routes')`, one `it.each` over `presenterOf`: no route →
  null; A then B both answer → B; B answers null → A; B answers `presentIn` equal to the owner → A; B throws → A
  and one log line `presenter route failed: <text>`. A second `it.each` over the listeners: `changed()` fires once;
  first `dispose` fires once; second `dispose` and `changed()` after dispose fire nothing; a disposed listener is not
  called; a throwing listener is logged `presenter listener failed: <text>` and the next listener still runs.
- `main/start.test.ts` — `disposes what a dependent registered through its view when its registrations dispose`
  gains a route and a listener added through `dependentView`: after `dependent.dispose()`, `presenterOf` answers
  null and the dependent's listener is not called by a bystander route's `changed()`.

Self-test:
- New script `src/plugins/sessions/main/selftest-nesting-script.ts`, exporting
  `sessionsNestingSelfTestScript(sessions: Pick<SessionsMainExports, 'open' | 'activate'>): SelfTestScript`, handed
  in `main/start.ts` right after the existing `sessionsSelfTestScript` hand-over (`api.services.selfTest?.run(...)`),
  so it runs after that script ended its rows. A plugin may hand several scripts (AGENTS.md § Running and testing).
- Its `open(run)` ends the last run's sessions, then opens three owned sessions, `{ select: false }`, in this order,
  each `{ sessionId: '<dir>-<run>', projectDir: '<dir>', harness: DRIVE_SESSION_DEFAULTS.harness, rowId: null }`
  with dir `nest-parent`, `nest-child`, `nest-other`; then activates `nest-parent`. `shownLine:
  '[sessions] activated nest-parent'`, `result: Promise.resolve(null)`. `problems()` ends them and returns `[]`.
  Each row's label is its dir's name, as in the first script.
- The section is page code: the main script cannot reach `addSection`. `src/plugins/sessions/page/selftest-nesting.ts`
  exports `nestingSelfTestSection(rows: () => Iterable<SessionRow>): SidebarSection` with `id: 'selftest-nesting'`,
  `label: 'Nesting'`, `order: 0`, `placement: 'top'`, `claims`: `projectDir` is `nest-parent` or `nest-child`;
  `parentOf`: for `nest-child`, the id of the row in `rows()` whose `projectDir` is `nest-parent`, else null.
  `page/start.ts` adds it to its section store (`sections.add(...)`) only when `api.services.runMode ===
  'selfTest'`, reading `rows.all().values()`. One child keeps the steps exact: two children could tie on their
  stamps and draw in either order. `nest-other` sits in Recent as the first group (its project is the newest).
- Group `nesting`, why `A top section nests a claimed row under its parent; za folds and unfolds it, and the list
  cursor skips a folded parent's rows.` Steps:
  1. `<A-h>` → `[sessions] list focused on nest-parent`, screenshot `nested-rows`
  2. `j` → `[sessions] list cursor on nest-child`
  3. `z`, `a` → `[sessions] folded nest-parent`, `alsoExpect: [/\[sessions\] list cursor on nest-parent/]`,
     screenshot `nested-folded`, why `za on a child folds its parent and moves the cursor to it.`
  4. `j` → `[sessions] list cursor on nest-other`, why `The cursor skips a folded parent's rows.`
  5. `k` → `[sessions] list cursor on nest-parent`
  6. `z`, `a` → `[sessions] unfolded nest-parent`
  7. `j` → `[sessions] list cursor on nest-child`
  8. `Escape` → `[sessions] list left`
- Step 1 puts the cursor on a row with children, so its prompt draws the `za` anchor in `sessions.sidebar`, which the
  end-of-run placement check needs.

Approach:
- **`src/contracts/tag-tone.ts`**: `export type TagTone = 'neutral' | 'accent' | 'accent-outline' | 'info' |
  'running' | 'success' | 'warning' | 'attention' | 'error';` with the comment "The tones a Tag takes (DESIGN.md §
  Primitives)." `kit.d.ts`'s `TagTone` gains `'accent-outline'` after `'accent'`.
- **`tag.css`**: `.ui-tag--accent-outline { border: 1px solid var(--wg-accent); color: var(--wg-accent); }` after
  `.ui-tag--accent`. **Gallery** `tagCells`: add `['Lead', 'accent-outline']` after `['Recommended', 'accent']`.
- **`page/sidebar-order.ts`**:
  - `RowClaim<R>` gains `placement?: 'top' | 'end'` and `parentOf?(row: R): string | null`.
  - New `export interface RowNest { depth: number; parentId: string | null; fold: 'open' | 'folded' | null }`.
  - `ClaimedSection` gains `nests: ReadonlyMap<string, RowNest>` (one entry per row in `rows`, by `sessionId`);
    `rows` holds every claimed row in draw order, folded children included.
  - `SidebarSections` gains `top: ClaimedSection<R, S>[]`; `plugins` keeps the end sections.
  - `sidebarSections(rows, favorites, stamps, projectStamps, sections, folded: ReadonlySet<string>)`: the new last
    parameter; nests and orders each section's rows by the Decisions above, and splits sections into `top` and
    `plugins` by `placement`.
  - `onlySection` returns the held section in `top` when its `placement` is `'top'`, else in `plugins`, with its
    `nests`.
  - `drawnRows`: top sections' rows, then favorites' and recent's groups, then end sections' rows, each section
    leaving out a row whose `parentId`'s nest has fold `'folded'`.
  - Update the file's header comment and each changed function's comment.
- **`page/sessions-view.ts`**:
  - `SessionsViewDeps` gains `folds: RowFolds` and `runFoldRowAt(sessionId: string): void`.
  - `sectionsOf` passes `deps.folds.folded()`; `guardedSections` also wraps `parentOf` (throw → null, logged once
    per call per section).
  - `claimedIds` with no holder takes the rows of `top` and `plugins`.
  - `rowStateOf` adds `tags: rowTags.tagsOf(row.sessionId)` (a `createRowTags()` store the view holds).
  - `render(next)`: for each removed row, `rowTags.forget(id)`; `deps.folds.forget(removedIds)`.
  - `SessionsView` gains `toggleFold(sessionId: string): void` and `listFold(sessionId: string): void` (the fold
    rules and their split above; while the preview shows, each logs `fold ignored: the layout preview shows`) and
    `setRowTag(sessionId, sourceId, tag): void` (redraws the side bar when `rowTags.set` returns true).
  - `toggleFold`, on a fold that hides `panes.focusedSessionId()`, calls `deps.activate(<the folded row>)` after the
    redraw.
  - `orderedRows()`: `drawnRows(shownSections())`, with the focused pane's session put back at its place in its
    section's `rows` when a fold hides it. `list.enter()`: the cursor's entry row is the selected row when drawn, else
    its folded parent when a fold hides it (read from the section's `nests`), else the first drawn row.
  - The sidebar events' new `toggleFold(sessionId)` calls `deps.runFoldRowAt(sessionId)` unless the preview shows.
  - Update the `SessionsView` comment for the two methods.
- **`page/row-folds.ts`**: `createRowFolds(uiState: UiState): RowFolds` with `folded(): ReadonlySet<string>`,
  `toggle(sessionId: string): boolean` (true when now folded), `fold(sessionId: string): void`,
  `forget(sessionIds: readonly string[]): void`, `keepOnly(isHeld: (sessionId: string) => boolean): void`; key
  `folded`; read once at create with `isStringArray`, as `project-favorites.ts` reads `favorites`.
- **`page/row-tags.ts`**: `createRowTags(): RowTags` with `set(sessionId, sourceId, tag: RowTag | null): boolean`
  (changed), `tagsOf(sessionId): readonly RowTag[]`, `forget(sessionId): void`. Pattern: `page/row-activities.ts`,
  with no slot.
- **`page/sidebar-view.ts`**:
  - `RowState` gains `tags: readonly RowTag[]`. `SidebarEvents` gains `toggleFold(sessionId: string): void`.
  - `render` draws `nextSections.top` with `drawPluginSection` first, then Favorites, Recent, then `plugins`.
    `hasOtherSession` keeps reading `drawnRows(nextSections)`.
  - `drawPluginSection` passes `placement` in `SectionInput` (`section.placement ?? 'end'`), skips a row whose parent
    is folded, and passes each row's nest to `drawRow`. `drawSection` passes `placement: null`.
  - `drawRow` builds `depth`, `fold` and `tags` into `SessionRowInput` (depth 0, fold null for a group row); when the
    drawn row's `foldToggle` is non-null, its `click` stops propagation and calls `events.toggleFold`, and its
    `mousedown` calls `preventDefault`.
  - `promptOf` takes the row's fold and prepends the fold action on a row with `fold` non-null.
- **`page/layout/sessions-parts.ts`**: `row` returns `DrawnPart<DrawnRow>`, new
  `export interface DrawnRow extends SessionsPart { foldToggle: HTMLElement | null }`. `RowKit.foldToggle` follows
  `GroupKit.favoriteToggle`: `iconButton(fold === 'folded' ? 'chevron-right' : 'chevron-down', fold === 'folded' ?
  'Unfold' : 'Fold', () => undefined, 'sm')`, class `session-row-fold`, appended to `parent`; a second call throws
  `foldToggle placed twice`; a call on a row whose `fold` is null throws `foldToggle on a row with no nested rows`.
  Each throw draws the row with `default`.
- **`layouts/layout.d.ts`**: the new fields with comments; `RowTag` declared here as
  `export interface RowTag { text: string; tone: TagTone }` (`TagTone` imported from the kit). The header comment's
  "The app fills the side bar's `rows` with the `section`s: Favorites, Recent, then each section another plugin
  registers that claims a row, by its order" becomes "The app fills the side bar's `rows` with the `section`s: each
  section another plugin registers with `placement: 'top'` that claims a row, Favorites, Recent, then each other
  section another plugin registers that claims a row, each group of plugin sections by its order". The sentence
  on a plugin section's `groups` adds: "a nested row (`depth` 1) comes right after its parent or the parent's other
  nested rows, and the rows of a folded parent are left out". "The app keeps" gains "the click on the fold toggle
  `foldToggle` places, which folds or unfolds the row's nested rows and never activates the row". The
  `SessionRowInput` comment documents `depth`, `fold`, `tags` and the fold action in `prompt` (`za fold`, `za
  unfold` on a folded row, first on a row with nested rows). `SideBarPane.rows` and `SectionPane` comments follow
  the new order. `SectionInput.placement`: `'top'` or `'end'` for a plugin section, null for Favorites and Recent.
- **`layouts/default/layout.js`**: `section` adds `session-section--top` or `session-section--end` to a plugin
  section's element by `placement`. `row`: calls `kit.foldToggle(element)` when `input.fold !== null` and adds
  `session-row--foldable`; adds `session-row--nested` when `input.depth > 0`; draws each tag with
  `kit.tag(trailing, tag.text, tag.tone)` into the trailing slot before the activity label (one `kit.rowTrailing`
  call holds both; none when the row has neither). Update the file's header comment.
- **`layouts/default/layout.css`** (theme tokens only; `check-styles` fails on raw values):
  - Foldable row: `grid-template-columns: auto minmax(auto, max-content) minmax(auto, 1fr)`; the toggle in column
    1, row 1, `margin-inline-end: var(--wg-space-1)`; the label in column 2; the trailing cell in column 3.
  - Trailing cell: `gap: var(--wg-space-1)` between tags and the activity label.
  - Nested row: `margin-inline-start: var(--wg-space-3)`, `position: relative`, `overflow: visible`, and a
    `::after` rule `border-inline-start: 1px solid var(--wg-border-strong)` at
    `inset-inline-start: calc(-1 * var(--wg-space-2))`, `inset-block: calc(-1 * var(--wg-space-1_5)) 0`, so the
    rules of consecutive nested rows join across the `space-1_5` gap and the first touches its parent.
  - The four `.session-row--claimed` rules gain the prefix `.session-section--end `, so a top section's rows draw as
    plain cards.
- **`page/preview.ts`**: five sample rows and one top section, named with no manager or worker:
  `preview-7` user title `Release prep`, label `wigley-ai-gui 2`, project `wigley-ai-gui`, claude, activity none,
  tag `{ text: 'Lead', tone: 'accent-outline' }`; `preview-8` `Changelog draft`, `wigley-ai-gui 3`, `wigley-ai-gui`,
  claude, activity working; `preview-9` `Version bump`, `wigley-agents 3`, `wigley-agents`, codex,
  `NEEDS_YOU_ACTIVITY`; `preview-10` `Docs audit`, `wigley-agents 4`, `wigley-agents`, claude, tag `Lead`
  `accent-outline`; `preview-11` `Link check`, `wigley-agents 5`, `wigley-agents`, claude. Section
  `{ id: 'preview-top-section', label: 'Nested', order: 0, placement: 'top', claims: preview-7 to preview-11,
  parentOf: preview-8 and preview-9 → 'preview-7', preview-11 → 'preview-10', else null }`. The preview's folded
  set is `new Set(['preview-10'])`, never the user's. `previewRowState` returns each sample row's tags
  (`PREVIEW_TAGS`, a row left out has none). Update the `PREVIEW_STATE` comment.
- **`page/start.ts`**: creates `createRowFolds(uiState)` and hands it to the view; wires `runFoldRowAt` to
  `api.commands.run(sessionsFoldRowAtCommand, sessionId)`; handlers `listFold: cursorRowKey((row) =>
  view.listFold(row.sessionId))` and `foldRowAt: ({ arg }: PageCommandContext<string>) => view.toggleFold(arg)`;
  the `onSettled` prune also calls `folds.keepOnly((id) => rows.all().has(id))`; `createExports` gains `rowInFocus`
  and `setRowTag` (to `view.setRowTag`); registers the self-test section (Self-test above). Update the part's
  comment.
- **`page/consumer-view.ts`**: `setRowTag` held per `(sessionId, sourceId)` like `setActivity`, cleared at the
  consumer's dispose and forgotten for a removed session.
- **`main/presenter-routes.ts`**: `createPresenterRoutes(log: PluginLog): { add(route): PresenterRouteHandle;
  presenterOf(ownerSessionId: string): PresenterRoute | null; onChanged(listener: () => void): Disposable }`, the
  rules in Decisions. `main/start.ts` builds one and maps the three exports to it;
  `main/consumer-view.ts` tracks `addPresenterRoute` and `onPresenterChanged`.
- **`contract.ts` comments**: the `SidebarSection` comment ("drawn after Favorites and Recent") names both placements
  and `parentOf`; the `addSection` paragraph above `SessionsPageExports` adds the top placement, nesting, folding
  (`za`, the chevron, `uiState` `folded`) and what `drawnRows` skips; new paragraphs for `setRowTag` and
  `rowInFocus`; the `SessionsMainExports` members carry the route rules. The `sessionsFoldRowAtCommand` comment:
  "Folds or unfolds the row whose id is the arg, as a click on its chevron does."
- **`manifest.ts`**: `listFold` after `listClose`; `foldRowAt` after `favoriteProjectAt`. **`keymap.ts`**:
  `{ keys: 'za', scope: 'sessions.sidebar', command: 'sessions.listFold' },` after the `d` bind.
- **Docs**: `DESIGN.md` § Primitives Tag line lists `accent-outline` ("an outlined accent label: 1px `accent`
  border, `accent` text, no fill; a row's standing role tag"); the Sessions rows paragraph adds the fold chevron
  before the title, plugin row tags before the activity label, nested rows behind a `border-strong` rule, and top
  section rows as plain cards. `docs/keymap.md` line 140: drop "(planned in `managers`, not built yet)" after the
  `za` sentence. `docs/features/session-groups/design.md`: § Order's plugin-sections bullet keeps the Managers
  section marked planned and drops "planned" from the seams; § Drawing adds `foldToggle`, `depth`, `fold`, `tags`
  and `placement`; § Status adds `row-folds.ts`, `row-tags.ts` and `main/presenter-routes.ts`.
Done when: compiles (`npm run typecheck`), `npm run lint` passes, the tests above pass,
           `npm run selftest -- --plugin sessions` passes
Commit:    one commit for the group

## Proof

Commit ceb1bbcf · proof: diff read: every Produces item present (contract, layout.d.ts, DrawnRow.foldToggle, TagTone accent-outline, listFold za, foldRowAt, fold log lines); wave 1 typecheck passes · concerns: formatting needs lint:fix; sidebar-view.test.ts edited outside Files (compile only); preview test expectations moved for the new top-section sample; self-test steps 1 and 4 unverified; two != null checks
