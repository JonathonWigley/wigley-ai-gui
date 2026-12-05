import {
  type MessageNotice,
  NOTICE_KINDS,
  type NoticeKind,
  type UserMessage,
} from '../../../contracts/agent';
import type { Disposable } from '../../../contracts/disposable';
import { firstLine } from '../../../shared/first-line';
import type {
  ChatMainExports,
  ChatSessionInfo,
  SendPrefix,
} from '../../chat/contract';
import type {
  LeadBatch,
  MailMessage,
  OwedMail,
  RecipientState,
  Transport,
} from '../contract';
import { deliveredText } from './delivered-text';

// The most code points of a batch notice's summary.
const NOTICE_SUMMARY_MAX = 200;

// `chatState` reads the row's `chat.session` value, undefined before it has
// one; `onTurnStarted` hears chat's `turnStarted`, `onTurnFinished` its
// `turnFinished`.
export interface ChatTransportDeps {
  chat: Pick<
    ChatMainExports,
    'profileOf' | 'sendIntoTurn' | 'sendForReview' | 'addSendPrefix'
  >;
  chatState(
    rowId: string,
  ): Pick<ChatSessionInfo, 'activity' | 'running' | 'userStopped'> | undefined;
  onTurnStarted(listener: (rowId: string, turn: number) => void): Disposable;
  onTurnFinished(
    listener: (rowId: string, how: 'idle' | 'rested') => void,
  ): Disposable;
}

// A lead batch chat has read: `turn` is the first `turnStarted` heard for the
// row after the read, null until one is; `isDelivered` once chat's write
// carrying it returned.
interface LeadWatch {
  readonly batch: LeadBatch;
  turn: number | null;
  isDelivered: boolean;
}

function senderLabel(message: MailMessage): string {
  return 'app' in message.from
    ? `app:${message.from.app}`
    : message.from.agent.title;
}

function noticeKindOf(message: MailMessage): NoticeKind {
  if (message.kind === 'worker-stopped') {
    return 'stopped';
  }
  return NOTICE_KINDS.find((kind) => kind === message.kind) ?? 'note';
}

// The notice one write carrying `batch` shows: every message's id, the first
// message's sender and kind, and the subjects.
function batchNotice(batch: readonly OwedMail[]): MessageNotice {
  const [first] = batch;
  const senders = new Set(batch.map(({ message }) => senderLabel(message)));
  return {
    id: `mailbox:${batch.map(({ message }) => message.id).join(',')}`,
    from: senders.size > 1 ? 'several' : senderLabel(first.message),
    kind: noticeKindOf(first.message),
    summary: firstLine(
      batch.map(({ message }) => message.subject).join(' · '),
      NOTICE_SUMMARY_MAX,
    ),
  };
}

// One write's text: each message's envelope and body, a blank line between.
function batchText(batch: readonly OwedMail[]): string {
  return batch.map(deliveredText).join('\n\n');
}

function batchMessage(batch: readonly OwedMail[]): UserMessage {
  return { text: batchText(batch), images: [], notice: batchNotice(batch) };
}

// The mailbox's transport into chat sessions. A row chat does not own, or
// whose `chat.session` is not written yet, has none. `into-turn` writes by
// `sendIntoTurn` and reports the latest `turnStarted` turn heard for the row;
// `start-turn` writes by `sendForReview`, whose turn it reports, null being
// not taken. A lead leads chat's next turn-starting write as a send prefix
// and is taken with the first turn that starts after chat read it; chat
// reads none while the row is in a turn.
export function createChatTransport(
  deps: ChatTransportDeps,
): Transport & Disposable {
  const { chat } = deps;
  const latestTurns = new Map<string, number>();
  const watches = new Map<string, Set<LeadWatch>>();

  const stateOf = (rowId: string): RecipientState | null => {
    const info = deps.chatState(rowId);
    if (chat.profileOf(rowId) === null || info === undefined) {
      return null;
    }
    if (!info.running) {
      return info.userStopped ? 'user-stopped' : 'resting';
    }
    return info.activity === 'idle' ? 'idle' : 'in-turn';
  };

  const endWatch = (rowId: string, watch: LeadWatch): void => {
    const rowWatches = watches.get(rowId);
    rowWatches?.delete(watch);
    if (rowWatches?.size === 0) {
      watches.delete(rowId);
    }
  };

  const takeIfReady = (rowId: string, watch: LeadWatch): void => {
    if (watch.isDelivered && watch.turn !== null) {
      endWatch(rowId, watch);
      watch.batch.taken(watch.turn);
    }
  };

  const prefixOf = (rowId: string, batch: LeadBatch): SendPrefix => {
    const watch: LeadWatch = { batch, turn: null, isDelivered: false };
    const rowWatches = watches.get(rowId) ?? new Set<LeadWatch>();
    rowWatches.add(watch);
    watches.set(rowId, rowWatches);
    return {
      text: '',
      noticed: [
        { notice: batchNotice(batch.mail), text: batchText(batch.mail) },
      ],
      delivered: () => {
        watch.isDelivered = true;
        takeIfReady(rowId, watch);
      },
      returned: () => {
        endWatch(rowId, watch);
        batch.returned();
      },
    };
  };

  const registrations: Disposable[] = [
    deps.onTurnStarted((rowId, turn) => {
      latestTurns.set(rowId, turn);
      for (const watch of [...(watches.get(rowId) ?? [])]) {
        watch.turn ??= turn;
        takeIfReady(rowId, watch);
      }
    }),
  ];

  return {
    stateOf,
    async deliver(rowId, batch, mode) {
      const message = batchMessage(batch);
      if (mode === 'into-turn') {
        const isTaken = await chat.sendIntoTurn(rowId, message);
        return isTaken
          ? { taken: true, turn: latestTurns.get(rowId) ?? 0 }
          : { taken: false };
      }
      const turn = await chat.sendForReview(rowId, message);
      return turn === null ? { taken: false } : { taken: true, turn };
    },
    addLead(read) {
      return chat.addSendPrefix(({ rowId }) => {
        if (stateOf(rowId) === 'in-turn') {
          return null;
        }
        const batch = read(rowId);
        return batch === null ? null : prefixOf(rowId, batch);
      });
    },
    onTurnEnd(listener) {
      return deps.onTurnFinished(listener);
    },
    dispose() {
      for (const registration of registrations) {
        registration.dispose();
      }
      watches.clear();
    },
  };
}
