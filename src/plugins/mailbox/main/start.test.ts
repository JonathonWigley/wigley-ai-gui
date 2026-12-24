import { describe, expect, it, vi } from 'vitest';
import type { TurnBlockReason, UserMessage } from '../../../contracts/agent';
import {
  deferred,
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { createRegistrations } from '../../../shared/registrations';
import { createSlotStore } from '../../../shared/state/slot-store';
import {
  type ChatMainEvents,
  type ChatMainExports,
  type ChatSessionInfo,
  chatMainKey,
  chatSessionSlot,
  type SendPrefix,
} from '../../chat/contract';
import {
  EMPTY_MANAGERS_STATE,
  managersEveryRowSlot,
} from '../../managers/contract';
import {
  type AgentSession,
  sessionsMainKey,
  sessionsRowsSlot,
  type ToolSession,
} from '../../sessions/contract';
import { sessionRow } from '../../sessions/contract.test-support';
import {
  type MailboxMainExports,
  mailboxViewsSlot,
  type MailKind,
} from '../contract';
import type { MailStore } from './mail-store';
import { mailMessage, receipt } from './mail-store.test-support';
import { createMemoryMailStore } from './memory-mail-store';
import { mailboxMainPart } from './start';

// The store the part opens in place of its JSONL logs.
const seeded = vi.hoisted(() => ({ store: null as MailStore | null }));
vi.mock('./jsonl-mail-store', () => ({
  createJsonlMailStore: () => seeded.store,
}));

// A macrotask, so every pending promise chain settles first.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

// A row chat holds whose process is not running and the user did not stop.
function restingInfo(sessionId: string): ChatSessionInfo {
  return {
    sessionId,
    projectDir: '/r/app',
    harness: 'claude',
    profile: 'work',
    activity: 'idle',
    background: 0,
    activeTime: { totalMs: 0, since: null },
    running: false,
    pid: null,
    compaction: null,
    repo: 'app',
    branch: null,
    worktrees: [],
    headless: false,
    userStopped: false,
    endedTurn: false,
    blocked: null,
    chatOnly: false,
    replaying: false,
  };
}

// The part over `store`, with `rowIds` live and resting, chat restored once
// `restored` settles (at once when left out), and every turn chat starts
// answered by `sendForReview`.
function startMailbox(options: {
  store: MailStore;
  rowIds: readonly string[];
  restored?: Promise<void>;
  sendForReview?: ChatMainExports['sendForReview'];
}) {
  let startToolSession: ((session: AgentSession) => ToolSession) | null = null;
  let readPrefix: ((row: { rowId: string }) => SendPrefix | null) | null = null;
  seeded.store = options.store;
  const state = createSlotStore(() => undefined);
  const rows = state.publish(sessionsRowsSlot);
  const chatSessions = state.publish(chatSessionSlot);
  const managersState = state.publish(managersEveryRowSlot);
  managersState.set(EMPTY_MANAGERS_STATE);
  for (const rowId of options.rowIds) {
    rows.set(rowId, sessionRow(rowId));
    chatSessions.set(rowId, restingInfo(rowId));
  }
  const harness = startMainPart(mailboxMainPart, {
    dependencies: [
      fakeDependency(sessionsMainKey, () => ({
        titles: () => null,
        label: (rowId: string) => rowId,
        project: () => 'app',
        contributeTools: (
          _tools: unknown,
          startSession: (session: AgentSession) => ToolSession,
        ) => {
          startToolSession = startSession;
          return { dispose() {} };
        },
      })),
      fakeDependency(chatMainKey, () => ({
        profileOf: () => 'work',
        restored: () => options.restored ?? Promise.resolve(),
        sendForReview: options.sendForReview ?? (async () => 3),
        addSendPrefix: (
          read: (row: { rowId: string }) => SendPrefix | null,
        ) => {
          readPrefix = read;
          return { dispose() {} };
        },
        addInstructions: () => ({ dispose() {} }),
      })),
    ],
    state,
  });
  const repliesOf = (rowId: string) =>
    state.read(mailboxViewsSlot, 'test').get(rowId)?.replies;
  // `from`'s agent sends `to` a question.
  const ask = async (from: string, to: string) => {
    await startToolSession?.({
      id: from,
      info: {
        sessionId: null,
        projectDir: '/r/app',
        harness: 'claude',
        rowId: null,
      },
    }).call(
      'send_message',
      { to: [to], kind: 'question', body: 'Is it green?' },
      { toolUseId: null, signal: new AbortController().signal },
    );
    await settle();
  };
  const heldCountOf = (rowId: string) =>
    state.read(mailboxViewsSlot, 'test').get(rowId)?.held;
  const leadIdsOf = (rowId: string) =>
    readPrefix?.({ rowId })?.mail?.map(({ id }) => id) ?? null;
  return {
    harness,
    rows,
    chatSessions,
    managersState,
    repliesOf,
    ask,
    heldCountOf,
    leadIdsOf,
  };
}

const MANAGER = 'row-mgr';
const OTHER = 'row-other';

// Mail to the manager, oldest first, with no receipt written yet.
async function storeOfManagerMail(): Promise<MailStore> {
  const store = createMemoryMailStore();
  for (const id of [1, 2, 3]) {
    await store.appendMessage(
      mailMessage({ id, to: [MANAGER], toTitles: ['Manager'] }),
    );
  }
  return store;
}

// The manager's turn 4 ending idle, mail alone having started it, taking in
// messages 2 and 3, with a reply, unless `fields` says otherwise.
function turnFinished(
  fields: Partial<ChatMainEvents['turnFinished']>,
): ChatMainEvents['turnFinished'] {
  return {
    sessionId: MANAGER,
    how: 'idle',
    turn: 4,
    stopped: false,
    compactionOnly: false,
    mailOnly: true,
    mailTurnReply: 'Merged it.',
    mailIds: [2, 3],
    ...fields,
  };
}

describe('mailboxMainPart', () => {
  it('starts one turn for a resting row owed a question once chat restored, and none for a held row', async () => {
    const store = createMemoryMailStore();
    await store.appendMessage(
      mailMessage({ id: 1, kind: 'question', to: ['row-resting'] }),
    );
    await store.appendReceipt(receipt({ messageId: 1, rowId: 'row-resting' }));
    await store.appendMessage(
      mailMessage({ id: 2, kind: 'question', to: ['row-held'] }),
    );
    await store.appendReceipt(
      receipt({ messageId: 2, rowId: 'row-held', state: 'held' }),
    );
    await store.writeHolds(['row-held']);
    const restored = deferred<void>();
    const sendForReview = vi.fn(
      async (_rowId: string, _message: UserMessage): Promise<number | null> =>
        3,
    );
    const { harness } = startMailbox({
      store,
      rowIds: ['row-resting', 'row-held'],
      restored: restored.promise,
      sendForReview,
    });

    await settle();
    const callsBeforeRestored = sendForReview.mock.calls.length;
    restored.resolve();
    await settle();

    expect(callsBeforeRestored).toBe(0);
    expect(sendForReview.mock.calls.map(([rowId]) => rowId)).toEqual([
      'row-resting',
    ]);
    await harness.stop();
  });

  it("shows a mail-only turn's reply in the row's view", async () => {
    const { harness, repliesOf } = startMailbox({
      store: await storeOfManagerMail(),
      rowIds: [MANAGER, OTHER],
    });
    await settle();

    harness.emit('chat.turnFinished', turnFinished({}));

    expect({
      manager: repliesOf(MANAGER),
      other: repliesOf(OTHER),
    }).toEqual({ manager: { '3': 'Merged it.' }, other: {} });
    await harness.stop();
  });

  // Breaks if a reply read before the mailbox loaded its messages is lost.
  it("shows a saved mail turn's reply read before the mailbox loaded", async () => {
    const { harness, repliesOf } = startMailbox({
      store: await storeOfManagerMail(),
      rowIds: [MANAGER],
    });

    harness.emit('chat.historyRead', {
      sessionId: MANAGER,
      mailTurnReplies: [{ mailIds: [1], reply: 'Filed.' }],
    });
    await settle();

    expect(repliesOf(MANAGER)).toEqual({ '1': 'Filed.' });
    await harness.stop();
  });

  // Breaks if a row that closed while the mailbox loaded gets its replies back.
  it('keeps no saved reply of a row that closed before the mailbox loaded', async () => {
    const { harness, rows, repliesOf } = startMailbox({
      store: await storeOfManagerMail(),
      rowIds: [OTHER],
    });
    const read = (id: number) =>
      harness.emit('chat.historyRead', {
        sessionId: MANAGER,
        mailTurnReplies: [{ mailIds: [id], reply: `Reply ${id}` }],
      });

    read(1);
    await settle();
    rows.set(MANAGER, sessionRow(MANAGER));
    read(2);

    expect(repliesOf(MANAGER)).toEqual({ '2': 'Reply 2' });
    await harness.stop();
  });

  // Breaks if disposing a `holdResults` registration leaves the mail it held
  // unowed, or clears the test of a registration made after it.
  it('holdResults dispose owes the held mail and keeps a later test', async () => {
    const THIRD = 'row-third';
    const sendForReview = vi.fn(
      async (_rowId: string, _message: UserMessage): Promise<number | null> =>
        3,
    );
    const { harness, ask } = startMailbox({
      store: createMemoryMailStore(),
      rowIds: [MANAGER, OTHER, THIRD],
      sendForReview,
    });
    await settle();
    const mailbox = harness
      .started()
      .exports?.(createRegistrations()) as MailboxMainExports;
    const writesTo = (rowId: string) =>
      sendForReview.mock.calls.filter(([to]) => to === rowId).length;

    const older = mailbox.holdResults(() => true);
    await ask(OTHER, MANAGER);
    const whileHeld = writesTo(MANAGER);
    mailbox.holdResults(() => true);
    older.dispose();
    await settle();
    await ask(OTHER, THIRD);

    expect({
      whileHeld,
      manager: writesTo(MANAGER),
      third: writesTo(THIRD),
    }).toEqual({ whileHeld: 0, manager: 1, third: 0 });
    await harness.stop();
  });

  // Breaks if a demo running beside real managers costs a real worker's message its manager's copy.
  it('copies the manager of a real worker beside a demo', async () => {
    const store = createMemoryMailStore();
    const { harness, managersState, ask } = startMailbox({
      store,
      rowIds: [MANAGER, OTHER, 'row-worker'],
    });
    managersState.set({
      ...EMPTY_MANAGERS_STATE,
      managers: {
        [MANAGER]: { answersForms: false },
        d1: { answersForms: false },
      },
      workers: { 'row-worker': MANAGER, [OTHER]: MANAGER, d2: 'd1' },
    });
    await settle();

    await ask('row-worker', OTHER);

    const { messages } = await store.load();
    expect(messages.map(({ copies }) => copies)).toEqual([[MANAGER]]);
    await harness.stop();
  });

  it("reply keeper drops a row's replies at its end", async () => {
    const { harness, managersState, repliesOf } = startMailbox({
      store: await storeOfManagerMail(),
      rowIds: [MANAGER, OTHER],
    });
    await settle();
    harness.emit('chat.turnFinished', turnFinished({}));
    const kept = repliesOf(MANAGER);

    harness.emit('sessions.ended', { sessionId: MANAGER });
    managersState.set({ ...EMPTY_MANAGERS_STATE });

    expect({ kept, afterEnd: repliesOf(MANAGER) }).toEqual({
      kept: { '3': 'Merged it.' },
      afterEnd: {},
    });
    await harness.stop();
  });
});

describe('dropOwed', () => {
  it('dropOwed_BeforeTheLoad_DropsOnceLoaded', async () => {
    const loading = deferred<void>();
    const store = createMemoryMailStore();
    for (const [id, kind] of [
      [1, 'domain-pending'],
      [2, 'note'],
    ] as const) {
      await store.appendMessage(mailMessage({ id, kind, to: [MANAGER] }));
      await store.appendReceipt(receipt({ messageId: id, rowId: MANAGER }));
    }
    const { harness, leadIdsOf } = startMailbox({
      store: {
        ...store,
        load: async () => {
          await loading.promise;
          return store.load();
        },
      },
      rowIds: [MANAGER],
    });
    const mailbox = harness
      .started()
      .exports?.(createRegistrations()) as MailboxMainExports;

    mailbox.dropOwed(MANAGER, 'domain-pending');
    loading.resolve();
    await settle();

    expect(leadIdsOf(MANAGER)).toEqual([2]);
    await harness.stop();
  });
});

describe('mail owed in a note turn', () => {
  it('noteTurnFinished_OwedMail_IsTried', async () => {
    const sendForReview = vi.fn(
      async (_rowId: string, _message: UserMessage): Promise<number | null> =>
        3,
    );
    const { harness, chatSessions, ask } = startMailbox({
      store: createMemoryMailStore(),
      rowIds: [MANAGER, OTHER],
      sendForReview,
    });
    await settle();
    chatSessions.set(MANAGER, {
      ...restingInfo(MANAGER),
      blocked: { reason: 'limit', message: 'refused', resetsAt: null },
    });
    await ask(OTHER, MANAGER);
    chatSessions.set(MANAGER, restingInfo(MANAGER));
    await settle();
    const writesBefore = sendForReview.mock.calls.length;

    harness.emit('chat.noteTurnFinished', { sessionId: MANAGER });
    await settle();

    expect({
      writesBefore,
      writtenTo: sendForReview.mock.calls.map(([rowId]) => rowId),
    }).toEqual({ writesBefore: 0, writtenTo: [MANAGER] });
    await harness.stop();
  });
});

describe('mail of a row whose block ends', () => {
  const WORKER = 'row-worker';

  // `row-worker` resting, every write chat takes answered with `turn`, null
  // for one that came back unread.
  const freeable = (
    options: { store?: MailStore; turn?: number | null } = {},
  ) => {
    const store = options.store ?? createMemoryMailStore();
    const turn = options.turn === undefined ? 3 : options.turn;
    const sendForReview = vi.fn(
      async (_rowId: string, _message: UserMessage): Promise<number | null> =>
        turn,
    );
    const test = startMailbox({
      store,
      rowIds: [WORKER, OTHER],
      sendForReview,
    });
    const storedKinds = async () => {
      const { messages } = await store.load();
      return messages.map(({ kind }) => kind);
    };
    return {
      ...test,
      storedKinds,
      // The kinds each write to `row-worker` carried.
      writes: async () => {
        const { messages } = await store.load();
        const kindOf = new Map(messages.map(({ id, kind }) => [id, kind]));
        return sendForReview.mock.calls
          .filter(([to]) => to === WORKER)
          .map(([, message]) => message.mail?.map(({ id }) => kindOf.get(id)));
      },
      block: (reason: TurnBlockReason) =>
        test.chatSessions.set(WORKER, {
          ...restingInfo(WORKER),
          blocked: { reason, message: 'refused', resetsAt: null },
        }),
      unblock: async (reason: TurnBlockReason) => {
        test.chatSessions.set(WORKER, restingInfo(WORKER));
        test.harness.emit('chat.unblocked', { sessionId: WORKER, reason });
        await settle();
      },
    };
  };

  // Breaks if a sign-in starts no turn, takes its message and the held mail in
  // two writes, or a limit's end sends a message of its own.
  it.each<{
    reason: TurnBlockReason;
    hasHeldMail: boolean;
    expected: MailKind[][];
  }>([
    { reason: 'signIn', hasHeldMail: false, expected: [['signed-in']] },
    {
      reason: 'signIn',
      hasHeldMail: true,
      expected: [['question', 'signed-in']],
    },
    { reason: 'limit', hasHeldMail: false, expected: [] },
    { reason: 'limit', hasHeldMail: true, expected: [['question']] },
  ])(
    'writes $expected after a $reason block, held mail $hasHeldMail',
    async ({ reason, hasHeldMail, expected }) => {
      const test = freeable();
      await settle();
      test.block(reason);
      if (hasHeldMail) {
        await test.ask(OTHER, WORKER);
      }

      await test.unblock(reason);

      expect(await test.writes()).toEqual(expected);
      await test.harness.stop();
    },
  );

  it('sends the held mail when the sign-in message is not stored', async () => {
    const store = createMemoryMailStore();
    const test = freeable({
      store: {
        ...store,
        appendMessage: async (message) => {
          if (message.kind === 'signed-in') {
            throw new Error('disk full');
          }
          await store.appendMessage(message);
        },
      },
    });
    await settle();
    test.block('signIn');
    await test.ask(OTHER, WORKER);

    await test.unblock('signIn');

    expect(await test.writes()).toEqual([['question']]);
    await test.harness.stop();
  });

  // Breaks if a row refused again after each sign-in piles up messages, or the
  // owed one is not tried again.
  it('stores no second sign-in message while one is owed', async () => {
    const test = freeable({ turn: null });
    await settle();
    await test.unblock('signIn');
    const writesBefore = (await test.writes()).length;

    await test.unblock('signIn');

    expect(await test.storedKinds()).toEqual(['signed-in']);
    expect((await test.writes()).length).toBeGreaterThan(writesBefore);
    await test.harness.stop();
  });

  // Breaks if a cleared row is told to carry on by a sign-in heard before the
  // clear, or a compacted one is not.
  it.each<{ isNewConversation: boolean; expected: MailKind[] }>([
    { isNewConversation: true, expected: ['question'] },
    { isNewConversation: false, expected: ['question', 'signed-in'] },
  ])(
    'stores $expected when a reset, new $isNewConversation, lands before the sign-in send',
    async ({ isNewConversation, expected }) => {
      const test = freeable();
      await settle();
      test.block('signIn');
      await test.ask(OTHER, WORKER);

      test.chatSessions.set(WORKER, restingInfo(WORKER));
      test.harness.emit('chat.unblocked', {
        sessionId: WORKER,
        reason: 'signIn',
      });
      test.harness.emit('chat.contextReset', {
        sessionId: WORKER,
        isNewConversation,
      });
      await settle();

      expect(await test.storedKinds()).toEqual(expected);
      expect((await test.writes()).flat()).toContain('question');
      await test.harness.stop();
    },
  );

  it('undoneSwap_KeepsOwedMail', async () => {
    const store = createMemoryMailStore();
    for (const [id, kind] of [
      [1, 'question'],
      [2, 'signed-in'],
    ] as const) {
      await store.appendMessage(
        mailMessage({ id, kind, to: [WORKER], toTitles: ['Worker'] }),
      );
    }
    const test = freeable({ store });
    test.block('limit');
    await settle();
    const moveTo = (hostSessionId: string) =>
      test.harness.emit('sessions.hostSessionChanged', {
        id: WORKER,
        info: {
          sessionId: hostSessionId,
          projectDir: '/r/app',
          harness: 'claude',
          rowId: WORKER,
        },
        carried: true,
      });

    moveTo('host-new');
    test.harness.emit('chat.contextReset', {
      sessionId: WORKER,
      isNewConversation: false,
    });
    test.harness.emit('chat.processStarted', { sessionId: WORKER });
    moveTo('host-old');
    test.harness.emit('chat.processStarted', { sessionId: WORKER });
    await settle();
    const writesWhileBlocked = await test.writes();
    await test.unblock('limit');
    await test.unblock('limit');

    expect(writesWhileBlocked).toEqual([]);
    expect(await test.writes()).toEqual([['question', 'signed-in']]);
    await test.harness.stop();
  });

  it('stores one sign-in message for two sign-ins in a row', async () => {
    const test = freeable({ turn: null });
    await settle();

    for (let heard = 0; heard < 2; heard += 1) {
      test.harness.emit('chat.unblocked', {
        sessionId: WORKER,
        reason: 'signIn',
      });
    }
    await settle();

    expect(await test.storedKinds()).toEqual(['signed-in']);
    await test.harness.stop();
  });

  it('sends a sign-in heard before the mail loaded', async () => {
    const loading = deferred<void>();
    const store = createMemoryMailStore();
    const test = freeable({
      store: {
        ...store,
        load: async () => {
          await loading.promise;
          return store.load();
        },
      },
    });

    test.harness.emit('chat.unblocked', {
      sessionId: WORKER,
      reason: 'signIn',
    });
    loading.resolve();
    await settle();

    expect(await store.load()).toMatchObject({
      messages: [{ kind: 'signed-in' }],
    });
    await test.harness.stop();
  });
});

describe('mail of an interrupted row', () => {
  const WORKER = 'row-worker';

  // `row-worker` and `row-other` report to the manager. The user interrupted the
  // manager's turn and `row-worker`'s, then `row-other` asked `row-worker`.
  const interrupted = async () => {
    const sendForReview = vi.fn(
      async (_rowId: string, _message: UserMessage): Promise<number | null> =>
        3,
    );
    const test = startMailbox({
      store: createMemoryMailStore(),
      rowIds: [MANAGER, WORKER, OTHER],
      sendForReview,
    });
    test.managersState.set({
      ...EMPTY_MANAGERS_STATE,
      managers: { [MANAGER]: { answersForms: false } },
      workers: { [WORKER]: MANAGER, [OTHER]: MANAGER },
    });
    await settle();
    test.harness.emit('chat.turnInterrupted', { sessionId: WORKER });
    test.harness.emit('chat.turnInterrupted', { sessionId: MANAGER });
    await test.ask(OTHER, WORKER);
    return {
      ...test,
      writesTo: (rowId: string) =>
        sendForReview.mock.calls.filter(([to]) => to === rowId).length,
    };
  };

  // Breaks if an interrupted worker is started again by the mail it was
  // interrupted over, or the mailbox holds a manager, whose hold is the
  // managers plugin's.
  it('waits for a worker and not for a manager', async () => {
    const test = await interrupted();
    await test.ask(OTHER, MANAGER);

    expect(test.writesTo(WORKER)).toBe(0);
    expect(test.heldCountOf(WORKER)).toBe(1);
    expect(test.writesTo(MANAGER)).toBeGreaterThan(0);
    await test.harness.stop();
  });

  it("leads the user's next message", async () => {
    const test = await interrupted();

    const whileHeld = test.leadIdsOf(WORKER);
    test.harness.emit('chat.userSent', { sessionId: WORKER });
    const afterUser = test.leadIdsOf(WORKER);

    expect(whileHeld).toBeNull();
    expect(afterUser).toHaveLength(1);
    expect(test.writesTo(WORKER)).toBe(0);
    expect(test.heldCountOf(WORKER)).toBeNull();
    await test.harness.stop();
  });

  // Breaks if a message the user sent while the mailbox loads leaves the hold
  // of an earlier run up.
  it('is released by a message sent before the mailbox loaded', async () => {
    const loading = deferred<void>();
    const store = createMemoryMailStore();
    await store.writeHolds([WORKER]);
    const test = startMailbox({
      store: {
        ...store,
        load: async () => {
          await loading.promise;
          return store.load();
        },
      },
      rowIds: [WORKER],
    });

    test.harness.emit('chat.userSent', { sessionId: WORKER });
    loading.resolve();
    await settle();

    expect(test.heldCountOf(WORKER)).toBeNull();
    await test.harness.stop();
  });

  it("goes out with a new message from the worker's manager", async () => {
    const test = await interrupted();

    await test.ask(MANAGER, WORKER);

    expect(test.writesTo(WORKER)).toBe(1);
    expect(test.heldCountOf(WORKER)).toBeNull();
    await test.harness.stop();
  });
});
