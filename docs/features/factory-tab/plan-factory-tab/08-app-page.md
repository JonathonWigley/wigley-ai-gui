# 08 — Factory mode page: overview, task walk, apply sheets, layout

Status: done
Type: Task
Rung: hard · adds the Factory layout contract and the page's state machine, which 09 drives by key and fixture
Wave: 2 · Depends on: 05, 14
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/factory/page/factory-state.ts` · test `src/plugins/factory/page/factory-state.test.ts`
- create `src/plugins/factory/page/factory-model.ts` · test `src/plugins/factory/page/factory-model.test.ts`
- create `src/plugins/factory/page/factory-view.ts` · test `src/plugins/factory/page/factory-view.test.ts`
- create `src/plugins/factory/page/start.ts`
- create `src/plugins/factory/page/factory.css`
- create `src/plugins/factory/page/layout/factory-kit.ts`
- create `src/plugins/factory/page/layout/read-layout.ts` · test `src/plugins/factory/page/layout/read-layout.test.ts`
- create `src/plugins/factory/layouts/layout.d.ts`
- create `src/plugins/factory/layouts/default/layout.js`
- create `src/plugins/factory/layouts/default/layout.css`
- modify `src/plugins/factory/manifest.ts` (the page commands and the scopes)

Consumes:
- `FactoryState`, `FactoryTaskRow`, `FactoryReport`, `FactoryReportFactory`, `FactoryCandidate`, `FactoryEvidence`,
  `FactoryRun`, `FactoryBlocker`, `FactoryDecision`, `DecisionKey`, `factoryStateSlot`, `FACTORY_MODE_ID`,
  `FactoryChannel`, `FactoryToast` in `src/plugins/factory/contract.ts`, as plan.md § App names shared across task
  documents names them ← 05.
- `FactoryState.unseen: number` ← 05: the page sets the mode count from it. Main (07) sets it and clears it; the page
  runs no command for it.
- `factoryManifest` in `src/plugins/factory/manifest.ts`, holding the main commands `factory.decide {factory, slug,
  decision, reason}`, `factory.undecide {factory, slug}`, `factory.apply` and `factory.refresh` ← 05. Main's handlers
  come in 06 and 07; the page only runs them by id.
- `PageServices['toast'](text, tone, action?: ToastAction)` and `ToastAction { label: string; command: string }` in
  `src/contracts/plugin.ts` ← 14.

Produces:
- `export const factoryPagePart: PagePart<typeof factoryManifest>` in `src/plugins/factory/page/start.ts`.
- `export function factoryReducer(state: FactoryPageState, action: FactoryPageAction): FactoryPageState`,
  `export function initialFactoryPageState(): FactoryPageState`, and the types `FactoryScreen`,
  `FactoryPageState`, `FactoryPageAction` in `src/plugins/factory/page/factory-state.ts`.
- `export function passedNotice(state: FactoryPageState, action: FactoryPageAction): DecisionKey | null` in
  `src/plugins/factory/page/factory-state.ts`: the undecided notice that `action` moves the walk cursor off, else null.
- `export interface FactoryLayout` and `export interface CompleteFactoryLayout` in
  `src/plugins/factory/layouts/layout.d.ts`. 09 registers this file's text from main.
- `export function readFactoryLayout(module: unknown, name: string): FactoryLayout` in
  `src/plugins/factory/page/layout/read-layout.ts`.
- The page's log lines in **Log lines** below. 09's self-test expects them word for word.
- The class names `factory-task-cell` (the overview table's task cell) and `factory-finding-title` (the mini-list
  title), which clip their text; 09's self-test names them in `scrollsItself`.

## Decisions

**Pattern.** Copy Backlog's page: `src/plugins/backlog/page/start.ts` (mode, layout show, demo-step call),
`backlog-view.ts` (reducer store, `createLayoutParts`, owner kit per scope, `textBoxInput` box with a pushed scope,
focus and resize targets), `backlog-state.ts` (pure reducer), `layout/backlog-kit.ts`, `layout/read-layout.ts`,
`layouts/layout.d.ts` and `layouts/default/`. Read DESIGN.md whole first, then the two mocks in this folder:
`mock-overview.html` and `mock-walk.html` are the approved look. Map every mock CSS value onto a DESIGN.md token;
where a mock value and a token differ, the token wins.

**Page commands and scopes.** This task adds each command below to `factoryManifest` in `manifest.ts`, with
`runsIn: 'page'`, its arg and its label, and adds the scopes. 05 declared only the four main commands; no command is
in both lists. The page part has a handler for each. Every key-driven action is a page command, because
`src/plugins/keymap.ts` binds page commands only. `rescan`, `showReport` and `showSession` are the key-bound wrappers:
a key passes no argument, so each reads its argument from the cursor and runs the command that takes it.

| Command | Arg | Label | Does |
|---|---|---|---|
| `open` | — | `factory` (group `modes`) | shows Factory mode; does nothing while it shows (Backlog's `showMode`) |
| `openReport` | `{factory: 'string'}` | `open the factory's report in Docs` | opens that factory's `report` path through docs' page export `openDoc`; logs `no report for <factory>` when it is null |
| `openSession` | `{rowId: 'string'}` | `open the run's session` | selects that row through `sessionsSelectRowCommand` |
| `down`, `up`, `top`, `bottom` | — | `move down`, `move up`, `go to the top`, `go to the bottom` | move the overview cursor; in the walk move the finding (list focus) or scroll the card (card focus) |
| `lineDown`, `lineUp`, `halfPageDown`, `halfPageUp` | — | `scroll down a line`, `scroll up a line`, `scroll down half a page`, `scroll up half a page` | scroll the card, or the running and done sheet |
| `review` | `{taskId: 'string'}`, optional | `review the task's findings` | overview: open the walk of `taskId` when given (the row's `Review ›` Button passes its own), else of the cursor task; the key passes none |
| `back` | — | `back` | one view back (table below) |
| `nextFinding`, `prevFinding` | — | `next finding`, `previous finding` | the next or previous finding; from the summary `prevFinding` opens the last finding |
| `nextTask` | — | `next task` | summary: the walk of the next task in table order whose `toDecide` is above 0 |
| `focusList`, `focusCard` | — | `focus the findings list`, `focus the card` | the walk's focus |
| `approve`, `reject`, `keep` | — | `approve`, `reject`, `keep watching` | decide the current finding (Decide, below) |
| `reason` | — | `type a reason` | open the reason box for the current finding |
| `confirmApply` | — | `apply the decisions` | open the confirm sheet; on the confirm sheet, run main `factory.apply`; while `apply.phase` is `running` or `done` with steps, open that sheet instead |
| `rescan` | — | `refresh` | run main `factory.refresh` |
| `showReport` | — | `report` | run `factory.openReport` with the cursor task's factory |
| `showSession` | — | `session` | overview: run `factory.openSession` with the cursor task's newest run's `rowId`; running or done sheet: with `apply.sessionRow` |
| `boxAccept`, `boxCancel` | — | `save the reason`, `cancel` | the reason box's Enter and Esc |
| `selectTask` | `'string'`, a `taskId` | `select a task` | a click on an overview row: put the cursor on it |
| `selectFinding` | `'string'`, a `DecisionKey` | `select a finding` | a click on a mini-list item: show that finding and focus the list |

Scopes: `overview`, `walk` (the mini-list and the card both: the page keeps `focus` itself), `summary`, `sheet`
(running and done), and the pushed scopes `confirm` and `box`. One `walk` scope lets one anchor per command serve
both panes.

**Page state** (`factory-state.ts`, pure, no DOM):

```
FactoryScreen = 'overview' | 'walk' | 'summary' | 'confirm' | 'running' | 'done'
FactoryPageState {
  screen: FactoryScreen
  confirmFrom: 'overview' | 'walk' | 'summary'   // where the confirm sheet goes back to
  taskCursor: string | null                       // a taskId of the overview table
  walkTask: string | null                         // the taskId the walk and summary show
  findingCursor: DecisionKey | null
  focus: 'list' | 'card'
  reasonDrafts: Record<DecisionKey, string>
  isReasonOpen: boolean
  data: FactoryState | null                       // the last slot value
}
```

Actions: `stateChanged {state}`, `move {to: down|up|top|bottom}`, `selectTask {taskId}`, `review {taskId | null}`, `back`,
`nextFinding`, `prevFinding`, `nextTask`, `focus {focus}`, `selectFinding {key}`, `decided {key, decision}`,
`undecided {key}`, `noticePassed {key}`, `openConfirm`, `reasonOpened`, `reasonClosed {text | null}`.

- **Local decisions.** `decided`, `undecided` and `noticePassed` write the change into `data.decisions` at once, so
  every "already holds" and "undecided" check reads it before main's slot echo; the next `stateChanged` replaces
  `data` whole.

- **Findings of a task**: the `candidates` of the report factory whose `name` equals the row's `factory`, in report
  order (cards, then notices). A row with `factory` null, or no such factory, has no findings.
- **Undecided**: a candidate with no entry in `decisions`, a card or a notice (plan.md contract B: on a notice,
  `keep` means "seen, leave it applied"). A notice never opened stays undecided.
- **Passing a notice**: an action that moves the walk cursor off an undecided notice to another finding or to the
  summary (`nextFinding`, `prevFinding`, `selectFinding`, `nextTask` from it) passes it. `passedNotice` returns its
  key; the view then runs main `factory.decide` with `keep` and its reason, dispatches `noticePassed` for it (which
  records `keep` and moves nothing), then dispatches the move itself. `back`, `open` of another mode and a new slot value pass nothing: the
  notice stays undecided.
- **review**: `taskId` given puts `taskCursor` on it first. On a task with findings, the walk opens on the first undecided finding, else the first finding;
  focus `list`. On a task with no findings, nothing changes (the view logs it).
- **decided**: after a decision the cursor moves to the first undecided finding after the current one in list
  order, counting the new decision as made. With none after it, the screen goes to `summary`. It does not wrap.
- **undecided**: the cursor stays.
- **back**: walk → overview, with the cursor on the walked task · summary → overview · confirm → `confirmFrom` ·
  done → overview · running → overview (the apply keeps running) · overview → no change.
- **nextFinding** on the last finding → summary. **prevFinding** on the first finding → no change.
- **stateChanged**: keeps `taskCursor` on the same `taskId`; when that task is gone it takes the row at the same
  index, clamped, or null for no rows. It keeps `findingCursor` while the key still names a finding of the walked
  task; otherwise the walk goes to the first finding, or the overview when none is left. When `apply.phase` turns
  `running` while the screen is `confirm`, the screen goes to `running`. When it turns `done` while the screen is
  `running`, the screen goes to `done`; when it turns `done` with steps while the screen is `confirm` (the apply ended
  before the page saw `running`), the screen goes to `done`. The page leaves `done` only by `back`. The first
  `stateChanged` with `apply.phase` `running` starts the page on `running`, so a restart shows a live apply.
- **openConfirm** with no decisions does nothing; with `apply.phase` `running` it goes to `running`, and with `done`
  and steps it goes to `done`, never opening a confirm over a live apply.
- **reasonClosed** with text saves the trimmed text in `reasonDrafts` (an empty text removes the entry); `null`
  keeps the draft as it was.

**Decide** (view, from `approve`, `reject`, `keep`):
- `x` on a notice decides `revert`; on a notice whose `status` is `rejected` it logs
  `reject ignored: <slug> has nothing to revert` and does nothing. `w` on a notice decides `keep` (seen, leave it
  applied). Passing a `rejected` notice records `keep`, as any notice. `a` on a notice logs
  `approve ignored: <slug> is a notice` and does nothing.
- When the finding already holds the same decision, run main `factory.undecide` and dispatch `undecided`.
- Else run main `factory.decide` with the reason `reasonDrafts[key]`, else the saved decision's `reason`, else
  null, and dispatch `decided`.
- `boxAccept` saves the draft. When the finding already holds a decision, it runs `factory.decide` again with the
  same decision and the new reason. The reason box opens holding the draft, else the saved reason.

**Overview** (copy from `mock-overview.html`, verbatim where quoted):
- Heading `Factory`. Under it one sentence: `Week of <Weekday> <D> <Month>. Scheduled agents look for fixes to your
  agent docs and tools, and propose changes for you to approve.` from `week.start` (`Week of Monday 30 November.`).
- `Needs your attention` box (a Card with the `attention` edge), drawn only when it has an item, items in this order:
  - `<N> proposals are waiting for your decision. Open a task below.` (`1 proposal is waiting…`), N the sum of
    every row's `toDecide`, when N > 0. The count phrase is semibold.
  - one item per `report.blockers` entry: its `text`.
  - per `paused` row: `<name> is paused, so it didn't run at <HH:MM>.`, the name phrase semibold.
  - per `missed` row: `<name> missed its run at <HH:MM>.`, the name phrase semibold.
- Four counts in tabular numerals: `scheduled`, `ran`, `paused`, `missed` from `week.counts`.
- The note line: `week.notes` joined by one space, in `text-12` `fg-tertiary`; drawn only when not empty.
- Table columns `Task`, `Scheduled`, `Result`, `To decide`, and a last column with no heading.
  - Scheduled: `HH:MM` of `due` when due today, else `<Ddd> HH:MM` (`Thu 08:00`), local time.
  - Result: a StatusDot and text, by `result`, `HH:MM` the newest run's `at`:

    | `result` | Text | Dot |
    |---|---|---|
    | `upcoming` | `Due <Ddd> HH:MM` | `idle` |
    | `running` | `Running` | `running` |
    | `ran`, `ran-late`, `ran-twice` | `Ran HH:MM` | `success` |
    | `failed` | `Failed HH:MM` | `error` |
    | `skipped` | `Skipped HH:MM` | `warning` |
    | `paused` | `Did not run · paused` | `error` |
    | `missed` | `Did not run · missed` | `error` |

    A ran row whose factory's newest `runs` entry has a `note` adds ` · <note>` and takes the `warning` dot
    (mock: `Ran 11:17 · report not pushed`).
  - To decide: `toDecide` in semibold `status-warning` when above 0, else `–` in `fg-tertiary`.
  - Last column: a `Review ›` Button when the task has findings; its click runs `factory.review` with the row's
    `taskId` and stops the click there, so the row's own `selectTask` click does not follow. On the cursor row it
    holds the Enter control hint (mock-walk). A row with no findings and a newest run with a `rowId` (`runs` is
    newest first, 06) holds a `ghost` Button `Session ›` that runs `factory.openSession` with that `rowId`: a task
    no factory names still links its run session.
  - The cursor row takes `is-cursor` (the focus ring); its cursor prompt holds `o report` and `gs session` when
    each applies (a factory with a `report`, a newest run with a `rowId`).
- Box hint in the header: `R refresh`.

**Bottom bar** (one part, drawn at the foot of the overview, the walk and the summary, each with its own scope):
the left text is `No decisions yet. Open a proposal to decide on it.` with 0 decisions, else `<N> decided, not
applied yet`, and while `apply.phase` is `running`, `Applying <N> decisions…`. The right holds the primary Button
`Apply <N> decisions` (`Apply 1 decision`; `Apply decisions` with 0, disabled), running `factory.confirmApply`,
with its ⌘↩ control hint. N counts `decisions` entries. The label is `Apply <N> decisions` everywhere it shows (the
bottom bar, the confirm sheet); `mock-walk.html`'s `Apply 2` is superseded.

**Walk** (copy from `mock-walk.html` and the overview mock's task view):
- Header: `‹ Factory` in `fg-link` (click runs `factory.back`), `/`, the task name in semibold. At the end, the edge
  prompt `⌃H ‹ <n> of <m> › ⌃L` (`prevFinding`, `nextFinding`); each half hides with nothing that way.
- Mini-list (start pane of a Split, opening 240 px, least 160 px): one item per finding, its mark then its title.
  Marks: the cursor item `●` with its title semibold, whatever its decision · `approve` `✓` in `status-success` ·
  `reject` `✕` in `status-error` · `keep` on a card `↻` in `fg-secondary` · `keep` on a notice (seen) `✓` in `fg-tertiary` · `revert` `↶`
  in `status-error` · a key in `failures` with no decision `!` in `status-error` · undecided, a card or a notice, `○`
  in `fg-tertiary`. The list scrolls; it never cuts to `… N more`. Under each title, `text-12` `fg-tertiary`: the
  candidate's kind in words.
- **Kind in words**: `factory-model.ts` turns a ledger kind (kebab case) into sentence case, hyphens to spaces and
  the first letter up (`skill-fix` → `Skill fix`), as the mock shows; the one place the page rewrites report text.
- Card (end pane): the title (`text-14` semibold), then `<kind in words> · from <N> sessions` (`1 session`) in `fg-tertiary`.
  Every report text drawn as markdown (`finding`, a `text` proposal) is drawn with `{ liveFences: false }`: report
  text is agent-written, and the card is a reading view.
  Then six sections, each heading `text-12` semibold `fg-secondary`, in this order and wording:
  `What was found`, `Where it came from`, `Proposed change`, `Evidence`, `How we'll know it worked`,
  `If you approve`.
  - What was found: `finding` as markdown.
  - Where it came from: one line per `sessions` entry: the id's first 8 characters in `font-mono`, the date as
    `Nov 26`, the note. Not a link: a candidate's session id names a transcript, not an app row.
  - Proposed change: `edits` → per edit, its path with `~` for the home folder in `font-mono` `fg-tertiary`, then
    the diff (Diff, below); a `stale` draft adds a `warning` Tag `stale draft` beside the first path · `text` → the
    text as markdown · null → `No change drafted yet.` in `fg-tertiary`.
  - Evidence, by `evidence.kind`:
    - `trial`: a `success` Tag `met` or an `error` Tag `not met`, the `line`, and `$<cost_usd to 2 places>` in
      `fg-tertiary`; then the cells grouped by `model`, in the order each model first appears: per model a
      `text-12` semibold `fg-secondary` line naming it, then a grid with the heads `Case`, `Current text`,
      `Proposed text`: per cell the `case` (a neutral Tag `hold` after it when `role == 'hold'`; no Tag for `improve`
      or null), the control bar and the treatment bar, each a bar filled to k/n with `<k> of <n>` after it in tabular
      numerals; an arm that is null draws `no result` in `fg-tertiary` and no bar; `[k, 0]` draws no fill and `0 of 0`. The control fill `fg-tertiary`, the
      treatment fill `status-success`. The model line draws even when one model is present. The bars are layout CSS on the `block-background` track, not the Meter primitive, whose
      tones are status tones only.
    - `grade`: a Tag (`measured` → `Measured`, `success` tone · `abstract` → `Abstract`, neutral · `practice` →
      `Practice, no number`, neutral), then `source` in `fg-tertiary`, then `Watch items are tested after you
      approve them, when the retro drafts the change.` in `fg-tertiary`.
    - `untested`: a box with a dashed `border-strong` edge: `Not tested yet: <reason>`.
    - `notice`: `Committed without review: <reason>` in `fg-tertiary`.
  - How we'll know it worked: `signal`, else `No signal named.` in `fg-tertiary`.
  - If you approve: `on_approve`.
  - `finding`, the session notes, `reason`, `source`, `line`, `signal` and `on_approve` draw as the report gives them
    (contract A; `report.py`'s README § Report): the page adds the fixed labels above and rewrites no report text.
  - A key in `failures` draws an `error` Card above the decision area: `Last apply failed: <error>`.
  - Decision area, over a `border-default` rule: heading `Your decision`; Buttons `Approve`, `Reject`,
    `Keep watching`, each with its control hint (`a`, `x`, `w`), the button of the held decision `primary`, the rest
    `secondary`; then the reason box (an InputFrame, placeholder `Reason (optional, kept so this isn't proposed
    again)`, box hint `i`) and, at the end, `Deciding opens the next finding` in `fg-tertiary`. A notice draws one
    `danger` Button `Revert this change` with the `x` hint (it runs `factory.reject`), primary while `revert` is held,
    then a `secondary` Button `Leave it applied` with the `w` hint (it runs `factory.keep`), primary while `keep` is
    held, the reason box, and `Moving on leaves it applied` in `fg-tertiary` in place of `Deciding opens the next
    finding`. A notice whose `status` is `rejected` (an unattended reject: nothing was committed) draws no Revert
    button, and its `Leave it applied` Button reads `Seen` (same `w` hint, primary while `keep` is held).
- `h`/`l` move the focus; the view also sets a focus target, so `Alt+h`/`Alt+l` move between the two panes, and a
  resize target for the Split.

**Summary** (after the last finding): the walk header with `<n> of <n> decided` in place of the edge prompt and the
`⌃H ‹` half only; the line `<task name>: <a> approved, <r> rejected, <k> kept watching, <s> seen, <v> reverted, <u> undecided`
(`seen` counts `keep` on notices, `kept watching` `keep` on cards)
(zero parts left out); a `secondary` Button `Next task ›` (Enter hint; disabled when no later task has `toDecide`
above 0; its click runs `factory.nextTask`) and the bottom bar.

**Confirm sheet** (`confirm` scope, pushed over the screen it came from): title `Apply <N> decisions?`, the line
`One session carries out every decision below.`, then one group per decision present, in this order and heading:
`Approve · the change is applied and committed`, `Reject · it is not proposed again`, `Keep watching · it stays in
the queue` (cards), `Seen · it stays applied` (notices decided `keep`), `Revert · the commit is reverted`. Each group lists `<factory> · <candidate title>` and the reason in
`fg-tertiary` when set. Buttons: `secondary` `Keep editing` (runs `factory.back`, `n` hint) and `primary`
`Apply <N> decisions` (runs `factory.confirmApply`, ⌘↩ hint).

**Running sheet** (`sheet` scope): title `Applying <N> decisions`; a `ghost` Button `Open session` (runs
`factory.showSession`, `gs` hint) while `apply.sessionRow` is set; one row per `apply.steps` entry: a StatusDot
(`running` pending, `success` done, `error` failed), `<factory> · <title>`, the decision as a neutral Tag, and
`detail` in `fg-tertiary` (a failed step's detail in `status-error`).

**Done sheet**: title `Applied <d> of <N> decisions`; the same rows; the `Open session` Button; a `primary` Button
`Done` (runs `factory.back`).

**Diff.** No diff view exists in the app beyond the markdown renderer's built-in `diff` fence
(`diffFence` in `src/renderer/markdown-it/markdown-it-renderer.ts`, CSS `.md-diff` in
`src/shared/page/markdown.css`). Reuse it: `factory-model.ts` builds the fence text, and the layout draws it with
`kit.markdown(parent, text, 'factory-diff', { liveFences: false })`. The fence text per edit is: each line of `old`
prefixed `-`, then each line of `new` prefixed `+`, in a `diff` fence. An empty `old` or `new` adds no lines. Each
text's one trailing newline is dropped before its lines are prefixed. The fence opens and closes with one more
backtick than the longest backtick run in either text, three at least, since skill and doc edits hold fences.

**Model inputs.** `factory-model.ts` functions take `now` and `homeDir` as arguments (the Scheduled column's today
test, the `~` path); the view passes `services.clock.now()` and the page's home folder.

**Layout contract** (`layouts/layout.d.ts`, Backlog's shape). Parts, each `(parent, input, kit)` unless a pane:
`overview` (pane; slots `rows`, `bottom`), `header`, `attention`, `stats`, `taskRow`, `walk` (pane; slots `list`,
`card`, `bottom`), `walkHeader`, `findingItem`, `card`, `evidence`, `decision` (slot `reasonBox`, placing the app's
one InputFrame), `summary`, `bottomBar`, `confirmSheet`, `applySheet` (running and done, by `input.phase`). The app
sets the click on each `taskRow` and `findingItem` root and toggles `is-cursor`. Kit scopes: overview parts
`factory.overview`; walk parts `factory.walk`; `summary` and its `bottomBar` `factory.summary`; `confirmSheet`
`factory.confirm`; `applySheet` `factory.sheet`. Every input is plain data from `factory-model.ts`: no part reads
the slot.

**Mode.** `api.modes.add({ id: 'main', title: 'Factory', icon: 'tools', place: { group: 2, order: 5 },
showCommand: 'open', … })`. The title bar's detail is the walked task's name in the walk and summary, else
`Week of <D> <Month>`. On each slot value the page calls `mode.setCount(state.unseen || null)`. Main clears `unseen`
when the mode shows; the page runs no command for it. The page sets no place slot.

**Toast.** The page listens to `FactoryChannel`'s `toast` message. For each one it calls
`services.toast(text, tone)`, or, when `offersOpen` is true,
`services.toast(text, tone, {label: 'Open', command: 'factory.open'})`. The batch toast reads
`Today's factory runs are done.` with the Open button (07 sends it). The core draws the button, runs
`factory.open` on its click and dismisses the toast (14).

**Log lines** (through the plugin log, so they read `[factory] …`):
`shown` · `state <status> <n> tasks` (on each value whose status or row count changed) · `selected <task name>` ·
`overview` · `walk <task name> <n> of <m>` (opening a walk) · `finding <n> of <m> <title>` · `list focused` ·
`card focused` · `summary <task name>` · `decided <slug> <decision>` · `undecided <slug>` ·
`approve ignored: <slug> is a notice` · `reject ignored: <slug> has nothing to revert` · `nothing to review on <task name>` · `no next task` · `reason saved <slug>`
· `confirm <N> decisions` · `apply running` · `apply done <d> of <N>` · `no session for <task name>` ·
`no apply session` · `no report for <factory>` · `<command> ignored: Factory is hidden` (a key while the mode is hidden, as Backlog logs).

**Docs.** DESIGN.md § Surfaces' **Factory** entry and the `factory` row of the owners table in
`docs/features/layouts/design.md` are written ahead (plan.md § Docs written ahead). This task edits neither; the doc
re-read (13) checks both against the built page.

## GIVEN / WHEN / THEN

- GIVEN a task with findings [card undecided, card approved, card undecided, undecided notice] WHEN review
  THEN the walk opens on the first; WHEN it is decided THEN the cursor is on the third; WHEN that is decided THEN the
  cursor is on the notice; WHEN `nextFinding` runs THEN `passedNotice` names the notice, main gets `factory.decide`
  with `keep`, and the screen is `summary`.
- GIVEN the cursor on an undecided notice WHEN `back` THEN `passedNotice` is null and the notice stays undecided.
- GIVEN the overview cursor on row 1 WHEN row 3's `Review ›` is clicked THEN the walk opens on row 3's task.
- GIVEN the screen `confirm` from `walk` WHEN `apply.phase` turns `running` THEN the screen is `running`; WHEN it
  turns `done` THEN `done`; WHEN back THEN `overview`.
- GIVEN the cursor on a task that a new slot value drops WHEN `stateChanged` THEN the cursor is on the row at the
  same index, clamped.
- GIVEN a channel `toast` message `{text: "Today's factory runs are done.", tone: 'info', offersOpen: true}` THEN the
  page calls `services.toast` with that text, `'info'` and `{label: 'Open', command: 'factory.open'}`.
- GIVEN a `ran` row whose factory's newest run has the note `report not pushed` THEN its result reads
  `Ran 11:17 · report not pushed` with a `warning` dot.

## Tests

- `factory-state.test.ts`: `describe('factoryReducer')`, one `it.each` table per rule: the review opening finding;
  `review` with and without a `taskId`; the advance after `decided` (rows: next undecided card after, an undecided
  notice after, a decided notice between, none after → summary, a decision on a notice); `noticePassed` records `keep`
  and leaves the cursor; a second `decided` with the same decision before any `stateChanged` reads the local
  decision; `back` from each screen; `nextFinding`/`prevFinding` at each end; the apply phase transitions (each
  screen × phase, `confirm` → `done` directly, the first value `running` starting on `running`, `openConfirm` during
  `running` and `done`); `stateChanged` cursor keeping (same id kept, id gone → same index clamped, no rows → null,
  walked finding gone → first finding, walked task gone → overview); `openConfirm` with 0 decisions; `reasonClosed`
  (text, empty, null); `passedNotice` per action (each moving action off an undecided notice → its key; off a
  decided notice, off a card, `back`, `stateChanged` → null). Build each `FactoryState` with one builder and vary one field per row.
- `factory-model.test.ts`: the result text and dot table above, row by row; the attention items (proposal count and
  its singular, blockers, paused, missed, empty → no box); the mini-list mark per state (every mark above); the
  summary line with zero parts left out; the confirm groups' order and membership; the trial cells grouped by model in first-seen order, a null arm as no
  bar, a null role as no Tag; the bottom bar text and the Apply
  label for 0, 1 and 2; the diff fence text for one edit with multi-line `old` and `new`, an empty `old`, two edits,
  a text holding a ``` fence (a four-backtick fence) and a trailing newline (no empty last line); the week header from
  `2026-11-30`; the Scheduled column today (`09:00`) and another day (`Thu 08:00`) against an injected `now`; a path
  under `homeDir` as `~/…`; a session date as `Nov 26`; a `[k, 0]` bar; a kind in words (`skill-fix` → `Skill fix`).
- `factory-view.test.ts`, Backlog's `backlog-view.test.ts` fake-services pattern: Decide (`x` on a notice decides
  `revert`, `x` on a `rejected` notice logs and runs nothing, `a` on a notice ignored, the same decision undecides,
  the reason from the draft, then the saved reason, then null, `boxAccept` re-decides with the same decision);
  passing a notice runs main `factory.decide` with `keep` then moves once; the channel toast calls `services.toast`
  with the Open action; a key while the mode is hidden logs `<command> ignored: Factory is hidden`.
- `read-layout.test.ts`: Backlog's table (no default export, a key that is no part, a part that is not a function,
  one part).
- Copy and styling earn no test (`wigley:writing-tests` § What earns neither): the final check task 12 sees them.

## Done when

`npm run typecheck`, `npm run lint` (the style check included) and the four test files pass. The page part is not
registered yet: 09 adds it to `src/plugins/page.ts`.

Commit: one commit for the group.

## Proof

Commit app 7617b8a6, 0696e51b, format d26d5c6d · proof: diff read: manifest page commands and scopes, factory-state reducer, model, view, page start, layout kit and read-layout, default layout; typecheck passes after 0696e51b · concerns: openConfirm stays on the done sheet until main resets apply; no empty state for unbound/loading
