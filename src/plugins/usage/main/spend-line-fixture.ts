import type { SpendLine, SpendReport } from '../contract';

const LABEL = 'Team bot';
const FAILED_READ = 'team-bot-cost: the host did not answer';

export function spendReportFixture(at: number): SpendReport {
  return {
    at,
    total: { today: 1.09, '7d': 125.39 },
    unpricedTokens: [],
    skippedProfiles: [],
  };
}

export function spendLineFixture(
  variant: 'fresh' | 'stale' | 'error',
  now: number,
): SpendLine {
  if (variant === 'error') {
    return {
      key: LABEL,
      label: LABEL,
      report: null,
      lastGoodAt: null,
      error: FAILED_READ,
      stale: true,
    };
  }
  const isStale = variant === 'stale';
  const readAt = isStale ? now - 1_500_000 : now - 180_000;
  return {
    key: LABEL,
    label: LABEL,
    report: spendReportFixture(readAt),
    lastGoodAt: readAt,
    error: isStale ? FAILED_READ : null,
    stale: isStale,
  };
}
