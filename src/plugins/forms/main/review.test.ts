import { describe, expect, it } from 'vitest';
import type { UserMessage } from '../../../contracts/agent';
import type { AgentFormHolds } from '../../../contracts/agent-forms';
import type { PresenterRoute } from '../../../contracts/presenter-route';
import type { ChatMainExports } from '../../chat/contract';
import type { SessionsMainExports } from '../../sessions/contract';
import type {
  AnswerEntry,
  FindingAnswerEntry,
  FormBody,
  HeldRound,
  Round,
} from '../contract';
import { useBuiltInFindingOrigins } from '../finding-origins.test-support';
import { BUILT_IN_KINDS } from './kinds/formats';
import {
  answerCopyText,
  answersHandOffText,
  createReviewHold,
  handOffText,
  ownerTitle,
  reviewNotice,
} from './review';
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

const HOOK_LINE = 'Read the review guide first.';

const NEXT_LINE =
  'Next: call pass_round with round_id r-1, or answer_round when you are sure of every item.';

// The hand-off of `round` from `Worker title`'s row `row-w` as round `r-1`.
function handOff(
  round: Round,
  hookLines: readonly string[] = [HOOK_LINE],
): string {
  return handOffText(BUILT_IN_KINDS, {
    ownerTitle: 'Worker title',
    ownerId: 'row-w',
    roundId: 'r-1',
    round,
    hookLines,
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

  // Breaks if a line is dropped or reordered, a hook line lands outside the
  // items and the Next line, or no hook line leaves a blank line.
  it.each([
    {
      case: 'a hook line',
      hookLines: [HOOK_LINE],
      tail: [HOOK_LINE, NEXT_LINE],
    },
    {
      case: 'no hook lines',
      hookLines: [],
      tail: [NEXT_LINE],
    },
  ])('handOffText_Round_WritesEachItem: $case', ({ hookLines, tail }) => {
    expect(handOff(round(), hookLines)).toBe(
      [...HAND_OFF_HEAD, ...tail].join('\n'),
    );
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

  // Breaks if a long hand-off still writes its items, points nowhere, or
  // drops its hook lines.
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
    expect(lines.slice(-2)).toEqual([HOOK_LINE, NEXT_LINE]);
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
    {
      case: 'no titles, no label',
      titles: null,
      label: null,
      expected: 'row-w',
    },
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
  note = '',
): FormBody {
  return {
    note,
    answers,
    finding_answers: findingAnswers,
    notice_comments: [],
  };
}

const SAVED_PATH = '/home/user/.agents/wigley-forms/rounds/r-1.json';

const ANSWERS_HEAD =
  'The user answered the form from "Worker title" (row row-w): round r-1, "Pick".';

const ANSWERS_NEXT =
  'Next: call release_round with round_id r-1 to send the answers on unchanged, or return_round with round_id r-1 and one callout per item you question.';

describe('answersHandOffText', () => {
  // Breaks if an answer line, the form note or a hook line is dropped or
  // misplaced, an empty note still writes its line, or a long hand-off still
  // writes its answers and note or loses its hook lines.
  it.each([
    {
      case: 'a pick with notes, an n/a, a form note and a hook line',
      round: () => roundOf({ questions: [question()], findings: [finding()] }),
      body: body(
        [answer({ choice: 2, notes: 'keep it' })],
        [findingAnswer({ not_applicable: true })],
        'ship Friday',
      ),
      hookLines: ['H'],
      lines: [
        ANSWERS_HEAD,
        'Answers:',
        '- finding 1 → n/a',
        '- question 1 → 2 (keep it)',
        'Form note: ship Friday',
        'H',
        ANSWERS_NEXT,
      ],
    },
    {
      case: 'no note and no hook lines',
      round: () => roundOf({ questions: [question()] }),
      body: body([answer({ choice: 1 })]),
      hookLines: [],
      lines: [ANSWERS_HEAD, 'Answers:', '- question 1 → 1', ANSWERS_NEXT],
    },
    {
      case: 'over 4000 code points',
      round: () =>
        roundOf({
          questions: Array.from({ length: 60 }, (_, i) =>
            question({ title: `Question ${i + 1}` }),
          ),
        }),
      body: body(
        Array.from({ length: 60 }, (_, i) =>
          answer({ index: i + 1, choice: 1, notes: 'n'.repeat(80) }),
        ),
        [],
        'ship Friday',
      ),
      hookLines: ['H'],
      lines: [
        ANSWERS_HEAD,
        `Answers: 60 items; read them in the saved round ${SAVED_PATH}.`,
        'H',
        ANSWERS_NEXT,
      ],
    },
  ])('answersHandOffText_ $case', ({ round, body, hookLines, lines }) => {
    const text = answersHandOffText(BUILT_IN_KINDS, {
      ownerTitle: 'Worker title',
      ownerId: 'row-w',
      roundId: 'r-1',
      round: round(),
      body,
      hookLines,
      savedPath: SAVED_PATH,
    });

    expect(text.split('\n')).toEqual(lines);
  });
});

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
                {
                  text: 'Fix it',
                  reason: 'It is one line.',
                  action: 'fix_now',
                },
              ],
            }),
          ],
        }),
      body: body([], [findingAnswer({ action: 'follow_up' })]),
      text: 'The user answered "Worker title"\'s form "Pick": finding 1 → follow_up.',
    },
    {
      case: 'notices only',
      round: () =>
        roundOf({ notices: [{ title: 'Renamed', context: 'Done.' }] }),
      body: body([]),
      text: 'The user answered "Worker title"\'s form "Pick".',
    },
  ])('answerCopyText_Picks_WritesEachPart: $case', ({ round, body, text }) => {
    expect(answerCopyText(BUILT_IN_KINDS, 'Worker title', round(), body)).toBe(
      text,
    );
  });
});

describe('reviewNotice', () => {
  // Breaks if a stop takes the other's summary or id, or a long heading is
  // quoted whole.
  it.each<{
    given: string;
    sent: 'before-user' | 'after-user' | 'copy';
    heading: string;
    id: string;
    summary: string;
  }>([
    {
      given: 'a held round',
      sent: 'before-user',
      heading: 'Pick',
      id: 'form:round-1:before-user:run1-3',
      summary: 'form "Pick" waits for review',
    },
    {
      given: 'held answers',
      sent: 'after-user',
      heading: 'Pick',
      id: 'form:round-1:after-user:run1-3',
      summary: 'the user answered "Pick"',
    },
    {
      given: 'the answer copy',
      sent: 'copy',
      heading: 'Pick',
      id: 'form:round-1:copy:run1-3',
      summary: 'the user answered "Pick"',
    },
    {
      given: 'a heading of 250 code points',
      sent: 'before-user',
      heading: '😀'.repeat(250),
      id: 'form:round-1:before-user:run1-3',
      summary: `form "${'😀'.repeat(199)}…" waits for review`,
    },
  ])('reviewNotice_Fields: $given', ({ sent, heading, id, summary }) => {
    expect(
      reviewNotice('round-1', sent, 'run1-3', 'Worker title', heading),
    ).toEqual({
      id,
      from: 'Worker title',
      kind: 'handoff',
      summary,
    });
  });
});

const OWNER = 'row-w';
const PRESENT_IN = 'row-mgr';

// A review hold over one route from OWNER to PRESENT_IN whose hand-offs each
// resolve with `reviewTurn`'s turn, over `service`'s holds; `notices` records
// each hand-off's notice id, `presented` each form `present` showed.
function reviewHoldOf(
  service: Partial<AgentFormHolds<Round, FormBody>>,
  startHex = 'run1',
  reviewTurn: () => Promise<number | null> = () => Promise.resolve(1),
) {
  const held = new Map<string, readonly HeldRound[]>();
  const notices: string[] = [];
  const logs: string[] = [];
  const route: PresenterRoute = {
    presentIn: PRESENT_IN,
    reviews: true,
    hooks: [],
  };
  const holds = {
    heldForm: (formId: string) => ({
      formId,
      ownerSessionId: OWNER,
      form: roundOf({ questions: [question()] }),
    }),
    present: () => 'shown' as const,
    releaseAnswers: () => 'released' as const,
    ...service,
  } as AgentFormHolds<Round, FormBody>;
  const review = createReviewHold({
    sessions: {
      presenterOf: () => route,
      onPresenterChanged: () => ({ dispose() {} }),
      titles: () => null,
      label: () => 'Worker title',
    },
    chat: {
      profileOf: () => 'p',
      send: () => Promise.resolve(),
      sendForReview: (_sessionId: string, message: UserMessage) => {
        notices.push(message.notice?.id ?? '');
        return reviewTurn();
      },
    } as unknown as Pick<
      ChatMainExports,
      'profileOf' | 'send' | 'sendForReview'
    >,
    chatSessions: {
      get: () => undefined,
      all: () => new Map(),
      on: () => ({ dispose() {} }),
    },
    held: {
      get: (key) => held.get(key),
      all: () => held,
      set: (key, value) => {
        held.set(key, value);
      },
      delete: (key) => {
        held.delete(key);
      },
      dispose() {},
    },
    holds: () => holds,
    kinds: () => BUILT_IN_KINDS,
    randomHex: () => startHex,
    savedPath: (roundId) => `/saved/${roundId}.json`,
    log: (message) => logs.push(message),
  });
  const holdRound = (formId: string) =>
    review.routing.held({
      formId,
      ownerSessionId: OWNER,
      form: roundOf({ questions: [question()] }),
    });
  const holdAnswers = (formId: string) =>
    review.routing.answersHeld({
      formId,
      ownerSessionId: OWNER,
      form: roundOf({ questions: [question()] }),
      body: body([answer({ choice: 1 })]),
    });
  return {
    review,
    held,
    notices,
    logs,
    holdRound,
    holdAnswers,
  };
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('createReviewHold', () => {
  // Breaks if the send counter restarting with a forms start repeats a notice
  // id chat already holds for the row's app run.
  it('hold_AfterAFormsRestart_SendsANewNoticeId', async () => {
    const first = reviewHoldOf({}, 'aaaa');
    const second = reviewHoldOf({}, 'bbbb');

    first.holdRound('f-1');
    second.holdRound('f-1');
    await settle();

    expect(first.notices).toEqual(['form:f-1:before-user:aaaa-1']);
    expect(second.notices).toEqual(['form:f-1:before-user:bbbb-1']);
  });

  // Breaks if a release that throws escapes unlogged, keeps its `held` entry,
  // or stops the next hold's release.
  it('release_Throws_LogsAndReleasesTheNextHold', async () => {
    const presented: string[] = [];
    const hold = reviewHoldOf(
      {
        present: (formId) => {
          if (formId === 'f-1') {
            throw new Error('boom');
          }
          presented.push(formId);
          return 'shown';
        },
      },
      'run1',
      () => Promise.resolve(null),
    );
    hold.holdRound('f-1');
    hold.holdRound('f-2');
    await settle();

    expect(presented).toEqual(['f-2']);
    expect(
      hold.logs.filter((line) => line.startsWith('review release')),
    ).toEqual(['review release of f-1 failed: boom']);
    expect(
      (hold.held.get(OWNER) ?? []).map((round) => round.roundId),
    ).not.toContain('f-1');
  });

  // Breaks if a form that moved on while held keeps its `held` entry.
  it.each([
    {
      case: 'a round no longer held',
      stop: 'before-user' as const,
      service: { heldForm: () => null },
    },
    {
      case: 'a round present answers not-held',
      stop: 'before-user' as const,
      service: { present: () => 'not-held' as const },
    },
    {
      case: 'answers no longer held',
      stop: 'after-user' as const,
      service: { releaseAnswers: () => 'not-held' as const },
    },
  ])('release_NotHeld_LeavesTheHold: $case', async ({ stop, service }) => {
    let dropHandOff: () => void = () => undefined;
    const hold = reviewHoldOf(
      service,
      'run1',
      () =>
        new Promise((resolve) => {
          dropHandOff = () => resolve(null);
        }),
    );
    if (stop === 'before-user') {
      hold.holdRound('f-1');
    } else {
      hold.holdAnswers('f-1');
    }
    await settle();
    expect(hold.held.get(OWNER)).toHaveLength(1);

    dropHandOff();
    await settle();

    expect(hold.held.has(OWNER)).toBe(false);
    expect(
      hold.logs.filter((line) => line.startsWith('review release')),
    ).toEqual([]);
  });

  // Breaks if a form held again after a return reuses its first hand-off's
  // notice id, which chat takes for a notice it already drew.
  it('holdAgain_AfterAReturn_TakesANewNoticeId', async () => {
    const hold = reviewHoldOf({});
    const inner = { show() {}, close() {} };
    hold.holdAnswers('f-1');
    await settle();

    hold.review.presenter(inner).show(
      {
        formId: 'f-1',
        sessionId: PRESENT_IN,
        ownerSessionId: OWNER,
        label: 'Form from Worker title',
        ownerLabel: 'Pick',
        form: roundOf({ questions: [question()] }),
        draft: null,
      },
      {
        draft: () => Promise.resolve(),
        cancel() {},
        finish() {},
      },
    );
    hold.holdAnswers('f-1');

    expect(hold.notices).toHaveLength(2);
    expect(new Set(hold.notices).size).toBe(2);
  });
});
