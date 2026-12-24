import { describe, expect, it } from 'vitest';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { createHeldReads, type ReadOutcome } from './held-reads';

const settled = () => new Promise((settle) => setImmediate(settle));

const held = (value: string): ReadOutcome<string> => ({
  kind: 'held',
  value,
  line: null,
});

// Reads answered by deferred promises, in start order.
function startReads() {
  const reads: ReturnType<typeof deferred<ReadOutcome<string>>>[] = [];
  const signals: AbortSignal[] = [];
  const changes: [string, string | undefined, string][] = [];
  const unread: string[] = [];
  const clock = { now: 0 };
  const heldReads = createHeldReads<string>({
    read: (_key, signal) => {
      const read = deferred<ReadOutcome<string>>();
      reads.push(read);
      signals.push(signal);
      return read.promise;
    },
    name: (key) => `read ${key}`,
    isSame: (before, after) => before === after,
    now: () => clock.now,
    log: () => undefined,
    changed: (key, before, after) => changes.push([key, before, after]),
    endedUnread: (key) => unread.push(key),
  });
  return { heldReads, reads, signals, changes, unread, clock };
}

describe('createHeldReads', () => {
  // Breaks if a burst of requests starts a read each, or a request during a read is lost or repeated.
  it('request_DuringARead_ReadsOnceMoreAfter', async () => {
    const started = startReads();
    started.heldReads.refresh(['a']);
    started.heldReads.refresh(['a']);
    started.heldReads.ensure(['a']);
    started.heldReads.refresh(['a']);
    expect(started.reads).toHaveLength(1);

    started.reads[0].resolve(held('first'));
    await settled();
    expect({
      reads: started.reads.length,
      value: started.heldReads.valueOf('a'),
    }).toEqual({ reads: 2, value: 'first' });

    started.reads[1].resolve(held('second'));
    await settled();

    expect({
      reads: started.reads.length,
      value: started.heldReads.valueOf('a'),
    }).toEqual({ reads: 2, value: 'second' });
  });

  // Breaks if a failed first read counts as read or `ensure` never retries it, or a failed read after a good one
  // drops its value.
  it.each<{
    case: string;
    first: ReadOutcome<string> | Error;
    second: ReadOutcome<string> | Error;
    value: string | undefined;
  }>([
    {
      case: 'rejected first, then good',
      first: new Error('boom'),
      second: held('v2'),
      value: 'v2',
    },
    {
      case: 'kept first, then good',
      first: { kind: 'kept', line: 'kept' },
      second: held('v2'),
      value: 'v2',
    },
    {
      case: 'rejected first, then rejected',
      first: new Error('boom'),
      second: new Error('boom again'),
      value: undefined,
    },
    {
      case: 'good, then rejected',
      first: held('v1'),
      second: new Error('boom'),
      value: 'v1',
    },
    {
      case: 'good, then kept',
      first: held('v1'),
      second: { kind: 'kept', line: 'kept' },
      value: 'v1',
    },
  ])('failedRead_FirstRetriedAndLastGoodKept ($case)', async (row) => {
    const started = startReads();
    const answer = (
      read: (typeof started.reads)[number],
      outcome: ReadOutcome<string> | Error,
    ) => {
      if (outcome instanceof Error) {
        read.reject(outcome);
      } else {
        read.resolve(outcome);
      }
    };
    const firstFailed = row.first instanceof Error || row.first.kind === 'kept';
    started.heldReads.ensure(['a']);
    answer(started.reads[0], row.first);
    await settled();

    // `ensure` reads again only a key whose every read failed; `refresh` reads any listed key.
    if (firstFailed) {
      started.heldReads.ensure(['a']);
    } else {
      started.heldReads.ensure(['a']);
      expect(started.reads).toHaveLength(1);
      started.heldReads.refresh(['a']);
    }
    answer(started.reads[1], row.second);
    await settled();

    expect({
      reads: started.reads.length,
      value: started.heldReads.valueOf('a'),
      isSettled: started.heldReads.isSettled('a'),
    }).toEqual({ reads: 2, value: row.value, isSettled: true });
  });

  // Breaks if `follow` reads a key again whose value still stands, or leaves be one whose last read failed or whose
  // value is past its time; if it keeps an unlisted key; or if `reread` misses a read key or starts an unread one.
  it.each<{
    case: string;
    first: ReadOutcome<string>;
    now?: number;
    act: (reads: ReturnType<typeof startReads>['heldReads']) => void;
    reads: number;
    value?: string;
  }>([
    {
      case: 'follow, a value that stands',
      first: held('v1'),
      act: (reads) => reads.follow(['a']),
      reads: 1,
    },
    {
      case: 'follow, before its time',
      first: { ...held('v1'), goodUntil: 50 } as ReadOutcome<string>,
      now: 49,
      act: (reads) => reads.follow(['a']),
      reads: 1,
    },
    {
      case: 'follow, at its time, once',
      first: { ...held('v1'), goodUntil: 50 } as ReadOutcome<string>,
      now: 50,
      act: (reads) => {
        reads.follow(['a']);
        reads.follow(['a']);
      },
      reads: 2,
    },
    {
      case: 'follow, another key dropped and one new',
      first: held('v1'),
      act: (reads) => reads.follow(['b']),
      reads: 2,
      value: 'none',
    },
    {
      case: 'reread, the key',
      first: held('v1'),
      act: (reads) => reads.reread('a'),
      reads: 2,
    },
    {
      case: 'reread, every key',
      first: held('v1'),
      act: (reads) => reads.reread(null),
      reads: 2,
    },
    {
      case: 'reread, a key never read',
      first: held('v1'),
      act: (reads) => reads.reread('b'),
      reads: 1,
    },
  ])('followAndReread ($case)', async ({ first, now, act, reads, value }) => {
    const started = startReads();
    started.heldReads.follow(['a']);
    started.reads[0].resolve(first);
    await settled();
    started.clock.now = now ?? 0;

    act(started.heldReads);
    for (const read of started.reads.slice(1)) {
      read.resolve(held('v1'));
    }
    await settled();

    expect({
      reads: started.reads.length,
      value: started.heldReads.valueOf('a') ?? 'none',
    }).toEqual({ reads, value: value ?? 'v1' });
  });

  it('follow_AfterAFailedReread_ReadsAgain', async () => {
    const started = startReads();
    started.heldReads.follow(['a']);
    started.reads[0].resolve(held('v1'));
    await settled();
    started.heldReads.reread('a');
    started.reads[1].resolve({ kind: 'kept', line: 'timed out' });
    await settled();

    started.heldReads.follow(['a']);
    started.reads[2].resolve(held('v2'));
    await settled();

    expect(started.heldReads.valueOf('a')).toBe('v2');
  });

  it('endedUnread_OnlyAFirstReadWithNoValue', async () => {
    const started = startReads();
    const kept: ReadOutcome<string> = { kind: 'kept', line: 'kept' };
    started.heldReads.ensure(['a', 'b', 'c']);
    const whileReading = [...started.unread];
    started.reads[0].resolve(kept);
    started.reads[1].resolve(held('v1'));
    started.reads[2].reject(new Error('boom'));
    await settled();
    const afterFirst = [...started.unread];

    started.heldReads.refresh(['a', 'b', 'c']);
    for (const read of started.reads.slice(3)) {
      read.resolve(kept);
    }
    await settled();

    expect({ whileReading, afterFirst, later: started.unread }).toEqual({
      whileReading: [],
      afterFirst: ['a', 'c'],
      later: ['a', 'c'],
    });
  });

  // Breaks if a refresh that forgets a key mid-read still reads it again after, or holds what that read found.
  it('refresh_ForgettingAKeyMidRead_DropsItsRepeatAndHoldsNothing', async () => {
    const started = startReads();
    started.heldReads.refresh(['a']);
    started.heldReads.refresh(['a']);

    started.heldReads.refresh([]);
    started.reads[0].resolve(held('late'));
    await settled();

    expect({
      reads: started.reads.length,
      value: started.heldReads.valueOf('a'),
      isSettled: started.heldReads.isSettled('a'),
      changes: started.changes,
    }).toEqual({ reads: 1, value: undefined, isSettled: false, changes: [] });
  });

  // Breaks if dispose leaves a read's signal live, or a read settling after it is held or reads again.
  it('dispose_AbortsTheReadAndHoldsNothingAfter', async () => {
    const started = startReads();
    started.heldReads.refresh(['a']);
    started.heldReads.refresh(['a']);

    started.heldReads.dispose();
    started.reads[0].resolve(held('late'));
    await settled();
    started.heldReads.refresh(['a']);

    expect({
      aborted: started.signals[0].aborted,
      reads: started.reads.length,
      value: started.heldReads.valueOf('a'),
      changes: started.changes,
    }).toEqual({ aborted: true, reads: 1, value: undefined, changes: [] });
  });
});
