import { describe, expect, it } from 'vitest';
import type {
  FactoryCandidate,
  FactoryCard,
  FactoryCardTrialRow,
  FactoryReportFactory,
  FactoryState,
  FactoryTaskRow,
} from '../contract';
import { memoryReview, untestedCard } from '../factory-card.test-support';
import type {
  AttentionItemInput,
  CardInput,
  EmptyInput,
} from '../layouts/layout';
import {
  applyLabel,
  applySheetOf,
  attentionItems,
  bottomBarOf,
  cardOf,
  confirmSheetOf,
  decisionOf,
  kindInWords,
  markOf,
  overviewBodyOf,
  resultOf,
  scheduledText,
  summaryLine,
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
    sessions: [],
    draft: 'fresh',
    commit: null,
    notice_reason: null,
    card: untestedCard(''),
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

// `input`'s findings card; throws on a Memory Review card.
function findingsInput(
  input: CardInput,
): Extract<CardInput, { kind: 'findings' }> {
  if (input.kind !== 'findings') {
    throw new Error(`drew a ${input.kind} card`);
  }
  return input;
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
          schema: 'factory.report/2',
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
    schema: 'factory.report/2',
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
      case: 'keep on a memory review (Later)',
      queue: 'card',
      review: true,
      decision: 'keep',
      failed: false,
      cursor: false,
      mark: '↻',
      tone: 'secondary',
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
      case: 'rule_keep',
      queue: 'card',
      decision: 'rule_keep',
      failed: false,
      cursor: false,
      mark: '✓',
      tone: 'success',
    },
    {
      case: 'rule_discard',
      queue: 'card',
      decision: 'rule_discard',
      failed: false,
      cursor: false,
      mark: '✕',
      tone: 'error',
    },
    {
      case: 'rule_replace',
      queue: 'card',
      decision: 'rule_replace',
      failed: false,
      cursor: false,
      mark: '✎',
      tone: 'success',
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
  ] as const)('$case', (row) => {
    const { queue, decision, failed, cursor, mark, tone } = row;
    const review = 'review' in row ? memoryReview() : null;
    const subject = candidate('m', { queue, memory_review: review });
    expect(markOf(subject, decision, failed, cursor)).toEqual({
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

  it('counts the memory review parts after rejected, Later apart from kept watching', () => {
    const findings = [
      finding('g'),
      {
        key: 'retro/f',
        factory: 'retro',
        candidate: candidate('f', { memory_review: memoryReview() }),
      },
      ...['e', 'd', 'c', 'b', 'a'].map((slug) => finding(slug)),
    ];
    const data = factoryState({
      decisions: {
        'retro/a': { decision: 'approve', reason: null },
        'retro/b': { decision: 'reject', reason: null },
        'retro/c': { decision: 'rule_keep', reason: null },
        'retro/d': { decision: 'rule_discard', reason: null },
        'retro/e': { decision: 'rule_replace', reason: null },
        'retro/f': { decision: 'keep', reason: null },
        'retro/g': { decision: 'keep', reason: null },
      },
    });
    expect(summaryLine('Decisions review', findings, data)).toBe(
      'Decisions review: 1 approved, 1 rejected, 1 rule kept, 1 discarded, 1 replaced, 1 later, 1 kept watching',
    );
  });
});

describe('applySheetOf', () => {
  it('tags a Memory Review keep as later and a findings keep as keep', () => {
    const data = factoryState({
      report: {
        schema: 'factory.report/2',
        generated: '',
        week_start: '2026-11-30',
        watch: [],
        blockers: [],
        factories: [
          factory(
            [],
            [
              candidate('r', { memory_review: memoryReview() }),
              candidate('f'),
            ],
          ),
        ],
      },
      apply: {
        phase: 'running',
        sessionRow: null,
        steps: [
          { key: 'retro/r', decision: 'keep', result: 'done', detail: null },
          { key: 'retro/f', decision: 'keep', result: 'done', detail: null },
        ],
      },
    });
    expect(applySheetOf(data).steps.map((step) => step.decision)).toEqual([
      'later',
      'keep',
    ]);
  });
});

describe('confirmSheetOf', () => {
  it('groups the decisions in order, each in report order, with reasons', () => {
    const data = factoryState({
      report: {
        schema: 'factory.report/2',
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

  it('groups the memory review decisions, Later its own group, after reject and before keep watching', () => {
    const reviewed = (slug: string) =>
      candidate(slug, {
        memory_review: memoryReview({ replacement: 'New words.' }),
      });
    const data = factoryState({
      report: {
        schema: 'factory.report/2',
        generated: '',
        week_start: '2026-11-30',
        watch: [],
        blockers: [],
        factories: [
          factory(
            [],
            [
              reviewed('later'),
              reviewed('replace'),
              reviewed('discard'),
              reviewed('keep'),
              candidate('a'),
              candidate('w'),
            ],
          ),
        ],
      },
      decisions: {
        'retro/later': { decision: 'keep', reason: null },
        'retro/replace': { decision: 'rule_replace', reason: null },
        'retro/discard': { decision: 'rule_discard', reason: 'stale' },
        'retro/keep': { decision: 'rule_keep', reason: null },
        'retro/a': { decision: 'reject', reason: null },
        'retro/w': { decision: 'keep', reason: null },
      },
    });
    expect(confirmSheetOf(data).groups).toEqual([
      {
        heading: 'Reject · it is not proposed again',
        items: [{ name: 'retro · a title', reason: null }],
      },
      {
        heading: 'Keep · the rule is recorded as reviewed',
        items: [{ name: 'retro · keep title', reason: null }],
      },
      {
        heading: 'Discard · the rule is withdrawn',
        items: [{ name: 'retro · discard title', reason: 'stale' }],
      },
      {
        heading: 'Replace · the proposed wording supersedes the rule',
        items: [{ name: 'retro · replace title', reason: null }],
      },
      {
        heading: 'Later · it stays in the queue',
        items: [{ name: 'retro · later title', reason: null }],
      },
      {
        heading: 'Keep watching · it stays in the queue',
        items: [{ name: 'retro · w title', reason: null }],
      },
    ]);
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

describe('cardOf', () => {
  const card = (overrides: Partial<FactoryCard>): FactoryCard => ({
    ...untestedCard('h'),
    ...overrides,
  });
  const sources = (
    overrides: Partial<FactoryCard['sources']>,
  ): FactoryCard['sources'] => ({
    ...untestedCard('h').sources,
    ...overrides,
  });
  const trialRows: FactoryCardTrialRow[] = [
    {
      case: 'asks',
      model: 'sonnet',
      role: 'improve',
      before: [1, 8],
      after: [8, 8],
    },
    { case: 'asks', model: 'opus', role: 'hold', before: [3, 4], after: null },
  ];
  it.each<{
    case: string;
    card: FactoryCard;
    read: (input: Extract<CardInput, { kind: 'findings' }>) => unknown;
    expected: unknown;
  }>([
    {
      case: 'a stale trial keeps its rows and drops would_show',
      card: card({
        performance: {
          kind: 'trial',
          stale: true,
          rows: trialRows,
          would_show: null,
        },
      }),
      read: (input) => input.card.performance,
      expected: { kind: 'trial', stale: true, rows: trialRows },
    },
    {
      case: "an untested card's would_show reads as wouldShow",
      card: card({
        performance: {
          kind: 'untested',
          stale: false,
          line: 'untested',
          would_show: 'W',
        },
      }),
      read: (input) => input.card.performance,
      expected: {
        kind: 'untested',
        stale: false,
        line: 'untested',
        wouldShow: 'W',
      },
    },
    {
      case: 'a pairwise card keeps its line and rows',
      card: card({
        performance: {
          kind: 'pairwise',
          stale: false,
          line: 'pairwise · 1 case',
          rows: [{ case: 'c', wins: 3, ties: 1, n: 4 }],
        },
      }),
      read: (input) => input.card.performance,
      expected: {
        kind: 'pairwise',
        stale: false,
        line: 'pairwise · 1 case',
        rows: [{ case: 'c', wins: 3, ties: 1, n: 4 }],
      },
    },
    {
      case: 'an edit path in ~ form passes unchanged',
      card: card({
        sources: sources({
          edits: [{ path: '~/x/AGENTS.md', old: 'a', new: 'b' }],
        }),
      }),
      read: (input) => input.card.sources.edits,
      expected: [{ path: '~/x/AGENTS.md', old: 'a', new: 'b' }],
    },
    {
      case: 'each `new` reads as isNew',
      card: card({
        changes: { today: ['t'], after: [{ text: 'a', new: true }] },
        sources: sources({
          occurrences: [{ date: '2026-11-26', note: 'n', new: true }],
        }),
      }),
      read: (input) => [
        input.card.changes.after,
        input.card.sources.occurrences,
      ],
      expected: [
        [{ text: 'a', isNew: true }],
        [{ date: '2026-11-26', note: 'n', isNew: true }],
      ],
    },
    {
      case: 'draft_text and not_checked read as draftText and notChecked',
      card: card({
        sources: sources({ draft_text: 'D', not_checked: ['N'] }),
      }),
      read: (input) => [
        input.card.sources.draftText,
        input.card.sources.notChecked,
      ],
      expected: ['D', ['N']],
    },
  ])('$case', ({ card: reportCard, read, expected }) => {
    expect(
      read(findingsInput(cardOf(candidate('c', { card: reportCard })))),
    ).toStrictEqual(expected);
  });

  const reviewCard = {
    name: 'Manager speaks for its workers',
    summary: 'S',
    intro: 'I',
    rule: 'R',
    evidence: [{ lead: 'Built', text: 'T' }],
    ifDiscarded: 'D',
    replacement: null,
    record: 'managers/D9',
    sources: null,
  };
  it.each<{
    case: string;
    overrides: Partial<FactoryCandidate>;
    expected: unknown;
  }>([
    {
      case: 'title reads as name and if_discarded as ifDiscarded',
      overrides: {
        memory_review: memoryReview({
          title: 'Workers ask first',
          if_discarded: 'Workers stop asking.',
          sources: '- `decision show`',
        }),
      },
      expected: {
        kind: 'memoryReview',
        card: {
          ...reviewCard,
          name: 'Workers ask first',
          ifDiscarded: 'Workers stop asking.',
          sources: '- `decision show`',
        },
      },
    },
    {
      case: 'a replacement passes as it is',
      overrides: {
        memory_review: memoryReview({ replacement: 'New words.' }),
      },
      expected: {
        kind: 'memoryReview',
        card: { ...reviewCard, replacement: 'New words.' },
      },
    },
    {
      case: 'a null memory_review draws the findings card',
      overrides: { memory_review: null },
      expected: { kind: 'findings' },
    },
    {
      case: 'no memory_review key draws the findings card',
      overrides: {},
      expected: { kind: 'findings' },
    },
    {
      case: 'a notice draws the findings card whatever it carries',
      overrides: { queue: 'notice', memory_review: memoryReview() },
      expected: { kind: 'findings' },
    },
  ])('reads a memory review into the memory review card: $case', ({
    overrides,
    expected,
  }) => {
    const input = cardOf(candidate('c', overrides));
    expect(
      input.kind === 'memoryReview'
        ? { kind: input.kind, card: input.card }
        : { kind: input.kind },
    ).toStrictEqual(expected);
  });

  it('reads the kind line from the kind and the session count', () => {
    const input = cardOf(
      candidate('c', {
        kind: 'skill-fix',
        sessions: [
          { id: '0123456789abcdef', date: '2026-11-26', note: 'asked twice' },
          { id: 'fedcba9876543210', date: '2026-11-27', note: 'again' },
        ],
      }),
    );
    expect(input.kindLine).toBe('Skill fix · from 2 sessions');
  });
});

describe('decisionOf', () => {
  it.each([
    {
      case: 'a notice carries its reason',
      overrides: { queue: 'notice', notice_reason: 'R' } as const,
      noticeReason: 'R',
    },
    {
      case: 'a card carries none',
      overrides: { queue: 'card', notice_reason: null } as const,
      noticeReason: null,
    },
  ])('$case', ({ overrides, noticeReason }) => {
    const notice: FactoryFinding = {
      key: 'retro/n',
      factory: 'retro',
      candidate: candidate('n', overrides),
    };
    expect(decisionOf(notice, null).noticeReason).toBe(noticeReason);
  });

  it.each<{
    case: string;
    overrides: Partial<FactoryCandidate>;
    expected: { canReplace: boolean } | null;
  }>([
    {
      case: 'a memory review card with proposed wording',
      overrides: {
        memory_review: memoryReview({ replacement: 'New words.' }),
      },
      expected: { canReplace: true },
    },
    {
      case: 'a memory review card without proposed wording',
      overrides: { memory_review: memoryReview() },
      expected: { canReplace: false },
    },
    { case: 'a findings card', overrides: {}, expected: null },
    {
      case: 'a notice',
      overrides: { queue: 'notice', memory_review: memoryReview() },
      expected: null,
    },
  ])('sets memoryReview on $case', ({ overrides, expected }) => {
    const reviewed: FactoryFinding = {
      key: 'retro/r',
      factory: 'retro',
      candidate: candidate('r', overrides),
    };
    expect(decisionOf(reviewed, null).memoryReview).toEqual(expected);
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

  it.each([
    { kind: 'skill-fix', words: 'Skill fix' },
    { kind: 'doc', words: 'Doc' },
    { kind: 'watch-item-rule', words: 'Watch item rule' },
  ])('reads $kind as $words', ({ kind, words }) => {
    expect(kindInWords(kind)).toBe(words);
  });
});
