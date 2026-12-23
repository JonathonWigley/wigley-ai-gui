import type { Git, GitAuthoredCommit } from '../../../contracts/git';
import type { SessionRoot } from './check-runs';

export type CommitPlace = Pick<SessionRoot, 'root' | 'mainClone'>;

// The commit a sha names, with the place that held it and `dir`, a folder of
// that place's clone that is there; `noRemote` when only clones with no remote
// hold it; null when no place does.
export type CommitLookup =
  | (CommitPlace & { commit: GitAuthoredCommit; dir: string })
  | 'noRemote'
  | null;

// Looks `sha`, full or short, up in the `places`' clones in turn, a place whose
// checkout is gone through its main clone.
export async function lookUpCommit(
  git: Pick<Git, 'topLevel' | 'authoredCommit' | 'hasRemote'>,
  places: readonly CommitPlace[],
  sha: string,
): Promise<CommitLookup> {
  const tried = new Set<string>();
  let isInCloneWithNoRemote = false;
  for (const { root, mainClone } of places) {
    const dir =
      (await git.topLevel(root)) ??
      (mainClone === null ? null : await git.topLevel(mainClone));
    if (dir === null || tried.has(dir)) {
      continue;
    }
    tried.add(dir);
    const commit = await git.authoredCommit(dir, sha);
    if (commit === null) {
      continue;
    }
    if (await git.hasRemote(dir)) {
      return { commit, dir, root, mainClone };
    }
    isInCloneWithNoRemote = true;
  }
  return isInCloneWithNoRemote ? 'noRemote' : null;
}
