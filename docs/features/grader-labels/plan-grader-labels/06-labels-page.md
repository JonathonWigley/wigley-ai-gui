# 06 — Labels page: three panes, keys, layout

Status: not started
Type: Task
Rung: hard · adds the page part, the layout contract and the `labels.place` slot, with many interacting parts (three panes, a pushed box scope, async reads and writes, cursor rules)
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
- `LabelsState`, `labelsStateSlot`, `LabelsChannel`, `LabelsCriterion`, `LabelsExampleRow`, `LabelsExampleView`, `LabelValue`, `LabelCounts`, `LabelsWriteResult` ← 05 (`src/plugins/labels/contract.ts`)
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
  - `export function distanceToCalibrate(criterion: LabelsCriterion, need: number): number`
  - `export function orderedCriteria(criteria: readonly LabelsCriterion[], need: number): LabelsCriterion[]`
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

Decisions:
- Plan Decisions 3, 4, 5, 6, 8, 9, 11, 12, 15 and 16 apply as written.
- The page writes nothing itself. Every write is a channel call (Decision 12). Page commands act on the cursor and take no argument. The four click commands (`selectCriterion`, `selectExample`, `setHomeFilter`, `setStateFilter`) take a string argument and have no key, as Backlog's `selectRow` does.
- The `labels.place` slot holds the criterion id, the example id, the two filters and the text filter. It holds no task text, no record text and no note (Decision 11). The text filter matches ids only.
- No log line, toast or slot holds a task excerpt, a record text or a note. A log line or toast may name a criterion id or an example id.
- The judge's task and record text render as preformatted text (`pre`, `font-mono`, `white-space: pre-wrap`), not as markdown. Reason: the user labels the text the judge reads. Markdown rendering collapses whitespace, hides markup and turns links and HTML into something the judge never sees. The criterion body is authored prose and renders as markdown through `kit.markdown`.
- Criteria order (Decision 8): `distanceToCalibrate = max(0, need − labels.test.yes) + max(0, need − labels.test.no)`, then id ascending. Use the state's `need`, not a literal 30.
- `poolShortfall = max(0, distanceToCalibrate − unlabelledTest)`, where `unlabelledTest = max(0, pool.test − labels.test.yes − labels.test.no − labels.test.na)`. Above zero, the row shows a warning Tag `pool short <n>` (Decision 7).
- `needsLabel(row)`: `row.dropped === null && (row.label === null || row.stale)`.
- State filter rows: `toLabel` = `needsLabel`; `labelled` = not dropped, label not null, not stale; `stale` = not dropped and stale; `dropped` = dropped not null; `all` = every row. Home filter: `private` = `row.private`; `public` = not `row.private`. The text filter is a trimmed, case-insensitive substring match on `row.id`. All three combine. Rows keep doc-trial's order (by id).
- `nextToLabel(rows, fromId)`: the first row after `fromId` in `rows` with `needsLabel` true and an id other than `fromId`. Then wrap to the start of `rows`. Null when no such row exists. When `fromId` is not in `rows`, search from the start.
- A cursor that loses its row after a read or a filter change moves to the row now at its old index, else to the last row, else to null. This is Backlog's rule.
- Focus: three columns from two nested `Split`s, criteria | examples | judge. The focus target moves left and right between them. Up and down return false. `Enter` in criteria focuses examples. `Enter` in examples focuses the judge. The judge has no `Enter` bind.
- A new criterion cursor clears the example list, sets `examples: null` (loading) and asks `examples(criterion)`. A read that lands for another criterion than the cursor's is dropped. A new example cursor asks `show(criterion, example)`. A generation counter drops a `show` that a later cursor move replaced.
- `changed` from main re-reads the examples of the cursor criterion and the cursor example's view. A `labels.state` slot change redraws the criteria pane.
- Answer (`y`, `n`, `a`):
  - with no cursor example: nothing happens and the log reads `no example`
  - on a dropped example: nothing is sent; toast `<example> is dropped: x undrops it` (tone `error`)
  - else: compute `next = nextToLabel(visibleExamples(state), example)` before the call. Call `answer(criterion, example, value, note)`, where `note` is the pending note's text when the pending note is for this criterion and example, else `''`.
  - on `{ ok: true }`: set the cursor to `next` (keep it when `next` is null), clear that pending note, and log `answered <example> <value>`
  - on `{ ok: false }`: toast the problem (`error`), log `answer failed: <problem>`, and keep the cursor and the pending note
- Skip (`s`): write nothing. Move the cursor to `nextToLabel(visibleExamples(state), example)` and log `skipped <example>`. With no next row, log `nothing else to label`.
- Note (`i`): push `labels.box` and open the note box (`textBoxInput`), filled with the pending note's text when it is for the cursor example, else empty. `Enter` stores the trimmed text as the pending note `{ criterion, example, text }`. Empty text clears the pending note. `Esc` closes the box and keeps the earlier pending note. One pending note exists at a time; a note for another example replaces it. Log `note set <example>` or `note cleared <example>`.
- Drop (`x`):
  - on a dropped example: call `undrop(example)` at once. On ok, log `undropped <example>`. The cursor stays.
  - else: push `labels.box`, open the drop-reason box, empty, and log `drop box open`. `Enter` with trimmed empty text toasts `A drop needs a reason` (`error`), logs `drop needs a reason` and keeps the box open. `Enter` with text closes the box and calls `drop(example, reason)`. On ok, log `dropped <example>` and move the cursor as an answer does.
  - a failed drop or undrop toasts the problem and logs `drop failed: <problem>` or `undrop failed: <problem>`
- Undo (`u`, in all three base scopes): call `undo()`.
  - on ok: when `criterion` differs from the cursor criterion, select it (its examples load). Put the example cursor on `example` once that example shows. Log `undid <example>`.
  - when the filters hide that example: the cursor stays, the toast reads `Undid <example>; the filters hide it` (`info`), and the log reads `undid <example>, hidden`
  - on `{ ok: false }`: toast the problem (`Nothing to undo` included, tone `error`) and log `undo failed: <problem>`
- Filters: `f` cycles the home filter all → private → public → all. `t` cycles the state filter to label → labelled → stale → dropped → all → to label. `/` opens the text filter box in `labels.box`. `Enter` keeps the text, `Esc` clears it. Each change logs `home <value>`, `state <value>` or `filter <text>`, with the values `all`, `private`, `public`, `toLabel`, `labelled`, `stale`, `dropped`. A text filter left empty logs `filter cleared`.
- `za` in the judge opens or closes the criterion body. It starts open. The choice holds across cursor moves and is not saved in the place. Log `body shown` or `body hidden`.
- `R` (`rescan`) runs main's `labels.refresh` through `api.commands.run`. Log `rescan`.
- The box scope is pushed over the base scope. A base scope change closes the open box, as Backlog's `pushBox` does.
- Every key runs only while Labels shows. A key pressed while Labels is hidden logs `<command> ignored: Labels is hidden`.
- The mode: id `main`, title `Labels`, icon `tag`, place `{ group: 2, order: 5 }`, `showCommand: 'showMode'`, no side bar. `showMode` while Labels shows does nothing. The title bar context is `{ title: 'Labels', detail: <cursor criterion id> }`, or detail `No criterion` when there is none.
- The view logs `shown` when the mode shows, `<pane> focused` on each focus change (`criteria focused`, `examples focused`, `judge focused`), `criterion <id>` on each criterion cursor change and `example <id>` on each example cursor change.
- States and their copy are in `docs/features/grader-labels/design.md` § States. Draw them verbatim.
- Sizes: the criteria pane starts at `320px`, the examples pane at `420px`, and the judge takes the rest. The split keys are `labels.criteria` and `labels.examples`. Below the split's narrow width, the panes stack as every split does.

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
- `pendingExample: string | null` (the undo target, put under the cursor once it shows)

`LabelsAction` members:
- `{ type: 'slot'; value: LabelsState }`
- `{ type: 'move'; pane: 'criteria' | 'examples'; to: 'down' | 'up' | 'top' | 'bottom' }`
- `{ type: 'selectCriterion'; id: string }`, `{ type: 'selectExample'; id: string }`
- `{ type: 'examplesRead'; criterion: string; rows: LabelsExampleRow[] }`, `{ type: 'examplesFailed'; criterion: string; problem: string }`
- `{ type: 'viewRead'; criterion: string; example: string; view: LabelsExampleView }`, `{ type: 'viewFailed'; criterion: string; example: string; problem: string }`
- `{ type: 'focus'; pane: LabelsFocus }`
- `{ type: 'cycleHome' }`, `{ type: 'cycleState' }`, `{ type: 'setHome'; home: HomeFilter }`, `{ type: 'setState'; state: StateFilter }`, `{ type: 'setFilter'; text: string }`
- `{ type: 'setNote'; text: string }` (for the cursor example; empty clears)
- `{ type: 'answered'; example: string; next: string | null }` (also used after a drop)
- `{ type: 'undone'; criterion: string; example: string }`
- `{ type: 'toggleBody' }`

Slot ordering on `{ type: 'slot' }`: the criterion cursor keeps its id while that criterion is in the new list. Else it moves to the first criterion of `orderedCriteria`. A restored place's criterion and example are put back on the first slot value that holds the criterion, and on the first examples read that holds the example.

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
- `exampleRow`: `row-list`; a `lock` Icon while private, else an empty cell of the same width; the id in `font-mono`; the split as a neutral Tag; the answer as a Tag (`yes` `success`, `no` `error`, `n/a` neutral, `stale` `warning` beside the old answer, `dropped` neutral, `—` in `fg-tertiary` for none); the task excerpt as one clipped `fg-secondary` line; the cursor prompt on the cursor row.
- `judgeItem`: a sticky head with the example id, a `lock` Icon and a neutral `private` Tag while private, the split Tag and the answer Tag; a collapsible `Criterion <id>` section (its header holds the `za` control hint) over the body as markdown; a `Task` section header over the task as preformatted text; a `Record` section header over `text` as preformatted text; the note line; the key row.
- The note line reads, the first that holds: `Note, sent with the next answer: <pendingNote>`; `Note: <label.note>` when the label has a non-empty note; else `No note.` in `fg-tertiary`. A dropped example shows `Dropped: <reason>` above the note line in `warning`.

CSS: `page/labels.css` holds only the app-drawn parts (the splits' panes, the box frames). Every look the layout draws goes in `layouts/default/layout.css`. Tokens only; `npm run lint` checks it.

Registration: add `labelsPagePart` to `src/plugins/page.ts` beside `backlogPagePart`. `page/start.ts` publishes `labelsPlaceSlot` through `placeWrites`, reads `labelsStateSlot`, shows the layouts through `api.layouts.show<LabelsLayout>`, listens for `changed`, and calls `view.load()`. 07 adds `registerDemoSteps`; leave no call for it here.

`CHANGELOG.md` is not edited here: task 04 adds the feature's one `## Unreleased` line, which covers this page.

GIVEN a slot with criteria `b-far` (test yes 2, no 0, need 30) and `a-near` (test yes 28, no 29) WHEN the page draws THEN `a-near` is the first row (distance 3 before 58).
GIVEN two criteria at the same distance WHEN ordered THEN the smaller id comes first.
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

Tests:
- `labels-state.test.ts`:
  - `orderedCriteria` table: rows of `{ criteria, need, expectedIds }`. Cover a nearer criterion with a later id, a tie broken by id, counts past `need` (distance 0, not negative), and a `need` other than 30.
  - `poolShortfall` table: enough pool (0), short pool (positive), `na` counted as used.
  - `visibleExamples` table over one built row set: each state filter, each home filter, a text filter that matches by case-insensitive id substring, and a combination.
  - `nextToLabel` table: next after, wrap, skip of a dropped row, skip of the from row, a from id not in the rows, and none left (null).
  - `labelsReducer`: one test per rule: the criterion cursor on a slot change (kept, moved to first), a stale examples read dropped, a stale view read dropped, the lost-row cursor rule, `answered` with and without `next` and its pending-note clear, `undone` across criteria with `pendingExample` put under the cursor once read, the place restored on the first read, and the filter cycles.
  - `placeOf`: one test that the place of a state with a view, examples and a pending note holds exactly the five place fields.
- `labels-view.test.ts`, on the fake DOM as `backlog-view.test.ts` does, with a fake channel:
  - answer: the invoke's arguments, the log line and the toast on `{ ok: false }`
  - drop: the box's blank refusal, then a drop with a reason; undrop on a dropped row with no box
  - undo across criteria
  - a pane target table: right and left between the three panes, false at each edge and on up and down
  - the judge text drawn in a `pre`, with markdown markup kept as typed
  - a partial layout draws its own `exampleRow` and `default` for the rest
- `start.test.ts`: stop leaves no live registration; stop then start starts again; a reload puts the place back; `showMode` while shown does nothing. Copy Backlog's `start.test.ts` shape.
- `read-layout.test.ts`: a module that defines an unknown part throws, as Backlog's test does.

Done when: `npm run typecheck`, `npm run lint` (layers, styles, changelog, boundary) and the tests above pass. The test gate runs them. The self-test and the anchors' placement check are task 07's, and the live look is task 09's.

Commit: one commit for the group.

## Proof

