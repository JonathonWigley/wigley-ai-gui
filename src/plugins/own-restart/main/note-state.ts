import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { isJsonObject, isWholeNumber } from '../../../shared/json';
import { createSerialQueue } from '../../../shared/serial-queue';

export const NOTE_STATE_FILE = 'note-state.json';

export interface NoteState {
  hostSessionId: string;
  isReady: boolean;
  reason: string;
  failures: number;
}

export interface NoteStates {
  of(rowId: string, hostSessionId: string): NoteState | null;
  save(rowId: string, state: NoteState): Promise<void>;
  drop(rowId: string): Promise<void>;
}

export async function loadNoteStates(
  data: Files,
  log: PluginLog,
): Promise<NoteStates> {
  const saved = await readSavedStates(data, log);
  const states = saved ?? new Map<string, NoteState>();
  const writes = createSerialQueue();

  const write = async (): Promise<void> => {
    if (saved === null) {
      return;
    }
    const text = JSON.stringify(Object.fromEntries(states), null, 2);
    try {
      await writes.run(() => data.write(NOTE_STATE_FILE, text));
    } catch (error) {
      log(`${NOTE_STATE_FILE} not written: ${errorText(error)}`);
    }
  };

  return {
    of(rowId, hostSessionId) {
      const state = states.get(rowId);
      return state?.hostSessionId === hostSessionId ? state : null;
    },
    save(rowId, state) {
      states.set(rowId, state);
      return write();
    },
    drop(rowId) {
      states.delete(rowId);
      return write();
    },
  };
}

async function readSavedStates(
  data: Files,
  log: PluginLog,
): Promise<Map<string, NoteState> | null> {
  try {
    const text = await readIfPresent(data, NOTE_STATE_FILE);
    return text === null ? new Map() : parsedStates(text, log);
  } catch (error) {
    log(
      `${NOTE_STATE_FILE} unreadable, so it is left as it is and note states last until the app quits: ${errorText(error)}`,
    );
    return null;
  }
}

function parsedStates(text: string, log: PluginLog): Map<string, NoteState> {
  const parsed: unknown = JSON.parse(text);
  if (!isJsonObject(parsed)) {
    throw new Error('not an object of note states');
  }
  const states = new Map<string, NoteState>();
  for (const [rowId, state] of Object.entries(parsed)) {
    if (isNoteState(state)) {
      states.set(rowId, state);
    } else {
      log(`${NOTE_STATE_FILE}: the state of ${rowId} left out: wrong shape`);
    }
  }
  return states;
}

function isNoteState(value: unknown): value is NoteState {
  return (
    isJsonObject(value) &&
    typeof value.hostSessionId === 'string' &&
    typeof value.isReady === 'boolean' &&
    typeof value.reason === 'string' &&
    isWholeNumber(value.failures)
  );
}
