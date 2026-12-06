import { describe, expect, it } from 'vitest';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { localAt, mailMessage } from './mail-store.test-support';
import { createMemoryMailStore } from './memory-mail-store';
import { RETENTION_INTERVAL_MS, startRetention } from './retention-schedule';

// A macrotask, so every pending promise chain settles first.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('startRetention', () => {
  it('deletes old day files at start and again each interval until disposed', async () => {
    const store = createMemoryMailStore();
    await store.appendMessage(mailMessage({ id: 1, at: localAt(1, 9, 0) }));
    const fake = { now: localAt(5, 9, 0) };
    const { timers, armed, fireAll } = fakeTimers();
    const retention = startRetention({
      store,
      keepDays: () => 2,
      owedDays: () => new Set(),
      clock: { now: () => fake.now },
      timers,
      log: () => undefined,
    });
    await settle();
    const daysAfterStart = (await store.days()).messages;
    await store.appendMessage(mailMessage({ id: 2, at: localAt(4, 9, 0) }));
    const waits = [...armed.values()].map(({ ms }) => ms);

    fake.now = localAt(8, 9, 0);
    fireAll();
    await settle();
    const daysAfterInterval = (await store.days()).messages;
    retention.dispose();

    expect({ daysAfterStart, waits, daysAfterInterval }).toEqual({
      daysAfterStart: [],
      waits: [RETENTION_INTERVAL_MS],
      daysAfterInterval: [],
    });
    expect(armed.size).toBe(0);
  });
});
