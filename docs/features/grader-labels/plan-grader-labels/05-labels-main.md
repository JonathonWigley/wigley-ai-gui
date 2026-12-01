# 05 — Labels main: doc-trial seam, state and watch

Status: done
Type: Task
Rung: deep · crosses async runs, a file watch, a generation counter and serial writes over a process seam
Wave: 2 · Depends on: 04
Plan: [plan.md](plan.md)

Files (app):
- create `src/plugins/labels/contract.ts`
- modify `src/plugins/labels/manifest.ts`
- create `src/plugins/labels/main/doc-trial-cli.ts`
- test `src/plugins/labels/main/doc-trial-cli.test.ts`
- create `src/plugins/labels/main/labels-main.ts`
- test `src/plugins/labels/main/labels-main.test.ts`
- create `src/plugins/labels/main/start.ts`
- test `src/plugins/labels/main/start.test.ts`
- modify `src/plugins/main.ts`

Consumes:
- `LabelsContribution` in `src/contracts/contributions.ts` ← 04
- `labelsReader` in `src/plugins/labels/main/labels-reader.ts` ← 04
- `labelsManifest` in `src/plugins/labels/manifest.ts` ← 04
- In the tree: `ProcessRunner` and `ProcessResult` (`src/contracts/processes.ts`), `Files` (`src/contracts/files.ts`),
  `Timers` (`src/contracts/ambient.ts`), `PluginLog` (`src/contracts/log.ts`), `errorText`
  (`src/shared/error-text.ts`), `createSerialQueue` (`src/shared/serial-queue.ts`), `isJsonObject`
  (`src/shared/json.ts`), `contributionsMainKey`, `pickStrategy`, `pickProblemText` (`src/plugins/contributions/contract.ts`),
  `FakeProcesses` (`src/shared/fake-processes.ts`), `fakeTimers` (`src/shared/fake-timers.test-support.ts`),
  `startMainPart`, `fakeDependency`, `deferred` (`src/shared/plugin-part-harness.test-support.ts`)

Produces:
- In `src/plugins/labels/contract.ts`, the names in plan.md § File Structure, with the two type fixes under
  Decisions:
  ```ts
  export type LabelValue = 'yes' | 'no' | 'na';
  export interface LabelCounts { yes: number; no: number; na: number }
  export interface LabelsCriterion { id: string; pool: { test: number; dev: number };
    labels: { test: LabelCounts; dev: LabelCounts }; stale: number; dropped: number;
    calibration: { decisive: boolean; judgeModel: string; at: string } | null }
  export interface LabelsExampleRow { id: string; private: boolean; split: 'test' | 'dev';
    label: LabelValue | null; stale: boolean; dropped: string | null; task: string }
  export interface LabelsExampleView { criterion: { id: string; body: string };
    example: { id: string; private: boolean; split: 'test' | 'dev'; dropped: string | null; task: string };
    text: string; label: { value: LabelValue; note: string; at: string; stale: boolean } | null }
  export interface LabelsState { status: 'unbound' | 'loading' | 'ready' | 'refused';
    problem: string | null; need: number; criteria: LabelsCriterion[] }
  export const labelsStateSlot: SlotKey<LabelsState, 'main', 'labels'>;  // { id: 'labels.state', process: 'main', kind: 'value' }
  export type LabelsWriteResult = { ok: true } | { ok: false; problem: string };
  export interface LabelsChannel extends ChannelShape {
    invoke: {
      examples(criterion: string): Promise<LabelsExampleRow[]>;
      show(criterion: string, example: string): Promise<LabelsExampleView>;
      answer(criterion: string, example: string, value: LabelValue, note: string): Promise<LabelsWriteResult>;
      undo(): Promise<LabelsWriteResult & { criterion: string | null; example: string | null }>;
      drop(example: string, reason: string): Promise<LabelsWriteResult>;
      undrop(example: string): Promise<LabelsWriteResult>;
    };
    messages: { changed: Record<string, never> };
  }
  // Decision 8's distance: max(0, need − labels.test.yes) + max(0, need − labels.test.no). Pure; the one home of
  // the order rule. Main sorts by it; 06 reads it only for the "<n> to go" text.
  export function distanceToCalibrate(criterion: LabelsCriterion, need: number): number;
  ```
- In `src/plugins/labels/main/doc-trial-cli.ts`, exactly as plan.md names them:
  ```ts
  export interface DocTrialCli {
    criteria(signal?: AbortSignal): Promise<{ watch: string[]; need: number; criteria: LabelsCriterion[] }>;
    examples(criterion: string): Promise<LabelsExampleRow[]>;
    show(criterion: string, example: string): Promise<LabelsExampleView>;
    label(criterion: string, example: string, value: LabelValue | 'undo', note: string): Promise<void>;
    setDropped(example: string, reason: string | null): Promise<void>;
  }
  export class DocTrialRefusal extends Error {}
  export interface DocTrialCliDeps { processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>; files: Pick<Files, 'stat'> }
  export function docTrialCli(deps: DocTrialCliDeps, script: string): DocTrialCli;
  ```
- In `src/plugins/labels/main/labels-main.ts`:
  ```ts
  export type LabelsBinding = { script: string } | { problem: string };
  export interface LabelsMainDeps {
    binding(): LabelsBinding;
    cliFor(script: string): DocTrialCli;
    files: Pick<Files, 'stat' | 'watch'>;
    timers: Timers;
    log: PluginLog;
    publish(state: LabelsState): void;
    sendChanged(): void;
  }
  export interface LabelsMain {
    rebind(): void;
    reload(): void;
    refresh(): void;
    handlers: LabelsChannel['invoke'];
    dispose(): void;
  }
  export const WATCH_DEBOUNCE_MS = 2000;
  export function createLabelsMain(deps: LabelsMainDeps): LabelsMain;
  ```
- In `src/plugins/labels/main/start.ts`: `export const labelsMainPart: MainPart<typeof labelsManifest>`, with two local
  functions that task 07 edits: `currentBinding(): LabelsBinding` and `cliFor(script: string): DocTrialCli`.
- In `src/plugins/labels/manifest.ts`: the `layout: 'default'` setting and the `refresh` command (Decisions).

Decisions:

**Contract.** The names are plan.md's. Two types differ from plan.md's sketch, because `src/contracts/plugin.ts`
forces them:
- `ChannelShape` is `{ invoke; messages }`, so the message half is `messages: { changed: … }`, not `send:`.
  `MainChannel.send` and `PageChannel.on` key on `messages`.
- `MainChannel.handle` takes a handler typed exactly as `Ch['invoke'][K]`, so each invoke returns a `Promise`. The
  page's calls do not change, since `PageChannel.invoke` already awaits.
The contract file's header comment says that the slot holds counts only and why (Decision 11). Task 06 adds
`LabelsPlace` and `labelsPlaceSlot` to this file later.

`distanceToCalibrate` lives in `contract.ts` because it is the one rule both parts read: `scripts/layer-rules.mts`
lets `main/` and `page/` each import their own plugin's `contract.ts`, and neither may import the other. The
contract layer may import only `src/contracts` and its dependencies' contracts, so the function imports nothing
beyond the types in its own file.

**Manifest** (modify 04's). Add:
- `settings.layout: 'default'`, `settingControls.layout: 'layout'`, `settingInfo.layout`: label `Layout`,
  description `The Labels layout: a folder name in labels' layouts folder, or default.`
- `commands.refresh: { label: 'read the labels again', group: 'list', runsIn: 'main' }`. This is the only main
  command (Decision 12): any session can run a command through `run_command`, so the writes are channel invokes that
  only the page calls. `refresh` takes no argument and writes nothing.
- Update the header comment to name `layout` and `refresh`. Task 06 adds the page commands and scopes.

**`doc-trial-cli.ts`: the only spawn of doc-trial** (Decision 13). It copies the shape of
`src/plugins/builds-teamcity/main/teamcity-cli.ts`.
- It runs the script with Python, as `unity-pool/main/pool-cli.ts` `runPoolCommand` and `findScript` do
  (`CliDeps`: the runner, `files.stat` and the script path; Decision 14). `script` arrives with `~` already
  expanded. On each call it first resolves Python with `processes.resolveProgram('python')`, which gives a program
  and its own leading `args`. No Python rejects with `new Error(programNotFoundMessage('python'))`
  (`src/shared/program-lookup.ts`). It then checks `files.stat(script)`. No file rejects with
  `new Error('No doc-trial script at <script>')`. A `stat` that rejects rejects with
  `new Error('doc-trial script could not be checked at <script>')`, with no error text appended (pool-cli appends
  `errorText`; Labels keeps every rejection a fixed text, per Privacy below). All three run nothing. Otherwise it runs
  `processes.run(<program>, [...<its args>, '-X', 'utf8', script, ...docTrialArgs], { timeoutMs, signal })`, with no
  shell and no `cwd`. Main takes either rejection as any failed run (below): `status: 'refused'` with the text as
  the problem line. The table below lists `docTrialArgs`.
- The args and timeouts per call. The JSON flag is last, as written:

  | Call | Verb | Args | Timeout |
  |---|---|---|---|
  | `criteria(signal)` | `labels criteria` | `labels criteria --json` | 60 s, and `signal` |
  | `examples(c)` | `labels examples` | `labels examples <c> --json` | 60 s |
  | `show(c, e)` | `labels show` | `labels show <c> <e> --json` | 30 s |
  | `label(c, e, v, note)` | `label` | `label <c> <e> <v> --json`, with the one arg `--note=<note>` after `<v>` only when `note !== ''` | 30 s |
  | `label(c, e, 'undo', _)` | `label` | `label <c> <e> --undo --json` (the note is ignored) | 30 s |
  | `setDropped(e, reason)` | `example drop` | `example drop <e> --reason=<reason>` (one arg) | 30 s |
  | `setDropped(e, null)` | `example undrop` | `example undrop <e>` | 30 s |

  Keep the four timeouts as private named constants. Name the verb by the second column, never by `args.slice`,
  because `label`'s second arg is a criterion id.
  The note and the reason go glued to their flag (`--note=<text>`, `--reason=<text>`): argparse reads a separate
  value that starts with `-` as an option and refuses it, so `--note -1 early` would exit 4. Task 01 tests that
  doc-trial stores a glued value verbatim.
- Outcomes, in this order (Decision 16):
  1. A run that cannot start, or a run its signal stopped, rejects with the runner's own error, unchanged.
  2. `timedOut` → `new Error('doc-trial <verb> timed out')`.
  3. Exit 4 → `new DocTrialRefusal(<last non-empty stderr line>)`, or `doc-trial <verb> refused` when stderr has no
     such line.
  4. Any other non-zero exit → `new Error('doc-trial <verb> exited <code>')`. Stderr is not appended: a Python
     traceback can quote record text, and Electron logs a handler's rejection (privacy, below).
  5. `example drop` and `example undrop` resolve on exit 0 and read no stdout.
  6. Every other call parses stdout. A parse failure, or a value that is not an object, →
     `new Error('doc-trial <verb> printed no JSON')`. Never pass on `JSON.parse`'s own message: V8 quotes a slice of
     the input in it.
  7. A `schema` other than the expected one → `doc-trial <verb> printed schema <schema>, not <expected>`.
     `<schema>` is the value when it is a string, else `none`.
  8. A field missing or of the wrong type → `doc-trial <verb> printed a reply missing <path>`, where `<path>` is the
     first bad field's path, as `report-run.ts` on the factory-tab branch writes it: `criteria[2].labels.test.na`,
     `examples[0].split`, `label.value`. The text names the path only, never the value.
- The schema strings, as private constants: `doc-trial.labels.criteria/1`, `doc-trial.labels.examples/1`,
  `doc-trial.labels.show/1`, `doc-trial.labels.written/1`.
- The checks per reply, against plan.md § JSON contract:
  - criteria: `watch` is a string array, `need` is a number, and `criteria` is an array. Each criterion has `id`
    (string), `pool.test` and `pool.dev` (numbers), `labels.test` and `labels.dev`, each with `yes`, `no` and `na`
    (numbers), `stale` and `dropped` (numbers), and `calibration`, which is `null` or has `decisive` (boolean),
    `judge_model` (string) and `at` (string).
  - examples: `criterion` (string) and `examples` (array). Each row has `id` (string), `private` (boolean), `split`
    (`test` or `dev`), `label` (`yes`, `no`, `na` or `null`), `stale` (boolean), `dropped` (string or `null`) and
    `task` (string).
  - show: `criterion.id` and `criterion.body` (strings); `example` with `id`, `private`, `split`, `dropped` and
    `task` as in a row; `text` (string); `label`, which is `null` or has `value` (`yes`, `no` or `na`), `note`
    (string), `at` (string) and `stale` (boolean).
  - written: `example` (string), `label` (`yes`, `no`, `na` or `null`) and `split` (`test` or `dev`). `label`
    resolves `void` once the check passes.
- Each value is built field by field from the checked fields, never by a cast of the parsed object. A field that
  doc-trial adds later then never reaches the slot or the page. `calibration.judge_model` becomes `judgeModel`.
- `lastNonEmptyLine` is a private function in this file, as in `teamcity-cli.ts` on main. (The factory-tab branch moves
  such a helper to `src/shared/error-text.ts`. The branch that merges second can fold this one in.)
- `DocTrialRefusal` sets `name = 'DocTrialRefusal'`.

**`labels-main.ts`: state, runs, watch, undo and handlers.** It is a plain module over `LabelsMainDeps`, so its tests
drive a fake `DocTrialCli` (Decision 13). Its shape copies `factory/main/start.ts` on the factory-tab branch
(`git -C ~/Documents/.worktrees/wigley-ai-gui-factory-tab show HEAD:src/plugins/factory/main/start.ts`, its
`raiseGeneration`, `requestRun`, `changeSeen`, `watchReport` and `startRun`). Read that branch with `git show` only.
- **Creation.** It publishes `{ status: 'loading', problem: null, need: 0, criteria: [] }` and runs nothing.
- **`rebind()`.** It reads `deps.binding()`. When its JSON equals the last binding taken, it does nothing. Otherwise
  it starts over with it.
- **`reload()`.** It always starts over with `deps.binding()`. Task 07's demo hold calls it.
- **Starting over.** In this order:
  1. Raise the generation, abort the run in flight, and clear `runsAgain`.
  2. Dispose every watch, clear the debounce timer, and empty the undo stack.
  3. Set `criteria` to `[]` and `need` to 0.
  4. For `{ problem }`: drop the cli, publish `{ status: 'unbound', problem, need: 0, criteria: [] }`, and log
     `unbound`.
  5. For `{ script }`: set the cli to `deps.cliFor(script)`, publish `status: 'loading'` with `problem: null`, and
     request a run.
- **Runs are serial.** A request while a run is in flight sets `runsAgain`. The run starts once more after it ends.
  Each run takes the current generation and a new `AbortController`, and passes its signal to `criteria`. A run that
  ends under an older generation, or after `dispose`, changes nothing.
- **A run that succeeds.**
  1. It sets `status: 'ready'`, `problem: null`, and `need` from the reply.
  2. It sets `criteria` in Decision 8's order: by `distanceToCalibrate(criterion, need)` (`contract.ts`), closest
     first, then by `id`. Use the reply's `need`, not a literal 30. The slot carries this order, and the page draws
     it as it comes; no other module sorts criteria.
  3. It publishes, logs `loaded <n> criteria`, sets the watch from the reply's `watch`, and calls `deps.sendChanged()`.
- **A run that fails** (any rejection that is not this run's own abort).
  1. It sets `status: 'refused'` and `problem: errorText(error)`.
  2. It keeps `need` and `criteria` from the last ready run of this binding.
  3. It publishes and logs `refused: <problem>`. It sends no `changed`.
  Decision 16 calls an exit-4 problem a refusal. Another exit, a timeout, bad JSON and a run that cannot start all
  take the same status, each with its own problem text. `LabelsState` has no other failure status.
- **The watch** (Decision 2). After each ready run:
  1. Take the reply's `watch`, deduplicated and sorted, and `deps.files.stat` each path.
  2. Keep each path that is a folder. Log `not watched (missing): <path>` for each other path. A `stat` that rejects
     logs `not watched (error): <path>` and counts the path as missing. `files.watch` creates a missing folder, so
     it is never called on one.
  3. When the run's generation is no longer current, stop.
  4. When the sorted list of kept folders equals the watched list, keep the watches as they are.
  5. Otherwise dispose the old watches and call `deps.files.watch(path, changeSeen, { recursive: true, onMissed:
     changeSeen, onError: () => watchFailed(path) })` for each kept folder. A `watch` that throws logs
     `watch failed: <path>: <error>` and skips that folder.
  `changeSeen` clears the debounce timer and sets a new one for `WATCH_DEBOUNCE_MS`. The timer requests a run.
  `watchFailed` logs `watch failed: <path>`, forgets the watched list (so the next ready run subscribes again), and
  requests a run. These log lines name folders only, never record text.
  6. Record whether the watch is **whole**: every folder of the reply's `watch` is watched now (none missing, none
     whose `stat` or `watch` failed). A binding change, `dispose` and `watchFailed` set it to not whole. The writes
     read it (below).
- **`refresh()`.** It requests a run. While unbound it does nothing.
- **Handlers.** Each one acts on the current cli.
  - `examples(criterion)` and `show(criterion, example)`. They return the cli's promise. While unbound, they reject
    with `new Error(<the unbound problem>)`. A cli rejection passes through unchanged. Its text is one of the fixed
    texts above, or doc-trial's refusal line.
  - Writes go through one `createSerialQueue()`, so two quick answers never run doc-trial at once, and `undo` sees
    the stack after every earlier write.
  - **Generation guard.** Each write handler captures the generation and the cli when it is called, before it
    queues. When the queue reaches it and the generation has moved on (a `rebind`, `reload` or `dispose` since), it
    runs nothing and resolves `{ ok: false, problem: 'Labels changed: read them again' }` (`undo` adds
    `criterion: null, example: null`). A write that settles under a newer generation pushes, pops and sends nothing,
    and resolves the same problem.
  - **After a successful write** (the shared tail of `answer`, `undo`, `drop` and `undrop`): call
    `deps.sendChanged()`. Then, when the watch is whole (step 6 above), request no criteria run: doc-trial's write
    touches a watched folder, and the watch's debounced run refreshes the counts, so one answer costs one
    `labels criteria` run, not two. When the watch is not whole, request a run at once.
  - `answer(criterion, example, value, note)`. It calls `cli.label(criterion, example, value, note)`. On success it
    pushes `{ criterion, example }` onto the undo stack, runs the shared tail and resolves `{ ok: true }`. A failure
    resolves `{ ok: false, problem: errorText(error) }`. It pushes nothing and sends nothing.
  - `undo()` (Decision 9). With an empty stack it resolves
    `{ ok: false, problem: 'Nothing to undo', criterion: null, example: null }` and runs nothing. Otherwise it calls
    `cli.label(top.criterion, top.example, 'undo', '')`. On success it pops the entry, runs the shared tail and
    resolves `{ ok: true, criterion, example }`. On failure it resolves `{ ok: false, problem, criterion, example }`:
    - a `DocTrialRefusal` (doc-trial has nothing to pop for that example, so a retry would refuse again) drops the
      entry from the stack
    - any other failure (a timeout, an exit code, no JSON, a run that cannot start) leaves the entry, so the next
      `undo` retries it
  - `drop(example, reason)` (Decision 4). A reason that is empty after `trim()` resolves
    `{ ok: false, problem: 'A drop needs a reason' }` and runs nothing. Otherwise it calls
    `cli.setDropped(example, reason.trim())`. Success and failure work as in `answer`, without the stack.
  - `undrop(example)` calls `cli.setDropped(example, null)`, and works as `drop` does.
  - While unbound, every write resolves `{ ok: false, problem: <the unbound problem> }`. `undo` adds
    `criterion: null, example: null`.
  - Undo covers answers only. A drop is undone by undrop (Decision 9).
- **`dispose()`.** It raises the generation, aborts the run in flight, disposes the watches and clears the debounce
  timer. Later results and handler calls publish and send nothing.
- **Kept criteria are this binding's only.** Starting over sets `criteria` to `[]` (step 3), so a refusal after a
  rebind publishes `criteria: []`, never the last binding's list.

**`start.ts`: the wiring.** It copies the order in `src/plugins/live-view/main/start.ts` and the binding read of
`src/plugins/backlog/main/start.ts` (`currentBinding`, near line 954).
- `contributions.registerFeature('labels', labelsReader)`. Keep the registration and dispose it on stop.
- `api.state.publish(labelsStateSlot)` supplies `deps.publish`. `channel.send('changed', {})` supplies
  `deps.sendChanged`.
- `currentBinding()`. Pick with `pickStrategy(contributions.strategies<LabelsContribution>('labels'),
  api.settings().strategy)`. A pick gives `{ script: pick.strategy.value.script }`. Any other result gives
  `{ problem: pickProblemText(labelsReader.label, pick) ?? '' }`. Task 07 adds the fixture branch for runs that are
  not live here.
- `cliFor(script)` returns `docTrialCli({ processes: services.processes, files: services.files }, services.paths.expandTilde(script, services.homeDir))`.
  A self-test's temp home then holds the fixture script. Task 07 swaps the cli here for its demo hold.
- `rebind` runs on `contributions.onChanged('labels', …)` and on `api.onSettingsChanged(…)`, but only after
  `contributions.ready` resolves. Before then, `strategies` returns `[]` and would publish a false `unbound`. When
  `ready` resolves, it sets the ready flag and calls `rebind()`, unless the part has stopped.
- `channel.handle` for each of the six invokes, each passing to `main.handlers`.
- `commands: { refresh: () => main.refresh() }`.
- `dispose` calls `main.dispose()` and disposes the reader registration and the `onChanged` and settings listeners.
- Register `labelsMainPart` in `src/plugins/main.ts` `mainParts`, directly after `backlogMainPart`.
- The header comment of `labelsMainPart` describes what it does in the voice of its siblings. It names the slot, the
  channel, the watch, the undo stack, and the rule that no example text reaches a slot, a log or plugin data.

**Privacy (Decision 11), as settled here.**
- `ProcessRunner.run` (`src/main/processes/node-processes.ts`, `runProgram` and `collectToEnd`) keeps stdout and
  stderr in memory and logs neither the output nor the args. The plugin's view of it (`abortableProcesses` in
  `src/shared/plugin-service-views.ts`) only adds the stop on dispose. So the plugin needs no extra measure for the
  run itself.
- A rejected channel handler is logged by Electron's `ipcMain.handle`. That is why every error text above is fixed
  text, or doc-trial's one refusal line. That is also why stderr is not appended to an exit code, and why
  `JSON.parse`'s message is dropped.
- Main writes no plugin data. Its log lines are `unbound`, `loaded <n> criteria`, `refused: <problem>`,
  `not watched (missing): <path>`, `not watched (error): <path>` and `watch failed: <path>…`. Write failures are not logged. They reach the page's
  toast as `problem`.

**Demo.** This task sets no `demoSkip` and writes no demo step. Task 07 adds the demo step, the self-test fixture
binding and the demo hold, through `currentBinding`, `cliFor` and `main.reload()`.

GIVEN a bound strategy WHEN contributions are ready THEN `labels.state` goes `loading` → `ready`, with the criteria in
Decision 8's order, and the page hears `changed` once
GIVEN a criteria read in flight WHEN the binding changes THEN that read is aborted and its result changes nothing
GIVEN a ready read whose `watch` names two folders WHEN a file under one changes twice within 2 s THEN one criteria
read runs, 2 s after the last change
GIVEN two answers this sitting WHEN `undo` runs twice THEN doc-trial gets `--undo` for the second answer, then the
first, and each resolves with that answer's criterion and example
GIVEN every watch folder live WHEN an answer succeeds THEN the page hears `changed` at once and one criteria read runs,
after the watch's debounce
GIVEN an answer queued behind another write WHEN the binding changes before it runs THEN it runs nothing and resolves
`Labels changed: read them again`
GIVEN doc-trial exits 4 with `example e9 not found` on stderr WHEN `show` runs THEN it rejects with that line as a
`DocTrialRefusal`
GIVEN doc-trial exits 1 with a traceback on stderr WHEN any call runs THEN its error reads `doc-trial <verb> exited 1`
and holds no stderr text

Tests:
- `src/plugins/labels/main/doc-trial-cli.test.ts`, over `FakeProcesses` (as `teamcity-cli.test.ts` uses it):
  - `it.each` **args**: one row per line of the args table above, with `label` as two named rows, `label with a
    note` (note `checked`, args end `yes --note=checked --json`) and `label with no note` (note `''`, no `--note`
    arg), plus a row with note `-1 early` (one arg `--note=-1 early`) and a drop row with reason `- dup` (one arg
    `--reason=- dup`). Script `resolveProgram('python')` to a program with leading args, a stat that finds the
    script, and a valid reply, and assert the one recorded run's program and args: the Python args, then
    `-X utf8`, the script path, then the table's args. The args are a protocol that doc-trial parses, so they are
    pinned in full. Breaks caught: a `--note ''` sent, a value split from its flag (a leading `-` then reads as an
    option), a `--json` dropped, `--undo` with a value, drop and undrop swapped.
  - `it.each` **outcomes**, each row a call, a scripted result and the expected rejection (class and message):
    - `show`, exit 4, stderr `warn\nexample e9 not found\n` → `DocTrialRefusal`, `example e9 not found`
    - `show`, exit 4, empty stderr → `DocTrialRefusal`, `doc-trial labels show refused`
    - `setDropped('e1', 'dup')`, exit 4, stderr `no such example` → `DocTrialRefusal`, `no such example`
    - `show`, exit 1, stderr `Traceback\nValueError: secret task text` → `Error`, `doc-trial labels show exited 1`;
      also assert the message does not contain `secret`
    - `criteria`, `timedOut: true` → `doc-trial labels criteria timed out`
    - `criteria`, `resolveProgram('python')` finds nothing → `Error` with `programNotFoundMessage('python')`; no run recorded
    - `criteria`, `files.stat` finds no file → `Error`, `No doc-trial script at <script>`; no run recorded
    - `criteria`, `files.stat` rejects `EACCES secret` → `Error`, `doc-trial script could not be checked at <script>`;
      no run recorded; the message does not contain `EACCES`
    - `show`, stdout `not json {"task": "secret"}` → `doc-trial labels show printed no JSON`; also assert no `secret`
    - `examples`, stdout `[]` → `doc-trial labels examples printed no JSON`
    - `show`, schema `doc-trial.labels.show/2` → `doc-trial labels show printed schema doc-trial.labels.show/2, not doc-trial.labels.show/1`
    - `label`, a reply with no `schema` → `doc-trial label printed schema none, not doc-trial.labels.written/1`
    - `examples`, a row with `split: 'train'` → `doc-trial labels examples printed a reply missing examples[0].split`
    - `criteria`, a criterion with `labels.dev.na` a string → `… printed a reply missing criteria[0].labels.dev.na`
    - `show`, `label.value: 'maybe'` → `doc-trial labels show printed a reply missing label.value`
    - a runner rejection `Could not run /x/python: ENOENT` → that message unchanged
  - `it.each` **mapping**: a valid criteria reply with `judge_model` and an extra field on a criterion, and a valid
    examples reply with an extra field on a row. Assert the whole value with `toEqual`: `judgeModel` set, and no
    extra field. Break caught: a cast that passes unknown fields (for example a transcript) through to the slot.
- `src/plugins/labels/main/labels-main.test.ts`, over a hand-written fake `DocTrialCli` whose calls return
  `deferred()` promises the test settles, `fakeTimers()`, a fake `files` that records `watch` calls with their
  callbacks and disposals, and recorders for `publish`, `sendChanged` and `log`:
  - **status flow**, `it.each` over bindings and the first read's outcome → the published states in order:
    - `{ problem: 'No installed plugin binds Labels.' }` → `loading`, then `unbound` with that problem; no cli made;
      log `unbound`
    - bound, read resolves → `loading`, then `ready`; log `loaded 2 criteria`; one `changed`
    - bound, read rejects `DocTrialRefusal('suite missing')` → `loading`, then `refused` with `suite missing`; no
      `changed`
  - **a failed re-read keeps the criteria**: ready with two criteria, then `refresh`, then a rejection → `refused`,
    the same two criteria, the same `need`
  - **criteria order**, `it.each` of criteria and `need` → ids in published order. Rows: test 29 yes and 30 no
    (distance 1) before 0 and 0 (60); a nearer criterion with a later id first; a tie broken by id; counts past
    `need` clamp to 0; a `need` other than 30 (`need: 5`). Break caught: `need` ignored, a missing `max(0, …)`, dev
    counts used for test counts. This table is the one test of the order rule; 06 does not repeat it.
  - **`distanceToCalibrate`**, a small `it.each` in the same file over the contract function: 29/30 at need 30 → 1,
    0/0 → 60, 40/40 → 0, 3/1 at need 5 → 6.
  - **stale runs**: a read in flight, then `rebind()` to another script, then the first read resolves → no state
    from it is published, and its signal is aborted. Also: `rebind()` with an equal binding starts no run, and
    `reload()` with an equal binding starts one.
  - **serial runs**: two `refresh()` calls during a read → exactly one more `criteria` call, made after the first
    one settles.
  - **watch**: a reply with `watch` `['/b', '/a', '/b', '/gone']` (`/gone` stats as missing) → `watch` called for
    `/a` and `/b` once each with `recursive: true`, and log `not watched (missing): /gone`. Then, on one timeline:
    - two changes 1 s apart → no read before `WATCH_DEBOUNCE_MS` after the last change, one read at it
    - `onMissed` → one read after the debounce
    - a re-read with the same `watch` → no new `watch` call
    - a re-read with `['/c']` → both old watches disposed, `/c` watched
    - `onError` → log `watch failed: /c` and one read at once; the next ready read subscribes to `/c` again
  - **watch errors**: a `stat` that rejects for `/x` → log `not watched (error): /x`, no `watch` call for it; a
    `files.watch` that throws for `/a` → log `watch failed: /a: <error>`, and `/b` still watched
  - **answer and undo**: answers A then B → `label` calls in order; `changed` after each. Then `undo` →
    `label(B…, 'undo', '')` and `{ ok: true, criterion: B.c, example: B.e }`; `undo` → A; `undo` →
    `Nothing to undo` with no cli call. `rebind()` to another script empties the stack.
  - **failed undo**, `it.each`: the undo `label` rejects with `DocTrialRefusal('nothing to undo for e1')` → resolves
    `{ ok: false, problem: 'nothing to undo for e1', criterion, example }` and the next `undo` moves to the entry
    below; it rejects with `Error('doc-trial label timed out')` → the same shape, and the next `undo` retries the
    same entry
  - **a write's criteria run**, `it.each`: an answer with every watch folder live → `changed` sent, no `criteria`
    call until the debounce timer fires after the watch's change; an answer with one watch folder missing (stat
    null) → `changed` sent and one `criteria` call at once
  - **generation guard**: an `answer` queued behind a pending write, then `rebind()`, then the first write settles →
    the second runs no `label` call and resolves `Labels changed: read them again`; an `answer` whose `label`
    settles after a `rebind()` → nothing pushed (a following `undo` resolves `Nothing to undo`) and no `changed`
  - **drop and undrop failures**: `setDropped` rejecting `DocTrialRefusal('no such example')` → `drop` and `undrop`
    each resolve `{ ok: false, problem: 'no such example' }`, no `changed`
  - **refresh while unbound**: `refresh()` under `{ problem }` → no `criteria` call
  - **rebind to a problem after ready**: ready with watches and a debounce timer set, then `rebind()` to
    `{ problem }` → every watch disposed, the timer cleared (no read when it would have fired), `unbound` published
    with `criteria: []`
  - **refusal after a rebind**: ready with two criteria, `rebind()` to another script, its read rejects →
    `refused` with `criteria: []`
  - **write failures**: `answer` whose `label` rejects with `DocTrialRefusal('example dropped')` →
    `{ ok: false, problem: 'example dropped' }`, no `changed`, no stack entry.
  - **writes run one at a time**: two `answer` calls made back to back → the second `label` call starts only after
    the first one's deferred settles.
  - **drop**, `it.each`: reason `'  '` → `A drop needs a reason` with no cli call; reason `' dup '` →
    `setDropped(e, 'dup')`; `undrop` → `setDropped(e, null)`.
  - **unbound handlers**: `examples` rejects with the problem; `answer`, `drop`, `undrop` resolve `ok: false` with
    it; `undo` resolves with it and nulls.
  - **dispose**: a read in flight resolves after `dispose()` → nothing published; every watch disposed; the debounce
    timer cleared.
- `src/plugins/labels/main/start.test.ts`, over `startMainPart` with `fakeDependency(contributionsMainKey, …)`, as
  `src/plugins/live-view/main/start.test.ts` does. One test of the hook-up: it registers `labels` with
  `labelsReader`; with no strategies, once `ready` resolves, `labels.state` reads `unbound` with
  `No installed plugin binds Labels.`; and a strategy change heard through `onChanged` before `ready` publishes
  nothing. The rules stay in `labels-main.test.ts`.

Done when: `npm test -- src/plugins/labels/main/doc-trial-cli.test.ts src/plugins/labels/main/labels-main.test.ts src/plugins/labels/main/start.test.ts src/plugins/labels/main/labels-reader.test.ts`
passes, `npm run typecheck` passes, `npm run lint` passes (its boundary check confirms that no `src/` file names a
doc-trial path, `~/wigley-agents` or `wigley:`)
Commit:    one commit for the group

## Proof

Commit 3066701b · proof: diff read: every Produces present (contract.ts names and distanceToCalibrate, DocTrialCli/DocTrialRefusal/docTrialCli, LabelsBinding/LabelsMainDeps/LabelsMain/WATCH_DEBOUNCE_MS/createLabelsMain, labelsMainPart, layout setting and refresh command); oxfmt applied to src/plugins/labels (editor tooling); typecheck clean; lint clean on the group's files · concerns: main registers no layouts yet (06 adds api.layouts.register in main/start.ts); demo selftest fails until 07's demo step; AGENTS.md labels/ line says main reads criteria after each write, but it reads at once only when the watch is not whole
