import type { RoundCards } from '../../forms/contract';
import type { CardId } from '../contract';
import type { CardWants } from './card-wants';

export interface FormCardWaitsDeps {
  isManager(rowId: string): boolean;
  wants: Pick<CardWants, 'setWaits' | 'cardsWaitedBy'>;
}

// `changed` takes a row's open rounds that name cards, as `forms.cards` holds them; `forget` drops the row's rounds.
// `reconcile` takes every row's rounds after a start.
export interface FormCardWaits {
  changed(rowId: string, rounds: readonly RoundCards[]): void;
  reconcile(rounds: ReadonlyMap<string, readonly RoundCards[]>): void;
  forget(rowId: string): void;
}

// Wants each card a manager's open form names to wait `answer` on the user, with the form's heading, and ends that
// want once no open form of any manager names the card.
export function createFormCardWaits(deps: FormCardWaitsDeps): FormCardWaits {
  const roundsByRow = new Map<string, readonly RoundCards[]>();

  const replace = (rowId: string, rounds: readonly RoundCards[]) => {
    if (rounds.length === 0) {
      roundsByRow.delete(rowId);
    } else {
      roundsByRow.set(rowId, rounds);
    }
    wantTarget(deps.wants, targetOf(roundsByRow));
  };

  return {
    changed(rowId, rounds) {
      const isTrackedRowsEnd = rounds.length === 0 && roundsByRow.has(rowId);
      if (deps.isManager(rowId) || isTrackedRowsEnd) {
        replace(rowId, rounds);
      }
    },
    reconcile(rounds) {
      roundsByRow.clear();
      for (const [rowId, rowRounds] of rounds) {
        if (deps.isManager(rowId) && rowRounds.length > 0) {
          roundsByRow.set(rowId, rowRounds);
        }
      }
      wantTarget(deps.wants, targetOf(roundsByRow));
    },
    forget(rowId) {
      if (roundsByRow.has(rowId)) {
        replace(rowId, []);
      }
    },
  };
}

// Each card the tracked rounds name, with the heading of the first round naming it.
function targetOf(
  roundsByRow: ReadonlyMap<string, readonly RoundCards[]>,
): Map<CardId, string> {
  const target = new Map<CardId, string>();
  for (const rounds of roundsByRow.values()) {
    for (const round of rounds) {
      for (const card of round.cards) {
        if (!target.has(card)) {
          target.set(card, round.heading);
        }
      }
    }
  }
  return target;
}

// Sets the `managerForm` want of each card of `target` and ends it on every other card that holds one.
function wantTarget(
  wants: FormCardWaitsDeps['wants'],
  target: ReadonlyMap<CardId, string>,
): void {
  const ended = wants
    .cardsWaitedBy('managerForm')
    .filter((card) => !target.has(card));
  for (const [card, heading] of target) {
    wants.setWaits('managerForm', card, { kind: 'answer', text: heading });
  }
  for (const card of ended) {
    wants.setWaits('managerForm', card, null);
  }
}
