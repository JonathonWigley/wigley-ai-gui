import type { Files } from '../../../contracts/files';
import type {
  Git,
  GitAuthoredCommit,
  GitRefCommit,
} from '../../../contracts/git';
import type { SessionCommit } from '../contract';
import { isFolderGone } from './check-runs';
import { type CommitPlace, lookUpCommit } from './commit-lookup';
import type { OwnCommit, UnresolvedSha } from './own-commits';

export interface PushStateDeps {
  git: Pick<Git, 'commitsOnRefs' | 'authoredCommit' | 'topLevel' | 'hasRemote'>;
  files: Pick<Files, 'stat'>;
}

interface JudgedCommit extends GitAuthoredCommit, CommitPlace {
  branch: string | null;
}

type Verdict = Pick<SessionCommit, 'state' | 'latestSha'>;

const DAY_SECONDS = 24 * 60 * 60;

// The `fixup! ` and `squash! ` prefixes an autosquash folds away.
const FOLD_PREFIXES = /^(?:(?:fixup|squash)! )+/;

// The session's `recorded` commits, then its `unresolved` shas, then the
// `named` ones not among those by sha or latest sha, each judged; one recorded
// as pushed is not judged again. A commit is pushed when a remote holds it.
// Otherwise the newest of its copies on refs (same author, author date and
// subject, as a rebase or cherry-pick keeps), itself included, decides, an
// unpushed one over a pushed one of the same second. With no copy, its
// rewordings (same author and author date) count, pushed when all of them are,
// and failing those, the newest later commit with its author and subject, a
// fixup's or squash's prefixes aside. A named sha is looked up in the clones of
// `roots` and of `recorded`. One no clone holds is `unknown`, but for a run of
// digits, which may be a count; one only a clone with no remote holds is left
// out. Each clone's refs are read once. Rejects when git does, but for a clone
// no longer on disk, whose commits are `lost`.
export async function judgedCommits(
  { git, files }: PushStateDeps,
  recorded: readonly OwnCommit[],
  unresolved: readonly UnresolvedSha[],
  named: readonly string[],
  roots: readonly CommitPlace[],
): Promise<SessionCommit[]> {
  const folderOf = async ({
    root,
    mainClone,
  }: CommitPlace): Promise<string | null> => {
    if (!(await isFolderGone(files, root))) {
      return root;
    }
    return mainClone !== null && !(await isFolderGone(files, mainClone))
      ? mainClone
      : null;
  };

  const isAmong = (
    commits: readonly Pick<SessionCommit, 'sha' | 'latestSha'>[],
    prefix: string,
  ): boolean =>
    commits.some(
      ({ sha, latestSha }) =>
        sha.startsWith(prefix) || latestSha.startsWith(prefix),
    );

  const recordedShas = recorded.map(({ sha, pushedAs }) => ({
    sha,
    latestSha: pushedAs ?? sha,
  }));
  const found: (JudgedCommit | SessionCommit)[] = [];
  for (const sha of named) {
    const prefix = sha.toLowerCase();
    if (isAmong(recordedShas, prefix)) {
      continue;
    }
    const held = await lookUpCommit(git, [...roots, ...recorded], sha);
    if (held === null) {
      if (!/^\d+$/.test(sha)) {
        found.push(unknownCommit(sha, null));
      }
    } else if (held !== 'noRemote') {
      const { commit, dir, mainClone } = held;
      found.push({ ...commit, root: dir, mainClone, branch: null });
    }
  }

  const unjudged = [
    ...recorded.filter(({ pushedAs }) => pushedAs === undefined),
    ...found.filter((each): each is JudgedCommit => !('state' in each)),
  ];
  const clones = Map.groupBy(
    unjudged,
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

  const judged = (commit: JudgedCommit): SessionCommit => {
    const { sha, subject, branch, root, mainClone } = commit;
    const verdict = verdictOf(commit, refs.get(mainClone ?? root) ?? []);
    return { sha, subject, branch, repo: root, ...verdict };
  };

  const commits: SessionCommit[] = recorded.map((commit) => {
    const { sha, subject, branch, root, pushedAs } = commit;
    return pushedAs === undefined
      ? judged(commit)
      : {
          sha,
          latestSha: pushedAs,
          subject,
          branch,
          repo: root,
          state: 'pushed',
        };
  });
  commits.push(
    ...unresolved.map(({ sha, branch }) => unknownCommit(sha, branch)),
  );
  for (const each of found) {
    const commit = 'state' in each ? each : judged(each);
    if (!isAmong(commits, commit.sha)) {
      commits.push(commit);
    }
  }
  return commits;
}

function unknownCommit(sha: string, branch: string | null): SessionCommit {
  return {
    sha,
    latestSha: sha,
    subject: null,
    branch,
    repo: null,
    state: 'unknown',
  };
}

function verdictOf(
  commit: JudgedCommit,
  onRefs: readonly GitRefCommit[],
): Verdict {
  const { sha, author, authoredAt, committedAt, subject } = commit;
  if (onRefs.some((other) => other.sha === sha && other.pushed)) {
    return { state: 'pushed', latestSha: sha };
  }
  const byAuthor = onRefs.filter((other) => other.author === author);
  const sameAuthorDate = byAuthor.filter(
    (other) => other.authoredAt === authoredAt,
  );
  const copies = sameAuthorDate.filter((other) => other.subject === subject);
  if (copies.length > 0) {
    return verdictAs(newestOf(copies));
  }
  if (sameAuthorDate.length > 0) {
    // An amend reworded it, so which one is its own cannot be told.
    const unpushed = sameAuthorDate.filter(({ pushed }) => !pushed);
    return verdictAs(newestOf(unpushed.length > 0 ? unpushed : sameAuthorDate));
  }
  const foldedInto = subject.replace(FOLD_PREFIXES, '');
  const madeAgain = byAuthor.filter(
    (other) =>
      (other.subject === subject || other.subject === foldedInto) &&
      other.committedAt >= committedAt,
  );
  return madeAgain.length > 0
    ? verdictAs(newestOf(madeAgain))
    : { state: 'lost', latestSha: sha };
}

function verdictAs({ sha, pushed }: GitRefCommit): Verdict {
  return { state: pushed ? 'pushed' : 'unpushed', latestSha: sha };
}

// The one committed last, an unpushed one of those of the same second.
function newestOf(commits: readonly GitRefCommit[]): GitRefCommit {
  return commits.reduce((newest, each) => {
    const isLater = each.committedAt > newest.committedAt;
    const isUnpushedTie =
      each.committedAt === newest.committedAt && !each.pushed;
    return isLater || isUnpushedTie ? each : newest;
  });
}
