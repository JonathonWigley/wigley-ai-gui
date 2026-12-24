import { type ChatEntry, MAIN_AGENT_ID } from '../../../contracts/agent';
import type { CheckCommand } from '../../../contracts/contributions';
import type { Files } from '../../../contracts/files';
import type { Git } from '../../../contracts/git';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import type { ListSlotReader } from '../../../contracts/state';
import { bashCommandOf } from '../../../shared/bash-command';
import {
  type CommandMatch,
  matchAllCommands,
} from '../../../shared/command-match';
import { errorText } from '../../../shared/error-text';
import { CHAT_PREVIEW_HOST_ID, type ChatAgentEvent } from '../../chat/contract';
import type { UncountedReason, UncountedRun } from '../contract';
import { liveStateKey } from './check-runs-key';
import { commitLinesOf, runsCommitCommand } from './commit-commands';
import { fullPathOf } from './full-path';

type ToolEntry = Extract<ChatEntry, { kind: 'tool' }>;

// One check command's run in one root. `contentId` is the root's content id
// read once the run's result arrived; null when that read failed.
export interface CheckRun {
  kind: string;
  command: string;
  passed: boolean;
  at: number;
  root: string;
  contentId: string | null;
}

// A run of a check command in one root that proved nothing.
export interface UncountedCheckRun extends UncountedRun {
  kind: string;
  root: string;
}

// A clone a session may change, and the HEAD first read there in this session:
// null for an unborn HEAD or a failed read. The last three fields are the
// root's last good live read, which answers for a linked worktree once its
// folder is removed.
export interface SessionRoot {
  root: string;
  firstHead: string | null;
  // The clone's main tree when `root` is a linked worktree; null for a main
  // tree or before a live read succeeded.
  mainClone: string | null;
  lastHead: string | null;
  // Null on a detached HEAD.
  lastBranch: string | null;
}

// A session's roots in first-seen order, and its runs in the order their
// results arrived: the counted runs, and each uncounted run that came after
// the last counted run of its kind in its root.
export interface RecordedSession {
  roots: readonly SessionRoot[];
  runs: readonly CheckRun[];
  uncounted: readonly UncountedCheckRun[];
}

export interface CheckRunsDeps {
  git: Pick<
    Git,
    | 'topLevel'
    | 'originRepoName'
    | 'worktreeContentId'
    | 'resolveCommit'
    | 'worktrees'
  >;
  // Tells a removed root's failed read from any other, and reads a root's
  // live state key.
  files: Pick<Files, 'stat' | 'read' | 'modified'>;
  entries: ListSlotReader<ChatEntry>;
  paths: Pick<
    Paths,
    'isAbsolute' | 'join' | 'parent' | 'expandTilde' | 'samePath'
  >;
  homeDir: string;
  now(): number;
  log: PluginLog;
  // The installed plugins' check commands, read on each settled call.
  commands(): readonly CheckCommand[];
  // Hears each settled live Bash call that has a command and a result, each
  // such replayed one that runs a commit command or prints a commit line, and
  // each commit command's call that ends with no result.
  onBashCall?(sessionId: string, call: SettledBashCall): void;
}

// A Bash call that is over. `output` is the result's text, empty with
// `isError` for a call that ended with no result, `startedAt`
// the time of its `toolStarted`, and `folder` the one it started in: the one
// its hook reported when `isFolderReported`, else the session's. `replayed`
// when a re-attach replayed its start and this app run never saw it live.
// `roots` are the session's as it settled.
export interface SettledBashCall {
  toolUseId: string;
  command: string;
  output: string;
  isError: boolean;
  startedAt: number;
  // Null for a call whose result just came.
  endedAt: number | null;
  replayed: boolean;
  folder: string | null;
  isFolderReported: boolean;
  roots: readonly Pick<SessionRoot, 'root' | 'mainClone'>[];
}

// Feeds chat's agent events, sessions' folders and Bash calls' folders in; the
// runs hear `chat.entries` themselves.
export interface CheckRuns {
  agentEvent(event: ChatAgentEvent): void;
  sessionOpened(sessionId: string, folder: string): void;
  // The folder a Bash call starts in, told before the call's result.
  bashCallCwd(sessionId: string, toolUseId: string, cwd: string): void;
  forget(sessionId: string): void;
  // Waits for every recording the session started before the call.
  recorded(sessionId: string): Promise<RecordedSession>;
  // Waits until `onBashCall` has heard the session's commit-making Bash calls
  // that are running now; one whose command was never known is waited for only
  // until its turn or process ends.
  commitCallsHeard(sessionId: string): Promise<void>;
  // Whether the session was ever opened here, forgotten since or not.
  wasOpened(sessionId: string): boolean;
  // Waits for every session's recordings.
  settled(): Promise<void>;
}

// A root, the order of the first event that named it, and its last good live
// read (`SessionRoot`), read at its join and again at each settled Bash call
// until it is finished.
interface RootRecord {
  readonly root: string;
  firstHead: string | null;
  order: number;
  mainClone: string | null;
  lastHead: string | null;
  lastBranch: string | null;
  // `liveStateKey` as it was before the read that set the last good values.
  liveKey: string | null;
  // A read found a main tree, or a read after a good one rejected with the
  // root's folder gone: no later read can change its live state.
  isFinished: boolean;
  // A failed read was logged and no good read came back since.
  isReadFailureLogged: boolean;
  // The root's latest live read, which the next one waits on.
  liveRead: Promise<void>;
}

// A Bash call that waits for its result. `replayed`: its `toolStarted` was, so
// it records no check run. `replayedEntry`: a replayed call's entry that holds
// its result already, waiting for the replayed `toolFinished` that times it.
// `wait` is what `commitCallsHeard` waits on, held while the call may make a
// commit and its turn and process run. `command` is kept here since chat's
// entries may be gone when the call ends.
interface OpenCall {
  readonly agentId: string;
  command: string | null;
  readonly startedAt: number;
  readonly replayed: boolean;
  readonly replayedEntry: ToolEntry | null;
  wait: PromiseWithResolvers<void> | null;
}

// `openCalls` wait for their result; `doneCalls` acted or were dropped, and
// never act again. `callFolders` maps a call not yet done to the folder its
// hook reported. `pending` holds each recording still reading git.
interface SessionRecord {
  folder: string | null;
  readonly roots: Map<string, RootRecord>;
  readonly runs: { readonly run: CheckRun; readonly order: number }[];
  readonly uncounted: {
    readonly run: UncountedCheckRun;
    readonly order: number;
  }[];
  readonly pending: Set<Promise<void>>;
  readonly openCalls: Map<string, OpenCall>;
  readonly doneCalls: Set<string>;
  readonly callFolders: Map<string, string>;
  nextOrder: number;
}

// The clone a folder is in, with its origin repo name.
interface Clone {
  root: string;
  repo: string | null;
}

// A segment of a call that runs a check command applying to the clone it ran
// in.
interface LocatedMatch {
  match: CommandMatch;
  command: CheckCommand;
  root: string;
}

// Records each session's check runs and the roots it may change. A Bash call
// is recorded when chat's `toolStarted` for its `toolUseId` came with
// `replayed` false and its entry in `chat.entries` gets its result: every
// segment of its input's command that runs a check command, one run per kind
// and root, the last segment winning. A segment's run counts when the line's
// exit code speaks for it: as its own (`exit: own`), or through `&&` or a
// pipefail `|` on a line that passed (`exit: chain` or `piped`). A segment
// that ran but proves nothing records an uncounted run instead: in a
// background call, with arguments past a `whole` command's words, with its
// exit code hidden (`exit: hidden`), or piped under pipefail on a line that
// failed; a counted run of its kind and root on the same line wins. The run's
// root is the clone of the folder the line `cd`s into, else of the folder the
// call started in: the one `bashCallCwd` told, so a `cd` an earlier call left
// is honoured, else the session's folder. A segment after a `cd` whose folder
// cannot be read records nothing. A command with a `repo` counts only in a
// clone whose origin repo name it is. A subagent's call counts for its session; chat's
// preview row is left out. A replayed call records no run, since the content id
// it ran on is gone, but `onBashCall` hears one that may have made a commit,
// once the replay's roots have joined. A commit command's call that ends with
// no result is heard the same way and is done. A session's roots are its folder's clone, each
// written file's clone (a replayed write included) and each run's. Each root
// keeps its last good live read: its main clone when it is a linked worktree,
// and its HEAD and branch. The read runs when the root joins and again at
// every settled Bash call of the session, whatever its command, unless the
// root's `liveStateKey` is the last good read's, until a read
// finds the root a main tree, or a read after a good one fails with the root's
// folder gone; a read that fails or finds no HEAD keeps the values before it,
// and a failed read is logged unless the folder is gone. Only `sessionOpened`
// starts a session's record, which lives in memory: an event or a call's folder
// for a session never opened, or forgotten, is dropped, so a session chat
// opened before this plugin started has no record.
export function createCheckRuns(deps: CheckRunsDeps): CheckRuns {
  const { git, entries, log } = deps;
  const sessions = new Map<string, SessionRecord>();
  const opened = new Set<string>();
  // Replayed calls waiting for their session's roots, a forgotten one's too.
  const passing = new Set<{ sessionId: string; passed: Promise<void> }>();

  const recordOf = (sessionId: string): SessionRecord => {
    let record = sessions.get(sessionId);
    if (record === undefined) {
      record = {
        folder: null,
        roots: new Map(),
        runs: [],
        uncounted: [],
        pending: new Set(),
        openCalls: new Map(),
        doneCalls: new Set(),
        callFolders: new Map(),
        nextOrder: 0,
      };
      sessions.set(sessionId, record);
    }
    return record;
  };

  // The record is held, not looked up again, so a session forgotten
  // meanwhile takes none of the work.
  const hold = (record: SessionRecord, recording: Promise<void>): void => {
    record.pending.add(recording);
    void recording.finally(() => record.pending.delete(recording));
  };

  const track = (
    sessionId: string,
    record: SessionRecord,
    failure: string,
    work: () => Promise<void>,
  ): void => {
    hold(
      record,
      work().catch((error: unknown) => {
        log(`${sessionId}: ${failure}: ${errorText(error)}`);
      }),
    );
  };

  const joinFolder = (
    sessionId: string,
    record: SessionRecord,
    folder: string,
  ): void => {
    const order = record.nextOrder;
    record.nextOrder += 1;
    track(sessionId, record, `root of ${folder} not joined`, async () => {
      const root = await git.topLevel(folder);
      if (root !== null) {
        await joinRoot(deps, sessionId, record, root, order);
      }
    });
  };

  const entryOf = (
    sessionId: string,
    toolUseId: string,
  ): ToolEntry | undefined =>
    entries
      .get(sessionId)
      .findLast(
        (item): item is ToolEntry =>
          item.kind === 'tool' && item.toolUseId === toolUseId,
      );

  // Marks the call done and returns where it started.
  const finishCall = (
    record: SessionRecord,
    toolUseId: string,
  ): Pick<SettledBashCall, 'folder' | 'isFolderReported'> => {
    record.openCalls.delete(toolUseId);
    record.doneCalls.add(toolUseId);
    const reported = record.callFolders.get(toolUseId);
    record.callFolders.delete(toolUseId);
    return {
      folder: reported ?? record.folder,
      isFolderReported: reported !== undefined,
    };
  };

  // Hands a call to `onBashCall` with the session's roots, a replayed one once
  // its replay's roots have joined, then ends the wait for it.
  const passOn = (
    sessionId: string,
    record: SessionRecord,
    call: Omit<SettledBashCall, 'roots'>,
    wait: OpenCall['wait'],
  ): void => {
    const hear = (): void => {
      deps.onBashCall?.(sessionId, { ...call, roots: placesOf(record) });
      wait?.resolve();
    };
    if (!call.replayed) {
      hear();
      return;
    }
    const pass = async (): Promise<void> => {
      // The replay's later events come in this same task and join more roots.
      await Promise.resolve();
      await Promise.all(record.pending);
      hear();
    };
    const held = { sessionId, passed: pass() };
    passing.add(held);
    void held.passed.finally(() => passing.delete(held));
  };

  // Ends each open call `ends` picks, which got no result by `endedAt`. A
  // commit command's call is passed on as failed and is done; a call whose
  // command was never known is only no longer waited for.
  const endCalls = (
    sessionId: string,
    record: SessionRecord,
    endedAt: number,
    ends: (call: OpenCall, toolUseId: string) => boolean,
  ): void => {
    for (const [toolUseId, call] of record.openCalls) {
      const { command, startedAt, replayed, wait } = call;
      if (wait === null || !ends(call, toolUseId)) {
        continue;
      }
      if (command !== null && runsCommitCommand(command)) {
        const ended = {
          toolUseId,
          command,
          output: '',
          isError: true,
          startedAt,
          endedAt,
          replayed,
          ...finishCall(record, toolUseId),
        };
        passOn(sessionId, record, ended, wait);
      } else {
        wait.resolve();
        call.wait = null;
        log(
          `${sessionId}: commit call ${toolUseId} no longer waited for: its turn or process ended with no result`,
        );
      }
    }
  };

  const passReplayed = (
    sessionId: string,
    record: SessionRecord,
    { toolUseId, input, result }: ToolEntry,
    { startedAt, wait }: OpenCall,
    endedAt: number | null,
  ): void => {
    const start = finishCall(record, toolUseId);
    const command = bashCommandOf(input);
    const mayHaveCommitted =
      command !== null &&
      result !== null &&
      (runsCommitCommand(command) || commitLinesOf(result.text).length > 0);
    if (!mayHaveCommitted) {
      wait?.resolve();
      return;
    }
    const passed = {
      toolUseId,
      command,
      output: result.text,
      isError: result.isError,
      startedAt,
      endedAt,
      replayed: true,
      ...start,
    };
    passOn(sessionId, record, passed, wait);
  };

  const startCall = (
    sessionId: string,
    record: SessionRecord,
    {
      toolUseId,
      agentId,
      at,
    }: { toolUseId: string; agentId: string; at: number },
    replayed: boolean,
  ): void => {
    if (record.doneCalls.has(toolUseId)) {
      return;
    }
    const entry = entryOf(sessionId, toolUseId);
    const hasResult = entry !== undefined && entry.result !== null;
    if (hasResult && !replayed) {
      settle(sessionId, record, entry, at, null);
      return;
    }
    const command = entry === undefined ? null : bashCommandOf(entry.input);
    const mayCommit =
      entry === undefined || (command !== null && runsCommitCommand(command));
    const known = record.openCalls.get(toolUseId);
    record.openCalls.set(toolUseId, {
      agentId,
      command: command ?? known?.command ?? null,
      startedAt: at,
      // A re-attach replays a live call that still runs.
      replayed: replayed && (known === undefined || known.replayed),
      replayedEntry: hasResult ? entry : null,
      wait: mayCommit ? (known?.wait ?? Promise.withResolvers<void>()) : null,
    });
  };

  const settle = (
    sessionId: string,
    record: SessionRecord,
    { toolUseId, input, result }: ToolEntry,
    startedAt: number,
    wait: OpenCall['wait'],
  ): void => {
    const start = finishCall(record, toolUseId);
    const { folder } = start;
    for (const known of record.roots.values()) {
      if (!known.isFinished) {
        hold(record, readLiveState(deps, sessionId, known));
      }
    }
    const command = bashCommandOf(input);
    if (command === null || result === null) {
      wait?.resolve();
      return;
    }
    const settled = {
      toolUseId,
      command,
      output: result.text,
      isError: result.isError,
      startedAt,
      endedAt: null,
      replayed: false,
      ...start,
    };
    passOn(sessionId, record, settled, wait);
    const commands = deps.commands();
    const linePassed = !result.isError;
    const isBackgroundCall = isBackgrounded(input);
    const isAnyRecorded = matchAllCommands(command, commands).some(
      (match) => !match.cdUnreadable && !isUnreachedLink(match, linePassed),
    );
    if (!isAnyRecorded) {
      return;
    }
    const at = deps.now();
    const order = record.nextOrder;
    record.nextOrder += 1;
    track(sessionId, record, 'check run not recorded', async () => {
      const located = await locatedMatchesOf(deps, folder, command, commands);
      const counted = new Map<string, LocatedMatch>();
      const uncounted = new Map<
        string,
        { one: LocatedMatch; reason: UncountedReason }
      >();
      for (const one of located) {
        const verdict = verdictOf(one, linePassed, isBackgroundCall);
        const key = runKey(one.root, one.command.kind);
        if (verdict === 'counted') {
          counted.set(key, one);
        } else if (verdict !== null) {
          uncounted.set(key, { one, reason: verdict });
        }
      }
      for (const key of counted.keys()) {
        uncounted.delete(key);
      }
      const contentIds = new Map<string, string | null>();
      for (const { root } of counted.values()) {
        if (!contentIds.has(root)) {
          contentIds.set(root, await contentIdOf(deps, sessionId, root));
          await joinRoot(deps, sessionId, record, root, order);
        }
      }
      for (const { one } of uncounted.values()) {
        await joinRoot(deps, sessionId, record, one.root, order);
      }
      for (const { command: checkCommand, root } of counted.values()) {
        const run: CheckRun = {
          kind: checkCommand.kind,
          command,
          passed: linePassed,
          at,
          root,
          contentId: contentIds.get(root) ?? null,
        };
        record.runs.push({ run, order });
      }
      for (const { one, reason } of uncounted.values()) {
        const run: UncountedCheckRun = {
          kind: one.command.kind,
          root: one.root,
          command,
          check: checkTextOf(one.command),
          at,
          reason,
        };
        record.uncounted.push({ run, order });
      }
    });
  };

  entries.on((sessionId, change) => {
    if (change.kind !== 'put') {
      return;
    }
    const { item } = change;
    if (item.kind !== 'tool' || item.name !== 'Bash') {
      return;
    }
    const record = sessions.get(sessionId);
    const call = record?.openCalls.get(item.toolUseId);
    if (record === undefined || call === undefined) {
      return;
    }
    if (item.result === null) {
      // Its `toolStarted` came before this entry told its command.
      const command = bashCommandOf(item.input);
      call.command = command ?? call.command;
      if (call.wait !== null && !runsCommitCommand(command ?? '')) {
        call.wait.resolve();
        call.wait = null;
      }
    } else if (!call.replayed) {
      settle(sessionId, record, item, call.startedAt, call.wait);
    } else if (call.replayedEntry === null) {
      passReplayed(sessionId, record, item, call, null);
    }
  });

  return {
    agentEvent({ sessionId, hostSessionId, event, replayed }) {
      if (hostSessionId === CHAT_PREVIEW_HOST_ID) {
        return;
      }
      const record = sessions.get(sessionId);
      if (record === undefined) {
        return;
      }
      if (event.type === 'fileWritten') {
        const file = fullPathOf(event.path, record.folder, deps);
        if (file !== null) {
          joinFolder(sessionId, record, deps.paths.parent(file));
        }
        return;
      }
      if (event.type === 'toolStarted' && event.tool === 'Bash') {
        startCall(sessionId, record, event, replayed);
      } else if (event.type === 'toolFinished') {
        const call = record.openCalls.get(event.toolUseId);
        if (call !== undefined && call.replayedEntry !== null) {
          passReplayed(sessionId, record, call.replayedEntry, call, event.at);
        } else {
          endCalls(
            sessionId,
            record,
            event.at,
            (_, id) => id === event.toolUseId,
          );
        }
        return;
      }
      const isProcessEvent =
        event.type === 'sessionStarted' || event.type === 'sessionEnded';
      if (event.type === 'turnEnded' || isProcessEvent) {
        // A re-attach replays earlier turns over a call that still runs.
        endCalls(
          sessionId,
          record,
          event.at,
          ({ agentId, startedAt }) =>
            (isProcessEvent || agentId === MAIN_AGENT_ID) &&
            startedAt <= event.at,
        );
      }
    },
    sessionOpened(sessionId, folder) {
      opened.add(sessionId);
      const record = recordOf(sessionId);
      record.folder = folder;
      joinFolder(sessionId, record, folder);
    },
    bashCallCwd(sessionId, toolUseId, cwd) {
      const record = sessions.get(sessionId);
      if (record !== undefined && !record.doneCalls.has(toolUseId)) {
        record.callFolders.set(toolUseId, cwd);
      }
    },
    forget(sessionId) {
      const record = sessions.get(sessionId);
      if (record !== undefined) {
        endCalls(sessionId, record, deps.now(), () => true);
        sessions.delete(sessionId);
      }
    },
    async commitCallsHeard(sessionId) {
      const openCalls = sessions.get(sessionId)?.openCalls.values() ?? [];
      await Promise.all([
        ...[...openCalls].map(({ wait }) => wait?.promise),
        ...[...passing]
          .filter((held) => held.sessionId === sessionId)
          .map(({ passed }) => passed),
      ]);
    },
    wasOpened: (sessionId) => opened.has(sessionId),
    async recorded(sessionId) {
      const record = sessions.get(sessionId);
      if (record === undefined) {
        return { roots: [], runs: [], uncounted: [] };
      }
      await Promise.all(record.pending);
      const lastCounted = new Map<string, number>();
      for (const { run, order } of record.runs) {
        const key = runKey(run.root, run.kind);
        lastCounted.set(key, Math.max(order, lastCounted.get(key) ?? order));
      }
      return {
        roots: [...record.roots.values()]
          .toSorted((a, b) => a.order - b.order)
          .map(({ root, firstHead, mainClone, lastHead, lastBranch }) => ({
            root,
            firstHead,
            mainClone,
            lastHead,
            lastBranch,
          })),
        runs: [...record.runs]
          .toSorted((a, b) => a.order - b.order)
          .map(({ run }) => run),
        uncounted: record.uncounted
          .filter(
            ({ run, order }) =>
              order > (lastCounted.get(runKey(run.root, run.kind)) ?? -1),
          )
          .toSorted((a, b) => a.order - b.order)
          .map(({ run }) => run),
      };
    },
    async settled() {
      await Promise.all(
        [...sessions.values()].flatMap(({ pending }) => [...pending]),
      );
      await Promise.all([...passing].map(({ passed }) => passed));
    },
  };
}

function placesOf(record: SessionRecord): SettledBashCall['roots'] {
  return [...record.roots.values()].map(({ root, mainClone }) => ({
    root,
    mainClone,
  }));
}

// Adds `root` to the session's roots with the HEAD it has now, then reads its
// live state; a root already there keeps its HEAD and takes the earlier order.
async function joinRoot(
  deps: Pick<CheckRunsDeps, 'git' | 'paths' | 'files' | 'log'>,
  sessionId: string,
  record: SessionRecord,
  root: string,
  order: number,
): Promise<void> {
  const known = record.roots.get(root);
  if (known !== undefined) {
    known.order = Math.min(known.order, order);
    return;
  }
  const joined: RootRecord = {
    root,
    firstHead: null,
    order,
    mainClone: null,
    lastHead: null,
    lastBranch: null,
    liveKey: null,
    isFinished: false,
    isReadFailureLogged: false,
    liveRead: Promise.resolve(),
  };
  record.roots.set(root, joined);
  joined.firstHead = await deps.git.resolveCommit(root, 'HEAD');
  await readLiveState(deps, sessionId, joined);
}

// Reads the root's live state once its previous read is done, so reads apply
// in call order; with its `liveStateKey` unchanged it runs no git. Never
// rejects: a read that fails, or finds no HEAD, keeps the values before it, so
// the read in the call that removes a worktree's folder leaves the last good
// one. A failed read is logged while the folder is there, once until a read
// succeeds again; with the folder gone it is silent, and finishes a root that
// had a good read, so a removed worktree is not read again. A root with no good
// read yet keeps being read, since its folder may come back.
function readLiveState(
  deps: Pick<CheckRunsDeps, 'git' | 'paths' | 'files' | 'log'>,
  sessionId: string,
  known: RootRecord,
): Promise<void> {
  const read = known.liveRead.then(async () => {
    // Before the git reads, so a change during them shows at the next call.
    const key = await liveStateKey(deps, known.root);
    if (key !== null && key === known.liveKey) {
      return;
    }
    try {
      const [trees, head] = await Promise.all([
        deps.git.worktrees(known.root),
        deps.git.resolveCommit(known.root, 'HEAD'),
      ]);
      const mainTree = trees.find(({ isMain }) => isMain)?.path ?? null;
      const own = trees.find(({ path }) =>
        deps.paths.samePath(path, known.root),
      );
      const mainClone =
        mainTree !== null && !deps.paths.samePath(mainTree, known.root)
          ? mainTree
          : null;
      known.isFinished = mainClone === null;
      known.isReadFailureLogged = false;
      if (head !== null) {
        known.mainClone = mainClone;
        known.lastHead = head;
        known.lastBranch = own?.branch ?? null;
        known.liveKey = key;
      }
    } catch (error) {
      if (!(await isFolderGone(deps.files, known.root))) {
        if (!known.isReadFailureLogged) {
          known.isReadFailureLogged = true;
          deps.log(
            `${sessionId}: live state of ${known.root} not read: ${errorText(error)}`,
          );
        }
      } else if (known.lastHead !== null) {
        known.isFinished = true;
      }
    }
  });
  known.liveRead = read;
  return read;
}

// True only when nothing is at `root`; a stat that fails tells nothing. A git
// exit code cannot tell: git exits 128 for a missing folder and other faults.
export async function isFolderGone(
  files: CheckRunsDeps['files'],
  root: string,
): Promise<boolean> {
  try {
    return (await files.stat(root)) === null;
  } catch {
    return false;
  }
}

// Each segment of `command` that runs a check command applying to the clone
// it ran in, with that command and clone; a segment after an unreadable `cd`
// has no clone and is left out. Within a segment the first command
// in list order wins among those that apply to its clone, so a command scoped
// to another repo never hides one scoped to this one.
async function locatedMatchesOf(
  deps: CheckRunsDeps,
  callFolder: string | null,
  command: string,
  commands: readonly CheckCommand[],
): Promise<LocatedMatch[]> {
  const clones = new Map<string | null, Clone | null>();
  for (const { cdFolder, cdUnreadable } of matchAllCommands(
    command,
    commands,
  )) {
    if (!cdUnreadable && !clones.has(cdFolder)) {
      const folder =
        cdFolder === null ? callFolder : fullPathOf(cdFolder, callFolder, deps);
      clones.set(cdFolder, await cloneOf(deps.git, folder));
    }
  }
  const repos = new Set(
    [...clones.values()].flatMap((clone) =>
      clone === null ? [] : [clone.repo],
    ),
  );
  const located: LocatedMatch[] = [];
  for (const repo of repos) {
    const applying = commands.filter(
      (each) => each.repo === undefined || each.repo === repo,
    );
    for (const match of matchAllCommands(command, applying)) {
      if (match.cdUnreadable) {
        continue;
      }
      const clone = clones.get(match.cdFolder) ?? null;
      const checkCommand = applying.find((each) => each === match.pattern);
      if (clone !== null && clone.repo === repo && checkCommand !== undefined) {
        located.push({ match, command: checkCommand, root: clone.root });
      }
    }
  }
  return located;
}

async function cloneOf(
  git: CheckRunsDeps['git'],
  folder: string | null,
): Promise<Clone | null> {
  const root = folder === null ? null : await git.topLevel(folder);
  return root === null ? null : { root, repo: await git.originRepoName(root) };
}

async function contentIdOf(
  deps: Pick<CheckRunsDeps, 'git' | 'log'>,
  sessionId: string,
  root: string,
): Promise<string | null> {
  try {
    return await deps.git.worktreeContentId(root);
  } catch (error) {
    deps.log(`${sessionId}: content of ${root} not read: ${errorText(error)}`);
    return null;
  }
}

// A check command as a worker would run it: a `.py` program through Python.
function checkTextOf(command: CheckCommand): string {
  const isScript = command.program.endsWith('.py');
  const program = isScript ? `python3 ${command.program}` : command.program;
  return [program, ...command.words].join(' ');
}

function runKey(root: string, kind: string): string {
  return `${root}\n${kind}`;
}

// A segment `&&` joins to a line that failed: it may never have run.
function isUnreachedLink(match: CommandMatch, linePassed: boolean): boolean {
  return match.exit === 'chain' && !linePassed;
}

// Whether a located segment's run counts, why it proves nothing, or null when
// it may never have run.
function verdictOf(
  { match, command }: LocatedMatch,
  linePassed: boolean,
  isBackgroundCall: boolean,
): 'counted' | UncountedReason | null {
  const isFilteredRun =
    command.whole === true && hasArgumentsPastWords(match, command);
  if (isBackgroundCall) {
    return 'backgrounded';
  }
  if (isUnreachedLink(match, linePassed)) {
    return null;
  }
  if (isFilteredRun) {
    return 'filtered';
  }
  if (match.exit === 'hidden') {
    return 'exitHidden';
  }
  return match.exit === 'piped' && !linePassed ? 'pipeFailed' : 'counted';
}

function hasArgumentsPastWords(
  match: CommandMatch,
  command: CheckCommand,
): boolean {
  return match.positionals.length > command.words.length;
}

// Claude Code's Bash `run_in_background`: the result says only that it started.
function isBackgrounded(input: unknown): boolean {
  return (
    typeof input === 'object' &&
    input !== null &&
    'run_in_background' in input &&
    input.run_in_background === true
  );
}
