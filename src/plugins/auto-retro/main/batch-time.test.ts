import { describe, expect, it } from 'vitest';
import {
  DEMO_TASK_IDS,
  type ScheduledTaskView,
  type TaskSchedule,
} from '../../scheduling/contract';
import {
  type BatchState,
  batchState,
  findRetroTask,
  retroTaskWord,
} from './batch-time';

const COMMAND = '/wigley:retro auto {sessions} --request {request}';
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

// 10 Dec 2026 (no DST change within the days used) at `hour`:`minute` local, `dayOffset` days later.
function at(dayOffset: number, hour: number, minute = 0): number {
  return new Date(2026, 11, 10 + dayOffset, hour, minute).getTime();
}

const DAILY_7: TaskSchedule = { kind: 'daily', time: '07:00' };
const SPENT_ONCE: TaskSchedule = { kind: 'once', at: '2026-10-31T07:00' };

function taskView(
  schedule: TaskSchedule,
  options: {
    id?: string;
    name?: string;
    prompt?: string;
    paused?: boolean;
    nextRun?: number | null;
  } = {},
): ScheduledTaskView {
  return {
    task: {
      id: options.id ?? 'aaaaaaaa',
      name: options.name ?? 'Retro daily',
      target: { projectDir: '/home/me/wigley-agents' },
      profile: 'work',
      prompt: options.prompt ?? '/wigley:retro',
      schedule,
      controls: {},
      paused: options.paused ?? false,
      attended: false,
      updatedAt: at(-60, 0),
    },
    nextRun: options.nextRun ?? null,
    history: [],
  };
}

const daily = taskView(DAILY_7);
const pausedDaily = taskView(DAILY_7, { paused: true });
const spentOnce = taskView(SPENT_ONCE, { name: 'Retro once' });

// Catches a missed lead (batch time read as the occurrence), an exclusive batch-time bound, `served` started at now
// instead of the latest passed occurrence, a pause check ahead of the `served` start, missed occurrences replayed one
// by one instead of collapsed, and a held state that drops the `served` it was given.
describe('batchState', () => {
  it.each<{
    name: string;
    task: ScheduledTaskView | null;
    served: number | null;
    leadMs: number;
    now: number;
    expected: BatchState;
  }>([
    {
      name: 'no task',
      task: null,
      served: null,
      leadMs: HOUR,
      now: at(0, 15),
      expected: {
        kind: 'held',
        reason: 'no scheduled task runs /wigley:retro',
        served: null,
      },
    },
    {
      name: 'paused, first found',
      task: pausedDaily,
      served: null,
      leadMs: HOUR,
      now: at(0, 15),
      expected: {
        kind: 'held',
        reason: 'the scheduled retro "Retro daily" is paused',
        served: at(0, 7),
      },
    },
    {
      name: 'first found before the batch time',
      task: daily,
      served: null,
      leadMs: HOUR,
      now: at(0, 5, 30),
      expected: { kind: 'waits', at: at(0, 6), served: at(-1, 7) },
    },
    {
      name: 'first found after the batch time',
      task: daily,
      served: null,
      leadMs: HOUR,
      now: at(0, 6, 30),
      expected: { kind: 'waits', at: at(1, 6), served: at(0, 7) },
    },
    {
      name: 'batch time passed',
      task: daily,
      served: at(-1, 7),
      leadMs: HOUR,
      now: at(0, 6, 10),
      expected: { kind: 'due', occurrence: at(0, 7), served: at(-1, 7) },
    },
    {
      name: 'missed days collapse',
      task: daily,
      served: at(-3, 7),
      leadMs: HOUR,
      now: at(0, 15),
      expected: { kind: 'due', occurrence: at(0, 7), served: at(-3, 7) },
    },
    {
      name: 'exactly the batch time',
      task: daily,
      served: at(-1, 7),
      leadMs: HOUR,
      now: at(0, 6),
      expected: { kind: 'due', occurrence: at(0, 7), served: at(-1, 7) },
    },
    {
      name: 'no lead, a minute early',
      task: daily,
      served: at(-1, 7),
      leadMs: 0,
      now: at(0, 6, 59),
      expected: { kind: 'waits', at: at(0, 7), served: at(-1, 7) },
    },
    {
      name: 'once task 40 days ago, first found',
      task: spentOnce,
      served: null,
      leadMs: HOUR,
      now: at(0, 15),
      expected: {
        kind: 'held',
        reason: 'the scheduled retro "Retro once" has no next run',
        served: at(0, 15),
      },
    },
    {
      name: 'no task keeps served',
      task: null,
      served: at(-2, 7),
      leadMs: HOUR,
      now: at(0, 15),
      expected: {
        kind: 'held',
        reason: 'no scheduled task runs /wigley:retro',
        served: at(-2, 7),
      },
    },
    {
      name: 'paused keeps served',
      task: pausedDaily,
      served: at(-2, 7),
      leadMs: HOUR,
      now: at(0, 15),
      expected: {
        kind: 'held',
        reason: 'the scheduled retro "Retro daily" is paused',
        served: at(-2, 7),
      },
    },
    {
      name: 'spent once keeps served',
      task: spentOnce,
      served: at(-2, 7),
      leadMs: HOUR,
      now: at(0, 15),
      expected: {
        kind: 'held',
        reason: 'the scheduled retro "Retro once" has no next run',
        served: at(-2, 7),
      },
    },
    {
      name: 'today already served',
      task: daily,
      served: at(0, 7),
      leadMs: HOUR,
      now: at(0, 6, 40),
      expected: { kind: 'waits', at: at(1, 6), served: at(0, 7) },
    },
  ])('$name', ({ task, served, leadMs, now, expected }) => {
    expect(batchState({ task, command: COMMAND, served, leadMs, now })).toEqual(
      expected,
    );
  });
});

describe('retroTaskWord', () => {
  it('is the command up to its first whitespace', () => {
    expect(retroTaskWord(COMMAND)).toBe('/wigley:retro');
  });
});

// Catches a paused task winning, an untrimmed prompt match, a latest-next-run or highest-id pick, a prefix match, and
// a demo task matching.
describe('findRetroTask', () => {
  it.each<{
    name: string;
    tasks: ScheduledTaskView[];
    expected: string | null;
  }>([
    {
      name: 'unpaused wins, prompt trimmed',
      tasks: [
        taskView(DAILY_7, { id: 'aaaaaaaa', paused: true }),
        taskView(DAILY_7, { id: 'bbbbbbbb', prompt: ' /wigley:retro ' }),
      ],
      expected: 'bbbbbbbb',
    },
    {
      name: 'soonest next run',
      tasks: [
        taskView(DAILY_7, { id: 'aaaaaaaa', nextRun: at(1, 7) }),
        taskView(DAILY_7, { id: 'bbbbbbbb', nextRun: at(0, 7) }),
      ],
      expected: 'bbbbbbbb',
    },
    {
      name: 'a next run beats none',
      tasks: [
        taskView(DAILY_7, { id: 'aaaaaaaa', nextRun: null }),
        taskView(DAILY_7, { id: 'bbbbbbbb', nextRun: at(1, 7) }),
      ],
      expected: 'bbbbbbbb',
    },
    {
      name: 'lowest id on equal next runs',
      tasks: [
        taskView(DAILY_7, { id: 'bbbbbbbb', nextRun: at(0, 7) }),
        taskView(DAILY_7, { id: 'aaaaaaaa', nextRun: at(0, 7) }),
      ],
      expected: 'aaaaaaaa',
    },
    {
      name: 'another prompt or a demo task',
      tasks: [
        taskView(DAILY_7, { prompt: '/wigley:retro backfill 3' }),
        taskView(DAILY_7, { id: DEMO_TASK_IDS.triage }),
      ],
      expected: null,
    },
    { name: 'no tasks', tasks: [], expected: null },
  ])('$name', ({ tasks, expected }) => {
    expect(findRetroTask(tasks, COMMAND)?.task.id ?? null).toBe(expected);
  });
});
