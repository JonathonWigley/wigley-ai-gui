import { describe, expect, it } from 'vitest';
import type { RowMail } from '../contract';
import { mailMessage, receipt } from './mail-store.test-support';
import { createReplyKeeper, type FinishedTurn } from './reply-keeper';

const ROW = 'row-mgr';
const OTHER = 'row-other';

// The row's mail, oldest first: three it took in, and one whose `delivered`
// receipt is not written yet.
const MAIL: readonly RowMail[] = [1, 2, 3, 4].map((id) => {
  const isDelivered = id !== 4;
  return {
    message: mailMessage({ id, to: [ROW] }),
    receipts: [
      receipt({
        messageId: id,
        rowId: ROW,
        state: isDelivered ? 'delivered' : 'queued',
        turn: isDelivered ? 4 : null,
      }),
    ],
  };
});

// A turn ending idle that mail alone started, took in messages 2 and 3 and
// wrote a reply, unless `fields` says otherwise.
function finished(fields: Partial<FinishedTurn>): FinishedTurn {
  return {
    how: 'idle',
    mailOnly: true,
    mailTurnReply: 'Merged it.',
    mailIds: [2, 3],
    ...fields,
  };
}

describe('createReplyKeeper', () => {
  // Breaks if a reload loses a reply, puts it on mail the row does not show, or
  // replaces the reply a turn of this app run left.
  it('historyRead keeps each read reply where no message holds one', () => {
    const keeper = createReplyKeeper();
    keeper.turnFinished(ROW, finished({}), () => MAIL);

    const isKept = keeper.historyRead(
      ROW,
      [
        { mailIds: [1], reply: 'Filed.' },
        { mailIds: [2, 3], reply: 'Read again.' },
        { mailIds: [9], reply: 'Gone.' },
      ],
      MAIL,
    );
    const isKeptAgain = keeper.historyRead(
      ROW,
      [{ mailIds: [1], reply: 'Filed.' }],
      MAIL,
    );

    expect({ isKept, isKeptAgain, row: keeper.repliesOf(ROW) }).toEqual({
      isKept: true,
      isKeptAgain: false,
      row: { '1': 'Filed.', '3': 'Merged it.' },
    });
  });

  // Breaks if the reply goes to the oldest message the turn took in, waits on
  // the message's `delivered` receipt, or is kept for a turn mail alone did not
  // start, a rested turn, a turn with no reply, or mail not in the row's view.
  it.each<{
    case: string;
    turn: FinishedTurn;
    replies: Record<string, string>;
  }>([
    {
      case: 'an idle mail-only turn with a reply',
      turn: finished({}),
      replies: { '3': 'Merged it.' },
    },
    {
      case: 'a turn that ended before its receipt was written',
      turn: finished({ mailIds: [4] }),
      replies: { '4': 'Merged it.' },
    },
    {
      case: 'a turn mail alone did not start',
      turn: finished({ mailOnly: false }),
      replies: {},
    },
    { case: 'a rested turn', turn: finished({ how: 'rested' }), replies: {} },
    { case: 'no reply', turn: finished({ mailTurnReply: null }), replies: {} },
    {
      case: "mail not in the row's view",
      turn: finished({ mailIds: [9] }),
      replies: {},
    },
  ])('turnFinished ($case)', ({ turn, replies }) => {
    const keeper = createReplyKeeper();

    const isKept = keeper.turnFinished(ROW, turn, () => MAIL);

    expect({ isKept, row: keeper.repliesOf(ROW) }).toEqual({
      isKept: Object.keys(replies).length > 0,
      row: replies,
    });
    expect(keeper.repliesOf(OTHER)).toEqual({});
  });

  it("forget drops the row's replies", () => {
    const keeper = createReplyKeeper();
    keeper.turnFinished(ROW, finished({}), () => MAIL);

    keeper.forget(ROW);

    expect(keeper.repliesOf(ROW)).toEqual({});
  });
});
