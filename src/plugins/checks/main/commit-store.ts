import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { isJsonObject } from '../../../shared/json';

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
  // It once reached a remote, whatever became of it since.
  pushed?: true;
}

// `unresolved`: `id` is a printed sha no known clone holds. `call`: `id` is the
// tool-use id of a commit-making call whose commits are dealt with.
interface Note {
  kind: 'unresolved' | 'call';
  row: string;
  id: string;
  at: number;
}

type SavedLine = OwnCommit | Note;

export interface CommitStoreDeps {
  data: Pick<Files, 'read' | 'append' | 'write'>;
  now(): number;
  log: PluginLog;
}

// Every other member is read or called once `loaded` resolves.
export interface CommitStore {
  // Never rejects.
  readonly loaded: Promise<void>;
  // The saved file could not be read, so commits may be missing.
  isLoadFailed(): boolean;
  commitsOf(row: string): OwnCommit[];
  unresolvedOf(row: string): string[];
  // Whether any session's commit is `sha`.
  isRecorded(sha: string): boolean;
  isDealtWith(row: string, toolUseId: string): boolean;
  // Does nothing for a commit the row already has.
  keep(commit: OwnCommit): void;
  keepUnresolved(row: string, sha: string): void;
  markDealtWith(row: string, toolUseId: string): void;
  markPushed(row: string, shas: readonly string[]): void;
  // Waits for every file write.
  settled(): Promise<void>;
}

const FILE = 'commits.jsonl';
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

// The sessions' commits, one JSON line each in `commits.jsonl`, with the
// printed shas no clone holds and the calls dealt with, each kept 30 days. The
// last line for a commit wins; a load rewrites the file without the others.
export function createCommitStore(deps: CommitStoreDeps): CommitStore {
  const { data, log } = deps;
  const saved = new Map<string, SavedLine>();
  let isLoadFailed = false;

  const load = async (): Promise<void> => {
    try {
      const text = (await readIfPresent(data, FILE)) ?? '';
      const oldest = deps.now() - KEPT_MS;
      let unreadable = 0;
      for (const line of text.split('\n').filter((each) => each !== '')) {
        const value = savedLineOf(line);
        if (value === null) {
          unreadable += 1;
        } else if (value.at >= oldest) {
          saved.set(keyOf(value), value);
        }
      }
      if (unreadable > 0) {
        log(`${String(unreadable)} saved commit lines dropped as unreadable`);
      }
      const kept = [...saved.values()].map(textOf).join('');
      if (kept !== text) {
        await data.write(FILE, kept).catch((error: unknown) => {
          log(`own commits file not rewritten: ${errorText(error)}`);
        });
      }
    } catch (error) {
      isLoadFailed = true;
      log(`own commits not loaded: ${errorText(error)}`);
    }
  };
  const loaded = load();
  let writes = loaded;

  const save = (line: SavedLine): void => {
    saved.set(keyOf(line), line);
    writes = writes
      .then(() => data.append(FILE, textOf(line)))
      .catch((error: unknown) => {
        const what =
          'kind' in line ? `${line.kind} ${line.id}` : `commit ${line.sha}`;
        log(`${line.row}: ${what} not saved: ${errorText(error)}`);
      });
  };
  const saveNew = (line: SavedLine): void => {
    if (!saved.has(keyOf(line))) {
      save(line);
    }
  };
  const allCommits = (): OwnCommit[] =>
    [...saved.values()].filter((line): line is OwnCommit => !('kind' in line));

  return {
    loaded,
    isLoadFailed: () => isLoadFailed,
    commitsOf: (row) => allCommits().filter((commit) => commit.row === row),
    unresolvedOf: (row) =>
      [...saved.values()].flatMap((line) =>
        'kind' in line && line.kind === 'unresolved' && line.row === row
          ? [line.id]
          : [],
      ),
    isRecorded: (sha) => allCommits().some((commit) => commit.sha === sha),
    isDealtWith: (row, id) =>
      saved.has(keyOf({ kind: 'call', row, id, at: 0 })),
    keep: saveNew,
    keepUnresolved: (row, id) =>
      saveNew({ kind: 'unresolved', row, id, at: deps.now() }),
    markDealtWith: (row, id) =>
      saveNew({ kind: 'call', row, id, at: deps.now() }),
    markPushed(row, shas) {
      for (const commit of allCommits()) {
        const isNewlyPushed =
          commit.row === row &&
          commit.pushed !== true &&
          shas.includes(commit.sha);
        if (isNewlyPushed) {
          save({ ...commit, pushed: true });
        }
      }
    },
    settled: () => writes,
  };
}

function keyOf(line: SavedLine): string {
  return 'kind' in line
    ? `${line.kind}\n${line.row}\n${line.id}`
    : `commit\n${line.row}\n${line.sha}`;
}

function textOf(line: SavedLine): string {
  return `${JSON.stringify(line)}\n`;
}

// What a saved line holds; null for a line that holds nothing whole.
function savedLineOf(line: string): SavedLine | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isJsonObject(value)) {
    return null;
  }
  const isWhole =
    'kind' in value
      ? (value.kind === 'unresolved' || value.kind === 'call') &&
        [value.row, value.id].every((field) => typeof field === 'string') &&
        typeof value.at === 'number'
      : [value.row, value.sha, value.author, value.subject, value.root].every(
          (field) => typeof field === 'string',
        ) &&
        [value.authoredAt, value.committedAt, value.at].every(
          (field) => typeof field === 'number',
        ) &&
        [value.mainClone, value.branch].every(
          (field) => field === null || typeof field === 'string',
        );
  return isWhole ? (value as unknown as SavedLine) : null;
}
