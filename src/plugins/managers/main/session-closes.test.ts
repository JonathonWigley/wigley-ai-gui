import { describe, expect, it } from 'vitest';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { createSerialQueue } from '../../../shared/serial-queue';
import type { EventData } from '../../mailbox/contract';
import type { CardId, Initiative } from '../contract';
import { initiativeOf } from '../contract.test-support';
import { createSessionCloses } from './session-closes';

const FIRST = 'd/I1';
const SECOND = 'd/I2';
const UNREAD = 'unread/I1';

const flush = () => new Promise<void>((settle) => setImmediate(settle));

const workedOn = (id: CardId) => initiativeOf({ id, state: 'in progress' });

function setUp(
  options: {
    held?: Record<string, readonly CardId[]>;
    kept?: Record<string, readonly CardId[]>;
    shown?: readonly Initiative[];
    holdsReads?: boolean;
  } = {},
) {
  const held = new Map(Object.entries(options.held ?? {}));
  const kept = new Map(Object.entries(options.kept ?? {}));
  const shown = options.shown ?? [workedOn(FIRST), workedOn(SECOND)];
  const openRows = new Set(['w', 'n']);
  const managers = new Set<string>();
  const stopped: (readonly CardId[])[] = [];
  const linked: [string, readonly CardId[]][] = [];
  const reads = deferred<void>();
  if (options.holdsReads !== true) {
    reads.resolve();
  }
  const changes = createSerialQueue();
  const closes = createSessionCloses({
    sync: {
      isLedgerHeld: (card) => card === UNREAD,
      cardsOf: (row) => held.get(row) ?? [],
      rowsOf: (card) =>
        [...held]
          .filter(([, cards]) => cards.includes(card))
          .map(([row]) => row),
      forget: (row, ending) => {
        const cards = held.get(row) ?? [];
        held.delete(row);
        const session = ending?.session ?? null;
        if (session !== null && cards.length > 0) {
          kept.set(session, cards);
        }
      },
      takeKept: (session) => {
        const cards = kept.get(session) ?? [];
        kept.delete(session);
        return cards;
      },
    },
    mailbox: {
      messagesOf: async () => [],
      send: async ({ data }) => {
        const event = data as Extract<EventData, { kind: 'cards-stopped' }>;
        stopped.push(event.cards.map(({ id }) => id));
        return {
          ok: true,
          id: stopped.length,
          receipts: Promise.resolve([]),
        };
      },
    },
    isOpenRow: (row) => openRows.has(row),
    isManager: (row) => managers.has(row),
    titleOf: (row) => row,
    flowOf: () => undefined,
    declaredWorkflowOf: () => undefined,
    managerOfWorker: () => null,
    managerOfCard: () => 'm',
    shownCard: (card) => shown.find(({ id }) => id === card) ?? null,
    refreshCardsOf: () => reads.promise,
    linkResumed: (row, cards) => {
      linked.push([row, cards]);
    },
    firstListShown: Promise.resolve(),
    queued: (change) => changes.run(async () => change()),
    now: () => 0,
    timers: fakeTimers().timers,
    log: () => undefined,
  });
  closes.seen('w', 'Fix login', 'host-w');
  return {
    closes,
    stopped,
    linked,
    kept,
    managers,
    close: (row: string) => {
      openRows.delete(row);
      closes.closed(row);
    },
    endReads: async () => {
      reads.resolve();
      await flush();
    },
  };
}

type SetUp = ReturnType<typeof setUp>;

describe('createSessionCloses', () => {
  it.each<{
    given: string;
    act(world: SetUp): Promise<void>;
    stopped: (readonly CardId[])[];
  }>([
    {
      given: 'a result still closing one card',
      act: async ({ closes, close }) => {
        void closes.whileResultCloses('w', (willClose) => {
          willClose([FIRST]);
          return new Promise(() => undefined);
        });
        close('w');
      },
      stopped: [[SECOND]],
    },
    {
      given: 'a result that names its card after the close',
      act: async ({ closes, close }) => {
        const facts = deferred<void>();
        void closes.whileResultCloses('w', async (willClose) => {
          await facts.promise;
          willClose([FIRST]);
        });
        close('w');
        await flush();
        facts.resolve();
      },
      stopped: [[SECOND]],
    },
    {
      given: 'a card reopened after its result closed it',
      act: async ({ closes, close }) => {
        await closes.whileResultCloses('w', async (willClose) =>
          willClose([FIRST]),
        );
        close('w');
      },
      stopped: [[FIRST, SECOND]],
    },
    {
      given: 'a result that closes none',
      act: async ({ closes, close }) => {
        const facts = deferred<void>();
        void closes.whileResultCloses('w', () => facts.promise);
        close('w');
        await flush();
        facts.resolve();
      },
      stopped: [[FIRST, SECOND]],
    },
    {
      given: 'a result whose closing throws',
      act: async ({ closes, close }) => {
        const facts = deferred<void>();
        const result = closes.whileResultCloses('w', () => facts.promise);
        close('w');
        await flush();
        facts.reject(new Error('git broke'));
        await expect(result).rejects.toThrow('git broke');
      },
      stopped: [[FIRST, SECOND]],
    },
    {
      given: "another worker's result closing one card",
      act: async ({ closes, close }) => {
        void closes.whileResultCloses('n', (willClose) => {
          willClose([FIRST]);
          return new Promise(() => undefined);
        });
        close('w');
      },
      stopped: [[FIRST, SECOND]],
    },
  ])('closed_LeavesOutTheCardsAResultCloses: $given', async (row) => {
    const world = setUp({ held: { w: [FIRST, SECOND] } });

    await row.act(world);
    await flush();

    expect({
      stopped: world.stopped,
      kept: Object.fromEntries(world.kept),
    }).toEqual({ stopped: row.stopped, kept: { 'host-w': [FIRST, SECOND] } });
  });

  it.each<{
    given: string;
    during?(world: SetUp): void;
    linked: [string, readonly CardId[]][];
    kept: Record<string, readonly CardId[]>;
  }>([
    {
      given: 'the reopened session staying open',
      linked: [['n', [FIRST]]],
      kept: {},
    },
    {
      given: 'the reopened session closing first',
      during: ({ close }) => close('n'),
      linked: [],
      kept: { 'host-w': [FIRST] },
    },
    {
      given: 'the reopened row made a manager',
      during: ({ managers }) => managers.add('n'),
      linked: [],
      kept: { 'host-w': [FIRST] },
    },
  ])('resumed_WhileItsCloseReads_GetsItsCardsBack: $given', async (row) => {
    const world = setUp({ held: { w: [FIRST] }, holdsReads: true });
    world.close('w');
    world.closes.resumed('n', 'host-w');
    await flush();
    const linkedWhileReading = [...world.linked];

    row.during?.(world);
    await world.endReads();

    expect({
      linkedWhileReading,
      linked: world.linked,
      kept: Object.fromEntries(world.kept),
    }).toEqual({ linkedWhileReading: [], linked: row.linked, kept: row.kept });
  });

  it('resumed_KeepsTheCardsOfALedgerNotRead', async () => {
    const world = setUp({
      kept: { 'host-w': [FIRST, SECOND, UNREAD, 'd/I3'] },
      shown: [workedOn(FIRST), initiativeOf({ id: SECOND, state: 'done' })],
    });

    world.closes.resumed('n', 'host-w');
    await flush();

    expect(world.linked).toEqual([['n', [FIRST, UNREAD]]]);
  });
});
