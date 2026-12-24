import { describe, expect, it } from 'vitest';
import type { Disposable } from '../../../contracts/disposable';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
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
  FIRST_RETRY_WAIT_MS,
  MAX_RETRY_WAIT_MS,
  NEW_CONVERSATION_REASON,
  NEW_PROCESS_REASON,
  SUPERSEDED_REASON,
} from './delivery';
import { mailMessage } from './mail-store.test-support';

const ROW = 'row-m';
const TURN = 7;

// A macrotask, so every pending promise chain settles first.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface DeliverCall {
  ids: number[];
}

// A transport whose row state and deliver outcome the test sets: `ROW` is
// `state`, and `outcome` answers each deliver, taken with `TURN` by default.
// `whole` holds, per deliver, the ids not flagged as in the conversation.
function fakeTransport() {
  const fake = {
    state: 'idle' as RecipientState | null,
    outcome: async (_call: DeliverCall): Promise<TransportOutcome> => ({
      taken: true,
      turn: TURN,
    }),
    calls: [] as DeliverCall[],
    whole: [] as number[][],
    lead: null as ((rowId: string) => LeadBatch | null) | null,
    turnEnd: null as ((rowId: string) => void) | null,
    processStart: null as ((rowId: string) => void) | null,
    takenLate: null as
      | ((rowId: string, ids: readonly number[], turn: number) => void)
      | null,
    kept: null as ((rowId: string, ids: readonly number[]) => void) | null,
    contextReset: null as
      | ((rowId: string, isNewConversation: boolean) => void)
      | null,
    unblocked: null as ((rowId: string) => void) | null,
  };
  const transport: Transport = {
    stateOf: () => fake.state,
    deliver(_rowId, batch) {
      const call = { ids: batch.map(({ message }) => message.id) };
      fake.calls.push(call);
      fake.whole.push(
        batch
          .filter((mail) => !mail.inConversation)
          .map(({ message }) => message.id),
      );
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
    onTakenLate(listener): Disposable {
      fake.takenLate = listener;
      return { dispose: () => (fake.takenLate = null) };
    },
    onKept(listener): Disposable {
      fake.kept = listener;
      return { dispose: () => (fake.kept = null) };
    },
    onContextReset(listener): Disposable {
      fake.contextReset = listener;
      return { dispose: () => (fake.contextReset = null) };
    },
    onUnblocked(listener): Disposable {
      fake.unblocked = listener;
      return { dispose: () => (fake.unblocked = null) };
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
  const clocked = fakeTimers();
  const receipts: Receipt[] = [];
  const writtenHolds: (readonly string[])[] = [];
  const queue: DeliveryQueue & Disposable = createDeliveryQueue({
    transport,
    store: {
      writeHolds: async (rowIds) => {
        writtenHolds.push(rowIds);
      },
    },
    holds,
    clock: { now: () => 1_000 },
    timers: clocked.timers,
    writeReceipt: (receipt) => receipts.push(receipt),
    log: () => undefined,
  });
  // Each receipt as `<message id> <state>`, with its turn or reason.
  const written = () =>
    receipts.map(
      ({ messageId, state, turn, reason }) =>
        `${messageId} ${state}${turn === null ? '' : ` ${turn}`}${reason === null ? '' : ` ${reason}`}`,
    );
  // The wait each armed timer runs.
  const waits = () => [...clocked.armed.values()].map(({ ms }) => ms);
  const endWait = async () => {
    clocked.fireAll();
    await settle();
  };
  return { fake, queue, written, writtenHolds, waits, endWait };
}

// Each deliver is refused as a limit refuses a turn: the conversation keeps the
// batch, and the refused turn's own end follows its return.
function refuseEveryTurn(fake: ReturnType<typeof startQueue>['fake']): void {
  fake.outcome = async ({ ids }) => {
    fake.kept?.(ROW, ids);
    queueMicrotask(() => fake.turnEnd?.(ROW));
    return { taken: false };
  };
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
      calls: [{ ids: [1] }],
      written: [`1 delivered ${TURN}`],
    },
    {
      state: 'idle',
      held: false,
      kind: 'question',
      calls: [{ ids: [1] }],
      written: [`1 delivered ${TURN}`],
    },
    {
      state: 'resting',
      held: false,
      kind: 'question',
      calls: [{ ids: [1] }],
      written: [`1 delivered ${TURN}`],
    },
    {
      state: 'user-stopped',
      held: false,
      kind: 'question',
      calls: [],
      written: [],
    },
    { state: 'blocked', held: false, kind: 'question', calls: [], written: [] },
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
    await delivery.endWait();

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

  // Breaks if a refused turn's own end sends its batch again at once, which
  // loops for as long as the refusal holds.
  it('waits before it tries a refused batch again, longer each time', async () => {
    const delivery = startQueue();
    refuseEveryTurn(delivery.fake);
    delivery.queue.owe(ROW, owed(1));
    await settle();
    await settle();
    const callsAtFirst = delivery.fake.calls.length;

    const waits: number[] = [];
    for (let retry = 0; retry < 7; retry += 1) {
      waits.push(...delivery.waits());
      await delivery.endWait();
    }

    expect(callsAtFirst).toBe(1);
    expect(waits).toEqual([
      FIRST_RETRY_WAIT_MS,
      2 * FIRST_RETRY_WAIT_MS,
      4 * FIRST_RETRY_WAIT_MS,
      8 * FIRST_RETRY_WAIT_MS,
      16 * FIRST_RETRY_WAIT_MS,
      MAX_RETRY_WAIT_MS,
      MAX_RETRY_WAIT_MS,
    ]);
  });

  it('keeps mail owed during the wait for the retry, then waits afresh after a taken batch', async () => {
    const delivery = startQueue();
    refuseEveryTurn(delivery.fake);
    delivery.queue.owe(ROW, owed(1));
    await settle();
    await delivery.endWait();

    delivery.queue.owe(ROW, owed(2));
    await settle();
    const callsInWait = delivery.fake.calls.length;
    delivery.fake.outcome = async () => ({ taken: true, turn: TURN });
    await delivery.endWait();
    refuseEveryTurn(delivery.fake);
    delivery.queue.owe(ROW, owed(3));
    await settle();

    expect(callsInWait).toBe(2);
    expect(delivery.fake.calls.map(({ ids }) => ids)).toEqual([
      [1],
      [1],
      [1, 2],
      [3],
    ]);
    expect(delivery.waits()).toEqual([FIRST_RETRY_WAIT_MS]);
  });

  it('sends a refused batch whole once over any number of retries', async () => {
    const delivery = startQueue();
    refuseEveryTurn(delivery.fake);
    delivery.queue.owe(ROW, owed(1));
    delivery.queue.owe(ROW, owed(2));
    await settle();
    await delivery.endWait();
    delivery.queue.owe(ROW, owed(3));
    for (let retry = 0; retry < 4; retry += 1) {
      await delivery.endWait();
    }

    expect(delivery.fake.calls).toHaveLength(6);
    expect(delivery.fake.whole).toEqual([[1, 2], [], [3], [], [], []]);
  });

  it('sends a batch whole again when the conversation did not keep it', async () => {
    const delivery = startQueue();
    delivery.fake.outcome = async () => ({ taken: false });
    delivery.queue.owe(ROW, owed(1));
    await settle();
    await delivery.endWait();

    expect(delivery.fake.whole).toEqual([[1], [1]]);
  });

  // Breaks if a cleared or compacted conversation gets a line naming mail it no
  // longer holds, or a block's end leaves the mail waiting out its timer.
  it.each<{ signal: 'contextReset' | 'unblocked'; whole: number[][] }>([
    { signal: 'contextReset', whole: [[1], [1]] },
    { signal: 'unblocked', whole: [[1], []] },
  ])('tries refused mail at once at $signal', async ({ signal, whole }) => {
    const delivery = startQueue();
    refuseEveryTurn(delivery.fake);
    delivery.queue.owe(ROW, owed(1));
    await settle();

    delivery.fake.outcome = async () => ({ taken: true, turn: TURN });
    delivery.fake[signal]?.(ROW, false);
    await settle();

    expect(delivery.fake.whole).toEqual(whole);
    expect(delivery.waits()).toEqual([]);
  });

  // Breaks if a cleared row is told to carry on, or a compacted one is not.
  it.each<{
    isNewConversation: boolean;
    sent: number[][];
    receipts: string[];
  }>([
    {
      isNewConversation: true,
      sent: [[2]],
      receipts: [`1 dropped ${NEW_CONVERSATION_REASON}`, `2 delivered ${TURN}`],
    },
    {
      isNewConversation: false,
      sent: [[1, 2]],
      receipts: [`1 delivered ${TURN}`, `2 delivered ${TURN}`],
    },
  ])(
    'sends $sent of an owed signed-in and question after a reset, new $isNewConversation',
    async ({ isNewConversation, sent, receipts }) => {
      const delivery = startQueue();
      delivery.fake.state = 'user-stopped';
      delivery.queue.owe(ROW, owed(1, 'signed-in'));
      delivery.queue.owe(ROW, owed(2));
      await settle();

      delivery.fake.contextReset?.(ROW, isNewConversation);
      await settle();
      delivery.fake.state = 'idle';
      delivery.queue.kick();
      await settle();

      expect(delivery.fake.calls.map(({ ids }) => ids)).toEqual(sent);
      expect(delivery.written()).toEqual(receipts);
    },
  );

  it('drops a signed-in that comes back after a new conversation started', async () => {
    const delivery = startQueue();
    const first = deferred<TransportOutcome>();
    delivery.fake.outcome = () => first.promise;
    delivery.queue.owe(ROW, owed(1, 'signed-in'));
    delivery.queue.owe(ROW, owed(2));
    await settle();

    delivery.fake.contextReset?.(ROW, true);
    first.resolve({ taken: false });
    await settle();

    expect(delivery.written()).toEqual([
      `1 dropped ${NEW_CONVERSATION_REASON}`,
      '2 returned',
    ]);
  });

  it.each<{ state: RecipientState; lead: number[] | null }>([
    { state: 'idle', lead: [1] },
    { state: 'blocked', lead: null },
  ])(
    'leads a write into a row $state during the wait with $lead',
    async ({ state, lead }) => {
      const delivery = startQueue();
      refuseEveryTurn(delivery.fake);
      delivery.queue.owe(ROW, owed(1));
      await settle();

      delivery.fake.state = state;
      const read = delivery.fake.lead?.(ROW) ?? null;

      expect(read?.mail.map(({ message }) => message.id) ?? null).toEqual(lead);
    },
  );

  it.each(['drop', 'dispose'] as const)('ends the wait at %s', async (end) => {
    const delivery = startQueue();
    refuseEveryTurn(delivery.fake);
    delivery.queue.owe(ROW, owed(1));
    await settle();

    if (end === 'drop') {
      delivery.queue.drop(ROW, 'closed');
    } else {
      delivery.queue.dispose();
    }

    expect(delivery.waits()).toEqual([]);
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
    expect(delivery.fake.calls).toEqual([{ ids: [1, 2, 3] }]);
    expect(delivery.written()).toEqual([
      '1 held',
      '2 held',
      `1 delivered ${TURN}`,
      `2 delivered ${TURN}`,
      `3 delivered ${TURN}`,
    ]);
  });

  it('ends a hold for the next turn, which leads with the mail', async () => {
    const delivery = startQueue([ROW]);
    delivery.queue.owe(ROW, owed(1));
    await settle();

    delivery.queue.releaseToNextTurn(ROW);
    await settle();
    const lead = delivery.fake.lead?.(ROW) ?? null;

    expect(delivery.fake.calls).toEqual([]);
    expect(delivery.writtenHolds).toEqual([[]]);
    expect(lead?.mail.map(({ message }) => message.id)).toEqual([1]);
  });

  it('resolves release null for a row not held', async () => {
    const { queue } = startQueue();

    expect(await queue.release(ROW)).toBeNull();
  });

  // Breaks if interrupt mail returned by a turn that then rested waits for
  // another send, or a row the user stopped is started.
  it.each<{ endState: RecipientState; calls: number[][] }>([
    { endState: 'resting', calls: [[1], [1]] },
    { endState: 'idle', calls: [[1], [1]] },
    { endState: 'user-stopped', calls: [[1]] },
  ])(
    'tries returned mail again after a wait that finds the row $endState',
    async ({ endState, calls }) => {
      const delivery = startQueue();
      delivery.fake.state = 'in-turn';
      delivery.fake.outcome = async () =>
        delivery.fake.calls.length === 1
          ? { taken: false }
          : { taken: true, turn: TURN };
      delivery.queue.owe(ROW, owed(1));
      await settle();

      delivery.fake.state = endState;
      delivery.fake.turnEnd?.(ROW);
      await delivery.endWait();

      expect(delivery.fake.calls.map(({ ids }) => ids)).toEqual(calls);
    },
  );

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

  // Breaks if a role note reaches a new process, whose instructions carry it,
  // whatever started it, or is dropped at a write into a running one or from a
  // lead already in flight; or if other mail is dropped at a new process's
  // start. `started` fires the transport's process start before or after the
  // lead is read.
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
      carried: [2],
      written: [`1 dropped ${NEW_PROCESS_REASON}`],
    },
    {
      name: 'a process start under the lead it carries',
      state: 'idle',
      via: 'lead',
      started: 'after-lead',
      carried: [1, 2],
      written: [],
    },
    {
      name: 'a lead into an idle row',
      state: 'idle',
      via: 'lead',
      carried: [1, 2],
      written: [],
    },
    {
      name: 'an interrupt starting a resting row',
      state: 'resting',
      via: 'interrupt',
      carried: [2, 3],
      written: [
        `1 dropped ${NEW_PROCESS_REASON}`,
        `2 delivered ${TURN}`,
        `3 delivered ${TURN}`,
      ],
    },
    {
      name: 'an interrupt into an idle row',
      state: 'idle',
      via: 'interrupt',
      carried: [1, 2, 3],
      written: [1, 2, 3].map((id) => `${id} delivered ${TURN}`),
    },
  ])(
    'drops a role note, never other mail, only at $name',
    async ({ state, via, started, carried, written }) => {
      const delivery = startQueue();
      delivery.fake.state = state;
      const kinds: MailKind[] = ['role-changed', 'note'];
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

  // Breaks if a role note out to a process that ended comes back to
  // the queue once a new process started, or is dropped when none did.
  it.each<{ started: boolean; written: string[] }>([
    {
      started: true,
      written: [`1 dropped ${NEW_PROCESS_REASON}`, '2 returned'],
    },
    {
      started: false,
      written: ['1 returned', '2 returned'],
    },
  ])(
    'returns a batch in flight, its role note dropped when a process started since (started $started)',
    async ({ started, written }) => {
      const delivery = startQueue();
      delivery.fake.state = 'in-turn';
      const outcome = deferred<TransportOutcome>();
      delivery.fake.outcome = () => outcome.promise;
      delivery.queue.owe(ROW, owed(1, 'role-changed'));
      delivery.queue.owe(ROW, owed(2));
      await settle();

      if (started) {
        delivery.fake.processStart?.(ROW);
      }
      outcome.resolve({ taken: false });
      await settle();

      expect(delivery.written()).toEqual(written);
    },
  );

  // Breaks if mail a replay showed taken in after a let-go goes out again
  // while still owed, or a re-send already out queues it a third time.
  it.each<{
    name: string;
    resent: TransportOutcome | null;
    calls: number;
    written: string[];
  }>([
    {
      name: 'before the re-send went',
      resent: null,
      calls: 1,
      written: ['1 returned', '1 delivered 5'],
    },
    {
      name: 'after the re-send went, which comes back',
      resent: { taken: false },
      calls: 2,
      written: ['1 returned', '1 delivered 5'],
    },
    {
      name: 'after the re-send went, which a turn takes in again',
      resent: { taken: true, turn: TURN },
      calls: 2,
      written: ['1 returned', `1 delivered ${TURN}`],
    },
  ])(
    'settles mail a replay showed taken in $name',
    async ({ resent, calls, written }) => {
      const delivery = startQueue();
      delivery.fake.state = 'in-turn';
      const second = deferred<TransportOutcome>();
      delivery.fake.outcome = () =>
        delivery.fake.calls.length === 1
          ? Promise.resolve({ taken: false })
          : second.promise;
      delivery.queue.owe(ROW, owed(1));
      await settle();

      if (resent !== null) {
        await delivery.endWait();
      }
      delivery.fake.takenLate?.(ROW, [1], 5);
      if (resent !== null) {
        second.resolve(resent);
      }
      await settle();
      await delivery.endWait();

      expect(delivery.fake.calls).toHaveLength(calls);
      expect(delivery.written()).toEqual(written);
    },
  );

  it('sends the rest of a batch partly taken late at once, with no wait', async () => {
    const delivery = startQueue(['held']);
    const first = deferred<TransportOutcome>();
    delivery.fake.outcome = () =>
      delivery.fake.calls.length === 1
        ? first.promise
        : Promise.resolve({ taken: true, turn: TURN });
    delivery.fake.state = null;
    delivery.queue.owe(ROW, owed(1));
    delivery.queue.owe(ROW, owed(2));
    delivery.fake.state = 'idle';
    delivery.fake.unblocked?.(ROW);
    await settle();

    delivery.fake.takenLate?.(ROW, [1], 5);
    first.resolve({ taken: false });
    await settle();

    expect(delivery.fake.calls.map(({ ids }) => ids)).toEqual([[1, 2], [2]]);
    expect(delivery.written()).toEqual([
      '1 delivered 5',
      '2 returned',
      `2 delivered ${TURN}`,
    ]);
    expect(delivery.waits()).toEqual([]);
  });

  it('leads with the rest at once after a lead partly taken late', async () => {
    const delivery = startQueue();
    delivery.fake.state = null;
    delivery.queue.owe(ROW, owed(1));
    delivery.queue.owe(ROW, owed(2));
    await settle();
    const lead = delivery.fake.lead?.(ROW);

    delivery.fake.takenLate?.(ROW, [1], 5);
    lead?.returned();
    const rest = delivery.fake.lead?.(ROW);

    expect(rest?.mail.map(({ message }) => message.id)).toEqual([2]);
    expect(delivery.written()).toEqual(['1 delivered 5', '2 returned']);
    expect(delivery.waits()).toEqual([]);
  });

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

  it.each<{
    name: string;
    owed: MailKind[];
    act: (delivery: ReturnType<typeof startQueue>) => void;
    written: string[];
    next: number[] | null;
  }>([
    {
      name: 'owed',
      owed: ['domain-pending'],
      act: ({ queue }) => queue.dropKind(ROW, 'domain-pending'),
      written: [`1 dropped ${SUPERSEDED_REASON}`],
      next: null,
    },
    {
      name: 'another kind kept',
      owed: ['domain-pending', 'note'],
      act: ({ queue }) => queue.dropKind(ROW, 'domain-pending'),
      written: [`1 dropped ${SUPERSEDED_REASON}`],
      next: [2],
    },
    {
      name: 'in flight then returned',
      owed: ['domain-pending', 'note'],
      act: ({ fake, queue }) => {
        const lead = fake.lead?.(ROW);
        queue.dropKind(ROW, 'domain-pending');
        lead?.returned();
      },
      written: [`1 dropped ${SUPERSEDED_REASON}`, '2 returned'],
      next: [2],
    },
    {
      name: 'in flight then taken',
      owed: ['domain-pending', 'note'],
      act: ({ fake, queue }) => {
        const lead = fake.lead?.(ROW);
        queue.dropKind(ROW, 'domain-pending');
        lead?.taken(TURN);
      },
      written: [`1 delivered ${TURN}`, `2 delivered ${TURN}`],
      next: null,
    },
    {
      name: 'a new one after the batch',
      owed: ['domain-pending'],
      act: ({ fake, queue }) => {
        const lead = fake.lead?.(ROW);
        queue.dropKind(ROW, 'domain-pending');
        lead?.taken(TURN);
        queue.owe(ROW, owed(2, 'domain-pending'));
        fake.lead?.(ROW)?.returned();
      },
      written: [`1 delivered ${TURN}`, '2 returned'],
      next: [2],
    },
  ])('dropOwed_$name', async ({ owed: kinds, act, written, next }) => {
    const delivery = startQueue();
    kinds.forEach((kind, index) =>
      delivery.queue.owe(ROW, owed(index + 1, kind)),
    );
    await settle();

    act(delivery);
    const lead = delivery.fake.lead?.(ROW) ?? null;

    expect({
      written: delivery.written(),
      next: lead?.mail.map(({ message }) => message.id) ?? null,
    }).toEqual({ written, next });
  });
});
