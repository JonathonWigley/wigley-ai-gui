import type { Files } from '../../../contracts/files';
import type {
  Git,
  GitAuthoredCommit,
  GitRefCommit,
} from '../../../contracts/git';
import type { UnpushedCommit } from '../contract';
import { isFolderGone, type SessionRoot } from './check-runs';
import type { OwnCommit } from './own-commits';

export interface PushStateDeps {
  git: Pick<Git, 'commitsOnRefs' | 'authoredCommit'>;
  files: Pick<Files, 'stat'>;
}

type Place = Pick<SessionRoot, 'root' | 'mainClone'>;

interface JudgedCommit extends GitAuthoredCommit, Place {
  branch: string | null;
}

const DAY_SECONDS = 24 * 60 * 60;

// The commits no remote holds, of the session's `recorded` commits and the
// `named` shas, each once, recorded first. A commit counts as pushed when a
// remote holds it or a copy of it (same author and author date, as a rebase,
// cherry-pick or amend keeps), or, once no ref holds it, a later commit with
// its author and subject. A named sha is looked up in the clones of `roots` and
// of `recorded`. Each clone's refs are read once. Rejects when git does, but
// for a clone no longer on disk, whose commits are `lost`.
export async function unpushedCommits(
  { git, files }: PushStateDeps,
  recorded: readonly OwnCommit[],
  named: readonly string[],
  roots: readonly Place[],
): Promise<UnpushedCommit[]> {
  const folderOf = async ({
    root,
    mainClone,
  }: Place): Promise<string | null> => {
    if (!(await isFolderGone(files, root))) {
      return root;
    }
    return mainClone !== null && !(await isFolderGone(files, mainClone))
      ? mainClone
      : null;
  };

  const resolve = async (sha: string): Promise<JudgedCommit | null> => {
    const tried = new Set<string>();
    for (const place of [...roots, ...recorded]) {
      const folder = await folderOf(place);
      if (folder === null || tried.has(folder)) {
        continue;
      }
      tried.add(folder);
      const commit = await git.authoredCommit(folder, sha);
      if (commit !== null) {
        const { root, mainClone } = place;
        return { ...commit, root, mainClone, branch: null };
      }
    }
    return null;
  };

  const judged: (JudgedCommit | UnpushedCommit)[] = [...recorded];
  for (const sha of named) {
    const prefix = sha.toLowerCase();
    if (recorded.some((commit) => commit.sha.startsWith(prefix))) {
      continue;
    }
    const commit = await resolve(sha);
    if (commit !== null) {
      judged.push(commit);
    } else if (!/^\d+$/.test(sha)) {
      judged.push({ sha, subject: null, branch: null, reason: 'unknown' });
    }
  }

  const clones = Map.groupBy(
    judged.filter((each): each is JudgedCommit => !('reason' in each)),
    ({ root, mainClone }) => mainClone ?? root,
  );
  const refs = new Map<string, GitRefCommit[]>();
  for (const [clone, commits] of clones) {
    for (const commit of commits) {
      const folder = await folderOf(commit);
      if (folder !== null) {
        const since = Math.min(...commits.map(({ authoredAt }) => authoredAt));
        refs.set(
          clone,
          await git.commitsOnRefs(folder, since - DAY_SECONDS),
        );
        break;
      }
    }
  }

  const unpushed = new Map<string, UnpushedCommit>();
  for (const each of judged) {
    const verdict =
      'reason' in each
        ? each
        : verdictOf(each, refs.get(each.mainClone ?? each.root) ?? []);
    if (verdict !== null && !unpushed.has(verdict.sha)) {
      unpushed.set(verdict.sha, verdict);
    }
  }
  return [...unpushed.values()];
}

// Null when `commit` reached a remote.
function verdictOf(
  commit: JudgedCommit,
  onRefs: readonly GitRefCommit[],
): UnpushedCommit | null {
  const own = onRefs.find(({ sha }) => sha === commit.sha);
  if (own?.pushed === true) {
    return null;
  }
  const sameAuthorDate = onRefs.filter(
    (other) =>
      other.sha !== commit.sha &&
      other.author === commit.author &&
      other.authoredAt === commit.authoredAt,
  );
  const sameSubject = sameAuthorDate.filter(
    ({ subject }) => subject === commit.subject,
  );
  const isCopyPushed = sameSubject.some(({ pushed }) => pushed);
  // An amend reworded it, so which copy is its own cannot be told.
  const isEveryRewordedCopyPushed =
    sameSubject.length === 0 &&
    sameAuthorDate.length > 0 &&
    sameAuthorDate.every(({ pushed }) => pushed);
  if (isCopyPushed || isEveryRewordedCopyPushed) {
    return null;
  }
  const { sha, subject, branch } = commit;
  const unpushedAs = (found: string): UnpushedCommit => ({
    sha: found,
    subject,
    branch,
    reason: 'unpushed',
  });
  const copies = (
    sameSubject.length > 0 ? sameSubject : sameAuthorDate
  ).filter(({ pushed }) => !pushed);
  if (copies.length > 0) {
    return unpushedAs(newestOf(copies).sha);
  }
  if (own !== undefined) {
    return unpushedAs(sha);
  }
  const madeAgain = onRefs.filter(
    (other) =>
      other.author === commit.author &&
      other.subject === commit.subject &&
      other.committedAt >= commit.committedAt,
  );
  if (madeAgain.some(({ pushed }) => pushed)) {
    return null;
  }
  return madeAgain.length > 0
    ? unpushedAs(newestOf(madeAgain).sha)
    : { sha, subject, branch, reason: 'lost' };
}

function newestOf(commits: readonly GitRefCommit[]): GitRefCommit {
  return commits.reduce((newest, each) =>
    each.committedAt > newest.committedAt ? each : newest,
  );
}
