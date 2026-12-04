import type { Disposable } from '../../../contracts/disposable';
import type { Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';
import type { DriveHost } from '../../../contracts/plugin';
import {
  argsObject,
  optionalNumber,
  requiredString,
} from '../../../shared/drive-args';
import type { JsonObject } from '../../../shared/json';
import {
  type ConnectedSession,
  DRIVE_SESSION_DEFAULTS,
  type SessionInfo,
} from '../../sessions/contract';
import type { SeedStore } from './seed-store';

// `setRules`, `tagManager` and `attach` are the paths `set_worker_rules` and the page's calls run.
export interface ManagersDriveDeps {
  homeDir: string;
  paths: Paths;
  files: Pick<Files, 'makeFolder'>;
  launch(projectDir: string, title: string): Promise<string>;
  closeSessionsIn(projectDir: string): Promise<void>;
  connect(info: SessionInfo): ConnectedSession;
  activate(rowId: string): void;
  hostSessionIdOf(rowId: string): Promise<string>;
  setRules(managerId: string, rules: string): Promise<number | null>;
  tagManager(rowId: string): Promise<void>;
  attach(rowId: string, managerId: string): Promise<void>;
  seeds: SeedStore;
}

export interface SeededRow {
  rowId: string;
  hostSessionId: string;
}

export interface SeededWorker extends SeededRow {
  kind: 'owned' | 'connected';
}

export interface ManagersSeeded {
  manager: SeededRow;
  workers: SeededWorker[];
}

// Below the home.
const SEED_FOLDER = ['dev', 'managers-seed'];
const MANAGER_FOLDER = 'boss';
const MANAGER_TITLE = 'managers seed boss';
const MAX_WORKERS = 8;

const SEED_DESCRIPTION =
  "Seeds a manager and its workers: closes what an earlier managers.seed made, launches a manager chat session on profile work titled managers seed boss and tags it as Space b m does, launches owned workers (default 1) titled managers seed worker <n> and connects connected ones (default 0) as a relay would, named managers-seed-connected-<n> and each given its row, attaches each worker as Space b a does, then selects the manager. Returns { manager: { rowId, hostSessionId }, workers: [{ kind, rowId, hostSessionId }] }, owned workers first. A held round is composed after it: forms.openRound with an owned worker's hostSessionId as its sessionId, and chat.holdCompactions.";

const SET_RULES_DESCRIPTION =
  "Sets a manager's worker rules as the set_worker_rules tool does. Args: manager is the manager's row id (managers.seed returns it), text the rules; an empty text clears them. Returns { workers } with the manager's worker count.";

// What the last seed made, each recorded as it was made. The folders are also saved in `seeds`, so a seed after an
// app restart closes them; the connected sessions end with the app process.
interface SeedHeld {
  managerDir: string | null;
  workerDirs: string[];
  connected: ConnectedSession[];
}

function emptyHeld(): SeedHeld {
  return { managerDir: null, workerDirs: [], connected: [] };
}

function workerCountArg(
  args: JsonObject,
  name: string,
  fallback: number,
): number {
  const count = optionalNumber(args, name) ?? fallback;
  if (!Number.isInteger(count) || count < 0 || count > MAX_WORKERS) {
    throw new Error(`${name} must be a whole number from 0 to ${MAX_WORKERS}`);
  }
  return count;
}

// Numbers 1 to `count`.
function numbered(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

// `managers.seed` and `managers.setRules`; the returned `Disposable` ends the connected sessions the last seed holds.
export function addDriveActions(
  drive: DriveHost,
  deps: ManagersDriveDeps,
): Disposable {
  let held = emptyHeld();
  let earlierRunLoaded = false;

  const saveHeld = (): Promise<void> =>
    deps.seeds.save({
      managerDir: held.managerDir,
      workerDirs: [...held.workerDirs],
    });

  // Once per app run: the folders the last run's seed saved join `held`, so `closeHeld` closes them.
  const loadEarlierRun = async (): Promise<void> => {
    if (earlierRunLoaded) {
      return;
    }
    const record = await deps.seeds.load();
    held.managerDir = record.managerDir;
    held.workerDirs = [...record.workerDirs];
    earlierRunLoaded = true;
  };

  // The manager's folder first, whose close releases every worker's link, then each owned worker's, then the
  // connected sessions.
  const closeHeld = async (): Promise<void> => {
    if (held.managerDir !== null) {
      await deps.closeSessionsIn(held.managerDir);
    }
    for (const workerDir of held.workerDirs) {
      await deps.closeSessionsIn(workerDir);
    }
    for (const connected of held.connected) {
      connected.end();
    }
    held = emptyHeld();
    await saveHeld();
  };

  const seed = async (
    owned: number,
    connected: number,
  ): Promise<ManagersSeeded> => {
    await loadEarlierRun();
    await closeHeld();
    const root = deps.paths.join(deps.homeDir, ...SEED_FOLDER);
    const managerDir = deps.paths.join(root, MANAGER_FOLDER);
    await deps.files.makeFolder(managerDir);
    held.managerDir = managerDir;
    await saveHeld();
    const workerDirs: string[] = [];
    for (const n of numbered(owned)) {
      const workerDir = deps.paths.join(root, `worker-${n}`);
      await deps.files.makeFolder(workerDir);
      held.workerDirs.push(workerDir);
      await saveHeld();
      workerDirs.push(workerDir);
    }
    const connectedDirs: string[] = [];
    for (const n of numbered(connected)) {
      const connectedDir = deps.paths.join(root, `connected-${n}`);
      await deps.files.makeFolder(connectedDir);
      connectedDirs.push(connectedDir);
    }

    const managerId = await deps.launch(managerDir, MANAGER_TITLE);
    const manager: SeededRow = {
      rowId: managerId,
      hostSessionId: await deps.hostSessionIdOf(managerId),
    };
    await deps.tagManager(managerId);

    const workers: SeededWorker[] = [];
    for (const [index, workerDir] of workerDirs.entries()) {
      const rowId = await deps.launch(
        workerDir,
        `managers seed worker ${index + 1}`,
      );
      const hostSessionId = await deps.hostSessionIdOf(rowId);
      await deps.attach(rowId, managerId);
      workers.push({ kind: 'owned', rowId, hostSessionId });
    }
    for (const [index, connectedDir] of connectedDirs.entries()) {
      const handle = deps.connect({
        sessionId: `managers-seed-connected-${index + 1}`,
        projectDir: connectedDir,
        harness: DRIVE_SESSION_DEFAULTS.harness,
        rowId: null,
      });
      held.connected.push(handle);
      const rowId = handle.session.id;
      // A connected session has no row until an activate or a mark gives it one.
      deps.activate(rowId);
      const hostSessionId = await deps.hostSessionIdOf(rowId);
      await deps.attach(rowId, managerId);
      workers.push({ kind: 'connected', rowId, hostSessionId });
    }

    deps.activate(managerId);
    return { manager, workers };
  };

  drive.add('seed', {
    description: SEED_DESCRIPTION,
    args: '{ owned?: number, connected?: number }',
    async run(rawArgs) {
      const args = argsObject(rawArgs);
      const owned = workerCountArg(args, 'owned', 1);
      const connected = workerCountArg(args, 'connected', 0);
      return seed(owned, connected);
    },
  });

  drive.add('setRules', {
    description: SET_RULES_DESCRIPTION,
    args: '{ manager: string, text: string }',
    async run(rawArgs) {
      const args = argsObject(rawArgs);
      const manager = requiredString(args, 'manager');
      const text = requiredString(args, 'text');
      const workers = await deps.setRules(manager, text);
      if (workers === null) {
        throw new Error(`row ${manager} is not a manager`);
      }
      return { workers };
    },
  });

  return {
    dispose() {
      for (const connected of held.connected) {
        connected.end();
      }
    },
  };
}
