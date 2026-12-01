import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { isJsonObject, isStringArray } from '../../../shared/json';
import type { FactoryState } from '../contract';

export const STORE_FILE = 'store.json';

// The published apply, plus `file`: the running apply's decisions file, relative to the plugin data folder; null
// once the apply finished or before one started.
export type StoredApply = FactoryState['apply'] & { file: string | null };

// What main keeps in `store.json`. `seenRuns`: the finished factory runs' keys (`finishedFactoryRuns`) marked seen.
// `toastedDay`: the local day whose batch toast a page showed, or that needed none while Factory mode showed.
// `batchToastDay`: the local day whose batch toast waits for a page to show it. `openPendingDay`: the local day whose
// batch finished while the window was not focused, so the next focus opens Factory mode.
export interface FactoryStore {
  decisions: FactoryState['decisions'];
  failures: FactoryState['failures'];
  apply: StoredApply;
  seenRuns: string[];
  toastedDay: string | null;
  batchToastDay: string | null;
  openPendingDay: string | null;
}

export const EMPTY_FACTORY_STORE: FactoryStore = {
  decisions: {},
  failures: {},
  apply: { phase: 'idle', sessionRow: null, steps: [], file: null },
  seenRuns: [],
  toastedDay: null,
  batchToastDay: null,
  openPendingDay: null,
};

const stringOrNull = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

// The first top-level field of `value` in the wrong shape; null when none is.
function wrongField(value: Record<string, unknown>): string | null {
  if (!isJsonObject(value.decisions)) {
    return 'decisions';
  }
  if (!isJsonObject(value.failures)) {
    return 'failures';
  }
  const { apply } = value;
  const isApply =
    isJsonObject(apply) &&
    typeof apply.phase === 'string' &&
    Array.isArray(apply.steps);
  if (!isApply) {
    return 'apply';
  }
  if (!isStringArray(value.seenRuns)) {
    return 'seenRuns';
  }
  return null;
}

function parseStore(text: string): FactoryStore {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('it is not JSON');
  }
  if (!isJsonObject(parsed)) {
    throw new Error('it is not an object');
  }
  const field = wrongField(parsed);
  if (field !== null) {
    throw new Error(`its ${field} has the wrong type`);
  }
  return {
    decisions: parsed.decisions as FactoryStore['decisions'],
    failures: parsed.failures as FactoryStore['failures'],
    apply: parsed.apply as unknown as StoredApply,
    seenRuns: parsed.seenRuns as string[],
    toastedDay: stringOrNull(parsed.toastedDay),
    batchToastDay: stringOrNull(parsed.batchToastDay),
    openPendingDay: stringOrNull(parsed.openPendingDay),
  };
}

// The factory store in `store.json` in the plugin's data folder, its one writer. `load` resolves to
// `EMPTY_FACTORY_STORE` for a missing file; for a file it cannot read, or one that does not parse or holds a
// top-level field of the wrong type, it logs `store.json not read: <why>`, resolves to `EMPTY_FACTORY_STORE`, and
// every later `save` of this store writes nothing. `save` writes the whole store after every earlier write settled;
// `settled` resolves once every write asked so far has settled.
export function createFactoryStore(
  data: Files,
  log: PluginLog,
): {
  load(): Promise<FactoryStore>;
  save(store: FactoryStore): Promise<void>;
  settled(): Promise<void>;
} {
  let lastWrite: Promise<unknown> = Promise.resolve();
  let isWritable = true;
  return {
    async load() {
      try {
        const text = await readIfPresent(data, STORE_FILE);
        return text === null ? EMPTY_FACTORY_STORE : parseStore(text);
      } catch (error) {
        isWritable = false;
        log(`${STORE_FILE} not read: ${errorText(error)}`);
        return EMPTY_FACTORY_STORE;
      }
    },
    save(store) {
      if (!isWritable) {
        return Promise.resolve();
      }
      const written = lastWrite.then(() =>
        data.write(STORE_FILE, `${JSON.stringify(store, null, 2)}\n`),
      );
      lastWrite = written.catch(() => undefined);
      return written;
    },
    settled: () => lastWrite.then(() => undefined),
  };
}
