import type { FactoryCard } from './contract';

// A findings card with only `headline` set: untested, nothing in its sources.
export function untestedCard(headline: string): FactoryCard {
  return {
    headline,
    size: 'small',
    challenges: null,
    changes: { today: [], after: [], build: null },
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
