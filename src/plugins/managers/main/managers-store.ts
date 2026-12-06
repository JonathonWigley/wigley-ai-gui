import { type Files, readIfPresent } from '../../../contracts/files';
import { isJsonObject } from '../../../shared/json';
import { createSerialQueue } from '../../../shared/serial-queue';
import {
  EMPTY_MANAGERS_STATE,
  type EndedManager,
  type ManagersState,
} from '../contract';

export const MANAGERS_FILE = 'managers.json';

export interface ManagersStore {
  // The saved state; the empty state when the file is missing. Rejects, naming the file, when it holds anything but a
  // managers state. Drops, without error, each link to a row that is no manager and each link of a manager row. A file
  // saved before ended managers reads none; a key the state does not hold, such as an earlier run's `notifications` or
  // the retired `workerRules` of a manager or an ended manager, whatever its type, is ignored.
  load(): Promise<ManagersState>;
  // Writes `state` whole, after every earlier write has settled.
  save(state: ManagersState): Promise<void>;
  // Resolves once every write asked so far has settled.
  settled(): Promise<void>;
}

// The file as saved: a file written before ended managers has none.
interface SavedState {
  managers: Record<string, { answersForms: boolean }>;
  workers: Record<string, string>;
  ended?: Record<string, EndedManager>;
}

function isManagerEntry(value: unknown): boolean {
  return isJsonObject(value) && typeof value.answersForms === 'boolean';
}

function isEndedEntry(value: unknown): boolean {
  if (!isJsonObject(value)) {
    return false;
  }
  const isTextOrNull = (text: unknown) =>
    text === null || typeof text === 'string';
  const hasWorkers =
    Array.isArray(value.workers) &&
    value.workers.every((workerId) => typeof workerId === 'string');
  return (
    typeof value.title === 'string' &&
    isTextOrNull(value.hostSessionId) &&
    isTextOrNull(value.profile) &&
    typeof value.answersForms === 'boolean' &&
    hasWorkers &&
    typeof value.endedAt === 'string' &&
    !Number.isNaN(Date.parse(value.endedAt))
  );
}

function isSavedState(value: unknown): value is SavedState {
  if (!isJsonObject(value)) {
    return false;
  }
  const { managers, workers, ended } = value;
  const hasManagers =
    isJsonObject(managers) && Object.values(managers).every(isManagerEntry);
  const hasWorkers =
    isJsonObject(workers) &&
    Object.values(workers).every((managerId) => typeof managerId === 'string');
  const hasEndedOrNone =
    ended === undefined ||
    (isJsonObject(ended) && Object.values(ended).every(isEndedEntry));
  return hasManagers && hasWorkers && hasEndedOrNone;
}

// The ended manager's fields alone, any other key it was saved with dropped.
function endedFields(saved: EndedManager): EndedManager {
  const { title, hostSessionId, profile, answersForms, workers, endedAt } =
    saved;
  return { title, hostSessionId, profile, answersForms, workers, endedAt };
}

// The saved state with only `answersForms` on each manager, only links from a non-manager row to a manager, and the
// ended managers as saved, with only their own fields.
function withValidLinks(saved: SavedState): ManagersState {
  const managers = Object.fromEntries(
    Object.entries(saved.managers).map(([managerId, { answersForms }]) => [
      managerId,
      { answersForms },
    ]),
  );
  const ended = Object.fromEntries(
    Object.entries(saved.ended ?? {}).map(([rowId, entry]) => [
      rowId,
      endedFields(entry),
    ]),
  );
  const workers = Object.fromEntries(
    Object.entries(saved.workers).filter(
      ([workerId, managerId]) =>
        Object.hasOwn(managers, managerId) &&
        !Object.hasOwn(managers, workerId),
    ),
  );
  return { managers, workers, ended };
}

function parseFile(text: string): ManagersState {
  const unreadable = new Error(`${MANAGERS_FILE} is not a managers state`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw unreadable;
  }
  if (!isSavedState(parsed)) {
    throw unreadable;
  }
  return withValidLinks(parsed);
}

// The managers, links and ended managers in `managers.json` in the plugin's data folder, written by one writer, the
// main part. A file `load` cannot read is the user's state: the part saves nothing after such a load.
export function createManagersStore(data: Files): ManagersStore {
  const writes = createSerialQueue();
  return {
    async load() {
      const text = await readIfPresent(data, MANAGERS_FILE);
      return text === null ? EMPTY_MANAGERS_STATE : parseFile(text);
    },
    save: (state) =>
      writes.run(() =>
        data.write(
          MANAGERS_FILE,
          JSON.stringify(
            {
              managers: state.managers,
              workers: state.workers,
              ended: state.ended,
            },
            null,
            2,
          ),
        ),
      ),
    settled: () => writes.settled(),
  };
}
