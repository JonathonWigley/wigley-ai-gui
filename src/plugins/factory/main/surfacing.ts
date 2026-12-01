// The pure reads behind Factory's surfacing: the week's finished factory runs that count toward `unseen`, and
// whether today's batch of factory runs is done (docs/features/factory/design.md § How it surfaces).

import type { ScheduledTaskView } from '../../scheduling/contract';
import { nextOccurrence } from '../../scheduling/schedule';
import type { FactoryTaskRow } from '../contract';
import { localDateText, nextLocalMidnight, weekStartOf } from './schedule-join';

const HALF_DAY_MS = 12 * 60 * 60 * 1000;

// `ms`'s local day as `YYYY-MM-DD`.
export const localDay: (ms: number) => string = localDateText;

const factoryTaskIds = (rows: readonly FactoryTaskRow[]): Set<string> =>
  new Set(rows.filter((row) => row.factory !== null).map((row) => row.taskId));

// One key `<taskId>/<occurrence>/<at>` per `finished` history entry whose occurrence falls in the week starting at
// `weekStart` (local Monday 00:00), of a task whose row a factory backs.
export function finishedFactoryRuns(
  tasks: readonly ScheduledTaskView[],
  rows: readonly FactoryTaskRow[],
  weekStart: number,
): string[] {
  // Noon a week on lands in the next week's Monday whatever a clock change did in between.
  const weekEnd = weekStartOf(
    weekStart + 7 * 24 * 60 * 60 * 1000 + HALF_DAY_MS,
  );
  const backed = factoryTaskIds(rows);
  return tasks
    .filter((view) => backed.has(view.task.id))
    .flatMap((view) =>
      view.history
        .filter(
          (entry) =>
            entry.outcome === 'finished' &&
            entry.occurrence >= weekStart &&
            entry.occurrence < weekEnd,
        )
        .map((entry) => `${view.task.id}/${entry.occurrence}/${entry.at}`),
    );
}

const RAN: readonly FactoryTaskRow['result'][] = [
  'ran',
  'ran-late',
  'ran-twice',
];

// Whether today's factory batch is done: the unpaused factory rows due today are some, none of them is upcoming or
// holds a running run (a `ran-twice` row may), at least one ran, and no unpaused factory task has another occurrence
// before the next local midnight.
export function isBatchDone(
  rows: readonly FactoryTaskRow[],
  tasks: readonly ScheduledTaskView[],
  now: number,
): boolean {
  const today = localDay(now);
  const dueToday = rows.filter(
    (row) =>
      row.factory !== null &&
      row.result !== 'paused' &&
      localDay(Date.parse(row.due)) === today,
  );
  const isAnyUnsettled = dueToday.some(
    (row) =>
      row.result === 'upcoming' ||
      row.result === 'running' ||
      row.runs.some((run) => run.outcome === 'running'),
  );
  const isAnyRan = dueToday.some((row) => RAN.includes(row.result));
  const midnight = nextLocalMidnight(now);
  const backed = factoryTaskIds(rows);
  const isAnyDueLaterToday = tasks.some((view) => {
    const next = nextOccurrence(view.task.schedule, now);
    return (
      backed.has(view.task.id) &&
      !view.task.paused &&
      next !== null &&
      next < midnight
    );
  });
  return (
    dueToday.length > 0 && !isAnyUnsettled && isAnyRan && !isAnyDueLaterToday
  );
}
