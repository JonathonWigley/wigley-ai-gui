// The pure join of the factory report with `scheduling.state`: the week's window by the app's clock, one row per
// scheduled task due in it with its result, the counts, the notes, and the next instant a row would change by time
// alone (docs/features/factory/design.md § The schedule join).

import {
  DEMO_TASK_IDS,
  type RunHistoryEntry,
  type ScheduledTaskView,
} from '../../scheduling/contract';
import { latestOccurrence, nextOccurrence } from '../../scheduling/schedule';
import {
  type DecisionKey,
  decisionKey,
  type FactoryReport,
  type FactoryReportFactory,
  type FactoryState,
  type FactoryTaskResult,
  type FactoryTaskRow,
} from '../contract';

// How long after its occurrence a run may start and still be on time, and an occurrence with no run still upcoming.
export const LATE_MS = 15 * 60 * 1000;

const MINUTE_MS = 60 * 1000;

const DEMO_IDS: ReadonlySet<string> = new Set(Object.values(DEMO_TASK_IDS));

export interface JoinInput {
  tasks: readonly ScheduledTaskView[];
  report: FactoryReport | null;
  decisions: Readonly<Record<DecisionKey, unknown>>;
  now: number;
}

export interface JoinResult {
  week: FactoryState['week'];
  tasks: FactoryTaskRow[];
  nextChangeAt: number | null;
}

// A row before it is turned into a `FactoryTaskRow`: its occurrence `O`, the entries standing for `O` and the facts
// its result and note are read from.
interface JoinedRow {
  row: FactoryTaskRow;
  occurrence: number;
  // Of `O`'s entries, the running or finished ones' earliest start; null with none.
  earliestStart: number | null;
  // How many of `O`'s entries started: running or finished.
  starts: number;
  // The failed or skipped entry the result names, for its reason.
  named: RunHistoryEntry | null;
}

// The local Monday 00:00 on or before `now`.
export function weekStartOf(now: number): number {
  const date = new Date(now);
  const daysSinceMonday = (date.getDay() + 6) % 7;
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - daysSinceMonday,
  ).getTime();
}

// The local midnight `days` days after the local day holding `instant` began.
function localMidnightAfter(instant: number, days: number): number {
  const date = new Date(instant);
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + days,
  ).getTime();
}

// The first local midnight after `now`.
export function nextLocalMidnight(now: number): number {
  return localMidnightAfter(now, 1);
}

// `instant`'s local date as `YYYY-MM-DD`, the shape of a report's `week_start`.
export function localDateText(instant: number): string {
  const date = new Date(instant);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function isScheduleOccurrence(
  view: ScheduledTaskView,
  instant: number,
): boolean {
  return latestOccurrence(view.task.schedule, instant - 1, instant) === instant;
}

// The row's occurrence `O`; null when the task is not due this week. A past occurrence earlier than the task's
// `updatedAt` with no history entry is passed over: the task did not exist in that form then.
function occurrenceOf(
  view: ScheduledTaskView,
  windowEntries: readonly RunHistoryEntry[],
  weekStart: number,
  weekEnd: number,
  now: number,
): number | null {
  const { schedule, updatedAt } = view.task;
  const latest = latestOccurrence(
    schedule,
    weekStart - 1,
    Math.min(now, weekEnd - 1),
  );
  const hasEntry = (occurrence: number) =>
    windowEntries.some((entry) => entry.occurrence === occurrence);
  const isPassedOver =
    latest !== null && latest < updatedAt && !hasEntry(latest);
  if (latest !== null && !isPassedOver) {
    return latest;
  }
  const next = nextOccurrence(schedule, now);
  if (next !== null && next < weekEnd) {
    return next;
  }
  if (windowEntries.length === 0) {
    return null;
  }
  return Math.max(...windowEntries.map((entry) => entry.occurrence));
}

const hasStarted = (entry: RunHistoryEntry) =>
  entry.outcome === 'running' || entry.outcome === 'finished';

// The entries that stand for `O`: its own, else the newest manual run in the window, which is never late.
function entriesOf(
  view: ScheduledTaskView,
  windowEntries: readonly RunHistoryEntry[],
  occurrence: number,
): { entries: RunHistoryEntry[]; isStandIn: boolean } {
  const own = windowEntries.filter((entry) => entry.occurrence === occurrence);
  if (own.length > 0) {
    return { entries: own, isStandIn: false };
  }
  const manual = windowEntries
    .filter((entry) => !isScheduleOccurrence(view, entry.occurrence))
    .sort((a, b) => b.at - a.at);
  return { entries: manual.slice(0, 1), isStandIn: true };
}

function resultOf(
  view: ScheduledTaskView,
  entries: readonly RunHistoryEntry[],
  lateBy: number | null,
  occurrence: number,
  now: number,
): FactoryTaskResult {
  const has = (outcome: RunHistoryEntry['outcome']) =>
    entries.some((entry) => entry.outcome === outcome);
  if (view.task.paused) {
    return 'paused';
  }
  if (entries.filter(hasStarted).length >= 2) {
    return 'ran-twice';
  }
  if (has('running')) {
    return 'running';
  }
  if (has('finished')) {
    return lateBy !== null && lateBy > LATE_MS ? 'ran-late' : 'ran';
  }
  if (has('failed')) {
    return 'failed';
  }
  if (has('skipped')) {
    return 'skipped';
  }
  return now < occurrence + LATE_MS ? 'upcoming' : 'missed';
}

// The first report factory whose `task` is the task's name; null with no report or none.
function factoryOf(
  report: FactoryReport | null,
  name: string,
): FactoryReportFactory | null {
  return report?.factories.find((factory) => factory.task === name) ?? null;
}

// A row's `toDecide`: the queued cards of the report factory named `factory` with no decision; null with no such
// factory.
export function toDecideOf(
  report: FactoryReport | null,
  factory: string | null,
  decisions: Readonly<Record<DecisionKey, unknown>>,
): number | null {
  const named = report?.factories.find((each) => each.name === factory);
  if (factory === null || named === undefined) {
    return null;
  }
  return named.candidates.filter(
    (candidate) =>
      candidate.queue === 'card' &&
      !Object.hasOwn(decisions, decisionKey(factory, candidate.slug)),
  ).length;
}

function joinTask(
  view: ScheduledTaskView,
  input: JoinInput,
  weekStart: number,
  weekEnd: number,
): JoinedRow | null {
  const windowEntries = view.history.filter(
    (entry) => entry.occurrence >= weekStart && entry.occurrence < weekEnd,
  );
  const occurrence = occurrenceOf(
    view,
    windowEntries,
    weekStart,
    weekEnd,
    input.now,
  );
  if (occurrence === null) {
    return null;
  }
  const { entries, isStandIn } = entriesOf(view, windowEntries, occurrence);
  const started = entries.filter(hasStarted);
  const earliestStart =
    started.length === 0 ? null : Math.min(...started.map((entry) => entry.at));
  const lateBy =
    isStandIn || earliestStart === null ? null : earliestStart - occurrence;
  const result = resultOf(view, entries, lateBy, occurrence, input.now);
  const factory = factoryOf(input.report, view.task.name);
  const runs = [...windowEntries]
    .sort((a, b) => b.at - a.at)
    .map((entry) => ({
      at: new Date(entry.at).toISOString(),
      outcome: entry.outcome,
      rowId: entry.rowId,
    }));
  return {
    row: {
      taskId: view.task.id,
      name: view.task.name,
      due: new Date(occurrence).toISOString(),
      factory: factory?.name ?? null,
      result,
      runs,
      toDecide: toDecideOf(
        input.report,
        factory?.name ?? null,
        input.decisions,
      ),
    },
    occurrence,
    earliestStart,
    starts: started.length,
    named:
      entries.find(
        (entry) => entry.outcome === result && result !== 'running',
      ) ?? null,
  };
}

function noteOf(joined: JoinedRow): string | null {
  const { name, result } = joined.row;
  switch (result) {
    case 'ran-late': {
      const minutes = Math.round(
        ((joined.earliestStart ?? joined.occurrence) - joined.occurrence) /
          MINUTE_MS,
      );
      return `${name} ran ${minutes} min late.`;
    }
    case 'ran-twice':
      return joined.starts === 2
        ? `${name} started twice.`
        : `${name} started ${joined.starts} times.`;
    case 'failed':
      return `${name} failed: ${joined.named?.reason ?? 'no reason given'}.`;
    case 'skipped':
      return `${name} was skipped: ${joined.named?.reason ?? 'no reason given'}.`;
    default:
      return null;
  }
}

function unmatchedFactoryNotes(
  report: FactoryReport | null,
  taskNames: ReadonlySet<string>,
): string[] {
  return (report?.factories ?? [])
    .filter((factory) => factory.task !== null && !taskNames.has(factory.task))
    .map(
      (factory) =>
        `${factory.name} names task "${factory.task}", which no scheduled task has.`,
    );
}

// The earliest instant after `now` a row would change by time alone: a task's next occurrence in the window, an
// upcoming row turning missed, or the next local midnight.
function nextChangeOf(
  considered: readonly ScheduledTaskView[],
  joined: readonly JoinedRow[],
  now: number,
  weekEnd: number,
): number {
  const nextOccurrences = considered
    .map((view) => nextOccurrence(view.task.schedule, now))
    .filter((next): next is number => next !== null && next < weekEnd);
  const missedTurns = joined
    .filter((each) => each.row.result === 'upcoming')
    .map((each) => each.occurrence + LATE_MS);
  return Math.min(nextLocalMidnight(now), ...nextOccurrences, ...missedTurns);
}

// Every scheduled task due this week as a row, in `O` then name order, with the week's counts and notes.
export function joinSchedule(input: JoinInput): JoinResult {
  const weekStart = weekStartOf(input.now);
  const weekEnd = localMidnightAfter(weekStart, 7);
  const considered = input.tasks.filter((view) => !DEMO_IDS.has(view.task.id));
  const joined = considered
    .map((view) => joinTask(view, input, weekStart, weekEnd))
    .filter((each): each is JoinedRow => each !== null)
    .sort(
      (a, b) =>
        a.occurrence - b.occurrence || a.row.name.localeCompare(b.row.name),
    );
  const rows = joined.map((each) => each.row);
  const countOf = (results: readonly FactoryTaskResult[]) =>
    rows.filter((row) => results.includes(row.result)).length;
  const taskNames = new Set(considered.map((view) => view.task.name));
  const notes = [
    ...joined.map(noteOf).filter((note): note is string => note !== null),
    ...unmatchedFactoryNotes(input.report, taskNames),
  ];
  return {
    week: {
      start: localDateText(weekStart),
      counts: {
        scheduled: rows.length,
        ran: countOf(['ran', 'ran-late', 'ran-twice']),
        paused: countOf(['paused']),
        missed: countOf(['missed']),
      },
      notes,
    },
    tasks: rows,
    nextChangeAt: nextChangeOf(considered, joined, input.now, weekEnd),
  };
}
