import { describe, expect, it } from 'vitest';
import { createRestartGate } from './restart-gate';

const OWNER = 'row-w';

function setUp() {
  const loaded = Promise.withResolvers<void>();
  const restored = Promise.withResolvers<void>();
  const presenters = Promise.withResolvers<void>();
  const asked: string[] = [];
  const settles = new Map<string, () => void>();
  let presentIn: string | null = null;
  const gate = createRestartGate({
    loaded: loaded.promise,
    chat: {
      restored: () => restored.promise,
      settled: (sessionId) => {
        asked.push(sessionId);
        return new Promise((resolve) => settles.set(sessionId, resolve));
      },
    },
    sessions: {
      presentersReady: () => presenters.promise,
      presenterOf: () => (presentIn === null ? null : { presentIn }),
    },
  });
  return {
    gate,
    loaded,
    restored,
    presenters,
    asked,
    routeTo: (row: string | null) => {
      presentIn = row;
    },
    settle: async (row: string) => {
      settles.get(row)?.();
      await flush();
    },
  };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function flagOf(waited: Promise<void>) {
  const flag = { isDone: false };
  void waited.then(() => {
    flag.isDone = true;
  });
  await flush();
  return flag;
}

describe('createRestartGate', () => {
  it.each(['loaded', 'restored', 'presenters'] as const)(
    'ready waits for %s and no row',
    async (last) => {
      const test = setUp();
      for (const each of ['loaded', 'restored', 'presenters'] as const) {
        if (each !== last) {
          test[each].resolve();
        }
      }
      const ready = await flagOf(test.gate.ready);
      expect(ready.isDone).toBe(false);

      test[last].resolve();
      await flush();

      expect(ready.isDone).toBe(true);
      expect(test.asked).toEqual([]);
    },
  );

  it('settled waits for the owner row alone with no route', async () => {
    const test = setUp();
    const settled = await flagOf(test.gate.settled(OWNER));
    expect(settled.isDone).toBe(false);

    await test.settle(OWNER);

    expect(settled.isDone).toBe(true);
    expect(test.asked).toEqual([OWNER]);
  });

  it('settled then waits for the row its route names, and for the next one a changed route names', async () => {
    const test = setUp();
    const settled = await flagOf(test.gate.settled(OWNER));
    test.routeTo('row-a');
    await test.settle(OWNER);
    test.routeTo('row-b');
    await test.settle('row-a');
    expect(settled.isDone).toBe(false);

    await test.settle('row-b');

    expect(settled.isDone).toBe(true);
    expect(test.asked).toEqual([OWNER, 'row-a', 'row-b']);
  });
});
