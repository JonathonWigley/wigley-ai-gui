import type { TurnBlock } from '../../contracts/agent';
import type { Disposable } from '../../contracts/disposable';
import type { DependencyKey, EventShape } from '../../contracts/plugin';
import type { KeyedSlotKey } from '../../contracts/state';
import type { SessionFacts } from '../checks/contract';

// What an agent sends, in the order the `send_message` tool lists them.
export const AGENT_KINDS = [
  'question',
  'answer',
  'blocker',
  'handoff',
  'result',
  'decision',
  'progress',
  'note',
] as const;
export type AgentKind = (typeof AGENT_KINDS)[number];

// What the app sends for itself, each with its own `EventData` record.
export const EVENT_KINDS = [
  'worker-stopped',
  'worker-ended',
  'worker-stalled',
  'form-handoff',
  'review-reminder',
  'role-changed',
  'link-changed',
  'standing-changed',
  'decisions-pinned',
  'domain-pending',
  'build-finished',
  'question-unanswered',
  'claim-conflict',
  'stage-held',
  'stage-sent-back',
  'stage-released',
  'reset-list',
  'card-refused',
  'ledger-unreadable',
  'verdict-refused',
  'cards-left-open',
  'background-command',
  'signed-in',
  'cards-stopped',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export type MailKind = AgentKind | EventKind;

// The part of `managers.everyRow` the mailbox reads: `managers` keyed by manager
// row, `workers` each worker row's manager row.
export interface LinesState {
  managers: Readonly<Record<string, unknown>>;
  workers: Readonly<Record<string, string>>;
}

// `agentId` is the subagent's id, null for the session's main agent; `title`
// is the session's title at send time.
export interface AgentSender {
  rowId: string;
  agentId: string | null;
  title: string;
}

// An agent, or the app under the sending plugin's id.
export type Sender = { agent: AgentSender } | { app: string };

// The row whose agent sent `message`, null for the app.
export function senderRowOf(message: { from: Sender }): string | null {
  return 'agent' in message.from ? message.from.agent.rowId : null;
}

export interface MailRef {
  type: 'file' | 'branch' | 'commit' | 'plan' | 'message';
  value: string;
}

// The worker stop gate's outcome for a worker's last stop it blocked or let
// through: the stops it blocked in a row, whether the last went through with
// lines still missing, and those lines.
export interface GateOutcome {
  nudges: number;
  letThrough: boolean;
  missing: string[];
}

// The worker a `worker-stopped`, `worker-ended` or `worker-stalled` event is
// about. `facts` (null when not read), `gate` (null when the gate blocked no
// stop since the last run-ending event) and `flagged` (the flagged run-ending
// events in a row) are set on a `worker-stopped` only, else null, null and 0.
export interface StoppedWorker {
  rowId: string;
  title: string;
  project: string;
  workflow: string | null;
  stage: string | null;
  replyLines: readonly string[];
  hookLines: readonly string[];
  facts: SessionFacts | null;
  gate: GateOutcome | null;
  flagged: number;
}

// What ended a worker's run: a `result`, `blocker` or `question` its main
// agent sent its manager in the run, or an `answer` with no open work left, by
// message id; an open form of its own; or a plan hold the run began.
export type TerminalAction =
  | { on: 'result' | 'blocker' | 'question' | 'answer'; message: number }
  | { on: 'open-form' }
  | { on: 'plan-hold' };

// Each event kind's typed record. `needsManager` is false whenever the
// worker's mail was not read, else true on a `worker-stopped` whose `terminal`
// and `waitingOn` are null and on a `worker-ended` mid-turn with no `terminal`.
export type EventData =
  | {
      kind: 'worker-stopped';
      worker: StoppedWorker;
      needsManager: boolean;
      terminal: TerminalAction | null;
      waitingOn: 'own-work' | null;
      // What the provider refused the worker's turn for; null when the turn was not refused.
      refusal: TurnBlock | null;
    }
  | {
      kind: 'worker-ended';
      worker: StoppedWorker;
      needsManager: boolean;
      terminal: TerminalAction | null;
    }
  | {
      kind: 'worker-stalled';
      worker: StoppedWorker;
      // The stall wakes the manager: the worker's first stall of a wait with no commit since its last stop.
      needsManager: boolean;
      minutes: number;
      running: number;
    }
  | {
      kind: 'form-handoff';
      roundId: string;
      ownerRowId: string;
      stop: 'before-user' | 'after-user';
    }
  | {
      kind: 'review-reminder';
      rounds: readonly {
        roundId: string;
        workerRowId: string;
        heading: string;
      }[];
      stages: readonly {
        workerRowId: string;
        // The stage id.
        stage: string;
        subject: string;
      }[];
    }
  | { kind: 'role-changed'; role: string | null; isManager: boolean }
  | { kind: 'link-changed'; managerRowId: string | null; managerTitle: string }
  | { kind: 'standing-changed'; nodes: readonly string[] }
  | { kind: 'decisions-pinned'; domains: readonly string[] }
  | { kind: 'domain-pending'; title: string }
  | {
      kind: 'build-finished';
      stage: 'failing' | 'ended' | 'set-ended';
      backendId: string;
      gameId: string;
      setRunId: string | null;
      builds: readonly {
        buildId: string;
        result: 'success' | 'failure' | 'cancelled' | null;
      }[];
    }
  | {
      kind: 'question-unanswered';
      questionId: number;
      onNoAnswer: string | null;
    }
  | {
      kind: 'claim-conflict';
      rowIds: readonly [string, string];
      target: string;
    }
  | {
      kind: 'stage-held';
      workerRowId: string;
      // The qualified workflow id.
      workflow: string;
      // The stage id.
      stage: string;
      word: string;
      subject: string;
      sendBacksLeft: number;
    }
  | {
      kind: 'stage-sent-back';
      reviewerRowId: string;
      // The stage id.
      stage: string;
      word: string;
      subject: string;
      note: string;
      sendBacksLeft: number;
    }
  | {
      kind: 'stage-released';
      workerRowId: string;
      // The stage id.
      stage: string;
      by: 'user';
    }
  | {
      kind: 'reset-list';
      // The plan usage reset, epoch ms.
      resetAt: number;
      // The ids of the cards parked until the reset.
      cards: readonly string[];
    }
  | {
      kind: 'card-refused';
      card: string;
      // The refused move in plain words, such as `link worker <row>`.
      move: string;
      // Each reason line the intake tool printed.
      reasons: string[];
    }
  | {
      kind: 'ledger-unreadable';
      // The ledger's folder name.
      ledger: string;
      // The line the board read logged for it.
      reason: string;
    }
  | { kind: 'signed-in' }
  | {
      kind: 'verdict-refused';
      // The entry of the worker's `Judged:` line, as written.
      entry: string;
      // Why it was not recorded: the reason it does not read, or each reason line the intake tool printed.
      reasons: string[];
    }
  | {
      kind: 'cards-stopped';
      workerTitle: string;
      cards: readonly { id: string; stopped: string }[];
    }
  | {
      kind: 'cards-left-open';
      // The ids of the cards left open, or the one the install card was not opened on.
      cards: readonly string[];
      // Why the worker's result counts as not pushed, a line each.
      reasons: string[];
    }
  | {
      kind: 'background-command';
      what: 'stopped';
      taskId: string;
      agentId: string;
    };

// One message as stored. `to` holds row ids and `toTitles` their titles at send
// time, parallel to it; `copies` the manager rows a copy went to. `subject` is
// the body's first line, cut. `answerBy` is whole minutes after `at`. `data` is
// set exactly for an event kind, with `data.kind === kind`.
export interface MailMessage {
  id: number;
  at: number;
  from: Sender;
  to: readonly string[];
  toTitles: readonly string[];
  copies: readonly string[];
  kind: MailKind;
  subject: string;
  body: string;
  refs: readonly MailRef[];
  important: boolean;
  replyTo: number | null;
  forwardOf: number | null;
  answerBy: number | null;
  onNoAnswer: string | null;
  key: string | null;
  data: EventData | null;
}

// What a sender hands `send`; the mailbox fills in the rest.
export interface SendRequest extends Omit<
  MailMessage,
  'id' | 'at' | 'subject' | 'toTitles' | 'copies'
> {}

// `receipts` resolves, and never rejects, once every recipient, copies
// included, has a receipt in `FINAL_RECEIPT_STATES`: each recipient's first
// such receipt, in `to` then `copies` order.
export type SendResult =
  | { ok: true; id: number; receipts: Promise<readonly Receipt[]> }
  | { ok: false; refusal: string };

export type Delivery = 'interrupt' | 'next-turn' | 'record';

export const RECEIPT_STATES = [
  'queued',
  'held',
  'delivered',
  'returned',
  'read',
  'recorded',
  'dropped',
] as const;
export type ReceiptState = (typeof RECEIPT_STATES)[number];

// `returned` is not final: returned mail is owed again at the front of the
// row's queue.
export const FINAL_RECEIPT_STATES: readonly ReceiptState[] = [
  'delivered',
  'read',
  'recorded',
  'dropped',
];

// `turn` is set on `delivered`; `reason` on `dropped`.
export interface Receipt {
  messageId: number;
  rowId: string;
  state: ReceiptState;
  at: number;
  turn: number | null;
  copy: boolean;
  reason: string | null;
}

// Whether `receipt`'s row took its message into a turn, and which: a
// `delivered` receipt's own turn, or `latestTurn`, the row's latest turn known,
// for a `read` one; null when the receipt took nothing in.
export function takenInTurn(
  receipt: Receipt,
  latestTurn: number | null,
): { turn: number | null } | null {
  switch (receipt.state) {
    case 'delivered':
      return receipt.turn === null ? null : { turn: receipt.turn };
    case 'read':
      // read_messages runs inside the reader's running turn.
      return { turn: latestTurn };
    default:
      return null;
  }
}

export interface RowMail {
  message: MailMessage;
  receipts: readonly Receipt[];
}

// A message a row is owed; `forwarded` is the `forwardOf` message, null when
// it names none or it is not loaded. `suffix` is text the delivery adds under
// the body after a blank line, the stored body staying the sender's own.
export interface OwedMail {
  message: MailMessage;
  copy: boolean;
  forwarded: MailMessage | null;
  suffix?: string;
}

// A message on its way out. `inConversation`: the row's conversation already
// holds it whole, from a turn that ended unanswered.
export interface OutgoingMail extends OwedMail {
  inConversation: boolean;
}

// `blocked`: the provider refuses the row's turns until the user acts or its
// limit resets.
export type RecipientState =
  | 'in-turn'
  | 'idle'
  | 'resting'
  | 'user-stopped'
  | 'blocked';

export type TransportOutcome = { taken: true; turn: number } | { taken: false };

// The mail that leads a row's next turn: `taken` once a turn took it in,
// `returned` when it came back unread.
export interface LeadBatch {
  mail: readonly OutgoingMail[];
  taken(turn: number): void;
  returned(): void;
}

// How text reaches a session's agent. `stateOf` is null for a row the
// transport does not carry. `deliver` writes into the running turn when one
// takes the batch in, else sends it to start a turn, starting a resting row's
// process, and resolves with the turn that took it in. `onTurnEnd` hears a
// row's turn end, idle or resting; `onProcessStart` its new process start,
// whatever started it; `onTakenLate` mail a write handed back unread that the
// row's process took in after all, at `turn`; `onKept` mail a write handed back
// unread that the row's conversation holds all the same; `onContextReset` a
// conversation that may hold no mail sent before, `isNewConversation` when the
// row's conversation is a new one; `onUnblocked` a `blocked` row
// that took no turn to end it.
export interface Transport {
  stateOf(rowId: string): RecipientState | null;
  deliver(
    rowId: string,
    batch: readonly OutgoingMail[],
  ): Promise<TransportOutcome>;
  addLead(read: (rowId: string) => LeadBatch | null): Disposable;
  onTurnEnd(listener: (rowId: string) => void): Disposable;
  onProcessStart(listener: (rowId: string) => void): Disposable;
  onTakenLate(
    listener: (rowId: string, ids: readonly number[], turn: number) => void,
  ): Disposable;
  onKept(listener: (rowId: string, ids: readonly number[]) => void): Disposable;
  onContextReset(
    listener: (rowId: string, isNewConversation: boolean) => void,
  ): Disposable;
  onUnblocked(listener: (rowId: string) => void): Disposable;
}

// A row's Messages section. `mail` holds the row's newest `VIEW_MAIL_MAX`
// messages, oldest first, each with all its receipts; `held` is the stop
// hold's waiting count, null while no hold is up; `replies` maps a message id
// to the session's reply in a turn that mail alone started.
export interface MailView {
  mail: readonly RowMail[];
  held: number | null;
  replies: Readonly<Record<string, string>>;
}

// `messagesOf` lists every message the row sent, was sent or was copied at or
// before `until`, oldest first, with all its receipts. `release` resolves with
// the count that was waiting, null when the row was not held. `heldCount` is
// the count waiting while the row is held, null while it is not or before the
// store loaded. `holdResults` registers the one test a sent message is held
// back by: a message it passes at the send is stored and logged as sent, its
// recipients get a `held` receipt, and it is owed to none until
// `releaseMessage` owes it to every recipient, `suffix.text` added at delivery
// for the recipient `suffix.rowId` alone; disposing the registration owes
// every message still held with no suffix, and so does a restart. Disposing a
// registration a later one replaced leaves the later one's test in place.
// `releaseMessage` does nothing for a message not held back.
export interface MailboxMainExports {
  send(request: SendRequest): Promise<SendResult>;
  messagesOf(rowId: string, until: number): Promise<readonly RowMail[]>;
  hold(rowId: string): void;
  release(rowId: string): Promise<number | null>;
  heldCount(rowId: string): number | null;
  holdResults(test: (message: MailMessage) => boolean): Disposable;
  releaseMessage(id: number, suffix: MessageSuffix | null): void;
}

// Text a released message carries under its body for one recipient row.
export interface MessageSuffix {
  rowId: string;
  text: string;
}

// Heard as `mailbox.receipt`: every receipt as it is written.
export interface MailboxMainEvents extends EventShape {
  receipt: Receipt;
}

export const mailboxMainKey: DependencyKey<
  MailboxMainExports,
  'main',
  'mailbox'
> = { id: 'mailbox', process: 'main' };

// Each row's Messages section, keyed by row id.
export const mailboxViewsSlot: KeyedSlotKey<MailView, 'main', 'mailbox'> = {
  id: 'mailbox.views',
  process: 'main',
  kind: 'keyed',
};
