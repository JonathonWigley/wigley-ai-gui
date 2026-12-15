import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { RoundCards } from '../../forms/contract';
import type { CardId, CardMove, Initiative } from '../contract';
import type { BoardWriter } from './board-writer';

export interface FormCardWaitsDeps {
  isManager(rowId: string): boolean;
  initiative(card: CardId): Initiative | undefined;
  board: Pick<BoardWriter, 'apply'>;
  log: PluginLog;
}

// `changed` takes a row's open rounds that name cards, as `forms.cards` holds them; `forget` drops the row's rounds.
// `reconcile` takes every row's rounds after a start, and clears the `answer` waits of each of `linked` that no
// manager's round names and `kept` leaves out.
export interface FormCardWaits {
  changed(rowId: string, rounds: readonly RoundCards[]): void;
  reconcile(
    rounds: ReadonlyMap<string, readonly RoundCards[]>,
    linked: readonly CardId[],
    kept: ReadonlySet<CardId>,
  ): void;
  forget(rowId: string): void;
}

// Makes each card a manager's open form names wait `answer` on the user, with the form's heading, and clears that
// waits once no open form of any manager names the card.
export function createFormCardWaits(deps: FormCardWaitsDeps): FormCardWaits {
  const { log } = deps;
  const roundsByRow = new Map<string, readonly RoundCards[]>();
  // The waits text this module last applied to each card.
  const applied = new Map<CardId, string>();

  const apply = (moves: readonly CardMove[], of: string) => {
    if (moves.length === 0) {
      return;
    }
    deps.board.apply(moves).catch((error: unknown) => {
      log(`form card waits: moves of ${of} failed: ${errorText(error)}`);
    });
  };

  const replace = (rowId: string, rounds: readonly RoundCards[]) => {
    if (rounds.length === 0) {
      roundsByRow.delete(rowId);
    } else {
      roundsByRow.set(rowId, rounds);
    }
    apply(movesTo(deps, applied, targetOf(roundsByRow)), rowId);
  };

  return {
    changed(rowId, rounds) {
      const isTrackedRowsEnd = rounds.length === 0 && roundsByRow.has(rowId);
      if (deps.isManager(rowId) || isTrackedRowsEnd) {
        replace(rowId, rounds);
      }
    },
    reconcile(rounds, linked, kept) {
      roundsByRow.clear();
      for (const [rowId, rowRounds] of rounds) {
        if (deps.isManager(rowId) && rowRounds.length > 0) {
          roundsByRow.set(rowId, rowRounds);
        }
      }
      const target = targetOf(roundsByRow);
      adoptApplied(deps, applied, target);
      const moves = movesTo(deps, applied, target);
      for (const card of new Set(linked)) {
        const isStale =
          deps.initiative(card)?.waits?.kind === 'answer' &&
          !target.has(card) &&
          !kept.has(card);
        if (isStale) {
          moves.push({ card, kind: 'waits', waits: null, clears: 'answer' });
        }
      }
      apply(moves, 'the start');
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

// Takes as applied each card of `target` that already waits `answer` on its round's heading.
function adoptApplied(
  deps: Pick<FormCardWaitsDeps, 'initiative'>,
  applied: Map<CardId, string>,
  target: ReadonlyMap<CardId, string>,
): void {
  for (const [card, heading] of target) {
    const waits = deps.initiative(card)?.waits ?? null;
    if (waits?.kind === 'answer' && waits.text === heading) {
      applied.set(card, heading);
    }
  }
}

// The sets and clears that bring `applied` to `target`, updating `applied` as they are made.
function movesTo(
  deps: Pick<FormCardWaitsDeps, 'initiative'>,
  applied: Map<CardId, string>,
  target: ReadonlyMap<CardId, string>,
): CardMove[] {
  const moves: CardMove[] = [];
  for (const [card, heading] of target) {
    const isApplied = applied.get(card) === heading;
    if (!isApplied && waitsIsOurs(deps.initiative(card), applied.get(card))) {
      moves.push({
        card,
        kind: 'waits',
        waits: { kind: 'answer', text: heading },
      });
      applied.set(card, heading);
    }
  }
  for (const card of applied.keys()) {
    if (!target.has(card)) {
      moves.push({ card, kind: 'waits', waits: null, clears: 'answer' });
      applied.delete(card);
    }
  }
  return moves;
}

// Whether the card waits on nothing, or on the `answer` this module last applied to it; true for a card the app
// cannot read.
function waitsIsOurs(
  initiative: Initiative | undefined,
  appliedText: string | undefined,
): boolean {
  const waits = initiative?.waits ?? null;
  return (
    waits === null ||
    (waits.kind === 'answer' &&
      appliedText !== undefined &&
      waits.text === appliedText)
  );
}
