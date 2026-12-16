import { type MainItemKind, type Round, RoundError } from '../contract';
import type { AskRoundRule } from './ask-round-rules';
import { lookOf } from './kinds/question/question-look';
import { researchKindsOf } from './kinds/research-field';
import { approvesAnyChoice, itemsOf } from './round';

// One item that lacks research; `index` is 1-based among its kind's items.
export interface MissingResearch {
  noun: string;
  index: number;
  title: string;
}

// The round's items of the kinds that carry research which carry none, in
// reverse registration order (how a form lists its kinds, questions first),
// leaving out a look question and an item with a choice that approves an
// action.
export function itemsMissingResearch(
  kinds: readonly MainItemKind[],
  round: Round,
): MissingResearch[] {
  return researchKindsOf(kinds)
    .toReversed()
    .flatMap((kind) =>
      itemsOf(round, kind).flatMap((item, i) => {
        const index = i + 1;
        const isExempt =
          lookOf(kind, item) !== null || approvesAnyChoice(kind, item, index);
        const { title, research } = kind.research(item);
        return isExempt || research !== undefined
          ? []
          : [{ noun: kind.noun, index, title }];
      }),
    );
}

// The ask_round rule for an owner whose rounds a reviewer reads first, asked
// on each call through `isReviewed`: an item that lacks research is sent back,
// beside every other rule's refusals. Keeps no memory: the item is refused on
// every send until it carries research.
export function researchRequired(
  kinds: () => readonly MainItemKind[],
  isReviewed: () => boolean,
): AskRoundRule {
  return {
    refusals: (round) => {
      const missing = isReviewed() ? itemsMissingResearch(kinds(), round) : [];
      return missing.length === 0 ? [] : [researchError(missing)];
    },
  };
}

function researchError(missing: readonly MissingResearch[]): RoundError {
  const list = missing
    .map(({ noun, index, title }) => `${noun} ${index} "${title}"`)
    .join(', ');
  return new RoundError({
    path: { at: 'call' },
    problem: `needs research on ${list}, since a reviewer reads this form first.`,
    detail:
      'Send research { findings, searches, forked } on each: findings lists ' +
      'the finding and decision ids the item rests on, searches the ' +
      'searches you ran (at least one when findings is empty), forked one ' +
      'line on why the item stays open. Or settle the item by the ' +
      'settle test in the auri:forms skill and leave it out of the form. ' +
      'A look sign-off and a question with an approves choice need none.',
  });
}
