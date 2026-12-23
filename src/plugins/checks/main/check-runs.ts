import type { ChatEntry } from '../../../contracts/agent';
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
  // Tells a removed root's failed read from any other.
  files: Pick<Files, 'stat'>;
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
  // Hears each settled live Bash call that has a command and a result.
  onBashCall?(sessionId: string, call: SettledBashCall): void;
}

// A live Bash call that got its result: its command, the result's text, the
// time of its `toolStarted`, the folder it started in (the one its hook
// reported, else the session's), and the session's roots as it settled.
export interface SettledBashCall {
  command: string;
  output: string;
  startedAt: number;
  folder: string | null;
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
  // A read found a main tree, or a read after a good one rejected with the
  // root's folder gone: no later read can change its live state.
  isFinished: boolean;
  // A failed read was logged and no good read came back since.
  isReadFailureLogged: boolean;
  // The root's latest live read, which the next one waits on.
  liveRead: Promise<void>;
}

// `liveCalls` had a live `toolStarted`, at the time mapped, and wait for their
// result; `doneCalls` acted or were dropped, and never act again. `callFolders`
// maps a call not yet done to the folder its hook reported. `pending` holds
// each recording still reading git.
interface SessionRecord {
  folder: string | null;
  readonly roots: Map<string, RootRecord>;
  readonly runs: { readonly run: CheckRun; readonly order: number }[];
  readonly uncounted: {
    readonly run: UncountedCheckRun;
    readonly order: number;
  }[];
  readonly pending: Set<Promise<void>>;
  readonly liveCalls: Map<string, number>;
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
// preview row is left out. A session's roots are its folder's clone, each
// written file's clone (a replayed write included) and each run's. Each root
// keeps its last good live read: its main clone when it is a linked worktree,
// and its HEAD and branch. The read runs when the root joins and again at
// every settled Bash call of the session, whatever its command, until a read
// finds the root a main tree, or a read after a good one fails with the root's
// folder gone; a read that fails or finds no HEAD keeps the values before it,
// and a failed read is logged unless the folder is gone. Only `sessionOpened`
// starts a session's record, which lives in memory: an event or a call's folder
// for a session never opened, or forgotten, is dropped, so a session chat
// opened before this plugin started has no record.
export function createCheckRuns(deps: CheckRunsDeps): CheckRuns {
  const { git, entries, log } = deps;
  const sessions = new Map<string, SessionRecord>();

  const recordOf = (sessionId: string): SessionRecord => {
    let record = sessions.get(sessionId);
    if (record === undefined) {
      record = {
        folder: null,
        roots: new Map(),
        runs: [],
        uncounted: [],
        pending: new Set(),
        liveCalls: new Map(),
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

  const settle = (
    sessionId: string,
    record: SessionRecord,
    { toolUseId, input, result }: ToolEntry,
    startedAt: number,
  ): void => {
    record.liveCalls.delete(toolUseId);
    record.doneCalls.add(toolUseId);
    const folder = record.callFolders.get(toolUseId) ?? record.folder;
    record.callFolders.delete(toolUseId);
    for (const known of record.roots.values()) {
      if (!known.isFinished) {
        hold(record, readLiveState(deps, sessionId, known));
      }
    }
    const command = bashCommandOf(input);
    if (command === null || result === null) {
      return;
    }
    deps.onBashCall?.(sessionId, {
      command,
      output: result.text,
      startedAt,
      folder,
      roots: [...record.roots.values()].map(({ root, mainClone }) => ({
        root,
        mainClone,
      })),
    });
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
    if (item.kind !== 'tool' || item.name !== 'Bash' || item.result === null) {
      return;
    }
    const record = sessions.get(sessionId);
    const startedAt = record?.liveCalls.get(item.toolUseId);
    if (record !== undefined && startedAt !== undefined) {
      settle(sessionId, record, item, startedAt);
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
      if (replayed || event.type !== 'toolStarted' || event.tool !== 'Bash') {
        return;
      }
      if (record.doneCalls.has(event.toolUseId)) {
        return;
      }
      const entry = entries
        .get(sessionId)
        .find(
          (item): item is ToolEntry =>
            item.kind === 'tool' && item.toolUseId === event.toolUseId,
        );
      if (entry !== undefined && entry.result !== null) {
        settle(sessionId, record, entry, event.at);
        return;
      }
      record.liveCalls.set(event.toolUseId, event.at);
    },
    sessionOpened(sessionId, folder) {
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
      sessions.delete(sessionId);
    },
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
    },
  };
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
    isFinished: false,
    isReadFailureLogged: false,
    liveRead: Promise.resolve(),
  };
  record.roots.set(root, joined);
  joined.firstHead = await deps.git.resolveCommit(root, 'HEAD');
  await readLiveState(deps, sessionId, joined);
}

// Reads the root's live state once its previous read is done, so reads apply
// in call order. Never rejects: a read that fails, or finds no HEAD, keeps the
// values before it, so the read in the call that removes a worktree's folder
// leaves the last good one. A failed read is logged while the folder is there,
// once until a read succeeds again; with the folder gone it is silent, and finishes a root that had a good read,
// so a removed worktree is not read again. A root with no good read yet keeps
// being read, since its folder may come back.
function readLiveState(
  deps: Pick<CheckRunsDeps, 'git' | 'paths' | 'files' | 'log'>,
  sessionId: string,
  known: RootRecord,
): Promise<void> {
  const read = known.liveRead.then(async () => {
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

// `path` as a full path: `~` from the home folder, a relative path from
// `baseFolder`; null for a relative path when that folder is unknown.
export function fullPathOf(
  path: string,
  baseFolder: string | null,
  deps: Pick<CheckRunsDeps, 'paths' | 'homeDir'>,
): string | null {
  if (path.startsWith('~')) {
    return deps.paths.expandTilde(path, deps.homeDir);
  }
  if (deps.paths.isAbsolute(path)) {
    return path;
  }
  return baseFolder === null ? null : deps.paths.join(baseFolder, path);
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
