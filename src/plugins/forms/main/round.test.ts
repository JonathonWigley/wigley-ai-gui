import { describe, expect, it } from 'vitest';
import {
  type AnswerEntry,
  type AnswersPayload,
  type Finding,
  type FindingAnswerEntry,
  type FormBody,
  type MainItemKind,
  type Notice,
  normalizeProbePicks,
  PROBE_PICKS_BODY_KEY,
  type Question,
  type Round,
  RoundError,
  type RoundErrorPath,
} from '../contract';
import { findingOrigins } from '../finding-origins';
import {
  SECURITY_ORIGIN,
  useBuiltInFindingOrigins,
} from '../finding-origins.test-support';
import type { MemoryReview } from '../memory-review';
import { BUILT_IN_KINDS } from './kinds/formats';
import { memoryReview } from './kinds/memory-review/memory-review.test-support';
import { POLL, pollKind } from './kinds/poll-kind.test-support';
import { createKindRegistry } from './kinds/registry';
import { roundErrorText, roundPayload } from './mcp-wording';
import {
  answersResult,
  approvalMessage,
  approvesAnyChoice,
  fingerprint,
  handedBackResult,
  noRoundResult,
  notShownResult,
  openResult,
  parseRound,
  readFormBody,
  recommendedBody,
  requireKnownLayouts,
  returnedRound,
  type ReviewedItem,
  reviewedRound,
  savedBodyOf,
  savedReturnedRound,
  settledRound,
  shownBodyOf,
  wholeOf,
} from './round';
import { autoAnsweredPayload, createRoundType } from './round-type';

const roundType = createRoundType(() => BUILT_IN_KINDS);

useBuiltInFindingOrigins();

function question(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Naming',
    summary: 'Which name should win?',
    context: 'Two modules do the same thing under different names.',
    choices: ['module_a', 'module_b'],
    recommend: 1,
    rationale: 'module_a is older and already referenced elsewhere.',
    ...overrides,
  };
}

// A question asking the user to sign off a look, its reference and render
// shown.
function lookQuestion(overrides: Record<string, unknown> = {}) {
  return question({
    title: 'Shop popup',
    summary: 'Sign off the shop popup? ![Reference](/refs/shop.png)',
    context: 'The render: ![Render](/renders/shop.png)',
    look: { sign_off: 1 },
    ...overrides,
  });
}

function notice(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Renamed the stale helper',
    context: '`_load_cfg` is now `_load_config`. No behaviour changed.',
    ...overrides,
  };
}

function finding(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Stale cache',
    origin: 'caused',
    severity: 'important',
    impact: 'Users see stale data after a reload.',
    finding: 'The cache keeps entries after a reload.',
    proof: '- `cache.ts:40` never clears',
    choices: [
      { text: 'Fix it now', reason: 'It is one line.' },
      { text: 'Keep the cache', reason: 'Reloads are rare.' },
    ],
    recommend: 1,
    recommend_action: 'fix_now',
    ...overrides,
  };
}

function answer(entry: Partial<AnswerEntry>): AnswerEntry {
  return {
    index: 1,
    choice: 0,
    not_applicable: false,
    notes: '',
    dont_ask: false,
    dont_ask_reason: '',
    ...entry,
  };
}

// A design finding, recommending fix_now on its first choice.
function decisionFinding(overrides: Record<string, unknown> = {}) {
  const { severity: _severity, ...rest } = finding({
    origin: 'design',
    ...overrides,
  });
  return rest;
}

// The labels default to a caused finding recommending fix_now, unpicked.
function findingAnswer(entry: Partial<FindingAnswerEntry>): FindingAnswerEntry {
  return {
    ...answer(entry),
    action: '',
    action_label: '',
    recommend_action_label: 'Fix now',
    ...entry,
  };
}

function body(answers: AnswerEntry[], extra: Partial<FormBody> = {}): FormBody {
  return {
    note: '',
    answers,
    memory_review_answers: [],
    finding_answers: [],
    notice_comments: [],
    ...extra,
  };
}

function roundOf(count: number, overrides: Record<string, unknown> = {}) {
  return parseRound(BUILT_IN_KINDS, {
    heading: 'H',
    questions: Array.from({ length: count }, () => question(overrides)),
  });
}

// A round of every built-in kind with every field explicit, so no default
// joins its fingerprint.
const ALL_KINDS_ARGS = {
  heading: 'Ignored',
  overview: 'Ignored',
  notices: [{ title: 'Renamed', context: 'done', badge: 'Applied' }],
  findings: [
    {
      title: 'Leak',
      origin: 'caused',
      severity: 'important',
      impact: 'Memory grows.',
      finding: 'The cache never empties.',
      proof: '- cache.ts:10',
      choices: [{ text: 'Clear the cache on close', reason: 'Frees memory.' }],
      recommend: 1,
      recommend_action: 'fix_now',
    },
  ],
  questions: [
    {
      title: 'Naming',
      summary: 'Which name?',
      context: 'ctx',
      choices: ['a', 'b'],
      recommend: 1,
      rationale: 'r',
    },
  ],
};

// The tool error text of the RoundError parseRound throws for these args.
function roundError(args: unknown): string {
  try {
    parseRound(BUILT_IN_KINDS, args);
  } catch (error) {
    if (error instanceof RoundError) {
      return roundErrorText(BUILT_IN_KINDS, error);
    }
    throw error;
  }
  throw new Error('parseRound accepted the round');
}

// A round of the built-in kinds parsed, with each kind's items as its own list.
function parseBuiltIn(args: unknown) {
  const round = parseRound(BUILT_IN_KINDS, args);
  return {
    ...round,
    questions: (round.items.question ?? []) as Question[],
    notices: (round.items.notice ?? []) as Notice[],
    findings: (round.items.finding ?? []) as Finding[],
  };
}

describe('parseRound', () => {
  it("fills each registered kind's items and bodyKey by its id", () => {
    const kinds = [...BUILT_IN_KINDS, pollKind];
    const round = parseRound(kinds, {
      heading: 'H',
      polls: [],
      questions: [question()],
    });

    expect(Object.keys(round.items)).toEqual(kinds.map((kind) => kind.spec.id));
    expect(round.items.notice).toEqual([]);
    expect(round.bodyKeys).toEqual(
      Object.fromEntries(
        kinds.map((kind) => [kind.spec.id, kind.spec.bodyKey]),
      ),
    );
  });

  it('keeps a valid two-question round in order', () => {
    const round = parseBuiltIn({
      heading: 'Naming decisions',
      questions: [
        question({ title: 'First', summary: 'Pick the first name.' }),
        question({ title: 'Second', summary: 'Pick the second name.' }),
      ],
    });

    expect(round.heading).toBe('Naming decisions');
    expect(round.questions.map((each) => each.title)).toEqual([
      'First',
      'Second',
    ]);
    expect(round.questions[1].summary).toBe('Pick the second name.');
    expect(round.layout).toBeNull();
    expect(round.questions.map((each) => each.layout)).toEqual([null, null]);
  });

  it('reads an absent or null layout as null on the round', () => {
    expect(parseBuiltIn({ heading: 'H', questions: [question()] }).layout).toBe(
      null,
    );
    expect(
      parseBuiltIn({
        heading: 'H',
        layout: null,
        questions: [question()],
      }).layout,
    ).toBe(null);
  });

  it('keeps a round layout as sent', () => {
    expect(
      parseBuiltIn({
        heading: 'H',
        layout: ' compact',
        questions: [question()],
      }).layout,
    ).toBe(' compact');
  });

  it('refuses a blank round layout', () => {
    expect(
      roundError({ heading: 'H', layout: '  ', questions: [question()] }),
    ).toContain('layout');
  });

  it.each([['not a dict'], [['a list']], [null]])(
    'names every top-level field when args are not an object (%j)',
    (args) => {
      const message = roundError(args);

      expect(message).toContain(
        "'heading', 'overview', 'layout', 'cards', 'notices', 'findings', " +
          "'memory_reviews', and 'questions'",
      );
    },
  );

  it('refuses an unknown top-level field', () => {
    const message = roundError({
      heading: 'H',
      questions: [question()],
      extra: 1,
    });

    expect(message).toContain('extra');
  });

  it('refuses an empty heading', () => {
    const message = roundError({ heading: '', questions: [question()] });

    expect(message).toMatch(/^heading\b/);
  });

  it('keeps the overview stripped', () => {
    const round = parseBuiltIn({
      heading: 'H',
      overview: '  Refactoring X. This round: names.  ',
      questions: [question()],
    });

    expect(round.overview).toBe('Refactoring X. This round: names.');
  });

  it('parses a round with no overview, so older saved rounds rebuild', () => {
    expect(
      parseBuiltIn({ heading: 'H', questions: [question()] }).overview,
    ).toBe('');
  });

  it('refuses a non-string overview', () => {
    const message = roundError({
      heading: 'H',
      overview: ['a'],
      questions: [question()],
    });

    expect(message).toContain('overview');
  });

  it.each(['notices', 'findings', 'questions'])(
    'refuses %s that are not a list',
    (key) => {
      expect(roundError({ heading: 'H', [key]: 'one item' })).toContain(key);
    },
  );

  // Breaks if a malformed card id passes, a duplicate is kept, or an empty
  // list leaves a `cards` key on the round.
  it.each<{ case: string; cards: unknown; outcome: unknown }>([
    { case: 'absent', cards: undefined, outcome: undefined },
    { case: 'empty', cards: [], outcome: undefined },
    {
      case: 'a duplicate',
      cards: ['managers/I29', 'game/I3', 'managers/I29'],
      outcome: ['managers/I29', 'game/I3'],
    },
    {
      case: 'not a list',
      cards: 'managers/I29',
      outcome:
        "ask_round's cards must be a list of card ids such as managers/I29.",
    },
    {
      case: 'no I before the number',
      cards: ['managers/I29', 'managers/29'],
      outcome:
        'ask_round\'s cards entry 2 ("managers/29") is not a card id such as managers/I29.',
    },
    {
      case: 'no ledger',
      cards: ['I29'],
      outcome:
        'ask_round\'s cards entry 1 ("I29") is not a card id such as managers/I29.',
    },
    {
      case: 'not a string',
      cards: [7],
      outcome:
        "ask_round's cards entry 1 (7) is not a card id such as managers/I29.",
    },
    {
      case: 'an object',
      cards: [{ id: 'managers/I29' }],
      outcome:
        'ask_round\'s cards entry 1 ({"id":"managers/I29"}) is not a card id such as managers/I29.',
    },
  ])('parseRound_Cards: $case', ({ cards, outcome }) => {
    const args = {
      heading: 'H',
      questions: [question()],
      ...(cards === undefined ? {} : { cards }),
    };
    let parsed: unknown;
    try {
      parsed = parseRound(BUILT_IN_KINDS, args).cards;
    } catch {
      parsed = roundError(args);
    }

    expect(parsed).toEqual(outcome);
  });

  it.each([
    {
      case: 'two look questions with one title',
      questions: [lookQuestion(), lookQuestion()],
      outcome:
        'Question 2: has the same title as look question 1, "Shop popup"; ' +
        'each look question in one form needs its own title. Send-backs ' +
        'are counted by look title, so give each look question its own ' +
        'title.',
    },
    {
      case: 'two look questions with two titles',
      questions: [lookQuestion(), lookQuestion({ title: 'Reward popup' })],
      outcome: 'parses',
    },
    {
      case: 'a question without look and a look question with one title',
      questions: [question({ title: 'Shop popup' }), lookQuestion()],
      outcome: 'parses',
    },
  ])('parseRound_LookTitles: $case', ({ questions, outcome }) => {
    const args = { heading: 'H', questions };
    let parsed = 'parses';
    try {
      parseRound(BUILT_IN_KINDS, args);
    } catch {
      parsed = roundError(args);
    }

    expect(parsed).toBe(outcome);
  });
});

describe('parseRound with notices', () => {
  it('parses notices alone, with no questions', () => {
    const round = parseBuiltIn({
      heading: 'H',
      notices: [notice()],
    });

    expect(round.questions).toEqual([]);
    expect(round.notices.map((each) => each.title)).toEqual([
      'Renamed the stale helper',
    ]);
  });

  it('parses notices and questions together', () => {
    const round = parseBuiltIn({
      heading: 'H',
      questions: [question()],
      notices: [notice(), notice({ title: 'Second fix' })],
    });

    expect(round.questions).toHaveLength(1);
    expect(round.notices[1].title).toBe('Second fix');
  });

  it('reads omitted or null notices and questions as none', () => {
    expect(
      parseBuiltIn({ heading: 'H', questions: [question()] }).notices,
    ).toEqual([]);
    expect(
      parseBuiltIn({
        heading: 'H',
        questions: null,
        notices: [notice()],
      }).questions,
    ).toEqual([]);
  });

  it.each([
    [{ heading: 'H', questions: [], notices: [] }],
    [{ heading: 'H' }],
    [{ heading: 'H', questions: [], findings: [], notices: [] }],
  ])('refuses a round with no item of any kind (%j)', (args) => {
    expect(roundError(args)).toMatch(/notice.*finding.*question/);
  });

  it.each(['Dispatched', 'Decided'])('accepts the %s badge', (badge) => {
    const round = parseBuiltIn({
      heading: 'H',
      notices: [notice({ badge })],
    });

    expect(round.notices[0].badge).toBe(badge);
  });
});

describe('parseRound with findings', () => {
  it('parses findings beside questions and notices, in their own array', () => {
    const round = parseBuiltIn({
      heading: 'H',
      questions: [question()],
      findings: [finding()],
      notices: [notice()],
    });

    expect(round.findings[0].title).toBe('Stale cache');
    expect(round.findings[0].choices[1]).toEqual({
      text: 'Keep the cache',
      reason: 'Reloads are rare.',
      action: 'fix_now',
    });
    expect(round.findings[0].actionReasons).toEqual({});
    expect(round.findings[0].layout).toBeNull();
    expect(round.notices[0].layout).toBeNull();
    expect(round.questions).toHaveLength(1);
    expect(round.notices).toHaveLength(1);
  });

  it('parses findings alone', () => {
    const round = parseBuiltIn({
      heading: 'H',
      findings: [finding()],
    });

    expect(round.findings).toHaveLength(1);
    expect(round.questions).toEqual([]);
    expect(round.notices).toEqual([]);
  });

  it('reads omitted or null findings as none', () => {
    expect(
      parseBuiltIn({ heading: 'H', questions: [question()] }).findings,
    ).toEqual([]);
    expect(
      parseBuiltIn({
        heading: 'H',
        questions: [question()],
        findings: null,
      }).findings,
    ).toEqual([]);
  });

  it("numbers a finding's errors from 1", () => {
    const partial: Record<string, unknown> = finding();
    delete partial.impact;

    expect(
      roundError({ heading: 'H', findings: [finding(), partial] }),
    ).toMatch(/^Finding 2: .*impact/);
  });
});

describe('requireKnownLayouts', () => {
  const LAYOUTS = ['default', 'compact'];

  // The tool error text of the RoundError requireKnownLayouts throws for
  // these args.
  function layoutError(args: unknown): string {
    try {
      requireKnownLayouts(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, args),
        LAYOUTS,
      );
    } catch (error) {
      if (error instanceof RoundError) {
        return roundErrorText(BUILT_IN_KINDS, error);
      }
      throw error;
    }
    throw new Error('requireKnownLayouts accepted the round');
  }

  it('passes a round whose every layout the folder holds', () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      layout: 'compact',
      questions: [question({ layout: 'default' })],
      findings: [finding({ layout: 'compact' })],
      notices: [notice()],
    });

    expect(() =>
      requireKnownLayouts(BUILT_IN_KINDS, round, LAYOUTS),
    ).not.toThrow();
  });

  it("refuses an unknown round layout, listing the folder's layouts", () => {
    expect(
      layoutError({ heading: 'H', layout: 'dense', questions: [question()] }),
    ).toMatch(/^ask_round.*'dense'.*'default'.*'compact'/);
  });

  it('refuses an unknown item layout, naming the item', () => {
    expect(
      layoutError({
        heading: 'H',
        findings: [finding(), finding({ layout: 'dense' })],
      }),
    ).toMatch(/^Finding 2: .*'dense'.*'default'.*'compact'/);
  });

  it('names the round before its items', () => {
    const message = layoutError({
      heading: 'H',
      layout: 'wide',
      notices: [notice({ layout: 'dense' })],
    });

    expect(message).toMatch(/^ask_round.*'wide'/);
  });
});

describe('readFormBody', () => {
  it('reads one entry per question by index, with defaults where none was saved', () => {
    const round = roundOf(2);

    const read = readFormBody(BUILT_IN_KINDS, round, {
      note: 'n',
      answers: [{ index: 2, choice: 1, notes: 'w' }],
    });

    expect(read).toEqual(
      body(
        [answer({ index: 1 }), answer({ index: 2, choice: 1, notes: 'w' })],
        {
          note: 'n',
        },
      ),
    );
  });

  it("joins an old file's what and why as notes, with a blank line", () => {
    const read = readFormBody(BUILT_IN_KINDS, roundOf(1), {
      answers: [{ index: 1, what: 'mine', why: 'because' }],
    });

    expect(read.answers).toEqual([answer({ notes: 'mine\n\nbecause' })]);
  });

  it("reads an old file's lone what or lone why as notes", () => {
    const lone = (entry: Record<string, unknown>) =>
      readFormBody(BUILT_IN_KINDS, roundOf(1), {
        answers: [{ index: 1, ...entry }],
      }).answers[0].notes;

    expect(lone({ what: 'mine', why: '' })).toBe('mine');
    expect(lone({ why: 'because' })).toBe('because');
  });

  it('prefers a notes key over what and why, even when empty', () => {
    const read = readFormBody(BUILT_IN_KINDS, roundOf(1), {
      answers: [{ index: 1, notes: '', what: 'old' }],
    });

    expect(read.answers).toEqual([answer({ notes: '' })]);
  });

  it('reads one finding answer per finding by index', () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      findings: [finding(), finding({ title: 'Dead branch' })],
    });

    const read = readFormBody(BUILT_IN_KINDS, round, {
      finding_answers: [{ index: 2, choice: 1, notes: 'n' }],
    });

    expect(read.finding_answers).toEqual([
      findingAnswer({ index: 1 }),
      findingAnswer({ index: 2, choice: 1, notes: 'n' }),
    ]);
  });

  it('reads a body with no finding_answers as untouched findings', () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      findings: [finding()],
    });

    expect(readFormBody(BUILT_IN_KINDS, round, {}).finding_answers).toEqual([
      findingAnswer({ index: 1 }),
    ]);
  });

  it("keeps a finding's saved action", () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      findings: [finding()],
    });

    const read = readFormBody(BUILT_IN_KINDS, round, {
      finding_answers: [{ index: 1, choice: 2, action: 'follow_up' }],
    });

    expect(read.finding_answers[0].action).toBe('follow_up');
  });

  it('reads a finding entry with no action, or an unknown one, as none', () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      findings: [finding(), finding({ title: 'Dead branch' })],
    });

    const read = readFormBody(BUILT_IN_KINDS, round, {
      finding_answers: [
        { index: 1, choice: 2 },
        { index: 2, choice: 1, action: 'Fix now' },
      ],
    });

    expect(read.finding_answers.map((entry) => entry.action)).toEqual(['', '']);
  });

  it('keeps a pressed answer with its reason', () => {
    const read = readFormBody(BUILT_IN_KINDS, roundOf(1), {
      answers: [
        { index: 1, choice: 2, dont_ask: true, dont_ask_reason: 'settle it' },
      ],
    });

    expect(read.answers).toEqual([
      answer({ choice: 2, dont_ask: true, dont_ask_reason: 'settle it' }),
    ]);
  });

  it('reads a non-boolean press and a non-string reason as unpressed', () => {
    const read = readFormBody(BUILT_IN_KINDS, roundOf(1), {
      answers: [{ index: 1, choice: 1, dont_ask: 'true', dont_ask_reason: 7 }],
    });

    expect(read.answers).toEqual([answer({ choice: 1 })]);
  });

  it('keeps the choice number of a not-applicable answer', () => {
    const read = readFormBody(BUILT_IN_KINDS, roundOf(1), {
      answers: [{ index: 1, choice: 2, not_applicable: true }],
    });

    expect(read.answers).toEqual([answer({ choice: 2, not_applicable: true })]);
  });

  it.each([[true], ['2'], [1.5]])(
    'reads a choice of %j as no choice',
    (choice) => {
      const read = readFormBody(BUILT_IN_KINDS, roundOf(1), {
        answers: [{ index: 1, choice }],
      });

      expect(read.answers[0].choice).toBe(0);
    },
  );

  it('reads notice comments by index and gives an absent one an empty comment', () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      notices: [notice(), notice({ title: 'Second' })],
    });

    const read = readFormBody(BUILT_IN_KINDS, round, {
      notice_comments: [{ index: 2, comment: 'check this' }],
    });

    expect(read.notice_comments).toEqual([
      { index: 1, comment: '' },
      { index: 2, comment: 'check this' },
    ]);
  });

  it.each([
    {
      name: 'a follow_up choice as Plan it',
      saved: { choice: 2, action: 'follow_up' },
      label: 'Plan it',
    },
    { name: 'no pick as none', saved: {}, label: '' },
    {
      name: 'an incomplete pick as none',
      saved: { choice: 2, action: 'fix_now' },
      label: '',
    },
    {
      name: 'a saved label it ignores',
      saved: { action_label: 'x', recommend_action_label: 'y' },
      label: '',
    },
  ])(
    "writes each finding entry's action_label from its pick: $name",
    ({ saved, label }) => {
      const round = parseRound(BUILT_IN_KINDS, {
        heading: 'H',
        findings: [
          decisionFinding({
            choices: [
              { text: 'Cache per user', reason: 'Users differ.' },
              {
                text: 'Cache per machine',
                reason: 'Machines differ.',
                action: 'follow_up',
              },
            ],
          }),
        ],
      });

      const [entry] = readFormBody(BUILT_IN_KINDS, round, {
        finding_answers: [{ index: 1, ...saved }],
      }).finding_answers;

      expect(entry.action_label).toBe(label);
      expect(entry.recommend_action_label).toBe('Decide now');
    },
  );

  it('reads a body and payload of a round whose origin was disposed as before', () => {
    const registration = findingOrigins.register(SECURITY_ORIGIN);
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      findings: [
        finding({
          origin: 'security',
          choices: [
            { text: 'Escape the input', reason: 'Closes the hole.' },
            { text: 'Log it', reason: 'Later.', action: 'leave_it' },
          ],
        }),
      ],
    });
    const saved = {
      finding_answers: [{ index: 1, choice: 2, action: 'leave_it' }],
    };
    const before = {
      body: readFormBody(BUILT_IN_KINDS, round, saved),
      payload: roundType.payload(
        round,
        'submitted',
        readFormBody(BUILT_IN_KINDS, round, saved),
        false,
        'user',
        { formId: 'round-1', finishedWaiting: 0 },
      ),
    };

    registration.dispose();

    expect(readFormBody(BUILT_IN_KINDS, round, saved)).toEqual(before.body);
    expect(before.body.finding_answers[0].action_label).toBe('Accept');
    expect(
      roundType.payload(
        round,
        'submitted',
        readFormBody(BUILT_IN_KINDS, round, saved),
        false,
        'user',
        { formId: 'round-1', finishedWaiting: 0 },
      ),
    ).toEqual(before.payload);
  });

  it('reads a body that is not an object as untouched', () => {
    expect(readFormBody(BUILT_IN_KINDS, roundOf(1), 'junk')).toEqual(
      body([answer({})]),
    );
  });

  // Breaks if the key order or an entry's fields drift, so a saved file read
  // back and saved again would change.
  it('writes a saved body back byte for byte', () => {
    const round = parseRound(BUILT_IN_KINDS, ALL_KINDS_ARGS);
    const text =
      '{"note":"n","answers":[{"index":1,"choice":2,"not_applicable":false,' +
      '"notes":"","dont_ask":false,"dont_ask_reason":""}],' +
      '"memory_review_answers":[],' +
      '"finding_answers":[{"index":1,"choice":1,"not_applicable":false,' +
      '"notes":"","dont_ask":false,"dont_ask_reason":"","action":"fix_now",' +
      '"action_label":"Fix now","recommend_action_label":"Fix now"}],' +
      '"notice_comments":[{"index":1,"comment":"ok"}]}';

    expect(
      JSON.stringify(readFormBody(BUILT_IN_KINDS, round, JSON.parse(text))),
    ).toBe(text);
  });

  it('writes probe_picks only when a pick survives', () => {
    const round = probedRound();

    const dropped = readFormBody(BUILT_IN_KINDS, round, {
      [PROBE_PICKS_BODY_KEY]: [{ index: 1, first_pick: 1 }],
    });
    const kept = readFormBody(BUILT_IN_KINDS, round, {
      [PROBE_PICKS_BODY_KEY]: [{ index: 0, first_pick: 2 }],
    });

    expect(dropped).not.toHaveProperty(PROBE_PICKS_BODY_KEY);
    expect(kept[PROBE_PICKS_BODY_KEY]).toEqual([{ index: 0, first_pick: 2 }]);
  });
});

// Three two-choice questions: 0 probed blind, 1 format-probed, 2 a settle
// audit, which draws blind too.
function probedRound(): Round {
  return {
    ...roundOf(3),
    probes: [
      {
        index: 0,
        probe: 'blind',
        arm: 'blind',
        propensity: 0.1,
        first_pick: null,
        revealed_at: null,
      },
      {
        index: 1,
        probe: 'format',
        arm: 'reasons_all',
        propensity: 0.5,
        first_pick: null,
        revealed_at: null,
      },
      {
        index: 2,
        probe: 'settle_audit',
        arm: 'blind',
        propensity: 1,
        first_pick: null,
        revealed_at: null,
      },
    ],
  };
}

describe('normalizeProbePicks', () => {
  it.each<{ case: string; raw: unknown; expected: unknown[] }>([
    {
      case: 'keeps a pick on a blind question',
      raw: [{ index: 0, first_pick: 2 }],
      expected: [{ index: 0, first_pick: 2 }],
    },
    {
      case: 'keeps a pick on a settle audit',
      raw: [{ index: 2, first_pick: 1 }],
      expected: [{ index: 2, first_pick: 1 }],
    },
    {
      case: 'drops a pick on a question not drawn blind',
      raw: [{ index: 1, first_pick: 1 }],
      expected: [],
    },
    {
      case: 'drops a first pick of 0',
      raw: [{ index: 0, first_pick: 0 }],
      expected: [],
    },
    {
      case: 'drops a first pick past the last choice',
      raw: [{ index: 0, first_pick: 3 }],
      expected: [],
    },
    {
      case: 'keeps the first of two picks on one question',
      raw: [
        { index: 0, first_pick: 1 },
        { index: 0, first_pick: 2 },
      ],
      expected: [{ index: 0, first_pick: 1 }],
    },
    {
      case: 'drops malformed entries beside a valid one',
      raw: [
        null,
        'x',
        { index: '0', first_pick: 2 },
        { index: 0, first_pick: 2 },
      ],
      expected: [{ index: 0, first_pick: 2 }],
    },
    {
      case: 'gives [] for a value that is not a list',
      raw: { index: 0, first_pick: 2 },
      expected: [],
    },
  ])('normalizeProbePicks $case', ({ raw, expected }) => {
    expect(normalizeProbePicks(probedRound(), raw)).toEqual(expected);
  });
});

describe('roundType.payload', () => {
  it('builds the whole payload for a submitted round', () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'Interview architecture',
      questions: [
        question({ title: 'Alpha', choices: ['a', 'b', 'c'], recommend: 1 }),
        question({ title: 'Beta', choices: ['x', 'y'], recommend: 2 }),
        question({ title: 'Gamma', choices: ['p', 'q'], recommend: 1 }),
      ],
    });

    const payload = roundType.payload(
      round,
      'submitted',
      body([
        answer({ index: 1, choice: 1, notes: 'Went with a' }),
        answer({
          index: 2,
          not_applicable: true,
          notes: "Validation doesn't apply here",
        }),
        answer({ index: 3 }),
      ]),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload).toEqual({
      outcome: 'submitted',
      round_id: 'round-1',
      summary: '3 questions: 1 answered, 1 not applicable, 1 untouched.',
      next: '',
      answers: [
        {
          index: 1,
          title: 'Alpha',
          status: 'answered',
          choice: 1,
          choice_text: 'a',
          took_recommendation: true,
          notes: 'Went with a',
        },
        {
          index: 2,
          title: 'Beta',
          status: 'not_applicable',
          choice: 0,
          choice_text: '',
          took_recommendation: false,
          notes: "Validation doesn't apply here",
        },
        {
          index: 3,
          title: 'Gamma',
          status: 'untouched',
          choice: 0,
          choice_text: '',
          took_recommendation: false,
        },
      ],
      memory_reviews: [],
      findings: [],
      notices: [],
    });
  });

  it('leaves the repeat question out of the answers and the summary', () => {
    const round = roundOf(2);
    const repeated: Round = {
      ...round,
      items: {
        ...round.items,
        question: [...round.items.question, round.items.question[0]],
      },
      repeat: {
        index: 2,
        source_round: 'src',
        source_index: 0,
        order: [2, 1],
      },
    };

    const payload = roundType.payload(
      repeated,
      'submitted',
      body([
        answer({ index: 1, choice: 1 }),
        answer({ index: 2, choice: 2 }),
        answer({ index: 3, choice: 1 }),
      ]),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.answers.map((each) => each.index)).toEqual([1, 2]);
    expect(payload.summary).toContain('2 questions');
  });

  it('stays index-parallel with the questions when the body holds fewer answers', () => {
    const payload = roundType.payload(
      roundOf(3),
      'submitted',
      body([answer({ choice: 1 })]),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(
      payload.answers.map((each) => [each.index, each.status, each.choice]),
    ).toEqual([
      [1, 'answered', 1],
      [2, 'untouched', 0],
      [3, 'untouched', 0],
    ]);
  });

  it('reports a not-applicable answer as not_applicable, never untouched', () => {
    const payload = roundType.payload(
      roundOf(1),
      'submitted',
      body([answer({ not_applicable: true })]),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.answers[0].status).toBe('not_applicable');
  });

  it('reports no choice for a not-applicable answer that kept its choice number', () => {
    const round = roundOf(1, { choices: ['alpha', 'beta'], recommend: 2 });

    const payload = roundType.payload(
      round,
      'submitted',
      body([answer({ choice: 2, not_applicable: true })]),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.answers[0]).toMatchObject({
      status: 'not_applicable',
      choice: 0,
      choice_text: '',
      took_recommendation: false,
    });
  });

  it("fills choice_text from the round's own choices, and leaves it empty when unanswered", () => {
    const round = roundOf(2, { choices: ['alpha', 'beta'] });

    const payload = roundType.payload(
      round,
      'submitted',
      body([answer({ choice: 2 }), answer({ index: 2 })]),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.answers.map((each) => each.choice_text)).toEqual([
      'beta',
      '',
    ]);
  });

  it('marks took_recommendation only when the choice is the recommended one', () => {
    const round = roundOf(2, { choices: ['alpha', 'beta'], recommend: 1 });

    const payload = roundType.payload(
      round,
      'submitted',
      body([answer({ choice: 1 }), answer({ index: 2, choice: 2 })]),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.answers.map((each) => each.took_recommendation)).toEqual([
      true,
      false,
    ]);
  });

  // probedRound draws Q1 blind, Q2 by format and Q3 as a settle audit; each
  // question offers module_a and module_b, recommending module_a. Entries
  // compare in order, so a key placed anywhere but after
  // took_recommendation turns the row red.
  it.each<{
    case: string;
    round: () => Round;
    picks: unknown;
    at: number;
    expected: Record<string, unknown>;
  }>([
    {
      case: 'on a blind question with its first pick',
      round: probedRound,
      picks: [{ index: 0, first_pick: 1 }],
      at: 0,
      expected: {
        index: 1,
        title: 'Naming',
        status: 'answered',
        choice: 2,
        choice_text: 'module_b',
        took_recommendation: false,
        probe: 'blind',
        first_pick: 1,
        notes: 'Switched to b',
      },
    },
    {
      case: 'on a blind question with no first pick, as null',
      round: probedRound,
      picks: undefined,
      at: 0,
      expected: {
        index: 1,
        title: 'Naming',
        status: 'answered',
        choice: 2,
        choice_text: 'module_b',
        took_recommendation: false,
        probe: 'blind',
        first_pick: null,
        notes: 'Switched to b',
      },
    },
    {
      case: 'on a settle audit',
      round: probedRound,
      picks: [{ index: 2, first_pick: 2 }],
      at: 2,
      expected: {
        index: 3,
        title: 'Naming',
        status: 'answered',
        choice: 1,
        choice_text: 'module_a',
        took_recommendation: true,
        probe: 'settle_audit',
        first_pick: 2,
        notes: 'Third note',
      },
    },
    {
      case: 'never on a format-probed question',
      round: probedRound,
      picks: [{ index: 0, first_pick: 1 }],
      at: 1,
      expected: {
        index: 2,
        title: 'Naming',
        status: 'answered',
        choice: 1,
        choice_text: 'module_a',
        took_recommendation: true,
        notes: 'Second note',
      },
    },
    {
      case: 'never on an unprobed round',
      round: () => roundOf(3),
      picks: [{ index: 0, first_pick: 1 }],
      at: 0,
      expected: {
        index: 1,
        title: 'Naming',
        status: 'answered',
        choice: 2,
        choice_text: 'module_b',
        took_recommendation: false,
        notes: 'Switched to b',
      },
    },
  ])(
    'a question result carries probe and first_pick $case',
    ({ round, picks, at, expected }) => {
      const extra =
        picks === undefined ? {} : { [PROBE_PICKS_BODY_KEY]: picks };

      const payload = roundType.payload(
        round(),
        'submitted',
        body(
          [
            answer({ index: 1, choice: 2, notes: 'Switched to b' }),
            answer({ index: 2, choice: 1, notes: 'Second note' }),
            answer({ index: 3, choice: 1, notes: 'Third note' }),
          ],
          extra,
        ),
        false,
        'user',
        { formId: 'round-1', finishedWaiting: 0 },
      );

      expect(Object.entries(payload.answers[at])).toEqual(
        Object.entries(expected),
      );
    },
  );

  it('tells a draft caller to keep waiting', () => {
    const payload = roundType.payload(
      roundOf(1),
      'draft',
      body([]),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.next).toContain('collect_last_round');
  });

  it('counts an out-of-range choice as untouched in both the answer and the summary', () => {
    const round = roundOf(2, { choices: ['alpha', 'beta'] });

    const payload = roundType.payload(
      round,
      'submitted',
      body([answer({ choice: 99 }), answer({ index: 2, choice: 1 })]),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.answers[0]).toMatchObject({
      status: 'untouched',
      choice: 0,
    });
    expect(payload.answers[1].status).toBe('answered');
    expect(payload.summary).toBe(
      '2 questions: 1 answered, 0 not applicable, 1 untouched.',
    );
  });

  it('sends notes with no pick as untouched, carrying the notes', () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      findings: [finding()],
    });

    const payload = roundType.payload(
      round,
      'submitted',
      body([], {
        finding_answers: [findingAnswer({ notes: 'my own fix' })],
      }),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.findings[0]).toMatchObject({
      status: 'untouched',
      choice: 0,
      notes: 'my own fix',
    });
    expect(payload.summary).toBe(
      '1 finding: 0 answered, 0 not applicable, 1 untouched.',
    );
  });

  it('sends a question with notes and no choice as untouched, carrying the notes', () => {
    const payload = roundType.payload(
      roundOf(1),
      'submitted',
      body([answer({ notes: 'neither name' })]),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.answers[0]).toMatchObject({
      status: 'untouched',
      choice: 0,
      notes: 'neither name',
    });
  });

  it('carries no earlier_heading on an ordinary payload', () => {
    expect(
      roundType.payload(roundOf(1), 'submitted', body([]), false, 'user', {
        formId: 'round-1',
        finishedWaiting: 0,
      }),
    ).not.toHaveProperty('earlier_heading');
  });
});

describe('roundType.payload findings', () => {
  it('returns finding answers in their own array, index-parallel with the findings', () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      questions: [question()],
      findings: [
        finding({
          choices: [
            { text: 'Fix it now', reason: 'It is one line.' },
            {
              text: 'Keep the cache',
              reason: 'Reloads are rare.',
              action: 'follow_up',
            },
          ],
        }),
        finding({ title: 'Dead branch' }),
      ],
    });

    const payload = roundType.payload(
      round,
      'submitted',
      body([answer({ choice: 1 })], {
        finding_answers: [
          findingAnswer({
            index: 1,
            choice: 2,
            action: 'follow_up',
            notes: 'later',
          }),
          findingAnswer({ index: 2, not_applicable: true }),
        ],
      }),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.findings).toEqual([
      {
        index: 1,
        title: 'Stale cache',
        status: 'answered',
        choice: 2,
        choice_text: 'Keep the cache',
        took_recommendation: false,
        action: 'follow_up',
        took_action_recommendation: false,
        notes: 'later',
      },
      {
        index: 2,
        title: 'Dead branch',
        status: 'not_applicable',
        choice: 0,
        choice_text: '',
        took_recommendation: false,
        action: '',
        took_action_recommendation: false,
      },
    ]);
    expect(payload.answers).toHaveLength(1);
    expect(payload.answers[0].title).toBe('Naming');
  });

  it("carries a Don't ask press on a finding answer", () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      findings: [finding()],
    });

    const payload = roundType.payload(
      round,
      'submitted',
      body([], {
        finding_answers: [
          findingAnswer({
            choice: 1,
            action: 'fix_now',
            dont_ask: true,
            dont_ask_reason: 'obvious',
          }),
        ],
      }),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.findings[0]).toMatchObject({
      dont_ask: true,
      dont_ask_reason: 'obvious',
      choice: 1,
    });
  });

  it.each([
    {
      shape: 'findings alone',
      args: {
        heading: 'H',
        findings: [finding(), finding({ title: 'Dead branch' })],
      },
      outcome: 'submitted',
      answers: [],
      findingAnswers: [findingAnswer({ choice: 1, action: 'fix_now' })],
      summary: '2 findings: 1 answered, 0 not applicable, 1 untouched.',
    },
    {
      shape: 'findings first, then questions, summed',
      args: {
        heading: 'H',
        questions: [question()],
        findings: [finding(), finding({ title: 'Dead branch' })],
      },
      outcome: 'submitted',
      answers: [answer({ choice: 1 })],
      findingAnswers: [findingAnswer({ choice: 1, action: 'fix_now' })],
      summary:
        '2 findings, 1 question: 2 answered, 0 not applicable, 1 untouched.',
    },
    {
      shape: 'one finding, singular',
      args: { heading: 'H', findings: [finding()] },
      outcome: 'submitted',
      answers: [],
      findingAnswers: [],
      summary: '1 finding: 0 answered, 0 not applicable, 1 untouched.',
    },
    {
      shape: 'notices alone, 0 questions',
      args: { heading: 'H', notices: [notice()] },
      outcome: 'submitted',
      answers: [],
      findingAnswers: [],
      summary: '0 questions: 0 answered, 0 not applicable, 0 untouched.',
    },
    {
      shape: 'a findings draft, still open',
      args: { heading: 'H', findings: [finding()] },
      outcome: 'draft',
      answers: [],
      findingAnswers: [],
      summary:
        '1 finding: 0 answered, 0 not applicable, 1 untouched. The form is still open.',
    },
  ] as const)(
    'summarises $shape',
    ({ args, outcome, answers, findingAnswers, summary }) => {
      const payload = roundType.payload(
        parseRound(BUILT_IN_KINDS, args),
        outcome,
        body([...answers], { finding_answers: [...findingAnswers] }),
        false,
        'user',
        { formId: 'round-1', finishedWaiting: 0 },
      );

      expect(payload.summary).toBe(summary);
    },
  );
});

describe('roundType.payload finding actions', () => {
  // Choice 1 sits under fix_now, choice 2 under follow_up; leave_it has none.
  const TWO_ACTIONS = finding({
    choices: [
      { text: 'Clear on reload', reason: 'It is one line.' },
      {
        text: 'Track it in the cache plan',
        reason: 'The plan reworks the cache.',
        action: 'follow_up',
      },
    ],
  });

  function findingResult(
    entry: Partial<FindingAnswerEntry>,
    raw: Record<string, unknown> = TWO_ACTIONS,
  ) {
    const round = parseRound(BUILT_IN_KINDS, { heading: 'H', findings: [raw] });
    const payload = roundType.payload(
      round,
      'submitted',
      body([], { finding_answers: [findingAnswer(entry)] }),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );
    return payload.findings[0];
  }

  it('reports a picked choice with its number, text and action', () => {
    expect(findingResult({ choice: 2, action: 'follow_up' })).toMatchObject({
      status: 'answered',
      choice: 2,
      choice_text: 'Track it in the cache plan',
      action: 'follow_up',
      took_recommendation: false,
      took_action_recommendation: false,
    });
  });

  it('answers a header pick with choice 0 and its action', () => {
    expect(findingResult({ choice: 0, action: 'leave_it' })).toMatchObject({
      status: 'answered',
      choice: 0,
      choice_text: '',
      action: 'leave_it',
    });
  });

  it('leaves a finding untouched whose action has choices but none picked', () => {
    expect(findingResult({ choice: 0, action: 'fix_now' })).toMatchObject({
      status: 'untouched',
      action: '',
    });
  });

  it('reports a leave_it choice with its choice and text', () => {
    const leaveItChoice = finding({
      choices: [
        { text: 'Clear on reload', reason: 'It is one line.' },
        {
          text: 'Reloads are rare',
          reason: 'Nobody reloads mid-task.',
          action: 'leave_it',
        },
      ],
    });

    expect(
      findingResult({ choice: 2, action: 'leave_it' }, leaveItChoice),
    ).toMatchObject({
      status: 'answered',
      choice: 2,
      choice_text: 'Reloads are rare',
      action: 'leave_it',
    });
  });

  it('leaves a choice picked with another action untouched', () => {
    expect(findingResult({ choice: 1, action: 'follow_up' })).toMatchObject({
      status: 'untouched',
    });
  });

  it('leaves an action the origin lacks untouched', () => {
    const {
      severity: _severity,
      recommend: _recommend,
      ...nit
    } = finding({
      origin: 'nit',
      choices: [{ text: 'Rename it', reason: 'The name reads better.' }],
      recommend_action: 'leave_it',
    });

    expect(
      findingResult({ choice: 0, action: 'follow_up' }, nit),
    ).toMatchObject({ status: 'untouched' });
  });

  it('marks both recommendations on the recommended choice', () => {
    expect(findingResult({ choice: 1, action: 'fix_now' })).toMatchObject({
      took_recommendation: true,
      took_action_recommendation: true,
    });
  });

  it('marks both recommendations on a recommended header', () => {
    const { recommend: _recommend, ...headerRecommended } = {
      ...TWO_ACTIONS,
      recommend_action: 'leave_it',
    };

    expect(
      findingResult({ choice: 0, action: 'leave_it' }, headerRecommended),
    ).toMatchObject({
      took_recommendation: true,
      took_action_recommendation: true,
    });
  });

  it('reports no action on a not-applicable finding that holds one', () => {
    expect(
      findingResult({ action: 'fix_now', choice: 1, not_applicable: true }),
    ).toMatchObject({
      status: 'not_applicable',
      action: '',
      choice: 0,
      took_action_recommendation: false,
    });
  });

  it('leaves a finding with notes alone untouched on the wire', () => {
    expect(findingResult({ notes: 'my own fix' })).toMatchObject({
      status: 'untouched',
      notes: 'my own fix',
    });
  });
});

describe('roundType.payload notices', () => {
  function roundWithNotices(noticeCount: number) {
    return parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      questions: [question()],
      notices: Array.from({ length: noticeCount }, (_, n) =>
        notice({ title: `Fix ${n}` }),
      ),
    });
  }

  it('gives an uncommented notice no comment key', () => {
    const payload = roundType.payload(
      roundWithNotices(2),
      'submitted',
      body([]),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.notices).toEqual([
      { index: 1, title: 'Fix 0', badge: 'Applied' },
      { index: 2, title: 'Fix 1', badge: 'Applied' },
    ]);
  });

  it('carries each comment on its own notice', () => {
    const payload = roundType.payload(
      roundWithNotices(2),
      'submitted',
      body([], {
        notice_comments: [
          { index: 1, comment: 'looks fine' },
          { index: 2, comment: 'please double check this one' },
        ],
      }),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.notices.map((each) => each.comment)).toEqual([
      'looks fine',
      'please double check this one',
    ]);
  });

  it('echoes a Decided badge', () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      notices: [notice({ title: 'Kept it in config', badge: 'Decided' })],
    });

    expect(
      roundType.payload(round, 'submitted', body([]), false, 'user', {
        formId: 'round-1',
        finishedWaiting: 0,
      }).notices,
    ).toEqual([{ index: 1, title: 'Kept it in config', badge: 'Decided' }]);
  });

  it('never counts a notice in the answers or the summary', () => {
    const payload = roundType.payload(
      roundWithNotices(3),
      'submitted',
      body([answer({ choice: 1 })], {
        notice_comments: [{ index: 1, comment: 'a comment' }],
      }),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.answers).toHaveLength(1);
    expect(payload.summary).toBe(
      '1 question: 1 answered, 0 not applicable, 0 untouched.',
    );
  });

  it('submits a notices-alone round with an empty answers list', () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      notices: [notice()],
    });

    const payload = roundType.payload(
      round,
      'submitted',
      body([]),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.outcome).toBe('submitted');
    expect(payload.answers).toEqual([]);
    expect(payload.notices[0]).not.toHaveProperty('comment');
  });
});

describe('roundType.payload free text', () => {
  function entryFor(entry: Partial<AnswerEntry>) {
    return roundType.payload(
      roundOf(1),
      'submitted',
      body([answer(entry)]),
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    ).answers[0];
  }

  it('leaves out empty notes', () => {
    expect(entryFor({ choice: 1 })).not.toHaveProperty('notes');
  });

  it('carries written notes', () => {
    expect(entryFor({ choice: 1, notes: 'my own' })).toMatchObject({
      notes: 'my own',
    });
  });

  it('leaves out an empty note and carries a written one', () => {
    const round = roundOf(1);

    expect(
      roundType.payload(round, 'submitted', body([]), false, 'user', {
        formId: 'round-1',
        finishedWaiting: 0,
      }),
    ).not.toHaveProperty('note');
    expect(
      roundType.payload(
        round,
        'submitted',
        body([], { note: 'hello' }),
        false,
        'user',
        { formId: 'round-1', finishedWaiting: 0 },
      ).note,
    ).toBe('hello');
  });

  it('carries a press with its reason, and the choice still counts', () => {
    expect(
      entryFor({ choice: 1, dont_ask: true, dont_ask_reason: 'settle it' }),
    ).toMatchObject({
      dont_ask: true,
      dont_ask_reason: 'settle it',
      choice: 1,
    });
  });

  it('carries a press with no reason as dont_ask alone', () => {
    const entry = entryFor({ choice: 1, dont_ask: true });

    expect(entry.dont_ask).toBe(true);
    expect(entry).not.toHaveProperty('dont_ask_reason');
  });

  it('carries neither key for an unpressed answer, even with reason text', () => {
    const entry = entryFor({
      choice: 1,
      dont_ask_reason: 'typed, then unpressed',
    });

    expect(entry).not.toHaveProperty('dont_ask');
    expect(entry).not.toHaveProperty('dont_ask_reason');
  });
});

describe('fingerprint', () => {
  const BASE_QUESTION = { context: 'ctx', choices: ['a', 'b'], rationale: 'r' };

  function args(overrides: Record<string, unknown> = {}) {
    return {
      heading: 'H',
      overview: 'O',
      questions: [question(BASE_QUESTION)],
      notices: [{ title: 'Renamed', context: 'done' }],
      ...overrides,
    };
  }

  it('ignores the heading and the overview', () => {
    const base = fingerprint(
      BUILT_IN_KINDS,
      parseRound(BUILT_IN_KINDS, args()),
    );

    expect(
      fingerprint(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, args({ heading: 'Other' })),
      ),
    ).toBe(base);
    expect(
      fingerprint(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, args({ overview: 'Other' })),
      ),
    ).toBe(base);
  });

  it('ignores the cards', () => {
    expect(
      fingerprint(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, args({ cards: ['managers/I29'] })),
      ),
    ).toBe(fingerprint(BUILT_IN_KINDS, parseRound(BUILT_IN_KINDS, args())));
  });

  it('changes with the summary', () => {
    const reworded = args({
      questions: [question({ ...BASE_QUESTION, summary: 'Which name loses?' })],
    });

    expect(
      fingerprint(BUILT_IN_KINDS, parseRound(BUILT_IN_KINDS, reworded)),
    ).not.toBe(fingerprint(BUILT_IN_KINDS, parseRound(BUILT_IN_KINDS, args())));
  });

  it('changes with the actions a question approves', () => {
    const tagged = (action: string) =>
      args({
        questions: [
          question({ ...BASE_QUESTION, approves: [{ choice: 1, action }] }),
        ],
      });
    const hash = (raw: unknown) =>
      fingerprint(BUILT_IN_KINDS, parseRound(BUILT_IN_KINDS, raw));

    expect(hash(tagged('push main'))).not.toBe(hash(args()));
    expect(hash(tagged('push main'))).not.toBe(hash(tagged('push develop')));
  });

  it.each([
    {
      field: 'kind',
      against: 'another kind',
      one: { kind: 'scope' },
      other: { kind: 'triage' },
    },
    { field: 'kind', against: 'none', one: { kind: 'scope' }, other: {} },
    {
      field: 'choice_reasons',
      against: 'other lines',
      one: { choice_reasons: ['x', 'y'] },
      other: { choice_reasons: ['x', 'z'] },
    },
    {
      field: 'choice_reasons',
      against: 'none',
      one: { choice_reasons: ['x', 'y'] },
      other: {},
    },
    {
      field: 'settle_audit',
      against: 'another rule',
      one: { settle_audit: { would_pick: 1, rule: 'Scope › brake' } },
      other: { settle_audit: { would_pick: 1, rule: 'Asking › facts' } },
    },
    {
      field: 'settle_audit',
      against: 'none',
      one: { settle_audit: { would_pick: 1, rule: 'Scope › brake' } },
      other: {},
    },
  ])(
    "changes with the question's $field, against $against",
    ({ one, other }) => {
      const hash = (fields: Record<string, unknown>) =>
        fingerprint(
          BUILT_IN_KINDS,
          parseRound(
            BUILT_IN_KINDS,
            args({ questions: [question({ ...BASE_QUESTION, ...fields })] }),
          ),
        );

      expect(hash(one)).not.toBe(hash(other));
    },
  );

  it("hashes a legacy question's `question` as its summary twin", () => {
    const { summary, ...rest } = question(BASE_QUESTION);
    const legacy = args({ questions: [{ ...rest, question: summary }] });

    expect(
      fingerprint(BUILT_IN_KINDS, parseRound(BUILT_IN_KINDS, legacy)),
    ).toBe(fingerprint(BUILT_IN_KINDS, parseRound(BUILT_IN_KINDS, args())));
  });

  it.each([
    { given: 'no approves', approves: undefined },
    { given: 'an empty approves', approves: [] },
  ])(
    'hashes a round with no findings, its question with $given, as before approves existed',
    ({ approves }) => {
      const tagged =
        approves === undefined ? BASE_QUESTION : { ...BASE_QUESTION, approves };

      expect(
        fingerprint(
          BUILT_IN_KINDS,
          parseRound(
            BUILT_IN_KINDS,
            args({ questions: [question(tagged)], notices: [] }),
          ),
        ),
      ).toBe(
        '56624f6db3c22a5e6fb81207c85d247e1ec9e920364a03263f46d2d6afc00ffb',
      );
    },
  );

  it('hashes a finding with no choice actions or action_reasons as it did before they existed', () => {
    expect(
      fingerprint(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, { heading: 'H', findings: [finding()] }),
      ),
    ).toBe('fc3a3a26e21f0c6e85e8ad1f4d000380e032b3b52e3bc6b2ffae5226034e77b1');
  });

  it('hashes a finding with no proof apart from one with proof', () => {
    const { proof: _proof, ...unproved } = finding();
    const hash = (item: Record<string, unknown>) =>
      fingerprint(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, { heading: 'H', findings: [item] }),
      );

    expect(hash(unproved)).not.toBe(hash(finding()));
  });

  it('ignores an empty findings list', () => {
    expect(
      fingerprint(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, args({ findings: [] })),
      ),
    ).toBe(fingerprint(BUILT_IN_KINDS, parseRound(BUILT_IN_KINDS, args())));
  });

  it('counts the findings', () => {
    expect(
      fingerprint(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, args({ findings: [finding()] })),
      ),
    ).not.toBe(fingerprint(BUILT_IN_KINDS, parseRound(BUILT_IN_KINDS, args())));
  });

  it('ignores the round layout and item layouts', () => {
    const withFinding = args({ findings: [finding()] });
    const laidOut = args({
      layout: 'compact',
      questions: [question({ ...BASE_QUESTION, layout: 'compact' })],
      notices: [{ title: 'Renamed', context: 'done', layout: 'compact' }],
      findings: [finding({ layout: 'compact' })],
    });

    expect(
      fingerprint(BUILT_IN_KINDS, parseRound(BUILT_IN_KINDS, laidOut)),
    ).toBe(
      fingerprint(BUILT_IN_KINDS, parseRound(BUILT_IN_KINDS, withFinding)),
    );
  });

  it("changes with a finding choice's action", () => {
    const withAction = (action: string) =>
      args({
        findings: [
          finding({
            choices: [
              { text: 'Fix it now', reason: 'It is one line.' },
              { text: 'Keep the cache', reason: 'Reloads are rare.', action },
            ],
          }),
        ],
      });

    expect(
      fingerprint(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, withAction('fix_now')),
      ),
    ).not.toBe(
      fingerprint(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, withAction('leave_it')),
      ),
    );
  });

  it("changes with a finding's choice reason", () => {
    const withReason = (reason: string) =>
      args({
        findings: [
          finding({
            choices: [
              { text: 'Fix it now', reason: 'It is one line.' },
              { text: 'Keep the cache', reason },
            ],
          }),
        ],
      });

    expect(
      fingerprint(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, withReason('Reloads are rare.')),
      ),
    ).not.toBe(
      fingerprint(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, withReason('Nobody reloads.')),
      ),
    );
  });

  it('counts the notices', () => {
    expect(
      fingerprint(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, args({ notices: [] })),
      ),
    ).not.toBe(fingerprint(BUILT_IN_KINDS, parseRound(BUILT_IN_KINDS, args())));
  });

  it("equals Python's json.dumps hash for the same round", () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'Ignored heading',
      overview: 'Ignored overview',
      questions: [
        {
          title: 'Naming été \u{1F680}',
          context:
            'Line one\nline "two"\twith a tab, a backslash \\ and a bell \u0007 and \u2028',
          summary: 'Which name should win?',
          choices: ['module_a', 'module_b — newer'],
          recommend: 2,
          rationale: 'r',
        },
      ],
      notices: [
        { title: 'Renamed', context: 'done' },
        { title: 'Kept it', context: 'one line', badge: 'Decided' },
      ],
    });

    expect(fingerprint(BUILT_IN_KINDS, round)).toBe(
      '58960c3e13b904b5bdbb945f76fd021f79b7c68c104678715b269021f13677a7',
    );
  });

  // Breaks when a kind's fingerprint keys, content or join rule drift, so
  // saved files would stop matching their re-sends.
  it.each([
    {
      case: 'as written',
      overrides: {},
      hash: '9d2a6bcc16872111817bb133ca6884d80cac3374686004c367e408207b52b598',
    },
    {
      case: 'with no findings',
      overrides: { findings: [] },
      hash: '11c9cd9ef9ccd6280164980a1ef91d1e45f8bf2cc27cf035526c83b6bb911412',
    },
  ])(
    'pins a round of all three kinds to the hash saved files hold ($case)',
    ({ overrides, hash }) => {
      const round = parseRound(BUILT_IN_KINDS, {
        ...ALL_KINDS_ARGS,
        ...overrides,
      });

      expect(fingerprint(BUILT_IN_KINDS, round)).toBe(hash);
    },
  );

  // Breaks if the hash came to depend on the order the kinds registered in.
  it('hashes the same whatever order the built-ins register in', () => {
    const reordered = BUILT_IN_KINDS.toReversed();
    const round = parseRound(reordered, ALL_KINDS_ARGS);

    expect(fingerprint(reordered, round)).toBe(
      '9d2a6bcc16872111817bb133ca6884d80cac3374686004c367e408207b52b598',
    );
  });
});

describe('autoAnsweredPayload', () => {
  const { recommend: _recommend, ...headerRecommended } = finding({
    title: 'Header pick',
    recommend_action: 'follow_up',
  });

  it.each([
    {
      name: 'a question recommending 2',
      args: { questions: [question({ recommend: 2 })] },
      item: (payload: AnswersPayload) => payload.answers[0],
      expected: {
        index: 1,
        title: 'Naming',
        status: 'answered',
        choice: 2,
        choice_text: 'module_b',
        took_recommendation: true,
      },
    },
    {
      name: 'a finding recommending choice 1 under fix_now',
      args: { findings: [finding()] },
      item: (payload: AnswersPayload) => payload.findings[0],
      expected: {
        index: 1,
        title: 'Stale cache',
        status: 'answered',
        choice: 1,
        choice_text: 'Fix it now',
        action: 'fix_now',
        took_recommendation: true,
        took_action_recommendation: true,
      },
    },
    {
      name: 'a finding recommending the follow_up header',
      args: { findings: [finding(), headerRecommended] },
      item: (payload: AnswersPayload) => payload.findings[1],
      expected: {
        index: 2,
        title: 'Header pick',
        status: 'answered',
        choice: 0,
        choice_text: '',
        action: 'follow_up',
        took_recommendation: true,
        took_action_recommendation: true,
      },
    },
    {
      name: 'a notice',
      args: {
        notices: [notice(), notice({ title: 'Second', badge: 'Decided' })],
      },
      item: (payload: AnswersPayload) => payload.notices[1],
      expected: { index: 2, title: 'Second', badge: 'Decided' },
    },
  ])(
    "takes every item's recommendation ($name)",
    ({ args, item, expected }) => {
      const round = parseRound(BUILT_IN_KINDS, { heading: 'H', ...args });

      const payload = autoAnsweredPayload(
        BUILT_IN_KINDS,
        round,
        recommendedBody(BUILT_IN_KINDS, round),
        { formId: 'f1', finishedWaiting: 0 },
      );

      expect(payload.outcome).toBe('auto_answered');
      expect(payload.next).toBe(
        'This session is headless until a tool result says the session is ' +
          'no longer headless: the app showed no form and answered every ' +
          'item with its recommendation. Build no more forms, and list ' +
          'every pick as a Decided notice in your reply. An auto-answered ' +
          "pick never approves an action that needs the user's own yes (an " +
          "install, a step that deletes the user's data, a push, or any " +
          "action the user's rules gate): name what it needs in the reply " +
          'and end the turn.',
      );
      expect(item(payload)).toEqual(expected);
    },
  );
});

describe('recommendedBody', () => {
  it("labels each finding entry with its recommended action's word", () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      findings: [
        finding(),
        decisionFinding({
          choices: [
            { text: 'Cache per user', reason: 'Users differ.' },
            {
              text: 'Cache per machine',
              reason: 'Machines differ.',
              action: 'follow_up',
            },
          ],
          recommend: 2,
          recommend_action: 'follow_up',
        }),
      ],
    });

    expect(
      recommendedBody(BUILT_IN_KINDS, round).finding_answers.map((entry) => [
        entry.action_label,
        entry.recommend_action_label,
      ]),
    ).toEqual([
      ['Fix now', 'Fix now'],
      ['Plan it', 'Plan it'],
    ]);
  });
});

describe('roundType.noFormPayload', () => {
  it('is a normal payload that says to send the round again', () => {
    const payload = roundType.noFormPayload();

    expect(payload.outcome).toBe('no_round');
    expect(payload.answers).toEqual([]);
    expect(payload.findings).toEqual([]);
    expect(payload.notices).toEqual([]);
    expect(payload.next).toContain('ask_round');
  });
});

describe('roundType.handedBackPayload', () => {
  it('names the earlier round and says to send the new one again', () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'Earlier round',
      questions: [question()],
    });
    const saved = body([answer({ choice: 2 })]);

    const payload = roundType.handedBackPayload(
      round,
      'submitted',
      saved,
      false,
      'user',
      { formId: 'round-1', finishedWaiting: 0 },
    );

    expect(payload.earlier_heading).toBe('Earlier round');
    expect(payload.answers).toEqual(
      roundType.payload(round, 'submitted', saved, false, 'user', {
        formId: 'round-1',
        finishedWaiting: 0,
      }).answers,
    );
    expect(payload.next).toContain('ask_round');
  });
});

// Questions A, B and C, a notice and the finding `Cache key`, as a reviewer
// holds them: C drawn blind, and the repeat question (A again) after C.
// Parsed inside each test: the finding's origin registers only then.
function heldRound(): Round {
  const round = parseRound(BUILT_IN_KINDS, {
    heading: 'H',
    questions: [
      question({ title: 'A' }),
      question({ title: 'B', choices: ['b1', 'b2'] }),
      question({ title: 'C' }),
    ],
    notices: [notice()],
    findings: [
      finding({
        title: 'Cache key',
        choices: [
          { text: 'Key per session', reason: 'Simple.' },
          { text: 'Key per profile', reason: 'Survives a switch.' },
        ],
      }),
    ],
  });
  const questions = round.items.question ?? [];
  return {
    ...round,
    items: { ...round.items, question: [...questions, questions[0]] },
    repeat: { index: 3, source_round: 'src', source_index: 0, order: [2, 1] },
    probes: [
      {
        index: 2,
        probe: 'blind',
        arm: 'blind',
        propensity: 0.1,
        first_pick: null,
        revealed_at: null,
      },
    ],
  };
}

const REASON = 'The user picked this last time.';
const LIVE_CALL = { requireReason: true };
const SAVED_REPLAY = { requireReason: false };

const SETTLE_B: ReviewedItem = {
  kind: 'question',
  index: 2,
  settle: {
    choice: 2,
    cite: 'R30.4',
    reason: 'Research backed: saves stay apart.',
  },
};

describe('round results', () => {
  const round = parseRound(BUILT_IN_KINDS, {
    heading: 'H',
    questions: [question()],
  });
  const blank = readFormBody(BUILT_IN_KINDS, round, {});

  it.each([
    {
      name: 'draft',
      result: () =>
        answersResult(BUILT_IN_KINDS, round, 'draft', blank, false, 'user'),
      reason: { kind: 'stillOpen' },
    },
    {
      name: 'submitted',
      result: () =>
        answersResult(BUILT_IN_KINDS, round, 'submitted', blank, false, 'user'),
      reason: { kind: 'finished' },
    },
    {
      name: 'cancelled',
      result: () =>
        answersResult(BUILT_IN_KINDS, round, 'cancelled', blank, false, 'user'),
      reason: { kind: 'finished' },
    },
    {
      name: 'auto_answered',
      result: () =>
        answersResult(
          BUILT_IN_KINDS,
          round,
          'auto_answered',
          blank,
          false,
          'user',
        ),
      reason: { kind: 'autoAnswered' },
    },
    {
      name: 'handed-back',
      result: () =>
        handedBackResult(
          BUILT_IN_KINDS,
          round,
          'submitted',
          blank,
          false,
          'user',
        ),
      reason: { kind: 'handedBack', heading: 'H' },
    },
    {
      name: 'not-shown',
      result: () => notShownResult(BUILT_IN_KINDS, round, 'Other'),
      reason: { kind: 'notShown', heading: 'H', blockingHeading: 'Other' },
    },
    {
      name: 'open',
      result: () => openResult(BUILT_IN_KINDS, round),
      reason: { kind: 'open', heading: 'H' },
    },
    {
      name: 'no-round',
      result: () => noRoundResult(BUILT_IN_KINDS),
      reason: { kind: 'noRound' },
    },
  ])('gives a $name result the reason $reason.kind', ({ result, reason }) => {
    expect(result().reason).toEqual(reason);
  });

  // Breaks if a settled answer lands at its shown index, loses settled_by,
  // drops or misplaces override, carries a probe, keeps an index from the
  // shown round, or the settle notice joins the notices.
  it.each<{
    case: string;
    settles: ReviewedItem[];
    answers: AnswerEntry[];
    noticeComments: FormBody['notice_comments'];
    kind: string;
    at: number;
    expected: Record<string, unknown>;
  }>([
    {
      case: 'a question, no comment',
      settles: [SETTLE_B],
      answers: [
        answer({ index: 1, choice: 1 }),
        answer({ index: 2, choice: 2 }),
      ],
      noticeComments: [],
      kind: 'question',
      at: 1,
      expected: {
        index: 2,
        title: 'B',
        status: 'answered',
        choice: 2,
        choice_text: 'b2',
        took_recommendation: false,
        notes: 'R30.4',
        settled_by: 'reviewer',
      },
    },
    {
      case: 'a question, its notice commented',
      settles: [SETTLE_B],
      answers: [
        answer({ index: 1, choice: 1 }),
        answer({ index: 2, choice: 2 }),
      ],
      noticeComments: [{ index: 2, comment: 'No' }],
      kind: 'question',
      at: 1,
      expected: {
        index: 2,
        title: 'B',
        status: 'answered',
        choice: 2,
        choice_text: 'b2',
        took_recommendation: false,
        notes: 'R30.4',
        settled_by: 'reviewer',
        override: 'No',
      },
    },
    {
      case: 'a finding',
      settles: [
        {
          kind: 'finding',
          index: 1,
          settle: { choice: 2, action: 'fix_now', cite: 'R2', reason: REASON },
        },
      ],
      answers: [],
      noticeComments: [],
      kind: 'finding',
      at: 0,
      expected: {
        index: 1,
        title: 'Cache key',
        status: 'answered',
        choice: 2,
        choice_text: 'Key per profile',
        took_recommendation: false,
        action: 'fix_now',
        took_action_recommendation: true,
        notes: 'R2',
        settled_by: 'reviewer',
      },
    },
    {
      case: 'the drawn-blind question before the repeat question',
      settles: [
        {
          kind: 'question',
          index: 3,
          settle: { choice: 1, cite: 'R3', reason: REASON },
        },
      ],
      answers: [answer({ index: 3, choice: 2 })],
      noticeComments: [],
      kind: 'question',
      at: 2,
      expected: {
        index: 3,
        title: 'C',
        status: 'answered',
        choice: 1,
        choice_text: 'module_a',
        took_recommendation: true,
        notes: 'R3',
        settled_by: 'reviewer',
      },
    },
  ])(
    'answersResult_Settled_SplicesAtTheSentIndex: $case',
    ({ settles, answers, noticeComments, kind, at, expected }) => {
      const shown = settledRound(
        BUILT_IN_KINDS,
        heldRound(),
        settles,
        LIVE_CALL,
      );

      const { results } = answersResult(
        BUILT_IN_KINDS,
        shown,
        'submitted',
        body(answers, { notice_comments: noticeComments }),
        false,
        'user',
      );

      const settled = results[kind]?.[at];
      expect(settled).toStrictEqual(expected);
      expect(Object.keys(settled ?? {})).toEqual(Object.keys(expected));
      expect(results.question?.map((each) => (each as Question).title)).toEqual(
        ['A', 'B', 'C'],
      );
      expect(
        results.question?.map((each) => (each as { index: number }).index),
      ).toEqual([1, 2, 3]);
      expect(results.notice).toHaveLength(1);
    },
  );
});

describe('saved bodies of a settled round', () => {
  // Breaks if a shown entry keeps its shown index in the file, the settled
  // answer is missing or unmarked, the settle notice's comment is saved as a
  // notice comment, or a first pick names the shown question.
  it('savedBodyOf_Settled_HoldsTheSentIndexes', () => {
    const shown = settledRound(
      BUILT_IN_KINDS,
      heldRound(),
      [SETTLE_B],
      LIVE_CALL,
    );
    const shownBody = body(
      [
        answer({ index: 1, choice: 1 }),
        answer({ index: 2, choice: 2 }),
        answer({ index: 3, choice: 1 }),
      ],
      {
        notice_comments: [
          { index: 1, comment: '' },
          { index: 2, comment: 'No' },
        ],
        [PROBE_PICKS_BODY_KEY]: [{ index: 1, first_pick: 2 }],
      },
    );

    const saved = savedBodyOf(BUILT_IN_KINDS, shown, shownBody);

    expect(saved.answers).toMatchObject([
      { index: 1, choice: 1 },
      { index: 2, choice: 2, settled_by: 'reviewer', override: 'No' },
      { index: 3, choice: 2 },
      { index: 4, choice: 1 },
    ]);
    expect(saved.answers[0]).not.toHaveProperty('settled_by');
    expect(saved.notice_comments).toEqual([{ index: 1, comment: '' }]);
    expect(saved[PROBE_PICKS_BODY_KEY]).toEqual([{ index: 2, first_pick: 2 }]);
  });

  it('savedBodyOf_NoSettle_ReturnsTheBody', () => {
    const round = heldRound();
    const shownBody = body([answer({ index: 1, choice: 1 })]);

    expect(savedBodyOf(BUILT_IN_KINDS, round, shownBody)).toBe(shownBody);
  });

  // Breaks if a settled answer reaches the shown form as a filled pick, an
  // entry stays at its sent index, a first pick is not moved back, an
  // override does not come back as its notice's comment, or a re-sent form
  // pre-fills a reviewer's settle.
  it.each<{
    case: string;
    shownBody: FormBody;
    readAgainst: 'shown' | 'sent';
    expected: Record<string, unknown>;
  }>([
    {
      case: 'the answers and the repeat answer',
      shownBody: body([
        answer({ index: 1, choice: 1, notes: 'a' }),
        answer({ index: 2, choice: 2 }),
        answer({ index: 3, choice: 1 }),
      ]),
      readAgainst: 'shown',
      expected: {
        answers: [
          { index: 1, choice: 1, notes: 'a' },
          { index: 2, choice: 2 },
          { index: 3, choice: 1 },
        ],
      },
    },
    {
      case: 'a blind first pick',
      shownBody: body([], {
        [PROBE_PICKS_BODY_KEY]: [{ index: 1, first_pick: 2 }],
      }),
      readAgainst: 'shown',
      expected: { [PROBE_PICKS_BODY_KEY]: [{ index: 1, first_pick: 2 }] },
    },
    {
      case: "a commented settle's override as its notice's comment",
      shownBody: body([], {
        notice_comments: [
          { index: 1, comment: 'own' },
          { index: 2, comment: 'No' },
        ],
      }),
      readAgainst: 'shown',
      expected: {
        notice_comments: [
          { index: 1, comment: 'own' },
          { index: 2, comment: 'No' },
        ],
      },
    },
    {
      case: 'a pre-fill read against the sent round, the settle dropped',
      shownBody: body([
        answer({ index: 1, choice: 1 }),
        answer({ index: 2, choice: 2 }),
      ]),
      readAgainst: 'sent',
      expected: {
        answers: [
          { index: 1, choice: 1 },
          { index: 2, choice: 0 },
          { index: 3, choice: 2 },
          { index: 4, choice: 0 },
        ],
      },
    },
  ])(
    'savedBodyOf_ shownBodyOf_ RoundTrip: $case',
    ({ shownBody, readAgainst, expected }) => {
      const sent = heldRound();
      const shown = settledRound(BUILT_IN_KINDS, sent, [SETTLE_B], LIVE_CALL);
      const saved = savedBodyOf(BUILT_IN_KINDS, shown, shownBody);

      const read = shownBodyOf(
        BUILT_IN_KINDS,
        readAgainst === 'shown' ? shown : sent,
        saved,
      );

      expect(read).toMatchObject(expected);
    },
  );

  // Breaks if a replay from the saved file loses the settle: the answer at
  // B's index must come back settled, with the user's override.
  it('answersResult_Replay_KeepsTheSettle', () => {
    const sent = heldRound();
    const shown = settledRound(BUILT_IN_KINDS, sent, [SETTLE_B], LIVE_CALL);
    const saved = savedBodyOf(
      BUILT_IN_KINDS,
      shown,
      body([answer({ index: 1, choice: 1 }), answer({ index: 2, choice: 2 })], {
        notice_comments: [{ index: 2, comment: 'No' }],
      }),
    );

    const replayed = settledRound(
      BUILT_IN_KINDS,
      heldRound(),
      [{ kind: 'question', index: 1, recommend: 2 }, SETTLE_B],
      SAVED_REPLAY,
    );
    const { results } = answersResult(
      BUILT_IN_KINDS,
      replayed,
      'submitted',
      shownBodyOf(BUILT_IN_KINDS, replayed, saved),
      false,
      'user',
    );

    expect(results.question).toMatchObject([
      { index: 1, choice: 1 },
      { index: 2, choice: 2, settled_by: 'reviewer', override: 'No' },
      { index: 3, choice: 2 },
    ]);
  });
});

describe('a returned round', () => {
  // heldRound with B settled, as the user saw it: questions A, C and the
  // repeat (A again), the own notice and B's settle notice, and the finding.
  const shownOf = () =>
    settledRound(BUILT_IN_KINDS, heldRound(), [SETTLE_B], LIVE_CALL);
  // The callouts on C and the finding, in the settled round's numbers.
  const CALLOUTS = [
    { kind: 'question', index: 2, text: 'Why C?' },
    { kind: 'finding', index: 1, text: 'Why n/a?' },
  ];
  // The user's first answers to the settled round.
  const firstBody = () =>
    body(
      [
        answer({ index: 1, choice: 1, notes: 'a' }),
        answer({ index: 2, choice: 2 }),
        answer({ index: 3, choice: 1 }),
      ],
      {
        note: 'first',
        finding_answers: [findingAnswer({ index: 1, not_applicable: true })],
        notice_comments: [
          { index: 1, comment: 'own' },
          { index: 2, comment: 'No' },
        ],
        [PROBE_PICKS_BODY_KEY]: [{ index: 1, first_pick: 2 }],
      },
    );
  // The user's answers to the returned round: C and the finding again.
  const secondBody = () =>
    body([answer({ index: 1, choice: 1 })], {
      note: 'second',
      finding_answers: [
        findingAnswer({ index: 1, choice: 2, action: 'fix_now' }),
      ],
    });
  const returnedOf = () =>
    returnedRound(BUILT_IN_KINDS, shownOf(), firstBody(), CALLOUTS);

  // Breaks if the returned round shows an item no callout names, a notice,
  // the repeat question or the blind draw, keeps a callout's whole-round
  // number, or loses the overview line.
  it('returnedRound_ShowsOnlyTheCalledOutItems', () => {
    const returned = returnedOf();

    expect(
      returned.items.question?.map((each) => (each as Question).title),
    ).toEqual(['C']);
    expect(returned.items.finding).toHaveLength(1);
    expect(returned.items.notice).toEqual([]);
    expect(returned.callouts).toEqual([
      { kind: 'question', index: 1, text: 'Why C?' },
      { kind: 'finding', index: 1, text: 'Why n/a?' },
    ]);
    expect(returned).not.toHaveProperty('repeat');
    expect(returned).not.toHaveProperty('probes');
    expect(returned).not.toHaveProperty('settled');
    expect(returned.overview).toBe(
      '**Returned:** 2 items need another look; your answers to the other 2 items are kept as you gave them.',
    );
  });

  // Breaks if a round the reviewer returns drops the cards its whole round
  // names, so they leave the user's Needs you while it shows.
  it('returnedRound_KeepsTheCards', () => {
    const whole = { ...shownOf(), cards: ['managers/I29'] };

    expect(
      returnedRound(BUILT_IN_KINDS, whole, firstBody(), CALLOUTS).cards,
    ).toEqual(['managers/I29']);
  });

  // Breaks if the returned form's draft loses the user's earlier answer or
  // form note, or takes another item's answer.
  it('shownBodyOf_Returned_DraftsTheEarlierAnswers', () => {
    const saved = savedBodyOf(BUILT_IN_KINDS, shownOf(), firstBody());

    const draft = shownBodyOf(BUILT_IN_KINDS, returnedOf(), saved);

    expect(draft.note).toBe('first');
    expect(draft.answers).toMatchObject([{ index: 1, choice: 2 }]);
    expect(draft.finding_answers).toMatchObject([
      { index: 1, not_applicable: true },
    ]);
    expect(draft.notice_comments).toEqual([]);
  });

  // Breaks if a held-back answer, a notice comment, the settle's override
  // or a first pick is lost from the file, or an answer lands at a returned
  // round's index.
  it('savedBodyOf_Returned_HoldsTheWholeAnswerSet', () => {
    const saved = savedBodyOf(BUILT_IN_KINDS, returnedOf(), secondBody());

    expect(saved.note).toBe('second');
    expect(saved.answers).toMatchObject([
      { index: 1, choice: 1, notes: 'a' },
      { index: 2, choice: 2, settled_by: 'reviewer', override: 'No' },
      { index: 3, choice: 1 },
      { index: 4, choice: 1 },
    ]);
    expect(saved.finding_answers).toMatchObject([
      { index: 1, choice: 2, action: 'fix_now' },
    ]);
    expect(saved.notice_comments).toEqual([{ index: 1, comment: 'own' }]);
    expect(saved[PROBE_PICKS_BODY_KEY]).toEqual([{ index: 2, first_pick: 2 }]);
  });

  // Breaks if the results leave out a held-back item, take a returned
  // round's numbers, or lose the settle.
  it('answersResult_Returned_AnswersEverySentItem', () => {
    const { results, note } = answersResult(
      BUILT_IN_KINDS,
      returnedOf(),
      'submitted',
      secondBody(),
      false,
      'user',
    );

    expect(note).toBe('second');
    expect(results.question).toMatchObject([
      { index: 1, title: 'A', choice: 1, notes: 'a' },
      { index: 2, title: 'B', choice: 2, settled_by: 'reviewer' },
      { index: 3, title: 'C', choice: 1 },
    ]);
    expect(results.finding).toMatchObject([{ index: 1, choice: 2 }]);
    expect(results.notice).toHaveLength(1);
  });

  // Breaks if a reopen from the saved file shows other items, other
  // callouts or another draft than the live return did.
  it('savedReturnedRound_Reopen_MatchesTheLiveReturn', () => {
    const savedAtReturn = savedBodyOf(BUILT_IN_KINDS, shownOf(), firstBody());
    const live = returnedOf();
    const savedDraft = savedBodyOf(BUILT_IN_KINDS, live, secondBody());

    const reopened = savedReturnedRound(
      BUILT_IN_KINDS,
      shownOf(),
      savedAtReturn,
      CALLOUTS,
    );

    expect(reopened).toEqual(live);
    expect(shownBodyOf(BUILT_IN_KINDS, reopened, savedDraft)).toEqual(
      readFormBody(BUILT_IN_KINDS, live, secondBody()),
    );
  });

  // Breaks if saved callouts that are no list, empty, malformed, or name an
  // item the round lacks reopen as a returned round.
  it.each([
    { case: 'no list', callouts: null },
    { case: 'an empty list', callouts: [] },
    { case: 'a malformed entry', callouts: [{ kind: 'question', index: 1 }] },
    {
      case: 'an item the round lacks',
      callouts: [{ kind: 'question', index: 9, text: 'Why?' }],
    },
  ])('savedReturnedRound_BadCallouts_Throws: $case', ({ callouts }) => {
    expect(() =>
      savedReturnedRound(BUILT_IN_KINDS, shownOf(), {}, callouts),
    ).toThrow();
  });

  // Breaks if a second return nests the first, shows the items the first
  // return showed instead of the new callouts, or loses an answer the user
  // gave in the first returned round.
  it('returnedRound_SecondReturn_BuildsFromTheWholeRound', () => {
    const first = returnedOf();
    const whole = wholeOf(BUILT_IN_KINDS, first, secondBody());

    const second = returnedRound(BUILT_IN_KINDS, whole.round, whole.body, [
      { kind: 'question', index: 1, text: 'Why A?' },
    ]);

    expect(second.returned?.whole).toBe(first.returned?.whole);
    expect(
      second.items.question?.map((each) => (each as Question).title),
    ).toEqual(['A']);
    expect(second.items.finding).toEqual([]);
    const { results } = answersResult(
      BUILT_IN_KINDS,
      second,
      'submitted',
      body([answer({ index: 1, choice: 2 })]),
      false,
      'user',
    );
    expect(results.question).toMatchObject([
      { index: 1, title: 'A', choice: 2 },
      { index: 2, title: 'B', settled_by: 'reviewer' },
      { index: 3, title: 'C', choice: 1 },
    ]);
    expect(results.finding).toMatchObject([{ index: 1, choice: 2 }]);
  });

  // Breaks if a settle applies to a returned round, whose answers would then
  // land off their items.
  it('settledRound_Returned_Refuses', () => {
    expect(() =>
      settledRound(
        BUILT_IN_KINDS,
        returnedOf(),
        [
          {
            kind: 'question',
            index: 1,
            settle: { choice: 1, cite: 'R1', reason: REASON },
          },
        ],
        LIVE_CALL,
      ),
    ).toThrow(RoundError);
  });

  // Breaks if a held-back pick that approves an action stops posting its
  // approval when the returned round is submitted.
  it('approvalMessage_Returned_KeepsTheHeldBackApproval', () => {
    const round = parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      questions: [
        question({
          title: 'Push',
          approves: [{ choice: 1, action: 'push main' }],
        }),
        question({ title: 'Name' }),
      ],
    });
    const returned = returnedRound(
      BUILT_IN_KINDS,
      round,
      body([answer({ index: 1, choice: 1 }), answer({ index: 2, choice: 2 })]),
      [{ kind: 'question', index: 2, text: 'Why?' }],
    );

    const message = approvalMessage(
      BUILT_IN_KINDS,
      returned,
      body([answer({ index: 1, choice: 1 })]),
    );

    expect(message).toContain('push main');
  });
});

// The built-in kind with this id.
function builtInKind(id: string): MainItemKind {
  const kind = BUILT_IN_KINDS.find((each) => each.spec.id === id);
  if (kind === undefined) {
    throw new Error(`no built-in kind ${id}`);
  }
  return kind;
}

describe('reviewedRound', () => {
  // Parsed inside each test: the finding's origin registers only then.
  const reviewRound = () =>
    parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      overview: 'Two things.',
      questions: [question()],
      findings: [
        finding({
          choices: [
            { text: 'Fix it', reason: 'One line.' },
            { text: 'Later', reason: 'Rare.', action: 'follow_up' },
          ],
        }),
      ],
      notices: [notice()],
      memory_reviews: [memoryReview()],
    });
  const shownQuestion = (round: Round) =>
    (round.items.question ?? [])[0] as Question;
  const shownMemoryReview = (round: Round) =>
    (round.items.memory_review ?? [])[0] as MemoryReview;
  const shownFinding = (round: Round) =>
    (round.items.finding ?? [])[0] as Finding;

  // Breaks if an override is dropped, a field it does not name changes, or
  // recommend_action alone keeps a recommend outside its action.
  it.each([
    {
      case: 'a question recommend and rationale',
      items: [
        { kind: 'question', index: 1, recommend: 2, rationale: 'B fits.' },
      ],
      kind: 'question',
      item: (round: Round) => ({
        ...shownQuestion(round),
        recommend: 2,
        rationale: 'B fits.',
      }),
    },
    {
      case: 'a finding recommend and recommend_action',
      items: [
        {
          kind: 'finding',
          index: 1,
          recommend: 2,
          recommend_action: 'follow_up',
        },
      ],
      kind: 'finding',
      item: (round: Round) => ({
        ...shownFinding(round),
        recommend: 2,
        recommend_action: 'follow_up',
      }),
    },
    {
      case: 'a finding recommend_action with no choices alone',
      items: [{ kind: 'finding', index: 1, recommend_action: 'leave_it' }],
      kind: 'finding',
      item: (round: Round) => ({
        ...shownFinding(round),
        recommend: null,
        recommend_action: 'leave_it',
      }),
    },
    {
      case: "a memory review's recommend and rationale",
      items: [
        {
          kind: 'memory_review',
          index: 1,
          recommend: 1,
          rationale: 'The guard can be turned off.',
        },
      ],
      kind: 'memory_review',
      item: (round: Round) => ({
        ...shownMemoryReview(round),
        recommend: 1,
        rationale: 'The guard can be turned off.',
      }),
    },
  ])(
    'reviewedRound_Overrides_ChangesTheItem: $case',
    ({ items, kind, item }) => {
      const round = reviewRound();

      const reviewed = reviewedRound(BUILT_IN_KINDS, round, items, '');

      expect(reviewed.items[kind]).toEqual([item(round)]);
      expect(reviewed.overview).toBe('Two things.');
    },
  );

  // Breaks if a refused field passes, or an entry naming no item is skipped.
  it.each([
    {
      case: 'a recommend past the choices',
      items: [{ kind: 'question', index: 1, recommend: 5 }],
      text: "Question 1: 'Naming' has 2 choices; recommend was 5. Use a number from 1 to 2.",
    },
    {
      case: "a finding's rationale",
      items: [{ kind: 'finding', index: 1, rationale: 'x' }],
      text: 'Finding 1: unknown field(s) rationale.',
    },
    {
      case: "a notice's recommend",
      items: [{ kind: 'notice', index: 1, recommend: 1 }],
      text: 'Notice 1: unknown field(s) recommend.',
    },
    {
      case: 'a memory review recommend 3 with no replacement',
      items: [{ kind: 'memory_review', index: 1, recommend: 3 }],
      text: "Memory review 1: 'Ask before every push' has 2 choices; recommend was 3.",
    },
    {
      case: 'a memory review recommend_action',
      items: [{ kind: 'memory_review', index: 1, recommend_action: 'fix_now' }],
      text: 'Memory review 1: unknown field(s) recommend_action.',
    },
    {
      case: 'an index past the kind',
      items: [{ kind: 'question', index: 3, recommend: 1 }],
      text: 'Question 3: is not in the round, which has 1 question.',
    },
    {
      case: 'an item listed twice',
      items: [
        { kind: 'question', index: 1, recommend: 1 },
        { kind: 'question', index: 1, recommend: 2 },
      ],
      text: 'Question 1: is listed twice in items.',
    },
    {
      case: 'an unknown kind',
      items: [{ kind: 'poll', index: 1, recommend: 1 }],
      text: 'ask_round items names no item kind "poll".',
    },
  ])(
    'reviewedRound_Overrides_Refuses: $case',
    ({ items, text }: { items: ReviewedItem[]; text: string }) => {
      let thrown: unknown = null;
      try {
        reviewedRound(BUILT_IN_KINDS, reviewRound(), items, '');
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(RoundError);
      expect(roundErrorText(BUILT_IN_KINDS, thrown as RoundError)).toContain(
        text,
      );
    },
  );

  // Breaks if the note is dropped, written with no overview's leading space
  // rule, or an empty note changes the overview.
  it.each([
    {
      case: 'after the overview',
      overview: 'Two things.',
      note: ' See B. ',
      shown: 'Two things. **Review note:** See B.',
    },
    {
      case: 'alone with no overview',
      overview: '',
      note: 'See B.',
      shown: '**Review note:** See B.',
    },
    {
      case: 'left out when blank',
      overview: 'Two things.',
      note: '  ',
      shown: 'Two things.',
    },
  ])('reviewedRound_Note_ $case', ({ overview, note, shown }) => {
    const round = reviewRound();

    const reviewed = reviewedRound(
      BUILT_IN_KINDS,
      { ...round, overview },
      [],
      note,
    );

    expect(reviewed.overview).toBe(shown);
    expect(reviewed.items).toEqual(round.items);
  });
});

// Breaks if a kind's fingerprint stops being args-shaped, which pass_round
// relies on to build a reviewed item, or a built-in kind has no fixture here.
describe('fingerprintContent', () => {
  const fixtures: Record<string, { name: string; args: object }[]> = {
    question: [
      {
        name: 'question',
        args: question({ approves: [{ choice: 1, action: 'push main' }] }),
      },
      { name: 'look question', args: lookQuestion() },
    ],
    finding: [
      {
        name: 'finding',
        args: finding({ action_reasons: { follow_up: 'Later is fine.' } }),
      },
    ],
    notice: [{ name: 'notice', args: notice({ badge: 'Decided' }) }],
    memory_review: [
      { name: 'memory review', args: memoryReview() },
      {
        name: 'memory review with every optional field',
        args: memoryReview({
          replacement: 'Ask before a push past PR protection.',
          sources: '`managers/D7`',
          research: { findings: ['R30.4'], searches: [], forked: 'both hold' },
        }),
      },
    ],
  };
  const rows = BUILT_IN_KINDS.flatMap((kind) => {
    const named: { name: string; args: object | null }[] = fixtures[
      kind.spec.id
    ] ?? [{ name: `${kind.spec.id} (no fixture)`, args: null }];
    return named.flatMap(({ name, args }) =>
      [null, 'compact'].map((layout) => ({ kind, name, args, layout })),
    );
  });

  it.each(rows)(
    'fingerprintContent_ParsesBackToTheItem: $name, layout $layout',
    ({ kind, args, layout }) => {
      if (args === null) {
        throw new Error(`no fixture for built-in kind ${kind.spec.id}`);
      }
      const at = { at: 'item', kind: kind.spec.id, number: 1 } as const;
      const withLayout = (fields: object) =>
        layout === null ? fields : { ...fields, layout };
      const item = kind.parse(withLayout(args), at);

      expect(
        kind.parse(
          withLayout(kind.fingerprintContent(item) as Record<string, unknown>),
          at,
        ),
      ).toEqual(item);
    },
  );
});

// Breaks if an approving choice can be answered by the reviewer, or a kind
// that approves nothing is refused.
describe('approvesAnyChoice', () => {
  it.each([
    {
      case: 'a question with approves',
      id: 'question',
      args: question({ approves: [{ choice: 2, action: 'push main' }] }),
      approves: true,
    },
    {
      case: 'a question without approves',
      id: 'question',
      args: question(),
      approves: false,
    },
    { case: 'a finding', id: 'finding', args: finding(), approves: false },
    { case: 'a notice', id: 'notice', args: notice(), approves: false },
    {
      case: 'a memory review',
      id: 'memory_review',
      args: memoryReview(),
      approves: false,
    },
  ])('approvesAnyChoice_ $case', ({ id, args, approves }) => {
    const kind = builtInKind(id);
    const item = kind.parse(args, { at: 'item', kind: id, number: 1 });

    expect(approvesAnyChoice(kind, item, 1)).toBe(approves);
  });
});

describe('settledRound', () => {
  // `heldRound` with `questions` in place of A, B and C, the repeat question
  // still after them.
  function heldRoundOf(questions: Record<string, unknown>[]): Round {
    const round = parseRound(BUILT_IN_KINDS, { heading: 'H', questions });
    const parsed = round.items.question ?? [];
    return {
      ...round,
      items: { ...round.items, question: [...parsed, parsed[0]] },
      repeat: {
        index: parsed.length,
        source_round: 'src',
        source_index: 0,
        order: [2, 1],
      },
    };
  }

  // A round holding one memory review with no replacement.
  function memoryReviewRound(): Round {
    return parseRound(BUILT_IN_KINDS, {
      heading: 'H',
      memory_reviews: [memoryReview()],
    });
  }

  // Breaks if any one refusal is dropped, so a settle the user alone may
  // answer, one that answers nothing, or a second settling of a shown round
  // reaches the shown form. A row with no `path` is refused at its item.
  it.each<{
    case: string;
    round?: () => Round;
    item: ReviewedItem;
    kind?: string;
    path?: RoundErrorPath;
    problem: string;
  }>([
    {
      case: 'a round settled already',
      round: () =>
        settledRound(BUILT_IN_KINDS, heldRound(), [SETTLE_B], LIVE_CALL),
      item: {
        kind: 'question',
        index: 1,
        settle: { choice: 1, cite: 'R1', reason: REASON },
      },
      path: { at: 'call' },
      problem:
        'The round is settled already: its settles apply once, to the ' +
        'round as sent.',
    },
    {
      case: 'a notice',
      item: {
        kind: 'notice',
        index: 1,
        settle: { choice: 1, cite: 'R1', reason: REASON },
      },
      kind: 'notice',
      problem: 'takes no settle.',
    },
    {
      case: 'a settle beside a recommend',
      item: { ...SETTLE_B, recommend: 1 },
      kind: 'question',
      problem:
        'has a settle beside a recommend, rationale or recommend_action: ' +
        'send the settle without them.',
    },
    {
      case: 'the repeat question',
      item: {
        kind: 'question',
        index: 4,
        settle: { choice: 1, cite: 'R1', reason: REASON },
      },
      kind: 'question',
      problem: "is the app's repeat question, which only the user answers.",
    },
    {
      case: 'a look question',
      round: () => heldRoundOf([question({ title: 'A' }), lookQuestion()]),
      item: {
        kind: 'question',
        index: 2,
        settle: { choice: 1, cite: 'R1', reason: REASON },
      },
      kind: 'question',
      problem:
        'is a look sign-off, which only the user may answer: pass it with ' +
        'its verdict in looks.',
    },
    {
      case: 'a question with an approving choice',
      round: () =>
        heldRoundOf([
          question({ title: 'A' }),
          question({ approves: [{ choice: 1, action: 'push main' }] }),
        ]),
      item: {
        kind: 'question',
        index: 2,
        settle: { choice: 2, cite: 'R1', reason: REASON },
      },
      kind: 'question',
      problem:
        'has a choice that approves an action, so only the user may answer it.',
    },
    {
      case: 'a blank cite',
      item: {
        kind: 'question',
        index: 1,
        settle: { choice: 1, cite: '  ', reason: REASON },
      },
      kind: 'question',
      problem: 'has a settle with no cite: name the source it rests on.',
    },
    {
      case: 'a blank reason',
      item: {
        kind: 'question',
        index: 1,
        settle: { choice: 1, cite: 'R1', reason: '  ' },
      },
      kind: 'question',
      problem:
        'has a settle with no reason: give the user one plain sentence on why.',
    },
    {
      case: 'a question settle with an action',
      item: {
        kind: 'question',
        index: 1,
        settle: { choice: 1, action: 'fix_now', cite: 'R1', reason: REASON },
      },
      kind: 'question',
      problem: 'takes no action in its settle: send choice, cite and reason.',
    },
    {
      case: 'a memory review',
      round: memoryReviewRound,
      item: {
        kind: 'memory_review',
        index: 1,
        settle: { choice: 2, cite: 'R1', reason: REASON },
      },
      kind: 'memory_review',
      problem:
        'is a memory review, which only the user may answer: send your ' +
        'pick as its recommend.',
    },
    {
      case: 'a finding settle with no action',
      item: {
        kind: 'finding',
        index: 1,
        settle: { choice: 1, cite: 'R1', reason: REASON },
      },
      kind: 'finding',
      problem: 'needs an action in its settle.',
    },
    {
      case: 'a question choice past its choices',
      item: {
        kind: 'question',
        index: 1,
        settle: { choice: 5, cite: 'R1', reason: REASON },
      },
      kind: 'question',
      problem: 'has a settle that answers nothing: pick a choice the item has.',
    },
    {
      case: 'a finding choice under another action',
      item: {
        kind: 'finding',
        index: 1,
        settle: { choice: 1, action: 'follow_up', cite: 'R1', reason: REASON },
      },
      kind: 'finding',
      problem: 'has a settle that answers nothing: pick a choice the item has.',
    },
  ])('settledRound_Refuses: $case', ({ round, item, kind, path, problem }) => {
    const held = (round ?? heldRound)();

    let refusal: unknown = null;
    try {
      settledRound(BUILT_IN_KINDS, held, [item], LIVE_CALL);
    } catch (error) {
      refusal = error;
    }

    expect(refusal).toBeInstanceOf(RoundError);
    expect(refusal).toMatchObject({
      path: path ?? { at: 'item', kind, number: item.index },
      problem,
    });
  });

  // Breaks if a settled item stays on the form, its notice is worded from
  // the raw action id, shows the cite or lands out of order, or the repeat
  // question or a probe keeps its sent index.
  it.each<{
    case: string;
    settles: ReviewedItem[];
    options?: { requireReason: boolean };
    questions: string[];
    findings: number;
    settleNotices: { title: string; context: string }[];
    settled: [string, number, number][];
    repeatIndex: number;
    probeIndexes: number[];
  }>([
    {
      case: 'a question',
      settles: [SETTLE_B],
      questions: ['A', 'C', 'A'],
      findings: 1,
      settleNotices: [
        {
          title: 'B: b2',
          context: 'Settled in review: b2. Research backed: saves stay apart.',
        },
      ],
      settled: [['question', 2, 2]],
      repeatIndex: 2,
      probeIndexes: [1],
    },
    {
      case: 'a replayed save with no reason',
      settles: [
        {
          kind: 'question',
          index: 2,
          settle: { choice: 2, cite: 'R30.4', reason: '' },
        },
      ],
      options: SAVED_REPLAY,
      questions: ['A', 'C', 'A'],
      findings: 1,
      settleNotices: [{ title: 'B: b2', context: 'Settled in review: b2.' }],
      settled: [['question', 2, 2]],
      repeatIndex: 2,
      probeIndexes: [1],
    },
    {
      case: 'a finding by its action alone',
      settles: [
        {
          kind: 'finding',
          index: 1,
          settle: { choice: 0, action: 'leave_it', cite: 'R1', reason: REASON },
        },
      ],
      questions: ['A', 'B', 'C', 'A'],
      findings: 0,
      settleNotices: [
        {
          title: 'Cache key: Leave it',
          context:
            'Settled in review: Leave it. The user picked this last time.',
        },
      ],
      settled: [['finding', 1, 2]],
      repeatIndex: 3,
      probeIndexes: [2],
    },
    {
      case: 'a finding by its action and a choice',
      settles: [
        {
          kind: 'finding',
          index: 1,
          settle: { choice: 2, action: 'fix_now', cite: 'R2', reason: REASON },
        },
      ],
      questions: ['A', 'B', 'C', 'A'],
      findings: 0,
      settleNotices: [
        {
          title: 'Cache key: Fix now — Key per profile',
          context:
            'Settled in review: Fix now — Key per profile. The user picked this last time.',
        },
      ],
      settled: [['finding', 1, 2]],
      repeatIndex: 3,
      probeIndexes: [2],
    },
    {
      case: 'A and B, the repeat and the probe moving up two',
      settles: [
        {
          kind: 'question',
          index: 1,
          settle: { choice: 1, cite: 'R1', reason: REASON },
        },
        SETTLE_B,
      ],
      questions: ['C', 'A'],
      findings: 1,
      settleNotices: [
        {
          title: 'A: module_a',
          context:
            'Settled in review: module_a. The user picked this last time.',
        },
        {
          title: 'B: b2',
          context: 'Settled in review: b2. Research backed: saves stay apart.',
        },
      ],
      settled: [
        ['question', 1, 2],
        ['question', 2, 3],
      ],
      repeatIndex: 1,
      probeIndexes: [0],
    },
    {
      case: 'the probed question, its probe dropped',
      settles: [
        {
          kind: 'question',
          index: 3,
          settle: { choice: 2, cite: 'R3', reason: REASON },
        },
      ],
      questions: ['A', 'B', 'A'],
      findings: 1,
      settleNotices: [
        {
          title: 'C: module_b',
          context:
            'Settled in review: module_b. The user picked this last time.',
        },
      ],
      settled: [['question', 3, 2]],
      repeatIndex: 2,
      probeIndexes: [],
    },
    {
      case: 'two settles, the notices in the order sent',
      settles: [
        {
          kind: 'finding',
          index: 1,
          settle: { choice: 0, action: 'leave_it', cite: 'R1', reason: REASON },
        },
        SETTLE_B,
      ],
      questions: ['A', 'C', 'A'],
      findings: 0,
      settleNotices: [
        {
          title: 'Cache key: Leave it',
          context:
            'Settled in review: Leave it. The user picked this last time.',
        },
        {
          title: 'B: b2',
          context: 'Settled in review: b2. Research backed: saves stay apart.',
        },
      ],
      settled: [
        ['finding', 1, 2],
        ['question', 2, 3],
      ],
      repeatIndex: 2,
      probeIndexes: [1],
    },
  ])(
    'settledRound_ShownRound: $case',
    ({
      settles,
      options = LIVE_CALL,
      questions,
      findings,
      settleNotices,
      settled,
      repeatIndex,
      probeIndexes,
    }) => {
      const held = heldRound();

      const shown = settledRound(BUILT_IN_KINDS, held, settles, options);

      expect(
        (shown.items.question ?? []).map((each) => (each as Question).title),
      ).toEqual(questions);
      expect(shown.items.finding).toHaveLength(findings);
      expect(shown.items.notice).toEqual([
        ...(held.items.notice ?? []),
        ...settleNotices.map((each) => ({
          ...each,
          badge: 'Decided',
          layout: null,
        })),
      ]);
      expect(
        shown.settled?.map((each) => [each.kind, each.index, each.notice]),
      ).toEqual(settled);
      expect(shown.repeat?.index).toBe(repeatIndex);
      expect(shown.probes?.map((probe) => probe.index)).toEqual(probeIndexes);
    },
  );

  it('settledRound_NoSettle_ReturnsTheRound', () => {
    const held = heldRound();

    expect(
      settledRound(
        BUILT_IN_KINDS,
        held,
        [{ kind: 'question', index: 1, recommend: 2 }],
        LIVE_CALL,
      ),
    ).toBe(held);
  });
});

describe('a registered kind', () => {
  const kinds = [...BUILT_IN_KINDS, pollKind];
  const args = { heading: 'H', overview: 'O', polls: [POLL] };

  // The tool error text of the RoundError parseRound throws for these args
  // under `known`.
  function errorUnder(known: readonly MainItemKind[], raw: unknown): string {
    try {
      parseRound(known, raw);
    } catch (error) {
      if (error instanceof RoundError) {
        return roundErrorText(known, error);
      }
      throw error;
    }
    throw new Error('parseRound accepted the round');
  }

  it('parses its list from its argsKey', () => {
    expect(parseRound(kinds, args).items.poll).toEqual([POLL]);
  });

  it('lists its argsKey after questions in the unknown-field error', () => {
    expect(errorUnder(kinds, { ...args, extra: 1 })).toBe(
      "ask_round got unknown field(s): extra. It takes 'heading', " +
        "'overview', 'layout', 'cards', 'notices', 'findings', 'memory_reviews', " +
        "'questions', and 'polls'.",
    );
  });

  it('names its noun last in the empty-round error', () => {
    expect(errorUnder(kinds, { heading: 'H' })).toBe(
      'ask_round needs at least one notice, finding, memory review, question or poll.',
    );
  });

  it("words its parse error with its noun and the item's number", () => {
    expect(errorUnder(kinds, { heading: 'H', polls: [{}] })).toBe(
      'Poll 1: each poll needs a title.',
    );
  });

  it('writes its body key first, then the built-ins in saved order', () => {
    const round = parseRound(kinds, args);

    expect(Object.keys(readFormBody(kinds, round, {}))).toEqual([
      'note',
      'poll_answers',
      'answers',
      'memory_review_answers',
      'finding_answers',
      'notice_comments',
    ]);
  });

  it('writes round_id after outcome, its result key first after next, then the built-ins', () => {
    const round = parseRound(kinds, args);
    const result = answersResult(
      kinds,
      round,
      'submitted',
      recommendedBody(kinds, round),
      false,
      'user',
    );

    expect(
      Object.keys(
        roundPayload(kinds, result, { formId: 'f1', finishedWaiting: 0 }),
      ),
    ).toEqual([
      'outcome',
      'round_id',
      'summary',
      'next',
      'polls',
      'answers',
      'memory_reviews',
      'findings',
      'notices',
    ]);
  });

  it('holds its results at its kind id', () => {
    const round = parseRound(kinds, args);
    const result = answersResult(
      kinds,
      round,
      'submitted',
      recommendedBody(kinds, round),
      false,
      'user',
    );

    expect(result.results.poll).toEqual([
      { index: 1, title: 'Lunch', status: 'answered', vote: 1 },
    ]);
  });

  it('counts its items after the questions in the summary', () => {
    const round = parseRound(kinds, { ...args, questions: [question()] });
    const result = answersResult(
      kinds,
      round,
      'submitted',
      recommendedBody(kinds, round),
      false,
      'user',
    );

    expect(roundPayload(kinds, result, null).summary).toBe(
      '1 question, 1 poll: 2 answered, 0 not applicable, 0 untouched.',
    );
  });

  it('writes an empty list for it in a round with none', () => {
    const round = parseRound(kinds, { heading: 'H', questions: [question()] });
    const result = answersResult(
      kinds,
      round,
      'submitted',
      readFormBody(kinds, round, {}),
      false,
      'user',
    );

    expect(readFormBody(kinds, round, {}).poll_answers).toEqual([]);
    expect(roundPayload(kinds, result, null).polls).toEqual([]);
  });

  it('holds an empty list for every registered kind in a no-round result', () => {
    expect(noRoundResult(kinds).results).toEqual({
      notice: [],
      finding: [],
      memory_review: [],
      question: [],
      poll: [],
    });
  });

  it('is an unknown field once disposed', () => {
    const registry = createKindRegistry();
    for (const kind of BUILT_IN_KINDS) {
      registry.register(kind);
    }
    registry.register(pollKind).dispose();

    expect(errorUnder(registry.kinds(), args)).toMatch(
      /^ask_round got unknown field\(s\): polls\. It takes /,
    );
  });

  it("leaves a disposed kind's list in a parsed round out of the body and payload", () => {
    const round = parseRound(kinds, { ...args, questions: [question()] });
    const result = answersResult(
      BUILT_IN_KINDS,
      round,
      'submitted',
      readFormBody(BUILT_IN_KINDS, round, {}),
      false,
      'user',
    );

    expect(readFormBody(BUILT_IN_KINDS, round, {})).not.toHaveProperty(
      'poll_answers',
    );
    expect(roundPayload(BUILT_IN_KINDS, result, null)).not.toHaveProperty(
      'polls',
    );
  });
});
