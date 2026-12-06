import type { RowMail } from '../contract';

// The parts of chat's `turnFinished` the keeper reads.
export interface FinishedTurn {
  how: 'idle' | 'rested';
  turn: number;
  mailOnly: boolean;
  mailTurnReply: string | null;
}

export interface ReplyKeeper {
  // Keeps the reply of a turn mail alone started that ended idle, on the newest
  // message of `mail()` the row took in at that turn; true when it kept one.
  turnFinished(
    rowId: string,
    turn: FinishedTurn,
    mail: () => readonly RowMail[],
  ): boolean;
  // The row's kept replies by message id.
  repliesOf(rowId: string): Readonly<Record<string, string>>;
  forget(rowId: string): void;
}

// The id of the newest message of `mail` that row `rowId` took in at `turn`,
// null for none.
function messageTakenInAt(
  mail: readonly RowMail[],
  rowId: string,
  turn: number,
): number | null {
  const taken = mail.findLast(({ receipts }) =>
    receipts.some(
      (receipt) =>
        receipt.rowId === rowId &&
        receipt.state === 'delivered' &&
        receipt.turn === turn,
    ),
  );
  return taken?.message.id ?? null;
}

// Each row's replies in turns mail alone started, kept for the app run.
export function createReplyKeeper(): ReplyKeeper {
  const replies = new Map<string, Readonly<Record<string, string>>>();
  return {
    turnFinished(rowId, { how, turn, mailOnly, mailTurnReply }, mail) {
      const isMailTurnEndedIdle = how === 'idle' && mailOnly;
      const reply = isMailTurnEndedIdle ? mailTurnReply : null;
      if (reply === null) {
        return false;
      }
      const id = messageTakenInAt(mail(), rowId, turn);
      if (id === null) {
        return false;
      }
      replies.set(rowId, { ...replies.get(rowId), [String(id)]: reply });
      return true;
    },
    repliesOf: (rowId) => replies.get(rowId) ?? {},
    forget(rowId) {
      replies.delete(rowId);
    },
  };
}
