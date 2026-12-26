import type { CommandPattern } from '../../../contracts/contributions';
import type { Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';
import {
  type CommandMatch,
  matchAllCommands,
  runsInBackground,
  withoutRedirections,
} from '../../../shared/command-match';
import type { HookHandler } from '../../sessions/contract';

// The hook the `auri` plugin's agent-guard script asks before a main agent's Agent, Monitor and background Bash call,
// its Bash call holding a lone `&` or naming git, `wigley-push`, transport or a lookup program, its file edit, and its
// Read, Grep, Glob, WebSearch and WebFetch call (a lookup).
export const AGENT_GUARD_HOOK = 'managers.agentGuard';

export interface AgentGuardDeps {
  // Whether the row is a real manager; a demo manager is not.
  isManager(rowId: string): boolean;
  // The folders of the manager's domains; `[]` for a manager with no domain, null before the first ledger scan has run.
  domainFoldersOf(rowId: string): readonly string[] | null;
  files: Pick<Files, 'stat' | 'realPath'>;
  paths: Paths;
  // The folder a leading `~` names.
  homeDir: string;
  // How many lookups a manager's turn makes before the nudge; 0 sends none. Read at each lookup.
  lookupNudgeAfter(): number;
}

export interface AgentGuard {
  handler: HookHandler;
  // A new turn of the row: its lookup count starts at 0 and its nudge can fire again.
  turnStarted(rowId: string): void;
  forget(rowId: string): void;
}

export const OWN_RUN_REFUSAL =
  'A manager runs no subagent, watch or background command, so this call is refused. Give the job to the worker that owns it, or to a new one when none does (`manager-reference/routing.md`).';

// `{command}` is the refused program and its subcommand, as `git push`.
export const GIT_REFUSAL =
  'A manager does no repo work, so `{command}` is refused here. Hand the change to a worker: a new one on the `worker` route, or a running worker that passes the amend test (`manager-reference/routing.md`). When the user approved a push, forward that approval to the worker (`manager-reference/approvals.md`), and the worker runs it and resolves any conflict itself.';

// `{path}` is the edited file as the call named it.
export const WRITE_REFUSAL =
  "A manager does no repo work, so this edit of {path} is refused: it lies in a git working tree outside your domains' folders. Hand the change to a worker: a new one on the `worker` route, or a running worker that passes the amend test (`manager-reference/routing.md`), a one-line docs or follow-ups fix included.";

// `{count}` is the turn's lookups so far.
export const LOOKUP_NUDGE =
  'Lookup {count} this turn. A question that takes more than a lookup or two goes to the worker that owns its item, or to a new one when none does, rather than read further yourself: inline reads fill the context you route with. This reminder comes once per turn.';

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

// The `commit` flags that take the next word as their value, unless joined to it by `=`.
const COMMIT_VALUE_FLAGS = [
  '--message',
  '--file',
  '--author',
  '--date',
  '--cleanup',
  '--fixup',
  '--squash',
  '--trailer',
  '--template',
  '--reuse-message',
  '--reedit-message',
];

// The short `commit` flags that take a value: the rest of their cluster, else the next word.
const COMMIT_SHORT_VALUE_FLAGS = ['m', 'F', 'C', 'c', 't'];

// The `commit` flags that stage more than the named pathspecs or rewrite the last commit.
const COMMIT_WIDENING_FLAGS = [
  '--include',
  '--interactive',
  '--patch',
  '--amend',
  '--pathspec-from-file',
];

const COMMIT_SHORT_WIDENING_FLAGS = ['i', 'p'];

// The short `commit` flags whose value is optional and only ever the rest of their cluster: `-S<keyid>`, `-u<mode>`.
const COMMIT_SHORT_JOINED_VALUE_FLAGS = ['S', 'u'];

// hook.py's GUARDED_WORDS pre-filter must hold each program here and in LOOKUP_COMMANDS, or the app never hears the
// call.
export const GUARDED_COMMANDS: readonly CommandPattern[] = [
  ...GUARDED_GIT_SUBCOMMANDS.map((subcommand) => ({
    program: 'git',
    words: [subcommand],
    valueFlags: GIT_VALUE_FLAGS,
  })),
  { program: 'wigley-push', words: [] },
  { program: 'transport', words: [] },
];

// The programs whose run makes a Bash call a lookup.
export const LOOKUP_COMMANDS: readonly CommandPattern[] = [
  ...[
    'cat',
    'head',
    'tail',
    'sed',
    'grep',
    'rg',
    'find',
    'ls',
    'wc',
    'jq',
    'transcript-recall',
    'transcript-search',
  ].map((program) => ({ program, words: [] })),
  ...['log', 'show', 'diff', 'grep', 'blame'].map((subcommand) => ({
    program: 'git',
    words: [subcommand],
    valueFlags: GIT_VALUE_FLAGS,
  })),
  ...[
    { program: 'research', subcommands: ['search', 'show', 'cards'] },
    { program: 'decision', subcommands: ['show', 'search', 'history'] },
    { program: 'intake', subcommands: ['show', 'history', 'due'] },
  ].flatMap(({ program, subcommands }) =>
    subcommands.map((subcommand) => ({ program, words: [subcommand] })),
  ),
];

type GuardRequest =
  | { mode: 'own-run' }
  | { mode: 'lookup' }
  | { mode: 'bash'; command: string; cwd: string }
  | { mode: 'write'; path: string }
  | { mode: 'malformed' };

// Answers the agent guard. Only a real manager's main agent is guarded; every other session's call runs as asked.
// `own-run`: an Agent, Monitor or background Bash call is refused, so nothing of a manager's runs between messages; a
// `bash` line that leaves a command running with `&` is refused the same way. `bash`: a git run that writes history or
// moves a branch, `wigley-push` and transport are refused, but for a `git commit` whose `--` pathspecs all lie in the
// manager's domain folders. `write`: an edit inside a git working tree outside the manager's domain folders is refused,
// both sides resolved through symlinks. A refusal answers `{ refuse }` and a pass `{}`; a malformed request or a failing file lookup passes, and so do every commit and
// edit before the first ledger scan has run. `lookup` (a Read, Grep, Glob, WebSearch or WebFetch call), and a `bash`
// line that runs a lookup program and is not refused, count one lookup of the row's turn, but not when the refusal
// check failed; the first lookup past `lookupNudgeAfter` answers `{ nudge }`, once per turn.
export function createAgentGuard(deps: AgentGuardDeps): AgentGuard {
  const lookups = new Map<string, { count: number; nudged: boolean }>();

  const countedLookup = (rowId: string): Record<string, unknown> => {
    const record = lookups.get(rowId) ?? { count: 0, nudged: false };
    lookups.set(rowId, record);
    record.count += 1;
    const limit = deps.lookupNudgeAfter();
    const isPastLimit = !record.nudged && limit > 0 && record.count > limit;
    if (!isPastLimit) {
      return {};
    }
    record.nudged = true;
    return { nudge: LOOKUP_NUDGE.replace('{count}', String(record.count)) };
  };

  const handler: HookHandler = async (session, raw) => {
    const request = guardRequestOf(raw, deps.paths);
    const isManager = deps.isManager(session.id);
    if (request.mode === 'lookup') {
      return isManager ? countedLookup(session.id) : {};
    }
    if (!isManager || request.mode === 'malformed') {
      return {};
    }
    const isOwnRun =
      request.mode === 'own-run' ||
      (request.mode === 'bash' && runsInBackground(request.command));
    if (isOwnRun) {
      return { refuse: OWN_RUN_REFUSAL };
    }
    const domains = deps.domainFoldersOf(session.id);
    let refuse: string | null;
    try {
      refuse =
        request.mode === 'bash'
          ? await bashRefusal(request.command, request.cwd, domains, deps)
          : await writeRefusal(request.path, domains, deps);
    } catch {
      return {};
    }
    if (refuse !== null) {
      return { refuse };
    }
    const isCountedLookup =
      request.mode === 'bash' &&
      matchAllCommands(request.command, LOOKUP_COMMANDS).length > 0;
    return isCountedLookup ? countedLookup(session.id) : {};
  };

  return {
    handler,
    turnStarted: (rowId) => {
      lookups.delete(rowId);
    },
    forget: (rowId) => {
      lookups.delete(rowId);
    },
  };
}

function guardRequestOf(raw: unknown, paths: Paths): GuardRequest {
  if (typeof raw !== 'object' || raw === null) {
    return { mode: 'malformed' };
  }
  const { mode, command, cwd, path } = raw as Record<string, unknown>;
  if (mode === 'own-run' || mode === 'lookup') {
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
  return { mode: 'malformed' };
}

// The git refusal naming the line's first guarded run that is not a domain-file commit, every commit counting as one
// while `domains` is null; null when there is none.
async function bashRefusal(
  command: string,
  cwd: string,
  domains: readonly string[] | null,
  deps: AgentGuardDeps,
): Promise<string | null> {
  for (const match of matchAllCommands(command, GUARDED_COMMANDS)) {
    const isCommit = match.pattern.words[0] === 'commit';
    const isExempt =
      isCommit &&
      (domains === null ||
        (await isDomainFileCommit(match, cwd, domains, deps)));
    if (!isExempt) {
      const name = [match.pattern.program, ...match.pattern.words].join(' ');
      return GIT_REFUSAL.replace('{command}', name);
    }
  }
  return null;
}

// Whether `match`, a `git commit`, commits only pathspecs named after `--`, every one inside a domain folder once read
// from the line's `cd` folder and its `-C` folders, else from `cwd`, and resolved through symlinks. A pathspec or
// folder only the shell can spell out, a `:` magic pathspec, a run that points git at another repo, or a commit that
// stages more than its pathspecs or rewrites the last commit (`commitPathspecs`) makes it none.
async function isDomainFileCommit(
  match: CommandMatch,
  cwd: string,
  domains: readonly string[],
  deps: AgentGuardDeps,
): Promise<boolean> {
  const { paths } = deps;
  const run = gitRunOf(withoutRedirections(match.words));
  const pathspecs = run === null ? null : commitPathspecs(run.args);
  const isUnreadable =
    match.cdUnreadable || run === null || run.pointsElsewhere;
  if (isUnreadable || pathspecs === null) {
    return false;
  }
  let folder =
    match.cdFolder === null ? cwd : joinedOnto(cwd, match.cdFolder, deps);
  for (const changed of run.folders) {
    folder = joinedOnto(folder, changed, deps);
  }
  const resolvedDomains = await Promise.all(
    domains.map((domain) => resolvedPathOf(domain, deps)),
  );
  for (const pathspec of pathspecs) {
    const target = pathspec.startsWith(':')
      ? null
      : joinedOnto(folder, pathspec, deps);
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

// A git run's `-C` folders before its subcommand, in order, whether a `--git-dir`, a `--work-tree` or a `GIT_` variable
// set before the program points it at another repo, and the words after its subcommand. Null when the words name no
// git subcommand.
function gitRunOf(
  words: readonly string[],
): { folders: string[]; pointsElsewhere: boolean; args: string[] } | null {
  const program = words.findIndex((word) => /(?:^|\/)git$/.test(word));
  if (program === -1) {
    return null;
  }
  const folders: string[] = [];
  let pointsElsewhere = words
    .slice(0, program)
    .some((word) => word.startsWith('GIT_'));
  let i = program + 1;
  while (i < words.length) {
    const word = words[i] ?? '';
    const isRepoFlag =
      word === '--git-dir' ||
      word === '--work-tree' ||
      word.startsWith('--git-dir=') ||
      word.startsWith('--work-tree=');
    if (word === '-C') {
      folders.push(words[i + 1] ?? '');
    } else if (isRepoFlag) {
      pointsElsewhere = true;
    } else if (!word.startsWith('-')) {
      return { folders, pointsElsewhere, args: words.slice(i + 1) };
    }
    i += GIT_VALUE_FLAGS.includes(word) ? 2 : 1;
  }
  return null;
}

// The pathspecs a `git commit` names after `--`, read from the words after `commit`; null when it names none, a word
// before `--` is neither a flag nor a flag's value, or a widening flag stages more than those pathspecs or rewrites the
// last commit.
function commitPathspecs(args: readonly string[]): string[] | null {
  let i = 0;
  while (i < args.length && args[i] !== '--') {
    const length = commitFlagLength(args[i] ?? '');
    if (length === null) {
      return null;
    }
    i += length;
  }
  const pathspecs = args.slice(i + 1);
  return pathspecs.length === 0 ? null : pathspecs;
}

// How many words a `commit` flag takes, its value included; null for a word that is no flag and for a widening flag,
// a short one anywhere in a cluster included.
function commitFlagLength(word: string): number | null {
  if (word.startsWith('--')) {
    const name = word.split('=')[0] ?? word;
    // git takes any unambiguous prefix of a long flag, as `--amen` for `--amend`.
    const isWidening = COMMIT_WIDENING_FLAGS.some((flag) =>
      flag.startsWith(name),
    );
    if (isWidening) {
      return null;
    }
    const takesNextWord =
      COMMIT_VALUE_FLAGS.includes(name) && !word.includes('=');
    return takesNextWord ? 2 : 1;
  }
  if (!word.startsWith('-') || word === '-') {
    return null;
  }
  for (let i = 1; i < word.length; i += 1) {
    const flag = word[i] ?? '';
    if (COMMIT_SHORT_WIDENING_FLAGS.includes(flag)) {
      return null;
    }
    if (COMMIT_SHORT_VALUE_FLAGS.includes(flag)) {
      return i === word.length - 1 ? 2 : 1;
    }
    if (COMMIT_SHORT_JOINED_VALUE_FLAGS.includes(flag)) {
      return 1;
    }
  }
  return 1;
}

// `path` read from `folder`, a leading `~` or `~/` read as the home folder: itself when absolute, else joined onto it;
// null when `folder` is null, or `path` starts with `~user` or names a variable, which only the shell can spell out.
function joinedOnto(
  folder: string | null,
  path: string,
  deps: AgentGuardDeps,
): string | null {
  const { paths } = deps;
  const expanded = paths.expandTilde(path, deps.homeDir);
  if (expanded.startsWith('~') || expanded.includes('$')) {
    return null;
  }
  if (paths.isAbsolute(expanded)) {
    return paths.normalize(expanded);
  }
  return folder === null ? null : paths.join(folder, expanded);
}

// The write refusal for an edit of `path` inside a git working tree and outside every domain folder; null otherwise,
// and while `domains` is null.
async function writeRefusal(
  path: string,
  domains: readonly string[] | null,
  deps: AgentGuardDeps,
): Promise<string | null> {
  if (domains === null) {
    return null;
  }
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
