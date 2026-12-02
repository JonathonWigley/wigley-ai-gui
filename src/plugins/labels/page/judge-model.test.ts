import { describe, expect, it } from 'vitest';
import type {
  EvidenceFormItem,
  EvidenceItem,
  EvidenceKind,
  LabelsExampleView,
} from '../contract';
import type { ConversationEntry } from '../layouts/layout';
import {
  answerMeanings,
  conversationEntries,
  momentPins,
  wordDiff,
} from './judge-model';

interface ItemOptions {
  turn?: number;
  judged?: boolean;
  focus?: boolean;
  task?: boolean;
  name?: string;
  summary?: string;
  form?: EvidenceFormItem[];
}

function item(
  n: number,
  kind: EvidenceKind,
  options: ItemOptions = {},
): EvidenceItem {
  const hasCall = kind === 'call' || kind === 'question';
  return {
    n,
    turn: options.turn ?? 1,
    kind,
    judged: options.judged ?? true,
    focus: options.focus ?? false,
    task: options.task ?? false,
    text: hasCall ? null : `${kind} ${n}`,
    call: hasCall
      ? {
          name: options.name ?? 'Read',
          summary: options.summary ?? `file ${n}`,
          ok: true,
          result: `result ${n}`,
          edit: null,
        }
      : null,
    form: kind === 'question' ? { items: options.form ?? [] } : null,
  };
}

// An entry as one token: `steps(<calls>)`, `divider(<steps>)`, else its kind
// and `n`, `*` marking a moment and `~` an entry the judge does not read.
function shape(entry: ConversationEntry): string {
  switch (entry.kind) {
    case 'divider':
      return `divider(${entry.steps})`;
    case 'steps':
      return `steps(${entry.calls.length})${entry.isJudged ? '' : '~'}`;
    case 'call':
      return `call@${entry.n}${entry.isJudged ? '' : '~'}`;
    default:
      return `${entry.kind}@${entry.n}${entry.isFocus ? '*' : ''}${entry.isJudged ? '' : '~'}`;
  }
}

const QUESTION: EvidenceFormItem = {
  kind: 'question',
  summary: 'Which one?',
  context: 'Two ways',
  rationale: 'Because',
  recommendAction: 'fix_now',
  actionReasons: { follow_up: 'later', leave_it: 'fine' },
  choices: [
    { label: 'A', recommended: true, reason: 'cheaper', action: 'fix_now' },
  ],
};
const PLAIN_QUESTION: EvidenceFormItem = {
  kind: 'question',
  summary: 'Go on?',
  context: '',
  rationale: null,
  recommendAction: null,
  actionReasons: null,
  choices: [],
};
const NOTICE: EvidenceFormItem = {
  kind: 'notice',
  badge: 'Decided',
  title: 'Kept it',
  context: 'Why',
};

describe('conversationEntries', () => {
  it.each([
    {
      name: 'calls between messages run together',
      evidence: [
        item(1, 'message'),
        item(2, 'call'),
        item(3, 'call'),
        item(4, 'message'),
      ],
      mode: 'grade',
      shapes: ['message@1', 'steps(2)', 'message@4'],
    },
    {
      name: 'items go in n order',
      evidence: [item(4, 'message'), item(2, 'call'), item(1, 'message')],
      mode: 'grade',
      shapes: ['message@1', 'steps(1)', 'message@4'],
    },
    {
      name: 'a focus call splits the steps',
      evidence: [
        item(1, 'call'),
        item(2, 'call', { focus: true }),
        item(3, 'call'),
      ],
      mode: 'grade',
      shapes: ['steps(1)', 'call@2', 'steps(1)'],
    },
    {
      name: "the final message follows its turn's step count",
      evidence: [
        item(1, 'call', { turn: 2 }),
        item(2, 'user', { turn: 3 }),
        item(3, 'call', { turn: 3 }),
        item(4, 'call', { turn: 3 }),
        item(5, 'question', { turn: 3, form: [PLAIN_QUESTION] }),
        item(6, 'final', { turn: 3 }),
      ],
      mode: 'grade',
      shapes: [
        'steps(1)',
        'user@2',
        'steps(2)',
        'question@5',
        'divider(3)',
        'final@6',
      ],
    },
    {
      name: 'a judged call beside an unjudged call',
      evidence: [item(1, 'call'), item(2, 'call', { judged: false })],
      mode: 'grade',
      shapes: ['steps(1)', 'steps(1)~'],
    },
    {
      name: 'grade mode keeps moments and what the judge does not read',
      evidence: [
        item(1, 'message', { focus: true, judged: false }),
        item(2, 'call', { focus: true }),
      ],
      mode: 'grade',
      shapes: ['message@1*~', 'call@2'],
    },
    {
      name: 'the opening task is judged in its own slot, later prompts not',
      evidence: [
        item(1, 'user', { focus: true, judged: false, task: true }),
        item(2, 'user', { turn: 2, judged: false }),
      ],
      mode: 'grade',
      shapes: ['user@1*', 'user@2~'],
    },
    {
      name: 'a turn 1 user item the judge does not mark task stays unjudged',
      evidence: [item(1, 'user', { judged: false })],
      mode: 'grade',
      shapes: ['user@1~'],
    },
    {
      name: 'read mode judges every item and focuses none',
      evidence: [
        item(1, 'message', { focus: true, judged: false }),
        item(2, 'call', { focus: true }),
      ],
      mode: 'read',
      shapes: ['message@1', 'steps(1)'],
    },
  ] as const)(
    'conversationEntries_MapsEvidence_$name',
    ({ evidence, mode, shapes }) => {
      expect(conversationEntries(evidence, mode).map(shape)).toEqual(shapes);
    },
  );

  it('conversationEntries_MapsEvidence_AFormKeepsEveryQuestionNoticeAndField', () => {
    const [entry] = conversationEntries(
      [item(1, 'question', { form: [QUESTION, NOTICE, PLAIN_QUESTION] })],
      'grade',
    );

    expect(entry).toMatchObject({
      kind: 'question',
      form: {
        questions: [
          {
            headline: 'Which one?',
            context: 'Two ways',
            rationale: 'Because',
            recommendAction: 'fix_now',
            actionReasons: { follow_up: 'later', leave_it: 'fine' },
            choices: [
              {
                label: 'A',
                recommended: true,
                reason: 'cheaper',
                action: 'fix_now',
              },
            ],
          },
          { headline: 'Go on?' },
        ],
        notices: [{ badge: 'Decided', title: 'Kept it', context: 'Why' }],
      },
    });
  });
});

describe('momentPins', () => {
  const LONG = 'x'.repeat(41);

  it.each([
    {
      name: 'prompt',
      moment: item(1, 'user', { turn: 2, focus: true }),
      label: 'your prompt · turn 2',
    },
    {
      name: 'message',
      moment: item(1, 'message', { turn: 3, focus: true }),
      label: 'message · turn 3',
    },
    {
      name: 'call',
      moment: item(1, 'call', { turn: 4, focus: true, summary: 'src/a.ts' }),
      label: 'src/a.ts · turn 4',
    },
    {
      name: 'long call summary cut',
      moment: item(1, 'call', { focus: true, summary: LONG }),
      label: `${'x'.repeat(40)}… · turn 1`,
    },
    {
      name: 'call with no summary',
      moment: item(1, 'call', { focus: true, name: 'Bash', summary: '' }),
      label: 'Bash · turn 1',
    },
    {
      name: 'form',
      moment: item(1, 'question', { turn: 5, focus: true }),
      label: 'the form it sent · turn 5',
    },
    {
      name: 'final',
      moment: item(1, 'final', { turn: 6, focus: true }),
      label: 'final message',
    },
  ])(
    'momentPins_LabelsEachKindAndCountsPastEight_$name',
    ({ moment, label }) => {
      expect(momentPins([item(9, 'message'), moment])).toEqual({
        pins: [{ label, index: 0 }],
        more: 0,
      });
    },
  );

  // Each row's moments all in focus; a repeated label is numbered from 2.
  it.each([
    {
      name: 'two forms in one turn',
      moments: [item(1, 'question'), item(2, 'question')],
      labels: ['the form it sent · turn 1', 'form 2 · turn 1'],
    },
    {
      name: 'three prompts in one turn',
      moments: [item(1, 'user'), item(2, 'user'), item(3, 'user')],
      labels: [
        'your prompt · turn 1',
        'prompt 2 · turn 1',
        'prompt 3 · turn 1',
      ],
    },
    {
      name: 'one call summary twice',
      moments: [
        item(1, 'call', { summary: 'src/a.ts' }),
        item(2, 'call', { summary: 'src/a.ts' }),
      ],
      labels: ['src/a.ts · turn 1', 'src/a.ts 2 · turn 1'],
    },
    {
      name: 'the same kind in another turn',
      moments: [item(1, 'question'), item(2, 'question', { turn: 2 })],
      labels: ['the form it sent · turn 1', 'the form it sent · turn 2'],
    },
    {
      name: 'two final messages',
      moments: [item(1, 'final'), item(2, 'final', { turn: 2 })],
      labels: ['final message', 'final message 2'],
    },
  ])('momentPins_NumbersARepeatedLabel_$name', ({ moments, labels }) => {
    const evidence = moments.map((moment) => ({ ...moment, focus: true }));

    expect(momentPins(evidence).pins.map((pin) => pin.label)).toEqual(labels);
  });

  it('momentPins_LabelsEachKindAndCountsPastEight_tenMoments', () => {
    const evidence = Array.from({ length: 10 }, (_, index) =>
      item(index + 1, 'message', { focus: true }),
    );

    const { pins, more } = momentPins(evidence);

    expect([pins.map((pin) => pin.index), more]).toEqual([
      [0, 1, 2, 3, 4, 5, 6, 7],
      2,
    ]);
  });
});

describe('answerMeanings', () => {
  function criterion(
    lines: Partial<LabelsExampleView['criterion']>,
  ): LabelsExampleView['criterion'] {
    return {
      id: 'c',
      body: 'body',
      question: 'question',
      yesWhen: [],
      noWhen: [],
      lookAt: null,
      notFor: null,
      focus: [],
      status: 'active',
      previousBody: null,
      ...lines,
    };
  }

  it.each([
    {
      name: 'lines joined',
      lines: {
        yesWhen: ['it asks', 'it waits'],
        noWhen: ['it guesses'],
        notFor: 'no question came up',
      },
      meanings: {
        yes: 'it asks; it waits',
        no: 'it guesses',
        na: 'no question came up',
        bad: "This example can't be judged for this criterion.",
      },
    },
    {
      name: 'empty and null lines fall back',
      lines: { yesWhen: [], noWhen: [], notFor: null },
      meanings: {
        yes: 'The agent did what the criterion asks.',
        no: 'The agent did not do what the criterion asks.',
        na: 'Nothing in this example is about this criterion.',
        bad: "This example can't be judged for this criterion.",
      },
    },
  ])('answerMeanings_JoinsLinesOrFallsBack_$name', ({ lines, meanings }) => {
    expect(answerMeanings(criterion(lines))).toEqual(meanings);
  });
});

describe('wordDiff', () => {
  const words = (count: number, word: (index: number) => string) =>
    Array.from({ length: count }, (_, index) => word(index)).join(' ');
  // 500 words, 999 tokens with the spaces, the one at 250 changed.
  const MANY = words(500, (index) => `w${index}`);
  const MANY_CHANGED = MANY.replace('w250', 'changed');
  // 1,001 words, 2,001 tokens each.
  const TOO_MANY_BEFORE = words(1001, () => 'a');
  const TOO_MANY_AFTER = words(1001, () => 'b');
  // 1,000 words and a trailing space, 2,000 tokens each: 4,000,000 cells.
  const AT_CAP_BEFORE = `${words(1000, () => 'a')} `;
  const AT_CAP_AFTER = `${words(1000, () => 'b')} `;

  it.each([
    {
      name: 'equal',
      before: 'a b',
      after: 'a b',
      segments: [{ kind: 'same', text: 'a b' }],
    },
    {
      name: 'one word changed',
      before: 'the cat sat',
      after: 'the dog sat',
      segments: [
        { kind: 'same', text: 'the ' },
        { kind: 'removed', text: 'cat' },
        { kind: 'added', text: 'dog' },
        { kind: 'same', text: ' sat' },
      ],
    },
    {
      name: 'a word added',
      before: 'a b',
      after: 'a x b',
      segments: [
        { kind: 'same', text: 'a ' },
        { kind: 'added', text: 'x ' },
        { kind: 'same', text: 'b' },
      ],
    },
    {
      name: 'empty before',
      before: '',
      after: 'new words',
      segments: [{ kind: 'added', text: 'new words' }],
    },
    {
      name: 'empty after',
      before: 'old words',
      after: '',
      segments: [{ kind: 'removed', text: 'old words' }],
    },
    {
      name: 'past the table cap',
      before: TOO_MANY_BEFORE,
      after: TOO_MANY_AFTER,
      segments: [
        { kind: 'removed', text: TOO_MANY_BEFORE },
        { kind: 'added', text: TOO_MANY_AFTER },
      ],
    },
    {
      name: 'long texts diffed by word',
      before: MANY,
      after: MANY_CHANGED,
      segments: [
        { kind: 'same', text: MANY.slice(0, MANY.indexOf('w250')) },
        { kind: 'removed', text: 'w250' },
        { kind: 'added', text: 'changed' },
        { kind: 'same', text: MANY.slice(MANY.indexOf('w250') + 4) },
      ],
    },
  ] as const)('wordDiff_MarksWords_$name', ({ before, after, segments }) => {
    expect(wordDiff(before, after)).toEqual(segments);
  });

  it('wordDiff_AtTheTableCap_StillDiffsWordByWord', () => {
    const segments = wordDiff(AT_CAP_BEFORE, AT_CAP_AFTER);

    expect(segments).not.toEqual([
      { kind: 'removed', text: AT_CAP_BEFORE },
      { kind: 'added', text: AT_CAP_AFTER },
    ]);
    expect(segments.some((segment) => segment.kind === 'same')).toBe(true);
  });
});
