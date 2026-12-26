import type { Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { Files } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { createSerialQueue } from '../../../shared/serial-queue';
import {
  distanceToCalibrate,
  type LabelsChannel,
  type LabelsCriterion,
  type LabelsState,
  type LabelsWriteResult,
} from '../contract';
import {
  type DocTrialCli,
  DocTrialRefusal,
  type LabelWrite,
} from './doc-trial-cli';

// The picked strategy's script, `~` not yet expanded, or the pick's problem.
export type LabelsBinding = { script: string } | { problem: string };

export interface LabelsMainDeps {
  binding(): LabelsBinding;
  cliFor(script: string): DocTrialCli;
  files: Pick<Files, 'stat' | 'watch'>;
  timers: Timers;
  log: PluginLog;
  publish(state: LabelsState): void;
  sendChanged(): void;
}

// `rebind` takes the binding when it changed, `reload` takes it whatever it
// is; each starts over, dropping the read in flight, the watches and both undo
// stacks. `refresh` reads the criteria again. `dispose` drops every later
// result, and every later handler call answers that Labels stopped without
// running doc-trial; it resolves once each write queued before it has ended, so
// an answer given just before a quit is kept.
export interface LabelsMain {
  rebind(): void;
  reload(): void;
  refresh(): void;
  handlers: LabelsChannel['invoke'];
  dispose(): Promise<void>;
}

export const WATCH_DEBOUNCE_MS = 2000;
// How long a folder whose watch failed waits before it is subscribed again.
export const WATCH_RETRY_MS = 30_000;

// A write's problem when a start over came between its call and its end.
const STALE_WRITE_PROBLEM = 'Labels changed: read them again';
// The handlers' problem before the first binding is taken.
const NOT_BOUND_YET_PROBLEM = 'Labels is still loading';
// The handlers' problem after the dispose.
const STOPPED_PROBLEM = 'Labels has stopped';
// An undo's problem when this sitting holds nothing it can step back.
const NOTHING_TO_UNDO_PROBLEM = 'Nothing to undo';

type WriteAttempt<T = void> =
  | { kind: 'done'; value: T }
  | { kind: 'failed'; error: unknown }
  | { kind: 'stale' };

type UndoResult = Awaited<ReturnType<LabelsChannel['invoke']['undo']>>;

type ReadUndoResult = Awaited<ReturnType<LabelsChannel['invoke']['undoRead']>>;

type CriteriaReply = Awaited<ReturnType<DocTrialCli['criteria']>>;

// An answer, bad answer or keep of this sitting, which `undo` steps back.
interface Answered {
  criterion: string;
  example: string;
}

// Publishes `labels.state` from `labels criteria`, read at each binding, on
// `refresh`, after each write the watch does not cover, and
// `WATCH_DEBOUNCE_MS` after the last change under a folder the reply's
// `watch` names; a folder whose watch failed waits `WATCH_RETRY_MS` before a
// read subscribes it again. Reads run one at a time; a read a start over
// overtook changes nothing. Writes, the read notes among them, run one at a
// time through the cli of their call; this sitting's answers, bad answers and
// keeps stack for `undo`, and its read notes for `undoRead`.
export function createLabelsMain(deps: LabelsMainDeps): LabelsMain {
  const { files, timers, log } = deps;
  let state: LabelsState = {
    status: 'loading',
    problem: null,
    need: 0,
    criteria: [],
  };
  // The last binding taken, as JSON; null before the first.
  let bindingJson: string | null = null;
  // Null while unbound, with `unboundProblem` saying why.
  let cli: DocTrialCli | null = null;
  let unboundProblem = NOT_BOUND_YET_PROBLEM;
  let isDisposed = false;

  // Raised by each start over; a read or write that ends under an older one
  // changes nothing.
  let generation = 0;
  let running: AbortController | null = null;
  let runsAgain = false;

  // Each folder watched now, by path. A folder whose watch failed has none
  // and waits in `retryTimers`.
  const watches = new Map<string, Disposable>();
  // The timer ending each failed folder's wait, by path; no ready read
  // subscribes the folder before it fires.
  const retryTimers = new Map<string, number>();
  // Raised by each watch set a ready read starts, so only the latest lands.
  let watchSets = 0;
  // Whether the last reply's `watch` named a folder and every one is watched
  // now.
  let isWatchWhole = false;
  let debounceTimer: number | null = null;

  let labelUndoStack: Answered[] = [];
  // The examples of this sitting's read notes, newest last.
  let readUndoStack: string[] = [];
  const writes = createSerialQueue();

  const publish = (next: LabelsState) => {
    state = next;
    deps.publish(next);
  };

  // Whether no start over came since a read or write took `startedGeneration`.
  // A write queued before the dispose still runs after it.
  const isCurrent = (startedGeneration: number) =>
    startedGeneration === generation;

  const clearDebounce = () => {
    if (debounceTimer !== null) {
      timers.clear(debounceTimer);
      debounceTimer = null;
    }
  };

  const clearRetry = (path: string) => {
    const retryTimer = retryTimers.get(path);
    if (retryTimer !== undefined) {
      timers.clear(retryTimer);
      retryTimers.delete(path);
    }
  };

  // Drops every watch and every failed folder's wait.
  const disposeWatches = () => {
    for (const watch of watches.values()) {
      watch.dispose();
    }
    watches.clear();
    for (const path of retryTimers.keys()) {
      clearRetry(path);
    }
    isWatchWhole = false;
  };

  // Stops the read in flight and drops any read still to come.
  const stopReading = () => {
    runsAgain = false;
    running?.abort();
    running = null;
  };

  const sendChanged = () => {
    if (!isDisposed) {
      deps.sendChanged();
    }
  };

  // Reads the criteria, or once more after the read in flight; nothing while
  // unbound.
  const requestRun = () => {
    if (cli === null || isDisposed) {
      return;
    }
    if (running !== null) {
      runsAgain = true;
      return;
    }
    void startRun(cli);
  };

  const changeSeen = () => {
    clearDebounce();
    debounceTimer = timers.set(() => {
      debounceTimer = null;
      requestRun();
    }, WATCH_DEBOUNCE_MS);
  };

  // Holds `path` off the watches for `WATCH_RETRY_MS`, then reads, so a
  // folder that keeps failing costs one read per wait. A wait already armed
  // for `path` is replaced, never orphaned.
  const waitToRetry = (path: string) => {
    clearRetry(path);
    retryTimers.set(
      path,
      timers.set(() => {
        retryTimers.delete(path);
        requestRun();
      }, WATCH_RETRY_MS),
    );
  };

  // The failed watch disposed itself; the other watches stand as they are.
  const watchFailed = (path: string) => {
    log(`watch failed: ${path}`);
    watches.delete(path);
    isWatchWhole = false;
    waitToRetry(path);
  };

  const watchFolder = (path: string): Disposable | null => {
    try {
      return files.watch(path, changeSeen, {
        recursive: true,
        onMissed: changeSeen,
        onError: () => watchFailed(path),
      });
    } catch (error) {
      log(`watch failed: ${path}: ${errorText(error)}`);
      waitToRetry(path);
      return null;
    }
  };

  // Whether `path` is a folder to watch, logging why when it is not.
  const isWatchableFolder = async (path: string): Promise<boolean> => {
    try {
      if ((await files.stat(path))?.isFolder === true) {
        return true;
      }
      log(`not watched (missing): ${path}`);
    } catch {
      log(`not watched (error): ${path}`);
    }
    return false;
  };

  // Watches each folder of `paths` that exists and has no watch yet, and
  // disposes the watch of each folder `paths` no longer names; a standing
  // watch is never re-created, since on macOS each watch opened or closed
  // makes the others report missed changes. `files.watch` makes a missing
  // folder, so it is never called on one. A folder whose watch failed is
  // skipped until its wait ends, and its wait dropped once `paths` no longer
  // names it.
  const watchReply = async (paths: string[], runGeneration: number) => {
    const watchSet = ++watchSets;
    const named = [...new Set(paths)].toSorted();
    const folders: string[] = [];
    for (const path of named) {
      if (await isWatchableFolder(path)) {
        folders.push(path);
      }
    }
    if (isDisposed || !isCurrent(runGeneration) || watchSet !== watchSets) {
      return;
    }
    for (const [path, watch] of watches) {
      if (!folders.includes(path)) {
        watch.dispose();
        watches.delete(path);
      }
    }
    for (const path of retryTimers.keys()) {
      if (!folders.includes(path)) {
        clearRetry(path);
      }
    }
    for (const path of folders) {
      if (!watches.has(path) && !retryTimers.has(path)) {
        const watch = watchFolder(path);
        if (watch !== null) {
          watches.set(path, watch);
        }
      }
    }
    const isEveryFolderFound = folders.length === named.length;
    const isEveryFolderWatched = folders.every((path) => watches.has(path));
    isWatchWhole =
      folders.length > 0 && isEveryFolderFound && isEveryFolderWatched;
  };

  const landReady = (reply: CriteriaReply, runGeneration: number) => {
    const { need } = reply;
    const criteria = [...reply.criteria].toSorted(
      (a, b) =>
        distanceToCalibrate(a, need) - distanceToCalibrate(b, need) ||
        compareIds(a, b),
    );
    publish({ status: 'ready', problem: null, need, criteria });
    log(`loaded ${criteria.length} criteria`);
    void watchReply(reply.watch, runGeneration);
    sendChanged();
  };

  // A failed read keeps this binding's last ready `need` and `criteria`.
  const landRefused = (error: unknown) => {
    const problem = errorText(error);
    publish({ ...state, status: 'refused', problem });
    log(`refused: ${problem}`);
  };

  const startRun = async (runCli: DocTrialCli) => {
    const runGeneration = generation;
    const controller = new AbortController();
    running = controller;
    let outcome:
      | { ok: true; reply: CriteriaReply }
      | { ok: false; error: unknown };
    try {
      outcome = { ok: true, reply: await runCli.criteria(controller.signal) };
    } catch (error) {
      outcome = { ok: false, error };
    } finally {
      if (running === controller) {
        running = null;
      }
    }
    if (isDisposed || !isCurrent(runGeneration)) {
      return;
    }
    if (outcome.ok) {
      landReady(outcome.reply, runGeneration);
    } else {
      landRefused(outcome.error);
    }
    if (runsAgain) {
      runsAgain = false;
      requestRun();
    }
  };

  const startOver = (binding: LabelsBinding) => {
    bindingJson = JSON.stringify(binding);
    generation += 1;
    stopReading();
    disposeWatches();
    clearDebounce();
    labelUndoStack = [];
    readUndoStack = [];
    if ('problem' in binding) {
      cli = null;
      unboundProblem = binding.problem;
      publish({
        status: 'unbound',
        problem: binding.problem,
        need: 0,
        criteria: [],
      });
      log('unbound');
      return;
    }
    cli = deps.cliFor(binding.script);
    publish({ status: 'loading', problem: null, need: 0, criteria: [] });
    requestRun();
  };

  // A write's shared tail: the page hears `changed` at once, and the counts
  // are read again now unless the watch covers the folders the write touched.
  const afterWrite = () => {
    sendChanged();
    if (!isWatchWhole) {
      requestRun();
    }
  };

  // Runs `write` unless a start over came since `writeGeneration`, and
  // reports a start over that came while it ran as stale too.
  const attemptWrite = async <T>(
    writeGeneration: number,
    write: () => Promise<T>,
  ): Promise<WriteAttempt<T>> => {
    if (!isCurrent(writeGeneration)) {
      return { kind: 'stale' };
    }
    let value: T;
    try {
      value = await write();
    } catch (error) {
      return isCurrent(writeGeneration)
        ? { kind: 'failed', error }
        : { kind: 'stale' };
    }
    return isCurrent(writeGeneration)
      ? { kind: 'done', value }
      : { kind: 'stale' };
  };

  // Queues `work` with the cli and generation of the call, so it runs once
  // every earlier write settled; while unbound it queues nothing and resolves
  // `unbound`'s result.
  const queueWrite = <R>(
    unbound: (problem: string) => R,
    work: (writeCli: DocTrialCli, writeGeneration: number) => Promise<R>,
  ): Promise<R> => {
    if (cli === null) {
      return Promise.resolve(unbound(unboundProblem));
    }
    const writeCli = cli;
    const writeGeneration = generation;
    return writes.run(() => work(writeCli, writeGeneration));
  };

  // A drop or undrop: `afterWrite` on success, no stack.
  const setDropped = (example: string, reason: string | null) =>
    queueWrite(problemResult, async (writeCli, writeGeneration) => {
      const attempt = await attemptWrite(writeGeneration, () =>
        writeCli.setDropped(example, reason),
      );
      if (attempt.kind === 'done') {
        afterWrite();
      }
      return resultOf(attempt);
    });

  // An answer, a bad answer or a keep: on success it stacks for `undo` and
  // runs `afterWrite`.
  const writeLabel = (criterion: string, example: string, write: LabelWrite) =>
    queueWrite(problemResult, async (writeCli, writeGeneration) => {
      const attempt = await attemptWrite(writeGeneration, () =>
        writeCli.label(criterion, example, write),
      );
      if (attempt.kind === 'done') {
        labelUndoStack.push({ criterion, example });
        afterWrite();
      }
      return resultOf(attempt);
    });

  // A read call outside the write queue; while unbound it runs nothing.
  const whileBound = <R>(read: (boundCli: DocTrialCli) => Promise<R>) =>
    cli === null ? Promise.reject(new Error(unboundProblem)) : read(cli);

  const handlers: LabelsChannel['invoke'] = {
    examples: (criterion) =>
      whileBound((boundCli) => boundCli.examples(criterion)),
    show: (criterion, example) =>
      whileBound((boundCli) => boundCli.show(criterion, example)),
    answer: (criterion, example, value, note) =>
      writeLabel(criterion, example, { kind: 'answer', value, note }),
    answerBad: (criterion, example, reason, note) =>
      writeLabel(criterion, example, { kind: 'bad', reason, note }),
    keep: (criterion, example) =>
      writeLabel(criterion, example, { kind: 'keep' }),
    // A refusal drops the entry only when a re-read shows the example has no
    // current label, so doc-trial had nothing to pop; any other failure, or a
    // re-read that fails, keeps it for the next `undo` to retry.
    undo: () =>
      queueWrite(undoFailure, async (writeCli, writeGeneration) => {
        if (!isCurrent(writeGeneration)) {
          return undoFailure(STALE_WRITE_PROBLEM);
        }
        const top = labelUndoStack.at(-1);
        if (top === undefined) {
          return undoFailure(NOTHING_TO_UNDO_PROBLEM);
        }
        const attempt = await attemptWrite(writeGeneration, () =>
          writeCli.label(top.criterion, top.example, { kind: 'undo' }),
        );
        if (attempt.kind === 'stale') {
          return undoFailure(STALE_WRITE_PROBLEM);
        }
        const isUndone = attempt.kind === 'done';
        const isNothingToPop =
          attempt.kind === 'failed' &&
          attempt.error instanceof DocTrialRefusal &&
          (await hasNoCurrentLabel(writeCli, top));
        if ((isUndone || isNothingToPop) && isCurrent(writeGeneration)) {
          labelUndoStack.pop();
        }
        if (isUndone) {
          afterWrite();
        }
        return {
          ...resultOf(attempt),
          criterion: top.criterion,
          example: top.example,
        };
      }),
    drop: (example, reason) => {
      const trimmed = reason.trim();
      if (trimmed === '') {
        return Promise.resolve(problemResult('A drop needs a reason'));
      }
      return setDropped(example, trimmed);
    },
    undrop: (example) => setDropped(example, null),
    readQueue: () => whileBound((boundCli) => boundCli.readQueue()),
    readShow: (example) => whileBound((boundCli) => boundCli.readShow(example)),
    // A read changes no criterion count, so the page hears `changed` and the
    // criteria are not read again.
    readNote: (example, verdict, note) =>
      queueWrite(problemResult, async (writeCli, writeGeneration) => {
        const attempt = await attemptWrite(writeGeneration, () =>
          writeCli.readNote(example, verdict, note),
        );
        if (attempt.kind === 'done') {
          readUndoStack.push(example);
          sendChanged();
        }
        return resultOf(attempt);
      }),
    // An undo doc-trial answers with no example had no read behind the entry,
    // so the entry goes; any failure keeps it for the next `undoRead` to retry.
    undoRead: () =>
      queueWrite(readUndoFailure, async (writeCli, writeGeneration) => {
        if (!isCurrent(writeGeneration)) {
          return readUndoFailure(STALE_WRITE_PROBLEM);
        }
        if (readUndoStack.length === 0) {
          return readUndoFailure(NOTHING_TO_UNDO_PROBLEM);
        }
        const attempt = await attemptWrite(writeGeneration, () =>
          writeCli.readUndo(),
        );
        if (attempt.kind !== 'done') {
          return readUndoFailure(problemOf(attempt));
        }
        readUndoStack.pop();
        if (attempt.value === null) {
          return readUndoFailure(NOTHING_TO_UNDO_PROBLEM);
        }
        sendChanged();
        return { ok: true, example: attempt.value };
      }),
  };

  deps.publish(state);

  return {
    rebind() {
      if (isDisposed) {
        return;
      }
      const binding = deps.binding();
      if (JSON.stringify(binding) !== bindingJson) {
        startOver(binding);
      }
    },
    reload() {
      if (!isDisposed) {
        startOver(deps.binding());
      }
    },
    refresh: requestRun,
    handlers,
    dispose() {
      isDisposed = true;
      cli = null;
      unboundProblem = STOPPED_PROBLEM;
      stopReading();
      disposeWatches();
      clearDebounce();
      return writes.settled();
    },
  };
}

// Whether `answered`'s example shows no current label; false when the re-read
// fails.
async function hasNoCurrentLabel(
  writeCli: DocTrialCli,
  answered: Answered,
): Promise<boolean> {
  try {
    const view = await writeCli.show(answered.criterion, answered.example);
    return view.label === null;
  } catch {
    return false;
  }
}

function problemResult(problem: string): LabelsWriteResult {
  return { ok: false, problem };
}

function undoFailure(problem: string): UndoResult {
  return { ok: false, problem, criterion: null, example: null };
}

function readUndoFailure(problem: string): ReadUndoResult {
  return { ok: false, problem, example: null };
}

function resultOf(attempt: WriteAttempt<unknown>): LabelsWriteResult {
  return attempt.kind === 'done'
    ? { ok: true }
    : { ok: false, problem: problemOf(attempt) };
}

function problemOf(
  attempt: Exclude<WriteAttempt<unknown>, { kind: 'done' }>,
): string {
  return attempt.kind === 'failed'
    ? errorText(attempt.error)
    : STALE_WRITE_PROBLEM;
}

function compareIds(a: LabelsCriterion, b: LabelsCriterion): number {
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
}
