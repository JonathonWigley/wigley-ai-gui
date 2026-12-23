import type { CommandPattern } from '../../../contracts/contributions';
import { type Files, readIfPresent } from '../../../contracts/files';
import type { Git, GitAuthoredCommit } from '../../../contracts/git';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import { matchAllCommands } from '../../../shared/command-match';
import { errorText } from '../../../shared/error-text';
import { fullPathOf, type SettledBashCall } from './check-runs';

// One commit a session's Bash call made. `authoredAt` and `committedAt` are in
// seconds, `at` in epoch milliseconds.
export interface OwnCommit {
  row: string;
  sha: string;
  author: string;
  authoredAt: number;
  committedAt: number;
  subject: string;
  root: string;
  // The clone's main tree when `root` is a linked worktree; null otherwise.
  mainClone: string | null;
  branch: string | null;
  at: number;
}

export interface OwnCommitsDeps {
  git: Pick<Git, 'topLevel' | 'headMoves' | 'authoredCommit' | 'worktrees'>;
  data: Pick<Files, 'read' | 'append' | 'write'>;
  paths: Pick<
    Paths,
    'isAbsolute' | 'join' | 'parent' | 'expandTilde' | 'samePath'
  >;
  homeDir: string;
  now(): number;
  log: PluginLog;
}

export interface OwnCommits {
  bashCall(sessionId: string, call: SettledBashCall): void;
  // Waits for the file's load and the session's commits still being recorded.
  commitsOf(sessionId: string): Promise<OwnCommit[]>;
  // Waits for every recording and file write.
  settled(): Promise<void>;
}

// A commit line git prints: `[<branch> (root-commit) <short sha>] <subject>`.
interface CommitLine {
  branch: string | null;
  sha: string;
}

const FILE = 'commits.jsonl';
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;
const MOVES_LIMIT = 200;
const COMMIT_LINE =
  /^\[(detached HEAD|[^\s\]]+)(?: \(root-commit\))? ([0-9a-f]{4,40})\] /gm;
const COMMIT_COMMANDS = ['commit', 'cherry-pick', 'revert'];
// `-C` is read as the pattern's project path, so `$NAME` in it expands.
const GIT: CommandPattern = {
  program: 'git',
  words: [],
  valueFlags: ['-c'],
  projectPathFlag: '-C',
};
const CD: CommandPattern = { program: 'cd', words: [] };

// Records the commits each session's own Bash calls make, one JSON line each
// in `commits.jsonl`, kept 30 days and past the session's end. A call that
// neither runs `git commit`, `cherry-pick` or `revert` nor prints a commit line
// reads no git. A commit counts when a HEAD reflog of a folder the call may
// have committed in holds it since the call started, and the call shows it is
// its own: a printed short sha, or its subject in the command. A printed sha no
// reflog held, as of a worktree the call removed, is looked up in the session's
// clones.
export function createOwnCommits(deps: OwnCommitsDeps): OwnCommits {
  const { git, data, log, paths } = deps;
  const commits = new Map<string, OwnCommit>();
  const pending = new Map<string, Set<Promise<void>>>();

  const keyOf = ({ row, sha }: OwnCommit): string => `${row}\n${sha}`;

  const load = async (): Promise<void> => {
    try {
      const text = (await readIfPresent(data, FILE)) ?? '';
      const lines = text.split('\n').filter((line) => line !== '');
      const oldest = deps.now() - KEPT_MS;
      const kept: string[] = [];
      for (const line of lines) {
        const commit = commitOfLine(line);
        if (commit !== null && commit.at >= oldest) {
          commits.set(keyOf(commit), commit);
          kept.push(line);
        }
      }
      if (kept.length < lines.length) {
        await data.write(FILE, kept.map((line) => `${line}\n`).join(''));
      }
    } catch (error) {
      log(`own commits not loaded: ${errorText(error)}`);
    }
  };
  const loaded = load();
  let writes = loaded;

  const keep = (commit: OwnCommit): void => {
    if (commits.has(keyOf(commit))) {
      return;
    }
    commits.set(keyOf(commit), commit);
    writes = writes
      .then(() => data.append(FILE, `${JSON.stringify(commit)}\n`))
      .catch((error: unknown) => {
        log(
          `${commit.row}: commit ${commit.sha} not saved: ${errorText(error)}`,
        );
      });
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

  const record = async (
    sessionId: string,
    { command, startedAt, folder, roots }: SettledBashCall,
    lines: readonly CommitLine[],
    lineFolders: readonly string[],
  ): Promise<void> => {
    await loaded;
    const since = Math.floor(startedAt / 1000);
    const at = deps.now();
    const keepCommit = (
      { sha, author, authoredAt, committedAt, subject }: GitAuthoredCommit,
      root: string,
      mainClone: string | null,
      branch: string | null,
    ): void =>
      keep({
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

    const folders = new Set([
      ...roots.map(({ root }) => root),
      ...(folder === null ? [] : [folder]),
      ...lineFolders,
    ]);
    const clones = new Set<string>();
    for (const each of folders) {
      const root = await git.topLevel(each);
      if (root !== null) {
        clones.add(root);
      }
    }
    const found: string[] = [];
    for (const root of clones) {
      try {
        const own = (await git.headMoves(root, MOVES_LIMIT))
          .filter(
            ({ commit, action, movedAt }) =>
              movedAt >= since &&
              COMMIT_COMMANDS.some((name) => action.startsWith(name)) &&
              (lines.some(({ sha }) => commit.sha.startsWith(sha)) ||
                (commit.subject !== '' && command.includes(commit.subject))),
          )
          .toReversed();
        if (own.length === 0) {
          continue;
        }
        const { mainClone, branch } = await locate(root);
        for (const { commit } of own) {
          const line = lines.find(({ sha }) => commit.sha.startsWith(sha));
          keepCommit(
            commit,
            root,
            mainClone,
            line === undefined ? branch : line.branch,
          );
          found.push(commit.sha);
        }
      } catch (error) {
        log(`${sessionId}: commits of ${root} not read: ${errorText(error)}`);
      }
    }

    const candidates = [
      ...roots,
      ...[...clones]
        .filter((clone) => !roots.some(({ root }) => root === clone))
        .map((root) => ({ root, mainClone: null })),
    ];
    const unfound = lines.filter(
      (line) => !found.some((sha) => sha.startsWith(line.sha)),
    );
    for (const line of unfound) {
      for (const { root, mainClone } of candidates) {
        const dir =
          (await git.topLevel(root)) ??
          (mainClone === null ? null : await git.topLevel(mainClone));
        if (dir === null) {
          continue;
        }
        const commit = await git.authoredCommit(dir, line.sha);
        if (commit !== null && commit.committedAt >= since) {
          keepCommit(
            commit,
            root,
            mainClone ?? (await locate(dir)).mainClone,
            line.branch,
          );
          break;
        }
      }
    }
  };

  // The folders the command `cd`s into or names with `-C`, and whether it runs
  // a git command that makes commits.
  const readCommand = (command: string, callFolder: string | null) => {
    let makesCommits = false;
    const folders: string[] = [];
    for (const match of matchAllCommands(command, [GIT, CD])) {
      const isGit = match.pattern === GIT;
      makesCommits ||=
        isGit && COMMIT_COMMANDS.includes(match.positionals[0] ?? '');
      if (match.cdUnreadable) {
        continue;
      }
      let base = callFolder;
      if (match.cdFolder !== null) {
        base = fullPathOf(match.cdFolder, callFolder, deps);
        if (base !== null) {
          folders.push(base);
        }
      }
      const named = isGit ? match.projectPath : match.positionals[0];
      const full =
        named === null || named === undefined
          ? null
          : fullPathOf(named, base, deps);
      if (full !== null) {
        folders.push(full);
      }
    }
    return { makesCommits, folders };
  };

  return {
    bashCall(sessionId, call) {
      const lines = [...call.output.matchAll(COMMIT_LINE)].map(
        ([, branch = '', sha = '']): CommitLine => ({
          branch: branch === 'detached HEAD' ? null : branch,
          sha,
        }),
      );
      const { makesCommits, folders } = readCommand(call.command, call.folder);
      if (!makesCommits && lines.length === 0) {
        return;
      }
      let recordings = pending.get(sessionId);
      if (recordings === undefined) {
        recordings = new Set();
        pending.set(sessionId, recordings);
      }
      const recording = record(sessionId, call, lines, folders).catch(
        (error: unknown) => {
          log(`${sessionId}: commits not recorded: ${errorText(error)}`);
        },
      );
      recordings.add(recording);
      void recording.finally(() => recordings.delete(recording));
    },
    async commitsOf(sessionId) {
      await loaded;
      await Promise.all(pending.get(sessionId) ?? []);
      return [...commits.values()].filter(({ row }) => row === sessionId);
    },
    async settled() {
      await Promise.all([...pending.values()].flatMap((each) => [...each]));
      await writes;
    },
  };
}

// The commit a saved line holds; null for a line that holds none.
function commitOfLine(line: string): OwnCommit | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const commit = value as Record<keyof OwnCommit, unknown>;
  const isWhole =
    [commit.row, commit.sha, commit.author, commit.subject, commit.root].every(
      (field) => typeof field === 'string',
    ) &&
    [commit.authoredAt, commit.committedAt, commit.at].every(
      (field) => typeof field === 'number',
    ) &&
    [commit.mainClone, commit.branch].every(
      (field) => field === null || typeof field === 'string',
    );
  return isWhole ? (value as OwnCommit) : null;
}
