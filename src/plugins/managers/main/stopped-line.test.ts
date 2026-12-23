import { describe, expect, it } from 'vitest';
import { stoppedLineOf } from './stopped-line';

describe('stoppedLineOf', () => {
  it.each<{
    given: string;
    facts: Parameters<typeof stoppedLineOf>[0];
    line: string;
  }>([
    {
      given: 'every part',
      facts: { step: 'Make', plan: '/p/plan-x', lastSent: 'Tests pass' },
      line: 'closed at Make; plan /p/plan-x; last said: Tests pass',
    },
    {
      given: 'no part',
      facts: { step: null, plan: null, lastSent: null },
      line: 'closed',
    },
    {
      given: 'no step',
      facts: { step: null, plan: '/p/plan-x', lastSent: 'Tests pass' },
      line: 'closed; plan /p/plan-x; last said: Tests pass',
    },
    {
      given: 'no plan',
      facts: { step: 'Make', plan: null, lastSent: 'Tests pass' },
      line: 'closed at Make; last said: Tests pass',
    },
    {
      given: 'no message',
      facts: { step: 'Make', plan: '/p/plan-x', lastSent: null },
      line: 'closed at Make; plan /p/plan-x',
    },
    {
      given: 'a message of several lines, the first blank',
      facts: {
        step: 'Make',
        plan: null,
        lastSent: '\n  Status: partial \r\nYou need to: nothing',
      },
      line: 'closed at Make; last said: Status: partial',
    },
    {
      given: 'a message of blank lines',
      facts: { step: 'Make', plan: null, lastSent: ' \n' },
      line: 'closed at Make',
    },
  ])('$given', ({ facts, line }) => {
    expect(stoppedLineOf(facts)).toBe(line);
  });
});
