// Which turns mail alone started and what mail they took in: chat's main part
// tells `turnFinished` listeners, and its page leaves those turns out on a
// chat-only row.

import { type ChatEntry, MAIN_AGENT_ID } from '../../contracts/agent';
import { type EnvelopeHeader, readEnvelopes } from '../../shared/mail-envelope';
import {
  joinParts,
  readNotesAhead,
  splitWritten,
} from '../../shared/message-parts';
import { writtenBy } from '../../shared/written-by';
import type { MailTurnReply } from './contract';

// The messages a text holds ahead of any brief; `stillOwed`, the ids of those
// it names that the conversation already held; and `rest`: the text before them
// and after the mail's end line, each trimmed, then the brief, marked, joined by
// blank lines, '' when all are blank.
export function readMail(text: string): {
  stillOwed: readonly number[];
  mail: readonly { header: EnvelopeHeader; body: string }[];
  rest: string;
} {
  const { ahead, writer, written } = splitWritten(text);
  const { before, stillOwed, mail, after } = readEnvelopes(ahead);
  const brief = writer === null ? '' : writtenBy(writer, written);
  const rest = joinParts([before.trim(), after.trim(), brief]);
  return { stillOwed, mail, rest };
}

// The ids of the mail a text holds or names as still owed, in order.
export function mailIdsIn(text: string): readonly number[] {
  const { stillOwed, mail } = readMail(text);
  return [...stillOwed, ...mail.map(({ header }) => header.id)];
}

// A message holding or naming mail, nothing but app notes besides, and no image.
function isMailOnlyMessage(entry: ChatEntry): boolean {
  if (entry.kind !== 'user') {
    return false;
  }
  const { rest } = readMail(readNotesAhead(entry.text).rest);
  const holdsMail = mailIdsIn(entry.text).length > 0;
  return holdsMail && rest === '' && entry.images.length === 0;
}

function isAgentWork(
  entry: ChatEntry,
): entry is Extract<ChatEntry, { kind: 'assistant' | 'thinking' | 'tool' }> {
  return (
    entry.kind === 'assistant' ||
    entry.kind === 'thinking' ||
    entry.kind === 'tool'
  );
}

function endsTurn(entry: ChatEntry): boolean {
  return entry.kind === 'result' || entry.endsTurn === true;
}

// `entries` cut into harness turns, each ending at its result entry, or in
// saved history at the entry marked `endsTurn`; the last holds the entries
// after the last end, a running turn's or none.
function harnessTurns(entries: readonly ChatEntry[]): ChatEntry[][] {
  const turns: ChatEntry[][] = [[]];
  for (const entry of entries) {
    turns[turns.length - 1].push(entry);
    if (endsTurn(entry)) {
      turns.push([]);
    }
  }
  return turns;
}

// A turn mail started, before any work of the agent's, and that took in no
// message but mail.
function isMailOnlyTurn(turn: readonly ChatEntry[]): boolean {
  const firstMessage = turn.findIndex((entry) => entry.kind === 'user');
  if (firstMessage === -1) {
    return false;
  }
  const agentStartedIt = turn.slice(0, firstMessage).some(isAgentWork);
  const messages = turn.filter((entry) => entry.kind === 'user');
  return !agentStartedIt && messages.every(isMailOnlyMessage);
}

// The ids of the entries a chat-only row draws nothing of: every entry of a
// harness turn mail alone started, from its first message on, but an error
// notice, an answer to the user's own command and an entry `shownAnyway` passes.
export function mailTurnEntryIds(
  entries: readonly ChatEntry[],
  shownAnyway: (entry: ChatEntry) => boolean = () => false,
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const turn of harnessTurns(entries)) {
    if (!isMailOnlyTurn(turn)) {
      continue;
    }
    const firstMessage = turn.findIndex((entry) => entry.kind === 'user');
    for (const entry of turn.slice(firstMessage)) {
      const isForUser =
        entry.kind === 'notice' &&
        (entry.tone === 'error' || entry.answersUser === true);
      if (!isForUser && !shownAnyway(entry)) {
        ids.add(entry.id);
      }
    }
  }
  return ids;
}

// The harness turns after the entry `sinceId`; with `sinceId` null or gone,
// only the last harness turn holding an entry.
function turnsSince(
  entries: readonly ChatEntry[],
  sinceId: string | null,
): ChatEntry[][] {
  const sinceIndex =
    sinceId === null ? -1 : entries.findIndex((entry) => entry.id === sinceId);
  return sinceIndex === -1
    ? harnessTurns(entries)
        .filter((turn) => turn.length > 0)
        .slice(-1)
    : harnessTurns(entries.slice(sinceIndex + 1));
}

// Whether the turns since `sinceId` (`turnsSince`) took in mail alone: every
// one that took in a message is a turn mail alone started, and one is.
export function tookInMailOnly(
  entries: readonly ChatEntry[],
  sinceId: string | null,
): boolean {
  const turnsWithMessages = turnsSince(entries, sinceId).filter((turn) =>
    turn.some((entry) => entry.kind === 'user'),
  );
  return (
    turnsWithMessages.length > 0 && turnsWithMessages.every(isMailOnlyTurn)
  );
}

// Whether the main agent wrote text, thought or called a tool in the turns
// since `sinceId` (`turnsSince`).
export function mainAgentWorked(
  entries: readonly ChatEntry[],
  sinceId: string | null,
): boolean {
  return turnsSince(entries, sinceId)
    .flat()
    .some((entry) => isAgentWork(entry) && entry.agentId === MAIN_AGENT_ID);
}

// The ids of the mail in the messages the turns since `sinceId` (`turnsSince`)
// took in, in the order taken in.
export function mailTakenIn(
  entries: readonly ChatEntry[],
  sinceId: string | null,
): readonly number[] {
  return mailIdsOf(turnsSince(entries, sinceId).flat());
}

function mailIdsOf(entries: readonly ChatEntry[]): readonly number[] {
  return entries.flatMap((entry) =>
    entry.kind === 'user' ? mailIdsIn(entry.text) : [],
  );
}

// The main agent's last text, trimmed, in the turns since `sinceId`
// (`turnsSince`) that mail alone started; null when it wrote none.
export function mailTurnReply(
  entries: readonly ChatEntry[],
  sinceId: string | null,
): string | null {
  return lastTextIn(turnsSince(entries, sinceId).filter(isMailOnlyTurn).flat());
}

// The main agent's last text in `entries`, trimmed; null when it wrote none.
function lastTextIn(entries: readonly ChatEntry[]): string | null {
  const reply = entries.findLast(
    (entry) =>
      entry.kind === 'assistant' &&
      entry.agentId === MAIN_AGENT_ID &&
      entry.text.trim() !== '',
  );
  return reply?.kind === 'assistant' ? reply.text.trim() : null;
}

// Whether the main agent's last entry is a reply, so its turn came to its own
// end; notices, compactions and lines outside the conversation say nothing of
// the turn.
export function endsWithReply(entries: readonly ChatEntry[]): boolean {
  const last = entries.findLast(
    (entry) =>
      entry.kind !== 'notice' &&
      entry.kind !== 'compaction' &&
      !('outsideConversation' in entry && entry.outsideConversation === true) &&
      !('agentId' in entry && entry.agentId !== MAIN_AGENT_ID),
  );
  return last?.kind === 'assistant';
}

// The reply of each finished turn mail alone started that wrote one, oldest
// first. A saved turn, which holds no result, finished when it ends with a
// reply: one cut at a tool call left no answer.
export function mailTurnReplies(
  entries: readonly ChatEntry[],
): readonly MailTurnReply[] {
  return harnessTurns(entries).flatMap((turn) => {
    const isFinished =
      turn.some((entry) => entry.kind === 'result') ||
      (turn.some(endsTurn) && endsWithReply(turn));
    const reply = isFinished && isMailOnlyTurn(turn) ? lastTextIn(turn) : null;
    return reply === null ? [] : [{ mailIds: mailIdsOf(turn), reply }];
  });
}
