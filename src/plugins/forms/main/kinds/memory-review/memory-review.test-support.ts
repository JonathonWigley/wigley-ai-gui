// A valid memory review as an agent sends it, with no replacement, sources,
// research or layout, recommending Discard.
export function memoryReview(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    title: 'Ask before every push',
    summary: 'Keep, discard or replace the push rule.',
    intro: 'The rule decides when a push waits on the user.',
    rule: 'Ask before every push.',
    evidence: [{ lead: 'Built', text: 'The push guard asks already.' }],
    if_discarded: 'Pushes stop waiting on a chat question.',
    record: 'managers/D7',
    recommend: 2,
    rationale: 'The guard covers the rule.',
    ...overrides,
  };
}
