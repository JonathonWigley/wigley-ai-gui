# 06 — Factory main: binding, report runs, schedule join, state slot

Status: done
Type: Batch
Rung: deep · crosses processes and async: a python run, file watches with debounce, the contributions registry and scheduling's slot, joined on a clock
Wave: 2 · Depends on: 05
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/factory/main/factory-reader.ts` · test `src/plugins/factory/main/factory-reader.test.ts`
- create `src/plugins/factory/main/report-run.ts` · test `src/plugins/factory/main/report-run.test.ts`
- create `src/plugins/factory/main/schedule-join.ts` · test `src/plugins/factory/main/schedule-join.test.ts`
- create `src/plugins/factory/main/start.ts` · test `src/plugins/factory/main/start.test.ts`
- modify `src/shared/error-text.ts` (gains `isStoppedRun`, moved from the docs plugin)
- modify `src/plugins/docs/main/index-sources.ts` (imports `isStoppedRun` from there)

Consumes:
- `FactoryContribution`, `FeatureKey` `'factory'` ← 05 (`src/contracts/contributions.ts`)
- `FactoryReport`, `FactoryState`, `FactoryTaskRow`, `FactoryTaskResult`, `FactoryDecision`, `DecisionKey`,
  `decisionKey`, `factoryStateSlot`, `FACTORY_REPORT_SCHEMA`, `FactoryChannel`, `factoryManifest` ← 05
- `contributionsMainKey` → `registerFeature`, `strategies`, `onChanged`, `ready`; `pickStrategy`, `pickProblemText`,
  `FeatureReader`, `Strategy` (`src/plugins/contributions/contract.ts`)
- `schedulingStateSlot`, `ScheduledTaskView`, `RunHistoryEntry`, `DEMO_TASK_IDS` (`src/plugins/scheduling/contract.ts`);
  `nextOccurrence`, `latestOccurrence` (`src/plugins/scheduling/schedule.ts`)
- `MainServices.processes.resolveProgram('python')` and `.run` (`src/contracts/processes.ts`), `programNotFoundMessage`
  (`src/shared/program-lookup.ts`), `MainServices.files.stat` / `.watch` with `onMissed` (`src/contracts/files.ts`),
  `services.timers`, `services.clock`, `services.paths.join` / `.expandTilde`
- `isJsonObject`, `isNonEmptyString`, `isStringArray` (`src/shared/json.ts`), `errorText` (`src/shared/error-text.ts`)

Produces:
- `export const factoryReader: FeatureReader<FactoryContribution>` in `factory-reader.ts`
- `export type ReportOutcome = { ok: true; report: FactoryReport } | { ok: false; error: string }` and
  `export function readReport(stdout: string): ReportOutcome` and
  `export async function runReport(deps: ReportRunDeps, script: string): Promise<ReportOutcome>` in `report-run.ts`
- `export function weekStartOf(now: number): number`,
  `export interface JoinInput { tasks: readonly ScheduledTaskView[]; report: FactoryReport | null; decisions: Readonly<Record<DecisionKey, unknown>>; now: number }`,
  `export interface JoinResult { week: FactoryState['week']; tasks: FactoryTaskRow[]; nextChangeAt: number | null }`,
  `export function joinSchedule(input: JoinInput): JoinResult` in `schedule-join.ts`
- `export const factoryMainPart: MainPart<typeof factoryManifest>` in `start.ts`, which publishes `factoryStateSlot`
  and handles `factory.refresh`; task 07 adds `decide`, `undecide`, `apply` and the store to it.

## The binding

- `start` registers `contributions.registerFeature('factory', factoryReader)` and disposes it on stop, as
  `src/plugins/auto-retro/main/start.ts` does. The pick is `pickStrategy(contributions.strategies<FactoryContribution>('factory'), api.settings().strategy)`,
  read again on `contributions.onChanged('factory', …)` and `api.onSettingsChanged`; a changed pick runs the report.
- `factoryReader.label` is `Factory`. `read(section)` is pure and refuses with every reason at once:
  - not an object → `"factory" is not an object`
  - `report` not a non-empty string → `report: not a non-empty string`; absolute, starting `~`, or holding a `..`
    segment → `report: not a path inside the plugin`
  - `apply` not a non-empty string → `apply: not a non-empty string`; holding `{decisions}` other than once →
    `apply: holds {decisions} N times, not once`; nothing before it → `apply: has no text before {decisions}`
    (the same rules as `commandReasons` in `retro-reader.ts`, with `{decisions}`)
  - `folder` not a non-empty string → `folder: not a non-empty string`
  - `label` present and not a string → `label: not a string`

  It keeps `label`, `report`, `apply` and `folder` and drops every other key. A refused section is the registry's
  config problem; Factory adds none of its own.
- With no pick, `status` is `unbound`, `error` is `pickProblemText('Factory', pick)`, `report` is null, no script runs
  and every watch is disposed; the schedule join still runs, so the table lists the week's tasks.

## Report runs

- The script is `services.paths.join(strategy.source.root, strategy.value.report)`. A `files.stat` that is null or a
  folder fails the run with `report.py not found: <path>`.
- `runReport` runs `<python.command> <...python.args> -X utf8 <script> report` through `processes.run` with
  `timeoutMs: 60_000`, the shape of `runScript` in `src/plugins/docs/main/index-sources.ts`. That is contract D's
  `python3 <report path> report`: `resolveProgram('python')` is the app's one route to Python (the `programs.python`
  setting first, then the platform's candidates, `python3` on macOS), and no shebang or exec bit is needed.
  Outcomes:

  | Case | Outcome |
  |---|---|
  | `resolveProgram('python')` null | error `programNotFoundMessage('python')` |
  | `timedOut` | error `report.py timed out after 60 s` |
  | exit 2 (the script's refusal) | error: stderr's last non-empty line, else `report.py refused with no reason` |
  | any other non-zero exit | error: stderr's last non-empty line, else `report.py exited <code>` |
  | exit 0 | `readReport(stdout)` |
  | `run` rejects with `Stopped …` | rethrows; the caller drops it with `isStoppedRun`, which this task moves unchanged from `src/plugins/docs/main/index-sources.ts` to `src/shared/error-text.ts` as an export, the docs plugin importing it from there |
  | `run` rejects otherwise | error `errorText(error)` |

  Each failure is logged as `report.py: <error>`.
- `readReport` checks the top level only and trusts the rest of contract A: JSON that does not parse →
  `report.py printed no JSON`; `schema` other than `factory.report/1` → `report.py printed schema <schema>, not factory.report/1`;
  `generated` and `week_start` not strings, `watch` not a string array, `factories` or `blockers` not arrays, or a
  factory without a string `name` or with `candidates` or `runs` not arrays → `report.py printed a report missing <field>`.
- Runs are serial: a request while one runs marks one more run after it, never two at once.
- Each run carries a generation number, raised by a pick change, an unbound pick and `stop`. A run that ends under an
  older generation is ignored, its result never written, and the raise clears the one-more mark. `runReport` takes an
  `AbortSignal` passed to `processes.run`, and the raise aborts the run in flight.
- State on a run's end: ok → `status: 'ready'`, `error: null`, `report` the new one; failure → `status: 'error'`,
  `error` the outcome's text, `report` the last good one kept (null when none). Before the first run ends after
  start or a new pick, `status` is `loading`.
- **Day rerun**, the one rule: when the join's timer fires at a local midnight, main runs the report when the held
  report is null or its `week_start` differs from `weekStartOf(now)` as `YYYY-MM-DD` (local). This fixes a report
  printed in another week, and retries a first run that failed: with no good report there is no watch set, so the
  retry comes at the next midnight, on `factory.refresh`, or on a pick change.

## Watching

- After each good report, main watches each `watch` path that `files.stat` finds as a folder, with
  `files.watch(path, onChange, { recursive: true, onMissed: onChange, onError })`; a missing path is skipped and
  logged once per report as `not watched (missing): <path>`. `files.watch` makes a missing folder, so it is never
  called on one.
- `recursive: true` is what catches a change under a ledger's `candidates/` subfolder; a test row pins it.
- The watch set is replaced only when the sorted list of paths changes; the old watches are disposed first.
- `onChange` (re)arms one `services.timers` timer of **2000 ms**; when it fires, main runs the report. A burst of
  writes from one ledger update makes one run.
- `onError` logs `watch failed: <path>` and runs the report once, which re-watches.

## The schedule join

`joinSchedule` is pure; `start` calls it with `api.state.read(schedulingStateSlot).get()?.tasks ?? []`, the current
report, the decisions (empty in this task; 07 passes the store's) and `services.clock.now()`, on every change of the
report, the scheduling slot, the decisions, and when its timer fires. Rules, each a pinned value:

- **Week.** `weekStartOf(now)` is the local Monday 00:00 on or before `now`; the window is `[weekStart, weekStart + 7 days)`,
  built with `new Date(y, m, d + 7)` so a DST change keeps local midnights.
- **Tasks considered.** Every `ScheduledTaskView` whose `task.id` is not a `DEMO_TASK_IDS` value.
- **Due this week.** A task is due when `latestOccurrence(schedule, weekStart - 1, min(now, weekEnd - 1))` is
  non-null, or `nextOccurrence(schedule, now)` is below `weekEnd`, or any history entry's `occurrence` lies in the
  window. A task with none of these gets no row.
- **The row's occurrence `O`** (`due`, as `new Date(O).toISOString()`): the latest occurrence at or before now in
  the window, else the first after now in the window, else the newest history entry's `occurrence` in the window.
  A schedule occurrence earlier than the task's `updatedAt` with no history entry is passed over (the task did not
  exist in that form then, so it is not missable): `O` is then the next one. The task file holds only `updatedAt`,
  which every edit moves, so an edit after a real miss also hides that miss; that limit is accepted.
- **Order.** Rows sort by `O`, then by `name`.
- **Entries.** `runs` lists every history entry whose `occurrence` lies in the window, newest `at` first, as
  `{at: ISO, outcome, rowId}`. The entries **of `O`** are those with `occurrence === O`. An entry whose occurrence is
  no schedule occurrence (`latestOccurrence(schedule, occ - 1, occ) !== occ`) is a manual run; when `O` has no entry,
  the newest manual run in the window stands in for `O` and is never late.
- **Result**, first match wins, `LATE_MS = 15 * 60 * 1000`:

  | Result | When |
  |---|---|
  | `paused` | `task.paused` |
  | `ran-twice` | two or more entries of `O` have outcome `running` or `finished` |
  | `running` | an entry of `O` has outcome `running` |
  | `ran-late` | an entry of `O` finished, and the earliest `at` among `O`'s running-or-finished entries is more than `LATE_MS` after `O` |
  | `ran` | an entry of `O` finished |
  | `failed` | an entry of `O` failed |
  | `skipped` | an entry of `O` was skipped |
  | `upcoming` | no entry of `O`, and `now < O + LATE_MS` |
  | `missed` | no entry of `O`, and `now >= O + LATE_MS` |

- **Factory.** `factory` is the name of the report factory whose `task` equals the task's `name`, exact; the first in
  report order when two do. Null with no report.
- **To decide.** For a row with a factory: its candidates with `queue === 'card'` whose
  `decisionKey(factory, slug)` is not in `decisions`. Null for a row with no factory.
- **Counts.** `scheduled`: rows; `ran`: rows `ran`, `ran-late` or `ran-twice`; `paused` and `missed`: rows with that
  result.
- **Notes**, in row order, then the unmatched factories in report order:
  - `ran-late`: `<name> ran <m> min late.`, `m` = rounded minutes from `O` to the earliest start
  - `ran-twice`: `<name> started twice.`, or `<name> started <n> times.` for three or more
  - `failed`: `<name> failed: <reason>.`, the entry's `reason`, else `no reason given`
  - `skipped`: `<name> was skipped: <reason>.`, likewise
  - a report factory with a non-null `task` no scheduled task is named: `<factory> names task "<task>", which no scheduled task has.`
- **nextChangeAt.** The earliest instant after `now` among every considered task's `nextOccurrence(schedule, now)`
  (inside the window), each `upcoming` row's `O + LATE_MS`, and the next local midnight: `O` moves at each occurrence
  of a task that runs several times a day. `start` arms one `services.timers` timer for it after each join, replacing
  the last; a midnight firing applies the Day rerun rule above.

## The state slot

`start` publishes `factoryStateSlot` once at start and writes the whole `FactoryState` on each change: `status`,
`error`, `week`, `tasks`, `report`, and, until 07 fills them, `decisions: {}`, `failures: {}`,
`apply: {phase: 'idle', sessionRow: null, steps: []}` and `unseen: 0`. `factory.refresh` runs the report, as a pick
change does.

Decisions:
- The join reads only `scheduling.state` (`reads.main: ['scheduling']`): a switched-off scheduling plugin reads
  `undefined`, which is no tasks.
- The app's clock sets the week, not `week_start`; the report's `week_start` only tells main a report is stale. One
  truth for the window, and a report printed late on a Sunday cannot hold Monday's board.
- No special case for the self-test or a drive run here: task 09 sets their fixture through the same `runReport`
  path or its deps.

GIVEN a weekly task due Mon 09:00 with one `finished` entry of that occurrence started 09:05 WHEN joined at 10:00 THEN its result is `ran`.
GIVEN the same entry started 09:20 THEN `ran-late`, and the note reads `<name> ran 20 min late.`
GIVEN two entries of one occurrence, `finished` and `running` THEN `ran-twice` (it is checked before `running`).
GIVEN a paused task with a finished run THEN `paused`.
GIVEN no entry and `now` 09:14 THEN `upcoming`, `nextChangeAt` 09:15; at 09:15 THEN `missed`.
GIVEN only a Run now entry `finished` an hour after `O` THEN `ran`, not late.
GIVEN report factory `retro` with `task: 'Retro weekly'` and two `card` candidates, one decided THEN that row's `toDecide` is 1; a task no factory names has `toDecide` null.
GIVEN `report.py` exits 2 with stderr `doc-trial is not signed in` THEN `status: 'error'`, `error: 'doc-trial is not signed in'`, and the last good report stays.
GIVEN three writes under a watched folder within 2 s THEN one report run follows.

Tests:
- `schedule-join.test.ts`: `joinSchedule_Result` — one table, a row per result above and the twice, late-boundary
  (exactly 15 min is `ran`, 15 min + 1 ms is `ran-late`), manual stand-in and paused-overrides cases; each row asserts
  the result; include finished+running (`ran-twice`) and an occurrence before `updatedAt` passed over.
  `joinSchedule_Rows` — table: a demo task and a task with no occurrence, history or next in the window get no row;
  rows sort by `O` then name; `runs` keeps only window entries, newest `at` first, with `rowId`.
  `joinSchedule_NextChangeAt` — table: an hourly task joined at 09:30 gives 10:00; an `upcoming` row gives `O + 15 min`;
  nothing else gives the next midnight. `joinSchedule_CountsAndNotes` — one fixture week asserting the four counts and the notes array verbatim.
  `joinSchedule_FactoryAndToDecide` — table: matched, two factories naming one task (the first in report order),
  unmatched (note), no report (null), decided cards subtracted, notices never counted. `weekStartOf` — table: a Monday 00:00, a Sunday 23:59, a Wednesday, across a DST change.
- `factory-reader.test.ts`: `factoryReader_Read` — table of sections → the reasons list or the kept value, an
  absolute and a `..` `report` included; the shape of `retro-reader.test.ts`.
- `report-run.test.ts`: `runReport_Outcome` — table over the cases above, through a fake `ProcessRunner`;
  `readReport_TopLevel` — table of stdout → outcome.
- `start.test.ts`, through the plugin part harness (`src/shared/plugin-part-harness.test-support.ts`) as
  `auto-retro/main/start.test.ts` uses it: no pick → `unbound` with the problem text and no run; a pick → `loading`
  then `ready`; a failed run keeps the last report; a watched change debounces to one run (fake timers); a write to `<ledger>/candidates/<slug>.json` under a watched
  ledger folder runs the report; a
  scheduling slot change re-joins without a run; a refresh while a run is in flight makes exactly one more run after it;
  a pick change mid-run ignores the old run's output and shows `loading` for the new pick; a missing watch path is
  skipped and logged once; the watch set is not replaced when the path list is unchanged; `onError` runs the report
  once; a fake clock across Sunday to Monday midnight runs the report then, and a midnight inside the week with a
  current report does not; the join timer re-arms after each join.

Done when: `npm run typecheck` passes; the tests above pass.

Commit: one commit for the group.

## Proof

Commit app ba819d8a · proof: diff read: factory-reader, report-run (runReport, readReport, REPORT_TIMEOUT_MS), schedule-join (joinSchedule, weekStartOf, nextLocalMidnight), start.ts factoryMainPart with stub decide/undecide/apply; error-text isStoppedRun, lastNonEmptyLine; typecheck passes · concerns: applyReasons duplicates retro's commandReasons; lastLine copies remain in other plugins; joinTimer not cleared on dispose; scheduling.on disposable not disposed explicitly
