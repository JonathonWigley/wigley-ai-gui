import { describe, expect, it } from 'vitest';
import type { Disposable } from '../../../contracts/disposable';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import type {
  LeadBatch,
  MailKind,
  OwedMail,
  Receipt,
  RecipientState,
  Transport,
  TransportOutcome,
} from '../contract';
import {
  createDeliveryQueue,
  type DeliveryQueue,
  NEW_PROCESS_REASON,
} from './delivery';
import { mailMessage } from './mail-store.test-support';

const ROW = 'row-m';
const TURN = 7;

// A macrotask, so every pending promise chain settles first.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface DeliverCall {
  ids: number[];
  mode: 'into-turn' | 'start-turn';
}

// A transport whose row state and deliver outcome the test sets: `ROW` is
// `state`, and `outcome` answers each deliver, taken with `TURN` by default.
function fakeTransport() {
  const fake = {
    state: 'idle' as RecipientState | null,
    outcome: async (_call: DeliverCall): Promise<TransportOutcome> => ({
      taken: true,
      turn: TURN,
    }),
    calls: [] as DeliverCall[],
    lead: null as ((rowId: string) => LeadBatch | null) | null,
    turnEnd: null as ((rowId: string, how: 'idle' | 'rested') => void) | null,
    processStart: null as ((rowId: string) => void) | null,
  };
  const transport: Transport = {
    stateOf: () => fake.state,
    deliver(_rowId, batch, mode) {
      const call = { ids: batch.map(({ message }) => message.id), mode };
      fake.calls.push(call);
      return fake.outcome(call);
    },
    addLead(read): Disposable {
      fake.lead = read;
      return { dispose: () => (fake.lead = null) };
    },
    onTurnEnd(listener): Disposable {
      fake.turnEnd = listener;
      return { dispose: () => (fake.turnEnd = null) };
    },
    onProcessStart(listener): Disposable {
      fake.processStart = listener;
      return { dispose: () => (fake.processStart = null) };
    },
  };
  return { fake, transport };
}

function owed(id: number, kind: MailKind = 'question'): OwedMail {
  return {
    message: mailMessage({ id, kind, to: [ROW] }),
    copy: false,
    forwarded: null,
  };
}

function startQueue(holds: readonly string[] = []) {
  const { fake, transport } = fakeTransport();
  const receipts: Receipt[] = [];
  const writtenHolds: (readonly string[])[] = [];
  const queue: DeliveryQueue = createDeliveryQueue({
    transport,
    store: {
      writeHolds: async (rowIds) => {
        writtenHolds.push(rowIds);
      },
    },
    holds,
    clock: { now: () => 1_000 },
    writeReceipt: (receipt) => receipts.push(receipt),
    log: () => undefined,
  });
  // Each receipt as `<message id> <state>`, with its turn or reason.
  const written = () =>
    receipts.map(
      ({ messageId, state, turn, reason }) =>
        `${messageId} ${state}${turn === null ? '' : ` ${turn}`}${reason === null ? '' : ` ${reason}`}`,
    );
  return { fake, queue, written, writtenHolds };
}

describe('createDeliveryQueue', () => {
  it.each<{
    state: RecipientState | null;
    held: boolean;
    kind: MailKind;
    calls: DeliverCall[];
    written: string[];
  }>([
    {
      state: 'in-turn',
      held: false,
      kind: 'question',
      calls: [{ ids: [1], mode: 'into-turn' }],
      written: [`1 delivered ${TURN}`],
    },
    {
      state: 'idle',
      held: false,
      kind: 'question',
      calls: [{ ids: [1], mode: 'start-turn' }],
      written: [`1 delivered ${TURN}`],
    },
    {
      state: 'resting',
      held: false,
      kind: 'question',
      calls: [{ ids: [1], mode: 'start-turn' }],
      written: [`1 delivered ${TURN}`],
    },
    {
      state: 'user-stopped',
      held: false,
      kind: 'question',
      calls: [],
      written: [],
    },
    { state: null, held: false, kind: 'question', calls: [], written: [] },
    { state: 'idle', held: true, kind: 'question', calls: [], written: [] },
    { state: 'in-turn', held: false, kind: 'note', calls: [], written: [] },
    { state: 'idle', held: false, kind: 'note', calls: [], written: [] },
    { state: 'resting', held: false, kind: 'note', calls: [], written: [] },
    {
      state: 'user-stopped',
      held: false,
      kind: 'note',
      calls: [],
      written: [],
    },
    { state: null, held: false, kind: 'note', calls: [], written: [] },
    { state: 'idle', held: true, kind: 'note', calls: [], written: [] },
  ])(
    'a $kind owed to a row $state (held $held) makes $calls.length calls',
    async ({ state, held, kind, calls, written }) => {
      const delivery = startQueue(held ? [ROW] : []);
      delivery.fake.state = state;

      delivery.queue.owe(ROW, owed(1, kind));
      await settle();

      expect(delivery.fake.calls).toEqual(calls);
      expect(delivery.written()).toEqual(written);
    },
  );

  it('starts a turn at once when an into-turn write is not taken and the row turned idle', async () => {
    const delivery = startQueue();
    delivery.fake.state = 'in-turn';
    delivery.fake.outcome = async (call) => {
      if (call.mode === 'start-turn') {
        return { taken: true, turn: TURN + 1 };
      }
      delivery.fake.state = 'idle';
      return { taken: false };
    };

    delivery.queue.owe(ROW, owed(1));
    await settle();

    expect(delivery.fake.calls).toEqual([
      { ids: [1], mode: 'into-turn' },
      { ids: [1], mode: 'start-turn' },
    ]);
    expect(delivery.written()).toEqual([`1 delivered ${TURN + 1}`]);
  });

  it('puts a returned batch ahead of the mail owed since', async () => {
    const delivery = startQueue();
    const first = deferred<TransportOutcome>();
    delivery.fake.outcome = (call) =>
      call.ids[0] === 1 && delivery.fake.calls.length === 1
        ? first.promise
        : Promise.resolve({ taken: true, turn: TURN });

    delivery.queue.owe(ROW, owed(1));
    await settle();
    delivery.queue.owe(ROW, owed(2));
    first.resolve({ taken: false });
    await settle();

    expect(delivery.fake.calls.map(({ ids }) => ids)).toEqual([[1], [1, 2]]);
    expect(delivery.written()).toEqual([
      '1 returned',
      `1 delivered ${TURN}`,
      `2 delivered ${TURN}`,
    ]);
  });

  it('calls the transport once for an idle row that does not take the batch', async () => {
    const delivery = startQueue();
    delivery.fake.outcome = async () => ({ taken: false });

    delivery.queue.owe(ROW, owed(1));
    await settle();
    await settle();

    expect(delivery.fake.calls).toHaveLength(1);
    expect(delivery.written()).toEqual(['1 returned']);
  });

  it('batches in send order what is owed during a delivery in flight', async () => {
    const delivery = startQueue();
    const first = deferred<TransportOutcome>();
    delivery.fake.outcome = () =>
      delivery.fake.calls.length === 1
        ? first.promise
        : Promise.resolve({ taken: true, turn: TURN });

    delivery.queue.owe(ROW, owed(1));
    await settle();
    delivery.queue.owe(ROW, owed(2));
    delivery.queue.owe(ROW, owed(3, 'note'));
    delivery.queue.owe(ROW, owed(4));
    await settle();
    const callsInFlight = delivery.fake.calls.length;
    first.resolve({ taken: true, turn: TURN });
    await settle();

    expect(callsInFlight).toBe(1);
    expect(delivery.fake.calls.map(({ ids }) => ids)).toEqual([[1], [2, 3, 4]]);
  });

  it.each<{ name: string; state: RecipientState | null; held: boolean }>([
    { name: 'a held row', state: null, held: true },
    { name: 'a row the app delivers to', state: 'idle', held: false },
  ])('reads nothing for $name', async ({ state, held }) => {
    const delivery = startQueue(held ? [ROW] : []);
    delivery.fake.state = state;
    delivery.queue.owe(ROW, owed(1, 'note'));
    await settle();

    expect(delivery.queue.read(ROW)).toEqual([]);
    expect(delivery.written()).toEqual([]);
  });

  it('reads the owed mail of a row with no transport, marked read', async () => {
    const delivery = startQueue();
    delivery.fake.state = null;
    delivery.queue.owe(ROW, owed(1));
    delivery.queue.owe(ROW, owed(2, 'note'));
    await settle();

    const read = delivery.queue.read(ROW);

    expect(read.map(({ message }) => message.id)).toEqual([1, 2]);
    expect(delivery.written()).toEqual(['1 read', '2 read']);
    expect(delivery.queue.read(ROW)).toEqual([]);
  });

  it('holds owed mail and delivers it in one batch at release', async () => {
    const delivery = startQueue();
    delivery.fake.state = 'user-stopped';
    delivery.queue.owe(ROW, owed(1));
    delivery.queue.owe(ROW, owed(2));
    await settle();

    delivery.queue.hold(ROW);
    const heldCount = delivery.queue.heldCount(ROW);
    delivery.fake.state = 'idle';
    delivery.queue.owe(ROW, owed(3, 'note'));
    await settle();
    const callsWhileHeld = delivery.fake.calls.length;
    const waiting = await delivery.queue.release(ROW);
    await settle();

    expect(heldCount).toBe(2);
    expect(callsWhileHeld).toBe(0);
    expect(waiting).toBe(3);
    expect(delivery.queue.heldCount(ROW)).toBeNull();
    expect(delivery.writtenHolds).toEqual([[ROW], []]);
    expect(delivery.fake.calls).toEqual([
      { ids: [1, 2, 3], mode: 'start-turn' },
    ]);
    expect(delivery.written()).toEqual([
      '1 held',
      '2 held',
      `1 delivered ${TURN}`,
      `2 delivered ${TURN}`,
      `3 delivered ${TURN}`,
    ]);
  });

  it('resolves release null for a row not held', async () => {
    const { queue } = startQueue();

    expect(await queue.release(ROW)).toBeNull();
  });

  it('starts nothing at a rested turn end and delivers at an idle one', async () => {
    const delivery = startQueue();
    delivery.fake.state = 'in-turn';
    delivery.fake.outcome = async (call) =>
      call.mode === 'into-turn'
        ? { taken: false }
        : { taken: true, turn: TURN };
    delivery.queue.owe(ROW, owed(1));
    await settle();

    delivery.fake.state = 'resting';
    delivery.fake.turnEnd?.(ROW, 'rested');
    await settle();
    const callsAfterRested = delivery.fake.calls.length;
    delivery.fake.state = 'idle';
    delivery.fake.turnEnd?.(ROW, 'idle');
    await settle();

    expect(callsAfterRested).toBe(1);
    expect(delivery.fake.calls.map(({ mode }) => mode)).toEqual([
      'into-turn',
      'start-turn',
    ]);
  });

  it('leads the next turn-starting write with next-turn mail', async () => {
    const delivery = startQueue();
    delivery.queue.owe(ROW, owed(1, 'note'));
    await settle();

    const lead = delivery.fake.lead?.(ROW) ?? null;
    const secondRead = delivery.fake.lead?.(ROW) ?? null;
    lead?.taken(TURN);

    expect(delivery.fake.calls).toEqual([]);
    expect(lead?.mail.map(({ message }) => message.id)).toEqual([1]);
    expect(secondRead).toBeNull();
    expect(delivery.written()).toEqual([`1 delivered ${TURN}`]);
    expect(delivery.fake.lead?.(ROW) ?? null).toBeNull();
  });

  it('puts a returned lead back ahead of the mail owed since', async () => {
    const delivery = startQueue();
    delivery.queue.owe(ROW, owed(1, 'note'));
    await settle();

    const first = delivery.fake.lead?.(ROW) ?? null;
    delivery.queue.owe(ROW, owed(2, 'note'));
    first?.returned();
    const second = delivery.fake.lead?.(ROW) ?? null;

    expect(second?.mail.map(({ message }) => message.id)).toEqual([1, 2]);
    expect(delivery.written()).toEqual(['1 returned']);
  });

  // Breaks if role or link notes reach a new process, whose instructions carry them, whatever started it, or are
  // dropped at a write into a running one or from the lead a starting write carries. `started` fires the transport's
  // process start before or after the lead is read.
  it.each<{
    name: string;
    state: RecipientState;
    via: 'lead' | 'interrupt';
    started?: 'before-lead' | 'after-lead';
    carried: number[];
    written: string[];
  }>([
    {
      name: 'a process start no mailbox write made',
      state: 'idle',
      via: 'lead',
      started: 'before-lead',
      carried: [3],
      written: [
        `1 dropped ${NEW_PROCESS_REASON}`,
        `2 dropped ${NEW_PROCESS_REASON}`,
      ],
    },
    {
      name: 'a process start under the lead it carries',
      state: 'idle',
      via: 'lead',
      started: 'after-lead',
      carried: [1, 2, 3],
      written: [],
    },
    {
      name: 'a lead starting a resting row',
      state: 'resting',
      via: 'lead',
      carried: [3],
      written: [
        `1 dropped ${NEW_PROCESS_REASON}`,
        `2 dropped ${NEW_PROCESS_REASON}`,
      ],
    },
    {
      name: 'a lead into an idle row',
      state: 'idle',
      via: 'lead',
      carried: [1, 2, 3],
      written: [],
    },
    {
      name: 'an interrupt starting a resting row',
      state: 'resting',
      via: 'interrupt',
      carried: [3, 4],
      written: [
        `1 dropped ${NEW_PROCESS_REASON}`,
        `2 dropped ${NEW_PROCESS_REASON}`,
        `3 delivered ${TURN}`,
        `4 delivered ${TURN}`,
      ],
    },
    {
      name: 'an interrupt into an idle row',
      state: 'idle',
      via: 'interrupt',
      carried: [1, 2, 3, 4],
      written: [1, 2, 3, 4].map((id) => `${id} delivered ${TURN}`),
    },
  ])(
    'drops role and link notes only at $name',
    async ({ state, via, started, carried, written }) => {
      const delivery = startQueue();
      delivery.fake.state = state;
      const kinds: MailKind[] = ['role-changed', 'link-changed', 'note'];
      if (via === 'interrupt') {
        kinds.push('question');
      }

      kinds.forEach((kind, index) =>
        delivery.queue.owe(ROW, owed(index + 1, kind)),
      );
      await settle();
      if (started === 'before-lead') {
        delivery.fake.processStart?.(ROW);
      }
      const lead = via === 'lead' ? (delivery.fake.lead?.(ROW) ?? null) : null;
      if (started === 'after-lead') {
        delivery.fake.processStart?.(ROW);
      }
      const carriedIds =
        via === 'lead'
          ? lead?.mail.map(({ message }) => message.id)
          : delivery.fake.calls.flatMap(({ ids }) => ids);

      expect(carriedIds).toEqual(carried);
      expect(delivery.written()).toEqual(written);
    },
  );

  it('writes dropped for a batch in flight when the row ends', async () => {
    const delivery = startQueue();
    const outcome = deferred<TransportOutcome>();
    delivery.fake.outcome = () => outcome.promise;
    delivery.queue.owe(ROW, owed(1));
    await settle();

    delivery.queue.drop(ROW, 'closed');
    outcome.resolve({ taken: false });
    await settle();

    expect(delivery.written()).toEqual(['1 dropped closed']);
  });

  it('drops owed mail and ends the hold when the row ends', async () => {
    const delivery = startQueue([ROW]);
    delivery.queue.owe(ROW, owed(1));
    await settle();

    delivery.queue.drop(ROW, 'closed');

    expect(delivery.written()).toEqual(['1 dropped closed']);
    expect(delivery.queue.heldCount(ROW)).toBeNull();
    expect(delivery.writtenHolds).toEqual([[]]);
  });
});
