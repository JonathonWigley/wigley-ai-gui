import { describe, expect, it } from 'vitest';
import {
  type AnswersPayload,
  type FormsService,
  type FormsSession,
  RoundError,
} from '../contract';
import { useBuiltInFindingOrigins } from '../finding-origins.test-support';
import {
  approvalWithoutApproves,
  type AskRoundRule,
  determinedFixFinding,
  withAskRoundRules,
} from './ask-round-rules';
import { BUILT_IN_KINDS } from './kinds/formats';
import { memoryReview } from './kinds/memory-review/memory-review.test-support';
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

// A question titled Ship the fix whose first choice is `choice`.
function shipChoosing(choice: string) {
  return question({ title: 'Ship the fix', choices: [choice, 'Leave it'] });
}

const SHIP = question({ title: 'Ship the fix', kind: 'approval' });
const CACHE_KEY = question({ title: 'Cache key' });
const TIDY = question({
  title: 'Tidy settings',
  choices: ['Change the settings', 'Leave it'],
});
const SHIP_APPROVED = {
  ...SHIP,
  approves: [{ choice: 1, action: 'push main' }],
};

// The refusal's problem naming `list`.
function sentBack(list: string): string {
  return (
    `sent back ${list}: no choice carries approves, yet the question is ` +
    'tagged kind approval or a choice names a gated action (push, install, ' +
    'deploy, paid run, schedule or settings).'
  );
}

const SHIP_SENT_BACK = sentBack('question 1 "Ship the fix"');
const SHIP_AND_TIDY_SENT_BACK = sentBack(
  'question 1 "Ship the fix", question 3 "Tidy settings"',
);

describe('approvalWithoutApproves', () => {
  // Breaks if `approves` is not read, the kind tag is not read, the word
  // match takes an inflection or a `_`-joined word, misses a case, a phrase
  // across spaces or a punctuated word, reads findings, memory reviews or
  // notices, numbers questions from 0, sends one refusal per question, or
  // refuses a key the memory holds.
  it.each<{
    case: string;
    args: Record<string, unknown>;
    remembered?: true;
    problem: string | null;
  }>([
    {
      case: 'kind approval without approves',
      args: { questions: [SHIP] },
      problem: SHIP_SENT_BACK,
    },
    {
      case: 'a choice naming push',
      args: { questions: [shipChoosing('Push `main` to origin')] },
      problem: SHIP_SENT_BACK,
    },
    {
      case: 'a word in upper case',
      args: { questions: [shipChoosing('INSTALL it')] },
      problem: SHIP_SENT_BACK,
    },
    {
      case: 'a phrase across spaces',
      args: { questions: [shipChoosing('Start the paid   run')] },
      problem: SHIP_SENT_BACK,
    },
    {
      case: 'a word before punctuation',
      args: { questions: [shipChoosing('Edit settings,')] },
      problem: SHIP_SENT_BACK,
    },
    {
      case: 'an inflection',
      args: { questions: [shipChoosing('Pushed earlier')] },
      problem: null,
    },
    {
      case: 'a word joined by an underscore',
      args: { questions: [shipChoosing('push_queue')] },
      problem: null,
    },
    {
      case: 'approves present with a gated word',
      args: {
        questions: [
          {
            ...shipChoosing('Push `main` to origin'),
            approves: [{ choice: 1, action: 'push main' }],
          },
        ],
      },
      problem: null,
    },
    {
      case: 'kind design with no gated word',
      args: { questions: [question({ kind: 'design' })] },
      problem: null,
    },
    {
      case: 'two flagged among three',
      args: { questions: [SHIP, CACHE_KEY, TIDY] },
      problem: SHIP_AND_TIDY_SENT_BACK,
    },
    {
      case: 'a finding, a memory review and a notice with gated words',
      args: {
        notices: [
          { title: 'Push done', context: 'Pushed main.', badge: 'Decided' },
        ],
        memory_reviews: [memoryReview({ title: 'Install first' })],
        findings: [
          {
            title: 'Push skipped',
            origin: 'caused',
            severity: 'important',
            impact: 'The deploy never ran.',
            finding: 'The schedule skips the push.',
            proof: '- `deploy.ts:40` returns early',
            choices: [
              { text: 'Push now', reason: 'One line.', action: 'fix_now' },
              { text: 'Install later', reason: 'Rare.', action: 'follow_up' },
            ],
            recommend: 1,
            recommend_action: 'fix_now',
          },
        ],
      },
      problem: null,
    },
    {
      case: 'a key already in memory',
      args: { questions: [SHIP] },
      remembered: true,
      problem: null,
    },
  ])('approvalWithoutApproves_ $case', ({ args, remembered, problem }) => {
    const round = parseRound(BUILT_IN_KINDS, { heading: 'Pick', ...args });
    const memory = new Set<string>();
    if (remembered === true) {
      approvalWithoutApproves.refusals(round, memory);
    }

    const refusals = approvalWithoutApproves.refusals(round, memory);

    expect(refusals.map((refusal) => refusal.problem)).toEqual(
      problem === null ? [] : [problem],
    );
  });
});

// A caused finding with one fix_now choice, recommended: a determined fix.
function defect(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Stale cache',
    origin: 'caused',
    severity: 'important',
    impact: 'Users see stale data after a reload.',
    finding: 'The cache keeps entries after a reload.',
    proof: '- `cache.ts:40` never clears',
    choices: [{ text: 'Clear it on reload', reason: 'It is one line.' }],
    recommend: 1,
    recommend_action: 'fix_now',
    ...overrides,
  };
}

const STALE = defect();
const { severity: _severity, ...WITHOUT_SEVERITY } = defect();
const TWO_WAYS = [
  { text: 'Clear it on reload', reason: 'It is one line.' },
  { text: 'Keep the cache', reason: 'Reloads are rare.', action: 'follow_up' },
];

// The determined-fix refusal's problem naming `list`.
function determinedFix(list: string): string {
  return (
    `sent back ${list}: a caused or pre_existing finding with one fix_now ` +
    'choice, recommended, is a determined fix, which you apply rather than ' +
    'ask.'
  );
}

const STALE_SENT_BACK = determinedFix('finding 1 "Stale cache"');

describe('determinedFixFinding', () => {
  // Breaks if the origin, the choice count, the choice's action or
  // recommend_action is not read, kept_in_form does not let a finding
  // through, findings are numbered from 0, or one refusal is sent per
  // finding.
  it.each<{
    case: string;
    findings: readonly unknown[];
    problem: string | null;
  }>([
    {
      case: 'caused, one fix_now choice, recommended',
      findings: [STALE],
      problem: STALE_SENT_BACK,
    },
    {
      case: 'pre_existing, one fix_now choice, recommended',
      findings: [defect({ origin: 'pre_existing' })],
      problem: STALE_SENT_BACK,
    },
    {
      case: 'with kept_in_form',
      findings: [
        defect({ kept_in_form: 'A change to what a player sees is asked.' }),
      ],
      problem: null,
    },
    {
      case: 'two choices',
      findings: [defect({ choices: TWO_WAYS })],
      problem: null,
    },
    {
      case: 'one fix_now choice, leave_it recommended',
      findings: [defect({ recommend: null, recommend_action: 'leave_it' })],
      problem: null,
    },
    {
      case: 'a design finding with two choices',
      findings: [{ ...WITHOUT_SEVERITY, origin: 'design', choices: TWO_WAYS }],
      problem: null,
    },
    {
      case: 'a nit',
      findings: [{ ...WITHOUT_SEVERITY, origin: 'nit' }],
      problem: null,
    },
    {
      case: 'two determined fixes among three findings',
      findings: [
        STALE,
        defect({ title: 'Two ways', choices: TWO_WAYS }),
        defect({ title: 'Lost save', origin: 'pre_existing' }),
      ],
      problem: determinedFix('finding 1 "Stale cache", finding 3 "Lost save"'),
    },
  ])('determinedFixFinding_ $case', ({ findings, problem }) => {
    const round = parseRound(BUILT_IN_KINDS, { heading: 'Pick', findings });

    const refusals = determinedFixFinding.refusals(round, new Set<string>());

    expect(refusals.map((refusal) => refusal.problem)).toEqual(
      problem === null ? [] : [problem],
    );
  });
});

// `withAskRoundRules` over an inner service whose sessions record the args
// each open passes on and answer at once.
function wrapped(
  rules: readonly AskRoundRule[] = [
    approvalWithoutApproves,
    determinedFixFinding,
  ],
) {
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
  const service = withAskRoundRules(inner, () => BUILT_IN_KINDS, rules);
  const start = (id: string) =>
    service.startSession({
      id,
      info: { sessionId: 'host-1', projectDir: '/work' },
    });
  return { start, opened };
}

// The problem each send rejects with in order, or null for a send that
// opened.
async function outcomes(
  session: FormsSession,
  sends: readonly unknown[],
): Promise<(string | null)[]> {
  const results: (string | null)[] = [];
  for (const args of sends) {
    const caught: unknown = await session
      .open(args, null, new AbortController().signal)
      .then(
        () => null,
        (error: unknown) => error,
      );
    results.push(caught instanceof RoundError ? caught.problem : null);
  }
  return results;
}

function argsOf(questions: unknown): Record<string, unknown> {
  return { heading: 'Pick', questions };
}

function findingsArgsOf(findings: unknown): Record<string, unknown> {
  return { heading: 'Pick', findings };
}

describe('withAskRoundRules', () => {
  // Breaks if a refused call reaches the inner service, the memory is not
  // kept between calls, a changed question is let through, a new session
  // after `end` inherits the memory, malformed args are refused instead of
  // passed on, a remembered question is refused beside a fixed one, or a
  // determined fix is let through on its second send. Each session ends
  // after its sends.
  it.each<{
    case: string;
    sessions: readonly (readonly unknown[])[];
    problems: readonly (readonly (string | null)[])[];
    opened: readonly unknown[];
  }>([
    {
      case: 'first send refused',
      sessions: [[argsOf([SHIP])]],
      problems: [[SHIP_SENT_BACK]],
      opened: [],
    },
    {
      case: 'the same args again open',
      sessions: [[argsOf([SHIP]), argsOf([SHIP])]],
      problems: [[SHIP_SENT_BACK, null]],
      opened: [argsOf([SHIP])],
    },
    {
      case: 'a changed title refused again',
      sessions: [[argsOf([SHIP]), argsOf([{ ...SHIP, title: 'Ship it' }])]],
      problems: [[SHIP_SENT_BACK, sentBack('question 1 "Ship it"')]],
      opened: [],
    },
    {
      case: 'after end, a new session refuses again',
      sessions: [[argsOf([SHIP])], [argsOf([SHIP])]],
      problems: [[SHIP_SENT_BACK], [SHIP_SENT_BACK]],
      opened: [],
    },
    {
      case: 'malformed args passed on',
      sessions: [[argsOf('not a list')]],
      problems: [[null]],
      opened: [argsOf('not a list')],
    },
    {
      case: 'a remembered question beside a fixed one',
      sessions: [
        [
          argsOf([SHIP, CACHE_KEY, TIDY]),
          argsOf([SHIP_APPROVED, CACHE_KEY, TIDY]),
        ],
      ],
      problems: [[SHIP_AND_TIDY_SENT_BACK, null]],
      opened: [argsOf([SHIP_APPROVED, CACHE_KEY, TIDY])],
    },
    {
      case: 'a determined fix refused on every send',
      sessions: [[findingsArgsOf([STALE]), findingsArgsOf([STALE])]],
      problems: [[STALE_SENT_BACK, STALE_SENT_BACK]],
      opened: [],
    },
  ])('withAskRoundRules_ $case', async ({ sessions, problems, opened }) => {
    const service = wrapped();

    const results: (string | null)[][] = [];
    for (const sends of sessions) {
      const session = service.start('row-w');
      results.push(await outcomes(session, sends));
      session.end();
    }

    expect(results).toEqual(problems);
    expect(service.opened).toEqual(opened);
  });

  // Breaks if two live sessions share one memory.
  it('withAskRoundRules_ two sessions keep separate memory', async () => {
    const service = wrapped();
    const first = service.start('row-w');
    const second = service.start('row-x');
    await outcomes(first, [argsOf([SHIP])]);

    const fromSecond = await outcomes(second, [argsOf([SHIP])]);

    expect(fromSecond).toEqual([SHIP_SENT_BACK]);
  });

  // Breaks if a later rule runs after an earlier one refused, so it would
  // record a call it never refused.
  it('withAskRoundRules_ a first refusal stops the next rule', async () => {
    const headings: string[] = [];
    const recording: AskRoundRule = {
      name: 'recording',
      refusals: (round) => {
        headings.push(round.heading);
        return [];
      },
    };
    const service = wrapped([approvalWithoutApproves, recording]);

    const problems = await outcomes(service.start('row-w'), [argsOf([SHIP])]);

    expect(problems).toEqual([SHIP_SENT_BACK]);
    expect(headings).toEqual([]);
    expect(service.opened).toEqual([]);
  });
});
