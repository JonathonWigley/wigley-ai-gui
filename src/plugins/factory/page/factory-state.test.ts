import { describe, expect, it } from 'vitest';
import type {
  FactoryCandidate,
  FactoryDecision,
  FactoryState,
  FactoryTaskRow,
} from '../contract';
import { untestedCard } from '../factory-card.test-support';
import {
  type FactoryPageAction,
  type FactoryPageState,
  factoryReducer,
  initialFactoryPageState,
} from './factory-state';

function candidate(slug: string): FactoryCandidate {
  return {
    slug,
    title: `${slug} title`,
    kind: 'skill-fix',
    severity: null,
    status: 'carded',
    sessions: [],
    draft: 'missing',
    commit: null,
    card: untestedCard(`${slug} finding`),
  };
}

function task(
  taskId: string,
  factory: string | null,
  toDecide: number | null,
): FactoryTaskRow {
  return {
    taskId,
    name: `${taskId} name`,
    due: '2026-11-30T09:00:00',
    factory,
    result: 'ran',
    runs: [],
    toDecide,
  };
}

// Three tasks: t1 runs `retro`, four cards; t2 has no factory; t3 runs
// `watch`, one card.
const TASKS = [
  task('t1', 'retro', 4),
  task('t2', null, null),
  task('t3', 'watch', 1),
];

const C1 = 'retro/c1';
const C2 = 'retro/c2';
const C3 = 'retro/c3';
const C4 = 'retro/c4';

function decisions(
  entries: Record<string, FactoryDecision>,
): FactoryState['decisions'] {
  return Object.fromEntries(
    Object.entries(entries).map(([key, decision]) => [
      key,
      { decision, reason: null },
    ]),
  );
}

// The one FactoryState builder: each row varies one field.
function factoryState(overrides: Partial<FactoryState> = {}): FactoryState {
  return {
    status: 'ready',
    error: null,
    unseen: 0,
    batchToastDay: null,
    week: {
      start: '2026-11-30',
      counts: { scheduled: 3, ran: 3, paused: 0, missed: 0 },
      notes: [],
    },
    tasks: TASKS,
    report: {
      schema: 'factory.report/2',
      generated: '2026-11-30T12:00:00Z',
      week_start: '2026-11-30',
      watch: [],
      blockers: [],
      factories: [
        {
          name: 'retro',
          task: 't1 name',
          kind: 'retro',
          report: null,
          runs: [],
          candidates: [
            candidate('c1'),
            candidate('c2'),
            candidate('c3'),
            candidate('c4'),
          ],
        },
        {
          name: 'watch',
          task: 't3 name',
          kind: 'watch',
          report: null,
          runs: [],
          candidates: [candidate('w1')],
        },
      ],
    },
    decisions: {},
    failures: {},
    apply: { phase: 'idle', sessionRow: null, steps: [] },
    ...overrides,
  };
}

const IDLE: FactoryState['apply'] = {
  phase: 'idle',
  sessionRow: null,
  steps: [],
};
const RUNNING: FactoryState['apply'] = {
  phase: 'running',
  sessionRow: 'row-1',
  steps: [{ key: C1, decision: 'approve', result: 'pending', detail: null }],
};
const DONE: FactoryState['apply'] = {
  ...RUNNING,
  phase: 'done',
  steps: [{ key: C1, decision: 'approve', result: 'done', detail: 'abc123' }],
};

// A page on the overview of `data`, its cursor on t1, then `overrides`.
function page(
  overrides: Partial<FactoryPageState> = {},
  data: Partial<FactoryState> = {},
): FactoryPageState {
  return {
    ...initialFactoryPageState(),
    taskCursor: 't1',
    data: factoryState(data),
    ...overrides,
  };
}

// The walk of t1 on `findingCursor`.
function walk(
  findingCursor: string,
  data: Partial<FactoryState> = {},
  overrides: Partial<FactoryPageState> = {},
): FactoryPageState {
  return page(
    { screen: 'walk', walkTask: 't1', findingCursor, ...overrides },
    data,
  );
}

function reduce(
  state: FactoryPageState,
  actions: readonly FactoryPageAction[],
): FactoryPageState {
  return actions.reduce(factoryReducer, state);
}

describe('factoryReducer', () => {
  it.each([
    { case: 'nothing decided', data: {}, cursor: C1 },
    {
      case: 'the first card decided',
      data: { decisions: decisions({ [C1]: 'approve' }) },
      cursor: C2,
    },
    {
      case: 'every finding decided',
      data: {
        decisions: decisions({
          [C1]: 'approve',
          [C2]: 'reject',
          [C3]: 'keep',
          [C4]: 'keep',
        }),
      },
      cursor: C1,
    },
  ])(
    'opens the review on the first undecided finding: $case',
    ({ data, cursor }) => {
      expect(
        reduce(page({}, data), [{ type: 'review', taskId: null }]),
      ).toMatchObject({
        screen: 'walk',
        walkTask: 't1',
        findingCursor: cursor,
        focus: 'list',
      });
    },
  );

  it.each([
    {
      case: 'no taskId walks the cursor task',
      taskId: null,
      expected: { screen: 'walk', walkTask: 't1', taskCursor: 't1' },
    },
    {
      case: 'a taskId walks that task',
      taskId: 't3',
      expected: { screen: 'walk', walkTask: 't3', taskCursor: 't3' },
    },
    {
      case: 'a task with no findings only takes the cursor',
      taskId: 't2',
      expected: { screen: 'overview', walkTask: null, taskCursor: 't2' },
    },
    {
      case: 'an unknown taskId walks the cursor task',
      taskId: 'gone',
      expected: { screen: 'walk', walkTask: 't1', taskCursor: 't1' },
    },
  ])('review: $case', ({ taskId, expected }) => {
    expect(reduce(page(), [{ type: 'review', taskId }])).toMatchObject(
      expected,
    );
  });

  it.each([
    {
      case: 'the next undecided card, past a decided one',
      start: walk(C1, { decisions: decisions({ [C2]: 'approve' }) }),
      decided: [C1, 'approve'],
      expected: { screen: 'walk', findingCursor: C3 },
    },
    {
      case: 'none after it, an undecided one before it',
      start: walk(C4),
      decided: [C4, 'reject'],
      expected: { screen: 'summary', findingCursor: C4 },
    },
  ] as const)(
    'decided moves to $case',
    ({ start, decided: [key, decision], expected }) => {
      const after = reduce(start, [{ type: 'decided', key, decision }]);
      expect(after).toMatchObject(expected);
      expect(after.data?.decisions[key]).toEqual({ decision, reason: null });
    },
  );

  it('a second decided before the slot echo reads the first, keeping its reason', () => {
    const start = walk(C1, {
      decisions: { [C1]: { decision: 'keep', reason: 'saved' } },
    });
    const after = reduce(start, [
      { type: 'decided', key: C1, decision: 'approve' },
      { type: 'selectFinding', key: C1 },
      { type: 'decided', key: C1, decision: 'reject' },
    ]);
    expect(after.data?.decisions[C1]).toEqual({
      decision: 'reject',
      reason: 'saved',
    });
  });

  it('undecided clears the decision and leaves the cursor', () => {
    const start = walk(C4, { decisions: decisions({ [C4]: 'reject' }) });
    const after = reduce(start, [{ type: 'undecided', key: C4 }]);
    expect(after.findingCursor).toBe(C4);
    expect(after.screen).toBe('walk');
    expect(after.data?.decisions[C4]).toBeUndefined();
  });

  it.each([
    { case: 'overview', start: page(), expected: { screen: 'overview' } },
    {
      case: 'walk, the cursor on the walked task',
      start: walk(C2, {}, { taskCursor: 't3' }),
      expected: { screen: 'overview', taskCursor: 't1' },
    },
    {
      case: 'summary',
      start: walk(C3, {}, { screen: 'summary' }),
      expected: { screen: 'overview', taskCursor: 't1' },
    },
    {
      case: 'confirm, to where it came from',
      start: walk(C1, {}, { screen: 'confirm', confirmFrom: 'walk' }),
      expected: { screen: 'walk' },
    },
    {
      case: 'running',
      start: page({ screen: 'running' }, { apply: RUNNING }),
      expected: { screen: 'overview' },
    },
    {
      case: 'done',
      start: page({ screen: 'done' }, { apply: DONE }),
      expected: { screen: 'overview' },
    },
  ])('back from $case', ({ start, expected }) => {
    expect(reduce(start, [{ type: 'back' }])).toMatchObject(expected);
  });

  it.each([
    {
      case: 'nextFinding on the last finding',
      start: walk(C4),
      action: 'nextFinding',
      expected: { screen: 'summary' },
    },
    {
      case: 'nextFinding on the first finding',
      start: walk(C1),
      action: 'nextFinding',
      expected: { screen: 'walk', findingCursor: C2 },
    },
    {
      case: 'prevFinding on the first finding',
      start: walk(C1),
      action: 'prevFinding',
      expected: { screen: 'walk', findingCursor: C1 },
    },
    {
      case: 'prevFinding on the last finding',
      start: walk(C4),
      action: 'prevFinding',
      expected: { screen: 'walk', findingCursor: C3 },
    },
    {
      case: 'prevFinding from the summary',
      start: walk(C1, {}, { screen: 'summary' }),
      action: 'prevFinding',
      expected: { screen: 'walk', findingCursor: C4 },
    },
  ] as const)('$case', ({ start, action, expected }) => {
    expect(reduce(start, [{ type: action }])).toMatchObject(expected);
  });

  it.each([
    {
      case: 'confirm, phase running',
      start: page({ screen: 'confirm', confirmFrom: 'walk' }),
      apply: RUNNING,
      screen: 'running',
    },
    {
      case: 'running, phase done',
      start: page({ screen: 'running' }, { apply: RUNNING }),
      apply: DONE,
      screen: 'done',
    },
    {
      case: 'confirm, phase done with steps',
      start: page({ screen: 'confirm' }),
      apply: DONE,
      screen: 'done',
    },
    {
      case: 'overview, phase running',
      start: page(),
      apply: RUNNING,
      screen: 'overview',
    },
    {
      case: 'walk, phase done',
      start: walk(C1, { apply: RUNNING }),
      apply: DONE,
      screen: 'walk',
    },
    {
      case: 'the first value, phase running',
      start: initialFactoryPageState(),
      apply: RUNNING,
      screen: 'running',
    },
    {
      case: 'confirm after an apply done, phase done again',
      start: page({ screen: 'confirm' }, { apply: DONE }),
      apply: DONE,
      screen: 'confirm',
    },
    {
      case: 'running over the walk, phase idle',
      start: walk(
        C1,
        { apply: RUNNING },
        { screen: 'running', confirmFrom: 'walk' },
      ),
      apply: IDLE,
      screen: 'walk',
    },
    {
      case: 'done, phase idle',
      start: page({ screen: 'done' }, { apply: DONE }),
      apply: IDLE,
      screen: 'overview',
    },
    {
      case: 'confirm, phase idle',
      start: page({ screen: 'confirm' }),
      apply: IDLE,
      screen: 'confirm',
    },
  ] as const)('the apply phase from $case', ({ start, apply, screen }) => {
    const after = reduce(start, [
      { type: 'stateChanged', state: factoryState({ apply }) },
    ]);
    expect(after.screen).toBe(screen);
  });

  it.each([
    {
      case: 'no decisions',
      data: {},
      screen: 'overview',
    },
    {
      case: 'a decision',
      data: { decisions: decisions({ [C1]: 'approve' }) },
      screen: 'confirm',
    },
    {
      case: 'an apply running',
      data: { decisions: decisions({ [C1]: 'approve' }), apply: RUNNING },
      screen: 'running',
    },
    {
      case: 'a decision after an apply done with steps',
      data: { decisions: decisions({ [C1]: 'approve' }), apply: DONE },
      screen: 'confirm',
    },
    {
      case: 'no decisions after an apply done with steps',
      data: { apply: DONE },
      screen: 'done',
    },
  ])('openConfirm with $case', ({ data, screen }) => {
    expect(reduce(page({}, data), [{ type: 'openConfirm' }]).screen).toBe(
      screen,
    );
  });

  it.each([
    {
      case: 'the cursor task kept',
      start: page({ taskCursor: 't3' }),
      tasks: [TASKS[2], TASKS[0]],
      expected: { taskCursor: 't3' },
    },
    {
      case: 'the cursor task gone: the row at its index',
      start: page({ taskCursor: 't2' }),
      tasks: [TASKS[0], TASKS[2]],
      expected: { taskCursor: 't3' },
    },
    {
      case: 'the cursor task gone past the end: the last row',
      start: page({ taskCursor: 't3' }),
      tasks: [TASKS[0]],
      expected: { taskCursor: 't1' },
    },
    {
      case: 'no rows',
      start: page(),
      tasks: [],
      expected: { taskCursor: null, screen: 'overview' },
    },
    {
      case: 'the walked task gone: the overview',
      start: walk(C2),
      tasks: [TASKS[1], TASKS[2]],
      expected: { screen: 'overview', walkTask: null, findingCursor: null },
    },
  ])('stateChanged keeps $case', ({ start, tasks, expected }) => {
    expect(
      reduce(start, [{ type: 'stateChanged', state: factoryState({ tasks }) }]),
    ).toMatchObject(expected);
  });

  it('stateChanged moves a walk whose finding is gone to the first finding', () => {
    const data = factoryState();
    const report =
      data.report === null
        ? null
        : {
            ...data.report,
            factories: data.report.factories.map((factory) => ({
              ...factory,
              candidates: factory.candidates.filter(
                (each) => each.slug !== 'c3',
              ),
            })),
          };
    const after = reduce(walk(C3), [
      { type: 'stateChanged', state: factoryState({ report }) },
    ]);
    expect(after).toMatchObject({ screen: 'walk', findingCursor: C1 });
  });

  it.each([
    { case: 'text', text: '  too noisy  ', drafts: { [C1]: 'too noisy' } },
    { case: 'an empty text', text: '   ', drafts: {} },
    { case: 'null', text: null, drafts: { [C1]: 'old' } },
  ])('reasonClosed with $case', ({ text, drafts }) => {
    const start = walk(
      C1,
      {},
      { reasonDrafts: { [C1]: 'old' }, isReasonOpen: true },
    );
    const after = reduce(start, [{ type: 'reasonClosed', text }]);
    expect(after.reasonDrafts).toEqual(drafts);
    expect(after.isReasonOpen).toBe(false);
  });
});
