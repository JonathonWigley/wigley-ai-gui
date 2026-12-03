// Which turns notices alone started: chat's main part tells `turnFinished`
// listeners, and its page leaves those turns out on a row that hides notices.

import type { ChatEntry } from '../../contracts/agent';
import { readNotices } from './notice-frame';

// A message holding notice blocks and no text or image besides them.
function isNoticeOnlyMessage(entry: ChatEntry): boolean {
  if (entry.kind !== 'user') {
    return false;
  }
  const { notices, rest } = readNotices(entry.text);
  return notices.length > 0 && rest.trim() === '' && entry.images.length === 0;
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

// A turn that took in at least one message, each of them notices alone.
function isNoticeOnlyTurn(turn: readonly ChatEntry[]): boolean {
  const messages = turn.filter((entry) => entry.kind === 'user');
  return messages.length > 0 && messages.every(isNoticeOnlyMessage);
}

// The ids of the entries a row that hides notices draws nothing of: every
// entry of a harness turn notices alone started, but an error notice.
export function noticeTurnEntryIds(
  entries: readonly ChatEntry[],
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const turn of harnessTurns(entries)) {
    if (!isNoticeOnlyTurn(turn)) {
      continue;
    }
    for (const entry of turn) {
      const isError = entry.kind === 'notice' && entry.tone === 'error';
      if (!isError) {
        ids.add(entry.id);
      }
    }
  }
  return ids;
}

// Whether the entries after the entry `sinceId` took in notices alone: every
// harness turn among them that took in a message took in only notices, and one
// did. With `sinceId` null or gone, only the last harness turn holding an
// entry counts.
export function tookInNoticesOnly(
  entries: readonly ChatEntry[],
  sinceId: string | null,
): boolean {
  const sinceIndex =
    sinceId === null ? -1 : entries.findIndex((entry) => entry.id === sinceId);
  const turns =
    sinceIndex === -1
      ? harnessTurns(entries)
          .filter((turn) => turn.length > 0)
          .slice(-1)
      : harnessTurns(entries.slice(sinceIndex + 1));
  const turnsWithMessages = turns.filter((turn) =>
    turn.some((entry) => entry.kind === 'user'),
  );
  return (
    turnsWithMessages.length > 0 && turnsWithMessages.every(isNoticeOnlyTurn)
  );
}
