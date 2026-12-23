import { describe, expect, it } from 'vitest';
import type { SpendLine, SpendReport } from '../contract';
import { detailsSpendLine } from './spend-line-details';

const NOW = 50_000_000;
const MINUTE = 60_000;

function report(overrides: Partial<SpendReport> = {}): SpendReport {
  return {
    at: NOW - 3 * MINUTE,
    total: { today: 1.5, '7d': 148.93 },
    unpricedTokens: [],
    skippedProfiles: [],
    ...overrides,
  };
}

function line(overrides: Partial<SpendLine> = {}): SpendLine {
  return {
    key: 'bot',
    label: 'Bot',
    report: report(),
    lastGoodAt: NOW - 3 * MINUTE,
    error: null,
    stale: false,
    ...overrides,
  };
}

describe('detailsSpendLine', () => {
  it('detailsSpendLine_Report_ShowsTodayThenTheLastSevenDays', () => {
    expect(detailsSpendLine(line(), NOW)).toMatchObject({
      label: 'Bot',
      rows: [
        { label: 'Today', amount: '$1.50' },
        { label: 'Last 7 days', amount: '$148.93' },
      ],
      notCounted: null,
    });
  });

  it.each([
    {
      case: 'Fresh',
      given: {},
      state: 'fresh',
      freshness: 'updated 3m ago',
      rowCount: 2,
    },
    {
      case: 'FailedAfterAGoodRead',
      given: { stale: true, error: 'no host' },
      state: 'stale',
      freshness: 'stale, last good 3m ago',
      rowCount: 2,
    },
    {
      case: 'NeverRead',
      given: { report: null, lastGoodAt: null },
      state: 'loading',
      freshness: 'loading',
      rowCount: 0,
    },
    {
      case: 'FailedWithNoGoodRead',
      given: { report: null, lastGoodAt: null, error: 'no host', stale: true },
      state: 'error',
      freshness: 'no good read yet',
      rowCount: 0,
    },
  ])(
    'detailsSpendLine_$case_State',
    ({ given, state, freshness, rowCount }) => {
      const shown = detailsSpendLine(line(given), NOW);

      expect(shown).toMatchObject({ state, freshness });
      expect(shown.rows).toHaveLength(rowCount);
    },
  );

  it('detailsSpendLine_LeftOutOfTheMoney_NamesEachWithItsReason', () => {
    const partial = report({
      unpricedTokens: [{ model: 'new-model', tokens: 16_417 }],
      skippedProfiles: [{ profile: 'a', error: 'locked' }],
    });

    expect(detailsSpendLine(line({ report: partial }), NOW).notCounted).toBe(
      'May be short. Not counted: 16k new-model tokens from the last 30 days, no known price; profile a, not read: locked',
    );
  });
});
