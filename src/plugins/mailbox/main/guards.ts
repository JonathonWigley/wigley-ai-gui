import type { AgentSender, MailMessage, SendRequest } from '../contract';

export interface GuardLimits {
  bodyCap: number;
  sendsPerMinute: number;
}

// How long an identical body to the same recipients is refused.
export const DUPLICATE_WINDOW_MS = 120_000;

const RATE_WINDOW_MS = 60_000;

function isSameAgent(sender: AgentSender, message: MailMessage): boolean {
  return (
    'agent' in message.from &&
    message.from.agent.rowId === sender.rowId &&
    message.from.agent.agentId === sender.agentId
  );
}

function isSameRecipientSet(
  a: readonly string[],
  b: readonly string[],
): boolean {
  const set = new Set(a);
  return set.size === new Set(b).size && b.every((rowId) => set.has(rowId));
}

function contentRefusal(request: SendRequest, bodyCap: number): string | null {
  if (request.body.trim() === '') {
    return 'body is empty';
  }
  const length = Array.from(request.body).length;
  if (length > bodyCap) {
    return `body is ${length} characters; the cap is ${bodyCap}: put the content in a file and send its path in refs`;
  }
  const isAnswerToNothing =
    request.kind === 'answer' && request.replyTo === null;
  if (isAnswerToNothing) {
    return 'an answer needs replyTo: the id of the message it answers';
  }
  const hasQuestionFields =
    request.answerBy !== null || request.onNoAnswer !== null;
  if (hasQuestionFields && request.kind !== 'question') {
    return 'answerBy and onNoAnswer go only on a question';
  }
  return null;
}

function duplicateRefusal(
  request: SendRequest,
  sent: readonly MailMessage[],
  now: number,
): string | null {
  const last = sent.findLast((message) =>
    isSameRecipientSet(message.to, request.to),
  );
  const isRepeat =
    last !== undefined &&
    last.body === request.body &&
    now - last.at < DUPLICATE_WINDOW_MS;
  return isRepeat
    ? `same as #${last.id}, sent ${Math.floor((now - last.at) / 1000)}s ago`
    : null;
}

function rateRefusal(
  sent: readonly MailMessage[],
  now: number,
  sendsPerMinute: number,
): string | null {
  const cap = Math.max(1, sendsPerMinute);
  const inWindow = sent.filter((message) => now - message.at < RATE_WINDOW_MS);
  if (inWindow.length < cap) {
    return null;
  }
  const leavesFirst = inWindow[inWindow.length - cap];
  const seconds = Math.max(
    1,
    Math.ceil((leavesFirst.at + RATE_WINDOW_MS - now) / 1000),
  );
  return `at most ${cap} messages a minute: send again in ${seconds}s`;
}

// Why an agent's `request` is refused, the first rule that fails giving the
// reason; null when it passes or the sender is the app. `history` holds the
// messages sent so far, oldest first.
export function guardRefusal(
  request: SendRequest,
  history: readonly MailMessage[],
  now: number,
  limits: GuardLimits,
): string | null {
  if (!('agent' in request.from)) {
    return null;
  }
  const sender = request.from.agent;
  const sent = history.filter((message) => isSameAgent(sender, message));
  return (
    contentRefusal(request, limits.bodyCap) ??
    duplicateRefusal(request, sent, now) ??
    rateRefusal(sent, now, limits.sendsPerMinute)
  );
}
