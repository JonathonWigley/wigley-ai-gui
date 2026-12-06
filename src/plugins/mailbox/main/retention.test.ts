import { describe, expect, it } from 'vitest';
import { daysToDelete } from './retention';

// With `keepDays` 30 on 2026-12-04, 2026-11-04 is the oldest day kept.
const TODAY = '2026-12-04';
const KEEP_DAYS = 30;

describe('daysToDelete', () => {
  it.each([
    {
      name: 'old and unowed',
      messageDays: ['2026-11-03', '2026-12-01'],
      receiptDays: ['2026-11-03', '2026-12-01'],
      owedDays: [],
      expected: { messages: ['2026-11-03'], receipts: ['2026-11-03'] },
    },
    {
      name: 'old and owed',
      messageDays: ['2026-11-03', '2026-12-01'],
      receiptDays: ['2026-11-03', '2026-12-01'],
      owedDays: ['2026-11-03'],
      expected: { messages: [], receipts: [] },
    },
    {
      name: 'inside keepDays',
      messageDays: ['2026-11-04', '2026-12-04'],
      receiptDays: ['2026-11-04'],
      owedDays: [],
      expected: { messages: [], receipts: [] },
    },
    {
      name: 'receipts older than the oldest kept messages day',
      messageDays: ['2026-10-01', '2026-11-01'],
      receiptDays: ['2026-10-01', '2026-10-31', '2026-11-01', '2026-11-02'],
      owedDays: ['2026-11-01'],
      expected: {
        messages: ['2026-10-01'],
        receipts: ['2026-10-01', '2026-10-31'],
      },
    },
  ])('$name', ({ messageDays, receiptDays, owedDays, expected }) => {
    expect(
      daysToDelete({
        messageDays,
        receiptDays,
        today: TODAY,
        keepDays: KEEP_DAYS,
        owedDays: new Set(owedDays),
      }),
    ).toEqual(expected);
  });
});
