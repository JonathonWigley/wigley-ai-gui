import { isJsonObject } from '../../../shared/json';
import type { SpendReport } from '../contract';

export const SPEND_REPORT_SCHEMA = 1;

export function parseSpendReport(stdout: string): SpendReport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error('the command printed no JSON report');
  }
  const report = objectAt(parsed, 'the report');
  if (report.schema !== SPEND_REPORT_SCHEMA) {
    throw new Error(
      `the report's schema is ${JSON.stringify(report.schema)}; this app reads schema ${SPEND_REPORT_SCHEMA}`,
    );
  }
  const total = objectAt(report.total, 'total');
  return {
    at: numberAt(report.at, 'at'),
    total: {
      today: numberAt(total.today, 'total.today'),
      '7d': numberAt(total['7d'], 'total.7d'),
    },
    unpricedTokens: listAt(
      report.unpricedTokens,
      'unpricedTokens',
      (item, path) => {
        const unpriced = objectAt(item, path);
        return {
          model: stringAt(unpriced.model, `${path}.model`),
          tokens: numberAt(unpriced.tokens, `${path}.tokens`),
        };
      },
    ),
    skippedProfiles: listAt(
      report.skippedProfiles,
      'skippedProfiles',
      (item, path) => {
        const skipped = objectAt(item, path);
        return {
          profile: stringAt(skipped.profile, `${path}.profile`),
          error: stringAt(skipped.error, `${path}.error`),
        };
      },
    ),
  };
}

function objectAt(value: unknown, path: string): Record<string, unknown> {
  if (!isJsonObject(value)) {
    throw new Error(`${path} is not an object`);
  }
  return value;
}

function stringAt(value: unknown, path: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${path} is not a string`);
  }
  return value;
}

function numberAt(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${path} is not a number`);
  }
  return value;
}

function listAt<T>(
  value: unknown,
  path: string,
  read: (item: unknown, path: string) => T,
): T[] {
  if (!Array.isArray(value)) {
    throw new Error(`${path} is not a list`);
  }
  return value.map((item, index) => read(item, `${path}[${index}]`));
}
