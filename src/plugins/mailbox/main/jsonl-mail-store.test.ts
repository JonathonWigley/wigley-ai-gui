import { beforeEach, describe, expect, it } from 'vitest';
import { readIfPresent } from '../../../contracts/files';
import {
  createMemoryFiles,
  type MemoryFiles,
} from '../../../shared/memory-files';
import type { StoppedWorker } from '../contract';
import { createJsonlMailStore } from './jsonl-mail-store';
import {
  HOLDS_FILE,
  type MailStore,
  MESSAGES_FOLDER,
  RECEIPTS_FOLDER,
  SEQUENCE_FILE,
} from './mail-store';
import {
  describeMailStoreContract,
  localAt,
  mailMessage,
  receipt,
  stoppedWorker,
} from './mail-store.test-support';

const DAY_FILE = `${MESSAGES_FOLDER}/2026-12-04.jsonl`;

const lineOf = (value: unknown) => JSON.stringify(value) + '\n';

let files: MemoryFiles;
let logged: string[];
let store: MailStore;

// Another store over the same files, as the next app run opens them.
function reopened(): MailStore {
  return createJsonlMailStore({ files, log: () => {} });
}

beforeEach(() => {
  files = createMemoryFiles();
  logged = [];
  store = createJsonlMailStore({
    files,
    log: (message) => logged.push(message),
  });
});

describe('createJsonlMailStore', () => {
  describeMailStoreContract({ current: () => store, reopened });

  it('load_CutLastLine_SkippedAndNextAppendStartsAFreshLine', async () => {
    const first = mailMessage({ id: 1 });
    const cut = '{"id":2,"at":17';
    await files.write(DAY_FILE, lineOf(first) + cut);
    const third = mailMessage({ id: 3 });

    const loaded = await store.load();
    await store.appendMessage(third);

    expect(loaded.messages).toEqual([first]);
    expect(logged).toEqual([expect.stringContaining(`${DAY_FILE} line 2 `)]);
    expect(await files.read(DAY_FILE)).toBe(
      lineOf(first) + cut + '\n' + lineOf(third),
    );
    expect((await reopened().load()).messages).toEqual([first, third]);
  });

  it.each([
    { name: 'a line that is not JSON', line: 'not json' },
    {
      name: 'an unknown kind',
      line: JSON.stringify(mailMessage({ id: 2, kind: 'shout' as never })),
    },
    {
      name: 'data naming another kind',
      line: JSON.stringify(
        mailMessage({
          id: 2,
          kind: 'worker-ended',
          data: { kind: 'role-changed', role: null, isManager: false },
        }),
      ),
    },
    { name: 'an id of 0', line: JSON.stringify(mailMessage({ id: 0 })) },
    {
      name: 'a sender with no title',
      line: JSON.stringify(
        mailMessage({
          id: 2,
          from: { agent: { rowId: 'row-ann', agentId: null } as never },
        }),
      ),
    },
    {
      name: 'a repeated id',
      line: JSON.stringify(mailMessage({ id: 1, body: 'again' })),
    },
  ])('load_BrokenMessageLine_SkippedAndLogged: $name', async ({ line }) => {
    const first = mailMessage({ id: 1 });
    const third = mailMessage({ id: 3 });
    await files.write(DAY_FILE, lineOf(first) + line + '\n' + lineOf(third));

    const loaded = await store.load();

    expect(loaded.messages).toEqual([first, third]);
    expect(logged).toHaveLength(1);
  });

  it('load_MessagesOfRemovedKinds_SkippedWithOneLogLine', async () => {
    const first = mailMessage({ id: 1 });
    const removed = [
      { kind: 'link-changed', managerRowId: null, managerTitle: 'Harness' },
      { kind: 'standing-changed', nodes: ['harness'] },
      { kind: 'decisions-pinned', domains: ['harness'] },
    ].map((data, index) =>
      mailMessage({
        id: index + 2,
        kind: data.kind as never,
        data: data as never,
      }),
    );
    await files.write(DAY_FILE, [first, ...removed].map(lineOf).join(''));
    const receipts = [1, 2, 3, 4].map((messageId) => receipt({ messageId }));
    await files.write(
      `${RECEIPTS_FOLDER}/2026-12-04.jsonl`,
      receipts.map(lineOf).join(''),
    );

    const loaded = await store.load();

    expect(loaded).toEqual({ messages: [first], receipts, holds: [] });
    expect(logged).toEqual([
      '3 messages of kinds the app no longer has skipped',
    ]);
    expect(await store.nextId()).toBe(5);
  });

  // Breaks if a worker event saved before stop events carried facts loads
  // without them, or with facts made up.
  it.each([
    {
      kind: 'worker-stopped' as const,
      extra: { needsManager: true, waitingOn: null, refusal: null },
    },
    { kind: 'worker-ended' as const, extra: {} },
    { kind: 'worker-stalled' as const, extra: { minutes: 30, running: 1 } },
  ])(
    'load_WorkerEventSavedBeforeFacts_ReadsBackWithNone: $kind',
    async ({ kind, extra }) => {
      const worker = stoppedWorker('row-w1');
      const savedWorker: Partial<StoppedWorker> = { ...worker };
      delete savedWorker.facts;
      delete savedWorker.gate;
      delete savedWorker.flagged;
      const saved = mailMessage({
        id: 1,
        from: { app: 'managers' },
        kind,
        data: { kind, worker: savedWorker, ...extra } as never,
      });
      await files.write(DAY_FILE, lineOf(saved));

      const loaded = await store.load();

      expect(loaded.messages).toEqual([
        { ...saved, data: { kind, worker, ...extra } },
      ]);
    },
  );

  // Breaks if a stop event saved before it carried a refusal loads without
  // one, its worker's facts being set already.
  it('load_StopSavedBeforeRefusal_ReadsBackWithNone', async () => {
    const data = {
      kind: 'worker-stopped' as const,
      worker: stoppedWorker('row-w1'),
      needsManager: true,
      terminal: null,
      waitingOn: null,
    };
    const saved = mailMessage({
      id: 1,
      from: { app: 'managers' },
      kind: 'worker-stopped',
      data: data as never,
    });
    await files.write(DAY_FILE, lineOf(saved));

    const loaded = await store.load();

    expect(loaded.messages).toEqual([
      { ...saved, data: { ...data, refusal: null } },
    ]);
  });

  it('load_BrokenReceiptLine_SkippedAndLogged', async () => {
    const path = `${RECEIPTS_FOLDER}/2026-12-04.jsonl`;
    const kept = receipt();
    await files.write(
      path,
      lineOf({ ...receipt(), state: 'lost' }) + lineOf(kept),
    );

    const loaded = await store.load();

    expect(loaded.receipts).toEqual([kept]);
    expect(logged).toEqual([expect.stringContaining(`${path} line 1 `)]);
  });

  it('append_MessageAt2359AndReceiptAt0001_LandInTwoDays', async () => {
    await store.appendMessage(mailMessage({ id: 1, at: localAt(4, 23, 59) }));
    await store.appendReceipt(receipt({ messageId: 1, at: localAt(5, 0, 1) }));

    expect(await store.days()).toEqual({
      messages: ['2026-12-04'],
      receipts: ['2026-12-05'],
    });
  });

  it('nextId_SequenceBehindTheMessages_ContinuesFromTheMessages', async () => {
    await files.write(
      DAY_FILE,
      lineOf(mailMessage({ id: 40 })) + lineOf(mailMessage({ id: 41 })),
    );
    await files.write(SEQUENCE_FILE, JSON.stringify({ next: 40 }));

    await store.load();
    const id = await store.nextId();

    expect(id).toBe(42);
    expect(JSON.parse(await files.read(SEQUENCE_FILE))).toEqual({ next: 43 });
  });

  it('nextId_BeforeLoad_ThrowsAndHandsOutNoId', async () => {
    await files.write(DAY_FILE, lineOf(mailMessage({ id: 40 })));

    await expect(store.nextId()).rejects.toThrow('before load');
    expect(await readIfPresent(files, SEQUENCE_FILE)).toBeNull();
  });

  it.each([
    { name: 'not JSON', sequence: '{"next":', holds: '["row-a",' },
    {
      name: 'the wrong shape',
      sequence: JSON.stringify({ next: 0 }),
      holds: JSON.stringify({ rows: ['row-a'] }),
    },
  ])(
    'load_UnreadableSequenceAndHolds_IdsContinueAndNoHolds: $name',
    async ({ sequence, holds }) => {
      await files.write(DAY_FILE, lineOf(mailMessage({ id: 5 })));
      await files.write(SEQUENCE_FILE, sequence);
      await files.write(HOLDS_FILE, holds);

      const loaded = await store.load();
      const id = await store.nextId();

      expect(loaded.holds).toEqual([]);
      expect(id).toBe(6);
      expect(logged).toEqual(
        expect.arrayContaining([
          expect.stringContaining('sequence.json unreadable'),
          expect.stringContaining('holds.json unreadable'),
        ]),
      );
      expect(await files.read(HOLDS_FILE)).toBe(holds);
    },
  );
});
