import {
  DEMO_TASK_IDS,
  type ScheduledTaskView,
} from '../../scheduling/contract';
import { latestOccurrence, nextOccurrence } from '../../scheduling/schedule';

// How far back `served` starts when the queue first finds the scheduled retro.
const SERVED_LOOKBACK_MS = 31 * 24 * 60 * 60 * 1000;

const DEMO_IDS: ReadonlySet<string> = new Set(Object.values(DEMO_TASK_IDS));

// `served`: the occurrence the last batch served, epoch ms; null in `held` only when no task was ever found.
export type BatchState =
  | { kind: 'held'; reason: string; served: number | null }
  | { kind: 'waits'; at: number; served: number }
  | { kind: 'due'; occurrence: number; served: number };

export function retroTaskWord(command: string): string {
  return command.trimStart().split(/\s/, 1)[0];
}

function compareCandidates(a: ScheduledTaskView, b: ScheduledTaskView): number {
  if (a.task.paused !== b.task.paused) {
    return a.task.paused ? 1 : -1;
  }
  if (a.nextRun !== b.nextRun) {
    if (a.nextRun === null) {
      return 1;
    }
    if (b.nextRun === null) {
      return -1;
    }
    return a.nextRun - b.nextRun;
  }
  return a.task.id < b.task.id ? -1 : a.task.id > b.task.id ? 1 : 0;
}

export function findRetroTask(
  tasks: readonly ScheduledTaskView[],
  command: string,
): ScheduledTaskView | null {
  const word = retroTaskWord(command);
  const matches = tasks.filter(
    (view) => !DEMO_IDS.has(view.task.id) && view.task.prompt.trim() === word,
  );
  return matches.toSorted(compareCandidates)[0] ?? null;
}

// An occurrence's batch time is `leadMs` before it.
export function batchState(input: {
  task: ScheduledTaskView | null;
  command: string;
  served: number | null;
  leadMs: number;
  now: number;
}): BatchState {
  const { task, command, leadMs, now } = input;
  if (task === null) {
    return {
      kind: 'held',
      reason: `no scheduled task runs ${retroTaskWord(command)}`,
      served: input.served,
    };
  }
  const { schedule, name, paused } = task.task;
  const batchTimePassedBy = now + leadMs;
  const served =
    input.served ??
    latestOccurrence(schedule, now - SERVED_LOOKBACK_MS, batchTimePassedBy) ??
    now;
  if (paused) {
    return {
      kind: 'held',
      reason: `the scheduled retro "${name}" is paused`,
      served,
    };
  }
  const occurrence = latestOccurrence(schedule, served, batchTimePassedBy);
  if (occurrence !== null) {
    return { kind: 'due', occurrence, served };
  }
  const next = nextOccurrence(schedule, served);
  if (next === null) {
    return {
      kind: 'held',
      reason: `the scheduled retro "${name}" has no next run`,
      served,
    };
  }
  return { kind: 'waits', at: next - leadMs, served };
}
