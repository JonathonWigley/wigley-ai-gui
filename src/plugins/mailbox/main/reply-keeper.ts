import type { MailTurnReply } from '../../chat/contract';
import type { RowMail } from '../contract';

// The parts of chat's `turnFinished` the keeper reads.
export interface FinishedTurn {
  how: 'idle' | 'rested';
  mailOnly: boolean;
  mailTurnReply: string | null;
  mailIds: readonly number[];
}

export interface ReplyKeeper {
  // Keeps the reply of a turn mail alone started that ended idle, on the newest
  // message of `mail()` among the mail the turn took in; true when it kept one.
  turnFinished(
    rowId: string,
    turn: FinishedTurn,
    mail: () => readonly RowMail[],
  ): boolean;
  // Keeps each reply read from the row's saved conversation as `turnFinished`
  // does, but on no message that holds one; true when it kept one.
  historyRead(
    rowId: string,
    read: readonly MailTurnReply[],
    mail: readonly RowMail[],
  ): boolean;
  // The row's kept replies by message id.
  repliesOf(rowId: string): Readonly<Record<string, string>>;
  forget(rowId: string): void;
}

// The id of the newest message of `mail` whose id is in `ids`, null for none.
function newestOf(
  mail: readonly RowMail[],
  ids: readonly number[],
): number | null {
  const taken = mail.findLast(({ message }) => ids.includes(message.id));
  return taken?.message.id ?? null;
}

// Each row's replies in turns mail alone started, kept for the app run.
export function createReplyKeeper(): ReplyKeeper {
  const replies = new Map<string, Readonly<Record<string, string>>>();
  return {
    turnFinished(rowId, { how, mailOnly, mailTurnReply, mailIds }, mail) {
      const isMailTurnEndedIdle = how === 'idle' && mailOnly;
      const reply = isMailTurnEndedIdle ? mailTurnReply : null;
      if (reply === null) {
        return false;
      }
      const id = newestOf(mail(), mailIds);
      if (id === null) {
        return false;
      }
      replies.set(rowId, { ...replies.get(rowId), [String(id)]: reply });
      return true;
    },
    historyRead(rowId, read, mail) {
      const kept = replies.get(rowId) ?? {};
      const found = read.flatMap(({ mailIds, reply }) => {
        const id = newestOf(mail, mailIds);
        return id === null || String(id) in kept ? [] : [[String(id), reply]];
      });
      if (found.length === 0) {
        return false;
      }
      replies.set(rowId, { ...Object.fromEntries(found), ...kept });
      return true;
    },
    repliesOf: (rowId) => replies.get(rowId) ?? {},
    forget(rowId) {
      replies.delete(rowId);
    },
  };
}
