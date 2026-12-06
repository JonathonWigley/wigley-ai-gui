import { describe, expect, it } from 'vitest';
import { BUILT_IN_PAGE_KINDS, itemLabel } from './formats';
import { createPageKinds, pageKindTable } from './page-kinds';

describe('itemLabel', () => {
  const kinds = pageKindTable(BUILT_IN_PAGE_KINDS);

  it('gives each kind its own label for one index, each ending in the index', () => {
    const labels = (
      ['finding', 'memory_review', 'notice', 'question'] as const
    ).map((kind) => itemLabel(kinds, { kind, index: 4 }));

    expect(new Set(labels).size).toBe(4);
    for (const label of labels) {
      expect(label.endsWith('4')).toBe(true);
    }
    expect(itemLabel(kinds, { kind: 'memory_review', index: 4 })).toBe('M4');
  });

  it('throws for a kind with no registration', () => {
    expect(() => itemLabel(kinds, { kind: 'poll', index: 1 })).toThrow(
      'no page kind poll',
    );
  });
});

describe('BUILT_IN_PAGE_KINDS', () => {
  // Catches: a built-in kind whose pick disagrees with its spec's answerable,
  // or a memory review railed outside findings and questions.
  it('builtInPageKinds_RegisterAndRailInFindingMemoryReviewQuestionOrder', () => {
    const registry = createPageKinds();

    for (const kind of BUILT_IN_PAGE_KINDS) {
      registry.register(kind);
    }

    expect(
      pageKindTable(BUILT_IN_PAGE_KINDS).railKinds.map((kind) => kind.spec.id),
    ).toEqual(['finding', 'memory_review', 'question']);
  });
});
