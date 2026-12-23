import type { CommandPattern } from '../../../contracts/contributions';
import {
  type CommandMatch,
  matchAllCommands,
} from '../../../shared/command-match';
import { type FullPathDeps, fullPathOf } from './full-path';

// A commit line git prints: `[<branch> (root-commit) <short sha>] <subject>`.
export interface CommitLine {
  branch: string | null;
  sha: string;
}

// What a Bash command says of the commits it makes.
export interface CommitCommands {
  // Whether it runs a git command that makes commits.
  runsCommit: boolean;
  runsInit: boolean;
  // The folder each of those commands ran in; null for one that cannot be read.
  commitFolders: readonly (string | null)[];
  // Every folder the command `cd`s into or names with `-C`.
  folders: readonly string[];
}

// The git commands that make commits, which are also how the HEAD reflog's
// actions for those commits start.
export const COMMIT_COMMANDS = ['commit', 'cherry-pick', 'revert'];

const COMMIT_LINE =
  /^\[(detached HEAD|[^\s\]]+)(?: \(root-commit\))? ([0-9a-f]{4,40})\] /gm;
// `-C` is read as the pattern's project path, so `$NAME` in it expands.
const GIT: CommandPattern = {
  program: 'git',
  words: [],
  valueFlags: ['-c'],
  projectPathFlag: '-C',
};
const CD: CommandPattern = { program: 'cd', words: [] };
const SHELL_KEYWORDS =
  /(^|[;\n&|({][ \t]*)(?:(?:then|do|elif|else|if|while|until|!|time)[ \t]+)+/g;

// The shell keywords a segment may open with are cut, so the git command after
// one matches as its own. The cut takes no quote or operator, so one inside a
// quoted text moves no segment's bounds.
function matchesOf(command: string): CommandMatch[] {
  return matchAllCommands(command.replace(SHELL_KEYWORDS, '$1'), [GIT, CD]);
}

function makesCommits({ pattern, positionals }: CommandMatch): boolean {
  return pattern === GIT && COMMIT_COMMANDS.includes(positionals[0] ?? '');
}

export function commitLinesOf(output: string): CommitLine[] {
  return [...output.matchAll(COMMIT_LINE)].map(
    ([, branch = '', sha = '']): CommitLine => ({
      branch: branch === 'detached HEAD' ? null : branch,
      sha,
    }),
  );
}

export function runsCommitCommand(command: string): boolean {
  return matchesOf(command).some(makesCommits);
}

// `isFolderReported`: false when `callFolder` is only the session's folder,
// which an earlier call's `cd` may have left, so a commit command that ran in
// it, or in a folder relative to it, ran in one that cannot be read.
export function readCommitCommands(
  command: string,
  callFolder: string | null,
  isFolderReported: boolean,
  deps: FullPathDeps,
): CommitCommands {
  const matches = matchesOf(command);
  const surelyFrom = isFolderReported ? callFolder : null;
  const folders = matches.flatMap((match) => {
    const cdTo = cdFolderOf(match, callFolder, deps);
    const named = namedFolderOf(match, cdTo, deps);
    return [match.cdFolder === null ? null : cdTo, named].filter(
      (folder) => folder !== null,
    );
  });
  const commits = matches.filter(makesCommits);
  return {
    runsCommit: commits.length > 0,
    runsInit: matches.some(
      ({ pattern, positionals }) =>
        pattern === GIT && positionals[0] === 'init',
    ),
    commitFolders: commits.map((match) => {
      const { words, positionals } = match;
      const cdTo = cdFolderOf(match, surelyFrom, deps);
      // A `-C` after the git command is that command's own flag.
      const isFolderNamed = words
        .slice(0, words.indexOf(positionals[0] ?? ''))
        .includes('-C');
      return isFolderNamed ? namedFolderOf(match, cdTo, deps) : cdTo;
    }),
    folders,
  };
}

// The folder the line is in at `match`; null when it cannot be read.
function cdFolderOf(
  { cdFolder, cdUnreadable }: CommandMatch,
  callFolder: string | null,
  deps: FullPathDeps,
): string | null {
  if (cdUnreadable) {
    return null;
  }
  return cdFolder === null
    ? callFolder
    : fullPathOf(cdFolder, callFolder, deps);
}

// The folder a git command's `-C`, or a `cd`, names; null when it names none or
// one that cannot be read.
function namedFolderOf(
  { pattern, projectPath, positionals }: CommandMatch,
  base: string | null,
  deps: FullPathDeps,
): string | null {
  const named = pattern === GIT ? projectPath : positionals[0];
  return named === null || named === undefined
    ? null
    : fullPathOf(named, base, deps);
}
