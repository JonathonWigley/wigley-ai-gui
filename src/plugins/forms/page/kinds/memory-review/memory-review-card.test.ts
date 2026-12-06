import { describe, expect, it } from 'vitest';
import type { AnswerEntry, ItemAnswer, KindPick } from '../../../contract';
import type { MemoryReview } from '../../../memory-review';
import { cardInputOf, presentedRound } from '../../test-rounds';
import { UNTOUCHED_ANSWER } from '../item-answer';
import { memoryReviewPageKind } from './memory-review-card';
import { memoryReview } from './memory-review.test-support';

const WITH_REPLACEMENT = memoryReview('Push', {
  replacement: 'Ask before a push to `main`.',
  sources: '- the push guard',
  recommend: 3,
});
const WITHOUT_REPLACEMENT = memoryReview('Push');

function pickOf(): KindPick<MemoryReview, ItemAnswer> {
  const pick = memoryReviewPageKind.reduce.pick;
  if (pick === undefined) {
    throw new Error('the memory review kind has no pick');
  }
  return pick;
}

function answerWith(choice: number): ItemAnswer {
  return { ...UNTOUCHED_ANSWER, choice, notes: 'held notes' };
}

describe('memoryReviewPageKind pick', () => {
  // Catches: Replace taken on an item that offers no replacement, a number
  // past the offered choices taken, or the held choice not clearing.
  it.each([
    { item: WITHOUT_REPLACEMENT, held: 0, number: 1, chosen: 1 },
    { item: WITHOUT_REPLACEMENT, held: 1, number: 2, chosen: 2 },
    { item: WITHOUT_REPLACEMENT, held: 1, number: 3, chosen: 'unchanged' },
    { item: WITHOUT_REPLACEMENT, held: 2, number: 0, chosen: 'unchanged' },
    { item: WITH_REPLACEMENT, held: 1, number: 3, chosen: 3 },
    { item: WITH_REPLACEMENT, held: 1, number: 4, chosen: 'unchanged' },
    { item: WITHOUT_REPLACEMENT, held: 2, number: 2, chosen: 0 },
  ] as const)(
    'memoryReviewPick_Choose_TakesOnlyAChoiceTheItemOffers (replacement $item.replacement, held $held, number $number)',
    ({ item, held, number, chosen }) => {
      const answer = answerWith(held);

      const result = pickOf().choose(item, answer, number);

      if (chosen === 'unchanged') {
        expect(result).toBe(answer);
      } else {
        expect(result).toEqual({ ...answer, choice: chosen });
      }
    },
  );

  it.each([
    { choice: 1, text: 'Keep' },
    { choice: 2, text: 'Discard' },
    { choice: 3, text: 'Replace' },
  ])(
    'memoryReviewPick_ChoiceText_IsTheBareLabel ($text)',
    ({ choice, text }) => {
      expect(pickOf().choiceText(WITH_REPLACEMENT, choice)).toBe(text);
    },
  );

  it('memoryReviewPick_RecommendedAndIsRecommended', () => {
    const pick = pickOf();
    const item = memoryReview('Push', { recommend: 1 });

    const recommended = pick.recommended(item, answerWith(2));

    expect(recommended.choice).toBe(1);
    expect(
      [1, 2].map((choice) => pick.isRecommended(item, answerWith(choice))),
    ).toEqual([true, false]);
  });
});

describe('memoryReviewPageKind restore', () => {
  it('memoryReviewRestore_SavedChoiceOutOfRange_RestoresNoChoice', () => {
    const saved: AnswerEntry = {
      index: 1,
      choice: 3,
      not_applicable: false,
      notes: 'saved notes',
      dont_ask: false,
      dont_ask_reason: '',
    };

    const [restored] = memoryReviewPageKind.restore.decode(
      [WITHOUT_REPLACEMENT],
      [saved],
    );

    expect(restored.choice).toBe(0);
    expect(restored.notes).toBe('saved notes');
  });
});

describe('memoryReviewPageKind cardInput', () => {
  // Catches: a snake_case field dropped in the mapping, Replace's line drawn
  // with no replacement, or an absent replacement or sources not null.
  it.each([
    {
      item: WITHOUT_REPLACEMENT,
      replacement: null,
      sources: null,
      lines: ['Keep the rule as recorded.', 'Discard the rule.'],
    },
    {
      item: WITH_REPLACEMENT,
      replacement: 'Ask before a push to `main`.',
      sources: '- the push guard',
      lines: [
        'Keep the rule as recorded.',
        'Discard the rule.',
        'Replace it with the proposed wording.',
      ],
    },
  ])(
    'memoryReviewCardInput_MapsTheItemToTheCard (replacement $replacement)',
    ({ item, replacement, sources, lines }) => {
      const { round } = presentedRound('r1', {
        items: { memory_review: [item] },
      });

      const input = cardInputOf(memoryReviewPageKind, round, 1);

      expect(input.label).toBe('M1');
      expect(input.card).toEqual({
        name: 'Push',
        summary: 'Push summary',
        intro: 'Push intro',
        rule: 'Push rule',
        evidence: [
          { lead: 'Built', text: 'Push built' },
          { lead: 'Unused', text: 'Push unused' },
        ],
        ifDiscarded: 'Push if discarded',
        replacement,
        record: 'managers/D7',
        sources,
      });
      expect(input.choices).toEqual(
        lines.map((line, i) => ({ number: i + 1, line })),
      );
      expect(input.recommend).toBe(item.recommend);
      expect(input.rationale).toBe('Push rationale');
    },
  );
});
