import { describe, expect, it } from 'vitest';
import { createAttachQueue } from './attach-queue';

function setUp(ranks: Record<string, number> = {}) {
  const queue = createAttachQueue((rowId) => ranks[rowId] ?? 0);
  const asked: string[] = [];
  const gates = new Map<string, PromiseWithResolvers<string>>();
  const add = (rowId: string) =>
    queue.add(rowId, () => {
      asked.push(rowId);
      const gate = Promise.withResolvers<string>();
      gates.set(rowId, gate);
      return gate.promise;
    });
  return { queue, ranks, asked, add, gates };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createAttachQueue', () => {
  it('add_SynchronousRun_RanksThemTogetherAndRunsOneAtATime', async () => {
    const { asked, add, gates } = setUp({ a: 2, b: 1, c: 2, d: 0 });

    const results = ['a', 'b', 'c', 'd'].map(add);
    const askedAtOnce = [...asked];
    await flush();
    const askedFirst = [...asked];
    for (const rowId of ['d', 'b', 'a', 'c']) {
      gates.get(rowId)?.resolve(`${rowId} done`);
      await flush();
    }

    expect(askedAtOnce).toEqual([]);
    expect(askedFirst).toEqual(['d']);
    expect(asked).toEqual(['d', 'b', 'a', 'c']);
    await expect(Promise.all(results)).resolves.toEqual([
      'a done',
      'b done',
      'c done',
      'd done',
    ]);
  });

  it('add_RankChangedWhileWaiting_ReadAtThePick', async () => {
    const { ranks, asked, add, gates } = setUp({ a: 0, b: 2, c: 2 });
    ['a', 'b', 'c'].forEach((rowId) => void add(rowId));
    await flush();

    ranks.c = 1;
    gates.get('a')?.resolve('');
    await flush();

    expect(asked).toEqual(['a', 'c']);
  });

  it('add_Rejected_RejectsAndRunsTheNext', async () => {
    const { asked, add, gates } = setUp();
    const first = add('a');
    void add('b');
    await flush();

    gates.get('a')?.reject(new Error('no'));

    await expect(first).rejects.toThrow('no');
    await flush();
    expect(asked).toEqual(['a', 'b']);
  });

  it('add_SynchronousThrow_RejectsAndRunsTheNext', async () => {
    const { queue, asked, add } = setUp();
    const first = queue.add('x', () => {
      throw new Error('thrown');
    });
    void add('a');

    await expect(first).rejects.toThrow('thrown');
    await flush();
    expect(asked).toEqual(['a']);
  });

  it('add_AfterTheQueueRanDry_StartsAgain', async () => {
    const { asked, add, gates } = setUp();
    void add('a');
    await flush();
    gates.get('a')?.resolve('');
    await flush();

    void add('b');
    await flush();

    expect(asked).toEqual(['a', 'b']);
  });
});
