import { describe, expect, it } from 'vitest';
import type { HeldRound } from '../../forms/contract';
import type { CardMove } from '../contract';
import { type BoardEvent, cardMovesOf, isFormWithUser } from './card-moves';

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
    moves: CardMove[];
  }>([
    {
      case: 'a first turn starts each card',
      event: { kind: 'turnStarted' },
      cards: [A, B],
      moves: [
        { card: A, kind: 'start' },
        { card: B, kind: 'start' },
      ],
    },
    {
      case: 'a held stage waits on review',
      event: { kind: 'stageHeld' },
      cards: [A],
      moves: [
        { card: A, kind: 'waits', waits: { kind: 'review', text: null } },
      ],
    },
    {
      case: 'a released stage clears review',
      event: { kind: 'stageReleased' },
      cards: [A],
      moves: [{ card: A, kind: 'waits', waits: null, clears: 'review' }],
    },
    {
      case: 'a sent-back stage clears review then starts, card by card',
      event: { kind: 'sentBack' },
      cards: [A, B],
      moves: [
        { card: A, kind: 'waits', waits: null, clears: 'review' },
        { card: A, kind: 'start' },
        { card: B, kind: 'waits', waits: null, clears: 'review' },
        { card: B, kind: 'start' },
      ],
    },
    {
      case: 'a form with the user waits on an answer',
      event: { kind: 'formWithUser', open: true },
      cards: [A],
      moves: [
        { card: A, kind: 'waits', waits: { kind: 'answer', text: null } },
      ],
    },
    {
      case: 'a form gone from the user clears answer',
      event: { kind: 'formWithUser', open: false },
      cards: [A],
      moves: [{ card: A, kind: 'waits', waits: null, clears: 'answer' }],
    },
    {
      case: 'a pushed result with an install closes each card and installs nothing',
      event: {
        kind: 'result',
        text: 'Done; You need to: install Auri 1.79.0',
        pushed: true,
        installNeeded: true,
      },
      cards: [A, B],
      moves: [
        {
          card: A,
          kind: 'close',
          evidence: 'Done; You need to: install Auri 1.79.0',
        },
        {
          card: B,
          kind: 'close',
          evidence: 'Done; You need to: install Auri 1.79.0',
        },
      ],
    },
    {
      case: 'a result not all pushed leaves the cards in progress',
      event: {
        kind: 'result',
        text: 'Done',
        pushed: false,
        installNeeded: false,
      },
      cards: [A, B],
      moves: [],
    },
    {
      case: 'a worker close moves nothing',
      event: { kind: 'closed' },
      cards: [A, B],
      moves: [],
    },
    {
      case: 'no cards move nothing',
      event: { kind: 'turnStarted' },
      cards: [],
      moves: [],
    },
  ])('cardMovesOf_MapsEachEvent ($case)', ({ event, cards, moves }) => {
    expect(cardMovesOf(event, cards)).toEqual(moves);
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
