import type { HeldRound } from '../../forms/contract';
import type { CardId, CardMove } from '../contract';

// What happened to a linked worker that may move its cards. `pushed` is true when the result's commits are all pushed;
// `installNeeded` is the completion notice's to act on, never a card move.
export type BoardEvent =
  | { kind: 'turnStarted' }
  | { kind: 'stageHeld' }
  | { kind: 'stageReleased' }
  | { kind: 'sentBack' }
  | { kind: 'formWithUser'; open: boolean }
  | { kind: 'result'; text: string; pushed: boolean; installNeeded: boolean }
  | { kind: 'closed' };

// The moves `event` makes on each of `cards`, card after card in `cards` order. A clear names the waits kind its
// event set, so it leaves another writer's waits alone. A result that is not all pushed and a worker's close move
// nothing.
export function cardMovesOf(
  event: BoardEvent,
  cards: readonly CardId[],
): CardMove[] {
  return cards.flatMap((card) => movesOfCard(event, card));
}

// Whether the worker's open form is in front of the user: open, and held for no review at either stop.
export function isFormWithUser(
  held: readonly HeldRound[] | undefined,
  hasOpenForm: boolean,
): boolean {
  const isHeldForReview = held !== undefined && held.length > 0;
  return hasOpenForm && !isHeldForReview;
}

function movesOfCard(event: BoardEvent, card: CardId): CardMove[] {
  switch (event.kind) {
    case 'turnStarted':
      return [{ card, kind: 'start' }];
    case 'stageHeld':
      return [{ card, kind: 'waits', waits: { kind: 'review', text: null } }];
    case 'stageReleased':
      return [{ card, kind: 'waits', waits: null, clears: 'review' }];
    case 'sentBack':
      return [
        { card, kind: 'waits', waits: null, clears: 'review' },
        { card, kind: 'start' },
      ];
    case 'formWithUser':
      return event.open
        ? [{ card, kind: 'waits', waits: { kind: 'answer', text: null } }]
        : [{ card, kind: 'waits', waits: null, clears: 'answer' }];
    case 'result':
      return event.pushed
        ? [{ card, kind: 'close', evidence: event.text }]
        : [];
    case 'closed':
      return [];
  }
}
