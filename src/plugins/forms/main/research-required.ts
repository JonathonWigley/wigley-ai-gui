import {
  type FormsService,
  type MainItemKind,
  type Round,
  RoundError,
} from '../contract';
import { lookOf } from './kinds/question/question-look';
import { researchKindsOf } from './kinds/research-field';
import { approvesAnyChoice, itemsOf, parseRound } from './round';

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

// Rejects, before the service sees the call, an open from an owner whose
// rounds a reviewer reads first when an item lacks research. An open whose
// args do not parse passes on, so the service words its own error.
export function withResearchRequired(
  service: FormsService,
  kinds: () => readonly MainItemKind[],
  reviewsFormsOf: (ownerSessionId: string) => boolean,
): FormsService {
  return {
    startSession: (owner) => {
      const session = service.startSession(owner);
      return {
        open: (args, toolUseId, signal, options) => {
          if (reviewsFormsOf(owner.id)) {
            const missing = missingResearchOf(kinds(), args);
            if (missing.length > 0) {
              return Promise.reject(researchError(missing));
            }
          }
          return session.open(args, toolUseId, signal, options);
        },
        collect: (wait, roundId, signal) =>
          session.collect(wait, roundId, signal),
        end: () => session.end(),
      };
    },
    detach: () => service.detach(),
  };
}

// The items of `args` that miss research, or none when `args` do not parse.
function missingResearchOf(
  kinds: readonly MainItemKind[],
  args: unknown,
): MissingResearch[] {
  let round: Round;
  try {
    round = parseRound(kinds, args);
  } catch {
    return [];
  }
  return itemsMissingResearch(kinds, round);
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
      'settle test in the auri:forms skill and send it as a Decided notice. ' +
      'A look sign-off and a question with an approves choice need none.',
  });
}
