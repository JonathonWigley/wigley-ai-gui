import { describe, expect, it } from 'vitest';
import type { Timers } from '../../../contracts/ambient';
import type {
  MailKind,
  MailMessage,
  MessageSuffix,
} from '../../mailbox/contract';
import type { Initiative, ManagersState } from '../contract';
import { initiativeOf } from '../contract.test-support';
import {
  type CardsRead,
  createResultHold,
  FOLLOW_UPS_WAIT_MS,
  RESULT_HOLD_CAP_MS,
  staleCards,
  unstartedFollowUps,
} from './result-hold';
import { stopBlock } from './stop-reports';

const flush = () => new Promise<void>((settle) => setImmediate(settle));

const REPORT_BLOCK = stopBlock({
  factLines: ['Checks: tests passed 14:02.'],
  flagged: false,
});

const NO_FOLLOW_UPS = 'Follow-ups not started: none';

const NO_STALE_CARDS = 'Stale cards: none';

// The time every card's `updated` defaults to, and the fixture's `now`.
const NOW = Date.parse('2026-12-16T09:00:00Z');

const HOUR_MS = 3_600_000;

// The ISO time `ms` before `NOW`.
function before(ms: number): string {
  return new Date(NOW - ms).toISOString();
}

// The suffix the manager `row-m` gets under a released result: `block`, then `followUps`, then `stale` unless null.
function managerSuffix(
  block: string,
  followUps = NO_FOLLOW_UPS,
  stale: string | null = NO_STALE_CARDS,
): MessageSuffix {
  const blocks = [block, followUps, ...(stale === null ? [] : [stale])];
  return { rowId: 'row-m', text: blocks.join('\n\n') };
}

// Card `id` (`<ledger>/I<n>`), a new follow-up with no rank and no row, `fields` over it.
function card(id: string, fields: Partial<Initiative> = {}): Initiative {
  return initiativeOf({
    id,
    text: `Request ${id}`,
    route: 'follow-up',
    state: 'new',
    open: true,
    updated: '2026-12-16T09:00:00Z',
    ...fields,
  });
}

// A worker card quiet for `hours`, `fields` over it.
function quietCard(
  id: string,
  hours: number,
  fields: Partial<Initiative> = {},
): Initiative {
  return card(id, {
    route: 'worker',
    state: 'in progress',
    updated: before(hours * HOUR_MS),
    ...fields,
  });
}

// Cards 30 h, 10 h and 50 h quiet, then a parked one, one waiting on the user and a follow-up not started, each 50 h
// quiet.
const STALE_MIX: Initiative[] = [
  quietCard('managers/I1', 30),
  quietCard('managers/I2', 10),
  quietCard('managers/I3', 50),
  quietCard('managers/I4', 50, { state: 'parked', open: false }),
  quietCard('managers/I5', 50, {
    waits: [{ kind: 'answer', text: 'which look' }],
  }),
  card('managers/I6', { updated: before(50 * HOUR_MS) }),
];

// Message `id` of `kind` from `rowId`'s agent `agentId` to `to`.
function message(
  id: number,
  fields: {
    rowId?: string;
    agentId?: string | null;
    kind?: MailKind;
    to?: string[];
  } = {},
): MailMessage {
  return {
    id,
    from: {
      agent: {
        rowId: fields.rowId ?? 'row-w',
        agentId: fields.agentId ?? null,
        title: 'Worker',
      },
    },
    to: fields.to ?? ['row-m'],
    kind: fields.kind ?? 'result',
  } as unknown as MailMessage;
}

// Timers over a clock the test moves with `advance`, each running once its time comes.
function clockTimers() {
  let now = 0;
  let nextHandle = 1;
  const armed = new Map<number, { run: () => void; due: number }>();
  const timers: Timers = {
    set: (run, ms) => {
      armed.set(nextHandle, { run, due: now + ms });
      return nextHandle++;
    },
    clear: (handle) => {
      armed.delete(handle);
    },
  };
  const advance = (ms: number): void => {
    now += ms;
    // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
    for (const [handle, timer] of [...armed]) {
      if (timer.due <= now) {
        armed.delete(handle);
        timer.run();
      }
    }
  };
  return { timers, advance, armed };
}

// A result hold over a real state of manager `row-m` and its worker `row-w`, cards and a `staleCardHours` the test
// sets, `now` at `NOW`, and a mailbox recording each release as [id, suffix].
function holdFixture() {
  const fake = {
    state: {
      managers: { 'row-m': { answersForms: false } },
      workers: { 'row-w': 'row-m' },
      ended: {},
    } as ManagersState,
    cards: (): Promise<CardsRead> => Promise.resolve({ cards: [] }),
    staleCardHours: 24,
  };
  const released: [number, MessageSuffix | null][] = [];
  const clock = clockTimers();
  const hold = createResultHold({
    state: () => fake.state,
    mailbox: {
      releaseMessage: (id, suffix) => released.push([id, suffix]),
    },
    cards: () => fake.cards(),
    timers: clock.timers,
    now: () => NOW,
    staleCardHours: () => fake.staleCardHours,
    log: () => undefined,
  });
  return { hold, fake, released, clock };
}

// One step of a worker `row-w`: a turn start, a result taken into the hold, or a stop of a turn (null for a process
// end) with `REPORT_BLOCK` unless it names a block.
type HoldStep =
  | { started: number }
  | { take: number }
  | { stopped: number | null; block?: string };

describe('createResultHold', () => {
  // Breaks if a result is let through or released before its turn's stop, a stop releases a later turn's result or
  // misses an earlier one, a process end leaves one held, the stop block lands on any result but the last or on a
  // recipient other than the manager, the order changes, or the block is passed on other than as given.
  it.each<{
    given: string;
    steps: HoldStep[];
    released: [number, MessageSuffix | null][];
  }>([
    {
      given: 'no stop',
      steps: [{ started: 1 }, { take: 1 }],
      released: [],
    },
    {
      given: 'one result and its report',
      steps: [{ started: 1 }, { take: 1 }, { stopped: 1 }],
      released: [[1, managerSuffix(REPORT_BLOCK)]],
    },
    {
      given: 'two results across a stop the gate blocked',
      steps: [{ started: 1 }, { take: 1 }, { take: 2 }, { stopped: 1 }],
      released: [
        [1, null],
        [2, managerSuffix(REPORT_BLOCK)],
      ],
    },
    {
      given: 'a stop not reported',
      steps: [
        { started: 1 },
        { take: 1 },
        {
          stopped: 1,
          block: stopBlock({ line: 'not reported (held for review)' }),
        },
      ],
      released: [
        [
          1,
          managerSuffix(stopBlock({ line: 'not reported (held for review)' })),
        ],
      ],
    },
    {
      given: 'a stop of turn 1 with a result of turn 2 held',
      steps: [
        { started: 1 },
        { take: 1 },
        { started: 2 },
        { take: 2 },
        { stopped: 1 },
      ],
      released: [[1, managerSuffix(REPORT_BLOCK)]],
    },
    {
      given: 'the stop of turn 2 after the stop of turn 1',
      steps: [
        { started: 1 },
        { take: 1 },
        { started: 2 },
        { take: 2 },
        { stopped: 1 },
        { stopped: 2 },
      ],
      released: [
        [1, managerSuffix(REPORT_BLOCK)],
        [2, managerSuffix(REPORT_BLOCK)],
      ],
    },
    {
      given: 'the stop of turn 2 with the stop of turn 1 lost',
      steps: [
        { started: 1 },
        { take: 1 },
        { started: 2 },
        { take: 2 },
        { stopped: 2 },
      ],
      released: [
        [1, null],
        [2, managerSuffix(REPORT_BLOCK)],
      ],
    },
    {
      given: 'a process end with results of two turns held',
      steps: [
        { started: 1 },
        { take: 1 },
        { started: 2 },
        { take: 2 },
        { stopped: null, block: stopBlock({ line: 'worker-ended' }) },
      ],
      released: [
        [1, null],
        [2, managerSuffix(stopBlock({ line: 'worker-ended' }))],
      ],
    },
  ])(
    'stopped_ReleasesTheHeldResultsOfItsTurn: $given',
    async ({ steps, released: expected }) => {
      const { hold, released } = holdFixture();

      for (const step of steps) {
        if ('started' in step) {
          hold.turnStarted('row-w', step.started);
        } else if ('take' in step) {
          hold.take(message(step.take));
        } else {
          hold.stopped('row-w', step.stopped, step.block ?? REPORT_BLOCK);
        }
        await flush();
      }

      expect(released).toEqual(expected);
    },
  );

  // Breaks if the cap releases early or late, a second result of the turn moves it, it releases without its line, or
  // a stop after it releases its results again.
  it.each<{
    given: string;
    steps: (number | 'take' | 'stop')[];
    released: boolean;
  }>([
    { given: 'at 59 999 ms', steps: ['take', 59_999], released: false },
    { given: 'at 60 000 ms', steps: ['take', 60_000], released: true },
    {
      given: 'at 60 000 ms from the first of two results',
      steps: ['take', 30_000, 'take', 30_000],
      released: true,
    },
    {
      given: 'a stop after the cap released',
      steps: ['take', 60_000, 'stop'],
      released: true,
    },
  ])(
    'capReached_ReleasesWithoutTheStop: $given',
    async ({ steps, released: isReleased }) => {
      const { hold, released, clock } = holdFixture();
      let nextId = 1;

      for (const step of steps) {
        if (step === 'take') {
          hold.take(message(nextId++));
        } else if (step === 'stop') {
          await flush();
          hold.stopped('row-w', 0, REPORT_BLOCK);
        } else {
          clock.advance(step);
        }
      }
      await flush();

      const capSuffix = managerSuffix(
        'Stop of this turn: not landed after 60 s',
      );
      const ids = Array.from({ length: nextId - 1 }, (_, index) => index + 1);
      expect(released).toEqual(
        isReleased
          ? ids.map((id, index) => [
              id,
              index === ids.length - 1 ? capSuffix : null,
            ])
          : [],
      );
    },
  );

  // Breaks if the cap of turn 1 releases the result of turn 2, or the cap of turn 2 does not stay armed after it.
  it('capReached_ReleasesItsTurnAlone', async () => {
    const { hold, released, clock } = holdFixture();
    const capSuffix = managerSuffix('Stop of this turn: not landed after 60 s');

    hold.turnStarted('row-w', 1);
    hold.take(message(1));
    clock.advance(30_000);
    hold.turnStarted('row-w', 2);
    hold.take(message(2));
    clock.advance(30_000);
    await flush();
    const afterTurn1Cap = [...released];
    clock.advance(30_000);
    await flush();

    expect({ afterTurn1Cap, released }).toEqual({
      afterTurn1Cap: [[1, capSuffix]],
      released: [
        [1, capSuffix],
        [2, capSuffix],
      ],
    });
  });

  // Breaks if a release leaves its cap timer armed, so a later cap releases a later turn's result early.
  it('stopped_ClearsTheCap', async () => {
    const { hold, released, clock } = holdFixture();

    hold.take(message(1));
    hold.stopped('row-w', 0, REPORT_BLOCK);
    await flush();

    expect({ armed: clock.armed.size, released: released.length }).toEqual({
      armed: 0,
      released: 1,
    });
  });

  // Breaks if a worker closed or unlinked, or its manager closed, leaves its result held, or the line names the wrong
  // end.
  it.each<{ given: string; state: ManagersState; line: string }>([
    {
      given: 'the worker closed or unlinked',
      state: {
        managers: { 'row-m': { answersForms: false } },
        workers: {},
        ended: {},
      },
      line: 'worker closed',
    },
    {
      given: 'the manager closed',
      state: { managers: {}, workers: {}, ended: {} },
      line: 'manager closed',
    },
  ])('linksChanged_ReleasesAtOnce: $given', async ({ state, line }) => {
    const { hold, fake, released } = holdFixture();
    hold.take(message(1));

    fake.state = state;
    hold.linksChanged();
    await flush();

    expect(released).toEqual([
      [1, managerSuffix(`Stop of this turn: ${line}`)],
    ]);
  });

  // Breaks if a worker unlinked keeps the turn it last started, so a result it sends after it is linked again waits
  // on that old turn.
  it('linksChanged_ForgetsAnUnlinkedWorkersTurn', async () => {
    const { hold, fake, released } = holdFixture();
    const linked = fake.state;
    hold.turnStarted('row-w', 3);

    fake.state = {
      managers: { 'row-m': { answersForms: false } },
      workers: {},
      ended: {},
    };
    hold.linksChanged();
    fake.state = linked;
    hold.take(message(1));
    hold.stopped('row-w', 0, REPORT_BLOCK);
    await flush();

    expect(released).toEqual([[1, managerSuffix(REPORT_BLOCK)]]);
  });

  // Breaks if a link change releases a worker still linked to the manager it sent to.
  it('linksChanged_KeepsALinkedWorkersResult', async () => {
    const { hold, released } = holdFixture();
    hold.take(message(1));

    hold.linksChanged();
    await flush();

    expect(released).toEqual([]);
  });

  // Breaks if a dispose releases a held result, leaves a cap armed, or holds a result sent after it.
  it('dispose_ReleasesNothing', async () => {
    const { hold, released, clock } = holdFixture();
    hold.take(message(1));

    hold.dispose();
    clock.advance(RESULT_HOLD_CAP_MS);
    hold.stopped('row-w', 0, REPORT_BLOCK);
    await flush();

    expect({
      released,
      armed: clock.armed.size,
      takesAfter: hold.take(message(2)),
    }).toEqual({ released: [], armed: 0, takesAfter: false });
  });

  // Breaks if the hold takes anything but a real linked worker's main-agent result to its own manager.
  it.each<{ given: string; message: MailMessage }>([
    {
      given: 'a session with no manager',
      message: message(1, { rowId: 'row-x' }),
    },
    { given: "a worker's subagent", message: message(1, { agentId: 'sub-1' }) },
    { given: 'a blocker', message: message(1, { kind: 'blocker' }) },
    {
      given: 'a result to another session',
      message: message(1, { to: ['row-n'] }),
    },
  ])('take_PassesOver: $given', ({ message: sent }) => {
    const { hold } = holdFixture();

    expect(hold.take(sent)).toBe(false);
  });

  // Breaks if the follow-ups block lists more than ten, misses the count of the rest, keeps a title's line breaks,
  // leaves a long name uncut, says none for a ledger not read, or a failed or stalled read strands the result; or if
  // the stale cards block lists a card it skips, misorders them, says none for a read that failed, or shows with the
  // setting at 0.
  it.each<{
    given: string;
    cards: () => Promise<CardsRead>;
    // How long the test waits after the stop.
    waits?: number;
    hours?: number;
    block: string;
    // The stale cards block, `NO_STALE_CARDS` when missing, null for none.
    stale?: string | null;
  }>([
    {
      given: 'more than ten follow-ups',
      cards: async () => ({
        cards: Array.from({ length: 12 }, (_, index) =>
          card(`managers/I${index + 1}`, { rank: index + 1 }),
        ),
      }),
      block: [
        'Follow-ups not started:',
        ...Array.from(
          { length: 10 },
          (_, index) =>
            `- managers/I${index + 1} · rank ${index + 1} · Request managers/I${index + 1}`,
        ),
        '- and 2 more',
      ].join('\n'),
    },
    {
      given: 'a title on two lines and a long request',
      cards: async () => ({
        cards: [
          card('managers/I1', { rank: 1, title: 'Fix\n  the   dock' }),
          card('managers/I2', { text: 'x'.repeat(130) }),
        ],
      }),
      block: [
        'Follow-ups not started:',
        '- managers/I1 · rank 1 · Fix the dock',
        `- managers/I2 · unranked · ${'x'.repeat(119)}…`,
      ].join('\n'),
    },
    {
      given: 'a ledger listed but not read',
      cards: async () => ({ unavailable: 'managers not read' }),
      block: 'Follow-ups not started: unavailable (managers not read)',
      stale: 'Stale cards: unavailable (managers not read)',
    },
    {
      given: 'a read that fails',
      cards: () => Promise.reject(new Error('intake missing')),
      block: 'Follow-ups not started: unavailable (intake missing)',
      stale: 'Stale cards: unavailable (intake missing)',
    },
    {
      given: 'a read past the wait',
      cards: () => new Promise<CardsRead>(() => undefined),
      waits: FOLLOW_UPS_WAIT_MS,
      block: 'Follow-ups not started: unavailable (timed out)',
      stale: 'Stale cards: unavailable (timed out)',
    },
    {
      given:
        'cards 30 h, 10 h and 50 h quiet, one parked, one waiting, one follow-up not started',
      cards: async () => ({ cards: STALE_MIX }),
      block: [
        'Follow-ups not started:',
        '- managers/I6 · unranked · Request managers/I6',
      ].join('\n'),
      stale: [
        'Stale cards:',
        '- managers/I3 · in progress · 50 h since its last event · Request managers/I3',
        '- managers/I1 · in progress · 30 h since its last event · Request managers/I1',
      ].join('\n'),
    },
    {
      given: 'the same cards with the setting at 0',
      cards: async () => ({ cards: STALE_MIX }),
      hours: 0,
      block: [
        'Follow-ups not started:',
        '- managers/I6 · unranked · Request managers/I6',
      ].join('\n'),
      stale: null,
    },
    {
      given: 'a failed read with the setting at 0',
      cards: () => Promise.reject(new Error('intake missing')),
      hours: 0,
      block: 'Follow-ups not started: unavailable (intake missing)',
      stale: null,
    },
  ])(
    'stopped_AddsTheCardBlocks: $given',
    async ({ cards, waits, hours, block, stale }) => {
      const { hold, fake, released, clock } = holdFixture();
      fake.cards = cards;
      fake.staleCardHours = hours ?? 24;
      hold.take(message(1));

      hold.stopped('row-w', 0, REPORT_BLOCK);
      await flush();
      clock.advance(waits ?? 0);
      await flush();

      expect(released).toEqual([
        [1, managerSuffix(REPORT_BLOCK, block, stale)],
      ]);
    },
  );
});

describe('staleCards', () => {
  // Breaks if a card any skip rule names is listed, a quiet card is missed, the hour boundary is off by one, a setting
  // of 0 or below lists anything, or the order is not oldest `updated` first, then id number.
  it.each<{
    given: string;
    cards: Initiative[];
    hours?: number;
    listed: string[];
  }>([
    {
      given: 'a card 30 h quiet',
      cards: [quietCard('managers/I1', 30)],
      listed: ['managers/I1'],
    },
    {
      given: 'a card a worker holds',
      cards: [quietCard('managers/I1', 30, { rows: ['row-w'] })],
      listed: ['managers/I1'],
    },
    {
      given: 'parked',
      cards: [quietCard('managers/I1', 30, { state: 'parked' })],
      listed: [],
    },
    {
      given: 'captured',
      cards: [quietCard('managers/I1', 30, { state: 'captured' })],
      listed: [],
    },
    {
      given: 'waiting on the user',
      cards: [
        quietCard('managers/I1', 30, {
          waits: [{ kind: 'review', text: null }],
        }),
      ],
      listed: [],
    },
    {
      given: 'a when set, its due come',
      cards: [
        quietCard('managers/I1', 30, {
          when: 'after the build',
          due: before(HOUR_MS),
        }),
      ],
      listed: [],
    },
    {
      given: 'a due come',
      cards: [quietCard('managers/I1', 30, { due: before(0) })],
      listed: ['managers/I1'],
    },
    {
      given: 'a due ahead',
      cards: [quietCard('managers/I1', 30, { due: before(-HOUR_MS) })],
      listed: [],
    },
    {
      given: 'a due that does not parse',
      cards: [quietCard('managers/I1', 30, { due: 'soon' })],
      listed: [],
    },
    {
      given: 'an updated that does not parse',
      cards: [quietCard('managers/I1', 30, { updated: 'yesterday' })],
      listed: [],
    },
    {
      given: 'a follow-up not started',
      cards: [
        quietCard('managers/I1', 30, { route: 'follow-up', state: 'new' }),
      ],
      listed: [],
    },
    {
      given: 'a started follow-up',
      cards: [
        quietCard('managers/I1', 30, {
          route: 'follow-up',
          state: 'routed',
          rows: ['row-w'],
        }),
      ],
      listed: ['managers/I1'],
    },
    {
      given: 'an ask card, a ranked follow-up',
      cards: [
        quietCard('managers/I1', 30, {
          route: 'follow-up',
          state: 'routed',
          rank: 1,
          ask: { kind: 'install', target: 'Auri 1.2.3' },
        }),
      ],
      listed: [],
    },
    {
      given: 'closed',
      cards: [quietCard('managers/I1', 30, { state: 'done', open: false })],
      listed: [],
    },
    {
      given: 'exactly 24 h quiet',
      cards: [quietCard('managers/I1', 24)],
      listed: ['managers/I1'],
    },
    {
      given: '23 h 59 min quiet',
      cards: [
        card('managers/I1', {
          route: 'worker',
          updated: before(24 * HOUR_MS - 60_000),
        }),
      ],
      listed: [],
    },
    {
      given: 'hours 0',
      cards: [quietCard('managers/I1', 30)],
      hours: 0,
      listed: [],
    },
    {
      given: 'hours negative',
      cards: [quietCard('managers/I1', 30)],
      hours: -1,
      listed: [],
    },
    {
      given: 'oldest first, then id number',
      cards: [
        quietCard('managers/I5', 30),
        quietCard('managers/I9', 50),
        quietCard('harness/I1', 30),
        quietCard('managers/I2', 50),
      ],
      listed: ['managers/I2', 'managers/I9', 'harness/I1', 'managers/I5'],
    },
  ])('staleCards_FiltersAndOrders: $given', ({ cards, hours, listed }) => {
    expect(staleCards(cards, NOW, hours ?? 24).map(({ id }) => id)).toEqual(
      listed,
    );
  });
});

describe('unstartedFollowUps', () => {
  // Breaks if a started, parked or worker-route card, or one that waits on the user, is listed, or the order is not
  // rank, unranked last, then id number, then the ledgers' root-first order.
  it.each<{ given: string; cards: Initiative[]; listed: string[] }>([
    {
      given: 'cards of every kind',
      cards: [
        card('managers/I3', { state: 'routed', rank: 2 }),
        card('managers/I5'),
        card('managers/I7', { state: 'routed', rank: 1, rows: ['row-w'] }),
        card('managers/I8', { state: 'parked', rank: 1 }),
        card('managers/I9', { state: 'routed', route: 'worker' }),
        card('managers/I10', {
          state: 'routed',
          rank: 1,
          ask: { kind: 'install', target: 'Auri 1.2.3' },
        }),
        card('managers/I11', {
          state: 'routed',
          rank: 1,
          waits: [{ kind: 'install', text: 'Auri 1.2.3' }],
        }),
        card('managers/I12', {
          rank: 1,
          waits: [{ kind: 'answer', text: null }],
        }),
      ],
      listed: ['managers/I3', 'managers/I5'],
    },
    {
      given: 'two ledgers, the same rank and the same id number',
      cards: [
        card('managers/I4', { rank: 1 }),
        card('managers/I2'),
        card('harness/I4', { rank: 1 }),
        card('harness/I1', { rank: 1 }),
      ],
      listed: ['harness/I1', 'managers/I4', 'harness/I4', 'managers/I2'],
    },
  ])('unstartedFollowUps_FiltersAndOrders: $given', ({ cards, listed }) => {
    expect(unstartedFollowUps(cards).map(({ id }) => id)).toEqual(listed);
  });
});
