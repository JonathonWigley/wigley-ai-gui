import { describe, expect, it } from 'vitest';
import type { RoundCards } from '../../forms/contract';
import type {
  CardId,
  CardMove,
  Initiative,
  InitiativeWaits,
} from '../contract';
import { createFormCardWaits } from './form-card-waits';

const M1 = 'row-m1';
const M2 = 'row-m2';
const WORKER = 'row-w';
const I29 = 'managers/I29';
const I30 = 'managers/I30';

const flush = () => new Promise<void>((settle) => setImmediate(settle));

function card(id: CardId, waits: InitiativeWaits | null): Initiative {
  return {
    id,
    text: 'fix the dock',
    title: null,
    state: 'in progress',
    open: true,
    owner: null,
    waits,
    updated: '2026-12-14T10:00:00.000Z',
    rows: [],
    until: null,
    origin: null,
    closed: null,
    unrouted: false,
  };
}

function round(roundId: string, heading: string, cards: CardId[]): RoundCards {
  return { roundId, heading, cards };
}

// Form card waits over a board fake that lays each applied waits move over the cards, as the watch would read them
// back, with M1 and M2 managers until `untag`; `rejects` makes the next `apply` reject once.
function setup(cards: Initiative[] = []) {
  const board = new Map(cards.map((each) => [each.id, each]));
  const managers = new Set([M1, M2]);
  const calls: CardMove[][] = [];
  const logs: string[] = [];
  let rejects = false;
  const waits = createFormCardWaits({
    isManager: (rowId) => managers.has(rowId),
    initiative: (id) => board.get(id),
    board: {
      apply: async (moves) => {
        calls.push([...moves]);
        if (rejects) {
          rejects = false;
          throw new Error('intake failed');
        }
        for (const move of moves) {
          if (move.kind === 'waits') {
            board.set(move.card, card(move.card, move.waits));
          }
        }
      },
    },
    log: (line) => logs.push(line),
  });
  return {
    waits,
    calls,
    logs,
    rejectNext: () => {
      rejects = true;
    },
    // Runs one step: a row's rounds changed, its forget, or its manager tag dropped.
    run: (step: Step) => {
      if ('forget' in step) {
        waits.forget(step.forget);
      } else if ('untag' in step) {
        managers.delete(step.untag);
      } else {
        waits.changed(step.changed, step.rounds);
      }
    },
  };
}

type Step =
  | { changed: string; rounds: RoundCards[] }
  | { forget: string }
  | { untag: string };

const answer = (card: CardId, text: string): CardMove => ({
  card,
  kind: 'waits',
  waits: { kind: 'answer', text },
});
const clear = (card: CardId): CardMove => ({
  card,
  kind: 'waits',
  waits: null,
  clears: 'answer',
});

describe('createFormCardWaits', () => {
  // Breaks if a set repeats, a card closed forms no longer name keeps its waits, a card another manager's form still
  // names is cleared, a worker's rounds count, another kind of waits is overwritten, `forget` leaves cards waiting, or
  // an untagged manager's forms closing leave its cards waiting.
  it.each<{
    case: string;
    cards?: Initiative[];
    before: Step[];
    now: Step;
    moves: CardMove[] | null;
  }>([
    {
      case: 'a form opens',
      before: [],
      now: { changed: M1, rounds: [round('r1', 'Pick the dock', [I29])] },
      moves: [answer(I29, 'Pick the dock')],
    },
    {
      case: 'it closes',
      before: [{ changed: M1, rounds: [round('r1', 'Pick the dock', [I29])] }],
      now: { changed: M1, rounds: [] },
      moves: [clear(I29)],
    },
    {
      case: 'two forms name one card',
      before: [],
      now: {
        changed: M1,
        rounds: [round('r1', 'A', [I29]), round('r2', 'B', [I29, I30])],
      },
      moves: [answer(I29, 'A'), answer(I30, 'B')],
    },
    {
      case: 'one of them closes',
      before: [
        {
          changed: M1,
          rounds: [round('r1', 'A', [I29]), round('r2', 'B', [I29, I30])],
        },
      ],
      now: { changed: M1, rounds: [round('r2', 'B', [I29, I30])] },
      moves: [answer(I29, 'B')],
    },
    {
      case: 'nothing changed',
      before: [{ changed: M1, rounds: [round('r1', 'A', [I29])] }],
      now: { changed: M1, rounds: [round('r1', 'A', [I29])] },
      moves: null,
    },
    {
      case: 'not a manager',
      before: [],
      now: { changed: WORKER, rounds: [round('r1', 'A', [I29])] },
      moves: null,
    },
    {
      case: 'the card already waits review',
      cards: [card(I29, { kind: 'review', text: 'Plan ready' })],
      before: [],
      now: { changed: M1, rounds: [round('r1', 'A', [I29])] },
      moves: null,
    },
    {
      case: "another manager row's form still names it",
      before: [
        { changed: M1, rounds: [round('r1', 'A', [I29])] },
        { changed: M2, rounds: [round('r2', 'B', [I29])] },
      ],
      now: { changed: M1, rounds: [] },
      moves: [answer(I29, 'B')],
    },
    {
      case: 'forget of the row',
      before: [
        { changed: M1, rounds: [round('r1', 'A', [I29])] },
        { changed: M2, rounds: [round('r2', 'B', [I30])] },
      ],
      now: { forget: M1 },
      moves: [clear(I29)],
    },
    {
      case: "an untagged manager row's forms close",
      before: [
        { changed: M1, rounds: [round('r1', 'A', [I29])] },
        { untag: M1 },
      ],
      now: { changed: M1, rounds: [] },
      moves: [clear(I29)],
    },
    {
      case: 'an untagged manager row opens a form',
      before: [{ untag: M1 }],
      now: { changed: M1, rounds: [round('r1', 'A', [I29])] },
      moves: null,
    },
  ])(
    'changed_SetsAndClearsAnswerWaits: $case',
    async ({ cards, before, now, moves }) => {
      const { calls, run } = setup(cards);
      for (const step of before) {
        run(step);
        await flush();
      }
      calls.length = 0;

      run(now);
      await flush();

      expect(calls).toEqual(moves === null ? [] : [moves]);
    },
  );

  // Breaks if a rejected apply escapes, goes unlogged, or leaves the record behind so the same rounds apply again.
  it('changed_AFailedApplyIsLoggedAndTheRecordAdvances', async () => {
    const { waits, calls, logs, rejectNext } = setup();
    const rounds = [round('r1', 'A', [I29])];
    rejectNext();

    waits.changed(M1, rounds);
    await flush();
    waits.changed(M1, rounds);
    await flush();

    expect({ calls: calls.length, logs }).toEqual({
      calls: 1,
      logs: [
        expect.stringContaining('form card waits: moves of row-m1 failed:'),
      ],
    });
  });

  // Breaks if a restart's leftover `answer` waits on a linked card stays with no form behind it, a card a worker's form
  // with the user or a manager's open round names is cleared, a worker's round counts, another kind of waits is
  // cleared, a round's card is not set, or a card already waiting on its round is not taken as applied, so its round's
  // close leaves it waiting.
  it.each<{
    case: string;
    cards: Initiative[];
    rounds?: [string, RoundCards[]][];
    kept?: CardId[];
    moves: CardMove[] | null;
    after?: { step: Step; moves: CardMove[] };
  }>([
    {
      case: 'a leftover answer no form names',
      cards: [card(I29, { kind: 'answer', text: 'A' })],
      moves: [clear(I29)],
    },
    {
      case: "a worker's form with the user",
      cards: [card(I29, { kind: 'answer', text: null })],
      kept: [I29],
      moves: null,
    },
    {
      case: "a manager's open round, the card waiting on it",
      cards: [card(I29, { kind: 'answer', text: 'A' })],
      rounds: [[M1, [round('r1', 'A', [I29])]]],
      moves: null,
      after: { step: { changed: M1, rounds: [] }, moves: [clear(I29)] },
    },
    {
      case: "a manager's open round, the card not waiting",
      cards: [card(I29, null)],
      rounds: [[M1, [round('r1', 'A', [I29])]]],
      moves: [answer(I29, 'A')],
    },
    {
      case: "a worker's round",
      cards: [card(I29, { kind: 'answer', text: 'A' })],
      rounds: [[WORKER, [round('r1', 'A', [I29])]]],
      moves: [clear(I29)],
    },
    {
      case: 'a review waits',
      cards: [card(I29, { kind: 'review', text: 'Plan ready' })],
      moves: null,
    },
  ])(
    'reconcile_ClearsAnswerWaitsNoFormHolds: $case',
    async ({ cards, rounds = [], kept = [], moves, after }) => {
      const { waits, calls, run } = setup(cards);

      waits.reconcile(new Map(rounds), [I29], new Set(kept));
      await flush();
      const reconciled = [...calls];
      calls.length = 0;
      if (after !== undefined) {
        run(after.step);
        await flush();
      }

      expect({ reconciled, after: calls }).toEqual({
        reconciled: moves === null ? [] : [moves],
        after: after === undefined ? [] : [after.moves],
      });
    },
  );
});
