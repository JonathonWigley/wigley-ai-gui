import { describe, expect, it, vi } from 'vitest';
import type { UserMessage } from '../../../contracts/agent';
import {
  deferred,
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { createSlotStore } from '../../../shared/state/slot-store';
import {
  type ChatMainExports,
  type ChatSessionInfo,
  chatMainKey,
  chatSessionSlot,
} from '../../chat/contract';
import {
  type SessionsMainExports,
  sessionsMainKey,
  sessionsRowsSlot,
} from '../../sessions/contract';
import { sessionRow } from '../../sessions/contract.test-support';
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
    held: null,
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
    seeded.store = store;
    const state = createSlotStore(() => undefined);
    const rows = state.publish(sessionsRowsSlot);
    const chatSessions = state.publish(chatSessionSlot);
    for (const rowId of ['row-resting', 'row-held']) {
      rows.set(rowId, sessionRow(rowId));
      chatSessions.set(rowId, restingInfo(rowId));
    }
    const restored = deferred<void>();
    const sendForReview = vi.fn(
      async (_rowId: string, _message: UserMessage): Promise<number | null> =>
        3,
    );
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
              restored: () => restored.promise,
              sendForReview,
              sendIntoTurn: async () => true,
              addSendPrefix: () => ({ dispose() {} }),
              addInstructions: () => ({ dispose() {} }),
            }) as unknown as ChatMainExports,
        ),
      ],
      state,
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
});
