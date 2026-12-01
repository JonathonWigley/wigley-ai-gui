import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  RunHistoryEntry,
  ScheduledTaskView,
  TaskSchedule,
} from '../../scheduling/contract';
import type { FactoryTaskResult, FactoryTaskRow } from '../contract';
import { finishedFactoryRuns, isBatchDone } from './surfacing';

let savedZone: string | undefined;

beforeAll(() => {
  savedZone = process.env.TZ;
  process.env.TZ = 'UTC';
});

afterAll(() => {
  if (savedZone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = savedZone;
  }
});

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// Monday 30 November 2026, 00:00 UTC.
const WEEK_START = Date.parse('2026-11-30T00:00:00Z');
const MONDAY_9 = WEEK_START + 9 * HOUR;
const MONDAY_NOON = WEEK_START + 12 * HOUR;

function taskView(
  id: string,
  schedule: TaskSchedule,
  options: { paused?: boolean; history?: RunHistoryEntry[] } = {},
): ScheduledTaskView {
  return {
    task: {
      id,
      name: `Task ${id}`,
      target: { projectDir: '/home/me/project' },
      profile: 'work',
      prompt: 'run',
      schedule,
      controls: {},
      paused: options.paused ?? false,
      attended: false,
      updatedAt: WEEK_START - 30 * DAY,
    },
    nextRun: null,
    history: options.history ?? [],
  };
}

function entry(
  occurrence: number,
  outcome: RunHistoryEntry['outcome'],
): RunHistoryEntry {
  return {
    taskId: 'a1b2c3d4',
    occurrence,
    at: occurrence + 2 * 60 * 1000,
    outcome,
    reason: null,
    rowId: null,
    processId: null,
    viewed: false,
  };
}

function row(
  taskId: string,
  due: number,
  result: FactoryTaskResult,
  factory: string | null = 'retro',
  runs: FactoryTaskRow['runs'] = [],
): FactoryTaskRow {
  return {
    taskId,
    name: `Task ${taskId}`,
    due: new Date(due).toISOString(),
    factory,
    result,
    runs,
    toDecide: factory === null ? null : 0,
  };
}

const WEEKLY_MONDAY_9: TaskSchedule = { kind: 'weekly', day: 1, time: '09:00' };

describe('finishedFactoryRuns', () => {
  it.each<{
    case: string;
    history: RunHistoryEntry[];
    factory: string | null;
    expected: string[];
  }>([
    {
      case: 'a finished run in the week counts',
      history: [entry(MONDAY_9, 'finished')],
      factory: 'retro',
      expected: [`a1b2c3d4/${MONDAY_9}/${MONDAY_9 + 2 * 60 * 1000}`],
    },
    {
      case: 'a running run',
      history: [entry(MONDAY_9, 'running')],
      factory: 'retro',
      expected: [],
    },
    {
      case: 'a failed run',
      history: [entry(MONDAY_9, 'failed')],
      factory: 'retro',
      expected: [],
    },
    {
      case: 'a run of the week before',
      history: [entry(WEEK_START - 15 * HOUR, 'finished')],
      factory: 'retro',
      expected: [],
    },
    {
      case: 'a run of the week after',
      history: [entry(WEEK_START + 7 * DAY + 9 * HOUR, 'finished')],
      factory: 'retro',
      expected: [],
    },
    {
      case: 'a run of a task no factory backs',
      history: [entry(MONDAY_9, 'finished')],
      factory: null,
      expected: [],
    },
  ])('finishedFactoryRuns_Keys: $case', ({ history, factory, expected }) => {
    const tasks = [taskView('a1b2c3d4', WEEKLY_MONDAY_9, { history })];
    const rows = [row('a1b2c3d4', MONDAY_9, 'ran', factory)];

    expect(finishedFactoryRuns(tasks, rows, WEEK_START)).toEqual(expected);
  });
});

describe('isBatchDone', () => {
  const HOURLY: TaskSchedule = { kind: 'hourly', minute: 0 };

  it.each<{
    case: string;
    tasks: ScheduledTaskView[];
    rows: FactoryTaskRow[];
    expected: boolean;
  }>([
    {
      case: 'every factory task due today ran',
      tasks: [
        taskView('aaaa0001', WEEKLY_MONDAY_9),
        taskView('aaaa0002', WEEKLY_MONDAY_9),
      ],
      rows: [
        row('aaaa0001', MONDAY_9, 'ran'),
        row('aaaa0002', MONDAY_9, 'ran-late'),
      ],
      expected: true,
    },
    {
      case: 'one is upcoming',
      tasks: [
        taskView('aaaa0001', WEEKLY_MONDAY_9),
        taskView('aaaa0002', WEEKLY_MONDAY_9),
      ],
      rows: [
        row('aaaa0001', MONDAY_9, 'ran'),
        row('aaaa0002', MONDAY_9, 'upcoming'),
      ],
      expected: false,
    },
    {
      case: 'one is running',
      tasks: [
        taskView('aaaa0001', WEEKLY_MONDAY_9),
        taskView('aaaa0002', WEEKLY_MONDAY_9),
      ],
      rows: [
        row('aaaa0001', MONDAY_9, 'ran-twice'),
        row('aaaa0002', MONDAY_9, 'running'),
      ],
      expected: false,
    },
    {
      case: 'one ran twice, its second run still running',
      tasks: [
        taskView('aaaa0001', WEEKLY_MONDAY_9),
        taskView('aaaa0002', WEEKLY_MONDAY_9),
      ],
      rows: [
        row('aaaa0001', MONDAY_9, 'ran'),
        row('aaaa0002', MONDAY_9, 'ran-twice', 'retro', [
          {
            at: new Date(MONDAY_NOON).toISOString(),
            outcome: 'running',
            rowId: 'row-2',
          },
          {
            at: new Date(MONDAY_9).toISOString(),
            outcome: 'finished',
            rowId: 'row-1',
          },
        ]),
      ],
      expected: false,
    },
    {
      case: 'only paused tasks are due today',
      tasks: [taskView('aaaa0001', WEEKLY_MONDAY_9, { paused: true })],
      rows: [row('aaaa0001', MONDAY_9, 'paused')],
      expected: false,
    },
    {
      case: 'none is due today',
      tasks: [taskView('aaaa0001', { kind: 'weekly', day: 2, time: '09:00' })],
      rows: [row('aaaa0001', MONDAY_9 + DAY, 'upcoming')],
      expected: false,
    },
    {
      case: 'every one was missed, so none ran',
      tasks: [taskView('aaaa0001', WEEKLY_MONDAY_9)],
      rows: [row('aaaa0001', MONDAY_9, 'missed')],
      expected: false,
    },
    {
      case: 'a task no factory backs is still upcoming',
      tasks: [
        taskView('aaaa0001', WEEKLY_MONDAY_9),
        taskView('aaaa0002', HOURLY),
      ],
      rows: [
        row('aaaa0001', MONDAY_9, 'ran'),
        row('aaaa0002', MONDAY_NOON, 'upcoming', null),
      ],
      expected: true,
    },
    {
      case: 'one ran and another factory task is due later today',
      tasks: [
        taskView('aaaa0001', WEEKLY_MONDAY_9),
        taskView('aaaa0002', HOURLY),
      ],
      rows: [
        row('aaaa0001', MONDAY_9, 'ran'),
        row('aaaa0002', MONDAY_NOON, 'ran'),
      ],
      expected: false,
    },
    {
      case: 'a paused factory task due later today keeps nothing open',
      tasks: [
        taskView('aaaa0001', WEEKLY_MONDAY_9),
        taskView('aaaa0002', HOURLY, { paused: true }),
      ],
      rows: [
        row('aaaa0001', MONDAY_9, 'ran'),
        row('aaaa0002', MONDAY_NOON, 'paused'),
      ],
      expected: true,
    },
  ])('isBatchDone: $case', ({ tasks, rows, expected }) => {
    expect(isBatchDone(rows, tasks, MONDAY_NOON + 30 * 60 * 1000)).toBe(
      expected,
    );
  });
});
