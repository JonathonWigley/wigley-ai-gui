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
      'ui-finding-card-block ui-finding-card-block--risk',
      'ui-finding-card-block ui-memory-review-card-block--replacement',
      'ui-finding-card-block ui-finding-card-block--confidence',
      'ui-finding-card-sources',
    ]);
    expect(texts(findAll(root, 'ui-finding-card-head'))).toEqual([
      'The rule',
      'Why it looks stale',
      'If discarded',
      'Proposed wording',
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
    },
    {
      case: 'three items',
      evidence: [
        { lead: 'Built', text: 'Workers ask directly.' },
        { lead: 'Seen', text: 'Three sessions skipped the relay.' },
        { lead: 'Decided', text: 'The user approved direct asks.' },
      ],
    },
  ])(
    'memoryReviewCard_Evidence_DrawsARowPerItemWithItsBoldLead: $case',
    ({ evidence }) => {
      const root = drawn(cardInput({ evidence }));

      const [list] = findAll(root, 'ui-memory-review-card-evidence');
      expect(list.tagName).toBe('UL');
      const rows = list.children;
      expect(rows.map((row) => row.className)).toEqual(
        evidence.map(() => 'ui-memory-review-card-evidence-row'),
      );
      expect(
        rows.map((row) => {
          const [lead, text] = row.children;
          return [lead.tagName, lead.textContent, text.textContent];
        }),
      ).toEqual(
        evidence.map((item) => ['STRONG', `${item.lead}:`, item.text]),
      );
    },
  );

  it.each([
    {
      replacement: null,
      blockTexts: [],
      children: 8,
      beforeRecord: 'ui-finding-card-block ui-finding-card-block--risk',
    },
    {
      replacement: 'Ask before a push.',
      blockTexts: ['Proposed wordingAsk before a push.'],
      children: 9,
      beforeRecord:
        'ui-finding-card-block ui-memory-review-card-block--replacement',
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
