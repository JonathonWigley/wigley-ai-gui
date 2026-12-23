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
  rawHtmlPage,
  recordIdInText,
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
  // across spaces or a punctuated word, reads findings or memory reviews,
  // numbers questions from 0, sends one refusal per question, or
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
      case: 'a finding and a memory review with gated words',
      args: {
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

const PAGE =
  '<!doctype html><html><body><div>Today</div></body></html>\n\n' +
  ':::details Sources\n- a trial\n:::';

// The problem naming `list`.
function rawHtml(list: string): string {
  return (
    `sent back ${list}: the text holds a raw HTML page (\`<!doctype ` +
    'html>` or an `<html>` tag) outside a code fence. Form text is ' +
    'markdown with raw HTML off, so the page would show as its source.'
  );
}

describe('rawHtmlPage', () => {
  // Breaks if a field the user reads is not walked (the round's heading or
  // overview, a list entry, a nested object, a kind's items), research is
  // walked, a fenced page or a mid-line tag is refused, a closing fence of
  // the wrong kind ends the fence, the match is case-sensitive, or one
  // refusal is sent per field.
  it.each<{
    case: string;
    args: Record<string, unknown>;
    problem: string | null;
  }>([
    {
      case: 'a page in a question context',
      args: { heading: 'Pick', questions: [question({ context: PAGE })] },
      problem: rawHtml('question 1 "Pick a name" context'),
    },
    {
      case: 'an <html> tag in upper case after a paragraph',
      args: {
        heading: 'Pick',
        questions: [question({ context: 'Look:\n\n<HTML lang="en">' })],
      },
      problem: rawHtml('question 1 "Pick a name" context'),
    },
    {
      case: 'the page inside a ```html fence',
      args: {
        heading: 'Pick',
        questions: [question({ context: '```html\n' + PAGE + '\n```' })],
      },
      problem: null,
    },
    {
      case: 'the page inside a ```html fence in a list item',
      args: {
        heading: 'Pick',
        questions: [
          question({ context: '- Today:\n- ```html\n  <html>\n  ```' }),
        ],
      },
      problem: null,
    },
    {
      case: 'inline code of three backticks opens no fence',
      args: {
        heading: 'Pick',
        questions: [question({ context: '```html <b>``` then\n<html>' })],
      },
      problem: rawHtml('question 1 "Pick a name" context'),
    },
    {
      case: 'an upper-case doctype in the heading',
      args: { heading: '<!DOCTYPE html>', questions: [question()] },
      problem: rawHtml('heading'),
    },
    {
      case: 'an <html> tag ending its line',
      args: {
        heading: 'Pick',
        questions: [question({ context: '<html\n  lang="en">' })],
      },
      problem: rawHtml('question 1 "Pick a name" context'),
    },
    {
      case: "a finding's action reason, by its wire name",
      args: {
        heading: 'Pick',
        findings: [
          defect({
            choices: TWO_WAYS,
            action_reasons: { follow_up: PAGE },
          }),
        ],
      },
      problem: rawHtml('finding 1 "Stale cache" action_reasons.follow_up'),
    },
    {
      case: 'a ~~~ line does not close a ``` fence',
      args: {
        heading: 'Pick',
        questions: [question({ context: '```html\n~~~\n<html>\n```' })],
      },
      problem: null,
    },
    {
      case: 'a page after a closed fence',
      args: {
        heading: 'Pick',
        questions: [question({ context: '```\nx\n```\n<html>' })],
      },
      problem: rawHtml('question 1 "Pick a name" context'),
    },
    {
      case: 'a tag named mid-line',
      args: {
        heading: 'Pick',
        questions: [
          question({ context: 'It opens with `<html>` and <html>.' }),
        ],
      },
      problem: null,
    },
    {
      case: 'a page in research only',
      args: {
        heading: 'Pick',
        questions: [
          question({
            research: { findings: [PAGE], searches: [], forked: 'open' },
          }),
        ],
      },
      problem: null,
    },
    {
      case: 'the overview, a choice and a choice reason',
      args: {
        heading: 'Pick',
        overview: PAGE,
        questions: [
          question({ choices: ['A', PAGE], choice_reasons: ['a', PAGE] }),
        ],
      },
      problem: rawHtml(
        'overview, question 1 "Pick a name" choices[2], ' +
          'question 1 "Pick a name" choice_reasons[2]',
      ),
    },
    {
      case: "a finding choice's reason",
      args: {
        heading: 'Pick',
        findings: [
          defect({
            choices: [{ text: 'Clear it', reason: PAGE }, TWO_WAYS[1]],
          }),
        ],
      },
      problem: rawHtml('finding 1 "Stale cache" choices[1].reason'),
    },
    {
      case: "a memory review's evidence",
      args: {
        heading: 'Pick',
        memory_reviews: [
          memoryReview({
            title: 'Old rule',
            evidence: [{ lead: 'Built', text: PAGE }],
          }),
        ],
      },
      problem: rawHtml('memory_review 1 "Old rule" evidence[1].text'),
    },
  ])('rawHtmlPage_ $case', ({ args, problem }) => {
    const round = parseRound(BUILT_IN_KINDS, args);

    const refusals = rawHtmlPage.refusals(round, new Set<string>());

    expect(refusals.map((refusal) => refusal.problem)).toEqual(
      problem === null ? [] : [problem],
    );
  });
});

function idSentBack(list: string): string {
  return `sent back ${list}: the user cannot tell what a record id points to.`;
}

function idSentBackContext(ids: string): string {
  return idSentBack(`question 1 "Pick a name" context (${ids})`);
}

const DAY_METRIC = question({ context: 'D7 retention.' });

describe('recordIdInText', () => {
  it.each<{
    case: string;
    args: Record<string, unknown>;
    problem: string | null;
  }>([
    {
      case: 'a context and the overview',
      args: {
        overview: 'Settles D48.',
        questions: [question({ context: 'R68 and managers/D48 say so.' })],
      },
      problem: idSentBack(
        'overview (D48), question 1 "Pick a name" context (R68, managers/D48)',
      ),
    },
    {
      case: 'an approval action and a settle audit rule',
      args: {
        questions: [
          question({
            approves: [{ choice: 1, action: 'push for D48' }],
            settle_audit: { would_pick: 2, rule: 'R68 says B' },
          }),
        ],
      },
      problem: idSentBack(
        'question 1 "Pick a name" approves[1].action (D48), ' +
          'question 1 "Pick a name" settle_audit.rule (R68)',
      ),
    },
    {
      case: 'ids only where the user reads nothing',
      args: {
        questions: [
          question({
            research: { findings: ['R68'], searches: [], forked: 'D48' },
          }),
        ],
        memory_reviews: [memoryReview({ record: 'managers/D7' })],
        findings: [defect({ kept_in_form: 'D48 asks it.' })],
      },
      problem: null,
    },
  ])('recordIdInText_ $case', ({ args, problem }) => {
    const round = parseRound(BUILT_IN_KINDS, { heading: 'Pick', ...args });

    const refusals = recordIdInText.refusals(round, new Set<string>());

    expect(refusals.map((refusal) => refusal.problem)).toEqual(
      problem === null ? [] : [problem],
    );
  });

  it.each<{
    case: string;
    sends: readonly object[];
    problems: readonly (string | null)[];
  }>([
    {
      case: 'certain, sent twice',
      sends: [
        question({ context: 'R68 says.' }),
        question({ context: 'R68 says.' }),
      ],
      problems: [idSentBackContext('R68'), idSentBackContext('R68')],
    },
    {
      case: 'possible, sent twice',
      sends: [DAY_METRIC, DAY_METRIC],
      problems: [idSentBackContext('D7'), null],
    },
    {
      case: 'possible, another field changed',
      sends: [DAY_METRIC, { ...DAY_METRIC, rationale: 'B still fits.' }],
      problems: [idSentBackContext('D7'), null],
    },
    {
      case: 'a different possible id in the same item',
      sends: [DAY_METRIC, question({ context: 'D7 and D30 retention.' })],
      problems: [idSentBackContext('D7'), idSentBackContext('D30')],
    },
    {
      case: 'possible, moved up as an item before it left',
      sends: [[question({ title: 'Pick a colour' }), DAY_METRIC], [DAY_METRIC]],
      problems: [idSentBack('question 2 "Pick a name" context (D7)'), null],
    },
  ])('recordIdInText_ $case', ({ sends, problems }) => {
    const memory = new Set<string>();

    const results = sends.map((sent) => {
      const round = parseRound(BUILT_IN_KINDS, argsOf([sent].flat()));
      return recordIdInText.refusals(round, memory)[0]?.problem ?? null;
    });

    expect(results).toEqual(problems);
  });

  it('recordIdInText_PossibleInTheOverviewOfAnotherForm_IsRefusedAgain', () => {
    const memory = new Set<string>();
    const isRefused = (heading: string) =>
      recordIdInText.refusals(
        parseRound(BUILT_IN_KINDS, {
          heading,
          overview: 'Settles D7.',
          questions: [question({})],
        }),
        memory,
      ).length > 0;

    expect(['Pick', 'Pick', 'Choose'].map(isRefused)).toEqual([
      true,
      false,
      true,
    ]);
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
  const service = withAskRoundRules(
    inner,
    () => BUILT_IN_KINDS,
    () => rules,
  );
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
  // kept between calls, a changed question is let through, malformed args
  // are refused instead of passed on, a remembered question is refused beside
  // a fixed one, or a determined fix is let through on its second send.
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

  // Breaks if a later rule is skipped once an earlier one refused, so the
  // caller fixes one rule's refusal per round trip.
  it('withAskRoundRules_ every rule that refuses is reported at once', async () => {
    const second: AskRoundRule = {
      refusals: () => [
        new RoundError({ path: { at: 'call' }, problem: 'second rule.' }),
      ],
    };
    const service = wrapped([approvalWithoutApproves, second]);

    const caught: unknown = await service
      .start('row-w')
      .open(argsOf([SHIP]), null, new AbortController().signal)
      .catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(RoundError);
    const error = caught as RoundError;
    expect([error.problem, ...error.also.map((each) => each.problem)]).toEqual([
      SHIP_SENT_BACK,
      'second rule.',
    ]);
    expect(service.opened).toEqual([]);
  });
});
