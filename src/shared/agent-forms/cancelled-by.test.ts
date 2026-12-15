import { describe, expect, it } from 'vitest';
import { withCancelledNext } from './cancelled-by';

const PAYLOAD = {
  outcome: 'cancelled',
  next: 'The user cancelled the primer.',
};

describe('withCancelledNext', () => {
  // Breaks if a primer or audio picker a cancel command ended keeps the
  // user's-cancel `next`, or one the user cancelled loses it.
  it.each([
    {
      case: 'a session cancelled it',
      cancelledBy: { by: 'Managers', reason: 'Superseded.' },
      next: '"Managers" cancelled this primer, not the user: Superseded.',
    },
    {
      case: 'the user ran the command',
      cancelledBy: { by: null, reason: 'Wrong feature.' },
      next: 'The user cancelled this primer: Wrong feature.',
    },
    { case: 'no cancel command', cancelledBy: undefined, next: PAYLOAD.next },
  ])('$case', ({ cancelledBy, next }) => {
    const context =
      cancelledBy === undefined
        ? { formId: 'p1', finishedWaiting: 0 }
        : { formId: 'p1', finishedWaiting: 0, cancelledBy };

    expect(withCancelledNext(PAYLOAD, 'primer', context)).toEqual({
      ...PAYLOAD,
      next,
    });
  });
});
