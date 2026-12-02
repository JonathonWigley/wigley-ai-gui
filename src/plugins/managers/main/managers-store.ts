import { type Files, readIfPresent } from '../../../contracts/files';
import { isJsonObject } from '../../../shared/json';
import { createSerialQueue } from '../../../shared/serial-queue';
import { EMPTY_MANAGERS_STATE, type ManagersState } from '../contract';

export const MANAGERS_FILE = 'managers.json';

export interface ManagersStore {
  // The saved state; the empty state when the file is missing. Rejects, naming the file, when it holds anything but a
  // managers state. Drops, without error, each link to a row that is no manager and each link of a manager row.
  load(): Promise<ManagersState>;
  // Writes `state` whole, after every earlier write has settled.
  save(state: ManagersState): Promise<void>;
  // Resolves once every write asked so far has settled.
  settled(): Promise<void>;
}

function isManagerEntry(value: unknown): boolean {
  return isJsonObject(value) && typeof value.answersForms === 'boolean';
}

function isSavedState(value: unknown): value is ManagersState {
  if (!isJsonObject(value)) {
    return false;
  }
  const { managers, workers } = value;
  const hasManagers =
    isJsonObject(managers) && Object.values(managers).every(isManagerEntry);
  const hasWorkers =
    isJsonObject(workers) &&
    Object.values(workers).every((managerId) => typeof managerId === 'string');
  return hasManagers && hasWorkers;
}

// The saved state with only `answersForms` on each manager and only links from a non-manager row to a manager.
function withValidLinks(saved: ManagersState): ManagersState {
  const managers = Object.fromEntries(
    Object.entries(saved.managers).map(([managerId, { answersForms }]) => [
      managerId,
      { answersForms },
    ]),
  );
  const workers = Object.fromEntries(
    Object.entries(saved.workers).filter(
      ([workerId, managerId]) =>
        Object.hasOwn(managers, managerId) &&
        !Object.hasOwn(managers, workerId),
    ),
  );
  return { managers, workers };
}

function parseState(text: string): ManagersState {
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

// The managers and links in `managers.json` in the plugin's data folder, written by one writer, the main part. A
// file `load` cannot read is the user's state: the part saves nothing after such a load.
export function createManagersStore(data: Files): ManagersStore {
  const writes = createSerialQueue();
  return {
    async load() {
      const text = await readIfPresent(data, MANAGERS_FILE);
      return text === null ? EMPTY_MANAGERS_STATE : parseState(text);
    },
    save: (state) =>
      writes.run(() =>
        data.write(MANAGERS_FILE, JSON.stringify(state, null, 2)),
      ),
    settled: () => writes.settled(),
  };
}
