import { describe, expect, it } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import type { RetroItem } from './retro-queue';
import { appendRunRecord, RUNS_FILE, runRecord } from './run-log';

const LAUNCHED_AT = Date.parse('2026-12-19T09:00:00.000Z');

function item(hostIds: string[], trigger?: RetroItem['trigger']): RetroItem {
  return {
    hostIds,
    profile: 'work',
    title: null,
    ...(trigger === undefined ? {} : { trigger }),
  };
}

describe('runRecord', () => {
  // Breaks: a session's trigger lost or swapped, an earlier build's item read as anything but a close, an ask a close
  // took over counted as no ask, or the sessions out of run order.
  it('runRecord_Items_KeepsEachSessionsTriggerInRunOrder', () => {
    expect(
      runRecord(
        [
          item(['h1'], 'asked'),
          item(['h2', 'h3']),
          item(['h4'], 'clear'),
          { ...item(['h5'], 'close'), asked: true },
        ],
        'retro-host',
        LAUNCHED_AT,
      ),
    ).toEqual({
      at: '2026-12-19T09:00:00.000Z',
      retroHostId: 'retro-host',
      profile: 'work',
      sessions: [
        { hostId: 'h1', trigger: 'asked', asked: true },
        { hostId: 'h2', trigger: 'close', asked: false },
        { hostId: 'h3', trigger: 'close', asked: false },
        { hostId: 'h4', trigger: 'clear', asked: false },
        { hostId: 'h5', trigger: 'close', asked: true },
      ],
    });
  });
});

describe('appendRunRecord', () => {
  // Breaks: a record replacing the last one, or two records sharing a line.
  it('appendRunRecord_TwoRuns_AppendsOneJsonLineEach', async () => {
    const files = createMemoryFiles();
    const first = runRecord([item(['h1'], 'asked')], 'r1', LAUNCHED_AT);
    const second = runRecord([item(['h2'], 'close')], 'r2', LAUNCHED_AT);

    await appendRunRecord(files, () => undefined, first);
    await appendRunRecord(files, () => undefined, second);

    const lines = (await files.read(RUNS_FILE)).split('\n');
    expect(lines.map((line) => (line === '' ? '' : JSON.parse(line)))).toEqual([
      first,
      second,
      '',
    ]);
  });

  // Breaks: a failed append thrown into the launch, or failing in silence.
  it('appendRunRecord_AppendFails_LogsAndResolves', async () => {
    const logs: string[] = [];
    const failing = {
      append: () => Promise.reject(new Error('disk full')),
    };

    await appendRunRecord(
      failing,
      (line) => logs.push(line),
      runRecord([item(['h1'])], 'r1', LAUNCHED_AT),
    );

    expect(logs).toEqual(['retro run r1 not recorded: disk full']);
  });
});
