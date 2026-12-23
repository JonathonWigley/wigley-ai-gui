import { describe, expect, it } from 'vitest';
import type { SpendReport } from '../contract';
import { spendReportFixture } from './spend-line-fixture';
import {
  readSpendLineEntries,
  type SpendLineEntry,
} from './spend-line-entries';
import { createSpendPoller, type SpendReadResult } from './spend-poller';

const MINUTE = 60_000;
const BOT = { label: 'Bot', command: 'bot-cost', args: [] };
const REPORT = spendReportFixture(1_000);

function setup() {
  const clock = { at: 0, now: () => clock.at };
  const listed = { entries: readSpendLineEntries([BOT]) };
  const reads: {
    label: string;
    resolve(report: SpendReport): void;
    reject(reason: unknown): void;
  }[] = [];
  const reports: { label: string; result: SpendReadResult }[] = [];
  const poller = createSpendPoller({
    clock,
    entries: (): readonly SpendLineEntry[] => listed.entries,
    read: ({ label }) =>
      new Promise((resolve, reject) => {
        reads.push({ label, resolve, reject });
      }),
    polled: ({ label }, result) => reports.push({ label, result }),
  });
  return { clock, listed, reads, reports, poller };
}

describe('createSpendPoller', () => {
  it('pollDue_ReadsAgainOnlyOnceTheIntervalHasPassed', async () => {
    const { clock, reads, reports, poller } = setup();

    const first = poller.pollDue();
    reads[0].resolve(REPORT);
    await first;
    clock.at = 15 * MINUTE - 1;
    await poller.pollDue();
    expect(reads).toHaveLength(1);

    clock.at = 15 * MINUTE;
    const second = poller.pollDue();
    reads[1].reject(new Error('no host'));
    await second;

    expect(reports).toEqual([
      { label: 'Bot', result: { ok: true, report: REPORT } },
      { label: 'Bot', result: { ok: false, error: 'no host' } },
    ]);
  });

  it('pollDue_ReadStillRunningPastItsInterval_StartsNoSecond', async () => {
    const { clock, reads, reports, poller } = setup();

    const first = poller.pollDue();
    clock.at = 20 * MINUTE;
    const second = poller.pollDue();
    expect(reads).toHaveLength(1);
    reads[0].resolve(REPORT);
    await Promise.all([first, second]);

    expect(reports).toHaveLength(1);
  });

  it('pollDue_EntryRemovedAndAddedBack_ReadsAtOnce', async () => {
    const { listed, reads, poller } = setup();
    const { entries } = listed;
    const first = poller.pollDue();
    reads[0].resolve(REPORT);
    await first;

    listed.entries = [];
    await poller.pollDue();
    listed.entries = entries;
    void poller.pollDue();

    expect(reads).toHaveLength(2);
  });

  it('pollDue_EntryRemovedAndAddedBackMidRead_KeepsItsInterval', async () => {
    const { clock, listed, reads, poller } = setup();
    const { entries } = listed;
    const first = poller.pollDue();
    listed.entries = [];
    await poller.pollDue();
    listed.entries = entries;
    reads[0].resolve(REPORT);
    await first;

    clock.at = 5 * MINUTE;
    void poller.pollDue();

    expect(reads).toHaveLength(1);
  });

  it('pollDue_ProblemEntry_IsNotRead', async () => {
    const { listed, reads, poller } = setup();
    listed.entries = readSpendLineEntries([{ ...BOT, command: '' }]);

    await poller.pollDue();

    expect(reads).toEqual([]);
  });

  it.each<{ case: string; act(world: ReturnType<typeof setup>): void }>([
    {
      case: 'EntryRemoved',
      act: ({ listed }) => {
        listed.entries = [];
      },
    },
    {
      case: 'EntryChangedToAnotherCommand',
      act: ({ listed }) => {
        listed.entries = readSpendLineEntries([{ ...BOT, command: 'other' }]);
      },
    },
    { case: 'Disposed', act: ({ poller }) => poller.dispose() },
  ])('readInFlight_$case_ReportsNothing', async ({ act }) => {
    const world = setup();
    const first = world.poller.pollDue();

    act(world);
    world.reads[0].resolve(REPORT);
    await first;

    expect(world.reports).toEqual([]);
  });
});
