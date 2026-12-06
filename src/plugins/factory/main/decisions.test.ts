import { describe, expect, it } from 'vitest';
import {
  FACTORY_DECISIONS_SCHEMA,
  FACTORY_REPORT_SCHEMA,
  type FactoryCandidate,
  type FactoryReport,
  type FactoryStepReport,
} from '../contract';
import { memoryReview, untestedCard } from '../factory-card.test-support';
import {
  type DecideRequest,
  decide,
  decisionsFile,
  finishApply,
  pruneDecisions,
  recordStep,
  startApply,
  undecide,
} from './decisions';
import { EMPTY_FACTORY_STORE, type FactoryStore } from './factory-store';

const CREATED = '2026-11-30T09:15:00.000Z';

function candidate(
  slug: string,
  queue: FactoryCandidate['queue'],
  status: FactoryCandidate['status'] = queue === 'card'
    ? 'carded'
    : 'committed',
): FactoryCandidate {
  return {
    slug,
    title: `The ${slug} finding.`,
    kind: 'rule',
    severity: null,
    status,
    queue,
    sessions: [],
    draft: 'fresh',
    commit: null,
    notice_reason: queue === 'notice' ? 'a fact fix' : null,
    card: untestedCard(`What ${slug} found.`),
  };
}

function reviewCandidate(
  slug: string,
  queue: FactoryCandidate['queue'],
  replacement: string | null,
): FactoryCandidate {
  return {
    ...candidate(slug, queue),
    memory_review: memoryReview({ replacement }),
  };
}

// Two factories, `watch` listed before `retro`, so report order is not name order.
const REPORT: FactoryReport = {
  schema: FACTORY_REPORT_SCHEMA,
  generated: CREATED,
  week_start: '2026-11-30',
  watch: [],
  factories: [
    {
      name: 'watch',
      task: 'Agent-eval watch',
      kind: 'watch',
      report: null,
      runs: [],
      candidates: [
        candidate('b', 'notice'),
        candidate('closed', 'notice', 'rejected'),
        candidate('unopened', 'notice'),
        reviewCandidate('reviewed', 'notice', 'New words.'),
      ],
    },
    {
      name: 'retro',
      task: 'Retro weekly',
      kind: 'retro',
      report: null,
      runs: [],
      candidates: [
        candidate('a', 'card'),
        candidate('c', 'card'),
        reviewCandidate('rule', 'card', 'New words.'),
        reviewCandidate('bare', 'card', null),
      ],
    },
  ],
  blockers: [],
};

const request = (key: string, decision: string, reason = ''): DecideRequest => {
  const [factory, slug] = key.split('/');
  return { factory, slug, decision, reason };
};

function decided(
  entries: Record<string, string>,
  base: FactoryStore = EMPTY_FACTORY_STORE,
): FactoryStore {
  return Object.entries(entries).reduce(
    (store, [key, decision]) => decide(store, REPORT, request(key, decision)),
    base,
  );
}

// A store applying `retro/a` approve and `watch/b` keep, both pending.
function applying(): FactoryStore {
  const store = decided({ 'retro/a': 'approve', 'watch/b': 'keep' });
  return startApply(
    store,
    decisionsFile(store, REPORT, CREATED),
    'apply/decisions-20261130T091500Z.json',
  );
}

describe('decide', () => {
  it.each<{
    case: string;
    key: string;
    decision: string;
    refusal: string | null;
  }>([
    {
      case: 'no such finding',
      key: 'retro/gone',
      decision: 'approve',
      refusal: 'No finding retro/gone in the report.',
    },
    {
      case: 'no such factory',
      key: 'other/a',
      decision: 'approve',
      refusal: 'No finding other/a in the report.',
    },
    {
      case: 'not a decision',
      key: 'retro/a',
      decision: 'merge',
      refusal: 'merge is not a decision.',
    },
    {
      case: 'revert on a card',
      key: 'retro/a',
      decision: 'revert',
      refusal: 'revert does not apply to a card.',
    },
    {
      case: 'approve on a notice',
      key: 'watch/b',
      decision: 'approve',
      refusal: 'approve does not apply to a notice.',
    },
    {
      case: 'reject on a notice',
      key: 'watch/b',
      decision: 'reject',
      refusal: 'reject does not apply to a notice.',
    },
    {
      case: 'revert on a rejected notice',
      key: 'watch/closed',
      decision: 'revert',
      refusal: 'watch/closed has nothing to revert.',
    },
    {
      case: 'a key a running apply carries',
      key: 'retro/a',
      decision: 'reject',
      refusal: 'retro/a is being applied.',
    },
    {
      case: 'card approve',
      key: 'retro/c',
      decision: 'approve',
      refusal: null,
    },
    { case: 'card reject', key: 'retro/c', decision: 'reject', refusal: null },
    { case: 'card keep', key: 'retro/c', decision: 'keep', refusal: null },
    {
      case: 'notice revert',
      key: 'watch/unopened',
      decision: 'revert',
      refusal: null,
    },
    {
      case: 'notice keep',
      key: 'watch/closed',
      decision: 'keep',
      refusal: null,
    },
    {
      case: 'memory review rule_keep',
      key: 'retro/rule',
      decision: 'rule_keep',
      refusal: null,
    },
    {
      case: 'memory review rule_discard',
      key: 'retro/bare',
      decision: 'rule_discard',
      refusal: null,
    },
    {
      case: 'memory review keep',
      key: 'retro/bare',
      decision: 'keep',
      refusal: null,
    },
    {
      case: 'memory review rule_replace with proposed wording',
      key: 'retro/rule',
      decision: 'rule_replace',
      refusal: null,
    },
    {
      case: 'memory review rule_replace without proposed wording',
      key: 'retro/bare',
      decision: 'rule_replace',
      refusal: 'rule_replace needs proposed wording.',
    },
    {
      case: 'approve on a memory review card',
      key: 'retro/rule',
      decision: 'approve',
      refusal: 'approve does not apply to a memory review card.',
    },
    {
      case: 'rule_keep on a findings card',
      key: 'retro/c',
      decision: 'rule_keep',
      refusal: 'rule_keep does not apply to a card.',
    },
    {
      case: 'rule_discard on a notice',
      key: 'watch/unopened',
      decision: 'rule_discard',
      refusal: 'rule_discard does not apply to a notice.',
    },
    {
      case: 'rule_keep on a notice carrying a memory review',
      key: 'watch/reviewed',
      decision: 'rule_keep',
      refusal: 'rule_keep does not apply to a notice.',
    },
    {
      case: 'revert on a notice carrying a memory review',
      key: 'watch/reviewed',
      decision: 'revert',
      refusal: null,
    },
  ])('decide_Refusals: $case', ({ key, decision, refusal }) => {
    const store = applying();
    const deciding = () => decide(store, REPORT, request(key, decision, 'why'));

    if (refusal === null) {
      expect(deciding().decisions[key]).toEqual({ decision, reason: 'why' });
    } else {
      expect(deciding).toThrow(refusal);
    }
  });

  it("clears the key's failure and stores an empty reason as null", () => {
    const store: FactoryStore = {
      ...EMPTY_FACTORY_STORE,
      failures: { 'retro/a': 'edit did not apply', 'retro/c': 'conflict' },
    };

    const next = decide(store, REPORT, request('retro/a', 'reject', ''));

    expect(next.decisions).toEqual({
      'retro/a': { decision: 'reject', reason: null },
    });
    expect(next.failures).toEqual({ 'retro/c': 'conflict' });
  });
});

describe('undecide', () => {
  it.each<{
    case: string;
    store: () => FactoryStore;
    key: string;
    refusal: string | null;
  }>([
    {
      case: 'deletes the decision',
      store: () => decided({ 'retro/a': 'approve', 'retro/c': 'keep' }),
      key: 'retro/a',
      refusal: null,
    },
    {
      case: 'refused while the key is a running step',
      store: applying,
      key: 'watch/b',
      refusal: 'watch/b is being applied.',
    },
  ])('undecide: $case', ({ store, key, refusal }) => {
    const [factory, slug] = key.split('/');
    const undeciding = () => undecide(store(), { factory, slug });

    if (refusal === null) {
      expect(undeciding().decisions).toEqual({
        'retro/c': { decision: 'keep', reason: null },
      });
    } else {
      expect(undeciding).toThrow(refusal);
    }
  });
});

describe('decisionsFile', () => {
  it.each<{ case: string; store: FactoryStore; expected: string[] }>([
    {
      case: 'report order, factories then candidates',
      store: decided({
        'retro/c': 'reject',
        'retro/a': 'approve',
        'watch/b': 'keep',
      }),
      expected: ['watch/b keep', 'retro/a approve', 'retro/c reject'],
    },
    {
      case: 'a key the report dropped is left out',
      store: {
        ...decided({ 'retro/a': 'approve' }),
        decisions: {
          ...decided({ 'retro/a': 'approve' }).decisions,
          'retro/gone': { decision: 'reject', reason: null },
        },
      },
      expected: ['retro/a approve'],
    },
    {
      case: 'an unopened notice, with no decision, is left out',
      store: decided({ 'watch/b': 'keep' }),
      expected: ['watch/b keep'],
    },
  ])('decisionsFile_Entries: $case', ({ store, expected }) => {
    const file = decisionsFile(store, REPORT, CREATED);

    expect(file.schema).toBe(FACTORY_DECISIONS_SCHEMA);
    expect(file.created).toBe(CREATED);
    expect(
      file.decisions.map(
        ({ factory, slug, decision }) => `${factory}/${slug} ${decision}`,
      ),
    ).toEqual(expected);
  });

  it("writes a decision's reason, and null for an empty one", () => {
    const store = [
      request('retro/a', 'approve', 'clear win'),
      request('watch/b', 'keep', ''),
    ].reduce((each, next) => decide(each, REPORT, next), EMPTY_FACTORY_STORE);

    expect(decisionsFile(store, REPORT, CREATED).decisions).toEqual([
      { factory: 'watch', slug: 'b', decision: 'keep', reason: null },
      { factory: 'retro', slug: 'a', decision: 'approve', reason: 'clear win' },
    ]);
  });

  it('writes a memory review decision as it is', () => {
    const store = decide(
      EMPTY_FACTORY_STORE,
      REPORT,
      request('retro/bare', 'rule_discard', 'stale'),
    );

    expect(decisionsFile(store, REPORT, CREATED).decisions).toEqual([
      {
        factory: 'retro',
        slug: 'bare',
        decision: 'rule_discard',
        reason: 'stale',
      },
    ]);
  });
});

describe('recordStep', () => {
  const step = (overrides: Partial<Record<keyof FactoryStepReport, unknown>>) =>
    ({
      factory: 'retro',
      slug: 'a',
      result: 'done',
      detail: 'abc1234',
      ...overrides,
    }) as FactoryStepReport;

  it.each<{
    case: string;
    reports: FactoryStepReport[];
    expected:
      | string
      | {
          decisions: string[];
          failures: Record<string, string>;
          step: { result: string; detail: string | null };
        };
  }>([
    {
      case: 'done clears the decision and the failure',
      reports: [step({})],
      expected: {
        decisions: ['watch/b'],
        failures: {},
        step: { result: 'done', detail: 'abc1234' },
      },
    },
    {
      case: 'failed sets the failure and clears the decision',
      reports: [step({ result: 'failed', detail: 'edit did not apply' })],
      expected: {
        decisions: ['watch/b'],
        failures: { 'retro/a': 'edit did not apply' },
        step: { result: 'failed', detail: 'edit did not apply' },
      },
    },
    {
      case: 'a later report overwrites an earlier one',
      reports: [
        step({ result: 'failed', detail: 'conflict' }),
        step({ detail: 'def5678' }),
      ],
      expected: {
        decisions: ['watch/b'],
        failures: {},
        step: { result: 'done', detail: 'def5678' },
      },
    },
    {
      case: 'an unknown key',
      reports: [step({ slug: 'c' })],
      expected: 'retro/c is not a decision in this apply.',
    },
    {
      case: 'a result that is neither',
      reports: [step({ result: 'skipped' })],
      expected: 'result is not done or failed.',
    },
    {
      case: 'a detail that is no string',
      reports: [step({ detail: 7 })],
      expected: 'detail is not a string.',
    },
    {
      case: 'a missing slug',
      reports: [step({ slug: undefined })],
      expected: 'slug is not a string.',
    },
  ])('recordStep_Result: $case', ({ reports, expected }) => {
    let store: FactoryStore | string = {
      ...applying(),
      failures: { 'retro/a': 'an earlier error' },
    };
    for (const report of reports) {
      store = typeof store === 'string' ? store : recordStep(store, report);
    }

    if (typeof expected === 'string') {
      expect(store).toBe(expected);
      return;
    }
    if (typeof store === 'string') {
      throw new Error(`refused: ${store}`);
    }
    expect(Object.keys(store.decisions)).toEqual(expected.decisions);
    expect(store.failures).toEqual(expected.failures);
    expect(
      store.apply.steps.find((each) => each.key === 'retro/a'),
    ).toMatchObject(expected.step);
  });
});

describe('finishApply', () => {
  it('fails each pending step with the reason and leaves finished steps as they are', () => {
    const recorded = recordStep(applying(), {
      factory: 'retro',
      slug: 'a',
      result: 'done',
      detail: 'abc1234',
    });
    if (typeof recorded === 'string') {
      throw new Error(`refused: ${recorded}`);
    }

    const finished = finishApply(recorded, 'apply session crashed');

    expect(finished.apply).toEqual({
      phase: 'done',
      sessionRow: null,
      file: null,
      steps: [
        {
          key: 'watch/b',
          decision: 'keep',
          result: 'failed',
          detail: 'apply session crashed',
        },
        {
          key: 'retro/a',
          decision: 'approve',
          result: 'done',
          detail: 'abc1234',
        },
      ],
    });
    expect(finished.decisions).toEqual({});
    expect(finished.failures).toEqual({ 'watch/b': 'apply session crashed' });
  });
});

describe('pruneDecisions', () => {
  it('drops the decisions and failures whose key the report no longer lists', () => {
    const store: FactoryStore = {
      ...decided({ 'retro/a': 'approve' }),
      decisions: {
        'retro/a': { decision: 'approve', reason: null },
        'retro/gone': { decision: 'reject', reason: null },
      },
      failures: { 'watch/b': 'conflict', 'watch/gone': 'lost' },
    };

    const pruned = pruneDecisions(store, REPORT);

    expect(pruned.decisions).toEqual({
      'retro/a': { decision: 'approve', reason: null },
    });
    expect(pruned.failures).toEqual({ 'watch/b': 'conflict' });
  });
});
