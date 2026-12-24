import type { Files } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import { isJsonObject, isWholeNumber } from '../../../shared/json';
import { loadRowStore, type RowStore } from './row-store';

export const NOTE_STATE_FILE = 'note-state.json';

export interface NoteFailure {
  at: number;
  why: string;
}

export interface NoteState {
  hostSessionId: string;
  isReady: boolean;
  reason: string;
  failures: number;
  restartFailed?: true;
  lastFailure?: NoteFailure;
}

export type NoteStates = RowStore<NoteState>;

export function loadNoteStates(
  data: Files,
  log: PluginLog,
): Promise<NoteStates> {
  return loadRowStore(data, log, {
    file: NOTE_STATE_FILE,
    isItem: isNoteState,
    itemName: 'state',
    itemsName: 'note states',
  });
}

function isNoteState(value: unknown): value is NoteState {
  return (
    isJsonObject(value) &&
    typeof value.hostSessionId === 'string' &&
    typeof value.isReady === 'boolean' &&
    typeof value.reason === 'string' &&
    isWholeNumber(value.failures) &&
    (value.restartFailed === undefined || value.restartFailed === true) &&
    (value.lastFailure === undefined || isNoteFailure(value.lastFailure))
  );
}

function isNoteFailure(value: unknown): value is NoteFailure {
  return (
    isJsonObject(value) &&
    typeof value.at === 'number' &&
    typeof value.why === 'string'
  );
}
