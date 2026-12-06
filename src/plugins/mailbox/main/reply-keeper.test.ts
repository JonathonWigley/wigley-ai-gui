import { describe, expect, it } from 'vitest';
import type { RowMail } from '../contract';
import { mailMessage, receipt } from './mail-store.test-support';
import { createReplyKeeper, type FinishedTurn } from './reply-keeper';

const ROW = 'row-mgr';
const OTHER = 'row-other';

// Mail the row took in at turns 3 and 4, oldest first, then a message the
// other row took in at turn 4 and the row at turn 2.
const MAIL: readonly RowMail[] = [
  { id: 1, turns: { [ROW]: 3 } },
  { id: 2, turns: { [ROW]: 4 } },
  { id: 3, turns: { [ROW]: 4 } },
  { id: 4, turns: { [ROW]: 2, [OTHER]: 4 } },
].map(({ id, turns }) => ({
  message: mailMessage({ id, to: Object.keys(turns) }),
  receipts: Object.entries(turns).map(([rowId, turn]) =>
    receipt({ messageId: id, rowId, state: 'delivered', turn }),
  ),
}));

// Turn 4 ending idle, mail alone having started it, with a reply, unless
// `fields` says otherwise.
function finished(fields: Partial<FinishedTurn>): FinishedTurn {
  return {
    how: 'idle',
    turn: 4,
    mailOnly: true,
    mailTurnReply: 'Merged it.',
    ...fields,
  };
}

describe('createReplyKeeper', () => {
  // Breaks if the reply goes to the oldest message of the turn or to one
  // another row took in at that turn, or is kept for a turn mail alone did
  // not start, a rested turn, a turn with no reply, or a turn that took in no
  // message.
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
      case: 'a turn mail alone did not start',
      turn: finished({ mailOnly: false }),
      replies: {},
    },
    { case: 'a rested turn', turn: finished({ how: 'rested' }), replies: {} },
    { case: 'no reply', turn: finished({ mailTurnReply: null }), replies: {} },
    {
      case: 'no message taken in at that turn',
      turn: finished({ turn: 9 }),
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
