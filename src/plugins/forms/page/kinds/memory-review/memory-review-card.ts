import type { AnswerEntry, ItemAnswer, PageKind } from '../../../contract';
import type { MemoryReviewItemCard } from '../../../layouts/layout';
import {
  MEMORY_REVIEW_KIND_SPEC,
  type MemoryReview,
  memoryReviewChoices,
} from '../../../memory-review';
import { labelFor, roundInfo } from '../card-parts';
import {
  ANSWER_BOXES,
  answerEntry,
  answerText,
  entryAt,
  restoreAnswer,
  UNTOUCHED_ANSWER,
  withAnswerText,
} from '../item-answer';

const RAIL_PREFIX = 'M';

function choiceCount(review: MemoryReview): number {
  return memoryReviewChoices(review).length;
}

// A memory review's pick is one of the choices the item offers; the same
// choice again clears it.
export const memoryReviewPageKind: PageKind<
  MemoryReview,
  ItemAnswer,
  MemoryReviewItemCard
> = {
  spec: MEMORY_REVIEW_KIND_SPEC,
  restore: {
    decode: (reviews, entries) =>
      reviews.map((review, i) =>
        restoreAnswer(
          entryAt<AnswerEntry>(entries, i + 1),
          choiceCount(review),
        ),
      ),
    encode: (answers) => answers.map(answerEntry),
  },
  reduce: {
    untouched: () => UNTOUCHED_ANSWER,
    text: answerText,
    withText: withAnswerText,
    pick: {
      choose(review, answer, number) {
        const isChoiceOffered = number >= 1 && number <= choiceCount(review);
        if (!isChoiceOffered) {
          return answer;
        }
        return { ...answer, choice: answer.choice === number ? 0 : number };
      },
      clear: (_review, answer) =>
        answer.choice === 0 ? answer : { ...answer, choice: 0 },
      recommended: (review, answer) =>
        answer.choice === review.recommend
          ? answer
          : { ...answer, choice: review.recommend },
      isComplete: (_review, answer) => answer.choice >= 1,
      number: (_review, answer) => answer.choice,
      choice: (_review, answer) => answer.choice,
      choiceText: (review, choice) =>
        memoryReviewChoices(review)[choice - 1].label,
      recommend: (review) => review.recommend,
      isRecommended: (review, answer) => answer.choice === review.recommend,
    },
  },
  boxes: ANSWER_BOXES,
  cardInput: {
    railPrefix: RAIL_PREFIX,
    title: (review) => review.title,
    layout: (review) => review.layout,
    input(review, index, round) {
      return {
        label: labelFor(RAIL_PREFIX, index),
        card: {
          name: review.title,
          summary: review.summary,
          intro: review.intro,
          rule: review.rule,
          evidence: review.evidence.map(({ lead, text }) => ({ lead, text })),
          ifDiscarded: review.if_discarded,
          replacement: review.replacement,
          record: review.record,
          sources: review.sources,
        },
        choices: memoryReviewChoices(review).map(({ line }, i) => ({
          number: i + 1,
          line,
        })),
        recommend: review.recommend,
        rationale: review.rationale,
        round: roundInfo(round),
      };
    },
  },
  railOrder: 15,
};
