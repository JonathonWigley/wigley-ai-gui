import type { HeldRound } from '../../forms/contract';
import type { CardId, HeldWaits } from '../contract';
import type { CardEvent } from './card-sync';

// What happened to a linked worker that may move its cards.
export type BoardEvent =
  | { kind: 'turnStarted' }
  | { kind: 'stageHeld' }
  | { kind: 'stageReleased' }
  | { kind: 'sentBack' }
  | { kind: 'formWithUser'; open: boolean }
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

export type WorkerWaitsSource = Extract<
  CardChange,
  { kind: 'wants' }
>['source'];

export const WORKER_WAITS_SOURCES: readonly WorkerWaitsSource[] = [
  'workerForm',
  'stage',
];

// The waits kind each worker source holds on a card.
export const WORKER_WAITS: Readonly<Record<WorkerWaitsSource, HeldWaits>> = {
  workerForm: { kind: 'answer', text: null },
  stage: { kind: 'review', text: null },
};

// The changes `event` makes on each of `cards`, card after card in `cards` order; a worker's close ends both of its
// wants.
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
          waits: WORKER_WAITS.stage,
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
          waits: event.open ? WORKER_WAITS.workerForm : null,
        },
      ];
    case 'closed':
      return [
        { kind: 'wants', source: 'workerForm', card, waits: null },
        { kind: 'wants', source: 'stage', card, waits: null },
      ];
  }
}
