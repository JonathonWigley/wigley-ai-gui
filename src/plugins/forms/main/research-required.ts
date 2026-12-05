import {
  type FormsService,
  type MainItemKind,
  type Question,
  type Round,
  RoundError,
} from '../contract';
import { lookOf, questionKindOf } from './kinds/question/question-look';
import { approvesAnyChoice, itemsOf, parseRound } from './round';

// The round's questions of the built-in question kind that carry no research,
// leaving out a look question and one with a choice that approves an action;
// `index` is 1-based among the round's questions.
export function questionsMissingResearch(
  kinds: readonly MainItemKind[],
  round: Round,
): { index: number; title: string }[] {
  const kind = questionKindOf(kinds);
  if (kind === undefined) {
    return [];
  }
  return itemsOf(round, kind).flatMap((item, i) => {
    const index = i + 1;
    const isExempt =
      lookOf(kind, item) !== null || approvesAnyChoice(kind, item, index);
    const question = item as Question;
    return isExempt || question.research !== undefined
      ? []
      : [{ index, title: question.title }];
  });
}

// Rejects, before the service sees the call, an open from an owner whose
// rounds a reviewer reads first when a question lacks research. An open whose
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

// The questions of `args` that miss research, or none when `args` do not
// parse.
function missingResearchOf(
  kinds: readonly MainItemKind[],
  args: unknown,
): { index: number; title: string }[] {
  let round: Round;
  try {
    round = parseRound(kinds, args);
  } catch {
    return [];
  }
  return questionsMissingResearch(kinds, round);
}

function researchError(
  missing: readonly { index: number; title: string }[],
): RoundError {
  const list = missing
    .map(({ index, title }) => `question ${index} "${title}"`)
    .join(', ');
  return new RoundError({
    path: { at: 'call' },
    problem: `needs research on ${list}, since a reviewer reads this form first.`,
    detail:
      'Send research { findings, searches, forked } on each: findings lists ' +
      'the finding and decision ids the question rests on, searches the ' +
      'searches you ran (at least one when findings is empty), forked one ' +
      'line on why the question stays open. Or settle the question by the ' +
      'settle test in the auri:forms skill and send it as a Decided notice. ' +
      'A look sign-off and a question with an approves choice need none.',
  });
}
