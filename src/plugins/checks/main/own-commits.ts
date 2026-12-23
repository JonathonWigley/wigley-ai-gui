import type {
  Git,
  GitAuthoredCommit,
  GitHeadMove,
} from '../../../contracts/git';
import type { Paths } from '../../../contracts/paths';
import { errorText } from '../../../shared/error-text';
import {
  createSerialQueue,
  type SerialQueue,
} from '../../../shared/serial-queue';
import type { SettledBashCall } from './check-runs';
import {
  COMMIT_COMMANDS,
  type CommitCommands,
  type CommitLine,
  commitLinesOf,
  readCommitCommands,
} from './commit-commands';
import { type CommitPlace, lookUpCommit } from './commit-lookup';
import {
  type CommitStoreDeps,
  createCommitStore,
  type OwnCommit,
  type PushedAs,
  type UnresolvedSha,
} from './commit-store';

export type { OwnCommit, UnresolvedSha } from './commit-store';

export interface OwnCommitsDeps extends CommitStoreDeps {
  git: Pick<
    Git,
    'topLevel' | 'headMoves' | 'authoredCommit' | 'worktrees' | 'hasRemote'
  >;
  paths: Pick<
    Paths,
    'isAbsolute' | 'join' | 'parent' | 'expandTilde' | 'samePath'
  >;
  homeDir: string;
}

// Every read waits for the file's load and the session's commits still being
// recorded.
export interface OwnCommits {
  bashCall(sessionId: string, call: SettledBashCall): void;
  commitsOf(sessionId: string): Promise<OwnCommit[]>;
  // The shas the session's commit commands printed that no known clone held.
  unresolvedOf(sessionId: string): Promise<UnresolvedSha[]>;
  // Looks the unresolved shas up again, in the `roots`' clones and those of the
  // recorded commits: one found is recorded, and one only a clone with no
  // remote holds is dropped. Rejects when git does.
  resolveUnresolved(
    sessionId: string,
    roots: readonly CommitPlace[],
  ): Promise<void>;
  // Reads again each call git failed for since the app started, its reflogs up
  // to the call's end, or the first try's time when it has none.
  retryUnread(sessionId: string): Promise<void>;
  // One sentence per reason some of the session's commits are not known.
  unreadOf(sessionId: string): Promise<string[]>;
  // Notes that these commits reached a remote, for good.
  markPushed(sessionId: string, pushed: readonly PushedAs[]): void;
  // Waits for every recording and file write.
  settled(): Promise<void>;
}

const MOVES_LIMIT = 200;

// What git prints when a commit command had nothing to commit.
const NOTHING_COMMITTED =
  /nothing to commit|no changes added to commit|nothing added to commit/;

// What a failed command prints when the folder it was to commit in is not there.
const NO_CHECKOUT = /No such file or directory|not a git repository/;

interface FailedRead {
  call: SettledBashCall;
  lines: readonly CommitLine[];
  commands: CommitCommands;
}

// Records the commits each session's own Bash calls make, kept 30 days and
// past the session's end. A call that neither runs `git commit`, `cherry-pick`
// or `revert` nor prints a commit line reads no git. Every commit the HEAD
// reflogs of the folders a commit command ran in got while the call ran is
// recorded, a peer's in the same checkout included; when one of those folders
// cannot be read, the session's clones are read too. A printed sha no reflog
// held, as of a worktree the call removed, is looked up in the session's
// clones; one a commit command printed that none holds is kept as unresolved,
// unless the command also runs `git init`. A commit in a clone with no remote
// is left out.
//
// A call accounted for is dealt with and never read again, so a re-attach may
// replay it. A commit command that left no trace, and one git could not be read
// for, leave the session a sentence (`unreadOf`), saved until the call is dealt
// with; the latter is also held in memory, to read again. A replayed call older
// than the record leaves neither a sentence nor an unresolved sha.
export function createOwnCommits(deps: OwnCommitsDeps): OwnCommits {
  const { git, log, paths } = deps;
  const store = createCommitStore(deps);
  // Each session's recordings, one at a time.
  const queues = new Map<string, SerialQueue>();
  // Each session's calls git could not be read for, by tool-use id.
  const failedReads = new Map<string, Map<string, FailedRead>>();
  const clonesWithNoRemote = new Set<string>();

  const queueOf = (sessionId: string): SerialQueue => {
    const queue = queues.get(sessionId) ?? createSerialQueue();
    queues.set(sessionId, queue);
    return queue;
  };

  const locate = async (
    root: string,
  ): Promise<{ mainClone: string | null; branch: string | null }> => {
    const trees = await git.worktrees(root);
    const main = trees.find(({ isMain }) => isMain)?.path ?? null;
    const own = trees.find(({ path }) => paths.samePath(path, root));
    return {
      mainClone: main !== null && !paths.samePath(main, root) ? main : null,
      branch: own?.branch ?? null,
    };
  };

  const keep = (
    sessionId: string,
    { sha, author, authoredAt, committedAt, subject }: GitAuthoredCommit,
    { root, mainClone }: CommitPlace,
    branch: string | null,
    at: number,
  ): void => {
    store.keep({
      row: sessionId,
      sha,
      author,
      authoredAt,
      committedAt,
      subject,
      root,
      mainClone,
      branch,
      at,
    });
  };

  const clonesOf = async (folders: Iterable<string>): Promise<Set<string>> => {
    const clones = new Set<string>();
    for (const folder of new Set(folders)) {
      const root = await git.topLevel(folder);
      if (root !== null) {
        clones.add(root);
      }
    }
    return clones;
  };

  // Records every commit the clone's HEAD got while the call ran, and returns
  // their shas, and whether its reflog reaches back past the call's start.
  const recordMoves = async (
    sessionId: string,
    call: SettledBashCall,
    lines: readonly CommitLine[],
    root: string,
  ): Promise<{ shas: string[]; isReadBack: boolean }> => {
    const moves = await git.headMoves(root, MOVES_LIMIT);
    const oldest = moves.at(-1);
    const isReadBack =
      oldest !== undefined &&
      (moves.length < MOVES_LIMIT ||
        oldest.movedAt <= secondOf(call.startedAt));
    const made = commitMoves(moves, call);
    if (made.length === 0) {
      return { shas: [], isReadBack };
    }
    if (!(await git.hasRemote(root))) {
      if (!clonesWithNoRemote.has(root)) {
        clonesWithNoRemote.add(root);
        log(`${sessionId}: commits in ${root} not recorded: it has no remote`);
      }
      return { shas: [], isReadBack };
    }
    const { mainClone, branch } = await locate(root);
    for (const commit of made) {
      const line = lines.find(({ sha }) => commit.sha.startsWith(sha));
      keep(
        sessionId,
        commit,
        { root, mainClone },
        line === undefined ? branch : line.branch,
        call.startedAt,
      );
    }
    return { shas: made.map(({ sha }) => sha), isReadBack };
  };

  // Records the call's commits, and resolves to whether it is accounted for.
  // Rejects when git could not be read for it, the other clones' commits
  // recorded.
  const record = async (
    sessionId: string,
    call: SettledBashCall,
    lines: readonly CommitLine[],
    { runsCommit, runsInit, commitFolders, folders }: CommitCommands,
    isOlderThanRecord: boolean,
  ): Promise<boolean> => {
    const { folder, roots, startedAt, output, isError } = call;
    const sessionFolders = [
      ...roots.map(({ root }) => root),
      ...(folder === null ? [] : [folder]),
    ];
    const scope = new Set<string>();
    let isAnyFolderUnknown = false;
    let isAnyCheckoutGone = false;
    for (const each of commitFolders) {
      if (each === null) {
        isAnyFolderUnknown = true;
        continue;
      }
      const root = await git.topLevel(each);
      if (root === null) {
        isAnyCheckoutGone = true;
      } else {
        scope.add(root);
      }
    }
    const isEveryFolderRead = !isAnyFolderUnknown && !isAnyCheckoutGone;
    if (!isEveryFolderRead && !runsInit) {
      for (const clone of await clonesOf(sessionFolders)) {
        scope.add(clone);
      }
    }
    const recorded: string[] = [];
    let isEveryReflogReadBack = true;
    let isAnyCloneUnread = false;
    for (const root of scope) {
      try {
        const { shas, isReadBack } = await recordMoves(
          sessionId,
          call,
          lines,
          root,
        );
        recorded.push(...shas);
        isEveryReflogReadBack &&= isReadBack;
      } catch (error) {
        isAnyCloneUnread = true;
        log(`${sessionId}: commits of ${root} not read: ${errorText(error)}`);
      }
    }
    const unfound = lines.filter(
      (line) => !recorded.some((sha) => sha.startsWith(line.sha)),
    );
    if (unfound.length > 0) {
      const clones = await clonesOf([...sessionFolders, ...scope, ...folders]);
      const places = [
        ...roots,
        ...[...clones].map((root) => ({ root, mainClone: null })),
      ];
      for (const { sha, branch } of unfound) {
        const found = await lookUpCommit(git, paths, places, sha);
        if (found === null) {
          if (runsCommit && !runsInit && !isOlderThanRecord) {
            store.keepUnresolved(sessionId, sha, branch, startedAt);
          } else {
            log(
              `${sessionId}: printed commit ${sha} dropped: no known clone holds it`,
            );
          }
        } else if (found !== 'noRemote') {
          if (found.commit.committedAt < secondOf(startedAt)) {
            log(
              `${sessionId}: printed commit ${sha} dropped: older than its call`,
            );
          } else {
            const mainClone =
              found.mainClone ?? (await locate(found.dir)).mainClone;
            const place = { root: found.root, mainClone };
            keep(sessionId, found.commit, place, branch, startedAt);
          }
        }
      }
    }
    if (isAnyCloneUnread) {
      throw new Error('a clone was not read');
    }
    // With a commit folder gone, another clone's commit may be a peer's.
    const isTraced =
      lines.length > 0 || (recorded.length > 0 && !isAnyCheckoutGone);
    const isReadWhole = isEveryFolderRead && isEveryReflogReadBack;
    const isPlainFailure =
      isError &&
      output !== '' &&
      (!isAnyCheckoutGone || NO_CHECKOUT.test(output));
    return (
      !runsCommit ||
      runsInit ||
      isReadWhole ||
      isTraced ||
      isPlainFailure ||
      NOTHING_COMMITTED.test(output)
    );
  };

  const take = async (
    sessionId: string,
    call: SettledBashCall,
    lines: readonly CommitLine[],
    commands: CommitCommands,
  ): Promise<void> => {
    await store.loaded;
    const { toolUseId, startedAt, endedAt, replayed } = call;
    const triedAt = deps.now();
    const failed = failedReads.get(sessionId) ?? new Map<string, FailedRead>();
    failedReads.set(sessionId, failed);
    if (store.isDealtWith(sessionId, toolUseId)) {
      failed.delete(toolUseId);
      return;
    }
    const recordStartedAt = store.startedAt();
    const isOlderThanRecord =
      replayed && recordStartedAt !== null && startedAt < recordStartedAt;
    const ranAt = new Date(startedAt).toISOString();
    let sentence: string | null = null;
    let isGitUnread = false;
    try {
      const isAccounted = await record(
        sessionId,
        call,
        lines,
        commands,
        isOlderThanRecord,
      );
      if (!isAccounted) {
        sentence = `A commit command the session ran at ${ranAt} left no trace of what it committed.`;
      }
    } catch (error) {
      log(`${sessionId}: commits not recorded: ${errorText(error)}`);
      if (commands.runsCommit) {
        isGitUnread = true;
        sentence = `Git could not be read for a commit command the session ran at ${ranAt}, so what it committed is not known.`;
      }
    }
    if (isGitUnread && !isOlderThanRecord) {
      const bounded = { ...call, endedAt: endedAt ?? triedAt };
      failed.set(toolUseId, { call: bounded, lines, commands });
    } else {
      failed.delete(toolUseId);
    }
    if (sentence === null || isOlderThanRecord) {
      store.markDealtWith(sessionId, toolUseId, startedAt);
    } else {
      store.keepUnread(sessionId, toolUseId, sentence, startedAt);
    }
  };

  const recorded = async (sessionId: string): Promise<void> => {
    await store.loaded;
    await queues.get(sessionId)?.settled();
  };

  return {
    bashCall(sessionId, call) {
      const lines = commitLinesOf(call.output);
      const commands = readCommitCommands(
        call.command,
        call.folder,
        call.isFolderReported,
        deps,
      );
      if (!commands.runsCommit && lines.length === 0) {
        return;
      }
      void queueOf(sessionId).run(() => take(sessionId, call, lines, commands));
    },
    async commitsOf(sessionId) {
      await recorded(sessionId);
      return store.commitsOf(sessionId);
    },
    async unresolvedOf(sessionId) {
      await recorded(sessionId);
      return store.unresolvedOf(sessionId);
    },
    resolveUnresolved(sessionId, roots) {
      return queueOf(sessionId).run(async () => {
        await store.loaded;
        const places = [...roots, ...store.commitsOf(sessionId)];
        for (const { sha, branch, at } of store.unresolvedOf(sessionId)) {
          const found = await lookUpCommit(git, paths, places, sha);
          if (found === null) {
            continue;
          }
          if (found !== 'noRemote') {
            const mainClone =
              found.mainClone ?? (await locate(found.dir)).mainClone;
            const place = { root: found.root, mainClone };
            keep(sessionId, found.commit, place, branch, at);
          }
          store.dropUnresolved(sessionId, sha);
        }
      });
    },
    retryUnread(sessionId) {
      return queueOf(sessionId).run(async () => {
        const failed = failedReads.get(sessionId)?.values() ?? [];
        for (const { call, lines, commands } of failed) {
          await take(sessionId, call, lines, commands);
        }
      });
    },
    async unreadOf(sessionId) {
      await recorded(sessionId);
      return [
        ...(store.isLoadFailed()
          ? ['The saved record of the session’s commits could not be read.']
          : []),
        ...store.unreadOf(sessionId),
      ];
    },
    markPushed: (sessionId, pushed) => store.markPushed(sessionId, pushed),
    async settled() {
      await Promise.all([...queues.values()].map((queue) => queue.settled()));
      await store.settled();
    },
  };
}

// The commits a reflog's moves made while the call ran, oldest first.
function commitMoves(
  moves: readonly GitHeadMove[],
  { startedAt, endedAt }: SettledBashCall,
): GitAuthoredCommit[] {
  const until = endedAt === null ? Infinity : secondOf(endedAt);
  return moves
    .filter(
      ({ action, movedAt }) =>
        movedAt >= secondOf(startedAt) &&
        movedAt <= until &&
        COMMIT_COMMANDS.some((name) => action.startsWith(name)),
    )
    .map(({ commit }) => commit)
    .toReversed();
}

function secondOf(epochMs: number): number {
  return Math.floor(epochMs / 1000);
}
