import type {
  Git,
  GitAuthoredCommit,
  GitHeadMove,
} from '../../../contracts/git';
import type { Paths } from '../../../contracts/paths';
import { errorText } from '../../../shared/error-text';
import type { SettledBashCall } from './check-runs';
import {
  COMMIT_COMMANDS,
  type CommitCommands,
  type CommitLine,
  commitLinesOf,
  readCommitCommands,
} from './commit-commands';
import {
  type CommitStoreDeps,
  createCommitStore,
  type OwnCommit,
} from './commit-store';

export type { OwnCommit } from './commit-store';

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
  unresolvedOf(sessionId: string): Promise<string[]>;
  // One sentence per reason some of the session's commits are not known.
  unreadOf(sessionId: string): Promise<string[]>;
  // Notes that these commits reached a remote, for good.
  markPushed(sessionId: string, shas: readonly string[]): void;
  // Waits for every recording and file write.
  settled(): Promise<void>;
}

// Where a commit was found: `dir` is a folder of its clone that is there.
interface CommitPlace {
  dir: string;
  root: string;
  mainClone: string | null;
  branch: string | null;
}

const MOVES_LIMIT = 200;

// Records the commits each session's own Bash calls make, kept 30 days and
// past the session's end. A call that neither runs `git commit`, `cherry-pick`
// or `revert` nor prints a commit line reads no git. A commit counts when a
// HEAD reflog of a folder the call may have committed in holds it from while
// the call ran, and the call shows it is its own: a printed short sha, or its
// subject in the command. A printed sha no reflog held, as of a worktree the
// call removed, is looked up in the session's clones; one a commit command
// printed that none holds is kept as unresolved, unless the command also runs
// `git init`. When a call shows fewer of these than it runs commit commands,
// none included, every commit its commands' folders' reflogs hold from while
// it ran is recorded, a peer's too, except one a session has already recorded:
// a commit too many clears once pushed, and a missed one reads as pushed. A
// commit in a clone with no remote is left out.
//
// A call dealt with is never read again, so a re-attach may replay it. A replayed
// call that ran a commit command and tells nothing, unless it failed, and any
// commit command git could not be read for, leave the session a sentence
// (`unreadOf`), held in memory, and are not dealt with.
export function createOwnCommits(deps: OwnCommitsDeps): OwnCommits {
  const { git, log, paths } = deps;
  const store = createCommitStore(deps);
  const pending = new Map<string, Set<Promise<void>>>();
  // The calls being recorded, and each session's sentence per call not told.
  const inHand = new Set<string>();
  const unread = new Map<string, Map<string, string>>();
  const clonesWithNoRemote = new Set<string>();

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

  const keep = async (
    sessionId: string,
    { sha, author, authoredAt, committedAt, subject }: GitAuthoredCommit,
    { dir, root, mainClone, branch }: CommitPlace,
  ): Promise<void> => {
    if (!(await git.hasRemote(dir))) {
      if (!clonesWithNoRemote.has(dir)) {
        clonesWithNoRemote.add(dir);
        log(`${sessionId}: commits in ${dir} not recorded: it has no remote`);
      }
      return;
    }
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
      at: deps.now(),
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

  // Records the commits in the clones' reflogs the call shows are its own, and
  // returns their shas, and whether every clone could be read.
  const recordMatched = async (
    sessionId: string,
    call: SettledBashCall,
    lines: readonly CommitLine[],
    clones: ReadonlySet<string>,
  ): Promise<{ found: string[]; isAllRead: boolean }> => {
    const found: string[] = [];
    let isAllRead = true;
    for (const root of clones) {
      try {
        const moves = await git.headMoves(root, MOVES_LIMIT);
        const own = commitMoves(moves, call).filter(
          ({ sha, subject }) =>
            lines.some((line) => sha.startsWith(line.sha)) ||
            (subject !== '' && call.command.includes(subject)),
        );
        if (own.length === 0) {
          continue;
        }
        const { mainClone, branch } = await locate(root);
        for (const commit of own) {
          const line = lines.find(({ sha }) => commit.sha.startsWith(sha));
          await keep(sessionId, commit, {
            dir: root,
            root,
            mainClone,
            branch: line === undefined ? branch : line.branch,
          });
          found.push(commit.sha);
        }
      } catch (error) {
        isAllRead = false;
        log(`${sessionId}: commits of ${root} not read: ${errorText(error)}`);
      }
    }
    return { found, isAllRead };
  };

  // The commit a printed line names, in the first clone that holds it.
  const lookUp = async (
    line: CommitLine,
    roots: SettledBashCall['roots'],
    clones: ReadonlySet<string>,
  ): Promise<{ commit: GitAuthoredCommit; place: CommitPlace } | null> => {
    const candidates = [
      ...roots,
      ...[...clones]
        .filter((clone) => !roots.some(({ root }) => root === clone))
        .map((root) => ({ root, mainClone: null })),
    ];
    for (const { root, mainClone } of candidates) {
      const dir =
        (await git.topLevel(root)) ??
        (mainClone === null ? null : await git.topLevel(mainClone));
      const commit =
        dir === null ? null : await git.authoredCommit(dir, line.sha);
      if (dir !== null && commit !== null) {
        const place = {
          dir,
          root,
          mainClone: mainClone ?? (await locate(dir)).mainClone,
          branch: line.branch,
        };
        return { commit, place };
      }
    }
    return null;
  };

  // Records every commit made while the call ran in the folders its commit
  // commands ran in, or, when one cannot be read, in the session's clones;
  // returns whether there was any.
  const recordUnmatched = async (
    sessionId: string,
    call: SettledBashCall,
    { commitFolders, runsInit }: CommitCommands,
  ): Promise<boolean> => {
    const scope = new Set<string>();
    let isAnyUnreadable = false;
    for (const folder of commitFolders) {
      const root = folder === null ? null : await git.topLevel(folder);
      if (root === null) {
        isAnyUnreadable = true;
      } else {
        scope.add(root);
      }
    }
    if (isAnyUnreadable && !runsInit) {
      const { roots, folder } = call;
      const wide = await clonesOf([
        ...roots.map(({ root }) => root),
        ...(folder === null ? [] : [folder]),
      ]);
      for (const clone of wide) {
        scope.add(clone);
      }
    }
    let isAnyFound = false;
    for (const root of scope) {
      const made = commitMoves(await git.headMoves(root, MOVES_LIMIT), call);
      const unclaimed = made.filter(({ sha }) => !store.isRecorded(sha));
      if (unclaimed.length < made.length) {
        log(
          `${sessionId}: ${String(made.length - unclaimed.length)} commits in ${root} left out: already recorded`,
        );
      }
      if (unclaimed.length === 0) {
        continue;
      }
      const { mainClone, branch } = await locate(root);
      for (const commit of unclaimed) {
        await keep(sessionId, commit, { dir: root, root, mainClone, branch });
        isAnyFound = true;
      }
    }
    return isAnyFound;
  };

  // Resolves to whether the call told what it committed. Rejects when git could
  // not be read for it.
  const record = async (
    sessionId: string,
    call: SettledBashCall,
    lines: readonly CommitLine[],
    commands: CommitCommands,
  ): Promise<boolean> => {
    const { folder, roots } = call;
    const { runsCommit, runsInit, folders } = commands;
    const clones = await clonesOf([
      ...roots.map(({ root }) => root),
      ...(folder === null ? [] : [folder]),
      ...folders,
    ]);
    const { found, isAllRead } = await recordMatched(
      sessionId,
      call,
      lines,
      clones,
    );
    // The commits the call showed are its own, each once.
    const told = new Set(found);
    const unfound = lines.filter(
      (line) => !found.some((sha) => sha.startsWith(line.sha)),
    );
    for (const line of unfound) {
      const held = await lookUp(line, roots, clones);
      if (held === null) {
        told.add(line.sha);
        if (runsCommit && !runsInit) {
          store.keepUnresolved(sessionId, line.sha);
        } else {
          log(
            `${sessionId}: printed commit ${line.sha} dropped: no known clone holds it, and the call ${runsInit ? 'made a repo' : 'ran no commit command'}`,
          );
        }
      } else if (held.commit.committedAt >= secondOf(call.startedAt)) {
        told.add(held.commit.sha);
        await keep(sessionId, held.commit, held.place);
      } else {
        log(
          `${sessionId}: printed commit ${line.sha} dropped: older than its call`,
        );
      }
    }
    if (told.size >= commands.commitFolders.length) {
      return true;
    }
    if (await recordUnmatched(sessionId, call, commands)) {
      return true;
    }
    if (!isAllRead) {
      throw new Error('a commit not found, and a clone was not read');
    }
    log(
      `${sessionId}: a commit command showing no commit recorded nothing: no unrecorded commit was made where it ran`,
    );
    return !runsCommit || runsInit || told.size > 0;
  };

  const take = async (
    sessionId: string,
    call: SettledBashCall,
    lines: readonly CommitLine[],
    commands: CommitCommands,
  ): Promise<void> => {
    await store.loaded;
    const { toolUseId, startedAt, replayed, isError } = call;
    const key = `${sessionId}\n${toolUseId}`;
    if (inHand.has(key) || store.isDealtWith(sessionId, toolUseId)) {
      return;
    }
    inHand.add(key);
    const ranAt = new Date(startedAt).toISOString();
    let sentence: string | null = null;
    try {
      const isTold = await record(sessionId, call, lines, commands);
      const isPlainFailure = isError && lines.length === 0;
      if (replayed && !isTold && !isPlainFailure) {
        sentence = `A commit command the session ran at ${ranAt}, while the app was closed, left no trace of what it committed.`;
      }
    } catch (error) {
      log(`${sessionId}: commits not recorded: ${errorText(error)}`);
      if (commands.runsCommit) {
        sentence = `Git could not be read for a commit command the session ran at ${ranAt}, so what it committed is not known.`;
      }
    } finally {
      inHand.delete(key);
    }
    const sentences = unread.get(sessionId) ?? new Map<string, string>();
    unread.set(sessionId, sentences);
    if (sentence === null) {
      sentences.delete(toolUseId);
      store.markDealtWith(sessionId, toolUseId);
    } else {
      sentences.set(toolUseId, sentence);
    }
  };

  const recorded = async (sessionId: string): Promise<void> => {
    await store.loaded;
    await Promise.all(pending.get(sessionId) ?? []);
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
      let recordings = pending.get(sessionId);
      if (recordings === undefined) {
        recordings = new Set();
        pending.set(sessionId, recordings);
      }
      const recording = take(sessionId, call, lines, commands);
      recordings.add(recording);
      void recording.finally(() => recordings.delete(recording));
    },
    async commitsOf(sessionId) {
      await recorded(sessionId);
      return store.commitsOf(sessionId);
    },
    async unresolvedOf(sessionId) {
      await recorded(sessionId);
      return store.unresolvedOf(sessionId);
    },
    async unreadOf(sessionId) {
      await recorded(sessionId);
      return [
        ...(store.isLoadFailed()
          ? ['The saved record of the session’s commits could not be read.']
          : []),
        ...(unread.get(sessionId)?.values() ?? []),
      ];
    },
    markPushed: (sessionId, shas) => store.markPushed(sessionId, shas),
    async settled() {
      await Promise.all([...pending.values()].flatMap((each) => [...each]));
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
