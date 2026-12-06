import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asFake,
  asHtml,
  FakeElement,
  findAll,
  installFakeDom,
} from '../test-dom';
import {
  type MemoryReviewCardDeps,
  type MemoryReviewCardInput,
  memoryReviewCard,
} from './memory-review-card';
import { createMarkdownItRenderer } from '../../../renderer/markdown-it/markdown-it-renderer';

// Markdown that appends its text unrendered, inline as `span.fake-inline` and
// block as `div.fake-md`.
const deps: MemoryReviewCardDeps = {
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

// The renderer marks each block with `data-md-lines`; the assertions read the bare tags.
function withoutLineMarks(html: string): string {
  return html.replace(/ data-md-lines="[^"]*"/g, '');
}

function cardInput(
  overrides: Partial<MemoryReviewCardInput> = {},
): MemoryReviewCardInput {
  return {
    name: 'Manager speaks for its workers',
    summary: 'A manager answers **for** its workers.',
    intro: 'Recorded when managers ran one worker each.',
    rule: 'The manager relays every worker question.',
    evidence: [
      { lead: 'Built', text: 'Workers now ask the user **directly**.' },
      { lead: 'Seen', text: 'Three sessions skipped the relay.' },
    ],
    ifDiscarded: 'Workers keep asking the user directly.',
    replacement: 'The manager relays only approvals.',
    record: 'managers/D9',
    sources: 'Source text',
    ...overrides,
  };
}

function drawn(input: MemoryReviewCardInput): FakeElement {
  return asFake(memoryReviewCard(input, deps));
}

function texts(nodes: readonly FakeElement[]): string[] {
  return nodes.map((node) => node.textContent);
}

describe('memoryReviewCard', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('memoryReviewCard_DrawsItsBlocksInOrder', () => {
    const root = drawn(cardInput());

    expect(root.tagName).toBe('ARTICLE');
    expect(root.className).toBe('ui-finding-card ui-memory-review-card');
    expect(root.children.map((child) => child.className)).toEqual([
      'ui-memory-review-card-title',
      'fake-inline ui-finding-card-headline',
      'fake-md md ui-memory-review-card-intro',
      'ui-finding-card-block ui-finding-card-block--changes',
      'ui-finding-card-block ui-finding-card-block--why',
      'ui-finding-card-block ui-memory-review-card-block--replacement',
      'ui-finding-card-pair',
      'ui-finding-card-sources',
    ]);
    const pair = findAll(root, 'ui-finding-card-pair')[0];
    expect(pair.children.map((child) => child.className)).toEqual([
      'ui-finding-card-block ui-finding-card-block--risk',
      'ui-finding-card-block ui-finding-card-block--confidence',
    ]);
    expect(texts(findAll(root, 'ui-finding-card-head'))).toEqual([
      'The rule',
      'Why it looks stale',
      'Proposed wording',
      'If discarded',
      'Record',
    ]);
    expect(root.children[0].tagName).toBe('H2');
    expect(root.children[0].textContent).toBe(
      'Memory Review: Manager speaks for its workers',
    );
  });

  it.each([
    {
      case: 'one item',
      evidence: [{ lead: 'Built', text: 'Workers ask directly.' }],
      leads: ['Built'],
    },
    {
      case: 'three items',
      evidence: [
        { lead: 'Built', text: 'Workers ask directly.' },
        { lead: 'Seen', text: 'Three sessions skipped the relay.' },
        { lead: 'Decided', text: 'The user approved direct asks.' },
      ],
      leads: ['Built', 'Seen', 'Decided'],
    },
    {
      case: 'a padded lead',
      evidence: [{ lead: ' Built ', text: 'Workers ask directly.' }],
      leads: ['Built'],
    },
    {
      case: 'a multi-line text',
      evidence: [
        { lead: 'Built', text: 'First line.\n\nSecond paragraph.' },
        { lead: 'Seen', text: 'Next item.' },
      ],
      leads: ['Built', 'Seen'],
      insideList: 'Second paragraph.',
    },
  ])(
    'memoryReviewCard_Evidence_DrawsOneListItemPerItemOpeningOnItsBoldLead: $case',
    ({ evidence, leads, insideList }) => {
      const markdown = createMarkdownItRenderer(
        { highlight: () => Promise.resolve(null) },
        () => null,
      );
      const root = asFake(
        memoryReviewCard(cardInput({ evidence }), {
          inlineMarkdown: deps.inlineMarkdown,
          markdown: (parent, text) =>
            appendFake(
              parent,
              'div',
              'fake-md',
              withoutLineMarks(markdown.block(text)),
            ),
        }),
      );

      const [why] = findAll(root, 'ui-finding-card-block--why');
      const html = why.children[1].textContent;
      expect(html.match(/<li>/g)).toHaveLength(evidence.length);
      expect(html.match(/<ul>/g)).toHaveLength(1);
      expect(
        [...html.matchAll(/<li>\s*(?:<p>)?<strong>([^<]*)<\/strong>/g)].map(
          (match) => match[1],
        ),
      ).toEqual(leads.map((lead) => `${lead}:`));
      if (insideList !== undefined) {
        // Block content stays inside its bullet.
        expect(html).toContain(insideList);
        expect(html.indexOf(insideList)).toBeLessThan(html.indexOf('</ul>'));
      }
    },
  );

  it.each([
    {
      replacement: null,
      blockTexts: [],
      children: 7,
      beforeRecord: 'ui-finding-card-block ui-finding-card-block--risk',
    },
    {
      replacement: 'Ask before a push.',
      blockTexts: ['Proposed wordingAsk before a push.'],
      children: 8,
      beforeRecord: 'ui-finding-card-block ui-finding-card-block--risk',
    },
  ])(
    'memoryReviewCard_Replacement_DrawsTheBlockOnlyWhenGiven: $replacement',
    ({ replacement, blockTexts, children, beforeRecord }) => {
      const root = drawn(cardInput({ replacement, sources: 'Source text' }));

      expect(
        texts(findAll(root, 'ui-memory-review-card-block--replacement')),
      ).toEqual(blockTexts);
      expect(root.children).toHaveLength(children);
      const [record] = findAll(root, 'ui-finding-card-block--confidence');
      expect(record.previousElementSibling?.className).toBe(beforeRecord);
    },
  );

  it('memoryReviewCard_Sources_FoldedShutOrNone', () => {
    const withSources = drawn(cardInput({ sources: 'Source text' }));
    const withoutSources = drawn(cardInput({ sources: null }));

    const details = withSources.querySelectorAll('details');
    expect(details).toHaveLength(1);
    expect(details[0].className).toBe('ui-finding-card-sources');
    expect(details[0].getAttribute('open')).toBeNull();
    const [summary, body] = details[0].children;
    expect(summary.tagName).toBe('SUMMARY');
    expect(summary.textContent).toBe('Sources');
    expect(body.textContent).toBe('Source text');
    expect(withoutSources.querySelectorAll('details')).toEqual([]);
  });

  it('memoryReviewCard_Record_DrawsTheIdAndPossiblyStaleTags', () => {
    const root = drawn(cardInput({ record: 'managers/D9' }));

    const [tags] = findAll(root, 'ui-memory-review-card-tags');
    expect(texts(tags.children)).toEqual(['managers/D9', 'Possibly stale']);
  });
});
