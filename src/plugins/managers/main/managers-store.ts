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
  // managers state. Drops, without error, each link to a row that is no manager and each link of a manager row. A
  // manager saved before worker rules reads `''`; a file saved before ended managers reads none; a key the state does
  // not hold, such as an earlier run's `notifications`, is ignored.
  load(): Promise<ManagersState>;
  // Writes `state` whole, after every earlier write has settled.
  save(state: ManagersState): Promise<void>;
  // Resolves once every write asked so far has settled.
  settled(): Promise<void>;
}

// A manager as saved: a file written before worker rules has none.
interface SavedManager {
  answersForms: boolean;
  workerRules?: string;
}

// The file as saved: a file written before ended managers has none.
interface SavedState {
  managers: Record<string, SavedManager>;
  workers: Record<string, string>;
  ended?: Record<string, EndedManager>;
}

function isManagerEntry(value: unknown): boolean {
  if (!isJsonObject(value)) {
    return false;
  }
  const hasRulesOrNone =
    value.workerRules === undefined || typeof value.workerRules === 'string';
  return typeof value.answersForms === 'boolean' && hasRulesOrNone;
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
    typeof value.workerRules === 'string' &&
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

// The saved state with only `answersForms` and `workerRules` on each manager, `''` for rules it lacks, only links
// from a non-manager row to a manager, and the ended managers as saved.
function withValidLinks(saved: SavedState): ManagersState {
  const managers = Object.fromEntries(
    Object.entries(saved.managers).map(
      ([managerId, { answersForms, workerRules = '' }]) => [
        managerId,
        { answersForms, workerRules },
      ],
    ),
  );
  const workers = Object.fromEntries(
    Object.entries(saved.workers).filter(
      ([workerId, managerId]) =>
        Object.hasOwn(managers, managerId) &&
        !Object.hasOwn(managers, workerId),
    ),
  );
  return { managers, workers, ended: saved.ended ?? {} };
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
