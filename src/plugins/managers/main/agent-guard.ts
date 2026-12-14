import type { CommandPattern } from '../../../contracts/contributions';
import type { Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';
import {
  type CommandMatch,
  matchAllCommands,
} from '../../../shared/command-match';
import type { HookHandler } from '../../sessions/contract';

// The hook the `auri` plugin's agent-guard script asks before a main agent's foreground Agent call, its Bash call
// naming git, `wigley-push` or transport, and its file edit.
export const AGENT_GUARD_HOOK = 'managers.agentGuard';

export interface AgentGuardDeps {
  // Whether the row is a real manager; a demo manager is not.
  isManager(rowId: string): boolean;
  // The folders of the manager's domains; `[]` for a manager with no domain.
  domainFoldersOf(rowId: string): readonly string[];
  files: Pick<Files, 'stat' | 'realPath'>;
  paths: Paths;
}

// `{command}` is the refused program and its subcommand, as `git push`.
export const GIT_REFUSAL =
  'A manager does no repo work, so `{command}` is refused here. Hand the change to a worker: a new one on the `worker` route, or a running worker that passes the amend test (Intake). When the user approved a push, forward that approval to the worker (Forwarding an approval), and the worker runs it and resolves any conflict itself.';

// `{path}` is the edited file as the call named it.
export const WRITE_REFUSAL =
  "A manager does no repo work, so this edit of {path} is refused: it lies in a git working tree outside your domains' folders. Hand the change to a worker: a new one on the `worker` route, or a running worker that passes the amend test (Intake), a one-line docs or follow-ups fix included.";

// The git flags before a subcommand that take the next word as their value.
const GIT_VALUE_FLAGS = ['-C', '-c', '--git-dir', '--work-tree'];

// Every git subcommand that writes history or moves a tree's branch.
const GUARDED_GIT_SUBCOMMANDS = [
  'commit',
  'push',
  'merge',
  'rebase',
  'pull',
  'cherry-pick',
  'reset',
  'revert',
  'am',
  'checkout',
  'switch',
];

const GUARDED_COMMANDS: readonly CommandPattern[] = [
  ...GUARDED_GIT_SUBCOMMANDS.map((subcommand) => ({
    program: 'git',
    words: [subcommand],
    valueFlags: GIT_VALUE_FLAGS,
  })),
  { program: 'wigley-push', words: [] },
  { program: 'transport', words: [] },
];

type GuardRequest =
  | { mode: 'agent' }
  | { mode: 'bash'; command: string; cwd: string }
  | { mode: 'write'; path: string }
  | { mode: 'malformed' }
  | { mode: 'other' };

// Answers the agent guard. Only a real manager's main agent is guarded; every other session's call runs as asked.
// `agent`: a foreground Agent call runs in the background (`{ background }`), since a manager never blocks on a
// subagent (managers/D33). `bash`: a git run that writes history or moves a branch, `wigley-push` and transport are
// refused, but for a `git commit` whose `--` pathspecs all lie in the manager's domain folders. `write`: an edit inside
// a git working tree outside the manager's domain folders is refused, both sides resolved through symlinks. A refusal
// answers `{ refuse }` and a pass `{}`; a malformed request or a failing file lookup passes.
export function createAgentGuard(deps: AgentGuardDeps): HookHandler {
  return async (session, raw) => {
    const request = guardRequestOf(raw, deps.paths);
    const isManager = deps.isManager(session.id);
    if (request.mode === 'agent' || request.mode === 'other') {
      return { background: request.mode === 'agent' && isManager };
    }
    if (!isManager || request.mode === 'malformed') {
      return {};
    }
    const domains = deps.domainFoldersOf(session.id);
    try {
      const refuse =
        request.mode === 'bash'
          ? await bashRefusal(request.command, request.cwd, domains, deps)
          : await writeRefusal(request.path, domains, deps);
      return refuse === null ? {} : { refuse };
    } catch {
      return {};
    }
  };
}

function guardRequestOf(raw: unknown, paths: Paths): GuardRequest {
  if (typeof raw !== 'object' || raw === null) {
    return { mode: 'other' };
  }
  const { mode, command, cwd, path } = raw as Record<string, unknown>;
  if (mode === 'agent') {
    return { mode };
  }
  const isBash =
    mode === 'bash' &&
    typeof command === 'string' &&
    typeof cwd === 'string' &&
    paths.isAbsolute(cwd);
  if (isBash) {
    return { mode, command, cwd };
  }
  const isWrite =
    mode === 'write' && typeof path === 'string' && paths.isAbsolute(path);
  if (isWrite) {
    return { mode, path };
  }
  return mode === 'bash' || mode === 'write'
    ? { mode: 'malformed' }
    : { mode: 'other' };
}

// The git refusal naming the line's first guarded run that is not a domain-file commit; null when there is none.
async function bashRefusal(
  command: string,
  cwd: string,
  domains: readonly string[],
  deps: AgentGuardDeps,
): Promise<string | null> {
  for (const match of matchAllCommands(command, GUARDED_COMMANDS)) {
    if (!(await isDomainFileCommit(match, cwd, domains, deps))) {
      const name = [match.pattern.program, ...match.pattern.words].join(' ');
      return GIT_REFUSAL.replace('{command}', name);
    }
  }
  return null;
}

// Whether `match` is a `git commit` naming pathspecs after `--`, every one inside a domain folder once read from the
// line's `cd` folder and its `-C` folders, else from `cwd`, and resolved through symlinks. A pathspec or folder only
// the shell can spell out, a `:` magic pathspec, or a run that points git at another repo makes it none.
async function isDomainFileCommit(
  match: CommandMatch,
  cwd: string,
  domains: readonly string[],
  deps: AgentGuardDeps,
): Promise<boolean> {
  const { paths } = deps;
  if (match.pattern.words[0] !== 'commit' || match.cdUnreadable) {
    return false;
  }
  let folder =
    match.cdFolder === null ? cwd : joinedOnto(cwd, match.cdFolder, paths);
  for (const changed of gitFolderFlags(match.words)) {
    folder = changed === null ? null : joinedOnto(folder, changed, paths);
  }
  const separator = match.words.indexOf('--');
  const pathspecs = separator === -1 ? [] : match.words.slice(separator + 1);
  if (pathspecs.length === 0) {
    return false;
  }
  const resolvedDomains = await Promise.all(
    domains.map((domain) => resolvedPathOf(domain, deps)),
  );
  for (const pathspec of pathspecs) {
    const target = pathspec.startsWith(':')
      ? null
      : joinedOnto(folder, pathspec, paths);
    if (target === null) {
      return false;
    }
    const resolved = await resolvedPathOf(target, deps);
    if (!resolvedDomains.some((domain) => paths.isInside(resolved, domain))) {
      return false;
    }
  }
  return true;
}

// The `-C` folders a git run's words name before its subcommand, in order; null for a `--git-dir`, a `--work-tree` or
// a `GIT_` variable set before the program, each of which points git at another repo.
function gitFolderFlags(words: readonly string[]): (string | null)[] {
  const program = words.findIndex((word) => /(?:^|\/)git$/.test(word));
  if (program === -1) {
    return [null];
  }
  const folders: (string | null)[] = words
    .slice(0, program)
    .some((word) => word.startsWith('GIT_'))
    ? [null]
    : [];
  let i = program + 1;
  while (i < words.length) {
    const word = words[i] ?? '';
    const isRepoFlag =
      word === '--git-dir' ||
      word === '--work-tree' ||
      word.startsWith('--git-dir=') ||
      word.startsWith('--work-tree=');
    if (word === '-C') {
      folders.push(words[i + 1] ?? null);
    } else if (isRepoFlag) {
      folders.push(null);
    } else if (!word.startsWith('-')) {
      break;
    }
    i += GIT_VALUE_FLAGS.includes(word) ? 2 : 1;
  }
  return folders;
}

// `path` read from `folder`: itself when absolute, else joined onto it; null when `folder` is null, or `path` starts
// with `~` or names a variable, which only the shell can spell out.
function joinedOnto(
  folder: string | null,
  path: string,
  paths: Paths,
): string | null {
  if (path.startsWith('~') || path.includes('$')) {
    return null;
  }
  if (paths.isAbsolute(path)) {
    return paths.normalize(path);
  }
  return folder === null ? null : paths.join(folder, path);
}

// The write refusal for an edit of `path` inside a git working tree and outside every domain folder; null otherwise.
async function writeRefusal(
  path: string,
  domains: readonly string[],
  deps: AgentGuardDeps,
): Promise<string | null> {
  const resolved = await resolvedPathOf(path, deps);
  if (!(await isInWorkTree(deps.paths.parent(resolved), deps))) {
    return null;
  }
  for (const domain of domains) {
    if (deps.paths.isInside(resolved, await resolvedPathOf(domain, deps))) {
      return null;
    }
  }
  return WRITE_REFUSAL.replace('{path}', path);
}

// Whether `folder` or a folder above it holds `.git`: a folder in a clone, a file in a worktree.
async function isInWorkTree(
  folder: string,
  deps: AgentGuardDeps,
): Promise<boolean> {
  const { files, paths } = deps;
  let current = folder;
  while ((await files.stat(paths.join(current, '.git'))) === null) {
    const parent = paths.parent(current);
    if (paths.samePath(parent, current)) {
      return false;
    }
    current = parent;
  }
  return true;
}

// `path` with every symlink resolved: the real path of its nearest existing ancestor, the file itself when it exists,
// with the missing tail joined back on.
async function resolvedPathOf(
  path: string,
  deps: AgentGuardDeps,
): Promise<string> {
  const { files, paths } = deps;
  const tail: string[] = [];
  let existing = paths.normalize(path);
  while ((await files.stat(existing)) === null) {
    const parent = paths.parent(existing);
    if (paths.samePath(parent, existing)) {
      return paths.normalize(path);
    }
    tail.unshift(paths.base(existing));
    existing = parent;
  }
  return paths.join(await files.realPath(existing), ...tail);
}
