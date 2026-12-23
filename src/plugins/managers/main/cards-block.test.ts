import { describe, expect, it } from 'vitest';
import { initiativeOf } from '../contract.test-support';
import { type CardDetail, cardBlockOf } from './cards-block';

const BARE = initiativeOf({ id: 'managers/I1', text: 'Fix the dock' });

const DROPPED_LINE = {
  line: 'L3',
  text: 'The token is encrypted',
  met: null,
  dropped: { why: 'out of scope' },
};

const FULL = initiativeOf({
  id: 'docs/I3',
  title: 'Fix the login',
  text: 'Login fails after a restart',
  goal: 'A restart keeps the user signed in',
  doneWhen: [
    {
      line: 'L1',
      text: 'The token is saved',
      met: { evidence: 'a1b2c3' },
      dropped: null,
    },
    { line: 'L2', text: 'The token is read', met: null, dropped: null },
    DROPPED_LINE,
  ],
  plan: '/plans/login',
});

const FULL_BLOCK = [
  'Your card docs/I3:',
  'Title: Fix the login',
  'Request: Login fails after a restart',
  'Goal: A restart keeps the user signed in',
  'Done when:',
  '- L1 (met): The token is saved',
  '- L2: The token is read',
  'Plan: /plans/login',
].join('\n');

const BARE_BLOCK = 'Your card managers/I1:\nRequest: Fix the dock';

describe('cardBlockOf', () => {
  it.each<{ case: string; card: CardDetail; block: string }>([
    {
      case: 'every part, with a met, an open and a dropped line',
      card: FULL,
      block: FULL_BLOCK,
    },
    { case: 'no title, goal, lines or plan', card: BARE, block: BARE_BLOCK },
    {
      case: 'every line dropped',
      card: { ...BARE, doneWhen: [DROPPED_LINE] },
      block: BARE_BLOCK,
    },
    {
      case: 'a request of 1500 code points',
      card: { ...BARE, text: '🙂'.repeat(1500) },
      block: `Your card managers/I1:\nRequest: ${'🙂'.repeat(1500)}`,
    },
    {
      case: 'a request over 1500 code points',
      card: { ...BARE, text: '🙂'.repeat(1501) },
      block: `Your card managers/I1:\nRequest: ${'🙂'.repeat(1499)}… (intake show managers I1 for the rest)`,
    },
  ])('cardBlockOf_Parts ($case)', ({ card, block }) => {
    expect(cardBlockOf(card)).toBe(block);
  });
});
