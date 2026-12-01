import { describe, expect, it } from 'vitest';
import { posixPaths } from '../../../shared/paths/posix-paths';
import type {
  FactoryCandidate,
  FactoryReportFactory,
  FactoryState,
  FactoryTaskRow,
  FactoryTrialCell,
} from '../contract';
import type { AttentionItemInput, EmptyInput } from '../layouts/layout';
import {
  applyLabel,
  attentionItems,
  barOf,
  bottomBarOf,
  cardOf,
  confirmSheetOf,
  diffFence,
  kindInWords,
  markOf,
  overviewBodyOf,
  resultOf,
  scheduledText,
  summaryLine,
  trialModels,
  weekSentence,
} from './factory-model';
import type { FactoryFinding } from './factory-state';

function candidate(
  slug: string,
  overrides: Partial<FactoryCandidate> = {},
): FactoryCandidate {
  return {
    slug,
    title: `${slug} title`,
    kind: 'skill-fix',
    severity: null,
    status: 'carded',
    queue: 'card',
    finding: '',
    sessions: [],
    proposal: null,
    draft: 'fresh',
    evidence: { kind: 'untested', reason: 'not yet' },
    signal: null,
    on_approve: '',
    commit: null,
    ...overrides,
  };
}

function finding(
  slug: string,
  queue: FactoryCandidate['queue'] = 'card',
): FactoryFinding {
  return {
    key: `retro/${slug}`,
    factory: 'retro',
    candidate: candidate(slug, { queue }),
  };
}

function row(overrides: Partial<FactoryTaskRow> = {}): FactoryTaskRow {
  return {
    taskId: 't1',
    name: 'Retro weekly',
    due: '2026-12-03T08:00:00',
    factory: 'retro',
    result: 'ran',
    runs: [{ at: '2026-12-03T11:17:00', outcome: 'done', rowId: null }],
    toDecide: 0,
    ...overrides,
  };
}

function factory(
  runNotes: (string | null)[],
  candidates: FactoryCandidate[] = [],
): FactoryReportFactory {
  return {
    name: 'retro',
    task: 'Retro weekly',
    kind: 'retro',
    report: null,
    runs: runNotes.map((note, index) => ({
      run: `run-${String(index)}`,
      date: `2026-12-0${String(index + 1)}`,
      source: 'run',
      note,
      offered: { notice: 0, card: 0 },
      test_usd: 0,
    })),
    candidates,
  };
}

// The one FactoryState builder: each case varies one field.
function factoryState(overrides: Partial<FactoryState> = {}): FactoryState {
  return {
    status: 'ready',
    error: null,
    unseen: 0,
    batchToastDay: null,
    week: {
      start: '2026-11-30',
      counts: { scheduled: 0, ran: 0, paused: 0, missed: 0 },
      notes: [],
    },
    tasks: [],
    report: null,
    decisions: {},
    failures: {},
    apply: { phase: 'idle', sessionRow: null, steps: [] },
    ...overrides,
  };
}

describe('resultOf', () => {
  it.each([
    { result: 'upcoming', text: 'Due Thu 08:00', dot: 'idle' },
    { result: 'running', text: 'Running', dot: 'running' },
    { result: 'ran', text: 'Ran 11:17', dot: 'success' },
    { result: 'ran-late', text: 'Ran 11:17', dot: 'success' },
    { result: 'ran-twice', text: 'Ran 11:17', dot: 'success' },
    { result: 'failed', text: 'Failed 11:17', dot: 'error' },
    { result: 'skipped', text: 'Skipped 11:17', dot: 'warning' },
    { result: 'paused', text: 'Did not run · paused', dot: 'error' },
    { result: 'missed', text: 'Did not run · missed', dot: 'error' },
  ] as const)('$result reads $text', ({ result, text, dot }) => {
    expect(resultOf(row({ result }), factory([null]))).toEqual({ text, dot });
  });

  it("adds the factory's newest run note and warns", () => {
    expect(
      resultOf(row(), factory(['an old note', 'report not pushed'])),
    ).toEqual({ text: 'Ran 11:17 · report not pushed', dot: 'warning' });
  });
});

describe('attentionItems', () => {
  it.each<{
    case: string;
    data: Partial<FactoryState>;
    items: AttentionItemInput[];
  }>([
    { case: 'nothing to show', data: {}, items: [] },
    {
      case: "main's error",
      data: { status: 'error', error: 'report.py failed' },
      items: [{ strong: null, text: 'report.py failed' }],
    },
    {
      case: 'no pick, whose problem is the empty line',
      data: { status: 'unbound', error: 'No factory plugin is installed.' },
      items: [],
    },
    {
      case: 'two proposals',
      data: { tasks: [row({ toDecide: 1 }), row({ toDecide: 1 })] },
      items: [
        {
          strong: '2 proposals',
          text: ' are waiting for your decision. Open a task below.',
        },
      ],
    },
    {
      case: 'one proposal',
      data: { tasks: [row({ toDecide: 1 }), row({ toDecide: null })] },
      items: [
        {
          strong: '1 proposal',
          text: ' is waiting for your decision. Open a task below.',
        },
      ],
    },
    {
      case: 'a blocker',
      data: {
        report: {
          schema: 'factory.report/1',
          generated: '',
          week_start: '2026-11-30',
          watch: [],
          factories: [],
          blockers: [{ text: 'Sign in to doc-trial.', factories: ['retro'] }],
        },
      },
      items: [{ strong: null, text: 'Sign in to doc-trial.' }],
    },
    {
      case: 'a missed task after a paused one',
      data: {
        tasks: [
          row({ name: 'Watch', result: 'missed', due: '2026-12-01T07:30:00' }),
          row({ name: 'Review', result: 'paused', due: '2026-12-02T09:30:00' }),
        ],
      },
      items: [
        { strong: 'Review', text: " is paused, so it didn't run at 09:30." },
        { strong: 'Watch', text: ' missed its run at 07:30.' },
      ],
    },
  ])('$case', ({ data, items }) => {
    expect(attentionItems(factoryState(data))).toEqual(items);
  });
});

describe('overviewBodyOf', () => {
  const loading = {
    text: 'Running the factory report…',
    isLoading: true,
    hint: null,
  };
  const noTasks = {
    text: 'No scheduled tasks this week.',
    isLoading: false,
    hint: {
      command: 'scheduling.showMode',
      label: 'schedule one in Scheduling',
    },
  };
  const report: FactoryState['report'] = {
    schema: 'factory.report/1',
    generated: '',
    week_start: '2026-11-30',
    watch: [],
    factories: [],
    blockers: [],
  };
  it.each<{
    case: string;
    data: Partial<FactoryState> | null;
    pickProblem: EmptyInput | null;
    hasStats: boolean;
    tableEmpty: EmptyInput | null;
  }>([
    {
      case: "before main's first state",
      data: null,
      pickProblem: null,
      hasStats: false,
      tableEmpty: loading,
    },
    {
      case: 'the first report running, tasks joined',
      data: { status: 'loading', tasks: [row()] },
      pickProblem: null,
      hasStats: false,
      tableEmpty: loading,
    },
    {
      case: 'a report running again over the last one',
      data: { status: 'loading', report, tasks: [row()] },
      pickProblem: null,
      hasStats: true,
      tableEmpty: null,
    },
    {
      case: 'a week with no task',
      data: { report },
      pickProblem: null,
      hasStats: true,
      tableEmpty: noTasks,
    },
    {
      case: 'a failed first report and no task',
      data: { status: 'error', error: 'report.py failed' },
      pickProblem: null,
      hasStats: true,
      tableEmpty: noTasks,
    },
    {
      case: 'no pick, tasks still listed',
      data: { status: 'unbound', error: 'Pick a factory.', tasks: [row()] },
      pickProblem: { text: 'Pick a factory.', isLoading: false, hint: null },
      hasStats: true,
      tableEmpty: null,
    },
  ])('$case', ({ data, pickProblem, hasStats, tableEmpty }) => {
    const body = overviewBodyOf(data === null ? null : factoryState(data));

    expect({
      pickProblem: body.pickProblem,
      hasStats: body.hasStats,
      tableEmpty: body.tableEmpty,
    }).toEqual({ pickProblem, hasStats, tableEmpty });
  });
});

describe('markOf', () => {
  it.each([
    {
      case: 'the cursor, decided',
      queue: 'card',
      decision: 'approve',
      failed: false,
      cursor: true,
      mark: '●',
      tone: 'cursor',
    },
    {
      case: 'approve',
      queue: 'card',
      decision: 'approve',
      failed: false,
      cursor: false,
      mark: '✓',
      tone: 'success',
    },
    {
      case: 'reject',
      queue: 'card',
      decision: 'reject',
      failed: false,
      cursor: false,
      mark: '✕',
      tone: 'error',
    },
    {
      case: 'keep on a card',
      queue: 'card',
      decision: 'keep',
      failed: false,
      cursor: false,
      mark: '↻',
      tone: 'secondary',
    },
    {
      case: 'keep on a notice',
      queue: 'notice',
      decision: 'keep',
      failed: false,
      cursor: false,
      mark: '✓',
      tone: 'tertiary',
    },
    {
      case: 'revert',
      queue: 'notice',
      decision: 'revert',
      failed: false,
      cursor: false,
      mark: '↶',
      tone: 'error',
    },
    {
      case: 'a failure, undecided',
      queue: 'card',
      decision: null,
      failed: true,
      cursor: false,
      mark: '!',
      tone: 'error',
    },
    {
      case: 'undecided',
      queue: 'notice',
      decision: null,
      failed: false,
      cursor: false,
      mark: '○',
      tone: 'tertiary',
    },
  ] as const)('$case', ({ queue, decision, failed, cursor, mark, tone }) => {
    expect(markOf(queue, decision, failed, cursor)).toEqual({
      mark,
      markTone: tone,
    });
  });
});

describe('summaryLine', () => {
  it('counts each part and leaves out the zero ones', () => {
    const findings = [
      finding('a'),
      finding('b'),
      finding('c'),
      finding('n', 'notice'),
      finding('m', 'notice'),
    ];
    const data = factoryState({
      decisions: {
        'retro/a': { decision: 'approve', reason: null },
        'retro/b': { decision: 'approve', reason: null },
        'retro/n': { decision: 'keep', reason: null },
        'retro/m': { decision: 'revert', reason: null },
      },
    });
    expect(summaryLine('Retro weekly', findings, data)).toBe(
      'Retro weekly: 2 approved, 1 seen, 1 reverted, 1 undecided',
    );
  });
});

describe('confirmSheetOf', () => {
  it('groups the decisions in order, each in report order, with reasons', () => {
    const data = factoryState({
      report: {
        schema: 'factory.report/1',
        generated: '',
        week_start: '2026-11-30',
        watch: [],
        blockers: [],
        factories: [
          factory(
            [],
            [
              candidate('k'),
              candidate('a2'),
              candidate('s', { queue: 'notice' }),
              candidate('a1'),
              candidate('u'),
            ],
          ),
        ],
      },
      decisions: {
        'retro/a1': { decision: 'approve', reason: null },
        'retro/s': { decision: 'keep', reason: null },
        'retro/k': { decision: 'keep', reason: 'flaky' },
        'retro/a2': { decision: 'approve', reason: '' },
      },
    });
    expect(confirmSheetOf(data).groups).toEqual([
      {
        heading: 'Approve · the change is applied and committed',
        items: [
          { name: 'retro · a2 title', reason: null },
          { name: 'retro · a1 title', reason: null },
        ],
      },
      {
        heading: 'Keep watching · it stays in the queue',
        items: [{ name: 'retro · k title', reason: 'flaky' }],
      },
      {
        heading: 'Seen · it stays applied',
        items: [{ name: 'retro · s title', reason: null }],
      },
    ]);
  });
});

describe('trialModels', () => {
  it('groups cells by model in first-seen order', () => {
    const cells: FactoryTrialCell[] = [
      {
        model: 'sonnet',
        case: 'one',
        role: 'improve',
        control: [1, 4],
        treatment: [3, 4],
      },
      {
        model: 'opus',
        case: 'two',
        role: null,
        control: null,
        treatment: [2, 2],
      },
      {
        model: 'sonnet',
        case: 'three',
        role: 'hold',
        control: [4, 4],
        treatment: null,
      },
    ];
    expect(trialModels(cells)).toEqual([
      {
        model: 'sonnet',
        cells: [
          {
            case: 'one',
            isHold: false,
            control: { percent: 25, text: '1 of 4' },
            treatment: { percent: 75, text: '3 of 4' },
          },
          {
            case: 'three',
            isHold: true,
            control: { percent: 100, text: '4 of 4' },
            treatment: null,
          },
        ],
      },
      {
        model: 'opus',
        cells: [
          {
            case: 'two',
            isHold: false,
            control: null,
            treatment: { percent: 100, text: '2 of 2' },
          },
        ],
      },
    ]);
  });

  it('fills nothing for an arm of no runs', () => {
    expect(barOf([3, 0])).toEqual({ percent: 0, text: '0 of 0' });
  });
});

describe('bottomBarOf', () => {
  const decided = (count: number): FactoryState['decisions'] =>
    Object.fromEntries(
      Array.from({ length: count }, (_, index) => [
        `retro/${String(index)}`,
        { decision: 'approve' as const, reason: null },
      ]),
    );
  it.each([
    {
      count: 0,
      text: 'No decisions yet. Open a proposal to decide on it.',
      label: 'Apply decisions',
      canApply: false,
    },
    {
      count: 1,
      text: '1 decided, not applied yet',
      label: 'Apply 1 decision',
      canApply: true,
    },
    {
      count: 2,
      text: '2 decided, not applied yet',
      label: 'Apply 2 decisions',
      canApply: true,
    },
  ])('$count decisions', ({ count, text, label, canApply }) => {
    expect(bottomBarOf(factoryState({ decisions: decided(count) }))).toEqual({
      text,
      applyLabel: label,
      canApply,
    });
    expect(applyLabel(count)).toBe(label);
  });

  it('reads the steps while an apply runs', () => {
    const apply: FactoryState['apply'] = {
      phase: 'running',
      sessionRow: null,
      steps: [
        {
          key: 'retro/0',
          decision: 'approve',
          result: 'pending',
          detail: null,
        },
        { key: 'retro/1', decision: 'reject', result: 'done', detail: null },
      ],
    };
    expect(bottomBarOf(factoryState({ apply })).text).toBe(
      'Applying 2 decisions…',
    );
  });
});

describe('diffFence', () => {
  it.each([
    {
      case: 'multi-line old and new',
      old: 'one\ntwo',
      new: 'uno\ndos',
      fence: '```diff\n-one\n-two\n+uno\n+dos\n```',
    },
    {
      case: 'an empty old',
      old: '',
      new: 'added',
      fence: '```diff\n+added\n```',
    },
    {
      case: 'a text holding a fence',
      old: 'see\n```js\nx\n```',
      new: 'gone',
      fence: '````diff\n-see\n-```js\n-x\n-```\n+gone\n````',
    },
    {
      case: 'a trailing newline',
      old: 'line\n',
      new: 'next\n',
      fence: '```diff\n-line\n+next\n```',
    },
  ])('$case', ({ old, new: next, fence }) => {
    expect(diffFence(old, next)).toBe(fence);
  });

  it('draws one fence per edit of a card', () => {
    const card = cardOf(
      candidate('c', {
        proposal: {
          type: 'edits',
          target: 'skill',
          edits: [
            { path: '/home/me/a.md', old: 'a', new: 'b' },
            { path: '/elsewhere/b.md', old: 'c', new: '' },
          ],
        },
      }),
      posixPaths,
      '/home/me',
    );
    expect(card.proposal).toEqual({
      kind: 'edits',
      isStale: false,
      edits: [
        { path: '~/a.md', diff: '```diff\n-a\n+b\n```' },
        { path: '/elsewhere/b.md', diff: '```diff\n-c\n```' },
      ],
    });
  });
});

describe('dates and words', () => {
  it('reads the week header from its Monday', () => {
    expect(weekSentence('2026-11-30')).toMatch(
      /^Week of Monday 30 November\. /,
    );
  });

  it.each([
    { case: 'today', due: '2026-12-01T09:00:00', text: '09:00' },
    { case: 'another day', due: '2026-12-03T08:00:00', text: 'Thu 08:00' },
  ])('reads Scheduled $case', ({ due, text }) => {
    expect(scheduledText(due, new Date('2026-12-01T12:00:00').getTime())).toBe(
      text,
    );
  });

  it("reads a card's sessions and kind", () => {
    const card = cardOf(
      candidate('c', {
        kind: 'skill-fix',
        sessions: [
          { id: '0123456789abcdef', date: '2026-11-26', note: 'asked twice' },
          { id: 'fedcba9876543210', date: '2026-11-27', note: 'again' },
        ],
      }),
      posixPaths,
      '/home/me',
    );
    expect(card.kindLine).toBe('Skill fix · from 2 sessions');
    expect(card.sessions[0]).toEqual({
      id: '01234567',
      date: 'Nov 26',
      note: 'asked twice',
    });
  });

  it.each([
    { kind: 'skill-fix', words: 'Skill fix' },
    { kind: 'doc', words: 'Doc' },
    { kind: 'watch-item-rule', words: 'Watch item rule' },
  ])('reads $kind as $words', ({ kind, words }) => {
    expect(kindInWords(kind)).toBe(words);
  });
});
