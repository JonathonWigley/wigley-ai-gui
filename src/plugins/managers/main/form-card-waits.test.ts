import { describe, expect, it } from 'vitest';
import type { RoundCards } from '../../forms/contract';
import type { CardId, HeldWaits } from '../contract';
import type { WaitsSource } from './card-wants';
import { createFormCardWaits } from './form-card-waits';

const M1 = 'row-m1';
const M2 = 'row-m2';
const WORKER = 'row-w';
const I29 = 'managers/I29';
const I30 = 'managers/I30';

function round(roundId: string, heading: string, cards: CardId[]): RoundCards {
  return { roundId, heading, cards };
}

type Held = [WaitsSource, CardId, HeldWaits];

// Form card waits over a CardWants fake holding each source's wants, starting from `held`, with M1 and M2 managers
// until `untag`.
function setup(held: Held[] = []) {
  const wants = new Map<string, Held>(
    held.map((each) => [`${each[0]} ${each[1]}`, each]),
  );
  const managers = new Set([M1, M2]);
  const waits = createFormCardWaits({
    isManager: (rowId) => managers.has(rowId),
    wants: {
      setWaits: (source, card, want) => {
        if (want === null) {
          wants.delete(`${source} ${card}`);
        } else {
          wants.set(`${source} ${card}`, [source, card, want]);
        }
      },
      cardsWaitedBy: (source) =>
        [...wants.values()]
          .filter(([each]) => each === source)
          .map(([, card]) => card),
    },
  });
  return {
    waits,
    // Each source's wants, as `source card` → `kind text`.
    wanted: () =>
      Object.fromEntries(
        [...wants].map(([key, [, , want]]) => [
          key,
          `${want.kind} ${want.text}`,
        ]),
      ),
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

describe('createFormCardWaits', () => {
  // Breaks if a closed form's card keeps its want, a heading change is not carried, a card another manager's form
  // still names is ended, the second round's heading is not taken when the first closes, a worker's rounds count, or
  // an untagged manager's forms closing leave its cards wanted.
  it.each<{
    case: string;
    before: Step[];
    now: Step;
    wanted: Record<string, string>;
  }>([
    {
      case: 'a form opens',
      before: [],
      now: { changed: M1, rounds: [round('r1', 'Pick the dock', [I29])] },
      wanted: { [`managerForm ${I29}`]: 'answer Pick the dock' },
    },
    {
      case: 'its heading changes',
      before: [{ changed: M1, rounds: [round('r1', 'A', [I29])] }],
      now: { changed: M1, rounds: [round('r1', 'B', [I29])] },
      wanted: { [`managerForm ${I29}`]: 'answer B' },
    },
    {
      case: 'it closes',
      before: [{ changed: M1, rounds: [round('r1', 'A', [I29])] }],
      now: { changed: M1, rounds: [] },
      wanted: {},
    },
    {
      case: "another manager row's form still names it",
      before: [
        { changed: M1, rounds: [round('r1', 'A', [I29])] },
        { changed: M2, rounds: [round('r2', 'B', [I29])] },
      ],
      now: { changed: M1, rounds: [] },
      wanted: { [`managerForm ${I29}`]: 'answer B' },
    },
    {
      case: 'the first round naming it closes while a second names it',
      before: [
        {
          changed: M1,
          rounds: [round('r1', 'A', [I29]), round('r2', 'B', [I29, I30])],
        },
      ],
      now: { changed: M1, rounds: [round('r2', 'B', [I29, I30])] },
      wanted: {
        [`managerForm ${I29}`]: 'answer B',
        [`managerForm ${I30}`]: 'answer B',
      },
    },
    {
      case: 'not a manager',
      before: [],
      now: { changed: WORKER, rounds: [round('r1', 'A', [I29])] },
      wanted: {},
    },
    {
      case: "an untagged manager row's forms close",
      before: [
        { changed: M1, rounds: [round('r1', 'A', [I29])] },
        { untag: M1 },
      ],
      now: { changed: M1, rounds: [] },
      wanted: {},
    },
    {
      case: 'an untagged manager row opens a form',
      before: [{ untag: M1 }],
      now: { changed: M1, rounds: [round('r1', 'A', [I29])] },
      wanted: {},
    },
  ])('changed_SetsAndClearsAnswerWaits ($case)', ({ before, now, wanted }) => {
    const { run, wanted: wantedNow } = setup();
    for (const step of before) {
      run(step);
    }

    run(now);

    expect(wantedNow()).toEqual(wanted);
  });

  // Breaks if `forget` leaves the row's cards wanted, or ends the want of a card another row's round still names.
  it('forget_EndsWantsNoOtherRoundHolds', () => {
    const { run, wanted } = setup();
    run({ changed: M1, rounds: [round('r1', 'A', [I29, I30])] });
    run({ changed: M2, rounds: [round('r2', 'B', [I30])] });

    run({ forget: M1 });

    expect(wanted()).toEqual({ [`managerForm ${I30}`]: 'answer B' });
  });

  // Breaks if a want left from before the start stays with no round behind it, a manager's open round is not wanted,
  // a worker's round counts, or another source's want is ended.
  it.each<{
    case: string;
    held: Held[];
    rounds: [string, RoundCards[]][];
    wanted: Record<string, string>;
  }>([
    {
      case: 'a leftover want no round names',
      held: [['managerForm', I29, { kind: 'answer', text: 'A' }]],
      rounds: [],
      wanted: {},
    },
    {
      case: "a manager's open round",
      held: [['managerForm', I29, { kind: 'answer', text: 'A' }]],
      rounds: [[M1, [round('r1', 'B', [I29, I30])]]],
      wanted: {
        [`managerForm ${I29}`]: 'answer B',
        [`managerForm ${I30}`]: 'answer B',
      },
    },
    {
      case: "a worker's round",
      held: [['managerForm', I29, { kind: 'answer', text: 'A' }]],
      rounds: [[WORKER, [round('r1', 'A', [I29])]]],
      wanted: {},
    },
    {
      case: "another source's want",
      held: [['workerForm', I29, { kind: 'answer', text: null }]],
      rounds: [],
      wanted: { [`workerForm ${I29}`]: 'answer null' },
    },
  ])('reconcile_EndsWantsNoRoundHolds ($case)', ({ held, rounds, wanted }) => {
    const { waits, wanted: wantedNow } = setup(held);

    waits.reconcile(new Map(rounds));

    expect(wantedNow()).toEqual(wanted);
  });
});
