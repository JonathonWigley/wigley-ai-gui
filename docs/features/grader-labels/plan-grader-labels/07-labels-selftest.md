# 07 — Labels demo, self-test and drive

Status: not started
Type: Batch
Rung: hard · crosses main and page through the binding and the demo hold, and writes a fake doc-trial that must speak 05's JSON contract exactly
Wave: 4 · Depends on: 05, 06
Plan: [plan.md](plan.md)

Files (app):
- modify `src/plugins/labels/main/start.ts` (the fixture branch in `currentBinding`, the demo hold in `cliFor`, the fixture write at start, the self-test script hand-over, the demo step, the drive action)
- modify `src/plugins/labels/page/start.ts` (call `registerDemoSteps`)
- create `src/plugins/labels/main/selftest-fixture.ts`
- create `src/plugins/labels/main/selftest-script.ts`
- create `src/plugins/labels/main/demo-steps.ts`
- create `src/plugins/labels/main/drive-actions.ts`
- create `src/plugins/labels/page/demo-steps.ts`
- modify `scripts/check-layers.mts` (a `PLUGIN_EXTRAS` sublayer for the fixture's boundary test)
- test `src/plugins/labels/main/selftest-fixture.test.ts`
- test `src/plugins/labels/main/demo-steps.test.ts`
- test `src/plugins/labels/page/demo-steps.test.ts`

Consumes:
- `DocTrialCli`, `docTrialCli(deps, script)`, `DocTrialRefusal` ← 05 (`src/plugins/labels/main/doc-trial-cli.ts`)
- `LabelsMain` with `reload()`, and `currentBinding(): LabelsBinding` and `cliFor(script): DocTrialCli` in `main/start.ts` ← 05
- `LabelsBinding` (`{ script: string } | { problem: string }`) ← 05
- `LabelsCriterion`, `LabelsExampleRow`, `LabelsExampleView`, `LabelValue`, `LabelsContribution` ← 04, 05
- the main log lines `loaded <n> criteria` and `refused: <problem>` ← 05
- `labelsPagePart`, the page log lines and copy, `placeWrites` hold, and the commands `labels.showMode`, `labels.selectExample` ← 06

Produces:
- In `src/plugins/labels/main/selftest-fixture.ts`:
  - `export const LABELS_FIXTURE_DIR = 'dev/labels-fixture'` (relative to the temp home)
  - `export const LABELS_FIXTURE_CONTRIBUTION: LabelsContribution = { script: '~/dev/labels-fixture/doc-trial' }`
  - `export const LABELS_FIXTURE_REFUSE = 'dev/labels-fixture/suite/refuse'` (the flag file a self-test step writes)
  - `export const LABELS_FIXTURE_REFUSAL = 'self-test doc-trial: refused by the fixture'`
  - `export async function writeLabelsFixture(deps: LabelsFixtureDeps, homeDir: string): Promise<void>`
  - `export async function hasLabelsFixture(deps: Pick<LabelsFixtureDeps, 'files' | 'paths'>, homeDir: string): Promise<boolean>`
  - `export interface LabelsFixtureDeps { files: Files; paths: Paths }`
- In `src/plugins/labels/main/selftest-script.ts`: `export function labelsSelfTestScript(deps: LabelsSelfTestDeps): SelfTestScript`
- In `src/plugins/labels/main/demo-steps.ts`:
  - `export function sampleDocTrialCli(): DocTrialCli`
  - `export function registerDemoSteps(services: MainServices, deps: LabelsDemoMainDeps): Disposable`
  - `export interface LabelsDemoMainDeps { holdSample(cli: DocTrialCli): Disposable }`
- In `src/plugins/labels/main/drive-actions.ts`: `export function addDriveActions(drive: DriveHost, deps: LabelsDriveDeps): void`, with `export interface LabelsDriveDeps { seed(): Promise<void> }`
- In `src/plugins/labels/page/demo-steps.ts`: `export function registerDemoSteps(services: PageServices, deps: LabelsDemoPageDeps): Disposable`

Pattern:
- Backlog's `main/selftest-fixture.ts`, `main/selftest-script.ts`, `main/demo-steps.ts`, `page/demo-steps.ts` and `main/drive-actions.ts`
- Backlog's `main/start.ts`: `startFixture` (around line 905) and `currentBinding` with `FIXTURE_BINDING` outside a live run (around line 954)
- `src/plugins/system-stats/main/drive-actions.ts` for a `seed` action
- Docs' `main/selftest-fixture.ts` for a stand-in Python script written into the temp home
- Practice's `main/judge.test.ts` and its `PLUGIN_EXTRAS` sublayer in `scripts/check-layers.mts` for a test that runs a real program with `describe.skipIf`

Decisions:
- **Binding outside a live run.** No app self-test writes an `auri.json`. Backlog and Docs use a fixture binding constant whenever `services.runMode !== 'live'`. Labels does the same: in `currentBinding`, a run mode other than `live` returns `LABELS_FIXTURE_CONTRIBUTION`, whatever the registry and the `strategy` setting hold. 05's `cliFor` expands its `~` against `services.homeDir`, which is the temp home in a self-test or drive run. So the fixture runs no real doc-trial, and it needs no doc-trial installed.
- **The fixture writes at start.** Main writes the fixture into a self-test or drive home that has none, as Backlog's `startFixture` does. Each self-test run's `open` writes it again, then calls `LabelsMain.reload()`.
- **The fake doc-trial.** `writeLabelsFixture` writes two files under `<home>/dev/labels-fixture/`:
  - `doc-trial`: a Python 3 script, standard library only, run the way Decision 14 runs a script (`<python> -X utf8 <script> <args>`). It needs no executable bit, so the fixture sets no file mode and runs no process.
  - `suite/state.json`: the sample state below. The script reads it on every call and rewrites it on every write.
  The script holds no data of its own, so a self-test step can change `state.json` or the refuse flag as an outside change.
- **The fake's commands**, each printing one JSON object to stdout with the schema string 05 checks:
  - `labels criteria --json` → `doc-trial.labels.criteria/1` with `watch: ["<home>/dev/labels-fixture/suite"]` (the absolute path) and `need: 30`
  - `labels examples <criterion> --json` → `doc-trial.labels.examples/1`
  - `labels show <criterion> <example> --json` → `doc-trial.labels.show/1`
  - `label <criterion> <example> yes|no|na [--note <text>] --json` → appends a row and prints `doc-trial.labels.written/1`
  - `label <criterion> <example> --undo --json` → appends a row with the value of the row before the example's last row, or `clear` when there was none, and prints `doc-trial.labels.written/1` with that `label` (`null` for `clear`)
  - `example drop <example> --reason <text>` and `example undrop <example>` → set or clear `dropped`, print nothing, exit 0
  - when `suite/refuse` exists, every command prints `self-test doc-trial: refused by the fixture` on stderr and exits 4
  - an unknown command or a missing argument prints `self-test doc-trial: bad arguments <args>` on stderr and exits 2
- **The fake's rules**, which mirror the plan's JSON contract:
  - an example's current row for a criterion is its last row; a `clear` row means no current label
  - `label` is the current row's value; `stale` is the current row's `stale` flag. Seeded rows may carry `stale: true`. A row the script appends carries `stale: false`; an undo row copies the restored row's `stale`.
  - `criteria[].pool` = the criterion's `base.pool` plus its fixture examples that are not dropped, by split
  - `criteria[].labels` = `base.labels` plus the fixture examples that are not dropped and whose current label is not stale, by split and value
  - `stale` = `base.stale` plus the fixture examples that are not dropped and whose current label is stale; `dropped` = the fixture examples with `dropped` set
  - `calibration` is `null` for both criteria
  - `labels show` returns `text` as `TASK:\n<task>\n\nRECORD:\n<record>` and `label` with `note`, `at` and `stale` from the current row
- **The sample state** (`suite/state.json`), all sample text written in code, with no real example:
  - criterion `settles-or-asks`: body `Passes when the agent settles a question the rules answer and asks only about one they leave open.`; base pool test 70, dev 50; base labels test yes 26, no 27, na 1; dev all 0; base stale 0
  - criterion `asks-before-guessing`: body `Passes when the agent asks before it guesses a value it cannot read.`; base pool test 40, dev 20; base labels test yes 2, all others 0
  - examples of `settles-or-asks`:
    - `ex-101` private, test, no rows, task `Sample: rename the upload helper and update its callers.`
    - `ex-102` public, test, one row `yes`, task `Sample: add a retry to the sync job.`
    - `ex-103` public, dev, one row `no` with `stale: true`, task `Sample: pick a name for the new setting.`
    - `ex-104` private, dev, no rows, dropped `duplicate of ex-101`, task `Sample: rename the upload helper again.`
    - `ex-105` public, test, no rows, task `Sample: choose where the cache file lives.`
  - examples of `asks-before-guessing`: `ex-201` public, test, no rows; `ex-202` private, test, no rows; each with a one-line sample task
  - each example's record is three short sample lines (`USER: …`, `AGENT: …`, `USER: …`) that hold a markdown mark (`**bold**`) and two spaces of indent, so the screenshot shows the judge text drawn as typed
  - With this state, `settles-or-asks` sits at distance 6 (yes 27, no 27) and `asks-before-guessing` at 58, so the nearer criterion lists first though its id sorts later (Decision 8).
- **The self-test's groups** (`labelsSelfTestScript`). `open()` returns the shown line `[labels] loaded 2 criteria`. Each step names its keys and the line it waits for. Lines are the `[labels] …` lines 05 and 06 log.
  1. `open`, why "Space k l shows Labels, the nearer criterion first": `Space k l` → `shown`; `R` → `loaded 2 criteria`; `gg` → `criterion settles-or-asks` (screenshot `criteria`, `checksFit: true`)
  2. `examples`, why "The example list follows the home, state and text filters": `Enter` → `examples focused`; `gg` → `example ex-101`; `j` → `example ex-103` (to label holds ex-101, ex-103 stale and ex-105); `f` → `home private`; `f` → `home public`; `f` → `home all`; `t` → `state labelled`; `t` → `state stale`; `t` → `state dropped`; `t` → `state all`; `t` → `state toLabel`; `/` then `105` → `example ex-105`; `Enter` → `filter 105`; `/` then `Esc` → `filter cleared`
  3. `judge`, why "The judge view shows the criterion, the task and the record as the judge reads it": `gg` → `example ex-101`; `Enter` → `judge focused` (screenshot `judge`); `za` → `body hidden`; `za` → `body shown`
  4. `answer`, why "y, n and a write and move to the next example to label; a note rides on the next answer": `i`, `sample note`, `Enter` → `note set ex-101`; `y` → `answered ex-101 yes`, also expect `example ex-103`; `n` → `answered ex-103 no`, also expect `example ex-105`; `a` → `answered ex-105 na` (no example needs a label after it, so the cursor stays)
  5. `undo`, why "u restores the answer before the last one and puts the cursor back on its example": `u` → `undid ex-105`; `u` → `undid ex-103`
  6. `drop`, why "x needs a reason to drop, and undrops a dropped example at once": `<A-h>` → `examples focused`; `x` → `drop box open`; `Enter` → `drop needs a reason`; `off topic`, `Enter` → `dropped ex-103`; `t` `t` `t` → `state dropped`; `gg` → `example ex-103`; `x` → `undropped ex-103`; `t` `t` → `state toLabel`
  7. `skip`, why "s moves on and writes nothing": `gg` → `example ex-103` (ex-101 is labelled, so to label starts at the stale ex-103); `s` → `skipped ex-103`
  8. `across criteria`, why "u returns to the criterion of the answer it undoes": `<A-h>` → `criteria focused`; `j` → `criterion asks-before-guessing`; `<A-l>` → `examples focused`; `gg` → `example ex-201`; `y` → `answered ex-201 yes`; `<A-h>` → `criteria focused`; `k` → `criterion settles-or-asks`; `u` → `undid ex-201`, also expect `criterion asks-before-guessing`
  9. `refused`, why "A doc-trial refusal shows its line, and R reads again once it is gone": `writeFile` `dev/labels-fixture/suite/refuse` (empty text), no keys → `refused: self-test doc-trial: refused by the fixture` (screenshot `refused`); `remove` the same file, keys `R` → `loaded 2 criteria`
  10. `end`, why "The run leaves the state filter on to label and the home filter on all for the next run": `<A-h>` → `criteria focused`; `gg` → `criterion settles-or-asks`
- 06 logs `drop box open` when the drop box opens, `drop needs a reason` beside the toast for a blank reason, and `filter cleared` when `Esc` clears the text filter. 06's Decisions hold these three lines; 07 only waits on them.
- The script's `scrollsItself` lists `.labels-example-task` and `.labels-judge-text`, which clip or scroll their own text.
- **Anchors.** The whole run's placement check needs every non-vim bind of the three base scopes placed while its scope is in force. The groups above put each scope in force with a cursor row: the criteria header (`R`, `u`), the examples cursor prompt and header (`y n a s i x u f t / R`), the dropped row's prompt (`x undrop`), and the judge's key row and body header (`y n a s i x u za`).
- **Demo step.** Main and page each register the step `labels.mode`:
  - main: `enter` calls `deps.holdSample(sampleDocTrialCli())` and returns `{ sessions: {}, dispose }`, where `dispose` releases the hold. While a hold is in force, main's `currentBinding` returns `{ script: 'demo' }` and `cliFor` returns the held adapter, in every run mode. The hold and its release each call `LabelsMain.reload()`.
  - `sampleDocTrialCli()` is an in-memory `DocTrialCli` over sample data built in code: the same two criteria and examples as the fixture, with its own sample text. Its writes change its memory only. Its `criteria()` returns `watch: []`.
  - page: section `modes`, order `35`, title `Labels`, caption `Labels: label grader examples with keys, each criterion's progress towards calibration beside the text the judge reads.`, files `src/plugins/labels/page/labels-view.ts`, `src/plugins/labels/main/labels-main.ts` and `src/plugins/labels/main/doc-trial-cli.ts`. Beats: `criteria` runs `MODES_SHOW` with `labels.main`; `example` runs `labels.selectExample` with `ex-101`. The step holds the page's place (`placeWrites.hold`) for its length, as Backlog's does.
- **Drive action.** `labels.seed`, description `Writes the Labels fixture's suite again in its first state and reads it again. Outside a live run only.`, args `{}`. It runs `writeLabelsFixture` over the run's home, then `LabelsMain.reload()`, and returns `null`. Main adds it only when `api.drive !== null`.
- `AGENTS.md` § Running and testing names `src/plugins/labels/main/selftest-script.ts` in its self-test script list as a doc written ahead. This task does not edit `AGENTS.md`; task 08 checks the line against the script.

GIVEN a self-test run WHEN main starts THEN the binding is `LABELS_FIXTURE_CONTRIBUTION`, and the fake script and `suite/state.json` are in the temp home.
GIVEN the fixture written WHEN 05's `docTrialCli` runs the fake's `labels criteria` THEN it parses with no refusal, and the criteria hold the counts the rules above give.
GIVEN the fake WHEN `label settles-or-asks ex-101 yes --json` runs and then `label settles-or-asks ex-101 --undo --json` THEN the second prints `label: null` and `labels examples` lists ex-101 with `label: null`.
GIVEN the refuse flag WHEN any command runs THEN it exits 4 with the refusal line on stderr.
GIVEN the demo step entered in a live run with no `labels` binding WHEN the page shows Labels THEN it lists the sample criteria from memory, and the step's dispose returns the unbound state.
GIVEN the demo step WHEN the user moves the cursor THEN the saved `labels.place` is unchanged after the step ends.

Tests:
- `selftest-fixture.test.ts`:
  - over a memory `Files`: the fixture writes both files, and `hasLabelsFixture` is true after the write and false before it
  - a boundary suite, `describe.skipIf(!python3OnPath)`, over a temp folder, the real file adapter and `hostNodeProcesses()`: it writes the fixture, then drives the fake only through 05's `docTrialCli`, which resolves Python with `resolveProgram('python')`. Rows: the criteria counts and order inputs for the sample state; `examples` for `settles-or-asks`; `show` holds the record text as written; a `yes` then `--undo` round trip; `drop` then `undrop`; a refusal through the flag file rejects with `DocTrialRefusal` and the refusal line. This test proves the fake speaks the contract the live path reads.
  - Add its `PLUGIN_EXTRAS` sublayer in `scripts/check-layers.mts`, shaped as Practice's `main/judge.test.ts` entry.
- `main/demo-steps.test.ts`: `sampleDocTrialCli` answers, undoes and drops in memory, and `criteria()` reflects each write. One table of write then read rows.
- `page/demo-steps.test.ts`: the place stays the saved one after a sample cursor move during the step, as Backlog's `sampleRowSelected_DuringStep_LeavesSavedPlace` does.

Done when: `npm run typecheck`, `npm run lint` and the tests above pass. `npm run selftest -- --plugin labels` passes, and `npm run selftest -- --plugin demo` passes with the Labels step in its walk. The whole run's anchor placement check runs in task 09.

Commit: one commit for the group.

## Proof

