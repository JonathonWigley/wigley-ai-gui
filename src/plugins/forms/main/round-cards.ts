import type { AgentFormPresenter } from '../../../contracts/agent-forms';
import type { KeyedSlotWriter } from '../../../contracts/state';
import type { Round, RoundCards } from '../contract';

// `presenter` that writes each shown round naming cards into `cards` under its owner's row, in show order, and takes
// it out again when the round closes.
export function withRoundCards<Body>(
  presenter: AgentFormPresenter<Round, Body>,
  cards: KeyedSlotWriter<readonly RoundCards[]>,
): AgentFormPresenter<Round, Body> {
  return {
    show: (form, listener) => {
      presenter.show(form, listener);
      const roundCards = form.form.cards ?? [];
      if (roundCards.length > 0) {
        const owner = form.ownerSessionId;
        const shown: RoundCards = {
          roundId: form.formId,
          heading: form.form.heading,
          cards: roundCards,
        };
        const rounds = cards.get(owner) ?? [];
        const isShownAgain = rounds.some(
          (round) => round.roundId === form.formId,
        );
        cards.set(
          owner,
          isShownAgain
            ? rounds.map((round) =>
                round.roundId === form.formId ? shown : round,
              )
            : [...rounds, shown],
        );
      }
    },
    close: (formId) => {
      presenter.close(formId);
      removeRound(cards, formId);
    },
  };
}

function removeRound(
  cards: KeyedSlotWriter<readonly RoundCards[]>,
  roundId: string,
): void {
  for (const [owner, rounds] of cards.all()) {
    if (!rounds.some((round) => round.roundId === roundId)) {
      continue;
    }
    const rest = rounds.filter((round) => round.roundId !== roundId);
    if (rest.length === 0) {
      cards.delete(owner);
    } else {
      cards.set(owner, rest);
    }
  }
}
