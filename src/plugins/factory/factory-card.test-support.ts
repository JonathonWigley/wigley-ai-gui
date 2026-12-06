import type { FactoryCard, FactoryMemoryReview } from './contract';

// A findings card with only `headline` set: untested, nothing in its sources.
export function untestedCard(headline: string): FactoryCard {
  return {
    headline,
    changes: { today: [], after: [] },
    why: { problem: headline, seen: '' },
    performance: {
      kind: 'untested',
      stale: false,
      line: 'untested',
      would_show: null,
    },
    confidence: null,
    risk: null,
    sources: {
      decision: null,
      edits: [],
      draft_text: null,
      occurrences: [],
      not_checked: [],
      disprove: null,
      counts: [],
    },
  };
}

// A Memory Review with one evidence item, no proposed wording and no sources.
export function memoryReview(
  overrides: Partial<FactoryMemoryReview> = {},
): FactoryMemoryReview {
  return {
    title: 'Manager speaks for its workers',
    summary: 'S',
    intro: 'I',
    rule: 'R',
    evidence: [{ lead: 'Built', text: 'T' }],
    if_discarded: 'D',
    record: 'managers/D9',
    replacement: null,
    sources: null,
    ...overrides,
  };
}
