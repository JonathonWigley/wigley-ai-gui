import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { isJsonObject } from '../../../shared/json';

export const CARRIED_CONVERSATIONS_FILE = 'carried-conversations.json';

export interface CarriedSwap {
  from: string;
  to: string;
  at: number;
  line: {
    beforeTokens: number | null;
    afterTokens: number | null;
    reason: string;
    durationMs: number;
    path: string;
  };
}

export interface NoteSpan {
  hostSessionId: string;
  from: number;
  to: number;
}

export interface CarriedConversations {
  swapDone(swap: CarriedSwap): Promise<void>;
  noteEnded(span: NoteSpan): Promise<void>;
  chainOf(hostSessionId: string): readonly CarriedSwap[];
  noteSpansOf(hostSessionId: string): readonly NoteSpan[];
  isCarriedAway(hostSessionId: string): boolean;
  endOf(hostSessionId: string): string;
}

interface StoredRecord {
  swaps: CarriedSwap[];
  noteSpans: NoteSpan[];
  unparsedCount: number;
}

function isTokenCount(value: unknown): value is number | null {
  return value === null || typeof value === 'number';
}

function isSwapLine(value: unknown): value is CarriedSwap['line'] {
  return (
    isJsonObject(value) &&
    isTokenCount(value.beforeTokens) &&
    isTokenCount(value.afterTokens) &&
    typeof value.reason === 'string' &&
    typeof value.durationMs === 'number' &&
    typeof value.path === 'string'
  );
}

function isCarriedSwap(value: unknown): value is CarriedSwap {
  return (
    isJsonObject(value) &&
    typeof value.from === 'string' &&
    typeof value.to === 'string' &&
    typeof value.at === 'number' &&
    isSwapLine(value.line)
  );
}

function isNoteSpan(value: unknown): value is NoteSpan {
  return (
    isJsonObject(value) &&
    typeof value.hostSessionId === 'string' &&
    typeof value.from === 'number' &&
    typeof value.to === 'number'
  );
}

function parseRecord(text: string): StoredRecord {
  const parsed: unknown = JSON.parse(text);
  if (
    !isJsonObject(parsed) ||
    !Array.isArray(parsed.swaps) ||
    !Array.isArray(parsed.noteSpans)
  ) {
    throw new Error('not a record of carried conversations');
  }
  const swaps = parsed.swaps.filter(isCarriedSwap);
  const noteSpans = parsed.noteSpans.filter(isNoteSpan);
  const itemCount = parsed.swaps.length + parsed.noteSpans.length;
  return {
    swaps,
    noteSpans,
    unparsedCount: itemCount - swaps.length - noteSpans.length,
  };
}

export function createCarriedConversations(
  data: Files,
  log: PluginLog,
): CarriedConversations & { load(): Promise<void> } {
  const swapByNewId = new Map<string, CarriedSwap>();
  const newIdsByOldId = new Map<string, Set<string>>();
  const spansByConversation = new Map<string, Map<number, NoteSpan>>();
  let lastWrite: Promise<void> = Promise.resolve();
  let isUnreadable = false;

  function putSwap(swap: CarriedSwap): void {
    const replaced = swapByNewId.get(swap.to);
    if (replaced !== undefined) {
      newIdsByOldId.get(replaced.from)?.delete(swap.to);
    }
    swapByNewId.set(swap.to, swap);
    const newIds = newIdsByOldId.get(swap.from) ?? new Set<string>();
    newIdsByOldId.set(swap.from, newIds.add(swap.to));
  }

  function latestSwapFrom(hostSessionId: string): CarriedSwap | undefined {
    return [...(newIdsByOldId.get(hostSessionId) ?? [])]
      .flatMap((newId) => swapByNewId.get(newId) ?? [])
      .toSorted((a, b) => a.at - b.at)
      .at(-1);
  }

  function putSpan(span: NoteSpan): void {
    const spans =
      spansByConversation.get(span.hostSessionId) ??
      new Map<number, NoteSpan>();
    spansByConversation.set(span.hostSessionId, spans.set(span.from, span));
  }

  async function write(): Promise<void> {
    if (isUnreadable) {
      log(
        `${CARRIED_CONVERSATIONS_FILE} is unreadable, so it is left as it is`,
      );
      return;
    }
    const record = {
      swaps: [...swapByNewId.values()],
      noteSpans: [...spansByConversation.values()].flatMap((spans) => [
        ...spans.values(),
      ]),
    };
    try {
      await data.write(
        CARRIED_CONVERSATIONS_FILE,
        JSON.stringify(record, null, 2),
      );
    } catch (error) {
      log(`${CARRIED_CONVERSATIONS_FILE} not written: ${errorText(error)}`);
    }
  }

  function save(): Promise<void> {
    lastWrite = lastWrite.then(write);
    return lastWrite;
  }

  return {
    async load() {
      try {
        const text = await readIfPresent(data, CARRIED_CONVERSATIONS_FILE);
        if (text === null) {
          return;
        }
        const { swaps, noteSpans, unparsedCount } = parseRecord(text);
        swaps.forEach(putSwap);
        noteSpans.forEach(putSpan);
        if (unparsedCount > 0) {
          log(
            `${CARRIED_CONVERSATIONS_FILE}: ${unparsedCount} item(s) left out: they do not parse`,
          );
        }
      } catch (error) {
        isUnreadable = true;
        log(`${CARRIED_CONVERSATIONS_FILE} unreadable: ${errorText(error)}`);
      }
    },
    swapDone(swap) {
      putSwap(swap);
      return save();
    },
    noteEnded(span) {
      putSpan(span);
      return save();
    },
    chainOf(hostSessionId) {
      const newestFirst: CarriedSwap[] = [];
      const metIds = new Set<string>();
      let id = hostSessionId;
      let swap = swapByNewId.get(id);
      while (swap !== undefined && !metIds.has(id)) {
        metIds.add(id);
        newestFirst.push(swap);
        id = swap.from;
        swap = swapByNewId.get(id);
      }
      return newestFirst.toReversed();
    },
    noteSpansOf(hostSessionId) {
      return [...(spansByConversation.get(hostSessionId)?.values() ?? [])];
    },
    isCarriedAway(hostSessionId) {
      return (newIdsByOldId.get(hostSessionId)?.size ?? 0) > 0;
    },
    endOf(hostSessionId) {
      const metIds = new Set([hostSessionId]);
      let id = hostSessionId;
      let swap = latestSwapFrom(id);
      while (swap !== undefined && !metIds.has(swap.to)) {
        id = swap.to;
        metIds.add(id);
        swap = latestSwapFrom(id);
      }
      return id;
    },
  };
}
