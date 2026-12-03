// Which turns notices alone started: chat's main part tells `turnFinished`
// listeners, and its page leaves those turns out on a row that hides notices.

import { type ChatEntry, MAIN_AGENT_ID } from '../../contracts/agent';
import { readNotices } from './notice-frame';

// A message holding notice blocks and no text or image besides them.
function isNoticeOnlyMessage(entry: ChatEntry): boolean {
  if (entry.kind !== 'user') {
    return false;
  }
  const { notices, rest } = readNotices(entry.text);
  return notices.length > 0 && rest.trim() === '' && entry.images.length === 0;
}

function isAgentWork(entry: ChatEntry): boolean {
  return (
    entry.kind === 'assistant' ||
    entry.kind === 'thinking' ||
    entry.kind === 'tool'
  );
}

// `entries` cut into harness turns, each ending at its result entry; the last
// holds the entries after the last result, a running turn's or none.
function harnessTurns(entries: readonly ChatEntry[]): ChatEntry[][] {
  const turns: ChatEntry[][] = [[]];
  for (const entry of entries) {
    turns[turns.length - 1].push(entry);
    if (entry.kind === 'result') {
      turns.push([]);
    }
  }
  return turns;
}

// A turn a notice started, before any work of the agent's, and that took in
// no message but notices.
function isNoticeOnlyTurn(turn: readonly ChatEntry[]): boolean {
  const firstMessage = turn.findIndex((entry) => entry.kind === 'user');
  if (firstMessage === -1) {
    return false;
  }
  const agentStartedIt = turn.slice(0, firstMessage).some(isAgentWork);
  const messages = turn.filter((entry) => entry.kind === 'user');
  return !agentStartedIt && messages.every(isNoticeOnlyMessage);
}

// The ids of the entries a row that hides notices draws nothing of: every
// entry of a harness turn notices alone started, from its first message on,
// but an error notice.
export function noticeTurnEntryIds(
  entries: readonly ChatEntry[],
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const turn of harnessTurns(entries)) {
    if (!isNoticeOnlyTurn(turn)) {
      continue;
    }
    const firstMessage = turn.findIndex((entry) => entry.kind === 'user');
    for (const entry of turn.slice(firstMessage)) {
      const isError = entry.kind === 'notice' && entry.tone === 'error';
      if (!isError) {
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

// Whether the turns since `sinceId` (`turnsSince`) took in notices alone:
// every one that took in a message is a turn notices alone started, and one is.
export function tookInNoticesOnly(
  entries: readonly ChatEntry[],
  sinceId: string | null,
): boolean {
  const turnsWithMessages = turnsSince(entries, sinceId).filter((turn) =>
    turn.some((entry) => entry.kind === 'user'),
  );
  return (
    turnsWithMessages.length > 0 && turnsWithMessages.every(isNoticeOnlyTurn)
  );
}

// The main agent's last text, trimmed, in the turns since `sinceId`
// (`turnsSince`) that notices alone started; null when it wrote none.
export function noticeTurnReply(
  entries: readonly ChatEntry[],
  sinceId: string | null,
): string | null {
  const reply = turnsSince(entries, sinceId)
    .filter(isNoticeOnlyTurn)
    .flat()
    .findLast(
      (entry) =>
        entry.kind === 'assistant' &&
        entry.agentId === MAIN_AGENT_ID &&
        entry.text.trim() !== '',
    );
  return reply?.kind === 'assistant' ? reply.text.trim() : null;
}
