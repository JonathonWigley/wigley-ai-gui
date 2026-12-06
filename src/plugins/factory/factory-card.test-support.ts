import type { FactoryMemoryReview } from './contract';

// Shipped with the self-test fixture, which builds its sample cards from it.
export { untestedCard } from './main/selftest-fixture';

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
