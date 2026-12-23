import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPEND_INTERVAL_MINUTES,
  readSpendLineEntries,
} from './spend-line-entries';

const BOT = { label: 'Bot', command: '~/bin/bot-cost', args: ['--json'] };

describe('readSpendLineEntries', () => {
  it('readSpendLineEntries_GoodEntries_KeepsOrderAndSkipsDisabled', () => {
    const entries = readSpendLineEntries([
      BOT,
      { ...BOT, label: 'Off', enabled: false },
      { ...BOT, label: 'Slow', enabled: true, minIntervalMinutes: 40 },
    ]);

    expect(entries).toMatchObject([
      {
        label: 'Bot',
        command: '~/bin/bot-cost',
        args: ['--json'],
        minIntervalMs: DEFAULT_SPEND_INTERVAL_MINUTES * 60_000,
        problem: null,
      },
      { label: 'Slow', minIntervalMs: 2_400_000, problem: null },
    ]);
  });

  it.each([
    { case: 'NotAnObject', entry: 'bot', label: 'spend line 1' },
    { case: 'NoLabel', entry: { ...BOT, label: ' ' }, label: 'spend line 1' },
    { case: 'NoCommand', entry: { ...BOT, command: '' }, label: 'Bot' },
    { case: 'ArgsNotAList', entry: { ...BOT, args: '--json' }, label: 'Bot' },
    { case: 'ArgNotText', entry: { ...BOT, args: [3] }, label: 'Bot' },
    { case: 'EnabledNotBoolean', entry: { ...BOT, enabled: 1 }, label: 'Bot' },
    {
      case: 'IntervalUnderAMinute',
      entry: { ...BOT, minIntervalMinutes: 0.5 },
      label: 'Bot',
    },
  ])('readSpendLineEntries_$case_IsAProblem', ({ entry, label }) => {
    expect(readSpendLineEntries([entry])).toEqual([
      {
        label,
        key: expect.any(String),
        problem: expect.stringContaining(label),
      },
    ]);
  });

  it('readSpendLineEntries_RepeatedLabel_IsAProblemUnderItsOwnLabel', () => {
    const [first, second] = readSpendLineEntries([BOT, BOT]);

    expect(first.problem).toBeNull();
    expect(second.problem).toContain('Bot');
    expect(second.label).not.toBe(first.label);
  });

  it('readSpendLineEntries_LabelOfABrokenEntry_IsFreeForAGoodOne', () => {
    const [, second] = readSpendLineEntries([{ ...BOT, command: '' }, BOT]);

    expect(second.problem).toBeNull();
  });
});
