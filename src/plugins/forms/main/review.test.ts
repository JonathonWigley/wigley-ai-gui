import { describe, expect, it } from 'vitest';
import type { SessionsMainExports } from '../../sessions/contract';
import type {
  AnswerEntry,
  FindingAnswerEntry,
  FormBody,
  Round,
} from '../contract';
import { useBuiltInFindingOrigins } from '../finding-origins.test-support';
import { BUILT_IN_KINDS } from './kinds/formats';
import { answerCopyText, handOffText, ownerTitle } from './review';
import { parseRound } from './round';

useBuiltInFindingOrigins();

function question(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Name',
    summary: 'Which name the file takes.',
    context: 'Two names fit.',
    choices: ['A', 'B'],
    recommend: 2,
    rationale: 'B fits.',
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
      { text: 'Fix it', reason: 'It is one line.', action: 'fix_now' },
      { text: 'Later', reason: 'Reloads are rare.', action: 'follow_up' },
    ],
    recommend: 1,
    recommend_action: 'fix_now',
    ...overrides,
  };
}

function roundOf(args: Record<string, unknown>): Round {
  return parseRound(BUILT_IN_KINDS, { heading: 'Pick', ...args });
}

// The hand-off of `round` from `Worker title`'s row `row-w` as round `r-1`.
function handOff(
  round: Round,
  hand: { answers?: boolean; reviewNote?: string } = {},
): string {
  return handOffText(BUILT_IN_KINDS, {
    ownerTitle: 'Worker title',
    ownerId: 'row-w',
    roundId: 'r-1',
    round,
    answers: hand.answers ?? false,
    reviewNote: hand.reviewNote ?? 'Read the review guide first.',
    savedPath: '/home/user/.agents/wigley-forms/rounds/r-1.json',
  });
}

const HAND_OFF_HEAD = [
  'A form from "Worker title" (row row-w) waits for your review: round r-1, "Pick".',
  'Two things.',
  'Items:',
  '- notice 1: "Renamed" (Decided)',
  '- finding 1: "Stale cache" (caused, important) — choices: 1) [fix_now] Fix it 2) [follow_up] Later; recommended 1 (fix_now)',
  '- question 1: "Name" — choices: 1) A 2) B; recommended 2: B fits.; approves: choice 1 → push main',
];

describe('handOffText', () => {
  // Parsed inside each test: the finding's origin registers only then.
  const round = () =>
    roundOf({
    overview: 'Two things.',
    questions: [question({ approves: [{ choice: 1, action: 'push main' }] })],
    findings: [finding()],
    notices: [{ title: 'Renamed', context: 'Done.', badge: 'Decided' }],
    });

  // Breaks if a line is dropped or reordered, the answers clause shows with
  // the switch off, or an empty review note leaves a blank line.
  it.each([
    {
      case: 'the answers switch off',
      hand: {},
      tail: [
        'Answers switch: off.',
        'Read the review guide first.',
        'Next: call pass_round with round_id r-1.',
      ],
    },
    {
      case: 'the answers switch on',
      hand: { answers: true },
      tail: [
        'Answers switch: on.',
        'Read the review guide first.',
        'Next: call pass_round with round_id r-1, or answer_round for the items you are sure of, since the answers switch is on.',
      ],
    },
    {
      case: 'no review note',
      hand: { reviewNote: '' },
      tail: [
        'Answers switch: off.',
        'Next: call pass_round with round_id r-1.',
      ],
    },
  ])('handOffText_Round_WritesEachItem: $case', ({ hand, tail }) => {
    expect(handOff(round(), hand)).toBe([...HAND_OFF_HEAD, ...tail].join('\n'));
  });

  // Breaks if a cut counts UTF-16 units or drops the `…`.
  it.each([
    {
      case: 'a choice of 81 code points',
      value: 'x'.repeat(81),
      args: question({ choices: ['x'.repeat(81), 'B'] }),
      shown: `1) ${'x'.repeat(79)}… 2) B`,
      isWhole: false,
    },
    {
      case: 'a choice of 80 code points',
      value: 'x'.repeat(80),
      args: question({ choices: ['x'.repeat(80), 'B'] }),
      shown: `1) ${'x'.repeat(80)} 2) B`,
      isWhole: true,
    },
    {
      case: 'a rationale of 201 code points',
      value: 'r'.repeat(201),
      args: question({ rationale: 'r'.repeat(201) }),
      shown: `recommended 2: ${'r'.repeat(199)}…`,
      isWhole: false,
    },
    {
      case: 'a choice of 80 emoji',
      value: '😀'.repeat(80),
      args: question({ choices: ['😀'.repeat(80), 'B'] }),
      shown: `1) ${'😀'.repeat(80)} 2) B`,
      isWhole: true,
    },
  ])(
    'handOffText_LongValues_CutsThem: $case',
    ({ value, args, shown, isWhole }) => {
      const text = handOff(roundOf({ questions: [args] }));

      expect(text).toContain(shown);
      expect(text.includes(value)).toBe(isWhole);
    },
  );

  // Breaks if a long hand-off still writes its items, or points nowhere.
  it('handOffText_Over4000_PointsToTheSavedRound', () => {
    const many = roundOf({
      questions: Array.from({ length: 60 }, (_, i) =>
        question({
          title: `Question ${i + 1}`,
          choices: ['a'.repeat(80), 'b'.repeat(80)],
        }),
      ),
    });

    const lines = handOff(many).split('\n');

    expect(lines).toContain(
      'Items: 60 items; read them in the saved round /home/user/.agents/wigley-forms/rounds/r-1.json.',
    );
    expect(lines.filter((line) => line.startsWith('- '))).toEqual([]);
  });
});

// Breaks if the fallback order changes.
describe('ownerTitle', () => {
  it.each([
    {
      case: 'an editable title',
      titles: { user: 'Mine', agent: 'A', firstMessage: null },
      label: 'gamma 2',
      expected: 'Mine',
    },
    {
      case: 'every title null',
      titles: { user: null, agent: null, firstMessage: null },
      label: 'gamma 2',
      expected: 'gamma 2',
    },
    { case: 'no titles, no label', titles: null, label: null, expected: 'row-w' },
  ])('ownerTitle_ $case', ({ titles, label, expected }) => {
    const sessions = {
      titles: () => titles,
      label: () => label,
    } as unknown as Pick<SessionsMainExports, 'titles' | 'label'>;

    expect(ownerTitle(sessions, 'row-w')).toBe(expected);
  });
});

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

function findingAnswer(entry: Partial<FindingAnswerEntry>): FindingAnswerEntry {
  return {
    ...answer(entry),
    action: '',
    action_label: '',
    recommend_action_label: 'Fix now',
    ...entry,
  };
}

function body(
  answers: AnswerEntry[],
  findingAnswers: FindingAnswerEntry[] = [],
): FormBody {
  return {
    note: '',
    answers,
    finding_answers: findingAnswers,
    notice_comments: [],
  };
}

describe('answerCopyText', () => {
  // Rounds are built inside each test: the finding's origin registers only then.
  const oneQuestion = () => roundOf({ questions: [question()] });

  // Breaks if a pick, its notes, an n/a or an unanswered item is written
  // wrong, or a round with nothing to answer gains a colon.
  it.each([
    {
      case: 'a choice with notes',
      round: oneQuestion,
      body: body([answer({ choice: 2, notes: 'Use B.' })]),
      text: 'The user answered "Worker title"\'s form "Pick": question 1 → 2 (Use B.).',
    },
    {
      case: 'not applicable',
      round: oneQuestion,
      body: body([answer({ not_applicable: true })]),
      text: 'The user answered "Worker title"\'s form "Pick": question 1 → n/a.',
    },
    {
      case: 'untouched',
      round: oneQuestion,
      body: body([answer({})]),
      text: 'The user answered "Worker title"\'s form "Pick": question 1 → unanswered.',
    },
    {
      case: "a finding's header action",
      // follow_up has no choices here, so its header is a pick of its own.
      round: () =>
        roundOf({
          findings: [
            finding({
              choices: [
                { text: 'Fix it', reason: 'It is one line.', action: 'fix_now' },
              ],
            }),
          ],
        }),
      body: body([], [findingAnswer({ action: 'follow_up' })]),
      text: 'The user answered "Worker title"\'s form "Pick": finding 1 → follow_up.',
    },
    {
      case: 'notices only',
      round: () => roundOf({ notices: [{ title: 'Renamed', context: 'Done.' }] }),
      body: body([]),
      text: 'The user answered "Worker title"\'s form "Pick".',
    },
  ])('answerCopyText_Picks_WritesEachPart: $case', ({ round, body, text }) => {
    expect(answerCopyText(BUILT_IN_KINDS, 'Worker title', round(), body)).toBe(
      text,
    );
  });
});
