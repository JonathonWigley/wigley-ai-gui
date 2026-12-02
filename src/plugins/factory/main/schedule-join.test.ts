import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEMO_TASK_IDS,
  type RunHistoryEntry,
  type RunOutcome,
  type ScheduledTaskView,
  type TaskSchedule,
} from '../../scheduling/contract';
import {
  decisionKey,
  FACTORY_REPORT_SCHEMA,
  type FactoryCandidate,
  type FactoryReport,
  type FactoryReportFactory,
  type FactoryTaskResult,
  type FactoryTaskRow,
} from '../contract';
import { untestedCard } from '../factory-card.test-support';
import { joinSchedule, LATE_MS, weekStartOf } from './schedule-join';

// Every instant is built from UTC ISO strings and fixed offsets, so none comes from the local `Date` code under
// test; the comments give the America/New_York time.
let savedZone: string | undefined;

beforeAll(() => {
  savedZone = process.env.TZ;
  process.env.TZ = 'America/New_York';
});

afterAll(() => {
  if (savedZone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = savedZone;
  }
});

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Mon 30 Nov 2026 00:00 EST; the week holds no DST change.
const MONDAY = Date.parse('2026-11-30T05:00:00Z');

// The week's day `day` (0 Monday) at `hour`:`minute`, local.
function local(day: number, hour: number, minute = 0): number {
  return MONDAY + day * DAY + hour * HOUR + minute * MINUTE;
}

const iso = (instant: number) => new Date(instant).toISOString();

const weeklyAt = (time: string): TaskSchedule => ({
  kind: 'weekly',
  day: 1,
  time,
});
const MONDAY_9 = weeklyAt('09:00');
const O = local(0, 9);

function entry(
  occurrence: number,
  at: number,
  outcome: RunOutcome,
  extra: { reason?: string | null; rowId?: string | null } = {},
): RunHistoryEntry {
  return {
    taskId: 'task',
    occurrence,
    at,
    outcome,
    reason: extra.reason ?? null,
    rowId: extra.rowId ?? null,
    processId: null,
    viewed: true,
  };
}

function taskView(
  name: string,
  schedule: TaskSchedule,
  options: {
    id?: string;
    paused?: boolean;
    updatedAt?: number;
    history?: RunHistoryEntry[];
  } = {},
): ScheduledTaskView {
  return {
    task: {
      id: options.id ?? `id-${name}`,
      name,
      target: { projectDir: '/home/me/project' },
      profile: 'work',
      prompt: 'run the factory',
      schedule,
      controls: {},
      paused: options.paused ?? false,
      attended: false,
      updatedAt: options.updatedAt ?? local(-30, 0),
    },
    nextRun: null,
    history: options.history ?? [],
  };
}

function candidate(
  slug: string,
  queue: FactoryCandidate['queue'],
): FactoryCandidate {
  return {
    slug,
    title: `${slug} title`,
    kind: 'rule',
    severity: null,
    status: queue === 'card' ? 'carded' : 'committed',
    queue,
    sessions: [],
    draft: 'fresh',
    commit: null,
    notice_reason: queue === 'notice' ? 'a fact fix' : null,
    card: untestedCard(`${slug} finding`),
  };
}

function factory(
  name: string,
  task: string | null,
  candidates: FactoryCandidate[] = [],
): FactoryReportFactory {
  return { name, task, kind: 'watch', report: null, runs: [], candidates };
}

function report(factories: FactoryReportFactory[]): FactoryReport {
  return {
    schema: FACTORY_REPORT_SCHEMA,
    generated: '2026-11-30T13:00:00Z',
    week_start: '2026-11-30',
    watch: [],
    factories,
    blockers: [],
  };
}

const join = (
  tasks: ScheduledTaskView[],
  now: number,
  options: { report?: FactoryReport | null; decisions?: object } = {},
) =>
  joinSchedule({
    tasks,
    report: options.report ?? null,
    decisions: (options.decisions ?? {}) as Record<string, unknown>,
    now,
  });

describe('joinSchedule', () => {
  it.each<{
    case: string;
    view: ScheduledTaskView;
    now?: number;
    expected: { result: FactoryTaskResult; due: number };
  }>([
    {
      case: 'a run started 5 min after O and finished',
      view: taskView('Retro weekly', MONDAY_9, {
        history: [entry(O, local(0, 9, 5), 'finished')],
      }),
      expected: { result: 'ran', due: O },
    },
    {
      case: 'a run started exactly LATE_MS after O',
      view: taskView('Retro weekly', MONDAY_9, {
        history: [entry(O, O + LATE_MS, 'finished')],
      }),
      expected: { result: 'ran', due: O },
    },
    {
      case: 'a run started 1 ms past LATE_MS',
      view: taskView('Retro weekly', MONDAY_9, {
        history: [entry(O, O + LATE_MS + 1, 'finished')],
      }),
      expected: { result: 'ran-late', due: O },
    },
    {
      case: 'finished and running entries of O',
      view: taskView('Retro weekly', MONDAY_9, {
        history: [
          entry(O, local(0, 9, 1), 'running'),
          entry(O, local(0, 9, 0), 'finished'),
        ],
      }),
      expected: { result: 'ran-twice', due: O },
    },
    {
      case: 'one running entry',
      view: taskView('Retro weekly', MONDAY_9, {
        history: [entry(O, local(0, 9, 1), 'running')],
      }),
      expected: { result: 'running', due: O },
    },
    {
      case: 'one failed entry',
      view: taskView('Retro weekly', MONDAY_9, {
        history: [entry(O, O, 'failed', { reason: 'no profile' })],
      }),
      expected: { result: 'failed', due: O },
    },
    {
      case: 'one skipped entry',
      view: taskView('Retro weekly', MONDAY_9, {
        history: [entry(O, O, 'skipped', { reason: 'app closed' })],
      }),
      expected: { result: 'skipped', due: O },
    },
    {
      case: 'a paused task with a finished run',
      view: taskView('Retro weekly', MONDAY_9, {
        paused: true,
        history: [entry(O, local(0, 9, 1), 'finished')],
      }),
      expected: { result: 'paused', due: O },
    },
    {
      case: 'a paused task whose run started twice',
      view: taskView('Retro weekly', MONDAY_9, {
        paused: true,
        history: [
          entry(O, local(0, 9, 1), 'finished'),
          entry(O, local(0, 9, 2), 'finished'),
        ],
      }),
      expected: { result: 'paused', due: O },
    },
    {
      case: 'no entry 1 ms before LATE_MS passes',
      view: taskView('Retro weekly', MONDAY_9),
      now: O + LATE_MS - 1,
      expected: { result: 'upcoming', due: O },
    },
    {
      case: 'no entry once LATE_MS has passed',
      view: taskView('Retro weekly', MONDAY_9),
      now: O + LATE_MS,
      expected: { result: 'missed', due: O },
    },
    {
      case: 'no entry, O still to come',
      view: taskView('Retro weekly', weeklyAt('09:00')),
      now: local(0, 8),
      expected: { result: 'upcoming', due: O },
    },
    {
      case: 'only a Run now, finished an hour after O, stands in',
      view: taskView('Retro weekly', MONDAY_9, {
        history: [entry(local(0, 10, 7), local(0, 10, 7), 'finished')],
      }),
      now: local(0, 12),
      expected: { result: 'ran', due: O },
    },
    {
      case: 'a past occurrence before updatedAt with no entry is passed over',
      view: taskView(
        'Daily',
        { kind: 'daily', time: '09:00' },
        {
          updatedAt: local(1, 10),
        },
      ),
      now: local(1, 11),
      expected: { result: 'upcoming', due: local(2, 9) },
    },
    {
      case: 'a past occurrence before updatedAt with an entry stays O',
      view: taskView(
        'Daily',
        { kind: 'daily', time: '09:00' },
        {
          updatedAt: local(1, 10),
          history: [entry(local(1, 9), local(1, 9, 2), 'finished')],
        },
      ),
      now: local(1, 11),
      expected: { result: 'ran', due: local(1, 9) },
    },
  ])('joinSchedule_Result: $case', ({ view, now, expected }) => {
    const [row] = join([view], now ?? local(0, 10)).tasks;
    expect({ result: row.result, due: row.due }).toEqual({
      result: expected.result,
      due: iso(expected.due),
    });
  });

  it.each<{
    case: string;
    tasks: ScheduledTaskView[];
    now: number;
    expected: Pick<FactoryTaskRow, 'name' | 'due' | 'runs'>[];
  }>([
    {
      case: 'a demo task gets no row',
      tasks: [taskView('Demo triage', MONDAY_9, { id: DEMO_TASK_IDS.triage })],
      now: local(0, 10),
      expected: [],
    },
    {
      case: 'a task with no occurrence, history or next in the window gets no row',
      tasks: [
        taskView(
          'Later',
          { kind: 'once', at: '2026-12-20T09:00' },
          {
            history: [entry(local(-7, 9), local(-7, 9, 1), 'finished')],
          },
        ),
      ],
      now: local(0, 10),
      expected: [],
    },
    {
      case: 'rows sort by O, then by name',
      tasks: [
        taskView('Charlie', { kind: 'weekly', day: 2, time: '08:00' }),
        taskView('Zulu', { kind: 'hourly', minute: 0 }),
        taskView('Bravo', { kind: 'daily', time: '09:00' }),
        taskView('Alpha', MONDAY_9),
      ],
      now: local(0, 10, 30),
      expected: [
        { name: 'Alpha', due: iso(local(0, 9)), runs: [] },
        { name: 'Bravo', due: iso(local(0, 9)), runs: [] },
        { name: 'Zulu', due: iso(local(0, 10)), runs: [] },
        { name: 'Charlie', due: iso(local(1, 8)), runs: [] },
      ],
    },
    {
      case: 'runs keep only window entries, newest start first, with their rows',
      tasks: [
        taskView('Retro weekly', MONDAY_9, {
          history: [
            entry(local(0, 9, 30), local(0, 9, 30), 'finished', {
              rowId: 'row-manual',
            }),
            entry(O, local(0, 9, 2), 'finished', { rowId: 'row-scheduled' }),
            entry(local(-7, 9), local(-7, 9, 1), 'finished', {
              rowId: 'row-last-week',
            }),
          ],
        }),
      ],
      now: local(0, 10),
      expected: [
        {
          name: 'Retro weekly',
          due: iso(O),
          runs: [
            {
              at: iso(local(0, 9, 30)),
              outcome: 'finished',
              rowId: 'row-manual',
            },
            {
              at: iso(local(0, 9, 2)),
              outcome: 'finished',
              rowId: 'row-scheduled',
            },
          ],
        },
      ],
    },
  ])('joinSchedule_Rows: $case', ({ tasks, now, expected }) => {
    expect(
      join(tasks, now).tasks.map(({ name, due, runs }) => ({
        name,
        due,
        runs,
      })),
    ).toEqual(expected);
  });

  it.each<{
    case: string;
    tasks: ScheduledTaskView[];
    now: number;
    expected: number;
  }>([
    {
      case: 'an hourly task joined at 09:30',
      tasks: [taskView('Hourly', { kind: 'hourly', minute: 0 })],
      now: local(0, 9, 30),
      expected: local(0, 10),
    },
    {
      case: 'an upcoming row turns missed',
      tasks: [taskView('Retro weekly', MONDAY_9)],
      now: local(0, 9, 5),
      expected: O + LATE_MS,
    },
    {
      case: 'nothing else, so the next midnight',
      tasks: [],
      now: local(2, 15),
      expected: local(3, 0),
    },
    {
      case: 'a next occurrence past the week gives way to midnight',
      tasks: [taskView('Daily', { kind: 'daily', time: '09:00' })],
      now: local(6, 23, 30),
      expected: local(7, 0),
    },
  ])('joinSchedule_NextChangeAt: $case', ({ tasks, now, expected }) => {
    expect(join(tasks, now).nextChangeAt).toBe(expected);
  });

  it('joinSchedule_CountsAndNotes: counts each result and notes each late, twice, failed, skipped run and unmatched factory', () => {
    const at = (hour: number, minute = 0) => local(0, hour, minute);
    const tasks = [
      taskView('Agent-eval watch', weeklyAt('06:00'), {
        history: [entry(at(6), at(6, 20), 'finished')],
      }),
      taskView('Context watch', weeklyAt('07:00'), {
        history: [
          entry(at(7), at(7, 1), 'finished'),
          entry(at(7), at(7, 2), 'finished'),
        ],
      }),
      taskView('Harness watch', weeklyAt('08:00'), {
        history: [
          entry(at(8), at(8, 1), 'finished'),
          entry(at(8), at(8, 2), 'finished'),
          entry(at(8), at(8, 3), 'running'),
        ],
      }),
      taskView('Planning watch', weeklyAt('09:00'), {
        history: [
          entry(at(9), at(9), 'failed', {
            reason: 'doc-trial is not signed in',
          }),
        ],
      }),
      taskView('Retro weekly', weeklyAt('10:00'), {
        history: [entry(at(10), at(10), 'failed')],
      }),
      taskView('Software watch', weeklyAt('11:00'), {
        history: [
          entry(at(11), at(11), 'skipped', { reason: 'the app was closed' }),
        ],
      }),
      taskView('Factory review', weeklyAt('12:00'), { paused: true }),
      taskView('Learning watch', weeklyAt('13:00')),
      taskView('Memory watch', weeklyAt('14:00'), {
        history: [entry(at(14), at(14, 1), 'finished')],
      }),
    ];
    const factories = report([
      factory('retro', 'Retro weekly'),
      factory('loose', null),
      factory('ghost', 'Ghost watch'),
    ]);

    const { week } = join(tasks, at(23), { report: factories });

    expect(week).toEqual({
      start: '2026-11-30',
      counts: { scheduled: 9, ran: 4, paused: 1, missed: 1 },
      notes: [
        'Agent-eval watch ran 20 min late.',
        'Context watch started twice.',
        'Harness watch started 3 times.',
        'Planning watch failed: doc-trial is not signed in.',
        'Retro weekly failed: no reason given.',
        'Software watch was skipped: the app was closed.',
        'ghost names task "Ghost watch", which no scheduled task has.',
      ],
    });
  });

  const RETRO_CARDS = [
    candidate('one-rule', 'card'),
    candidate('two-rule', 'card'),
    candidate('fact-fix', 'notice'),
  ];

  it.each<{
    case: string;
    report: FactoryReport | null;
    decisions?: object;
    expected: {
      factory: string | null;
      toDecide: number | null;
      notes: string[];
    };
  }>([
    {
      case: 'a matched factory, its decided card subtracted and its notice never counted',
      report: report([factory('retro', 'Retro weekly', RETRO_CARDS)]),
      decisions: {
        [decisionKey('retro', 'one-rule')]: {
          decision: 'approve',
          reason: null,
        },
      },
      expected: { factory: 'retro', toDecide: 1, notes: [] },
    },
    {
      case: "another factory's decision on the same slug is not subtracted",
      report: report([factory('retro', 'Retro weekly', RETRO_CARDS)]),
      decisions: {
        [decisionKey('watch', 'one-rule')]: {
          decision: 'approve',
          reason: null,
        },
      },
      expected: { factory: 'retro', toDecide: 2, notes: [] },
    },
    {
      case: 'two factories naming one task: the first in report order',
      report: report([
        factory('retro', 'Retro weekly', [candidate('a', 'card')]),
        factory('retro-two', 'Retro weekly', RETRO_CARDS),
      ]),
      expected: { factory: 'retro', toDecide: 1, notes: [] },
    },
    {
      case: 'an unmatched factory',
      report: report([factory('ghost', 'Ghost watch', RETRO_CARDS)]),
      expected: {
        factory: null,
        toDecide: null,
        notes: ['ghost names task "Ghost watch", which no scheduled task has.'],
      },
    },
    {
      case: 'no report',
      report: null,
      expected: { factory: null, toDecide: null, notes: [] },
    },
    {
      case: 'a factory naming its task in another case',
      report: report([factory('retro', 'retro weekly', RETRO_CARDS)]),
      expected: {
        factory: null,
        toDecide: null,
        notes: [
          'retro names task "retro weekly", which no scheduled task has.',
        ],
      },
    },
  ])(
    'joinSchedule_FactoryAndToDecide: $case',
    ({ report: printed, decisions, expected }) => {
      const view = taskView('Retro weekly', MONDAY_9, {
        history: [entry(O, local(0, 9, 1), 'finished')],
      });
      const { tasks, week } = join([view], local(0, 10), {
        report: printed,
        decisions,
      });
      expect({
        factory: tasks[0].factory,
        toDecide: tasks[0].toDecide,
        notes: week.notes,
      }).toEqual(expected);
    },
  );
});

describe('weekStartOf', () => {
  it.each<{ case: string; now: string; expected: string }>([
    {
      case: 'Monday 00:00 is its own week start',
      now: '2026-11-30T05:00:00Z',
      expected: '2026-11-30T05:00:00Z',
    },
    {
      case: 'Sunday 23:59 is still the week that began Monday',
      now: '2026-12-07T04:59:00Z',
      expected: '2026-11-30T05:00:00Z',
    },
    {
      case: 'a Wednesday afternoon',
      now: '2026-12-02T18:30:00Z',
      expected: '2026-11-30T05:00:00Z',
    },
    {
      case: 'the Sunday DST ends, back to the EDT Monday',
      now: '2026-11-01T17:00:00Z',
      expected: '2026-10-26T04:00:00Z',
    },
    {
      case: 'the Monday after DST ends, at its EST midnight',
      now: '2026-11-02T05:00:00Z',
      expected: '2026-11-02T05:00:00Z',
    },
  ])('weekStartOf: $case', ({ now, expected }) => {
    expect(weekStartOf(Date.parse(now))).toBe(Date.parse(expected));
  });
});
