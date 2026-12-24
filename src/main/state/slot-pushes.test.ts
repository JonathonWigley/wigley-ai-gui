import { describe, expect, it } from 'vitest';
import type { SlotChange, SlotKey } from '../../contracts/state';
import { createSlotStore } from '../../shared/state/slot-store';
import { createSlotHolder } from './slot-holder';
import { createSlotPushes } from './slot-pushes';

const value = (next: unknown): SlotChange => ({
  id: 'p.v',
  kind: 'value',
  value: next,
});
const keyed = (key: string, next: unknown, id = 'p.k'): SlotChange => ({
  id,
  kind: 'keyed',
  key,
  value: next,
});
const put = (item: string): SlotChange => ({
  id: 'p.l',
  kind: 'list',
  key: 'a',
  change: { kind: 'put', item: { id: item } },
});
const cleared: SlotChange = { id: 'p.k', kind: 'cleared' };

function recorded() {
  const sent: [number, SlotChange][] = [];
  const pushes = createSlotPushes((seq, change) => sent.push([seq, change]));
  return { pushes, sent };
}

describe('createSlotPushes', () => {
  it.each<[string, SlotChange[], number[]]>([
    ['ValueWrittenOften', [value(1), value(2), value(3), value(4)], [1, 4]],
    [
      'KeyedEntryWrittenOften',
      [keyed('a', 1), keyed('a', 2), keyed('a', 3)],
      [1, 3],
    ],
    [
      'DeleteBetweenWrites',
      [
        keyed('a', 1),
        keyed('a', 2),
        keyed('a', 3),
        keyed('a', undefined),
        keyed('a', 4),
        keyed('a', 5),
        keyed('a', 6),
      ],
      [1, 3, 4, 5, 7],
    ],
    [
      'ValueSetToUndefinedBetweenWrites',
      [value(1), value(undefined), value(2), value(3), value(4)],
      [1, 2, 3, 5],
    ],
    [
      'ClearedBetweenWrites',
      [
        keyed('a', 1),
        keyed('b', 1),
        keyed('a', 2),
        cleared,
        keyed('a', 3),
        keyed('b', 2),
        keyed('a', 4),
        keyed('a', 5),
      ],
      [1, 2, 3, 4, 5, 6, 8],
    ],
    [
      'KeysAndSlotsInterleaved',
      [
        keyed('a', 1),
        keyed('b', 1),
        keyed('a', 1, 'q.k'),
        keyed('a', 2),
        keyed('b', 2),
        keyed('a', 3),
        keyed('b', 3),
      ],
      [1, 2, 3, 6, 7],
    ],
    ['ListPuts', [put('x'), put('x'), put('x')], [1, 2, 3]],
  ])('flush_%s_SendsInSeqOrder', (_name, changes, seqs) => {
    const { pushes, sent } = recorded();

    changes.forEach((change, index) => pushes.push(index + 1, change));
    pushes.flush();

    expect(sent).toEqual(seqs.map((seq) => [seq, changes[seq - 1]]));
  });

  it('push_NoFlushCall_SendsInAMicrotask', async () => {
    const { pushes, sent } = recorded();

    pushes.push(1, value(1));
    pushes.push(2, value(2));
    expect(sent).toEqual([]);
    await Promise.resolve();

    expect(sent).toEqual([
      [1, value(1)],
      [2, value(2)],
    ]);
  });

  it('flush_BeforeTheMicrotask_SendsAtOnceAndOnce', async () => {
    const { pushes, sent } = recorded();

    pushes.push(1, value(1));
    pushes.flush();
    expect(sent).toEqual([[1, value(1)]]);
    pushes.flush();
    await Promise.resolve();

    expect(sent).toEqual([[1, value(1)]]);
  });

  it('push_AfterASendThrew_StillSends', () => {
    const sent: number[] = [];
    const pushes = createSlotPushes((seq) => {
      if (seq === 1) {
        throw new Error('no page');
      }
      sent.push(seq);
    });
    pushes.push(1, value(1));
    expect(() => pushes.flush()).toThrow('no page');

    pushes.push(2, value(2));
    pushes.flush();

    expect(sent).toEqual([2]);
  });

  it('pageMirror_FedGroupedPushes_EndsAsOneFedEveryPush', () => {
    const every = createSlotStore(() => {});
    const grouped = createSlotStore(() => {});
    const pushes = createSlotPushes((_seq, change) =>
      grouped.applyRemote(change),
    );
    const holder = createSlotHolder(
      () => {},
      (seq, change) => {
        every.applyRemote(change);
        pushes.push(seq, change);
      },
    );
    const slot: SlotKey<number, 'main', 'p'> = {
      id: 'p.v',
      process: 'main',
      kind: 'value',
    };
    const count = holder.store.publish(slot);
    const rows = holder.store.publish<number>({
      id: 'q.k',
      process: 'main',
      kind: 'keyed',
    });
    const lists = holder.store.publish<{ id: string; n: number }>({
      id: 'p.l',
      process: 'main',
      kind: 'list',
    });

    for (let n = 0; n < 5; n += 1) {
      count.set(n);
      rows.set('b', n);
      rows.set('a', n);
      lists.put('a', { id: `${n % 2}`, n });
    }
    rows.delete('b');
    rows.set('b', 9);
    rows.set('a', 9);
    count.dispose();
    lists.dispose();
    holder.clearOwner('p');
    pushes.flush();

    expect(grouped.snapshot()).toEqual(every.snapshot());
  });
});
