import type { Git } from '../../../contracts/git';
import { errorText } from '../../../shared/error-text';
import type {
  TourLinesRequest,
  TourStatus,
  TourStatusRequest,
} from '../contract';

// Where the tour's local `branch` stands against its stamped `commit`, with
// the diff's size from `base` to `commit`. Never rejects: a git failure reads
// `unreachable` with its reason.
export async function tourStatus(
  git: Git,
  request: TourStatusRequest,
): Promise<TourStatus> {
  const { repo, branch, base, commit } = request;
  const cannotRead = unreachable(`git cannot read ${repo}`);
  try {
    const commitSha = await git.resolveCommit(repo, commit);
    if (commitSha === null) {
      return unreachable(`commit ${commit} is not in ${repo}`);
    }
    const baseSha = await git.resolveCommit(repo, base);
    if (baseSha === null) {
      return unreachable(`base ${base} is not in ${repo}`);
    }
    const tipSha = await git.resolveCommit(repo, `refs/heads/${branch}`);
    if (tipSha === null) {
      const size = await git.diffStat(repo, baseSha, commitSha);
      return size === null ? cannotRead : { state: 'no-branch', size };
    }
    const [size, commitsPast] = await Promise.all([
      git.diffStat(repo, baseSha, commitSha),
      git.countCommits(repo, commitSha, tipSha),
    ]);
    if (size === null || commitsPast === null) {
      return cannotRead;
    }
    return commitsPast === 0
      ? { state: 'current', size }
      : { state: 'behind', commitsPast, size };
  } catch (error) {
    return unreachable(`git cannot read ${repo}: ${errorText(error)}`);
  }
}

// Lines `start` to `end` (1-based, inclusive) of `path` at `commit`, cut to
// the file's last line; null when `commit` or the file is not there or git
// fails. Never rejects.
export async function tourLines(
  git: Git,
  request: TourLinesRequest,
): Promise<string[] | null> {
  const { repo, commit, path, start, end } = request;
  try {
    const sha = await git.resolveCommit(repo, commit);
    if (sha === null) {
      return null;
    }
    const text = await git.fileAt(repo, sha, path);
    if (text === null) {
      return null;
    }
    const lines = text.split('\n');
    if (lines.at(-1) === '') {
      lines.pop();
    }
    return lines.slice(start - 1, end);
  } catch {
    return null;
  }
}

// A tour over the clone at `cloneDir`: its branch, from `HEAD~3` to `HEAD`;
// null when there is no clone, any of the three does not resolve, or git
// fails.
export async function sampleTour(
  git: Git,
  cloneDir: string | null,
): Promise<TourStatusRequest | null> {
  if (cloneDir === null) {
    return null;
  }
  try {
    const branch = await git.currentBranch(cloneDir);
    const base = await git.resolveCommit(cloneDir, 'HEAD~3');
    const commit = await git.resolveCommit(cloneDir, 'HEAD');
    if (branch === null || base === null || commit === null) {
      return null;
    }
    return { repo: cloneDir, branch, base, commit };
  } catch {
    return null;
  }
}

function unreachable(reason: string): TourStatus {
  return { state: 'unreachable', reason };
}
