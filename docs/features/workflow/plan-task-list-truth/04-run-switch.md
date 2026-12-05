# 04 — Run switch closes the earlier run

Status: done
Type: Task
Rung: deep · crosses the pure fold, an async `intake` process write with retry, the ledger re-read and saved flows (`flows.json`)
Wave: 2 · Depends on: 01 (Consumes the `intake task run` CLI and the task `run` field), 03 (both edit `src/plugins/workflow/main/start.ts` and its test)
Plan: [plan.md](plan.md)

Files (app):
- modify `src/shared/intake/session-tasks.ts` · test `src/shared/intake/session-tasks.test.ts`
- modify `src/plugins/workflow/contract.ts`
- modify `src/plugins/workflow/flow.ts` · test `src/plugins/workflow/flow.test.ts`
- modify `src/plugins/workflow/declared/build-main.ts` · test `src/plugins/workflow/declared/build-main.test.ts`
- modify `src/plugins/workflow/main/agent-signals.ts` · test `src/plugins/workflow/main/agent-signals.test.ts`
- modify `src/plugins/workflow/main/start.ts` · test `src/plugins/workflow/main/start.test.ts`
- modify `src/plugins/workflow/main/flow-store.ts` · test `src/plugins/workflow/main/flow-store.test.ts`
- modify `src/plugins/workflow/main/task-ledger-watch.ts` · test `src/plugins/workflow/main/task-ledger-watch.test.ts`
- modify `scripts/selftest.mts` — the self-test's environment sets `INTAKE_SESSIONS_ROOT` to a fresh folder under
  `os.tmpdir()`, made per run and removed when the child closes, so the run's `intake task run` writes never reach
  the user's real session ledgers in intake's default state folder (the self-test inherits the real `HOME`)
- test `src/plugins/workflow/plan/plan-capability.test.ts`, `src/plugins/workflow/declared/sample-large.test.ts`,
  `src/plugins/workflow/declared/countdown.test.ts` (each builds a `{ type: 'turnStarted' }` signal, which gains `at`)
- test `src/plugins/workflow/main/drive-actions.test.ts`, `src/plugins/workflow/main/step-tool.test.ts`,
  `src/plugins/workflow/declared/checklist-hook.test.ts`, `src/plugins/workflow/declared/sample-workflows.test.ts`
  (each `MainWorkflow` object literal gains `label`; `npm run typecheck` names every one)
- test `src/plugins/auto-compact/main/start.test.ts`, `src/plugins/chatroom/main/board.test-support.ts` (whole
  `SessionFlow` literals: `settledTaskIds` out, `runStart: null` and `turnStartedAt: null` in)

Every path is in the app worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-task-list-truth`.

Every `settledTaskIds` reference in `src/` (`grep -rn settledTaskIds src/` at plan time), each removed by this task:
`contract.ts:225,230,343` · `flow.ts:24,188,195,202,269` · `flow.test.ts:90,270,281,288,290,303,311,319` ·
`main/start.test.ts:1000` · `main/flow-store.ts:288,335` · `main/flow-store.test.ts:112,113,164,192,204,308,314` ·
`auto-compact/main/start.test.ts:50` · `chatroom/main/board.test-support.ts:41`. The sample and self-test scripts
(`main/sample-selftest-scripts.ts`, `sample-large-selftest-script.ts`, `level-selftest-script.ts`) and the drive
and self-test `foldTasks` (`main/start.ts:380-387`) hold none: they build flows through `sampleFlow` and `newFlow`,
which this task changes. Done when `grep -rn settledTaskIds src/` prints nothing.

Bookkeeping: `CHANGELOG.md`, under `## Unreleased` › `### Changed`, this line:
- `When a new workflow run starts (another workflow, the same workflow after its run finished, the session's first workflow, or a /clear), the app closes the earlier run's unticked tasks in the session's task ledger, and the side pane, the turn-end reminder and the compaction re-show list only the new run's tasks; tasks added in the turn that started the session's first workflow carry into it.`

Consumes:
- CLI `intake task run [--session <row>] --label <text> [--carry-since <iso8601>]`: exit 0 with stdout `R<n> run`;
  exit 2 or 1 with a stderr line and nothing written ← 01
- Every task record in `intake task show --json` `items` holds `run`: `"R<n>"` or `null`; `show` prints the current
  run's tasks (every task when the ledger has no `run` event), keeping its version 1 object
  `{"version", "ledger", "kind", "items"}` ← 01
- `--carry-since` is parsed by `parse_time` and carries each task whose `add` `at` is at or after it, whatever its
  run ← 01
- `const forms = api.dependency(formsMainKey)` and the `formOpen` hook dep in `main/start.ts`, and the start test
  harness's fake forms dependency ← 03 (this task's start tests run on that harness)

Produces:
- In `src/shared/intake/session-tasks.ts`:
  - `SessionTask.run: string | null`
  - `export async function startRun(run: IntakeRun, rowId: string, label: string, carrySince: number): Promise<void>`
- In `src/plugins/workflow/contract.ts`:
  - `export interface RunStart { seq: number; label: string; carrySince: number | null; decidedAt: number; written: boolean; }`
  - `SessionFlow.runStart: RunStart | null` and `SessionFlow.turnStartedAt: number | null`, replacing
    `SessionFlow.settledTaskIds`
  - `WorkflowSignal` members `{ type: 'turnStarted'; at: number }` (was `{ type: 'turnStarted' }`),
    `skillStarted` and `conversationCleared` each gain `at: number`, and
    `{ type: 'runWritten'; seq: number; items: readonly ChecklistItem[] | null }`
  - `MainWorkflow.label: string`
- In `src/plugins/workflow/declared/build-main.ts`: `buildMainWorkflow` returns `label: decl.label`.
- In `src/plugins/workflow/main/task-ledger-watch.ts`: `TaskLedgerWatch.read(sessionId: string): Promise<readonly ChecklistItem[] | null>`

Decisions:
- The run switch rules are plan.md § Run switch rules, settled with the user; the ledger shape is plan.md § Ledger
  shape (Q3); the switch is decided in the pure fold and written at the edge in main, through `session-tasks.ts`
  alone (plan.md § Design review). `settledTaskIds` goes: the ledger's run is the one record of what the pane shows
  (plan.md § Design review). Boundary: `flow.ts` runs no process; only `session-tasks.ts` runs `intake`
  (plan.md § File Structure).
- **The carry time of every write.** main passes `--carry-since` on every run write: `runStart.carrySince` when set,
  else `runStart.decidedAt`, the time of the signal that decided the switch. The agent writes the new run's first
  tasks right after a claim, often before the app's asynchronous `intake task run` lands, and a failed write retries
  a turn later: a task added after the decision belongs to the new run and carries; a task added before it closes.
  This also makes a repeated write (the app stopped between a write's exit and the `written: true` save) harmless:
  it adds one more `run` event and carries every task added since the decision. Accepted, not guarded further.
- **`startRun`.** Runs `['task', 'run', '--session', rowId, '--label', label, '--carry-since', <iso>]` through the
  file's `runIntake`, so it rejects as the readers do (stderr text, else
  `intake exited <code>`). It ignores stdout. `<iso>` is `carrySince` (epoch ms) floored to the whole second, as
  `YYYY-MM-DDTHH:MM:SSZ` (`new Date(ms).toISOString()` with the fraction cut): the ledger's own `at` times have whole
  seconds, so a millisecond time would leave out a task added in the turn's first second.
- **`SessionTask.run` parse.** A string is kept; `null` or a missing key reads as `null` (an `intake` from before 01
  prints no `run`, and the two repos land apart); any other value throws `fieldError(at, 'run', value, 'a string or
  null')`.
- **Labels.** A claim's run is labelled with the claiming workflow's `label` (`MainWorkflow.label`, which
  `buildMainWorkflow` takes from `decl.label`: `Small`, `Medium`, …); a conversation clear's is `clear`. The note the
  ledger writes is then `closed: Small run started`.
- **`turnStartedAt`.** `applyRunningState` sets `turnStartedAt = signal.at` on `turnStarted` (so `foldRunningState`
  and a replay at or before the save time set it too) and `null` on `cleared`. `turnEnded` leaves it. `signalOf`
  maps the `turnStarted` agent event to `{ type: 'turnStarted', at: event.at }`, and `skillStarted` to its signal
  with `at: event.at`; the `conversationCleared` sender sets `at` from its event's time, or from the part's clock
  where its source carries none. `flow-store`'s `load` sets `turnStartedAt` to `null`, beside `turnRunning: false`:
  a loaded flow runs no turn. A subagent's result turn moves `turnStartedAt` too, so tasks the main agent wrote in
  the turn before it close at a first claim after it: a rare narrowing of the same-turn carry, accepted.
- **The fold (`flow.ts`).** One internal helper `switchRun(next, label, carrySince, decidedAt)` sets
  `runStart = { seq: (next.runStart?.seq ?? 0) + 1, label, carrySince, decidedAt, written: false }` (`decidedAt`
  is the deciding signal's `at`), `taskLedger = null` and
  `checklist = null` (the earlier run's tasks leave the pane at once; the re-read fills the new run's).
  - `applyClaim`: every claim still sets `checklistReported = false` (design.md § The claim: "Every claim, an own
    claim included, also clears `checklistReported`"). When `next.base === null` and the claimer is another
    workflow, or is the current workflow while `stageFinishes(next, workflows)`, it calls
    `switchRun(next, claimer.label, firstClaim ? next.turnStartedAt : null, signal.at)`, `firstClaim` being
    `next.workflow === CHECKLIST_WORKFLOW_ID || next.runStart?.label === 'clear'` before the claim moves it: the
    first claim of the session or the first after a `/clear` (a `/clear` keeps `workflow`, and the claim after it
    replaces the `clear` run's label). An own claim mid-run, and any claim with a
    base, switches nothing and leaves the list. `movedUpFrom` and the rest of `applyClaim` stay as they are.
  - `applyBookkeeping`, `conversationCleared`: `checklistReported = false`, then `switchRun(next, 'clear', null, signal.at)`
    when `next.base === null`. `cleared` switches nothing.
  - `applyBookkeeping`, `runWritten`: only when `next.runStart?.seq === signal.seq`: `runStart.written = true`
    (a new object); and when `signal.items !== null`, `taskLedger = signal.items`, `checklist` = the items (null when
    empty, the current array kept when `sameChecklist`), and `checklistReported = signal.items.length > 0`. A
    `runWritten` of another seq changes nothing (a newer switch waits for its own write).
  - `applyTasks`: drops the settled-id filter: `taskLedger` = the read, `checklist` = the read (null when empty, the
    current array kept when equal); `live` still sets `checklistReported`. `settleDoneTasks`, `showUnsettledTasks`,
    `doneTaskIds` and `sameIds`' settled use go; `sameIds` stays for `runningSubagents`.
  - `sameFlow` compares `JSON.stringify(a.runStart) === JSON.stringify(b.runStart)` and `a.turnStartedAt ===
    b.turnStartedAt`, and no longer `settledTaskIds`.
  - `newFlow` and `sampleFlow`: `runStart: null`, `turnStartedAt: null`.
- **Contract comments** (`contract.ts`): `checklist` — "The shown list: the current run's ledger read; null if
  empty."; `taskLedger` — "The last ledger read of the current run, dropped items left out; null before one and
  after a run switch until the re-read. Not saved."; `runStart` — "The last run switch the fold decided: `seq`
  counts the flow's switches from 1, `label` names the run, `carrySince` (epoch ms) the turn start from which the
  ledger's tasks carry into a first run, `decidedAt` (epoch ms) the deciding signal's time, from which tasks carry
  when `carrySince` is null, `written` whether main wrote it to the ledger. Saved, so an unwritten switch is
  written after a restart."; `turnStartedAt` — "The current turn's start, epoch ms; null before a turn and on a
  loaded flow."; `conversationCleared` — "From a `/clear`: a run switch labelled `clear` unless the flow has a base,
  and unsets `checklistReported`."; `runWritten` — "From main, once its `intake task run` for `runStart.seq` exited
  0: `items` is the ledger re-read after it, null when that read failed." `checklistReported` — add "; the re-read
  after a run write sets it to whether the run holds a task."
- **Main (`main/start.ts`).**
  - One `const intakeRun = intakeRunOf(services.processes)` serves the ledger watch and `startRun`.
  - `const runWrites = new Map<string, Promise<void>>()`: the sessions whose run write is in flight, from the
    `startRun` call until its `runWritten` folds, each with the write's promise. The edit gate's refresh
    (`refreshTasks`, `main/start.ts:552`) awaits a session's write in flight before it reads, so a gate check inside
    the window reads the new run instead of folding nothing and denying a list the agent just wrote.
  - `writeRun(sessionId)` returns at once when the part stopped, the flow is gone, its `runStart` is null or
    written, or the session is in `runWrites`. Otherwise it adds the session to `runWrites`, takes the flow's
    `runStart`, and calls `startRun(intakeRun, sessionId, label, carrySince)`. On success it awaits
    `taskLedger.read(sessionId)` and applies `{ type: 'runWritten', seq, items }` with origin `'observed'`. On a
    rejection it logs `task run not written for <sessionId>: <errorText(error)>` through the part's `log` and folds
    nothing, so `written` stays false. Either way it then deletes the session from `runWrites` and, when the flow
    now holds an unwritten `runStart` of another `seq` (a switch decided while this write ran), calls
    `writeRun(sessionId)` again at once.
  - **Retry point.** `apply` calls `writeRun(sessionId)` after its fold when the flow after it holds an unwritten
    `runStart` and either that `runStart`'s `seq` differs from the flow's before the fold (the fold just decided it)
    or the signal is `turnStarted` or `turnEnded` (a failed write retries at each turn's start and end). `openFlow`
    calls `writeRun(sessionId)` after `taskLedger.watch(sessionId)` (a saved unwritten switch is written on load).
    No other fold retries: a missing or failing `intake` costs at most two attempts and two log lines per turn,
    never a process per agent event.
  - **The app's own write is not the agent's list.** The watch's `fold` dep becomes a wrapper: while the session is
    in `runWrites`, it folds nothing (the read may predate the write, and the write's own re-read follows); otherwise
    it runs the current `foldTaskRead`. `runWritten` never calls `turnWork.touchList`, so the app-written re-read
    never counts as the agent touching the list, and its `checklistReported` follows `items.length > 0` alone. A
    watch read that lands after the write window finds the items equal to `taskLedger` and folds nothing
    (`readNow`'s `sameChecklist` check). The drive and self-test `foldTasks` (`main/start.ts:380-387`) call
    `foldTaskRead` directly, not the wrapper: they stand in for the agent's own write and always fold live and touch
    the list.
  - **Manager base.** The fold decides no switch while `flow.base` is set, so a manager row writes no run;
    `writeRun` itself does not read the base.
- **`TaskLedgerWatch.read`.** Queues a read after any read in flight, as `refresh` does (clearing an armed
  debounce, watching again first while no watch is held), and resolves the read's items, dropped items left out and
  mapped by `checklistItemOf`, without calling `fold`. It resolves `null` for a session not watched, a disposed
  watch, or a failed path or read; a failure logs and sets `readable` as a read's does. Split `readNow` so the read
  and the fold are two steps and `refresh` and `read` share the read. `checklistItemOf` ignores `run`: `show` already
  prints only the current run.
- **`flows.json` (`main/flow-store.ts`).** `runStart` and `turnStartedAt` are saved with the rest of the flow
  (`fileFlowOf` is unchanged). `isFileFlow` drops the `settledTaskIds` check and adds
  `isMissingOr(value.runStart, isRunStartOrNull)` and `isMissingOr(value.turnStartedAt, isNumberOrNull)`;
  `isRunStartOrNull` accepts `null` or an object with a number `seq`, a string `label`, a number-or-null
  `carrySince`, a number `decidedAt` and a boolean `written`. `loadedFlow` strips `settledTaskIds` as it strips `state` and
  `missedLevel`, so a file an older app wrote loads with the field ignored: no migration (the app has one user;
  AGENTS.md § Intent, no backwards compatibility). `onChecklistFlow` keeps `runStart` in place of the settled ids
  (an unwritten switch still needs writing). The file header comment drops "settled ids" and says the flow keeps
  its `runStart`.
- `foldFlow`'s claim and clear no longer read `doneTaskIds`; the design doc's text on settled ids is task 05's.

GIVEN a flow on Small mid-run with a ledger read WHEN Medium claims at 9_000 THEN `runStart` is
`{seq: 1, label: 'Medium', carrySince: null, decidedAt: 9_000, written: false}`, `taskLedger` and `checklist` are null, and
`checklistReported` is false
GIVEN a flow on the Checklist flow whose turn started at 5_000 WHEN Small claims THEN `runStart.carrySince` is 5_000
GIVEN a flow on Small after a `/clear` (its `runStart` labelled `clear`) whose turn started at 5_000 WHEN Medium
claims THEN `runStart.carrySince` is 5_000
GIVEN a switch decided at 9_000 and a task the agent added at 9_500 WHEN the write lands (or retries a turn later)
THEN the task carries into the new run
GIVEN a flow on Small in a stage that `finishes` WHEN Small claims again THEN a run switch labelled `Small` with
`carrySince` null is decided
GIVEN a flow on Small mid-run with a list WHEN Small claims again THEN `runStart` is unchanged, the list stays and
`checklistReported` is false
GIVEN a flow with a base WHEN another workflow claims, or the conversation clears THEN `runStart` is unchanged
GIVEN a flow WHEN the conversation clears THEN a run switch labelled `clear` with `carrySince` null is decided
GIVEN a process restart (`cleared`) WHEN folded THEN `runStart` is unchanged
GIVEN an unwritten `runStart` of seq 2 WHEN `runWritten` of seq 2 folds with `[T1]` THEN `written` is true, the list
is `[T1]` and `checklistReported` true; with `[]` the list is null and `checklistReported` false; with seq 1 the flow
is the same object
GIVEN an open session WHEN a claim decides a switch THEN main runs `intake task run --session s1 --label <label>`,
then reads the ledger, and the flow shows the read with `runStart.written` true, and the turn's list is not touched
GIVEN `intake task run` exits 2 WHEN the switch is written THEN main logs
`task run not written for s1: <stderr>`, `written` stays false, a later tool call does not retry, and the next
`turnStarted` retries
GIVEN a `flows.json` flow with an unwritten `runStart` WHEN the session opens THEN main writes that run
GIVEN a `flows.json` flow holding `settledTaskIds` WHEN it loads THEN the flow has no `settledTaskIds` key and every
other field loads

Tests:
- `src/shared/intake/session-tasks.test.ts`:
  - `FIRST` gains `run: null` and `SECOND` gains `run: 'R2'`. `reads $name in order with their notes`, new row
    "an item with no run (an older intake)": `SECOND` without `run` reads with `run: null`.
  - `throws naming the field on $name`, new row "a numeric run" (`withItem({ run: 3 })`, field `items[1].run`).
  - New `describe('startRun')`, one `it.each` `startRun_RunsTaskRunForTheRow_$name`: rows "a whole second"
    (`carrySince: 1_001_000`, args `['task', 'run', '--session', 'row-7', '--label', 'Small', '--carry-since',
    '1970-01-01T00:16:41Z']`) and "floored to the second" (`carrySince: 1_001_500`, the same args).
  - `a non-zero intake exit` › `rejects $name from both readers` becomes `rejects $name from every call` and also
    awaits `startRun(fakeRun(result).run, 'row-7', 'Small', 1_000)` rejecting with the same message.
- `src/plugins/workflow/flow.test.ts`:
  - `workflow()` gives each workflow `label` = its id with the first letter upper-cased (`'Small'`), so a row tells a
    label from an id; the `FoldFields_RunsBeforeTheStageRules_AndAfterStageSeesBoth` stub gains `label: 'Stub'`.
  - `SETTLED` goes. In `WORKFLOW_ROWS` remove "a claim before any ledger read keeps the settled ids", "a watch's
    opening read after a claim keeps the settled ids", "a settled item reopened shows again", "a settled item no
    longer in the ledger leaves the settled ids" and "a read that leaves only settled items empties the list".
    "a claim settles the done items and shows the open ones" becomes "another workflow's claim empties the list and
    ledger until the re-read" (`taskLedger: null`, `checklist: null`, `checklistReported: false`);
    "conversationCleared settles the done items…" becomes "conversationCleared empties the list and ledger until the
    re-read" (the same expected fields, `workflow: 'small'`). "the current workflow's own claim mid-run empties the
    list…" becomes "…keeps the list, unsets checklistReported and keeps the rest" (`checklist: CHECKLIST`,
    `runStart: null`).
  - New table `foldFlow_RunSwitch: $name`, `expected` the `runStart` after one fold (rows from the rules table):
    every row's signal carries `at: 9_000`, and each switch expects `decidedAt: 9_000`;
    another workflow claims mid-run (`{seq: 1, label: 'Medium', carrySince: null, decidedAt: 9_000, written: false}`);
    a claim after a `clear` run with `turnStartedAt: 5_000` (`carrySince: 5_000`); a base and the current
    workflow's own claim from a finished stage (null); another
    workflow claims after a written seq 3 (seq 4); the same workflow claims from a finished stage (label `'Small'`);
    a claim on the Checklist flow with `turnStartedAt: 5_000` (`carrySince: 5_000`); a claim on the Checklist flow
    with `turnStartedAt: null` (`carrySince: null`); the same workflow claims mid-run (null); conversationCleared
    (label `'clear'`); a base and another workflow's claim (null, `workflow` still moves to `'medium'`); a base and
    conversationCleared (null); cleared (null); a second switch while seq 1 is unwritten (seq 2, the new label,
    `written: false`).
  - New table `foldFlow_RunWritten: $name`: the matching seq with items `[T2_RUNNING]` (`written: true`, `checklist`
    and `taskLedger` the items, `checklistReported: true`); the matching seq with `[]` (`checklist: null`,
    `checklistReported: false`); the matching seq with `null` items (`written: true`, list unchanged); another seq
    (`toBe` the same flow); no `runStart` (`toBe` the same flow); the matching seq flips `written` on a new
    `runStart` object (`not.toBe` the old one), so `sameFlow` sees the change.
  - `the running state: $name` table: new row "turnStarted sets turnRunning and turnStartedAt"
    (`{ type: 'turnStarted', at: 7_000 }`, `{ turnRunning: true, turnStartedAt: 7_000 }`); the "cleared stops the
    turn and the subagents" row also expects `turnStartedAt: null` from a flow holding 7_000.
  - "a saved workflow with no plugin folds the running state only" passes `at` on its `turnStarted`.
- `src/plugins/workflow/main/agent-signals.test.ts`: its `turnStarted` row expects `{ type: 'turnStarted', at }`
  with the event's `at`.
- `src/plugins/workflow/declared/build-main.test.ts`: its `turnStarted` signal gains `at`; one assertion that
  `buildMainWorkflow` carries `label` from the declaration, added as a field of an existing shape test where one
  pins the built workflow, else a new `BuildMain_CarriesTheDeclarationsLabel`.
- `src/plugins/workflow/main/task-ledger-watch.test.ts`: `shown()` items gain `run: 'R1'`, as 01's output holds it.
  New `it.each` `Read_$case`: "a watched session" (resolves `ITEMS`, `fake.folds` unchanged after the opening read);
  "a session not watched" (`null`, no run); "intake exits non-zero" (`null`, one log line, `readable` false).
- `src/plugins/workflow/main/flow-store.test.ts`:
  - `Load_InvalidFlow_DropsAll`: the row "settledTaskIds not a list of strings" goes; new rows "a runStart of the
    wrong shape" (`runStart: { seq: '1' }`) and "a turnStartedAt not a number" (`turnStartedAt: 'x'`).
  - `Load_ValidFlow_RoundTrips`: the row "ledger items and settled task ids" becomes "ledger items and an unwritten
    runStart" (`runStart: { seq: 2, label: 'Small', carrySince: 5_000, decidedAt: 6_000, written: false }`).
  - `Load_OlderFlow_Upgrades`: the defaults row leaves out `runStart` and `turnStartedAt` instead of
    `settledTaskIds` and expects `runStart: null`, `turnStartedAt: null`; new row "a saved turnStartedAt loads as
    null"; new row "a retired workflow id keeps its unwritten runStart".
  - New `Load_SettledTaskIds_IsIgnored`: a saved flow holding `settledTaskIds: ['T1']` opens with no
    `settledTaskIds` key and its other fields.
  - `TaskLedger_NeverSaved_AndNeverLoaded`: puts and expects a `runStart` in place of `settledTaskIds: ['T0']`.
- `src/plugins/workflow/main/start.test.ts` (on 03's harness, with its fake forms dependency):
  - `startSmallAndMedium`'s workflows gain `label: 'Small'` and `label: 'Medium'`; `stubWorkflow` gains
    `label: 'Stub'`. A new harness helper `scriptRun(label: string, result, carrySince?: string)` scripts
    `['task', 'run', '--session', 's1', '--label', label, …]`. A test that does not script the run sees it rejected
    and logged, as any unscripted `intake` call is.
  - `SessionCleared_AfterTheHostIdMoved_CarriesOverTheOpenItems` becomes
    `SessionCleared_AfterTheHostIdMoved_StartsAClearRun`: a `task run … --label clear` runs, and the flow shows the
    re-read (`[]` scripted: `checklist: null`, `checklistReported: false`, `runStart.label: 'clear'`,
    `written: true`).
  - `RunSwitch_AnotherWorkflowClaims_WritesTheRunThenShowsItsReRead`: after Small, Medium's claim runs
    `task run --session s1 --label Medium --carry-since <the claim event's time>`, then a `show`, in that order; the
    flow's `checklist` is the scripted re-read and `runStart` is seq 2, label `Medium`, `carrySince` null, written.
  - `RunSwitch_AfterAClear_CarriesSinceTheTurnStart`: Small, a `/clear`, a `turnStarted` at `1_001_500`, then
    Medium's claim runs `task run … --label Medium --carry-since 1970-01-01T00:16:41Z`.
  - `RunSwitch_GateRefreshDuringAWrite_ReadsTheNewRun`: the `task run` held open; the edit gate's refresh starts;
    once the write resolves, the refresh reads after it and the gate sees the re-read's list.
  - `RunSwitch_FlowClosedDuringAWrite_FoldsNothing`: the `task run` held open; the session closes; the write
    resolves with no throw and no flow comes back.
  - `RunSwitch_FirstClaimOnTheChecklistFlow_CarriesSinceTheTurnStart`: a `turnStarted` agent event at `1_001_500`,
    then Small's claim, runs `task run` with `'--carry-since', '1970-01-01T00:16:41Z'`.
  - `RunSwitch_ReRead_ReportsTheListOnlyWhenTheRunHoldsATask` (`it.each`): re-read `[T1_PENDING]` →
    `checklistReported: true`; re-read `[]` → `false`.
  - `RunSwitch_ReRead_TouchesNoList`: a Bash tool event, then a claim whose re-read is `[T1_PENDING]`, then
    `remind()` is true (a touched list would make it false).
  - `RunSwitch_WriteFails_LogsAndRetriesAtTheNextTurnStart`: `task run` scripted exit 2 with stderr
    `intake: bad\n`; `logged` holds `task run not written for s1: intake: bad`, `runStart.written` is false; a
    `toolStarted` event runs no second `task run`; after scripting exit 0, a `turnStarted` event runs it and
    `written` is true.
  - `RunSwitch_SavedUnwrittenRun_WritesItAtOpen`: a `flows.json` entry with
    `runStart: { seq: 3, label: 'Small', carrySince: null, decidedAt: 1_000, written: false }`; opening s1 runs
    `task run … --label Small --carry-since 1970-01-01T00:00:01Z` and the flow's `runStart` is seq 3, written.
  - `RunSwitch_FlowWithABase_WritesNoRun`: after `setBase`, a claim and a `/clear` run no `task run`.
  - `RunSwitch_NewerSwitchDuringAWrite_WritesItAfter`: the first `task run` held open (a scripted Promise); a second
    claim decides seq 2; a ledger change in the window folds nothing; once the first resolves, a second `task run`
    with the new label runs, and the flow ends on seq 2, written.
  - The `turnStarted` signal this file builds gains `at`.
- `src/plugins/workflow/plan/plan-capability.test.ts`, `declared/sample-large.test.ts`, `declared/countdown.test.ts`:
  each `{ type: 'turnStarted' }` signal gains `at: 1`; no assertion changes. Every other test that builds a
  `skillStarted` or `conversationCleared` signal gains `at` too: `npm run typecheck` names each.

Done when: `grep -rn settledTaskIds src/` prints nothing; `npm run typecheck` and `npm run lint` pass
(`lint:changelog` sees the Bookkeeping line); the test gate runs the test files above. The live checks — the run
switch in the pane, the same-turn carry, `/clear`, and the filtered self-test over the sample workflows — are task
06's (Final verification), checks 1-4.

Commit: one commit in the app worktree, branch `task-list-truth`, with the `CHANGELOG.md` line.

## Proof

Commit 9db0797f8 · proof: diff read (Produces present: RunStart, runStart/turnStartedAt, at on signals, runWritten, MainWorkflow.label, SessionTask.run, startRun, TaskLedgerWatch.read); wave typecheck+lint clean after oxfmt · concerns: Done-when grep for settledTaskIds hits flow-store's load strip and its test (Decisions keep it); tests that claim without scripting a run now log a rejected intake run; sample self-test checklists after a run switch untested
