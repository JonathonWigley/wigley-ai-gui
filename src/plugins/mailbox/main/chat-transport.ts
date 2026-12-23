import type { MailNote, UserMessage } from '../../../contracts/agent';
import type { Disposable } from '../../../contracts/disposable';
import type {
  ChatMainExports,
  ChatSessionInfo,
  SendPrefix,
} from '../../chat/contract';
import { senderLabelOf, stillOwedLine } from '../../../shared/mail-envelope';
import type {
  LeadBatch,
  OutgoingMail,
  OwedMail,
  RecipientState,
  Transport,
} from '../contract';
import { deliveredText } from './delivered-text';

// `chatState` reads the row's `chat.session` value, undefined before it has
// one; `onTurnFinished` hears chat's `turnFinished` and `noteTurnFinished`, `onProcessStarted` its
// `processStarted`, `onMailTakenInLate` its `mailTakenInLate`, `onMailKept`
// its `mailKept`, `onContextReset` its `contextReset`, `onUnblocked` its
// `unblocked`.
export interface ChatTransportDeps {
  chat: Pick<ChatMainExports, 'profileOf' | 'sendForReview' | 'addSendPrefix'>;
  chatState(
    rowId: string,
  ):
    | Pick<ChatSessionInfo, 'activity' | 'running' | 'userStopped' | 'blocked'>
    | undefined;
  onTurnFinished(listener: (rowId: string) => void): Disposable;
  onProcessStarted(listener: (rowId: string) => void): Disposable;
  onMailTakenInLate(
    listener: (rowId: string, ids: readonly number[], turn: number) => void,
  ): Disposable;
  onMailKept(
    listener: (rowId: string, ids: readonly number[]) => void,
  ): Disposable;
  onContextReset(
    listener: (rowId: string, isNewConversation: boolean) => void,
  ): Disposable;
  onUnblocked(listener: (rowId: string) => void): Disposable;
}

function batchMail(batch: readonly OwedMail[]): MailNote[] {
  return batch.map(({ message, copy }) => ({
    id: message.id,
    from: senderLabelOf(message.from),
    kind: message.kind,
    subject: message.subject,
    copy,
    event: 'app' in message.from,
  }));
}

function wholeText(batch: readonly OwedMail[]): string {
  return batch.map(deliveredText).join('\n\n');
}

// One line for the mail the conversation already holds, then the rest whole.
function batchText(batch: readonly OutgoingMail[]): string {
  const heldIds = batch
    .filter((mail) => mail.inConversation)
    .map(({ message }) => message.id);
  const fresh = batch.filter((mail) => !mail.inConversation);
  return [
    ...(heldIds.length > 0 ? [stillOwedLine(heldIds)] : []),
    ...fresh.map(deliveredText),
  ].join('\n\n');
}

function batchMessage(batch: readonly OutgoingMail[]): UserMessage {
  const namesHeldMail = batch.some((mail) => mail.inConversation);
  return {
    text: batchText(batch),
    images: [],
    mail: batchMail(batch),
    ...(namesHeldMail ? { wholeText: wholeText(batch) } : {}),
  };
}

function prefixOf(batch: LeadBatch): SendPrefix {
  return {
    text: batchText(batch.mail),
    mail: batchMail(batch.mail),
    delivered: (turn) => batch.taken(turn),
    returned: () => batch.returned(),
  };
}

// The mailbox's transport into the sessions chat owns. Chat names the turn
// that took each write in, so the transport counts no turns of its own.
export function createChatTransport(deps: ChatTransportDeps): Transport {
  const { chat } = deps;

  const stateOf = (rowId: string): RecipientState | null => {
    const info = deps.chatState(rowId);
    if (chat.profileOf(rowId) === null || info === undefined) {
      return null;
    }
    if (info.blocked !== null) {
      return 'blocked';
    }
    if (!info.running) {
      return info.userStopped ? 'user-stopped' : 'resting';
    }
    return info.activity === 'idle' ? 'idle' : 'in-turn';
  };

  return {
    stateOf,
    async deliver(rowId, batch) {
      const turn = await chat.sendForReview(rowId, batchMessage(batch));
      return turn === null ? { taken: false } : { taken: true, turn };
    },
    // Chat asks only at a write that starts a turn, or at the start of a turn
    // the agent began itself, so the row's state rules out none.
    addLead(read) {
      return chat.addSendPrefix(({ rowId }) => {
        const batch = read(rowId);
        return batch === null ? null : prefixOf(batch);
      });
    },
    onTurnEnd(listener) {
      return deps.onTurnFinished(listener);
    },
    onProcessStart(listener) {
      return deps.onProcessStarted(listener);
    },
    onTakenLate(listener) {
      return deps.onMailTakenInLate(listener);
    },
    onKept(listener) {
      return deps.onMailKept(listener);
    },
    onContextReset(listener) {
      return deps.onContextReset(listener);
    },
    onUnblocked(listener) {
      return deps.onUnblocked(listener);
    },
  };
}
