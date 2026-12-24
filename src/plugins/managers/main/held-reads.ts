import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';

// What one read of a key found: a value to hold, with a line to log once when given, or a failure that keeps the last
// good value, its line logged once. `goodUntil` is the epoch ms from which another read may find another value though
// nothing told of a change: never when absent, and 0 for a value to read again at the next `follow`.
export type ReadOutcome<V> =
  | { kind: 'held'; value: V; line: string | null; goodUntil?: number }
  | { kind: 'kept'; line: string };

// Holds a value per key, read by an async read, so a synchronous reader can pin it at a process start. `refresh` reads
// every listed key again and forgets each key not listed; `ensure` reads only listed keys with no read started since
// they were last forgotten, or whose every read so far failed; `follow` forgets as `refresh` does, and reads what
// `ensure` would and each key whose last read failed or whose value is past its `goodUntil`; `reread` reads the key
// again, or every key for null, but none with no read started since it was last forgotten. One read per key at a time, and a request during it
// reads it once more after it. A held outcome holds its value; a kept one, or a read that rejects, keeps the last good
// value. `changed` hears each key whose held value was set for the first time or to another value, once it is held.
// `dispose` aborts the reads' signal, and nothing settling after it is held.
export interface HeldReads<V> {
  refresh(keys: readonly string[]): void;
  ensure(keys: readonly string[]): void;
  follow(keys: readonly string[]): void;
  reread(key: string | null): void;
  // The key's last good value; undefined before its first good read and once it is forgotten.
  valueOf(key: string): V | undefined;
  // Whether a read of the key has ended, failed or not: false before its first read ends and once it is forgotten.
  isSettled(key: string): boolean;
  dispose(): void;
}

export function createHeldReads<V>(deps: {
  read(key: string, signal: AbortSignal): Promise<ReadOutcome<V>>;
  // What the key's log lines call its read: a rejected read logs `<name> not read: <error>`.
  name(key: string): string;
  // Whether two held values are the same, so holding one in place of the other is no change.
  isSame(before: V, after: V): boolean;
  now(): number;
  log: PluginLog;
  // `before` is undefined when the key held no value. A throw is logged once.
  changed(key: string, before: V | undefined, after: V): void;
  endedUnread?(key: string): void;
}): HeldReads<V> {
  const { log } = deps;
  const stopReads = new AbortController();
  const values = new Map<string, V>();
  // Each key with a read started since it was last forgotten, but for one whose every read failed: `ensure` leaves
  // these be.
  const started = new Set<string>();
  // Each key whose read is in flight, true once a request asked for one more read after it.
  const running = new Map<string, boolean>();
  // Each key with a read ended since it was last forgotten.
  const settled = new Set<string>();
  // From when `follow` reads each key again: its held value's `goodUntil`, 0 after a failed read.
  const goodUntil = new Map<string, number>();
  const logged = new Set<string>();
  let disposed = false;

  const logOnce = (line: string) => {
    if (!logged.has(line)) {
      logged.add(line);
      log(line);
    }
  };

  const tell = (key: string, name: string, callback: () => void): void => {
    try {
      callback();
    } catch (error) {
      logOnce(`${deps.name(key)} ${name} callback failed: ${errorText(error)}`);
    }
  };

  const setHeld = (key: string, value: V): void => {
    const before = values.get(key);
    const isChanged = !values.has(key) || !deps.isSame(before as V, value);
    values.set(key, value);
    if (!isChanged) {
      return;
    }
    tell(key, 'changed', () => deps.changed(key, before, value));
  };

  const hold = (
    key: string,
    outcome: ReadOutcome<V>,
    isFirst: boolean,
  ): void => {
    if (outcome.line !== null) {
      logOnce(outcome.line);
    }
    goodUntil.set(
      key,
      outcome.kind === 'held' ? (outcome.goodUntil ?? Infinity) : 0,
    );
    if (outcome.kind === 'held') {
      setHeld(key, outcome.value);
    } else if (!values.has(key)) {
      started.delete(key);
      if (isFirst) {
        tell(key, 'endedUnread', () => deps.endedUnread?.(key));
      }
    }
  };

  // Reads the key, or, while a read of it runs, once more after that one.
  const requestRead = (key: string): void => {
    started.add(key);
    if (running.has(key)) {
      running.set(key, true);
      return;
    }
    running.set(key, false);
    void readKey(key);
  };

  const readKey = async (key: string): Promise<void> => {
    const outcome = await deps
      .read(key, stopReads.signal)
      .catch((error: unknown): ReadOutcome<V> => ({
        kind: 'kept',
        line: `${deps.name(key)} not read: ${errorText(error)}`,
      }));
    if (disposed) {
      return;
    }
    const readsAgain = running.get(key) === true;
    running.delete(key);
    if (!started.has(key)) {
      return;
    }
    const isFirst = !settled.has(key);
    settled.add(key);
    hold(key, outcome, isFirst);
    if (readsAgain) {
      requestRead(key);
    }
  };

  const forgetUnlisted = (listed: ReadonlySet<string>): void => {
    for (const key of settled) {
      if (!listed.has(key)) {
        settled.delete(key);
      }
    }
    for (const key of started) {
      if (!listed.has(key)) {
        started.delete(key);
        values.delete(key);
      }
    }
  };

  const isPastGood = (key: string): boolean =>
    !running.has(key) && deps.now() >= (goodUntil.get(key) ?? Infinity);

  return {
    refresh(keys) {
      if (disposed) {
        return;
      }
      const listed = new Set(keys);
      forgetUnlisted(listed);
      for (const key of listed) {
        requestRead(key);
      }
    },
    follow(keys) {
      if (disposed) {
        return;
      }
      const listed = new Set(keys);
      forgetUnlisted(listed);
      for (const key of listed) {
        if (!started.has(key) || isPastGood(key)) {
          requestRead(key);
        }
      }
    },
    reread(key) {
      if (disposed) {
        return;
      }
      for (const each of key === null ? [...started] : [key]) {
        if (started.has(each)) {
          requestRead(each);
        }
      }
    },
    ensure(keys) {
      if (disposed) {
        return;
      }
      for (const key of new Set(keys)) {
        if (!started.has(key)) {
          requestRead(key);
        }
      }
    },
    valueOf: (key) => values.get(key),
    isSettled: (key) => settled.has(key),
    dispose() {
      disposed = true;
      stopReads.abort();
    },
  };
}
