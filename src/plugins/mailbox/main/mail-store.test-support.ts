import { describe, expect, it } from 'vitest';
import type { MailMessage, Receipt, StoppedWorker } from '../contract';
import type { MailStore } from './mail-store';

// Epoch milliseconds of local December `day`, 2026, at `hour`:`minute`.
export function localAt(day: number, hour: number, minute: number): number {
  return new Date(2026, 11, day, hour, minute).getTime();
}

// A note from Ann's main agent to Bo, every optional field empty.
export function mailMessage(fields: Partial<MailMessage> = {}): MailMessage {
  return {
    id: 1,
    at: localAt(4, 10, 0),
    from: { agent: { rowId: 'row-ann', agentId: null, title: 'Ann' } },
    to: ['row-bo'],
    toTitles: ['Bo'],
    copies: [],
    kind: 'note',
    subject: 'hello',
    body: 'hello',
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

// Bo's `queued` receipt for message 1.
export function receipt(fields: Partial<Receipt> = {}): Receipt {
  return {
    messageId: 1,
    rowId: 'row-bo',
    state: 'queued',
    at: localAt(4, 10, 0),
    turn: null,
    copy: false,
    reason: null,
    ...fields,
  };
}

export function stoppedWorker(rowId: string): StoppedWorker {
  return {
    rowId,
    title: 'Form Filter',
    project: 'app',
    workflow: 'make',
    stage: 'review',
    replyLines: ['Done with the review.'],
    hookLines: [],
    facts: null,
    gate: null,
    flagged: 0,
  };
}

// A `worker-stopped` event from the managers plugin, every field set.
function eventMessage(id: number, at: number): MailMessage {
  return mailMessage({
    id,
    at,
    from: { app: 'managers' },
    to: ['row-mgr'],
    toTitles: ['Manager'],
    kind: 'worker-stopped',
    subject: 'Form Filter stopped',
    body: 'Form Filter stopped.\nDone with the review.',
    refs: [
      { type: 'file', value: 'src/form.ts' },
      { type: 'message', value: '3' },
    ],
    important: true,
    key: 'stop:row-w1:4',
    data: {
      kind: 'worker-stopped',
      worker: stoppedWorker('row-w1'),
      needsManager: false,
      terminal: null,
      waitingOn: 'own-work',
      refusal: null,
    },
  });
}

// A question from a subagent, every field set.
function questionMessage(id: number, at: number): MailMessage {
  return mailMessage({
    id,
    at,
    from: { agent: { rowId: 'row-w1', agentId: 'agent-7', title: 'Worker' } },
    to: ['row-w2', 'row-w3'],
    toTitles: ['Two', 'Three'],
    copies: ['row-mgr'],
    kind: 'question',
    subject: 'Which file?',
    body: 'Which file?\nThe form or the hub.',
    replyTo: 2,
    forwardOf: 1,
    answerBy: 15,
    onNoAnswer: 'I take the form',
  });
}

// The behaviour every `MailStore` adapter shares. `current` returns the store
// under test and `reopened` the store the next app run opens over the same
// data, each called inside a test.
export function describeMailStoreContract(subject: {
  current(): MailStore;
  reopened(): MailStore;
}): void {
  describe('MailStore contract', () => {
    it('append_ThenLoad_ReturnsEverythingInOrder', async () => {
      const store = subject.current();
      const first = mailMessage({ id: 1, at: localAt(3, 23, 59) });
      const event = eventMessage(2, localAt(4, 0, 1));
      const question = questionMessage(3, localAt(4, 9, 0));
      const receipts = [
        receipt({ messageId: 1, at: localAt(3, 23, 59) }),
        receipt({
          messageId: 1,
          state: 'delivered',
          at: localAt(4, 0, 2),
          turn: 4,
        }),
        receipt({
          messageId: 3,
          rowId: 'row-mgr',
          state: 'dropped',
          at: localAt(4, 9, 1),
          copy: true,
          reason: 'the session was closed',
        }),
      ];

      for (const message of [first, event, question]) {
        await store.appendMessage(message);
      }
      for (const each of receipts) {
        await store.appendReceipt(each);
      }
      await store.writeHolds(['row-mgr', 'row-ann']);
      await store.settled();

      expect(await subject.reopened().load()).toEqual({
        messages: [first, event, question],
        receipts,
        holds: ['row-mgr', 'row-ann'],
      });
    });

    it('nextId_RisesAcrossAReload', async () => {
      const store = subject.current();
      await store.load();
      const first = await store.nextId();
      const second = await store.nextId();
      await store.appendMessage(mailMessage({ id: second }));
      await store.settled();

      const reopened = subject.reopened();
      await reopened.load();
      const third = await reopened.nextId();

      expect(second).toBeGreaterThan(first);
      expect(third).toBeGreaterThan(second);
    });

    it('days_ListsTheDayFilesWritten', async () => {
      const store = subject.current();
      await store.appendMessage(mailMessage({ id: 1, at: localAt(5, 8, 0) }));
      await store.appendMessage(mailMessage({ id: 2, at: localAt(3, 8, 0) }));
      await store.appendReceipt(receipt({ at: localAt(4, 8, 0) }));

      expect(await store.days()).toEqual({
        messages: ['2026-12-03', '2026-12-05'],
        receipts: ['2026-12-04'],
      });
    });

    it('deleteDays_RemovesOnlyTheNamedDays', async () => {
      const store = subject.current();
      const early = mailMessage({ id: 1, at: localAt(3, 8, 0) });
      const late = mailMessage({ id: 2, at: localAt(4, 8, 0) });
      const earlyReceipt = receipt({ messageId: 1, at: localAt(3, 8, 0) });
      const lateReceipt = receipt({ messageId: 2, at: localAt(4, 8, 0) });
      await store.appendMessage(early);
      await store.appendMessage(late);
      await store.appendReceipt(earlyReceipt);
      await store.appendReceipt(lateReceipt);

      await store.deleteDays({
        messages: ['2026-12-03'],
        receipts: ['2026-12-04'],
      });

      expect(await store.days()).toEqual({
        messages: ['2026-12-04'],
        receipts: ['2026-12-03'],
      });
      const loaded = await subject.reopened().load();
      expect(loaded.messages).toEqual([late]);
      expect(loaded.receipts).toEqual([earlyReceipt]);
    });
  });
}
