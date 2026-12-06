import type { AnswerResult, ItemKindSpec, QuestionResearch } from './contract';

// The memory review kind's spec, item, result and fixed choices, which main's
// and the page's memory review kinds and the tool payload's type read.

export const MEMORY_REVIEW_KIND_SPEC: ItemKindSpec = {
  id: 'memory_review',
  argsKey: 'memory_reviews',
  bodyKey: 'memory_review_answers',
  resultKey: 'memory_reviews',
  fingerprintJoinsWhenEmpty: false,
  answerable: true,
};

export type MemoryReviewVerdict = 'keep' | 'discard' | 'replace';

export interface MemoryReviewEvidence {
  lead: string;
  text: string;
}

// A stale recorded rule the user keeps, discards or replaces.
export interface MemoryReview {
  title: string;
  summary: string;
  intro: string;
  rule: string;
  evidence: MemoryReviewEvidence[];
  if_discarded: string;
  // A decision id such as `managers/D7`.
  record: string;
  // Null when the agent sent none; Replace is offered only beside one.
  replacement: string | null;
  sources: string | null;
  // 1-based into memoryReviewChoices(item).
  recommend: number;
  rationale: string;
  // Left off the object when the agent did not send it.
  research?: QuestionResearch;
  layout: string | null;
}

// One memory review's result in the tool payload's `memory_reviews`.
export interface MemoryReviewResult extends AnswerResult {
  record: string;
  // Only on an answered item: the picked choice's verdict.
  verdict?: MemoryReviewVerdict;
}

export interface MemoryReviewChoice {
  label: string;
  line: string;
  verdict: MemoryReviewVerdict;
}

export const MEMORY_REVIEW_CHOICES: readonly MemoryReviewChoice[] = [
  { label: 'Keep', line: 'Keep the rule as recorded.', verdict: 'keep' },
  { label: 'Discard', line: 'Discard the rule.', verdict: 'discard' },
  {
    label: 'Replace',
    line: 'Replace it with the proposed wording.',
    verdict: 'replace',
  },
];

// The choices the item offers, in number order: Replace only beside a
// replacement.
export function memoryReviewChoices(
  item: Pick<MemoryReview, 'replacement'>,
): readonly MemoryReviewChoice[] {
  return item.replacement === null
    ? MEMORY_REVIEW_CHOICES.slice(0, 2)
    : MEMORY_REVIEW_CHOICES;
}
