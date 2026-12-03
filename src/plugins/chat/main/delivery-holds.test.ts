import { describe, expect, it } from 'vitest';
import type { UserMessage } from '../../../contracts/agent';
import { createDeliveryHolds, type DeliveryHolds } from './delivery-holds';

const ROW = 'row-1';

function message(text: string): UserMessage {
  return { text, images: [] };
}

// Holds over fake chat calls: each delivery's start waits on `gate` until the
// test opens it, and `taken` answers every delivered review.
function startHolds(taken: Promise<number | null>) {
  const started: string[] = [];
  let gate = Promise.withResolvers<void>();
  const holds = createDeliveryHolds({
    send: async (_sessionId, sent) => {
      started.push(`send ${sent.text}`);
    },
    sendIntoTurn: async () => false,
    startForReview: async (_sessionId, sent) => {
      await gate.promise;
      if (sent.text === 'throws') {
        throw new Error('gone');
      }
      started.push(sent.text);
      return { taken };
    },
    takeQueued: () => [],
    oweNotice: () => undefined,
    setHeld: () => undefined,
    log: () => undefined,
  });
  const openGate = async () => {
    gate.resolve();
    gate = Promise.withResolvers<void>();
    for (let tick = 0; tick < 10; tick++) {
      await Promise.resolve();
    }
  };
  return { holds, started, openGate };
}

describe('delivery holds', () => {
  // Breaks if a review never settles after its release, a start that throws
  // rejects it, a send that arrives mid-release overtakes the waiting ones, a
  // hold put up again mid-release lets the rest through, or a close
  // mid-release leaves a review hanging.
  it.each<{
    given: string;
    texts: string[];
    midRelease: (holds: DeliveryHolds) => unknown;
    started: string[];
    review: number | null | 'pending';
    released: number;
  }>([
    {
      given: 'nothing',
      texts: ['first', 'review'],
      midRelease: () => undefined,
      started: ['first', 'review'],
      review: 7,
      released: 2,
    },
    {
      given: 'a start that throws',
      texts: ['first', 'throws'],
      midRelease: () => undefined,
      started: ['first'],
      review: null,
      released: 2,
    },
    {
      given: 'a new send',
      texts: ['first', 'review'],
      midRelease: (holds) => holds.send(ROW, message('late')),
      started: ['first', 'review', 'late'],
      review: 7,
      released: 3,
    },
    {
      given: 'the hold put up again',
      texts: ['first', 'review'],
      midRelease: (holds) => holds.hold(ROW),
      started: ['first'],
      review: 'pending',
      released: 1,
    },
    {
      given: 'the row closing',
      texts: ['first', 'review'],
      midRelease: (holds) => holds.end(ROW, false),
      started: ['first'],
      review: null,
      released: 1,
    },
  ])('release with $given mid-release', async (row) => {
    const { holds, started, openGate } = startHolds(Promise.resolve(7));
    holds.hold(ROW);
    await holds.send(ROW, message(row.texts[0]));
    let review: number | null | 'pending' = 'pending';
    void holds.sendForReview(ROW, message(row.texts[1])).then(
      (turn) => {
        review = turn;
      },
      () => {
        review = -1;
      },
    );

    const release = holds.release(ROW);
    void row.midRelease(holds);
    await openGate();
    await openGate();
    await openGate();

    expect({ released: await release, started, review }).toEqual({
      released: row.released,
      started: row.started,
      review: row.review,
    });
  });
});
