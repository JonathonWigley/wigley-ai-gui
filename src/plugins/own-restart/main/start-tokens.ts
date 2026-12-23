import { type AgentEvent, MAIN_AGENT_ID } from '../../../contracts/agent';
import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { isJsonObject, isWholeNumber } from '../../../shared/json';
import { createSerialQueue } from '../../../shared/serial-queue';

export const START_TOKENS_FILE = 'start-tokens.json';

export interface StartTokens {
  of(rowId: string, hostSessionId: string): number | null;
  save(rowId: string, hostSessionId: string, tokens: number): void;
  drop(rowId: string): void;
}

export interface StartWatch {
  agentEvent(rowId: string, hostSessionId: string, event: AgentEvent): void;
  conversationReset(rowId: string): void;
  conversationStarted(rowId: string, hostSessionId: string): void;
  closed(rowId: string): void;
}

interface SavedStart {
  hostSessionId: string;
  tokens: number;
}

type AwaitedStart =
  | { kind: 'conversation'; hostSessionId: string }
  | { kind: 'anyBut'; hostSessionId: string | null };

interface WatchedRow {
  hostSessionId: string | null;
  firstTokens: Map<string, number>;
  awaited: AwaitedStart | null;
}

export async function loadStartTokens(
  data: Files,
  log: PluginLog,
): Promise<StartTokens> {
  const saved = await readSavedStarts(data, log);
  const starts = saved ?? new Map<string, SavedStart>();
  const writes = createSerialQueue();

  const write = (): void => {
    if (saved === null) {
      return;
    }
    const text = JSON.stringify(Object.fromEntries(starts), null, 2);
    writes
      .run(() => data.write(START_TOKENS_FILE, text))
      .catch((error: unknown) =>
        log(`${START_TOKENS_FILE} not written: ${errorText(error)}`),
      );
  };

  return {
    of(rowId, hostSessionId) {
      const start = starts.get(rowId);
      return start?.hostSessionId === hostSessionId ? start.tokens : null;
    },
    save(rowId, hostSessionId, tokens) {
      starts.set(rowId, { hostSessionId, tokens });
      write();
    },
    drop(rowId) {
      if (starts.delete(rowId)) {
        write();
      }
    },
  };
}

export function createStartWatch(saved: Promise<StartTokens>): StartWatch {
  const rows = new Map<string, WatchedRow>();

  const rowOf = (rowId: string): WatchedRow => {
    const row = rows.get(rowId) ?? {
      hostSessionId: null,
      firstTokens: new Map<string, number>(),
      awaited: null,
    };
    rows.set(rowId, row);
    return row;
  };

  const keepFirst = (rowId: string, hostSessionId: string, tokens: number) => {
    void saved.then((starts) => {
      if (starts.of(rowId, hostSessionId) === null) {
        starts.save(rowId, hostSessionId, tokens);
      }
    });
  };

  return {
    agentEvent(rowId, hostSessionId, event) {
      if (event.type === 'sessionEnded') {
        return;
      }
      const row = rowOf(rowId);
      row.hostSessionId = hostSessionId;
      const isCounted =
        event.type === 'usage' &&
        event.agentId === MAIN_AGENT_ID &&
        event.contextTokens > 0;
      if (!isCounted) {
        return;
      }
      const tokens = row.firstTokens.get(hostSessionId) ?? event.contextTokens;
      row.firstTokens.set(hostSessionId, tokens);
      if (isAwaited(row.awaited, hostSessionId)) {
        row.awaited = null;
        keepFirst(rowId, hostSessionId, tokens);
      }
    },
    conversationReset(rowId) {
      const row = rowOf(rowId);
      if (row.awaited?.kind !== 'anyBut') {
        row.awaited = { kind: 'anyBut', hostSessionId: row.hostSessionId };
      }
    },
    conversationStarted(rowId, hostSessionId) {
      const row = rowOf(rowId);
      const tokens = row.firstTokens.get(hostSessionId) ?? null;
      row.awaited =
        tokens === null ? { kind: 'conversation', hostSessionId } : null;
      if (tokens !== null) {
        keepFirst(rowId, hostSessionId, tokens);
      }
    },
    closed(rowId) {
      rows.delete(rowId);
      void saved.then((starts) => starts.drop(rowId));
    },
  };
}

function isAwaited(
  awaited: AwaitedStart | null,
  hostSessionId: string,
): boolean {
  if (awaited === null) {
    return false;
  }
  const isNamed = awaited.hostSessionId === hostSessionId;
  return awaited.kind === 'conversation' ? isNamed : !isNamed;
}

async function readSavedStarts(
  data: Files,
  log: PluginLog,
): Promise<Map<string, SavedStart> | null> {
  try {
    const text = await readIfPresent(data, START_TOKENS_FILE);
    return text === null ? new Map() : parsedStarts(text, log);
  } catch (error) {
    log(
      `${START_TOKENS_FILE} unreadable, so it is left as it is and start sizes last until the app quits: ${errorText(error)}`,
    );
    return null;
  }
}

function parsedStarts(text: string, log: PluginLog): Map<string, SavedStart> {
  const parsed: unknown = JSON.parse(text);
  if (!isJsonObject(parsed)) {
    throw new Error('not an object of start sizes');
  }
  const starts = new Map<string, SavedStart>();
  for (const [rowId, start] of Object.entries(parsed)) {
    if (isSavedStart(start)) {
      starts.set(rowId, start);
    } else {
      log(`${START_TOKENS_FILE}: the start of ${rowId} left out: wrong shape`);
    }
  }
  return starts;
}

function isSavedStart(value: unknown): value is SavedStart {
  return (
    isJsonObject(value) &&
    typeof value.hostSessionId === 'string' &&
    isWholeNumber(value.tokens)
  );
}
