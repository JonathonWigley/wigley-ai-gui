import { describe, expect, it } from 'vitest';
import {
  type AnswersPayload,
  type FormsService,
  type FormsSession,
  type QuestionResearch,
  type Round,
  RoundError,
} from '../contract';
import { useBuiltInFindingOrigins } from '../finding-origins.test-support';
import { BUILT_IN_KINDS } from './kinds/formats';
import { memoryReview } from './kinds/memory-review/memory-review.test-support';
import {
  itemsMissingResearch,
  type MissingResearch,
  researchRequired,
} from './research-required';
import { approvalWithoutApproves, withAskRoundRules } from './ask-round-rules';
import { parseRound } from './round';

useBuiltInFindingOrigins();

function question(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Pick a name',
    summary: 'Which name the file takes.',
    context: 'Two names fit.',
    choices: ['A', 'B'],
    recommend: 2,
    rationale: 'B fits.',
    ...overrides,
  };
}

const RESEARCH: QuestionResearch = {
  findings: ['R30.4'],
  searches: ['cache key per profile'],
  forked: 'two viable choices',
};

// `args` parsed with the built-in kinds, with RESEARCH sent on the questions
// numbered in `researched`.
function roundOf(
  args: Record<string, unknown>,
  researched: readonly number[] = [],
): Round {
  const questions = Array.isArray(args.questions)
    ? {
        questions: args.questions.map((item: object, i) =>
          researched.includes(i + 1) ? { ...item, research: RESEARCH } : item,
        ),
      }
    : {};
  return parseRound(BUILT_IN_KINDS, {
    heading: 'Pick',
    ...args,
    ...questions,
  });
}

describe('itemsMissingResearch', () => {
  // Breaks if an item with research is listed, a look or approves question
  // is not exempt, a memory review is skipped, a finding is listed,
  // the kinds leave registration order, the noun is another kind's, or the
  // index is 0-based or counts another kind's items.
  it.each<{
    case: string;
    round: () => Round;
    missing: MissingResearch[];
  }>([
    {
      case: 'one of three missing',
      round: () =>
        roundOf(
          {
            questions: [
              question({ title: 'Name' }),
              question({ title: 'Cache key' }),
              question({ title: 'Folder' }),
            ],
          },
          [1, 3],
        ),
      missing: [{ noun: 'question', index: 2, title: 'Cache key' }],
    },
    {
      case: 'all complete',
      round: () =>
        roundOf(
          {
            questions: [
              question({ title: 'Name' }),
              question({ title: 'Cache key' }),
            ],
          },
          [1, 2],
        ),
      missing: [],
    },
    {
      case: 'a look question exempt',
      round: () =>
        roundOf({
          questions: [
            question({
              title: 'Shop popup',
              summary: 'Match the mock. ![Reference](/r/ref.png)',
              context: '![render](/r/whole.png)',
              look: { sign_off: 1 },
            }),
            question({ title: 'Cache key' }),
          ],
        }),
      missing: [{ noun: 'question', index: 2, title: 'Cache key' }],
    },
    {
      case: 'an approves question exempt',
      round: () =>
        roundOf({
          questions: [
            question({
              title: 'Push',
              approves: [{ choice: 1, action: 'push main' }],
            }),
            question({ title: 'Cache key' }),
          ],
        }),
      missing: [{ noun: 'question', index: 2, title: 'Cache key' }],
    },
    {
      case: 'a memory review missing research',
      round: () =>
        roundOf({
          memory_reviews: [
            memoryReview({ title: 'Ask first', research: RESEARCH }),
            memoryReview({ title: 'Log every push' }),
          ],
        }),
      missing: [{ noun: 'memory review', index: 2, title: 'Log every push' }],
    },
    {
      case: 'a memory review with research',
      round: () =>
        roundOf({ memory_reviews: [memoryReview({ research: RESEARCH })] }),
      missing: [],
    },
    {
      case: 'a memory review and a question both missing',
      round: () =>
        roundOf({
          questions: [question({ title: 'Cache key' })],
          memory_reviews: [memoryReview({ title: 'Log every push' })],
        }),
      missing: [
        { noun: 'question', index: 1, title: 'Cache key' },
        { noun: 'memory review', index: 1, title: 'Log every push' },
      ],
    },
    {
      case: 'a finding ignored',
      round: () =>
        roundOf(
          {
            findings: [
              {
                title: 'Stale cache',
                origin: 'caused',
                severity: 'important',
                impact: 'Users see stale data after a reload.',
                finding: 'The cache keeps entries after a reload.',
                proof: '- `cache.ts:40` never clears',
                choices: [
                  { text: 'Fix it', reason: 'One line.', action: 'fix_now' },
                  { text: 'Later', reason: 'Rare.', action: 'follow_up' },
                ],
                recommend: 1,
                recommend_action: 'fix_now',
              },
            ],
            questions: [question({ title: 'Name' }), question()],
          },
          [1],
        ),
      missing: [{ noun: 'question', index: 2, title: 'Pick a name' }],
    },
  ])('itemsMissingResearch_ $case', ({ round, missing }) => {
    expect(itemsMissingResearch(BUILT_IN_KINDS, round())).toEqual(missing);
  });
});

const REVIEWED_OWNER = 'row-w';

// `researchRequired` over an inner service whose open records its args
// and answers at once; only REVIEWED_OWNER's rounds are reviewed.
function wrappedSession(ownerId: string) {
  const opened: unknown[] = [];
  const inner = {
    startSession: () =>
      ({
        open: (args: unknown) => {
          opened.push(args);
          return Promise.resolve({} as AnswersPayload);
        },
        collect: () => Promise.resolve({} as AnswersPayload),
        end: () => {},
      }) as unknown as FormsSession,
    detach: () => {},
  } as FormsService;
  const session = withAskRoundRules(
    inner,
    () => BUILT_IN_KINDS,
    (owner) => [
      researchRequired(
        () => BUILT_IN_KINDS,
        () => owner === REVIEWED_OWNER,
      ),
    ],
  ).startSession({
    id: ownerId,
    info: { sessionId: 'host-1', projectDir: '/work' },
  });
  return { session, opened };
}

describe('researchRequired', () => {
  // Breaks if the check runs for an owner with no reviewer, reads the host's
  // session id in place of the row id, refuses malformed args instead of
  // passing them on, or lets a question with no research through.
  it.each<{
    case: string;
    ownerId: string;
    args: unknown;
    problem: string | null;
  }>([
    {
      case: 'reviewed and one missing',
      ownerId: REVIEWED_OWNER,
      args: { heading: 'Pick', questions: [question()] },
      problem:
        'needs research on question 1 "Pick a name", since a reviewer reads this form first.',
    },
    {
      case: 'reviewed and two missing',
      ownerId: REVIEWED_OWNER,
      args: {
        heading: 'Pick',
        questions: [question(), question({ title: 'Cache key' })],
      },
      problem:
        'needs research on question 1 "Pick a name", question 2 "Cache key", since a reviewer reads this form first.',
    },
    {
      case: 'reviewed, a memory review missing',
      ownerId: REVIEWED_OWNER,
      args: {
        heading: 'Pick',
        memory_reviews: [memoryReview({ title: 'X' })],
      },
      problem:
        'needs research on memory review 1 "X", since a reviewer reads this form first.',
    },
    {
      case: 'not reviewed',
      ownerId: 'row-x',
      args: { heading: 'Pick', questions: [question()] },
      problem: null,
    },
    {
      case: 'malformed args passed on',
      ownerId: REVIEWED_OWNER,
      args: { heading: 'Pick', questions: 'not a list' },
      problem: null,
    },
  ])('researchRequired_ $case', async ({ ownerId, args, problem }) => {
    const { session, opened } = wrappedSession(ownerId);

    const call = session.open(args, null, new AbortController().signal);

    if (problem === null) {
      await expect(call).resolves.toEqual({});
      expect(opened).toEqual([args]);
    } else {
      const error = await call.catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(RoundError);
      expect(error).toMatchObject({ path: { at: 'call' }, problem });
      expect(opened).toEqual([]);
    }
  });
});

describe('research check beside the ask_round rules', () => {
  // Breaks if a missing-research error replaces a rule's refusal instead of
  // joining it, so the caller fixes one of them per round trip.
  it('reports a missing research and a rule refusal in one error', async () => {
    const inner = {
      startSession: () =>
        ({
          open: () => Promise.resolve({} as AnswersPayload),
          collect: () => Promise.resolve({} as AnswersPayload),
          end: () => {},
        }) as unknown as FormsSession,
      detach: () => {},
    } as FormsService;
    const session = withAskRoundRules(
      inner,
      () => BUILT_IN_KINDS,
      () => [
        researchRequired(
          () => BUILT_IN_KINDS,
          () => true,
        ),
        approvalWithoutApproves,
      ],
    ).startSession({
      id: REVIEWED_OWNER,
      info: { sessionId: 'host-1', projectDir: '/work' },
    });

    const caught: unknown = await session
      .open(
        {
          heading: 'Pick',
          questions: [question({ kind: 'approval', title: 'Ship it' })],
        },
        null,
        new AbortController().signal,
      )
      .catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(RoundError);
    const error = caught as RoundError;
    expect([error.problem, ...error.also.map((each) => each.problem)]).toEqual([
      'needs research on question 1 "Ship it", since a reviewer reads this form first.',
      expect.stringContaining('sent back question 1 "Ship it"'),
    ]);
  });
});
