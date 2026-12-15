import type { HeldRound } from '../../forms/contract';
import type { CardId, HeldWaits } from '../contract';
import type { CardEvent } from './card-sync';

// What happened to a linked worker that may move its cards. `pushed` is true when the result's commits are all pushed.
export type BoardEvent =
  | { kind: 'turnStarted' }
  | { kind: 'stageHeld' }
  | { kind: 'stageReleased' }
  | { kind: 'sentBack' }
  | { kind: 'formWithUser'; open: boolean }
  | { kind: 'result'; text: string; pushed: boolean }
  | { kind: 'closed' };

// A worker's waits want on a card, set or ended, or an event the card sync writes once.
export type CardChange =
  | {
      kind: 'wants';
      source: 'workerForm' | 'stage';
      card: CardId;
      waits: HeldWaits | null;
    }
  | { kind: 'event'; move: CardEvent };

// The changes `event` makes on each of `cards`, card after card in `cards` order. A result that is not all pushed
// changes nothing; a worker's close ends both of its wants.
export function cardChangesOf(
  event: BoardEvent,
  cards: readonly CardId[],
): CardChange[] {
  return cards.flatMap((card) => changesOfCard(event, card));
}

// Whether the worker's open form is in front of the user: open, and held for no review at either stop.
export function isFormWithUser(
  held: readonly HeldRound[] | undefined,
  hasOpenForm: boolean,
): boolean {
  const isHeldForReview = held !== undefined && held.length > 0;
  return hasOpenForm && !isHeldForReview;
}

function changesOfCard(event: BoardEvent, card: CardId): CardChange[] {
  switch (event.kind) {
    case 'turnStarted':
      return [{ kind: 'event', move: { card, kind: 'start' } }];
    case 'stageHeld':
      return [
        {
          kind: 'wants',
          source: 'stage',
          card,
          waits: { kind: 'review', text: null },
        },
      ];
    case 'stageReleased':
      return [{ kind: 'wants', source: 'stage', card, waits: null }];
    case 'sentBack':
      return [
        { kind: 'wants', source: 'stage', card, waits: null },
        { kind: 'event', move: { card, kind: 'start' } },
      ];
    case 'formWithUser':
      return [
        {
          kind: 'wants',
          source: 'workerForm',
          card,
          waits: event.open ? { kind: 'answer', text: null } : null,
        },
      ];
    case 'result':
      return event.pushed
        ? [
            {
              kind: 'event',
              move: { card, kind: 'close', evidence: event.text },
            },
          ]
        : [];
    case 'closed':
      return [
        { kind: 'wants', source: 'workerForm', card, waits: null },
        { kind: 'wants', source: 'stage', card, waits: null },
      ];
  }
}
