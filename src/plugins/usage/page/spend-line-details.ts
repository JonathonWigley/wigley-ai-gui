import { formatTokens } from '../../../shared/format-tokens';
import type { SpendLine, SpendReport } from '../contract';
import type { DetailsSpendLineInput } from '../layouts/layout';
import { freshness, readState } from './read-status';
import { formatUsd } from './usage-format';

export function detailsSpendLine(
  line: SpendLine,
  now: number,
): DetailsSpendLineInput {
  const readAt = line.report?.at ?? null;
  return {
    label: line.label,
    state: readState(line, readAt),
    freshness: freshness(line, readAt, now),
    error: line.error,
    rows: line.report === null ? [] : spendRows(line.report),
    notCounted: line.report === null ? null : notCountedText(line.report),
  };
}

function spendRows(report: SpendReport): DetailsSpendLineInput['rows'] {
  return [
    { label: 'Today', amount: formatUsd(report.total.today) },
    { label: 'Last 7 days', amount: formatUsd(report.total['7d']) },
  ];
}

function notCountedText(report: SpendReport): string | null {
  const notCounted = [
    ...report.unpricedTokens.map(
      ({ model, tokens }) =>
        `${formatTokens(tokens)} ${model} tokens from the last 30 days, no known price`,
    ),
    ...report.skippedProfiles.map(
      ({ profile, error }) => `profile ${profile}, not read: ${error}`,
    ),
  ];
  return notCounted.length === 0
    ? null
    : `May be short. Not counted: ${notCounted.join('; ')}`;
}
