import { NOTICE_KINDS } from '../../../contracts/agent';
import { type Files, readIfPresent } from '../../../contracts/files';
import { isJsonObject } from '../../../shared/json';
import { createSerialQueue } from '../../../shared/serial-queue';
import {
  EMPTY_MANAGERS_STATE,
  type EndedManager,
  type ManagerNotification,
  type ManagersState,
} from '../contract';
import { MANAGER_NOTIFICATIONS_KEPT } from './notifications';

export const MANAGERS_FILE = 'managers.json';

// Each manager row's notifications, newest first.
export type ManagerNotifications = Record<
  string,
  readonly ManagerNotification[]
>;

// What `managers.json` holds: the managers, links and ended managers, and each manager's notifications.
export interface ManagersFile {
  state: ManagersState;
  notifications: ManagerNotifications;
}

export interface ManagersStore {
  // The saved file; the empty state with no notifications when the file is missing. Rejects, naming the file, when it
  // holds anything but a managers state. Drops, without error, each link to a row that is no manager, each link of a
  // manager row and each notification list of a row that is no manager, and cuts a list to the newest
  // `MANAGER_NOTIFICATIONS_KEPT`. A manager saved before worker rules reads `''`; a file saved before notifications
  // or ended managers reads none.
  load(): Promise<ManagersFile>;
  // Writes `file` whole, after every earlier write has settled.
  save(file: ManagersFile): Promise<void>;
  // Resolves once every write asked so far has settled.
  settled(): Promise<void>;
}

// A manager as saved: a file written before worker rules has none.
interface SavedManager {
  answersForms: boolean;
  workerRules?: string;
}

// The file as saved: a file written before notifications or ended managers has none.
interface SavedState {
  managers: Record<string, SavedManager>;
  workers: Record<string, string>;
  ended?: Record<string, EndedManager>;
  notifications?: Record<string, ManagerNotification[]>;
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

function isNotification(value: unknown): boolean {
  if (!isJsonObject(value)) {
    return false;
  }
  const hasTexts = [value.id, value.from, value.summary].every(
    (text) => typeof text === 'string',
  );
  const hasKind = NOTICE_KINDS.some((kind) => kind === value.kind);
  const hasReplyOrNone =
    value.reply === undefined || typeof value.reply === 'string';
  return (
    hasTexts &&
    hasKind &&
    hasReplyOrNone &&
    typeof value.at === 'number' &&
    typeof value.takenIn === 'boolean'
  );
}

function isNotificationLists(value: unknown): boolean {
  return (
    isJsonObject(value) &&
    Object.values(value).every(
      (list) => Array.isArray(list) && list.every(isNotification),
    )
  );
}

function isSavedState(value: unknown): value is SavedState {
  if (!isJsonObject(value)) {
    return false;
  }
  const { managers, workers, ended, notifications } = value;
  const hasManagers =
    isJsonObject(managers) && Object.values(managers).every(isManagerEntry);
  const hasWorkers =
    isJsonObject(workers) &&
    Object.values(workers).every((managerId) => typeof managerId === 'string');
  const hasEndedOrNone =
    ended === undefined ||
    (isJsonObject(ended) && Object.values(ended).every(isEndedEntry));
  const hasNotificationsOrNone =
    notifications === undefined || isNotificationLists(notifications);
  return hasManagers && hasWorkers && hasEndedOrNone && hasNotificationsOrNone;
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

// The saved lists of `state`'s managers only, each cut to the newest `MANAGER_NOTIFICATIONS_KEPT`.
function managersNotifications(
  saved: SavedState,
  state: ManagersState,
): ManagerNotifications {
  return Object.fromEntries(
    Object.entries(saved.notifications ?? {})
      .filter(([rowId]) => Object.hasOwn(state.managers, rowId))
      .map(([rowId, list]) => [
        rowId,
        list.slice(0, MANAGER_NOTIFICATIONS_KEPT),
      ]),
  );
}

function parseFile(text: string): ManagersFile {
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
  const state = withValidLinks(parsed);
  return { state, notifications: managersNotifications(parsed, state) };
}

// The managers, links, ended managers and notifications in `managers.json` in the plugin's data folder, written by one
// writer, the main part. A file `load` cannot read is the user's state: the part saves nothing after such a load.
export function createManagersStore(data: Files): ManagersStore {
  const writes = createSerialQueue();
  return {
    async load() {
      const text = await readIfPresent(data, MANAGERS_FILE);
      return text === null
        ? { state: EMPTY_MANAGERS_STATE, notifications: {} }
        : parseFile(text);
    },
    save: ({ state, notifications }) =>
      writes.run(() =>
        data.write(
          MANAGERS_FILE,
          JSON.stringify(
            {
              managers: state.managers,
              workers: state.workers,
              ended: state.ended,
              notifications,
            },
            null,
            2,
          ),
        ),
      ),
    settled: () => writes.settled(),
  };
}
