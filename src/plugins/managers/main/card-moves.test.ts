import { describe, expect, it } from 'vitest';
import type { HeldRound } from '../../forms/contract';
import {
  type BoardEvent,
  type CardChange,
  cardChangesOf,
  isFormWithUser,
} from './card-moves';

const A = 'managers/I12';
const B = 'auri/I3';

function held(stop: HeldRound['stop']): HeldRound {
  return {
    roundId: 'r1',
    presentIn: 'manager',
    stop,
    heading: 'Plan',
    handedOffTurn: null,
  };
}

describe('card moves', () => {
  it.each<{
    case: string;
    event: BoardEvent;
    cards: string[];
    changes: CardChange[];
  }>([
    {
      case: 'a first turn starts each card',
      event: { kind: 'turnStarted' },
      cards: [A, B],
      changes: [
        { kind: 'event', move: { card: A, kind: 'start' } },
        { kind: 'event', move: { card: B, kind: 'start' } },
      ],
    },
    {
      case: 'a held stage wants review',
      event: { kind: 'stageHeld' },
      cards: [A, B],
      changes: [
        {
          kind: 'wants',
          source: 'stage',
          card: A,
          waits: { kind: 'review', text: null },
        },
        {
          kind: 'wants',
          source: 'stage',
          card: B,
          waits: { kind: 'review', text: null },
        },
      ],
    },
    {
      case: 'a released stage ends its want',
      event: { kind: 'stageReleased' },
      cards: [A, B],
      changes: [
        { kind: 'wants', source: 'stage', card: A, waits: null },
        { kind: 'wants', source: 'stage', card: B, waits: null },
      ],
    },
    {
      case: 'a sent-back stage ends its want then starts, card by card',
      event: { kind: 'sentBack' },
      cards: [A, B],
      changes: [
        { kind: 'wants', source: 'stage', card: A, waits: null },
        { kind: 'event', move: { card: A, kind: 'start' } },
        { kind: 'wants', source: 'stage', card: B, waits: null },
        { kind: 'event', move: { card: B, kind: 'start' } },
      ],
    },
    {
      case: 'a form with the user wants an answer',
      event: { kind: 'formWithUser', open: true },
      cards: [A, B],
      changes: [
        {
          kind: 'wants',
          source: 'workerForm',
          card: A,
          waits: { kind: 'answer', text: null },
        },
        {
          kind: 'wants',
          source: 'workerForm',
          card: B,
          waits: { kind: 'answer', text: null },
        },
      ],
    },
    {
      case: 'a form gone from the user ends the form want only',
      event: { kind: 'formWithUser', open: false },
      cards: [A, B],
      changes: [
        { kind: 'wants', source: 'workerForm', card: A, waits: null },
        { kind: 'wants', source: 'workerForm', card: B, waits: null },
      ],
    },
    {
      case: 'a pushed result with an install closes each card and installs nothing',
      event: {
        kind: 'result',
        text: 'Done; You need to: install Auri 1.79.0',
        pushed: true,
      },
      cards: [A, B],
      changes: [
        {
          kind: 'event',
          move: {
            card: A,
            kind: 'close',
            evidence: 'Done; You need to: install Auri 1.79.0',
          },
        },
        {
          kind: 'event',
          move: {
            card: B,
            kind: 'close',
            evidence: 'Done; You need to: install Auri 1.79.0',
          },
        },
      ],
    },
    {
      case: 'a result not all pushed leaves the cards in progress',
      event: {
        kind: 'result',
        text: 'Done',
        pushed: false,
      },
      cards: [A, B],
      changes: [],
    },
    {
      case: 'a worker close ends both of its wants',
      event: { kind: 'closed' },
      cards: [A, B],
      changes: [
        { kind: 'wants', source: 'workerForm', card: A, waits: null },
        { kind: 'wants', source: 'stage', card: A, waits: null },
        { kind: 'wants', source: 'workerForm', card: B, waits: null },
        { kind: 'wants', source: 'stage', card: B, waits: null },
      ],
    },
    {
      case: 'no cards change nothing',
      event: { kind: 'turnStarted' },
      cards: [],
      changes: [],
    },
  ])('cardChangesOf_MapsEachEvent ($case)', ({ event, cards, changes }) => {
    expect(cardChangesOf(event, cards)).toEqual(changes);
  });

  it.each<{
    case: string;
    held: readonly HeldRound[] | undefined;
    hasOpenForm: boolean;
    withUser: boolean;
  }>([
    {
      case: 'open, none held',
      held: undefined,
      hasOpenForm: true,
      withUser: true,
    },
    {
      case: 'open, held before the user',
      held: [held('before-user')],
      hasOpenForm: true,
      withUser: false,
    },
    {
      case: 'open, held after the user',
      held: [held('after-user')],
      hasOpenForm: true,
      withUser: false,
    },
    { case: 'closed', held: undefined, hasOpenForm: false, withUser: false },
  ])(
    'isFormWithUser_ReadsHeldAndOpen ($case)',
    ({ held: rounds, hasOpenForm, withUser }) => {
      expect(isFormWithUser(rounds, hasOpenForm)).toBe(withUser);
    },
  );
});
