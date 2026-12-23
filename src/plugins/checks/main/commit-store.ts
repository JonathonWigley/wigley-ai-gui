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
  // The sha it once reached a remote as, itself or a copy, whatever became of
  // it since.
  pushedAs?: string;
}

// A printed sha no known clone held, with the branch its line named.
export interface UnresolvedSha {
  sha: string;
  branch: string | null;
  at: number;
}

// `unresolved`: `id` is a printed sha no known clone holds, until `dropped`.
// `call`: `id` is the tool-use id of a commit-making call whose commits are
// dealt with. `unread`: `id` is the tool-use id of a call whose commits are not
// known, `sentence` saying why, until `dropped`.
interface Note {
  kind: 'unresolved' | 'call' | 'unread';
  row: string;
  id: string;
  at: number;
  branch?: string | null;
  sentence?: string;
  dropped?: true;
}

// When the record first started; never expired.
interface Started {
  kind: 'started';
  at: number;
}

// A commit's sha and the sha it was pushed as.
export interface PushedAs {
  sha: string;
  latestSha: string;
}

type SavedLine = OwnCommit | Note | Started;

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
  // Null when the file could not be loaded.
  startedAt(): number | null;
  commitsOf(row: string): OwnCommit[];
  unresolvedOf(row: string): UnresolvedSha[];
  isDealtWith(row: string, toolUseId: string): boolean;
  // The sentences of the row's calls not dealt with.
  unreadOf(row: string): string[];
  // Does nothing for a commit the row already has.
  keep(commit: OwnCommit): void;
  keepUnresolved(
    row: string,
    sha: string,
    branch: string | null,
    at: number,
  ): void;
  // The sha is unresolved no longer, for good.
  dropUnresolved(row: string, sha: string): void;
  // The last sentence for a call wins.
  keepUnread(
    row: string,
    toolUseId: string,
    sentence: string,
    at: number,
  ): void;
  // Drops the call's sentence, for good.
  markDealtWith(row: string, toolUseId: string, at: number): void;
  markPushed(row: string, pushed: readonly PushedAs[]): void;
  // Waits for every file write.
  settled(): Promise<void>;
}

const FILE = 'commits.jsonl';
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

// The sessions' commits, one JSON line each in `commits.jsonl`, with the
// printed shas no clone holds, the calls dealt with and the unread sentences,
// each kept 30 days, and the time the record started, kept for good. The last
// line for one of these wins; a load rewrites the file without the others.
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
        } else if (value.at >= oldest || isStarted(value)) {
          saved.set(keyOf(value), value);
        }
      }
      if (unreadable > 0) {
        log(`${String(unreadable)} saved commit lines dropped as unreadable`);
      }
      const started: Started = { kind: 'started', at: deps.now() };
      if (!saved.has(keyOf(started))) {
        saved.set(keyOf(started), started);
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
        log(`${nameOf(line)} not saved: ${errorText(error)}`);
      });
  };
  const saveNew = (line: SavedLine): void => {
    if (!saved.has(keyOf(line))) {
      save(line);
    }
  };
  const allCommits = (): OwnCommit[] =>
    [...saved.values()].filter((line): line is OwnCommit => !('kind' in line));
  const notesOf = (row: string, kind: Note['kind']): Note[] =>
    [...saved.values()].filter(
      (line): line is Note =>
        'kind' in line &&
        line.kind === kind &&
        line.row === row &&
        line.dropped !== true,
    );
  const drop = (row: string, kind: Note['kind'], id: string): void => {
    for (const note of notesOf(row, kind)) {
      if (note.id === id) {
        save({ ...note, dropped: true });
      }
    }
  };

  return {
    loaded,
    isLoadFailed: () => isLoadFailed,
    startedAt() {
      const line = saved.get(keyOf({ kind: 'started', at: 0 }));
      return isLoadFailed || line === undefined ? null : line.at;
    },
    commitsOf: (row) => allCommits().filter((commit) => commit.row === row),
    unresolvedOf: (row) =>
      notesOf(row, 'unresolved').map(({ id, branch = null, at }) => ({
        sha: id,
        branch,
        at,
      })),
    isDealtWith: (row, id) =>
      saved.has(keyOf({ kind: 'call', row, id, at: 0 })),
    keep: saveNew,
    keepUnresolved: (row, id, branch, at) =>
      saveNew({ kind: 'unresolved', row, id, branch, at }),
    dropUnresolved: (row, sha) => drop(row, 'unresolved', sha),
    unreadOf: (row) =>
      notesOf(row, 'unread').flatMap(({ sentence }) => sentence ?? []),
    keepUnread(row, id, sentence, at) {
      const isSaved = notesOf(row, 'unread').some(
        (note) => note.id === id && note.sentence === sentence,
      );
      if (!isSaved) {
        save({ kind: 'unread', row, id, sentence, at });
      }
    },
    markDealtWith(row, id, at) {
      drop(row, 'unread', id);
      saveNew({ kind: 'call', row, id, at });
    },
    markPushed(row, pushed) {
      for (const commit of allCommits()) {
        const found = pushed.find(({ sha }) => sha === commit.sha);
        const isNewlyPushed =
          commit.row === row &&
          commit.pushedAs === undefined &&
          found !== undefined;
        if (isNewlyPushed) {
          save({ ...commit, pushedAs: found.latestSha });
        }
      }
    },
    settled: () => writes,
  };
}

function isStarted(line: SavedLine): line is Started {
  return 'kind' in line && line.kind === 'started';
}

function keyOf(line: SavedLine): string {
  if (isStarted(line)) {
    return line.kind;
  }
  return 'kind' in line
    ? `${line.kind}\n${line.row}\n${line.id}`
    : `commit\n${line.row}\n${line.sha}`;
}

// How a log names the line.
function nameOf(line: SavedLine): string {
  if (isStarted(line)) {
    return 'the record’s start';
  }
  return 'kind' in line
    ? `${line.row}: ${line.kind} ${line.id}`
    : `${line.row}: commit ${line.sha}`;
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
  if (value.kind === 'started') {
    return typeof value.at === 'number' ? (value as unknown as Started) : null;
  }
  const isNoteKind =
    value.kind === 'unresolved' ||
    value.kind === 'call' ||
    (value.kind === 'unread' && typeof value.sentence === 'string');
  const isWhole =
    'kind' in value
      ? isNoteKind &&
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
