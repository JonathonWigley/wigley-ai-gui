import type { ChatEntry } from '../../../contracts/agent';
import { withoutCarriedEntry } from '../../../shared/carried-text';
import type { CarriedSwap, NoteSpan } from './carried-conversations';

export function restartEntryIdOf(to: string): string {
  return `restart:${to}`;
}

export function restartEntryOf({ to, at, line }: CarriedSwap): ChatEntry {
  return { kind: 'restart', id: restartEntryIdOf(to), at, ...line, raw: [] };
}

export function isInSpan(spans: readonly NoteSpan[], at: number): boolean {
  return spans.some(({ from, to }) => from <= at && at <= to);
}

// A process start or a carry-over follows each part, and either one ends the
// turn the part's last entry is in.
function withLastTurnEnded(entries: readonly ChatEntry[]): ChatEntry[] {
  return entries.map((entry, index) =>
    index === entries.length - 1 ? { ...entry, endsTurn: true } : entry,
  );
}

export async function chainHistory(
  chain: readonly CarriedSwap[],
  hostSessionId: string,
  before: number | null,
  read: (hostSessionId: string, before: number | null) => Promise<ChatEntry[]>,
  spansOf: (hostSessionId: string) => readonly NoteSpan[],
): Promise<ChatEntry[]> {
  const parts = await Promise.all([
    ...chain.map(({ from }) => read(from, null)),
    read(hostSessionId, before),
  ]);
  const earlierIds = new Set<string>();
  return parts.flatMap((part, index) => {
    const swap = chain.at(index);
    const conversationId = swap?.from ?? hostSessionId;
    const spans = spansOf(conversationId);
    const entries = part
      .filter(({ at }) => !isInSpan(spans, at))
      .flatMap((entry) => withoutCarriedEntry(entry) ?? [])
      .map((entry) =>
        earlierIds.has(entry.id)
          ? { ...entry, id: `${conversationId}:${entry.id}` }
          : entry,
      );
    for (const { id } of entries) {
      earlierIds.add(id);
    }
    const ended = withLastTurnEnded(entries);
    return swap === undefined ? ended : [...ended, restartEntryOf(swap)];
  });
}

export function withHistoryAhead(
  history: readonly ChatEntry[],
  shown: readonly ChatEntry[],
): readonly ChatEntry[] {
  const historyIds = new Set(history.map(({ id }) => id));
  const shownLines = new Map(
    shown
      .filter(({ kind, id }) => kind === 'restart' && historyIds.has(id))
      .map((line) => [line.id, line]),
  );
  return [
    ...history.map((entry) => shownLines.get(entry.id) ?? entry),
    ...shown.filter(({ id }) => !shownLines.has(id)),
  ];
}
