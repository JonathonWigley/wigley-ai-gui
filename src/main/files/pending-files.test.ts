import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Files } from '../../contracts/files';
import { createMemoryFiles } from '../../shared/memory-files';
import { READ_HOLD_MS, trackPendingFiles } from './pending-files';

const LONG_MS = READ_HOLD_MS * 100;

// A read and a write that wait for the test to end them, and whether the wait on them has settled.
function startPending() {
  const reading = Promise.withResolvers<string>();
  const writing = Promise.withResolvers<void>();
  const base: Files = {
    ...createMemoryFiles(),
    read: () => reading.promise,
    write: () => writing.promise,
  };
  const pending = trackPendingFiles(base);
  let isSettled = false;
  const settle = () => {
    void pending.settled().then(() => {
      isSettled = true;
    });
  };
  return { pending, reading, writing, settle, isSettled: () => isSettled };
}

describe('trackPendingFiles', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // Breaks if a write nobody awaits is dropped after some time, or a failed one holds the quit for good.
  it.each(['written', 'failed'] as const)(
    'settled_AWriteNobodyAwaits_HoldsUntilItIs_%s',
    async (end) => {
      const { pending, writing, settle, isSettled } = startPending();
      void pending.files.write('/notes/a.md', 'text').catch(() => undefined);
      settle();
      await vi.advanceTimersByTimeAsync(LONG_MS);
      const whileWriting = {
        isSettled: isSettled(),
        changes: pending.changes(),
      };
      if (end === 'written') {
        writing.resolve();
      } else {
        writing.reject(new Error('disk full'));
      }
      await vi.advanceTimersByTimeAsync(LONG_MS);

      expect({
        whileWriting,
        isSettled: isSettled(),
        changes: pending.changes(),
      }).toEqual({
        whileWriting: { isSettled: false, changes: ['write /notes/a.md'] },
        isSettled: true,
        changes: [],
      });
    },
  );

  // Breaks if a save that reads before it writes is cut between the two.
  it('settled_ASaveThatReadsFirst_HoldsForItsWrite', async () => {
    const { pending, reading, writing, settle, isSettled } = startPending();
    void pending.files
      .read('/notes/a.md')
      .then((text) => text.trim())
      .then((text) => pending.files.write('/notes/a.md', text));
    settle();
    await vi.advanceTimersByTimeAsync(READ_HOLD_MS / 2);
    reading.resolve('text');
    await vi.advanceTimersByTimeAsync(LONG_MS);
    const whileWriting = isSettled();
    writing.resolve();
    await vi.advanceTimersByTimeAsync(LONG_MS);

    expect([whileWriting, isSettled()]).toEqual([false, true]);
  });

  // Breaks if a read that never ends holds the quit for good.
  it('settled_AReadThatNeverEnds_LetsGoAfterTheReadHold', async () => {
    const { pending, settle, isSettled } = startPending();
    void pending.files.read('/slow.jsonl');
    settle();
    await vi.advanceTimersByTimeAsync(READ_HOLD_MS / 2);
    const during = isSettled();
    await vi.advanceTimersByTimeAsync(READ_HOLD_MS);

    expect([during, isSettled()]).toEqual([false, true]);
  });
});
