import { describe, expect, it } from 'vitest';
import { initiativeOf } from '../contract.test-support';
import { type CardDetail, cardsBlockOf } from './cards-block';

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

const FULL_ENTRY = [
  'docs/I3 — Fix the login',
  'Request: Login fails after a restart',
  'Goal: A restart keeps the user signed in',
  'Done when:',
  '- L1 (met): The token is saved',
  '- L2: The token is read',
  'Plan: /plans/login',
].join('\n');

const BARE_BLOCK = 'Your cards in full:\nmanagers/I1\nRequest: Fix the dock';

describe('cardsBlockOf', () => {
  it.each<{ case: string; cards: CardDetail[]; block: string | null }>([
    { case: 'no card', cards: [], block: null },
    {
      case: 'every part, with a met, an open and a dropped line',
      cards: [FULL],
      block: `Your cards in full:\n${FULL_ENTRY}`,
    },
    { case: 'no title, goal, lines or plan', cards: [BARE], block: BARE_BLOCK },
    {
      case: 'every line dropped',
      cards: [{ ...BARE, doneWhen: [DROPPED_LINE] }],
      block: BARE_BLOCK,
    },
    {
      case: 'two cards, in order',
      cards: [FULL, BARE],
      block: `Your cards in full:\n${FULL_ENTRY}\n\nmanagers/I1\nRequest: Fix the dock`,
    },
    {
      case: 'a request of 1500 code points',
      cards: [{ ...BARE, text: '🙂'.repeat(1500) }],
      block: `Your cards in full:\nmanagers/I1\nRequest: ${'🙂'.repeat(1500)}`,
    },
    {
      case: 'a request over 1500 code points',
      cards: [{ ...BARE, text: '🙂'.repeat(1501) }],
      block: `Your cards in full:\nmanagers/I1\nRequest: ${'🙂'.repeat(1499)}… (intake show managers I1 for the rest)`,
    },
  ])('cardsBlockOf_Entries ($case)', ({ cards, block }) => {
    expect(cardsBlockOf(cards)).toBe(block);
  });
});
