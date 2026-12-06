import { describe, expect, it, vi } from 'vitest';
import type { UserMessage } from '../../../contracts/agent';
import {
  deferred,
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { createSlotStore } from '../../../shared/state/slot-store';
import {
  type ChatMainEvents,
  type ChatMainExports,
  type ChatSessionInfo,
  chatMainKey,
  chatSessionSlot,
} from '../../chat/contract';
import {
  EMPTY_MANAGERS_STATE,
  managersStateSlot,
} from '../../managers/contract';
import {
  type SessionsMainExports,
  sessionsMainKey,
  sessionsRowsSlot,
} from '../../sessions/contract';
import { sessionRow } from '../../sessions/contract.test-support';
import { mailboxViewsSlot } from '../contract';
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
    chatOnly: false,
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
  seeded.store = options.store;
  const state = createSlotStore(() => undefined);
  const rows = state.publish(sessionsRowsSlot);
  const chatSessions = state.publish(chatSessionSlot);
  const managersState = state.publish(managersStateSlot);
  managersState.set(EMPTY_MANAGERS_STATE);
  for (const rowId of options.rowIds) {
    rows.set(rowId, sessionRow(rowId));
    chatSessions.set(rowId, restingInfo(rowId));
  }
  const harness = startMainPart(mailboxMainPart, {
    dependencies: [
      fakeDependency(
        sessionsMainKey,
        () =>
          ({
            titles: () => null,
            label: (rowId: string) => rowId,
            contributeTools: () => ({ dispose() {} }),
          }) as unknown as SessionsMainExports,
      ),
      fakeDependency(
        chatMainKey,
        () =>
          ({
            profileOf: () => 'work',
            restored: () => options.restored ?? Promise.resolve(),
            sendForReview: options.sendForReview ?? (async () => 3),
            sendIntoTurn: async () => true,
            addSendPrefix: () => ({ dispose() {} }),
            addInstructions: () => ({ dispose() {} }),
          }) as unknown as ChatMainExports,
      ),
    ],
    state,
  });
  const repliesOf = (rowId: string) =>
    state.read(mailboxViewsSlot, 'test').get(rowId)?.replies;
  return { harness, managersState, repliesOf };
}

const MANAGER = 'row-mgr';
const OTHER = 'row-other';

// Mail the manager took in at turns 3 and 4, oldest first, then a message to
// both rows that the other took in at turn 4 and the manager at turn 2.
async function storeTakenInByTurn(): Promise<MailStore> {
  const store = createMemoryMailStore();
  const takenIn: {
    id: number;
    to: string[];
    turns: Record<string, number>;
  }[] = [
    { id: 1, to: [MANAGER], turns: { [MANAGER]: 3 } },
    { id: 2, to: [MANAGER], turns: { [MANAGER]: 4 } },
    { id: 3, to: [MANAGER], turns: { [MANAGER]: 4 } },
    { id: 4, to: [MANAGER, OTHER], turns: { [MANAGER]: 2, [OTHER]: 4 } },
  ];
  for (const { id, to, turns } of takenIn) {
    await store.appendMessage(
      mailMessage({ id, to, toTitles: to.map(() => 'Row') }),
    );
    for (const [rowId, turn] of Object.entries(turns)) {
      await store.appendReceipt(
        receipt({ messageId: id, rowId, state: 'delivered', turn }),
      );
    }
  }
  return store;
}

// The manager's turn 4 ending idle, mail alone having started it, with a
// reply, unless `fields` says otherwise.
function turnFinished(
  fields: Partial<ChatMainEvents['turnFinished']>,
): ChatMainEvents['turnFinished'] {
  return {
    sessionId: MANAGER,
    how: 'idle',
    turn: 4,
    stopped: false,
    mailOnly: true,
    mailTurnReply: 'Merged it.',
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

  // Breaks if the reply goes to the oldest message of the turn or to one another row took in at that turn, or is kept
  // for a turn mail alone did not start, a rested turn, a turn with no reply, or a turn that took in no message.
  it.each<{
    case: string;
    event: ChatMainEvents['turnFinished'];
    replies: Record<string, string>;
  }>([
    {
      case: 'an idle mail-only turn with a reply',
      event: turnFinished({}),
      replies: { '3': 'Merged it.' },
    },
    {
      case: 'a turn mail alone did not start',
      event: turnFinished({ mailOnly: false }),
      replies: {},
    },
    {
      case: 'a rested turn',
      event: turnFinished({ how: 'rested' }),
      replies: {},
    },
    {
      case: 'no reply',
      event: turnFinished({ mailTurnReply: null }),
      replies: {},
    },
    {
      case: 'no message taken in at that turn',
      event: turnFinished({ turn: 9 }),
      replies: {},
    },
  ])('reply keeper ($case)', async ({ event, replies }) => {
    const { harness, repliesOf } = startMailbox({
      store: await storeTakenInByTurn(),
      rowIds: [MANAGER, OTHER],
    });
    await settle();

    harness.emit('chat.turnFinished', event);

    expect({
      manager: repliesOf(MANAGER),
      other: repliesOf(OTHER),
    }).toEqual({ manager: replies, other: {} });
    await harness.stop();
  });

  it("reply keeper drops a row's replies at its end", async () => {
    const { harness, managersState, repliesOf } = startMailbox({
      store: await storeTakenInByTurn(),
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
