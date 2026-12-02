import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asFake, asHtml, FakeElement, installFakeDom } from '../test-dom';
import {
  questionCard,
  type QuestionCardDeps,
  type QuestionCardInput,
  type QuestionChoice,
} from './question-card';

// Markdown that appends its text unrendered, inline as `span.fake-inline` and
// block as `div.fake-md`.
const deps: QuestionCardDeps = {
  inlineMarkdown: (parent, text) =>
    appendFake(parent, 'span', 'fake-inline', text),
  markdown: (parent, text) => appendFake(parent, 'div', 'fake-md', text),
};

function appendFake(
  parent: HTMLElement,
  tag: string,
  className: string,
  text: string,
): HTMLElement {
  const node = new FakeElement(tag);
  node.className = className;
  node.textContent = text;
  asFake(parent).append(node);
  return asHtml(node);
}

function choice(
  label: string,
  fields: Partial<Omit<QuestionChoice, 'label'>> = {},
): QuestionChoice {
  return {
    label,
    recommended: false,
    reason: null,
    action: null,
    ...fields,
  };
}

function card(fields: Partial<QuestionCardInput>): QuestionCardInput {
  return {
    headline: 'Pick a **base**',
    context: '',
    rationale: null,
    recommendAction: null,
    actionReasons: null,
    choices: [],
    notices: [],
    ...fields,
  };
}

// The tree as a line per element, indented by depth: `tag.class.class`, then
// `[data-action=…]` and `[title=…]` when set, then a leaf's text.
function tree(node: FakeElement, depth = 0): string[] {
  const tag = node.tagName.toLowerCase();
  const classes =
    node.className === '' ? '' : `.${node.className.replaceAll(' ', '.')}`;
  const { action } = node.dataset;
  const actionText = action === undefined ? '' : `[data-action=${action}]`;
  const title = node.title === '' ? '' : `[title=${node.title}]`;
  const name = `${'  '.repeat(depth)}${tag}${classes}${actionText}${title}`;
  if (node.children.length === 0) {
    return [`${name}: ${node.textContent}`];
  }
  return [name, ...node.children.flatMap((child) => tree(child, depth + 1))];
}

const HEAD = [
  '  header.ui-question-card-head',
  '    span.ui-tag.ui-tag--neutral: Question',
  '  div.ui-question-card-headline',
  '    span.fake-inline: Pick a **base**',
];

// A choice's `li` lines at depth 2: number, text, and the Tag when
// recommended.
function choiceLines(
  number: number,
  label: string,
  recommended = false,
): string[] {
  const parts = [
    `      span.ui-question-card-number: ${number}`,
    `      span.fake-inline.ui-question-card-choice-text: ${label}`,
  ];
  return recommended
    ? [
        '    li.ui-question-card-choice.is-recommended',
        ...parts,
        '      span.ui-tag.ui-tag--accent: Recommended',
      ]
    : ['    li.ui-question-card-choice', ...parts];
}

describe('questionCard', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each<{ case: string; input: QuestionCardInput; lines: string[] }>([
    {
      case: 'the plain question',
      input: card({
        context: 'Two bases fit.',
        choices: [choice('Main', { recommended: true }), choice('Game')],
        notices: [{ badge: 'Applied', title: 'Kept main', context: '' }],
      }),
      lines: [
        'div.ui-card.ui-question-card',
        ...HEAD,
        '  div.fake-md.ui-question-card-context.md: Two bases fit.',
        '  ol.ui-question-card-choices',
        ...choiceLines(1, 'Main', true),
        ...choiceLines(2, 'Game'),
        '  ul.ui-question-card-notices',
        '    li.ui-question-card-notice',
        '      span.ui-tag.ui-tag--success: Applied',
        '      span.ui-question-card-notice-title[title=Kept main]: Kept main',
      ],
    },
    {
      case: 'an empty context and no notices',
      input: card({ choices: [choice('Main'), choice('Game')] }),
      lines: [
        'div.ui-card.ui-question-card',
        ...HEAD,
        '  ol.ui-question-card-choices',
        ...choiceLines(1, 'Main'),
        ...choiceLines(2, 'Game'),
      ],
    },
    {
      case: 'choice reasons',
      input: card({
        choices: [
          choice('Main', { recommended: true, reason: 'Ships first.' }),
          choice('Game'),
        ],
      }),
      lines: [
        'div.ui-card.ui-question-card',
        ...HEAD,
        '  ol.ui-question-card-choices',
        ...choiceLines(1, 'Main', true),
        '      div.ui-question-card-reason',
        '        div.ui-question-card-reason-label: Why',
        '        div.fake-md.ui-question-card-reason-body.md: Ships first.',
        ...choiceLines(2, 'Game'),
      ],
    },
    {
      case: 'a rationale on the recommended choice',
      input: card({
        rationale: 'Main is shared.',
        choices: [
          choice('Main', { recommended: true, reason: 'Ships first.' }),
          choice('Game'),
        ],
      }),
      lines: [
        'div.ui-card.ui-question-card',
        ...HEAD,
        '  ol.ui-question-card-choices',
        ...choiceLines(1, 'Main', true),
        '      div.ui-question-card-reason',
        '        div.ui-question-card-reason-label: Why',
        '        div.fake-md.ui-question-card-reason-body.md: Ships first.',
        '      div.ui-question-card-reason',
        '        div.fake-md.ui-question-card-reason-body.md: Main is shared.',
        ...choiceLines(2, 'Game'),
      ],
    },
    {
      case: 'a rationale with no recommended choice',
      input: card({
        rationale: 'Either works.',
        choices: [choice('Main'), choice('Game')],
      }),
      lines: [
        'div.ui-card.ui-question-card',
        ...HEAD,
        '  ol.ui-question-card-choices',
        ...choiceLines(1, 'Main'),
        ...choiceLines(2, 'Game'),
        '  div.ui-question-card-reason',
        '    div.fake-md.ui-question-card-reason-body.md: Either works.',
      ],
    },
    {
      case: 'a finding',
      input: card({
        recommendAction: 'follow_up',
        actionReasons: { follow_up: 'Off the hot path.', leave_it: 'Rare.' },
        choices: [
          choice('Fix the guard', { action: 'fix_now' }),
          choice('File it', { action: 'follow_up' }),
          choice('File a repro', { action: 'follow_up' }),
        ],
      }),
      lines: [
        'div.ui-card.ui-question-card',
        ...HEAD,
        '  section.ui-question-card-group[data-action=fix_now]',
        '    h3.ui-section-header',
        '      span.ui-section-header-text: Fix now',
        '    ol.ui-question-card-choices',
        ...choiceLines(1, 'Fix the guard').map((line) => `  ${line}`),
        '  section.ui-question-card-group.is-recommended[data-action=follow_up]',
        '    h3.ui-section-header',
        '      span.ui-section-header-text: Follow-up',
        '      span.ui-tag.ui-tag--accent: Recommended',
        '    div.fake-md.ui-question-card-group-reason.md: Off the hot path.',
        '    ol.ui-question-card-choices',
        ...choiceLines(2, 'File it').map((line) => `  ${line}`),
        ...choiceLines(3, 'File a repro').map((line) => `  ${line}`),
        '  section.ui-question-card-group[data-action=leave_it]',
        '    h3.ui-section-header',
        '      span.ui-section-header-text: Leave it',
        '    div.fake-md.ui-question-card-group-reason.md: Rare.',
      ],
    },
    {
      case: 'a finding with choices that have no action',
      input: card({
        choices: [
          choice('Fix the guard', { action: 'fix_now' }),
          choice('Ask later'),
        ],
      }),
      lines: [
        'div.ui-card.ui-question-card',
        ...HEAD,
        '  section.ui-question-card-group[data-action=fix_now]',
        '    h3.ui-section-header',
        '      span.ui-section-header-text: Fix now',
        '    ol.ui-question-card-choices',
        ...choiceLines(1, 'Fix the guard').map((line) => `  ${line}`),
        '  section.ui-question-card-group',
        '    ol.ui-question-card-choices',
        ...choiceLines(2, 'Ask later').map((line) => `  ${line}`),
      ],
    },
    {
      case: 'a whitespace-only reason',
      input: card({
        rationale: '  ',
        choices: [choice('Main', { reason: ' \n' }), choice('Game')],
      }),
      lines: [
        'div.ui-card.ui-question-card',
        ...HEAD,
        '  ol.ui-question-card-choices',
        ...choiceLines(1, 'Main'),
        ...choiceLines(2, 'Game'),
      ],
    },
    {
      case: 'an empty headline',
      input: card({ headline: '', choices: [choice('Main')] }),
      lines: [
        'div.ui-card.ui-question-card',
        '  header.ui-question-card-head',
        '    span.ui-tag.ui-tag--neutral: Question',
        '  ol.ui-question-card-choices',
        ...choiceLines(1, 'Main'),
      ],
    },
    {
      case: 'notices with and without context',
      input: card({
        choices: [choice('Main')],
        notices: [
          {
            badge: 'Dispatched',
            title: 'Docs fix',
            context: 'In **lane 2**.',
          },
          { badge: 'Decided', title: 'Kept main', context: '' },
        ],
      }),
      lines: [
        'div.ui-card.ui-question-card',
        ...HEAD,
        '  ol.ui-question-card-choices',
        ...choiceLines(1, 'Main'),
        '  ul.ui-question-card-notices',
        '    li.ui-question-card-notice',
        '      span.ui-tag.ui-tag--running: Dispatched',
        '      span.ui-question-card-notice-title[title=Docs fix]: Docs fix',
        '      div.fake-md.ui-question-card-notice-context.md: In **lane 2**.',
        '    li.ui-question-card-notice',
        '      span.ui-tag.ui-tag--neutral: Decided',
        '      span.ui-question-card-notice-title[title=Kept main]: Kept main',
      ],
    },
  ])(
    'questionCard_Input_DrawsHeadHeadlineContextChoicesNotices ($case)',
    ({ input, lines }) => {
      expect(tree(asFake(questionCard(input, deps)))).toEqual(lines);
    },
  );
});
