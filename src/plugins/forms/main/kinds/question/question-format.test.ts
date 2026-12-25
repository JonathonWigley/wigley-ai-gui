import { describe, expect, it } from 'vitest';
import { roundErrorText } from '../../mcp-wording';
import { RoundError, type RoundItemPath } from '../../../contract';
import { BUILT_IN_KINDS } from '../formats';
import { findingKind } from '../finding/finding-format';
import { POLL, pollKind } from '../poll-kind.test-support';
import { questionAnswerSubject, questionKind } from './question-format';
import { lookOf } from './question-look';

const QUESTION_1: RoundItemPath = { at: 'item', kind: 'question', number: 1 };

const RESEARCH = {
  findings: ['F12', 'D41'],
  searches: ['research search module naming'],
  forked: 'Both names are referenced, and no decision picks one.',
};

function question(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Naming',
    summary: 'Which name should win? ![Reference](/r/ref.png)',
    context:
      'Two modules do the same thing under different names. ' +
      '![render](~/out/a.png)',
    choices: ['module_a', 'module_b'],
    recommend: 1,
    rationale: 'module_a is older and already referenced elsewhere.',
    ...overrides,
  };
}

// A question with these fields set, and each one given as undefined deleted.
function withFields(fields: Record<string, unknown>) {
  const item: Record<string, unknown> = question(fields);
  for (const [field, value] of Object.entries(fields)) {
    if (value === undefined) {
      delete item[field];
    }
  }
  return item;
}

// The tool error text of the RoundError the question format throws for this
// item.
function parseError(raw: unknown): string {
  try {
    questionKind.parse(raw, QUESTION_1);
  } catch (error) {
    if (error instanceof RoundError) {
      return roundErrorText(BUILT_IN_KINDS, error);
    }
    throw error;
  }
  throw new Error('the question format accepted the question');
}

describe('questionKind.parse', () => {
  it.each([
    { deleted: ['context', 'rationale'], names: 'context, rationale' },
    { deleted: ['summary'], names: 'summary.' },
  ])(
    'names every missing question field and the six required names: $deleted',
    ({ deleted, names }) => {
      const partial: Record<string, unknown> = question();
      for (const field of deleted) {
        delete partial[field];
      }

      const message = parseError(partial);

      expect(message.startsWith(`Question 1: missing ${names}`)).toBe(true);
      expect(message).toContain(
        'title, summary, context, choices, recommend, rationale',
      );
    },
  );

  it.each([
    { fields: { summary: 'S' }, summary: 'S' },
    { fields: { summary: undefined, question: 'Q' }, summary: 'Q' },
  ])(
    "reads the summary from summary, or from a saved round's question: $summary",
    ({ fields, summary }) => {
      expect(questionKind.parse(withFields(fields), QUESTION_1).summary).toBe(
        summary,
      );
    },
  );

  it.each([
    { fields: { summary: '  ' } },
    { fields: { summary: undefined, question: '  ' } },
  ])(
    'refuses a blank summary or a blank legacy question, naming summary: $fields',
    ({ fields }) => {
      expect(parseError(withFields(fields))).toMatch(
        /^Question 1: summary must be a non-empty string/,
      );
    },
  );

  it('refuses a question with both summary and question, naming both', () => {
    const message = parseError(
      question({ question: 'Which name should win?' }),
    );

    expect(message).toMatch(/^Question 1: .*summary.*question/);
  });

  it('refuses an extra question field, naming it', () => {
    const message = parseError(question({ not_applicable: 'yes please' }));

    expect(message).toContain('not_applicable');
  });

  it('refuses one choice as not a question', () => {
    const message = parseError(question({ choices: ['only one'] }));

    expect(message).toMatch(/^Question 1: /);
  });

  it('refuses ten choices, one past the number keys, naming the count and the cap', () => {
    const choices = Array.from({ length: 10 }, (_, n) => `choice ${n + 1}`);

    const message = parseError(question({ choices }));

    expect(message).toMatch(/^Question 1: has 10 choices.*\b9\b/);
  });

  it('refuses a blank choice, naming its number', () => {
    const message = parseError(question({ choices: ['a', '  '] }));

    expect(message).toMatch(/^Question 1: .*choices\[2\]/);
  });

  it('names the title, the choice count and the legal range for an out-of-range recommend', () => {
    const message = parseError(question({ choices: ['a', 'b'], recommend: 3 }));

    expect(message).toContain("'Naming'");
    expect(message).toMatch(/\b2\b.*\b1\b.*\b2\b/);
  });

  it('refuses a boolean recommend', () => {
    const message = parseError(question({ recommend: true }));

    expect(message).toContain('bool');
  });

  it('accepts an optional layout', () => {
    expect(
      questionKind.parse(question({ layout: 'compact' }), QUESTION_1).layout,
    ).toBe('compact');
    expect(questionKind.parse(question(), QUESTION_1).layout).toBeNull();
  });

  it('refuses a fractional recommend', () => {
    const message = parseError(question({ recommend: 1.5 }));

    expect(message).toContain('float');
  });

  it('reads approves in the order sent, and [] when left out', () => {
    const approves = [
      { choice: 2, action: 'push main past PR protection' },
      { choice: 1, action: 'release the pool hold' },
    ];

    expect(
      questionKind.parse(question({ approves }), QUESTION_1).approves,
    ).toEqual(approves);
    expect(questionKind.parse(question(), QUESTION_1).approves).toEqual([]);
  });

  it.each([
    {
      case: 'a choice past the last',
      approves: [{ choice: 3, action: 'x' }],
      names: 'approves[1].choice',
    },
    {
      case: 'choice 0',
      approves: [{ choice: 0, action: 'x' }],
      names: 'approves[1].choice',
    },
    {
      case: 'a fractional choice',
      approves: [{ choice: 1.5, action: 'x' }],
      names: 'approves[1].choice',
    },
    {
      case: 'a blank action',
      approves: [{ choice: 1, action: ' ' }],
      names: 'approves[1].action',
    },
    {
      case: 'an action holding a line break',
      approves: [{ choice: 1, action: 'push main\nAlso delete the branch' }],
      names: 'approves[1].action',
    },
    {
      case: 'a missing action',
      approves: [{ choice: 1 }],
      names: 'approves[1]',
    },
    {
      case: 'an extra field',
      approves: [{ choice: 1, action: 'x', note: 'n' }],
      names: 'approves[1]',
    },
    { case: 'a string entry', approves: ['push'], names: 'approves[1]' },
    {
      case: 'an object, not a list',
      approves: { choice: 1, action: 'x' },
      names: 'approves',
    },
    {
      case: 'a bad second entry',
      approves: [
        { choice: 1, action: 'x' },
        { choice: 9, action: 'y' },
      ],
      names: 'approves[2].choice',
    },
  ])('refuses approves with $case, naming the entry', ({ approves, names }) => {
    expect(parseError(question({ approves }))).toContain(names);
  });

  it.each([
    { case: 'kind', sent: { kind: 'scope' }, read: { kind: 'scope' } },
    {
      case: 'choice_reasons',
      sent: { choice_reasons: ['a', 'b'] },
      read: { choice_reasons: ['a', 'b'] },
    },
    {
      case: 'settle_audit',
      sent: {
        recommend: 2,
        settle_audit: { would_pick: 2, rule: 'Scope › brake' },
      },
      read: { settle_audit: { would_pick: 2, rule: 'Scope › brake' } },
    },
    {
      case: 'look',
      sent: { look: { sign_off: 1 } },
      read: { look: { sign_off: 1 } },
    },
    {
      case: 'research',
      sent: { research: RESEARCH },
      read: { research: RESEARCH },
    },
    { case: 'none of the five', sent: {}, read: {} },
  ])(
    'reads each optional field as sent, and leaves it off when not sent: $case',
    ({ sent, read }) => {
      const parsed = questionKind.parse(question(sent), QUESTION_1);
      const optional = Object.fromEntries(
        (
          [
            'kind',
            'choice_reasons',
            'settle_audit',
            'look',
            'research',
          ] as const
        )
          .filter((field) => Object.hasOwn(parsed, field))
          .map((field) => [field, parsed[field]]),
      );

      expect(optional).toStrictEqual(read);
    },
  );

  it.each([
    {
      field: 'kind',
      case: 'an unknown kind',
      sent: { kind: 'review' },
      names: /^Question 1: kind\b.*review/,
    },
    {
      field: 'kind',
      case: 'null',
      sent: { kind: null },
      names: /^Question 1: kind\b.*null/,
    },
    {
      field: 'choice_reasons',
      case: 'one line short',
      sent: { choice_reasons: ['x', 'y'] },
      names: /^Question 1: choice_reasons\b.*\b2\b.*\b3\b/,
    },
    {
      field: 'choice_reasons',
      case: 'one line long',
      sent: { choice_reasons: ['w', 'x', 'y', 'z'] },
      names: /^Question 1: choice_reasons\b.*\b4\b.*\b3\b/,
    },
    {
      field: 'choice_reasons',
      case: 'a blank line',
      sent: { choice_reasons: ['x', '  ', 'z'] },
      names: /^Question 1: choice_reasons\[2\]/,
    },
    {
      field: 'choice_reasons',
      case: 'a number line',
      sent: { choice_reasons: ['x', 2, 'z'] },
      names: /^Question 1: choice_reasons\[2\]/,
    },
    {
      field: 'choice_reasons',
      case: 'null',
      sent: { choice_reasons: null },
      names: /^Question 1: choice_reasons\b/,
    },
    {
      field: 'choice_reasons',
      case: 'a string',
      sent: { choice_reasons: 'x' },
      names: /^Question 1: choice_reasons\b/,
    },
    {
      field: 'choice_reasons',
      case: 'an object',
      sent: { choice_reasons: { first: 'x' } },
      names: /^Question 1: choice_reasons\b/,
    },
    {
      field: 'settle_audit',
      case: 'would_pick 0',
      sent: { settle_audit: { would_pick: 0, rule: 'r' } },
      names: /^Question 1: settle_audit\.would_pick\b/,
    },
    {
      field: 'settle_audit',
      case: 'would_pick past the last choice',
      sent: { settle_audit: { would_pick: 4, rule: 'r' } },
      names: /^Question 1: settle_audit\.would_pick\b/,
    },
    {
      field: 'settle_audit',
      case: 'a fractional would_pick',
      sent: { settle_audit: { would_pick: 1.5, rule: 'r' } },
      names: /^Question 1: settle_audit\.would_pick\b/,
    },
    {
      field: 'settle_audit',
      case: 'a string would_pick',
      sent: { settle_audit: { would_pick: '2', rule: 'r' } },
      names: /^Question 1: settle_audit\.would_pick\b/,
    },
    {
      field: 'settle_audit',
      case: 'a boolean would_pick',
      sent: { settle_audit: { would_pick: true, rule: 'r' } },
      names: /^Question 1: settle_audit\.would_pick\b/,
    },
    {
      field: 'settle_audit',
      case: 'a would_pick other than recommend',
      sent: { recommend: 3, settle_audit: { would_pick: 2, rule: 'r' } },
      names: /^Question 1: settle_audit\.would_pick\b.*\b2\b.*\b3\b/,
    },
    {
      field: 'settle_audit',
      case: 'a missing rule',
      sent: { settle_audit: { would_pick: 2 } },
      names: /^Question 1: settle_audit\b/,
    },
    {
      field: 'settle_audit',
      case: 'a blank rule',
      sent: { settle_audit: { would_pick: 2, rule: ' ' } },
      names: /^Question 1: settle_audit\.rule\b/,
    },
    {
      field: 'settle_audit',
      case: 'an extra field',
      sent: { settle_audit: { would_pick: 2, rule: 'r', note: 'n' } },
      names: /^Question 1: settle_audit\b/,
    },
    {
      field: 'settle_audit',
      case: 'a string',
      sent: { settle_audit: 'r' },
      names: /^Question 1: settle_audit\b/,
    },
    {
      field: 'settle_audit',
      case: 'null',
      sent: { settle_audit: null },
      names: /^Question 1: settle_audit\b/,
    },
    {
      field: 'research',
      case: 'a list, not an object',
      sent: { research: ['F12'] },
      names:
        /^Question 1: research takes exactly findings, searches and forked\.$/,
    },
    {
      field: 'research',
      case: 'a missing forked',
      sent: { research: { findings: ['F12'], searches: [] } },
      names:
        /^Question 1: research takes exactly findings, searches and forked\.$/,
    },
    {
      field: 'research',
      case: 'a key beside the three',
      sent: { research: { ...RESEARCH, session: 's1' } },
      names:
        /^Question 1: research takes exactly findings, searches and forked\.$/,
    },
    {
      field: 'research',
      case: 'findings that are a string',
      sent: { research: { ...RESEARCH, findings: 'F12' } },
      names:
        /^Question 1: research\.findings must be a list of non-blank strings\.$/,
    },
    {
      field: 'research',
      case: 'a blank search',
      sent: { research: { ...RESEARCH, searches: ['cache', '  '] } },
      names:
        /^Question 1: research\.searches must be a list of non-blank strings\.$/,
    },
    {
      field: 'research',
      case: 'a number search',
      sent: { research: { ...RESEARCH, searches: [3] } },
      names:
        /^Question 1: research\.searches must be a list of non-blank strings\.$/,
    },
    {
      field: 'research',
      case: 'a blank forked',
      sent: { research: { ...RESEARCH, forked: ' ' } },
      names: /^Question 1: research\.forked must be a non-empty string\./,
    },
    {
      field: 'research',
      case: 'no findings and no searches',
      sent: { research: { findings: [], searches: [], forked: 'x' } },
      names:
        /^Question 1: research\.searches needs at least one search when research\.findings is empty\.$/,
    },
  ])('refuses $field with $case, naming it', ({ sent, names }) => {
    const threeChoices = question({
      choices: ['a', 'b', 'c'],
      recommend: 2,
      ...sent,
    });

    expect(parseError(threeChoices)).toMatch(names);
  });

  // Breaks if research is left out of the hash, or joins it when not sent,
  // which would re-key every saved round.
  it('fingerprintContent joins research only when sent', () => {
    const without = questionKind.fingerprintContent(
      questionKind.parse(question(), QUESTION_1),
    ) as Record<string, unknown>;
    const withResearch = questionKind.fingerprintContent(
      questionKind.parse(question({ research: RESEARCH }), QUESTION_1),
    );

    expect(without).not.toHaveProperty('research');
    expect(withResearch).toStrictEqual({ ...without, research: RESEARCH });
  });

  const IMAGE_FIX =
    'Show the reference as an image whose alt text starts with "Reference" ' +
    'or "Mock", and each render as another image, both by absolute path: ' +
    '![Reference](/abs/ref.png) ![Render](/abs/render.png). ' +
    'An html page counts as one of them when it holds the comment ' +
    '<!-- Mock --> or <!-- Render -->.';

  it.each([
    {
      case: 'a number, not an object',
      sent: { look: 1 },
      text: 'Question 1: look must be an object with sign_off.',
    },
    {
      case: 'no sign_off',
      sent: { look: {} },
      text: 'Question 1: look takes exactly sign_off.',
    },
    {
      case: 'a key beside sign_off',
      sent: { look: { sign_off: 1, note: 'n' } },
      text: 'Question 1: look takes exactly sign_off.',
    },
    {
      case: 'a sign_off past the last choice',
      sent: { look: { sign_off: 3 } },
      text:
        'Question 1: look.sign_off must be the 1-based number of a choice; ' +
        'the question has 2 choices, and it was 3. Use a number from 1 to 2.',
    },
    {
      case: 'a string sign_off',
      sent: { look: { sign_off: '1' } },
      text:
        'Question 1: look.sign_off must be the 1-based number of a choice; ' +
        'the question has 2 choices, and it was "1". Use a number from 1 to 2.',
    },
    {
      case: 'a sign_off choice that approves an action',
      sent: {
        approves: [{ choice: 2, action: 'push main past PR protection' }],
        look: { sign_off: 2 },
      },
      text:
        'Question 1: look.sign_off is choice 2, which approves an action; ' +
        'a sign-off choice approves none. Tag the gated action on a ' +
        'question of its own.',
    },
    {
      case: 'only the render image',
      sent: { summary: 'Sign this off?', look: { sign_off: 1 } },
      text:
        'Question 1: has a look field but shows 0 Reference or Mock images ' +
        'and 1 render image in its summary and context; a look sign-off ' +
        `shows at least one of each. ${IMAGE_FIX}`,
    },
    {
      case: 'only the reference image',
      sent: { context: 'No render here.', look: { sign_off: 1 } },
      text:
        'Question 1: has a look field but shows 1 Reference or Mock image ' +
        'and 0 render images in its summary and context; a look sign-off ' +
        `shows at least one of each. ${IMAGE_FIX}`,
    },
    {
      case: 'only an html mock',
      sent: {
        summary: 'Sign this off?',
        context: '```html\n<!-- Mock --><p>shop</p>\n```',
        look: { sign_off: 1 },
      },
      text:
        'Question 1: has a look field but shows 1 Reference or Mock image ' +
        'and 0 render images in its summary and context; a look sign-off ' +
        `shows at least one of each. ${IMAGE_FIX}`,
    },
    {
      case: 'an html page naming neither side',
      sent: {
        summary: 'Sign this off?',
        context: '```html\n<p>shop</p>\n```',
        look: { sign_off: 1 },
      },
      text:
        'Question 1: has a look field but shows 0 Reference or Mock images ' +
        'and 0 render images in its summary and context; a look sign-off ' +
        `shows at least one of each. ${IMAGE_FIX}`,
    },
  ])('refuses a look with $case, naming the fix', ({ sent, text }) => {
    expect(parseError(question(sent))).toBe(text);
  });

  // A named page is read, and refused when it falls short, as the form is sent.
  it.each([
    {
      case: 'an html page on each side',
      context:
        '```html\n<!-- Mock --><p>shop</p>\n```\n\n' +
        '```html\n<!-- Render --><p>shop</p>\n```',
    },
    {
      case: 'an html mock beside a render image',
      context:
        '```html\n<!-- Mock: shop --><p>shop</p>\n```\n\n![Render](/r.png)',
    },
    {
      case: 'a page file, not read yet',
      context: '```html\n/tmp/render.html\n```',
    },
  ])('takes a look with $case', ({ context }) => {
    const sent = question({
      summary: 'Sign this off?',
      context,
      look: { sign_off: 1 },
    });

    expect(questionKind.parse(sent, QUESTION_1).look).toEqual({ sign_off: 1 });
  });
});

describe('lookOf', () => {
  const look = { sign_off: 1 };

  it.each([
    {
      case: 'a question with look',
      kind: questionKind,
      item: questionKind.parse(question({ look }), QUESTION_1),
      read: { sign_off: 1 },
    },
    {
      case: 'a question without look',
      kind: questionKind,
      item: questionKind.parse(question(), QUESTION_1),
      read: null,
    },
    {
      case: 'a finding',
      kind: findingKind,
      item: { title: 'Stale cache', look },
      read: null,
    },
    {
      case: 'a registered kind carrying a look key',
      kind: pollKind,
      item: { ...POLL, look },
      read: null,
    },
  ])('lookOf_ReadsOnlyABuiltInQuestionsLook: $case', ({ kind, item, read }) => {
    expect(lookOf(kind, item)).toEqual(read);
  });
});

describe('questionKind.approvedActions', () => {
  const approves = [
    { choice: 2, action: 'push main past PR protection' },
    { choice: 2, action: 'delete the remote branch' },
    { choice: 3, action: 'release the pool hold' },
  ];
  const parsed = questionKind.parse(
    question({ choices: ['a', 'b', 'c'], approves }),
    QUESTION_1,
  );
  const entry = (choice: number, notApplicable = false) => ({
    index: 1,
    choice,
    not_applicable: notApplicable,
    notes: '',
    dont_ask: false,
    dont_ask_reason: '',
  });

  it.each([
    {
      case: 'a choice tagged twice',
      entry: entry(2),
      actions: ['push main past PR protection', 'delete the remote branch'],
    },
    {
      case: 'a choice tagged once',
      entry: entry(3),
      actions: ['release the pool hold'],
    },
    { case: 'an untagged choice', entry: entry(1), actions: [] },
    {
      case: 'a tagged choice marked not applicable',
      entry: entry(2, true),
      actions: [],
    },
    { case: 'no pick', entry: entry(0), actions: [] },
  ])('gives the actions of $case', ({ entry: picked, actions }) => {
    expect(questionKind.approvedActions?.(parsed, picked)).toEqual(actions);
  });
});

describe('questionKind.answerSubject', () => {
  it('gives the result builder its title, choices and recommend', () => {
    const parsed = questionKind.parse(
      question({ choices: ['a', 'b'], recommend: 2 }),
      QUESTION_1,
    );

    expect(questionAnswerSubject(parsed)).toEqual({
      title: 'Naming',
      choiceTexts: ['a', 'b'],
      recommend: 2,
    });
  });
});
