import { describe, expect, it } from 'vitest';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import type {
  LinesState,
  MailMessage,
  Receipt,
  SendRequest,
  SendResult,
  Sender,
  Transport,
  TransportOutcome,
} from '../contract';
import { createDeliveryQueue } from './delivery';
import { createMailboxService } from './mailbox-service';
import type { MailStore } from './mail-store';
import { localAt, mailMessage, receipt } from './mail-store.test-support';
import { createMemoryMailStore } from './memory-mail-store';

const NOW = localAt(5, 9, 0);
const TURN = 5;

// Manager `row-m` with workers `row-w1` and `row-w2`; `row-x` reports to
// `row-n`; `row-a` and `row-b` report to no one.
const LINES: LinesState = {
  managers: { 'row-m': {}, 'row-n': {} },
  workers: { 'row-w1': 'row-m', 'row-w2': 'row-m', 'row-x': 'row-n' },
};
const LIVE = ['row-m', 'row-n', 'row-w1', 'row-w2', 'row-x', 'row-a', 'row-b'];

const RESULT_LINES = [
  'Status: DONE',
  'You need to: nothing',
  'Commits: x',
  'Checks: x',
  'Judged: none',
  'Decided alone: x',
  'Follow-ups: x',
  'Paths: x',
];

// A macrotask, so every pending promise chain settles first.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function agent(rowId: string, agentId: string | null = null): Sender {
  return { agent: { rowId, agentId, title: rowId } };
}

function request(fields: Partial<SendRequest> = {}): SendRequest {
  return {
    from: agent('row-a'),
    to: ['row-b'],
    kind: 'note',
    body: 'The hub is free.',
    refs: [],
    important: false,
    replyTo: null,
    forwardOf: null,
    answerBy: null,
    onNoAnswer: null,
    key: null,
    data: null,
    ...fields,
  };
}

// A service over the memory store and a real delivery queue whose transport
// finds every row `idle`, keeps each delivered body by row in `delivered`, and
// answers each deliver with `outcome`, taken with `TURN` by default; `live`
// are the live rows and `holdsBack` the hold test.
function startService(
  options: {
    loaded?: readonly MailMessage[];
    loadedReceipts?: readonly Receipt[];
    holds?: readonly string[];
    store?: MailStore;
    holdsBack?: (message: MailMessage) => boolean;
  } = {},
) {
  const store = options.store ?? createMemoryMailStore();
  const fake = {
    outcome: async (): Promise<TransportOutcome> => ({
      taken: true,
      turn: TURN,
    }),
    live: LIVE,
    delivered: [] as string[],
  };
  const transport: Transport = {
    stateOf: () => 'idle',
    deliver: (rowId, batch) => {
      for (const { message } of batch) {
        fake.delivered.push(`${rowId}: ${message.body}`);
      }
      return fake.outcome();
    },
    addLead: () => ({ dispose() {} }),
    onTurnEnd: () => ({ dispose() {} }),
    onProcessStart: () => ({ dispose() {} }),
    onTakenLate: () => ({ dispose() {} }),
    onKept: () => ({ dispose() {} }),
    onContextReset: () => ({ dispose() {} }),
    onUnblocked: () => ({ dispose() {} }),
  };
  const emitted: Receipt[] = [];
  const waits = fakeTimers();
  const delivery = createDeliveryQueue({
    transport,
    store,
    holds: options.holds ?? [],
    clock: { now: () => NOW },
    timers: waits.timers,
    writeReceipt: (writtenReceipt) => service.writeReceipt(writtenReceipt),
    log: () => undefined,
  });
  const service = createMailboxService({
    store,
    loaded: {
      messages: options.loaded ?? [],
      receipts: options.loadedReceipts ?? [],
    },
    delivery,
    clock: { now: () => NOW },
    limits: () => ({ bodyCap: 1000, sendsPerMinute: 10 }),
    lines: () => LINES,
    titleOf: (rowId) => rowId,
    liveRows: () => fake.live,
    emitReceipt: (emittedReceipt) => emitted.push(emittedReceipt),
    viewsChanged: () => undefined,
    sent: () => undefined,
    holdsBack: options.holdsBack ?? (() => false),
    log: () => undefined,
  });
  return { service, store, delivery, fake, emitted, endWait: waits.fireAll };
}

// `promise`'s value once everything pending settled, else `pending`.
async function valueOrPending<T>(promise: Promise<T>): Promise<T | 'pending'> {
  return Promise.race([promise, settle().then(() => 'pending' as const)]);
}

function receiptsOf(result: SendResult): Promise<readonly Receipt[]> {
  if (!result.ok) {
    throw new Error(`refused: ${result.refusal}`);
  }
  return result.receipts;
}

describe('createMailboxService', () => {
  it.each<{
    name: string;
    loaded?: MailMessage[];
    prior?: SendRequest;
    failsAppend?: boolean;
    request: SendRequest;
    expected: Record<string, unknown>;
    stored: number;
  }>([
    {
      name: 'an agent writing across a reporting line',
      request: request({ from: agent('row-w1'), to: ['row-x'] }),
      expected: { ok: false, refusal: expect.stringContaining('reports to') },
      stored: 0,
    },
    {
      name: 'an agent failing a guard',
      request: request({ body: '  ' }),
      expected: { ok: false, refusal: 'body is empty' },
      stored: 0,
    },
    {
      name: 'a replyTo naming no loaded message',
      request: request({ kind: 'answer', replyTo: 99 }),
      expected: { ok: false, refusal: 'no message #99' },
      stored: 0,
    },
    {
      name: 'a store that rejects the message',
      failsAppend: true,
      request: request(),
      expected: { ok: false, refusal: 'not stored: disk full' },
      stored: 0,
    },
    {
      name: "an agent's key sent again",
      prior: request({ key: 'k1', body: 'first' }),
      request: request({ key: 'k1', body: 'second' }),
      expected: { ok: true, id: 1 },
      stored: 1,
    },
    {
      name: "an app's key sent again",
      prior: request({ from: { app: 'builds' }, key: 'build:1' }),
      request: request({
        from: { app: 'builds' },
        key: 'build:1',
        body: 'again',
      }),
      expected: { ok: true, id: 1 },
      stored: 1,
    },
    {
      name: "an app's key stored before the restart",
      loaded: [
        mailMessage({ id: 40, from: { app: 'builds' }, key: 'build:1' }),
      ],
      request: request({ from: { app: 'builds' }, key: 'build:1' }),
      expected: { ok: true, id: 40 },
      stored: 0,
    },
    {
      name: "a worker's result missing two labels",
      request: request({
        from: agent('row-w1'),
        to: ['row-m'],
        kind: 'result',
        body: RESULT_LINES.filter(
          (line) => !/^(Commits|Paths):/.test(line),
        ).join('\n'),
      }),
      expected: {
        ok: false,
        refusal: expect.stringContaining('missing Commits:, Paths:'),
      },
      stored: 0,
    },
    {
      name: "a worker's full result",
      request: request({
        from: agent('row-w1'),
        to: ['row-m'],
        kind: 'result',
        body: RESULT_LINES.join('\n'),
      }),
      expected: { ok: true, id: 1 },
      stored: 1,
    },
    {
      name: "a manager's unlabelled result",
      request: request({
        from: agent('row-m'),
        to: ['row-w1'],
        kind: 'result',
        body: 'Done.',
      }),
      expected: { ok: true, id: 1 },
      stored: 1,
    },
    {
      name: "a worker's subagent's unlabelled result",
      request: request({
        from: agent('row-w1', 'sub-1'),
        to: ['row-w1'],
        kind: 'result',
        body: 'Done.',
      }),
      expected: { ok: true, id: 1 },
      stored: 1,
    },
    {
      name: 'an app writing to a worker of another manager',
      request: request({ from: { app: 'builds' }, to: ['row-x'] }),
      expected: { ok: true, id: 1 },
      stored: 1,
    },
  ])(
    'sends $name',
    async ({ loaded, prior, failsAppend, request: sent, expected, stored }) => {
      const memory = createMemoryMailStore();
      const store: MailStore = failsAppend
        ? {
            ...memory,
            appendMessage: async () => {
              throw new Error('disk full');
            },
          }
        : memory;
      const { service } = startService({ loaded, store });
      if (prior !== undefined) {
        await service.send(prior);
      }

      const result = await service.send(sent);
      await settle();

      expect(result).toMatchObject(expected);
      expect((await memory.load()).messages).toHaveLength(stored);
    },
  );

  it.each<{
    name: string;
    request: SendRequest;
    holds?: string[];
    expected: string[];
  }>([
    {
      name: 'a send to a held row is held',
      request: request({ kind: 'question' }),
      holds: ['row-b'],
      expected: ['row-b held false'],
    },
    {
      name: 'a note between workers copies their manager',
      request: request({ from: agent('row-w1'), to: ['row-w2'] }),
      expected: ['row-w2 queued false', 'row-m queued true'],
    },
    {
      name: 'a progress note is recorded',
      request: request({
        from: agent('row-w1'),
        to: ['row-m'],
        kind: 'progress',
      }),
      expected: ['row-m recorded false'],
    },
    {
      name: 'a send to a closed row is dropped',
      request: request({ to: ['row-gone'] }),
      expected: ['row-gone dropped false closed'],
    },
  ])(
    'writes the first receipts when $name',
    async ({ request: sent, holds, expected }) => {
      const { service, store } = startService({ holds });

      const result = await service.send(sent);
      const { messages, receipts } = await store.load();

      expect(result.ok).toBe(true);
      expect(messages[0].copies).toEqual(
        expected
          .filter((line) => line.includes(' true'))
          .map((line) => line.split(' ')[0]),
      );
      expect(
        receipts.map(
          ({ rowId, state, copy, reason }) =>
            `${rowId} ${state} ${copy}${reason === null ? '' : ` ${reason}`}`,
        ),
      ).toEqual(expected);
    },
  );

  it('settles receipts with the delivered receipt', async () => {
    const { service } = startService();

    const result = await service.send(request({ kind: 'question' }));

    expect(await valueOrPending(receiptsOf(result))).toEqual([
      expect.objectContaining({
        rowId: 'row-b',
        state: 'delivered',
        turn: TURN,
      }),
    ]);
  });

  it('settles receipts once, with the delivered receipt, after a return', async () => {
    const { service, endWait, fake, emitted } = startService();
    fake.outcome = async () => ({ taken: false });

    const result = await service.send(request({ kind: 'question' }));
    const receipts = receiptsOf(result);
    const afterReturn = await valueOrPending(receipts);
    fake.outcome = async () => ({ taken: true, turn: TURN });
    endWait();

    expect(afterReturn).toBe('pending');
    expect(await valueOrPending(receipts)).toEqual([
      expect.objectContaining({ state: 'delivered', turn: TURN }),
    ]);
    expect(emitted.map(({ state }) => state)).toEqual([
      'queued',
      'returned',
      'delivered',
    ]);
  });

  it('keeps receipts pending while a copy is still queued', async () => {
    const { service } = startService();

    const result = await service.send(
      request({ from: agent('row-w1'), to: ['row-w2'], kind: 'handoff' }),
    );

    expect(await valueOrPending(receiptsOf(result))).toBe('pending');
  });

  it.each<{
    name: string;
    from: { rowId: string; subagents: boolean };
    max: number;
    expected: number[];
  }>([
    {
      name: "a row's main agent",
      from: { rowId: 'row-b', subagents: false },
      max: 10,
      expected: [6, 3, 1],
    },
    {
      name: 'at most max',
      from: { rowId: 'row-b', subagents: false },
      max: 2,
      expected: [6, 3],
    },
    {
      name: 'its own subagents',
      from: { rowId: 'row-a', subagents: true },
      max: 10,
      expected: [2],
    },
  ])('reads the latest from $name', ({ from, max, expected }) => {
    const { service, emitted } = startService({
      loaded: [
        mailMessage({ id: 1, from: agent('row-b'), to: ['row-a'] }),
        mailMessage({ id: 2, from: agent('row-a', 'sub-1'), to: ['row-a'] }),
        mailMessage({
          id: 3,
          from: agent('row-b'),
          to: ['row-a'],
          kind: 'question',
        }),
        mailMessage({ id: 4, from: agent('row-b'), to: ['row-c'] }),
        mailMessage({ id: 5, from: agent('row-b', 'sub-2'), to: ['row-a'] }),
        mailMessage({
          id: 6,
          from: agent('row-b'),
          to: ['row-a'],
          kind: 'progress',
        }),
      ],
    });

    const latest = service.latestFrom('row-a', from, max);

    expect(latest.map(({ id }) => id)).toEqual(expected);
    expect(emitted).toEqual([]);
  });

  it('lists the messages a row sent, was sent or was copied, up to a time', () => {
    const { service } = startService({
      loaded: [
        mailMessage({
          id: 1,
          at: NOW - 3000,
          from: agent('row-a'),
          to: ['row-b'],
        }),
        mailMessage({
          id: 2,
          at: NOW - 2000,
          from: agent('row-b'),
          to: ['row-a'],
        }),
        mailMessage({
          id: 3,
          at: NOW - 1500,
          from: agent('row-c'),
          to: ['row-d'],
        }),
        mailMessage({
          id: 4,
          at: NOW - 1000,
          from: agent('row-w1'),
          to: ['row-w2'],
          copies: ['row-a'],
        }),
        mailMessage({
          id: 5,
          at: NOW - 500,
          from: agent('row-b'),
          to: ['row-a'],
        }),
      ],
    });

    const mail = service.messagesOf('row-a', NOW - 1000);

    expect(mail.map(({ message }) => message.id)).toEqual([1, 2, 4]);
  });

  it("restore owes live mail again, drops a gone row's and records a record kind", async () => {
    const { service, emitted } = startService({
      loaded: [
        mailMessage({ id: 1, kind: 'question', to: ['row-b'] }),
        mailMessage({ id: 2, kind: 'question', to: ['row-gone'] }),
        mailMessage({ id: 3, kind: 'progress', to: ['row-b'] }),
        mailMessage({ id: 4, kind: 'question', to: ['row-a'] }),
      ],
      loadedReceipts: [
        receipt({ messageId: 1, rowId: 'row-b', state: 'returned' }),
        receipt({ messageId: 4, rowId: 'row-a', state: 'delivered', turn: 2 }),
      ],
    });

    service.restore();
    await settle();

    expect(
      emitted
        .map(({ messageId, rowId, state }) => `${messageId} ${rowId} ${state}`)
        .toSorted(),
    ).toEqual(['1 row-b delivered', '2 row-gone dropped', '3 row-b recorded']);
  });

  describe('a message held back', () => {
    const RESULT = RESULT_LINES.join('\n');
    const workersResult = (body = RESULT) =>
      request({ from: agent('row-w1'), to: ['row-m'], kind: 'result', body });
    const isResult = (message: MailMessage) => message.kind === 'result';
    const statesOf = (emitted: readonly Receipt[]) =>
      emitted.map(({ rowId, state }) => `${rowId} ${state}`);

    const STOP = 'Stop of this turn: worker-ended';
    const STOP_FOR_MANAGER = { rowId: 'row-m', text: STOP };

    // Breaks if a held-back message is owed at the send, its receipt is not
    // `held`, the suffix is missing or stored, a second release delivers
    // again, or a message the test passes over is held.
    it('is held at the send and delivered with its suffix once released', async () => {
      const { service, fake, emitted } = startService({ holdsBack: isResult });

      await service.send(workersResult());
      await service.send(
        request({
          from: agent('row-w1'),
          to: ['row-m'],
          kind: 'question',
          body: 'later?',
        }),
      );
      await settle();
      const beforeRelease = [...fake.delivered];
      service.releaseMessage(1, STOP_FOR_MANAGER);
      await settle();
      service.releaseMessage(1, { rowId: 'row-m', text: 'again' });
      await settle();
      const stored = service
        .messagesOf('row-m', NOW)
        .map(({ message }) => message.body);

      expect({
        beforeRelease,
        delivered: fake.delivered,
        states: statesOf(emitted),
        stored,
      }).toEqual({
        beforeRelease: ['row-m: later?'],
        delivered: ['row-m: later?', `row-m: ${RESULT}\n\n${STOP}`],
        states: [
          'row-m held',
          'row-m queued',
          'row-m delivered',
          'row-m delivered',
        ],
        stored: [RESULT, 'later?'],
      });
    });

    // Breaks if the suffix reaches a recipient other than its own row.
    it('adds the suffix for its own row alone', async () => {
      const { service, fake } = startService({ holdsBack: isResult });

      await service.send(
        request({
          from: agent('row-w1'),
          to: ['row-m', 'row-w2'],
          kind: 'result',
          body: RESULT,
        }),
      );
      service.releaseMessage(1, STOP_FOR_MANAGER);
      await settle();

      expect([...fake.delivered].toSorted()).toEqual([
        `row-m: ${RESULT}\n\n${STOP}`,
        `row-w2: ${RESULT}`,
      ]);
    });

    // Breaks if the restore owes a message held back since the load, so its
    // release delivers it a second time.
    it('is owed by its release alone when held back before the restore', async () => {
      const { service, fake } = startService({ holdsBack: isResult });

      await service.send(workersResult());
      service.restore();
      await settle();
      const afterRestore = [...fake.delivered];
      service.releaseMessage(1, STOP_FOR_MANAGER);
      await settle();

      expect({ afterRestore, delivered: fake.delivered }).toEqual({
        afterRestore: [],
        delivered: [`row-m: ${RESULT}\n\n${STOP}`],
      });
    });

    // Breaks if a release with no suffix adds a blank line, or `releaseHeld`
    // misses a message still held.
    it('releaseHeld owes every message still held, with no suffix', async () => {
      const { service, fake } = startService({ holdsBack: isResult });

      await service.send(workersResult());
      await service.send(workersResult(`${RESULT}\nSecond.`));
      service.releaseHeld();
      await settle();

      expect(fake.delivered).toEqual([
        `row-m: ${RESULT}`,
        `row-m: ${RESULT}\nSecond.`,
      ]);
    });

    // Breaks if a released message skips the user's stop hold on its
    // recipient.
    it("waits on the recipient's stop hold after its release", async () => {
      const { service, delivery, fake } = startService({
        holdsBack: isResult,
        holds: ['row-m'],
      });

      await service.send(workersResult());
      service.releaseMessage(1, STOP_FOR_MANAGER);
      await settle();
      const whileHeld = [...fake.delivered];
      await delivery.release('row-m');
      await settle();

      expect({ whileHeld, delivered: fake.delivered }).toEqual({
        whileHeld: [],
        delivered: [`row-m: ${RESULT}\n\n${STOP}`],
      });
    });

    // Breaks if a release owes a recipient whose row closed while it was
    // held.
    it('drops a recipient that closed while held', async () => {
      const { service, fake, emitted } = startService({ holdsBack: isResult });

      await service.send(workersResult());
      fake.live = LIVE.filter((rowId) => rowId !== 'row-m');
      service.releaseMessage(1, null);
      await settle();

      expect({ delivered: fake.delivered, states: statesOf(emitted) }).toEqual({
        delivered: [],
        states: ['row-m held', 'row-m dropped'],
      });
    });

    // Breaks if the restore leaves a message held back before the restart
    // unowed, or adds a suffix to it.
    it('is owed again with no suffix at the restore', async () => {
      const { service, fake } = startService({
        holdsBack: isResult,
        loaded: [
          mailMessage({
            id: 1,
            from: agent('row-w1'),
            kind: 'result',
            to: ['row-m'],
            body: RESULT,
          }),
        ],
        loadedReceipts: [
          receipt({ messageId: 1, rowId: 'row-m', state: 'held' }),
        ],
      });

      service.restore();
      await settle();

      expect(fake.delivered).toEqual([`row-m: ${RESULT}`]);
    });
  });

  it('owedDays lists the days of mail owed to a live row', () => {
    const { service } = startService({
      loaded: [
        mailMessage({ id: 1, at: localAt(2, 9, 0), to: ['row-b'] }),
        mailMessage({ id: 2, at: localAt(3, 9, 0), to: ['row-b'] }),
        mailMessage({ id: 3, at: localAt(4, 9, 0), to: ['row-gone'] }),
      ],
      loadedReceipts: [
        receipt({ messageId: 1, rowId: 'row-b', state: 'delivered', turn: 1 }),
        receipt({ messageId: 2, rowId: 'row-b', state: 'held' }),
      ],
    });

    expect([...service.owedDays()]).toEqual(['2026-12-03']);
  });
});
