import { describe, expect, it } from 'vitest';
import { parseSpendReport } from './spend-report';

const PRINTED = {
  schema: 1,
  at: 1_700_000_000_000,
  total: { today: 1, '7d': 2 },
  unpricedTokens: [{ model: 'm', tokens: 500 }],
  skippedProfiles: [{ profile: 'q', error: 'locked' }],
};

describe('parseSpendReport', () => {
  it('parseSpendReport_MoreFieldsThanItReads_KeepsOnlyItsOwn', () => {
    const { schema: _schema, ...expected } = PRINTED;
    const printed = {
      ...PRINTED,
      host: 'bot-host',
      total: { ...PRINTED.total, '30d': 3 },
    };

    expect(parseSpendReport(JSON.stringify(printed))).toEqual(expected);
  });

  it.each([
    { case: 'NotJson', stdout: 'oops', names: 'JSON' },
    { case: 'NotAnObject', stdout: '[]', names: 'the report' },
    {
      case: 'NewerSchema',
      stdout: JSON.stringify({ ...PRINTED, schema: 2 }),
      names: 'schema is 2',
    },
    {
      case: 'MissingWindow',
      stdout: JSON.stringify({ ...PRINTED, total: { today: 1 } }),
      names: 'total.7d',
    },
    {
      case: 'BadListItem',
      stdout: JSON.stringify({
        ...PRINTED,
        unpricedTokens: [
          ...PRINTED.unpricedTokens,
          { model: 'n', tokens: '3' },
        ],
      }),
      names: 'unpricedTokens[1].tokens',
    },
    {
      case: 'MissingList',
      stdout: JSON.stringify({ ...PRINTED, skippedProfiles: undefined }),
      names: 'skippedProfiles',
    },
  ])('parseSpendReport_Refuses$case', ({ stdout, names }) => {
    expect(() => parseSpendReport(stdout)).toThrow(names);
  });
});
