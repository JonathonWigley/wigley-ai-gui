import type { MemoryReview } from '../../../memory-review';

// A memory review as the page receives it, with no replacement, sources,
// research or layout, recommending Discard.
export function memoryReview(
  title: string,
  overrides: Partial<MemoryReview> = {},
): MemoryReview {
  return {
    title,
    summary: `${title} summary`,
    intro: `${title} intro`,
    rule: `${title} rule`,
    evidence: [
      { lead: 'Built', text: `${title} built` },
      { lead: 'Unused', text: `${title} unused` },
    ],
    if_discarded: `${title} if discarded`,
    record: 'managers/D7',
    replacement: null,
    sources: null,
    recommend: 2,
    rationale: `${title} rationale`,
    layout: null,
    ...overrides,
  };
}
