import type { Git, GitAuthoredCommit } from '../../../contracts/git';
import type { Paths } from '../../../contracts/paths';
import type { SessionRoot } from './check-runs';

export type CommitPlace = Pick<SessionRoot, 'root' | 'mainClone'>;

// The commit a sha names, with the place that held it and `dir`, a folder of
// that place's clone that is there; `noRemote` when only clones with no remote
// hold it; null when no place does.
export type CommitLookup =
  | (CommitPlace & { commit: GitAuthoredCommit; dir: string })
  | 'noRemote'
  | null;

// The place's checkout, or its main clone when the checkout is gone; null when
// neither is there. The checkout counts only when it is its own top folder: what
// is left of a removed worktree is in no clone, or in an outer one. The main
// clone is not tested so: a submodule's is listed as its git folder under the
// outer repo, whose top folder git answers as the submodule's checkout.
export async function cloneFolderOf(
  git: Pick<Git, 'topLevel'>,
  paths: Pick<Paths, 'samePath'>,
  { root, mainClone }: CommitPlace,
): Promise<string | null> {
  const top = await git.topLevel(root);
  if (top !== null && paths.samePath(top, root)) {
    return top;
  }
  return mainClone === null ? null : git.topLevel(mainClone);
}

// Looks `sha`, full or short, up in the `places`' clones in turn, a place whose
// checkout is gone through its main clone.
export async function lookUpCommit(
  git: Pick<Git, 'topLevel' | 'authoredCommit' | 'hasRemote'>,
  paths: Pick<Paths, 'samePath'>,
  places: readonly CommitPlace[],
  sha: string,
): Promise<CommitLookup> {
  const triedPlaces = new Set<string>();
  const triedDirs = new Set<string>();
  let isInCloneWithNoRemote = false;
  for (const place of places) {
    const { root, mainClone } = place;
    const key = JSON.stringify([root, mainClone]);
    if (triedPlaces.has(key)) {
      continue;
    }
    triedPlaces.add(key);
    const dir = await cloneFolderOf(git, paths, place);
    if (dir === null || triedDirs.has(dir)) {
      continue;
    }
    triedDirs.add(dir);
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
