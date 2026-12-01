# 07 — Factory main: decisions, apply session, `report_factory_step`, dot, toast, open on focus

Status: done
Type: Batch
Rung: deep · crosses save data (decisions surviving a restart), an agent session's lifecycle across a relaunch, an MCP tool scoped to one session, and window focus
Wave: 3 · Depends on: 06
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/factory/main/factory-store.ts` · test `src/plugins/factory/main/factory-store.test.ts`
- create `src/plugins/factory/main/decisions.ts` · test `src/plugins/factory/main/decisions.test.ts`
- create `src/plugins/factory/main/step-tool.ts` · test `src/plugins/factory/main/step-tool.test.ts`
- create `src/plugins/factory/main/surfacing.ts` · test `src/plugins/factory/main/surfacing.test.ts`
- modify `src/plugins/factory/main/start.ts` · test `src/plugins/factory/main/start.test.ts`

Consumes:
- `factoryMainPart`, `joinSchedule`, `JoinResult`, the report run and the slot writer in `start.ts` ← 06
- `FactoryState`, `FactoryDecision`, `DecisionKey`, `decisionKey`, `FactoryDecisionsFile`, `FACTORY_DECISIONS_SCHEMA`,
  `FactoryChannel` (message `toast`), `FactoryToast`, `FACTORY_MODE_QUALIFIED_ID`, `REPORT_FACTORY_STEP_TOOL_NAME`,
  `FactoryStepReport`, `FactoryContribution` ← 05
- `chatMainKey` → `launch(LaunchRequest)`, `defaultProfile(null)`, `profileOf`, `restored()`; `chatSessionSlot`;
  `ChatMainEvents.turnFinished`, `.sessionClosed` and `.processEnded` heard as `chat.turnFinished` / `chat.sessionClosed` / `chat.processEnded`
  (`src/plugins/chat/contract.ts`)
- `sessionsMainKey` → `contributeTools(tools, start)`; `sessionsRowsSlot`; `AgentSession`, `ToolDefinition`,
  `ToolSession`, `textResult`, `errorResult` (`src/plugins/sessions/contract.ts`)
- `coreModeSlot`, `coreWindowFocusedSlot` (`src/contracts/core-state.ts`); `services.window.isFocused()`;
  `api.commands.run(id)`; `api.data` (Files scoped to the plugin data folder) and `api.dataFolder`
- the pattern of `startWorkTools` / `answerForJob` and `jobOf` (`src/plugins/work/main/work-tools.ts`,
  `src/plugins/work/main/job-runner.ts`), and of `createQueueFile` (`src/plugins/auto-retro/main/queue-file.ts`)

Produces:
- `export interface FactoryStore { decisions: FactoryState['decisions']; failures: FactoryState['failures']; apply: StoredApply; seenRuns: string[]; toastedDay: string | null; openPendingDay: string | null }`,
  `export interface StoredApply extends FactoryState['apply'] { file: string | null }` and
  `export function createFactoryStore(data: Files): { load(): Promise<FactoryStore>; save(store: FactoryStore): Promise<void>; settled(): Promise<void> }`
  in `factory-store.ts`; `export const STORE_FILE = 'store.json'`
- in `decisions.ts`: `export function decide(store: FactoryStore, report: FactoryReport | null, request: DecideRequest): FactoryStore`
  (throws `Error` with the refusal), `export function undecide(…)`, `export function pruneDecisions(store, report): FactoryStore`,
  `export function decisionsFile(store, report, created: string): FactoryDecisionsFile`,
  `export function startApply(store, file: FactoryDecisionsFile, path: string): FactoryStore`,
  `export function recordStep(store, step: FactoryStepReport): FactoryStore | string` (a string is the refusal),
  `export function finishApply(store, reason: string): FactoryStore`
- in `step-tool.ts`: `export const REPORT_FACTORY_STEP_TOOL: ToolDefinition` and
  `export function startStepTool(deps: StepToolDeps): (session: AgentSession) => ToolSession`
- in `surfacing.ts`: `export function finishedFactoryRuns(tasks: readonly ScheduledTaskView[], rows: readonly FactoryTaskRow[], weekStart: number): string[]`,
  `export function isBatchDone(rows: readonly FactoryTaskRow[], tasks: readonly ScheduledTaskView[], now: number): boolean`, `export function localDay(ms: number): string`
- main commands `factory.decide`, `factory.undecide`, `factory.apply` in `start.ts`

## The decision store

- One file, `store.json` in the plugin data folder, with one writer: `createFactoryStore` serializes writes as
  `createQueueFile` does. A missing file loads as `{decisions: {}, failures: {}, apply: {phase: 'idle', sessionRow: null, steps: [], file: null}, seenRuns: [], toastedDay: null, openPendingDay: null}`;
  a file that does not parse, or parses with a top-level field of the wrong type (`decisions` or `failures` not an
  object, `apply` without a string `phase` and an array `steps`, `seenRuns` not a string array), is logged
  (`store.json not read: …`), loads as empty and is never written in that start, as `auto-retro` treats its queue.
- The part holds one in-memory store that every handler reads and writes synchronously; `save` is called after each
  change and the store serializes the writes. No handler holds a copy across an `await`: after one, it reads the live
  store again.
- `decide({factory, slug, decision, reason})`: `reason: ''` stores null. Refusals, thrown with these texts:
  - the report holds no such candidate → `No finding <factory>/<slug> in the report.`
  - `decision` not one of the four → `<decision> is not a decision.`
  - a candidate with `queue: 'card'` takes `approve`, `reject` or `keep`; a `notice` takes `revert` or `keep`; any
    other pair → `<decision> does not apply to a <queue>.`
  - `revert` on a notice whose `status` is `rejected` → `<factory>/<slug> has nothing to revert.` (the page shows no
    Revert on such a notice)
  - the key is a step of a running apply → `<factory>/<slug> is being applied.`
- **A notice's `keep`** means seen, leave it applied (contract B). Page task 08 runs `factory.decide` with `keep` for
  each notice the user moves past in the walk without reverting; main treats it as any other decision, so it goes into
  the decisions file and Apply clears it. A notice the user never opened has no decision and stays out of the file.
- `undecide` deletes the key's decision; refused only while the key is a step of a running apply.
- Deciding a key clears its `failures` entry: the user has acted on the error.
- `pruneDecisions` runs after each good report: a decision or failure whose key the report no longer lists is
  dropped, since the finding left the ledger.
- Every change saves the store and writes the slot's `decisions`, `failures`, `apply` and `unseen`, then re-joins,
  since `toDecide` reads the decisions.

## Apply

`factory.apply`, refusals thrown in this order: no pick → `pickProblemText('Factory', pick)`; `status` not `ready` →
`The factory report is not ready.`; `apply.phase === 'running'` → `An apply is already running.`; no saved decision
the report lists → `No decisions to apply.`; `chat.defaultProfile(null)` null → `No profile to run the apply session.`

Steps 1 and 3 run in the same tick, before the first `await`, so the `is being applied` refusal covers every
decision in the file from the moment it is built; the write (2) and the launch (4) follow.

1. `decisionsFile(store, report, created)`: `{schema: 'factory.decisions/1', created, decisions}`, one entry per
   saved decision whose key the report lists, in report order (factories, then candidates), `reason` null when none.
   `created` is `new Date(now).toISOString()`.
2. Written with `api.data.write('apply/decisions-<stamp>.json', JSON.stringify(file, null, 2) + '\n')`, `<stamp>`
   being `created` without `-`, `:` and the milliseconds (`20261130T091500Z`). Its absolute path is
   `services.paths.join(api.dataFolder, 'apply', 'decisions-<stamp>.json')`.
3. `startApply`: `phase: 'running'`, `sessionRow: null`, `file` the relative path, one step per file entry,
   `{key, decision, result: 'pending', detail: null}`. Saved and published before the launch, so the running sheet
   shows at once.
4. `chat.launch({ projectDir: services.paths.expandTilde(strategy.value.folder, services.homeDir), profile, message: { text: strategy.value.apply.replace('{decisions}', () => absolutePath), images: [] }, unattended: true, permissions: 'auto' })`.
   The function form of `replace` keeps a `$` in the path literal; the path is not quoted, since `apply.md` reads the
   whole rest of the line as the path, spaces included. No `owner`: the row shows in Sessions like any other, so `factory.openSession` and the running sheet's link reach it.
   `permissions: 'auto'` is needed: the session reads a file outside its folder, edits and commits, and an unattended
   row denies every prompt. On resolve, `sessionRow` is the row id; saved and published.
5. A rejected launch: `phase: 'idle'`, `steps: []`, `file: null`, decisions untouched, the file deleted, and the
   channel's `toast` sends `{text: 'Apply did not start: <error>', tone: 'error', offersOpen: false}`.

### `report_factory_step`

- `REPORT_FACTORY_STEP_TOOL`: name `report_factory_step`; description `Report one decision's result while applying Factory decisions: done with the commit sha or the place it went, or failed with the error, in one line. Call it once per decision in the decisions file, as each one finishes. Only the apply session Factory started may call it.`;
  input schema `{factory: string, slug: string, result: enum ['done', 'failed'], detail: string}`, all required,
  `additionalProperties: false`.
- Contributed once at start through `sessions.contributeTools([REPORT_FACTORY_STEP_TOOL], startStepTool(deps))`,
  disposed on stop.
- **Scope**, copied from work's `jobOf`: a call is the apply's when `apply.phase === 'running'` and the session's
  `info.rowId` equals `apply.sessionRow`, or its `info.sessionId` equals
  `sessionsRowsSlot.get(apply.sessionRow)?.hostSessionId`. Any other caller gets
  `errorResult('report_factory_step answers only the apply session Factory started.')`.
- `recordStep`: a key with no step → refusal `<factory>/<slug> is not a decision in this apply.`; a bad field →
  refusal naming it. Otherwise the step takes `result` and `detail` (a later report of the same key overwrites).
  `done` deletes the key's decision and failure; `failed` sets `failures[key] = detail` and deletes the decision, so
  the finding is undecided again with its error. Answer: `textResult('Recorded.')`.

### The finish

- `chat.turnFinished` can fire while the session's subagents still run: chat emits it when the row's shown `activity`
  reaches idle (`updateActivity` in `src/plugins/chat/main/chat-sessions.ts`), and the row's running subagents and
  background tasks count only in `background` (`trackBackground`), which the emit does not read. An apply session
  that hands decisions to subagents can end a turn before they report. So the finish has two triggers, each only for
  `apply.sessionRow` while `phase === 'running'`:
  - `chat.turnFinished`: when no step is `pending`, main runs `finishApply(store, 'no result reported')`. While a step
    is `pending`, main does nothing and waits for the next turn end.
  - `chat.sessionClosed`: main runs `finishApply(store, 'no result reported')` whatever the steps hold.
  - `chat.processEnded` with `reason: 'crash'`: main runs `finishApply(store, 'apply session crashed')` whatever the
    steps hold, since no turn end follows a crash. A `stopped` or `clean` end is left to the two triggers above.
- `finishApply(store, reason)`: each `pending` step becomes `failed` with `reason` as its detail and is treated as a
  `failed` report; `phase: 'done'`. The decisions file is deleted. Main then runs the report (06's refresh).
- An apply session that ends its turn with a step unreported, and is never closed, stays `running`. The user closes
  the session to finish it, and the running sheet's `Open session` reaches it. This is the cost of the rule above: a
  finish on the first turn end would fail decisions that a subagent still carries out.
- `phase: 'done'` stays, with its steps, until the next apply replaces it; the page decides when to show the done
  sheet.
- **Restart.** At start, after `store.load()` and `chat.restored()`, a stored `running` apply: when
  `chat.profileOf(sessionRow)` is null (chat no longer holds the row, or the launch never resolved) →
  `finishApply(store, 'apply session lost')`; when `chatSessionSlot.get(sessionRow)?.activity === 'idle'` and no step
  is `pending` → `finishApply(store, 'no result reported')`; else it waits on `turnFinished` and `sessionClosed` as
  above.

## Surfacing

- **Unseen.** `FactoryState.unseen` goes up by one for each factory run that finishes while Factory mode is not
  showing, and goes to 0 when `coreModeSlot` becomes `FACTORY_MODE_QUALIFIED_ID`. There is no command for it: the
  page only reads it. The mechanism: `finishedFactoryRuns` lists one key `<taskId>/<occurrence>/<at>` per history
  entry with outcome `finished`, occurrence in the week's window, of a task whose row has a non-null `factory`.
  `unseen` is the count of those keys not in `store.seenRuns`. Whenever `coreModeSlot.get() === FACTORY_MODE_QUALIFIED_ID`
  — on that slot's change and on each join while it holds — `seenRuns` becomes the current keys and is saved. So a
  run that finishes while the mode shows is seen at once. `seenRuns` is pruned to the current keys at each join. The
  page shows `unseen` with `ModeHandle.setCount` (task 08).
- **The batch.** `today = localDay(now)` (`YYYY-MM-DD`, local). `isBatchDone(rows, tasks, now)` is true when the rows
  with a `factory`, a result other than `paused`, and a `due` on local day `today` are non-empty, none of them is
  `upcoming` or `running`, at least one is `ran`, `ran-late` or `ran-twice`, and no unpaused task of a row with a
  `factory` has a `nextOccurrence(schedule, now)` before the next local midnight: a factory task still due later
  today keeps the batch open, so the day's one toast waits for it.
- On a join where `isBatchDone` and `store.toastedDay !== today`: `toastedDay = today`; unless Factory mode is shown
  and the window is focused, main sends the channel's `toast` with
  `{text: "Today's factory runs are done.", tone: 'info', offersOpen: true}`; and when `services.window.isFocused()`
  is false, `openPendingDay = today`. Saved. The page draws the toast's Open button (task 08), which runs
  `factory.open`.
- On `coreWindowFocusedSlot` turning true: `openPendingDay === today` → `api.commands.run('factory.open')` once; when
  it resolves `ran`, `openPendingDay = null`, and when it resolves `skipped` (no page started yet) the mark stays for
  the next focus. An `openPendingDay` before today is cleared without opening.

Decisions:
- Main sends only the toast's data (`FactoryToast`). The page shows it, with an Open button when `offersOpen` is
  true, through the core toast action that task 14 adds (the user chose a toast with an Open button).
- `factory.open` runs in the page (05); main reaches it through `api.commands.run`, the route
  `src/main/page-commands.ts` serves.
- Decisions, the apply record and the surfacing marks share one store with one writer: they change together on a step
  and must agree after a restart.

GIVEN a card `retro/a` decided `approve` and a notice `watch/b` decided `keep` WHEN Apply runs THEN the file lists both, in report order, and the session launches in `~/Documents/ai` with `/wigley:factory apply <abs path>`, unattended, `permissions: 'auto'`.
GIVEN a notice the user never opened THEN it is not in the file.
GIVEN `decide` with `revert` on a card THEN it refuses `revert does not apply to a card.`
GIVEN the apply session reports `retro/a` `done` and nothing for `watch/b`, then its turn ends THEN `retro/a` has no decision and no failure, `watch/b` is undecided with failure `no result reported`, `phase` is `done`, and the report runs again.
GIVEN the apply session's turn ends while `watch/b` is still `pending` (a subagent still carries it out) THEN the apply stays `running`; WHEN `watch/b` reports `done` and the next turn ends THEN `phase` is `done`.
GIVEN a running apply with a `pending` step WHEN the apply session is closed THEN the step fails with `no result reported` and `phase` is `done`.
GIVEN another session calls `report_factory_step` THEN it gets the refusal and nothing changes.
GIVEN saved decisions WHEN the app restarts THEN they load from `store.json`.
GIVEN a running apply whose row chat no longer holds after restart THEN its pending steps fail with `apply session lost`.
GIVEN two factory runs finish while Factory mode is hidden THEN `unseen` is 2; showing the mode makes it 0.
GIVEN the last factory task due today finishes while the window is unfocused THEN one toast message is sent, and the next window focus runs `factory.open` once; a second focus that day opens nothing.

Tests:
- `decisions.test.ts`: `decide_Refusals` — one table over the five refusals (no such finding, not a decision, wrong
  pair, revert on a rejected notice, being applied) and the accepted pairs (card × approve, reject, keep; notice ×
  revert, keep), plus a decide that clears the key's failure; `undecide` — table: deletes, refused while the key is a
  running step; `decisionsFile_Entries` — table: report order, keys the report dropped left out, `''` reason → null,
  notice `keep` included, an unopened notice (no decision) left out; `recordStep_Result` — table: done clears decision
  and failure, failed sets failure and clears decision, unknown key refused, a bad field refused, overwrite; `finishApply_Pending` — pending → failed
  with the given reason, finished steps untouched; `pruneDecisions` — keys the report lacks dropped.
- `step-tool.test.ts`: `reportFactoryStep_Scope` — table: matching row id, matching host id, other session, no
  running apply; only the first two record.
- `surfacing.test.ts`: `finishedFactoryRuns_Keys` — table: finished in window counts, running or failed or outside
  the window or a row with no factory does not; `isBatchDone` — table: all ran, one upcoming, one running, only paused,
  none due today, all missed (false: none ran), one ran with another factory task due later today (false).
- `factory-store.test.ts`: a saved store loads back equal through a new store over the same memory `Files`; a
  malformed file and a file with a wrong-typed field each load empty and are not written.
- `start.test.ts` rows, on the part harness with fake chat and sessions: apply writes contract B and launches with the
  request above, with a data folder path holding a space and a `$` kept exactly in the launch text;
  `start_ApplyRefusals` — table over the five refusals in order; a rejected launch leaves `idle`, `steps: []`, the
  file deleted, decisions untouched and sends `{text: 'Apply did not start: <error>', tone: 'error', offersOpen: false}`;
  a `decide` on a file key while the launch is pending is refused `is being applied`;
  `start_ApplyFinish` — one table over the finish triggers: `turnFinished` with no step pending
  finishes and runs the report, `turnFinished` with a step pending keeps `running`, `sessionClosed` with a step
  pending finishes with `no result reported`, `processEnded` `crash` finishes with `apply session crashed`, an event
  for another row changes nothing; `start_Restart` — table: a lost row finishes with `apply session lost`, an idle row
  with no step pending finishes with `no result reported`, any other state waits; showing the mode zeroes `unseen`,
  a run finishing while it shows is seen at once, and `seenRuns` is pruned to the current keys; the batch toast
  (`{text: "Today's factory runs are done.", tone: 'info', offersOpen: true}`) sent once a day and not sent while the
  mode shows with the window focused; the open on next focus, once, kept when the command resolves `skipped`, and an
  `openPendingDay` before today cleared without opening.

Done when: `npm run typecheck` passes; the tests above pass.

Commit: one commit for the group.

## Proof

Commit app bc19db16, fix b73d1243, format b7ed3add · proof: diff read: factory-store (STORE_FILE, createFactoryStore, StoredApply), decisions (decide, undecide, pruneDecisions, decisionsFile, startApply, recordStep, finishApply), step-tool (REPORT_FACTORY_STEP_TOOL, startStepTool), surfacing (finishedFactoryRuns, isBatchDone, localDay), start.ts handlers, finish triggers, restart, toast, open on focus, joinTimer and subscriptions disposed; typecheck and oxfmt pass · concerns: task doc's GIVEN line on a turn end with watch/b pending contradicts § The finish and contract C; built § The finish. No test for runFor skipped keeping the open mark (harness answers ran). design.md § Seams lacks processEnded and the new seams (task 13). A batch toast before any page started reaches no page. decisions and start tests each build a report fixture
