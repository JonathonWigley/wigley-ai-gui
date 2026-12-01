# 06 — Labels page: three panes, keys, layout

Status: done
Type: Task
Rung: deep · async reads and writes with out-of-order replies and a pending undo cursor, across three panes, a pushed box scope and the `labels.place` slot
Wave: 3 · Depends on: 05
Plan: [plan.md](plan.md)

Files (app):
- modify `src/plugins/labels/manifest.ts` (page commands, scopes, page `dependsOn` stays `[]`)
- modify `src/plugins/labels/contract.ts` (add `LabelsPlace`, `labelsPlaceSlot`)
- create `src/plugins/labels/page/start.ts`
- create `src/plugins/labels/page/labels-state.ts`
- create `src/plugins/labels/page/labels-view.ts`
- create `src/plugins/labels/page/labels.css`
- create `src/plugins/labels/page/layout/read-layout.ts`
- create `src/plugins/labels/page/layout/labels-kit.ts`
- create `src/plugins/labels/layouts/layout.d.ts`
- create `src/plugins/labels/layouts/default/layout.js`
- create `src/plugins/labels/layouts/default/layout.css`
- modify `src/plugins/keymap.ts`
- modify `src/plugins/page.ts`
- test `src/plugins/labels/page/labels-state.test.ts`
- test `src/plugins/labels/page/labels-view.test.ts`
- test `src/plugins/labels/page/start.test.ts`
- test `src/plugins/labels/page/layout/read-layout.test.ts`

Consumes:
- `LabelsState`, `labelsStateSlot`, `LabelsChannel`, `LabelsCriterion`, `LabelsExampleRow`, `LabelsExampleView`, `LabelValue`, `LabelCounts`, `LabelsWriteResult`, `distanceToCalibrate` ← 05 (`src/plugins/labels/contract.ts`)
- the slot's criteria already in Decision 8's order ← 05 (main sorts; the page draws them as they come)
- a write that the binding change overtook resolves `{ ok: false, problem: 'Labels changed: read them again' }` ← 05
- `labelsManifest` with the `strategy` setting ← 04, and with the `layout` setting and the main command `refresh` ← 05 (`src/plugins/labels/manifest.ts`)
- the main log lines `loaded <n> criteria`, `unbound` and `refused: <problem>` ← 05
- the channel facts ← 05: every invoke returns a Promise; the message half is `messages: { changed: Record<string, never> }`; `examples` and `show` reject with a fixed text that holds no record text; `undo()` with an empty stack resolves `{ ok: false, problem: 'Nothing to undo', criterion: null, example: null }`; a failed criteria read sets `status: 'refused'` and keeps the last ready `criteria` and `need`; `loading` clears them

Produces:
- In `src/plugins/labels/contract.ts`:
  - `export interface LabelsPlace { criterion: string | null; example: string | null; home: HomeFilter; state: StateFilter; filter: string }`
  - `export type HomeFilter = 'all' | 'private' | 'public'`
  - `export type StateFilter = 'toLabel' | 'labelled' | 'stale' | 'dropped' | 'all'`
  - `export const labelsPlaceSlot: SlotKey<LabelsPlace, 'page', 'labels'>` with id `labels.place`, process `page`, kind `value`
- In `src/plugins/labels/page/labels-state.ts`:
  - `export type LabelsFocus = 'criteria' | 'examples' | 'judge'`
  - `export interface LabelsPageState` (fields below)
  - `export type LabelsAction` (actions below)
  - `export function initialLabelsPageState(place: LabelsPlace | null): LabelsPageState`
  - `export function labelsReducer(state: LabelsPageState, action: LabelsAction): LabelsPageState`
  - `export const NO_LABELS_STATE: LabelsState = { status: 'loading', problem: null, need: 0, criteria: [] }` (the value before the first slot value arrives)
  - `export function poolShortfall(criterion: LabelsCriterion, need: number): number`
  - `export function visibleExamples(state: LabelsPageState): LabelsExampleRow[]`
  - `export function needsLabel(row: LabelsExampleRow): boolean`
  - `export function nextToLabel(rows: readonly LabelsExampleRow[], fromId: string): string | null`
  - `export function placeOf(state: LabelsPageState): LabelsPlace`
- In `src/plugins/labels/page/labels-view.ts`: `export function createLabelsView(deps: LabelsViewDeps): LabelsView`
- In `src/plugins/labels/page/start.ts`: `export const labelsPagePart: PagePart<typeof labelsManifest>`
- In `src/plugins/labels/layouts/layout.d.ts`: `export interface LabelsLayout`, `export interface CompleteLabelsLayout extends Required<LabelsLayout>`, and the input types below
- In `src/plugins/labels/page/layout/read-layout.ts`: `export function readLabelsLayout(module: unknown, name: string): LabelsLayout`
- In `src/plugins/labels/page/layout/labels-kit.ts`: `export type LabelsBaseScope = 'criteria' | 'examples' | 'judge'` and `export function createLabelsKit(services: OwnerKitServices, scope: LabelsBaseScope, rollback: RollbackDeps): LabelsKit`

Pattern: Backlog's page part. Read these before writing:
- `src/plugins/backlog/page/start.ts` (mode, layouts, channel listeners, place slot)
- `src/plugins/backlog/page/backlog-state.ts` (a pure reducer, `placeOf`)
- `src/plugins/backlog/page/backlog-view.ts` (splits, focus target, pushed box scope, cursor prompt, log lines)
- `src/plugins/backlog/page/layout/*`, `src/plugins/backlog/layouts/layout.d.ts`, `src/plugins/backlog/layouts/default/*`
- the tests beside each of them
- `docs/features/grader-labels/design.md`, which holds the copy, the key table and the states as settled
- `DESIGN.md`'s **Labels** entry (the chips' names, the headers, where each hint sits)

Decisions:
- Plan Decisions 3, 4, 5, 6, 8, 9, 11, 12, 15 and 16 apply as written.
- The page writes nothing itself. Every write is a channel call (Decision 12). Page commands act on the cursor and take no argument. The four click commands (`selectCriterion`, `selectExample`, `setHomeFilter`, `setStateFilter`) take a string argument and have no key, as Backlog's `selectRow` does.
- The `labels.place` slot holds the criterion id, the example id, the two filters and the text filter. It holds no task text, no record text and no note (Decision 11). The text filter matches ids only.
- No log line, toast or slot holds a task excerpt, a record text or a note. A log line or toast may name a criterion id or an example id.
- The judge's task and record text render as preformatted text (`pre`, `font-mono`, `white-space: pre-wrap`), not as markdown. Reason: the user labels the text the judge reads. Markdown rendering collapses whitespace, hides markup and turns links and HTML into something the judge never sees. The criterion body is authored prose and renders as markdown through `kit.markdown`.
- Criteria order (Decision 8) has one home: 05's main sorts the slot by `distanceToCalibrate` (`contract.ts`). The page draws the slot's criteria in the order they come and never re-sorts them. It calls `distanceToCalibrate(criterion, need)` only for the row's `<n> to go` text and for `poolShortfall`, with the state's `need`.
- `poolShortfall = max(0, distanceToCalibrate(criterion, need) − unlabelledTest)`, where `unlabelledTest = max(0, pool.test − labels.test.yes − labels.test.no − labels.test.na)`. Above zero, the row shows a warning Tag `pool short <n>` (Decision 7).
- `needsLabel(row)`: `row.dropped === null && (row.label === null || row.stale)`.
- State filter rows: `toLabel` = `needsLabel`; `labelled` = not dropped, label not null, not stale; `stale` = not dropped and stale; `dropped` = dropped not null; `all` = every row. Home filter: `private` = `row.private`; `public` = not `row.private`. The text filter is a trimmed, case-insensitive substring match on `row.id`. All three combine. Rows keep doc-trial's order (by id).
- `nextToLabel(rows, fromId)`: the first row after `fromId` in `rows` with `needsLabel` true and an id other than `fromId`. Then wrap to the start of `rows`. Null when no such row exists. When `fromId` is not in `rows`, search from the start.
- A cursor that loses its row after a read or a filter change moves to the row now at its old index, else to the last row, else to null. This is Backlog's rule.
- Focus: three columns from two nested `Split`s, criteria | examples | judge. The focus target moves left and right between them. Up and down return false. `Enter` in criteria focuses examples. `Enter` in examples focuses the judge. The judge has no `Enter` bind.
- A new criterion cursor clears the example list and sets `examples: null` (loading). A new example cursor sets `view: null`. Neither asks main at once: the view asks `examples(criterion)` or `show(criterion, example)` once the cursor has rested for `READ_REST_MS = 150` (through `deps.timers`). A further cursor move restarts the wait, and `dispose` cancels it, so holding `j` spawns no doc-trial per row. A read that lands for another criterion than the cursor's is dropped. A generation counter, one for `examples` and one for `show`, drops a reply that a later ask replaced, including one for the same criterion or example (the reducer's id check cannot catch that case).
- **The first example cursor.** When an examples read lands for the cursor criterion with `example: null` (the first read after a criterion change), the cursor goes to the first row of `visibleExamples` that `needsLabel`, else to the first visible row, else stays null. A restored place or `pendingExample` (below) wins when it names a row that shows. A later read under a cursor that loses its row takes the lost-row rule below instead.
- **A restored place is consumed once.** Its criterion is put back on the first slot value that holds it. Its example is put back on the first examples read for that criterion, found or not: when that read lacks the example, the first-cursor rule above applies and the restore is dropped. A user criterion change before that read also drops it.
- **`selectExample` on an id not read yet or hidden** sets `pendingExample` to it (as undo does), and the cursor takes it once a read shows it. A user cursor move or a criterion change clears `pendingExample`.
- `changed` from main re-reads the examples of the cursor criterion and the cursor example's view, at once (no rest wait). A `labels.state` slot change redraws the criteria pane.
- **Writes in flight.** One write (`answer`, `drop`, `undrop`, `undo`) is in flight at a time from the page. While one is, `answerYes`, `answerNo`, `answerNa`, `skip`, `note`, `drop` and `undo` do nothing and log `busy`. Cursor and filter keys still work. The view counts user cursor moves (a key or a click on a row; a read placing the cursor is not one). When the write resolves after a user move, `answered` and `undone` carry `hasUserMoved: true` and leave both cursors where the user put them.
- **Which example a key or box acts on.** The answer keys, `s` and `x` act on the cursor example when pressed. The note and drop boxes capture `{ criterion, example }` when they open and act on that pair at `Enter`, whatever a `changed` read did to the cursor meanwhile (as Backlog's rename captures its chunk).
- Answer (`y`, `n`, `a`):
  - with no cursor example: nothing happens and the log reads `no example`
  - on a dropped example: nothing is sent; toast `<example> is dropped: x undrops it` (tone `error`)
  - else: compute `next = nextToLabel(visibleExamples(state), example)` before the call. Call `answer(criterion, example, value, note)`, where `note` is the pending note's text when the pending note is for this criterion and example, else `''`.
  - on `{ ok: true }`: set the cursor to `next` (keep it when `next` is null), clear that pending note, and log `answered <example> <value>`
  - on `{ ok: false }`: toast the problem (`error`), log `answer failed: <problem>`, and keep the cursor and the pending note
  - the call is bracketed by `writeStarted` and `writeEnded` (see Writes in flight), as are drop, undrop and undo
- Skip (`s`): with no cursor example, log `no example` and do nothing. Else write nothing. Move the cursor to `nextToLabel(visibleExamples(state), example)` and log `skipped <example>`. With no next row, the cursor stays and the log reads `nothing else to label`.
- Note (`i`): with no cursor example, log `no example` and do nothing. On a dropped example, open no box and toast `<example> is dropped: x undrops it` (`error`), as an answer key does. Else push `labels.box` and open the note box (`textBoxInput`), filled with the pending note's text when it is for the cursor example, else empty. `Enter` stores the trimmed text as the pending note `{ criterion, example, text }`. Empty text clears the pending note. `Esc` closes the box and keeps the earlier pending note. One pending note exists at a time; a note for another example replaces it. Log `note set <example>` or `note cleared <example>`.
- Drop (`x`):
  - with no cursor example: log `no example` and do nothing
  - on a dropped example: call `undrop(example)` at once. On ok, log `undropped <example>`. The cursor stays.
  - else: push `labels.box`, open the drop-reason box, empty, and log `drop box open`. `Enter` with trimmed empty text toasts `A drop needs a reason` (`error`), logs `drop needs a reason` and keeps the box open. `Enter` with text closes the box and calls `drop(example, reason)`. On ok, log `dropped <example>` and move the cursor as an answer does.
  - a failed drop or undrop toasts the problem and logs `drop failed: <problem>` or `undrop failed: <problem>`
- Undo (`u`, in all three base scopes): call `undo()`.
  - on ok, the reducer's `undone` action: when `criterion` differs from the cursor criterion, select it; in both cases set `pendingExample` to `example`. The view then always starts a generation-tagged `examples` read for the cursor criterion at once (no rest wait), whether or not a `changed` read is already in flight; that read is the one `pendingExample` waits on.
  - the first examples read that lands after `undone` decides it, in the reducer: when `visibleExamples` holds `example`, the cursor goes on it and `pendingExample` clears; else `pendingExample` clears, the cursor stays, and the reducer sets `undoHidden: example` on the state. The view (a side effect, not the reducer) logs the outcome once that read has decided it, so a log wait sees the cursor already placed: `undid <example>` when the cursor is on it; when `undoHidden` is set, it toasts `Undid <example>; the filters hide it` (`info`), logs `undid <example>, hidden`, and dispatches `{ type: 'undoHiddenShown' }` to clear it.
  - a user cursor move or criterion change before that read clears `pendingExample`; the read then changes nothing about the cursor, no hidden toast shows, and the log reads `undid <example>, moved away`. An `undone` with `hasUserMoved` logs the same line at once.
  - on `{ ok: false }`: toast the problem (`Nothing to undo` included, tone `error`) and log `undo failed: <problem>`
- Filters: `f` cycles the home filter all → private → public → all. `t` cycles the state filter to label → labelled → stale → dropped → all → to label. `/` opens the text filter box in `labels.box`. The text filter applies live as the user types (each keystroke dispatches `setFilter`), as Backlog's does. `Enter` closes the box and keeps the text; `Esc` closes it and clears the text. Each `f` or `t` change logs `home <value>` or `state <value>`, with the values `all`, `private`, `public`, `toLabel`, `labelled`, `stale`, `dropped`. The text filter logs once, when its box closes: `filter <text>`, or `filter cleared` when the text is empty.
- `za` in the judge opens or closes the criterion body. It starts open. The choice holds across cursor moves and is not saved in the place. Log `body shown` or `body hidden`.
- `R` (`rescan`) runs main's `labels.refresh` through `api.commands.run`. Log `rescan`.
- The box scope is pushed over the base scope. A base scope change closes the open box, as Backlog's `pushBox` does.
- Every key runs only while Labels shows. A key pressed while Labels is hidden logs `<command> ignored: Labels is hidden`.
- The mode: id `main`, title `Labels`, icon `tag`, place `{ group: 2, order: 5 }`, `showCommand: 'showMode'`, no side bar. `showMode` while Labels shows does nothing. The title bar context is `{ title: 'Labels', detail: <cursor criterion id> }`, or detail `No criterion` when there is none.
- The view also logs `busy` (a write key while a write is in flight) and `no example` (a write key, `s`, `i` or `x` with no cursor example).
- The view logs `shown` when the mode shows, `<pane> focused` on each focus change (`criteria focused`, `examples focused`, `judge focused`), `criterion <id>` on each criterion cursor change and `example <id>` on each example cursor change.
- States and their copy are in `docs/features/grader-labels/design.md` § States. Draw them verbatim.
- Sizes: the criteria pane starts at `320px`, the examples pane at `420px`, and the judge takes the rest. The split keys are `labels.criteria` and `labels.examples`. Pinned as constants beside Backlog's `TABLE_SPLIT` shape: `CRITERIA_SPLIT = { initial: 320, min: 240, endMin: 600 }` (the outer split: criteria | examples and judge) and `EXAMPLES_SPLIT = { initial: 420, min: 300, endMin: 280 }` (the inner split: examples | judge). Below a split's `min + endMin`, its panes stack as every split does.
- Resize targets (Backlog's `resizeTargets`): the criteria pane's resize keys move the criteria split; the examples and judge panes' keys move the examples split, falling back to the criteria split when that one cannot move (`examplesSplit.nudge(d) || criteriaSplit.nudge(d)`).
- Pane headers: the criteria pane's header title is `Criteria`, the examples pane's is `Examples`; the judge has no title header, its sticky head is the example. Hint labels: `R` `rescan`, `u` `undo`, `/` `filter`, `f` `home`, `t` `state`, `za` `body`. The chip labels are DESIGN.md's (`All`, `Private`, `Public`; `To label`, `Labelled`, `Stale`, `Dropped`, `All`).
- **Before the first slot value**, the page's state is `NO_LABELS_STATE` (`status: 'loading'`), as Builds reads `?? NO_SNAPSHOT`.

`LabelsPageState` fields:
- `status: LabelsState['status']`, `problem: string | null`, `need: number`, `criteria: readonly LabelsCriterion[]` (from the slot)
- `focus: LabelsFocus`
- `criterion: string | null` (cursor criterion id)
- `examples: readonly LabelsExampleRow[] | null` (null while read)
- `examplesProblem: string | null`
- `example: string | null` (cursor example id)
- `view: LabelsExampleView | null`, `viewProblem: string | null`
- `home: HomeFilter`, `state: StateFilter` (default `toLabel`), `filter: string`
- `pendingNote: { criterion: string; example: string; text: string } | null`
- `isBodyShown: boolean` (default true)
- `pendingExample: string | null` (the undo target or a `selectExample` id not shown yet, put under the cursor once a read shows it)
- `restore: { criterion: string | null; example: string | null } | null` (a restored place, consumed once)
- `undoHidden: string | null` (an undone example the filters hide; the view toasts and clears it)
- `isWriting: boolean` (a write is in flight; the write keys log `busy`)

`LabelsAction` members:
- `{ type: 'slot'; value: LabelsState }`
- `{ type: 'move'; pane: 'criteria' | 'examples'; to: 'down' | 'up' | 'top' | 'bottom' }`
- `{ type: 'selectCriterion'; id: string }`, `{ type: 'selectExample'; id: string }`
- `{ type: 'examplesRead'; criterion: string; rows: LabelsExampleRow[] }`, `{ type: 'examplesFailed'; criterion: string; problem: string }`
- `{ type: 'viewRead'; criterion: string; example: string; view: LabelsExampleView }`, `{ type: 'viewFailed'; criterion: string; example: string; problem: string }`
- `{ type: 'focus'; pane: LabelsFocus }`
- `{ type: 'cycleHome' }`, `{ type: 'cycleState' }`, `{ type: 'setHome'; home: HomeFilter }`, `{ type: 'setState'; state: StateFilter }`, `{ type: 'setFilter'; text: string }`
- `{ type: 'setNote'; text: string }` (for the cursor example; empty clears)
- `{ type: 'writeStarted' }`, `{ type: 'writeEnded' }`
- `{ type: 'answered'; example: string; next: string | null; hasUserMoved: boolean }` (also used after a drop; moves the cursor only when `hasUserMoved` is false)
- `{ type: 'undone'; criterion: string; example: string; hasUserMoved: boolean }` (with `hasUserMoved`, sets nothing)
- `{ type: 'undoHiddenShown' }`
- `{ type: 'toggleBody' }`

Slot handling on `{ type: 'slot' }`: the criteria keep the slot's order. The criterion cursor keeps its id while that criterion is in the new list. Else it moves to the first criterion of the slot's list. A restored place follows the consumed-once rule above.

Manifest page commands (all `runsIn: 'page'`), each with a label and a group:
`showMode`, `listDown`, `listUp`, `listTop`, `listBottom`, `activate`, `rescan`, `cycleHome`, `cycleState`, `filter`, `answerYes`, `answerNo`, `answerNa`, `skip`, `note`, `drop`, `undo`, `toggleBody`, `lineDown`, `lineUp`, `halfPageDown`, `halfPageUp`, `scrollTop`, `scrollEnd`, `boxAccept`, `boxCancel`, `selectCriterion` (arg `string`), `selectExample` (arg `string`), `setHomeFilter` (arg `string`), `setStateFilter` (arg `string`).
Scopes: `criteria: 'In the labels criteria list'`, `examples: 'In the labels example list'`, `judge: 'In the labels judge view'`, `box: 'In a labels box'`.

Key binds in `src/plugins/keymap.ts`, under a `// ── Labels ──` banner:

| Keys | Scope | Command | Anchor (non-vim keys) |
|---|---|---|---|
| `<Leader>kl` | `any` | `labels.showMode` | leader: none |
| `j` `k` `gg` `G` | `labels.criteria`, `labels.examples` | `listDown` `listUp` `listTop` `listBottom` | vim: none |
| `<CR>` | `labels.criteria`, `labels.examples` | `activate` | vim: none |
| `R` | `labels.criteria`, `labels.examples` | `rescan` | box hint in each pane's header |
| `u` | `labels.criteria`, `labels.examples`, `labels.judge` | `undo` | box hint in the criteria header; cursor prompt on the example cursor row; key row in the judge |
| `f` | `labels.examples` | `cycleHome` | control hint on the home chip group's label |
| `t` | `labels.examples` | `cycleState` | control hint on the state chip group's label |
| `/` | `labels.examples` | `filter` | box hint in the examples header |
| `y` `n` `a` `s` `i` `x` | `labels.examples`, `labels.judge` | `answerYes` `answerNo` `answerNa` `skip` `note` `drop` | cursor prompt on the example cursor row; key row in the judge |
| `za` | `labels.judge` | `toggleBody` | control hint on the criterion body's header |
| `j` `k` `gg` `G` | `labels.judge` | `lineDown` `lineUp` `scrollTop` `scrollEnd` | vim: none |
| `<C-j>` `<C-k>` `<C-S-j>` `<C-S-k>` | `labels.examples`, `labels.judge` | `lineDown` `lineUp` `halfPageDown` `halfPageUp` (scroll the judge) | vim: none |
| `<CR>` `<Esc>` | `labels.box` | `boxAccept` `boxCancel` | vim: none |
| `<C-n>` | `labels.criteria`, `labels.examples`, `labels.judge` | `chat.startNewSession` (join the per-view list) | as every other view |

Add `'labels.criteria'`, `'labels.examples'` and `'labels.judge'` to the `<C-n>` scope list. The `<Leader>k` group name stays `go to`.

The cursor prompt on the example cursor row shows only the commands that apply to it: a dropped row shows `x undrop` and `u undo`; any other row shows `y yes`, `n no`, `a n/a`, `s skip`, `i note`, `x drop` and `u undo`. The judge's key row shows the same set for the cursor example, with the same labels.

Layout contract (`layouts/layout.d.ts`), every part named. Kit scopes: `criteria`, `criterionRow` and `status` fire in `labels.criteria`; `examples`, `filters`, `exampleRow` and `empty` in `labels.examples`; `judge` and `judgeItem` in `labels.judge`.
- `criteria(parent, kit: CriteriaKit): LabelsPane` — the criteria pane. Slots: `status` (`div.labels-status-slot`), `rows` (`ol.labels-criteria-rows`).
- `status(parent, input: StatusInput, kit): HTMLElement` — `StatusInput { status: LabelsState['status']; problem: string | null; isEmpty: boolean }`. Draws the unbound, loading or refused line; while ready, the no-criteria line when `isEmpty`, else nothing.
- `criterionRow(parent, input: CriterionRowInput, kit: RowKit): HTMLElement` — `CriterionRowInput { id: string; need: number; testYes: number; testNo: number; na: number; stale: number; dropped: number; distance: number; poolShort: number; isCalibrated: boolean }`. `na` is `labels.test.na + labels.dev.na`. `isCalibrated` is `calibration?.decisive === true`.
- `examples(parent, kit: ExamplesKit): LabelsPane` — the examples pane. Slots: `filterBar` (`div.labels-filter-bar`), `filterBox` (the app's filter frame), `rows` (`ol.labels-example-rows`).
- `filters(parent, input: FiltersInput, kit): HTMLElement` — `FiltersInput { home: HomeFilter; state: StateFilter; filter: string }`. One Button per value, `primary` while on and `ghost` while off, each running `labels.setHomeFilter` or `labels.setStateFilter` with its value.
- `exampleRow(parent, input: ExampleRowInput, kit: RowKit): HTMLElement` — `ExampleRowInput { id: string; isPrivate: boolean; split: 'test' | 'dev'; label: LabelValue | null; isStale: boolean; dropped: string | null; task: string; prompt: readonly PromptActionInput[] }`.
- `empty(parent, input: EmptyInput, kit): HTMLElement` — `EmptyInput { reason: 'reading' | 'failed' | 'noCriterion' | 'noExamples' | 'filtered'; criterion: string | null; problem: string | null }`.
- `judge(parent, kit: JudgeKit): LabelsPane` — the judge pane, the one that scrolls. Slots: `body` (`div.labels-judge-body`), `noteBox` and `dropBox` (the app's box frames, `hidden` while closed).
- `judgeItem(parent, input: JudgeItemInput, kit): HTMLElement` — `JudgeItemInput { kind: 'none' | 'reading' | 'failed' | 'shown'; problem: string | null; criterion: { id: string; body: string } | null; example: { id: string; isPrivate: boolean; split: 'test' | 'dev'; dropped: string | null; task: string } | null; text: string; label: { value: LabelValue; note: string; at: string; isStale: boolean } | null; pendingNote: string | null; isBodyShown: boolean; prompt: readonly PromptActionInput[] }`.
- `LabelsPane { element: HTMLElement }`. Each slot places once per draw, and a second call throws `<slot> placed twice`, as Backlog's do.

The `default` layout draws:
- `criterionRow`: `row-list`; the id; then two Meters (`yes <testYes>/<need>`, `no <testNo>/<need>`, tone `normal`, the percent capped at 100) and, as `fg-tertiary` detail, `n/a <na> · stale <stale> · dropped <dropped>`; a `success` Tag `calibrated` while `isCalibrated`; a `warning` Tag `pool short <poolShort>` while above zero; at the row's end `<distance> to go`, or `ready` when distance is 0.
- `exampleRow`: `row-list`; a `lock` Icon while private, else an empty cell of the same width; the id in `font-mono`; the split as a neutral Tag; the answer as a Tag, the first that holds: `dropped` neutral (alone, even when the row keeps an old label); else the old answer beside a `warning` `stale` Tag; else the label (`yes` `success`, `no` `error`, `n/a` neutral); else `—` in `fg-tertiary`; the task excerpt as one clipped `fg-secondary` line in a `span.labels-example-task`; the cursor prompt on the cursor row.
- `judgeItem`: a sticky head with the example id, a `lock` Icon and a neutral `private` Tag while private, the split Tag and the answer Tag (the same precedence as `exampleRow`); a collapsible `Criterion <id>` section (its header holds the `za` control hint) over the body as markdown; a `Task` section header over the task as preformatted text; a `Record` section header over `text` as preformatted text; the note line; the key row. Both preformatted blocks are `pre.labels-judge-text`.
- The class names `.labels-example-task` and `.labels-judge-text` are part of the layout contract: task 07's self-test lists them in `scrollsItself`, so a layout keeps them.
- The note line reads, the first that holds: `Note, sent with the next answer: <pendingNote>`; `Note: <label.note>` when the label has a non-empty note; else `No note.` in `fg-tertiary`. A dropped example shows `Dropped: <reason>` above the note line in `warning`.

CSS: `page/labels.css` holds only the app-drawn parts (the splits' panes, the box frames). Every look the layout draws goes in `layouts/default/layout.css`. Tokens only; `npm run lint` checks it.

Registration: add `labelsPagePart` to `src/plugins/page.ts` beside `backlogPagePart`. `page/start.ts` publishes `labelsPlaceSlot` through `placeWrites`, reads `labelsStateSlot`, shows the layouts through `api.layouts.show<LabelsLayout>`, listens for `changed`, and calls `view.load()`. 07 adds `registerDemoSteps`; leave no call for it here.

`CHANGELOG.md` is not edited here: task 04 adds the feature's one `## Unreleased` line, which covers this page.

GIVEN a slot whose criteria come as `a-near` (test yes 28, no 29), then `b-far` (test yes 2, no 0), need 30 WHEN the page draws THEN the rows keep that order and read `3 to go` and `58 to go`.
GIVEN the cursor on example `e2` of rows `e1` (unlabelled), `e2`, `e3` (labelled), `e4` (stale) WHEN `y` is answered and main returns ok THEN the cursor is on `e4` and the log reads `answered e2 yes`.
GIVEN `e4` is the last row needing a label WHEN it is answered THEN the cursor wraps to `e1`.
GIVEN a pending note on `e2` WHEN `n` is answered on `e2` THEN `answer` is called with that note and the pending note clears.
GIVEN a pending note on `e2` WHEN `y` is answered on `e1` THEN `answer` is called with `''` and the note on `e2` stays pending.
GIVEN the cursor on a dropped example WHEN `y` is pressed THEN no invoke runs and the toast reads `<id> is dropped: x undrops it`.
GIVEN the cursor on a dropped example WHEN `x` is pressed THEN `undrop` is called with no box.
GIVEN the drop box is open WHEN `Enter` is pressed with blank text THEN the toast reads `A drop needs a reason`, no invoke runs and the box stays open.
GIVEN main's `undo` returns criterion `a-near` and example `e2` while the cursor is on criterion `b-far` WHEN `u` is pressed THEN the criterion cursor moves to `a-near` and, once its examples land, the example cursor is on `e2`.
GIVEN undo returns an example the filters hide WHEN it lands THEN the cursor stays and the toast reads `Undid <example>; the filters hide it`.
GIVEN the state filter `toLabel` WHEN `t` is pressed five times THEN the filter runs labelled, stale, dropped, all, toLabel.
GIVEN any page state WHEN the place is written THEN it holds only the criterion id, the example id, the home and state filters and the text filter.
GIVEN an `examples` read for `b-far` lands after the cursor moved to `a-near` WHEN it lands THEN it changes nothing.
GIVEN slot status `unbound` WHEN the page draws THEN the criteria pane's status reads the unbound copy and the other panes show no rows.
GIVEN an `answer` in flight WHEN `y` is pressed again THEN no second invoke runs and the log reads `busy`.
GIVEN an `answer` in flight from `e2` WHEN the user moves the cursor to `e1` before it resolves THEN the cursor stays on `e1`.
GIVEN the cursor moving down the examples WHEN `j` is held THEN `show` is asked once, `READ_REST_MS` after the last move.
GIVEN a criterion's first examples read WHEN it lands THEN the cursor is on the first row that needs a label.

Tests:
- `labels-state.test.ts` (no order table: 05's `labels-main.test.ts` owns the order rule):
  - the slot's order kept: a slot whose criteria come far-then-near keeps that order in the state (the page never re-sorts)
  - `poolShortfall` table: enough pool (0), short pool (positive), `na` counted as used.
  - `visibleExamples` table over one built row set: each state filter, each home filter, a text filter that matches by case-insensitive id substring, and a combination.
  - `nextToLabel` table: next after, wrap, skip of a dropped row, skip of the from row, a from id not in the rows, and none left (null).
  - `labelsReducer`: one test per rule:
    - the criterion cursor on a slot change (kept, moved to the slot's first)
    - a stale examples read dropped; a stale view read dropped
    - the lost-row cursor rule
    - the first examples read with a null cursor → the first `needsLabel` row; with none needing a label → the first visible row
    - the restore consumed once: the first read for its criterion holds the example → cursor on it; lacks it → the first-cursor rule, and a later read holding it does not move the cursor
    - `selectExample` on an id not read yet → `pendingExample`, then the cursor on it once a read shows it; a user move before then clears it
    - `answered` with and without `next` and its pending-note clear; `answered` or `undone` with `hasUserMoved` → both cursors left alone
    - the pending note: `answered` on `e1` leaves an `e2` note pending; `setNote('')` clears it; a `setNote` on another example replaces it
    - `undone` across criteria with `pendingExample` put under the cursor once read; `undone` on the same criterion; `undone` whose example the filters hide → `undoHidden` set, cursor kept; a user move before the read → `pendingExample` cleared and no `undoHidden`
    - `writeStarted` / `writeEnded` set and clear `isWriting`
    - the filter cycles
  - `placeOf`: one test that the place of a state with a view, examples and a pending note holds exactly the five place fields.
- `labels-view.test.ts`, on the fake DOM as `backlog-view.test.ts` does, with a fake channel and `fakeTimers()`. One named test each:
  - answer: the invoke's arguments, the log line and the toast on `{ ok: false }`
  - answer on a dropped example: no invoke and the toast `<id> is dropped: x undrops it`
  - busy: a second `y` while the first `answer` is in flight → no invoke, log `busy`; a `j` while it is in flight → the cursor stays where `j` put it when it resolves
  - `y`, `s`, `i`, `x` with no cursor example → log `no example`, no invoke and no box
  - `i` on a dropped example → no box, the dropped toast
  - the note and drop boxes act on the example captured at open, after a `changed` read moved the cursor
  - skip: the cursor moves to the next to label and the log reads `skipped <id>`; with none left, `nothing else to label`
  - drop: the box's blank refusal, then a drop with a reason; undrop on a dropped row with no box
  - undo across criteria; undo on the same criterion (an `examples` read starts at once and the cursor lands on the example); undo whose example the filters hide → the `info` toast and the log `undid <id>, hidden`
  - `/` live: typing filters the rows at once; `Enter` logs `filter <text>` once; `Esc` clears and logs `filter cleared`
  - rest delay: three `j` presses 50 ms apart → one `show` call, `READ_REST_MS` after the last; `dispose` before it fires → no call
  - out-of-order `show` for the same example (two asks, the first reply landing last) → the second reply stands
  - `R` runs `labels.refresh` and logs `rescan`
  - a key while Labels is hidden logs `<command> ignored: Labels is hidden`
  - unbound: the status copy, and the examples and judge panes show no rows
  - the empty-state copy, one table row per state in design.md § States
  - the `pool short <n>` Tag and the `calibrated` Tag on a criterion row
  - the answer Tag precedence table: dropped with an old label → `dropped` alone; stale → old answer and `stale`; labelled; none → `—`
  - a pane target table: right and left between the three panes, false at each edge and on up and down
  - the judge text drawn in a `pre.labels-judge-text`, with markdown markup kept as typed; the task excerpt in `.labels-example-task`
  - a partial layout draws its own `exampleRow` and `default` for the rest
  - before the first slot value, the status reads the loading copy
- `start.test.ts`: stop leaves no live registration; stop then start starts again; a reload puts the place back; `showMode` while shown does nothing. Copy Backlog's `start.test.ts` shape.
- `read-layout.test.ts`: a module that defines an unknown part throws, as Backlog's test does.

Done when: `npm run typecheck`, `npm run lint` (layers, styles, changelog, boundary) and the tests above pass. The test gate runs them. The plugin self-test is task 07's, and the live look is task 09's.

Commit: one commit for the group.

## Proof

Commit 5b1539cb · proof: diff read: every Produces present (LabelsPlace, HomeFilter, StateFilter, labelsPlaceSlot, labels-state exports, createLabelsView, createLabelsKit, readLabelsLayout, LabelsLayout/CompleteLabelsLayout, labelsPagePart, keymap and page.ts entries) plus the ruled layouts.register in main/start.ts; oxfmt applied (editor tooling); typecheck clean; lint clean on the group's files · concerns: the Object.fromEntries cast wrapping every key command in the hidden check; ReturnType<typeof deferred<...>> in the view test; vitest $path interpolation in test names; switch narrowing in boxAccept
