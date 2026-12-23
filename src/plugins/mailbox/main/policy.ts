import type { Delivery, MailKind, MailMessage } from '../contract';

const DIRECT_DELIVERY: Readonly<Record<MailKind, Delivery>> = {
  question: 'interrupt',
  answer: 'interrupt',
  blocker: 'interrupt',
  handoff: 'interrupt',
  result: 'interrupt',
  decision: 'interrupt',
  progress: 'record',
  note: 'next-turn',
  'worker-stopped': 'next-turn',
  'worker-ended': 'next-turn',
  'worker-stalled': 'next-turn',
  'form-handoff': 'interrupt',
  'review-reminder': 'interrupt',
  'role-changed': 'next-turn',
  'link-changed': 'next-turn',
  'standing-changed': 'next-turn',
  'decisions-pinned': 'next-turn',
  'domain-pending': 'next-turn',
  'build-finished': 'interrupt',
  'question-unanswered': 'interrupt',
  'claim-conflict': 'interrupt',
  'stage-held': 'interrupt',
  'stage-sent-back': 'interrupt',
  'stage-released': 'record',
  'reset-list': 'interrupt',
  'card-refused': 'next-turn',
  'ledger-unreadable': 'next-turn',
  'verdict-refused': 'next-turn',
  'cards-left-open': 'next-turn',
  'background-command': 'interrupt',
  'signed-in': 'interrupt',
  'cards-stopped': 'next-turn',
};

const INTERRUPTING_COPY_KINDS: readonly MailKind[] = [
  'question',
  'blocker',
  'decision',
];

// The instructions a new process starts with carry the current role, link and standing instructions.
const PROCESS_SCOPED_KINDS: readonly MailKind[] = [
  'role-changed',
  'link-changed',
  'standing-changed',
];

// Whether `message` is owed only to the process it was sent to: a new
// process's start drops it, whether a mailbox write started it or not.
export function isProcessScoped(message: MailMessage): boolean {
  return PROCESS_SCOPED_KINDS.includes(message.kind);
}

export function isConversationScoped(message: MailMessage): boolean {
  return message.kind === 'signed-in';
}

function needsManager(message: MailMessage): boolean {
  const { data } = message;
  const isWorkerStop =
    data?.kind === 'worker-stopped' ||
    data?.kind === 'worker-ended' ||
    data?.kind === 'worker-stalled';
  return isWorkerStop && data.needsManager;
}

function deliveryByKind(message: MailMessage, copy: boolean): Delivery {
  const direct = needsManager(message)
    ? 'interrupt'
    : DIRECT_DELIVERY[message.kind];
  const keepsDirectDelivery = !copy || direct === 'record';
  if (keepsDirectDelivery) {
    return direct;
  }
  return INTERRUPTING_COPY_KINDS.includes(message.kind)
    ? 'interrupt'
    : 'next-turn';
}

// How `message` reaches one recipient, `copy` true for a manager's copy: a
// `record` kind stays `record` on a copy too, and `important` raises a
// `next-turn` delivery to `interrupt` and never makes a `record` one deliver.
export function deliveryOf(message: MailMessage, copy: boolean): Delivery {
  const delivery = deliveryByKind(message, copy);
  return message.important && delivery === 'next-turn' ? 'interrupt' : delivery;
}
