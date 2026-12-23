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

// The `fixup! ` and `squash! ` prefixes an autosquash folds away.
const FOLD_PREFIXES = /^(?:(?:fixup|squash)! )+/;

// `unpushed`: the commits no remote holds, of the session's `recorded` commits
// and the `named` and `unresolved` shas, each once, recorded first. `pushed`:
// the full shas of the `recorded` commits judged to have reached a remote. A
// commit is pushed when a remote holds it, or holds a copy of it (same author,
// author date and subject, as a rebase or cherry-pick keeps). While a ref holds
// the commit itself, only a copy committed no earlier counts: an older one is
// what it was amended or picked from. Once no ref holds it, any pushed copy
// counts, as do pushed rewordings (same author and author date) when all of
// them are, and a later commit with its author and subject, a fixup's or
// squash's prefixes aside. A named or unresolved sha is looked up in the clones
// of `roots` and of `recorded`. One no clone holds is `unknown`, but for a
// named run of digits, which may be a count; an unresolved one is a sha git
// printed. Each clone's refs are read once. Rejects when git does, but for a
// clone no longer on disk, whose commits are `lost`.
export async function unpushedCommits(
  { git, files }: PushStateDeps,
  recorded: readonly OwnCommit[],
  named: readonly string[],
  unresolved: readonly string[],
  roots: readonly Place[],
): Promise<{ unpushed: UnpushedCommit[]; pushed: string[] }> {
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
  for (const sha of [...named, ...unresolved]) {
    const prefix = sha.toLowerCase();
    if (recorded.some((commit) => commit.sha.startsWith(prefix))) {
      continue;
    }
    const commit = await resolve(sha);
    if (commit !== null) {
      judged.push(commit);
    } else if (unresolved.includes(sha) || !/^\d+$/.test(sha)) {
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
        refs.set(clone, await git.commitsOnRefs(folder, since - DAY_SECONDS));
        break;
      }
    }
  }

  const unpushed = new Map<string, UnpushedCommit>();
  const pushed: string[] = [];
  for (const [index, each] of judged.entries()) {
    const verdict =
      'reason' in each
        ? each
        : verdictOf(each, refs.get(each.mainClone ?? each.root) ?? []);
    const isRecorded = index < recorded.length;
    if (verdict === null) {
      if (isRecorded) {
        pushed.push(each.sha);
      }
    } else if (!unpushed.has(verdict.sha)) {
      unpushed.set(verdict.sha, verdict);
    }
  }
  return { unpushed: [...unpushed.values()], pushed };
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
  const byAuthor = onRefs.filter(
    (other) => other.sha !== commit.sha && other.author === commit.author,
  );
  return own === undefined
    ? goneVerdictOf(commit, byAuthor)
    : heldVerdictOf(commit, own, byAuthor);
}

// The verdict on a commit a ref still holds as `own`, on no remote.
function heldVerdictOf(
  commit: JudgedCommit,
  own: GitRefCommit,
  byAuthor: readonly GitRefCommit[],
): UnpushedCommit | null {
  const copies = byAuthor.filter(
    ({ authoredAt, subject }) =>
      authoredAt === commit.authoredAt && subject === commit.subject,
  );
  const isNewerCopyPushed = copies.some(
    ({ pushed, committedAt }) => pushed && committedAt >= own.committedAt,
  );
  if (isNewerCopyPushed) {
    return null;
  }
  const unpushedCopies = copies.filter(({ pushed }) => !pushed);
  return unpushedAs(
    commit,
    unpushedCopies.length > 0 ? newestOf(unpushedCopies).sha : commit.sha,
  );
}

// The verdict on a commit no ref holds.
function goneVerdictOf(
  commit: JudgedCommit,
  byAuthor: readonly GitRefCommit[],
): UnpushedCommit | null {
  const sameAuthorDate = byAuthor.filter(
    ({ authoredAt }) => authoredAt === commit.authoredAt,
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
  const copies = (sameSubject.length > 0 ? sameSubject : sameAuthorDate).filter(
    ({ pushed }) => !pushed,
  );
  if (copies.length > 0) {
    return unpushedAs(commit, newestOf(copies).sha);
  }
  const foldedInto = commit.subject.replace(FOLD_PREFIXES, '');
  const madeAgain = byAuthor.filter(
    ({ subject, committedAt }) =>
      (subject === commit.subject || subject === foldedInto) &&
      committedAt >= commit.committedAt,
  );
  if (madeAgain.some(({ pushed }) => pushed)) {
    return null;
  }
  if (madeAgain.length > 0) {
    return unpushedAs(commit, newestOf(madeAgain).sha);
  }
  const { sha, subject, branch } = commit;
  return { sha, subject, branch, reason: 'lost' };
}

// `commit` as unpushed, `sha` being the one to look for.
function unpushedAs(
  { subject, branch }: JudgedCommit,
  sha: string,
): UnpushedCommit {
  return { sha, subject, branch, reason: 'unpushed' };
}

function newestOf(commits: readonly GitRefCommit[]): GitRefCommit {
  return commits.reduce((newest, each) =>
    each.committedAt > newest.committedAt ? each : newest,
  );
}
