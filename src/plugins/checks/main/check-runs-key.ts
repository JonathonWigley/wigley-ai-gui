import { type Files, isMissingFile } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';

const GITDIR_PREFIX = 'gitdir: ';
const REF_PREFIX = 'ref: ';
const BRANCH_REF_PREFIX = 'refs/heads/';

interface KeyDeps {
  readonly files: Pick<Files, 'read' | 'modified'>;
  readonly paths: Pick<Paths, 'isAbsolute' | 'join'>;
}

// What the linked worktree at `root` has checked out, read from disk with no
// git run: while it is unchanged, so are the worktree's HEAD commit, its
// branch and its main tree. Null, which tells nothing, when any part cannot be
// read: `.git` not a `gitdir:` file, or a branch with no `commondir`, or with
// neither a loose ref nor `packed-refs` (a reftable repo). Never rejects.
export async function liveStateKey(
  { files, paths }: KeyDeps,
  root: string,
): Promise<string | null> {
  const resolved = (path: string, folder: string): string =>
    paths.isAbsolute(path) ? path : paths.join(folder, path);
  const textOf = async (path: string): Promise<string> =>
    (await files.read(path)).trim();
  try {
    const link = await textOf(paths.join(root, '.git'));
    if (!link.startsWith(GITDIR_PREFIX)) {
      return null;
    }
    const gitDir = resolved(link.slice(GITDIR_PREFIX.length), root);
    const head = await textOf(paths.join(gitDir, 'HEAD'));
    if (!head.startsWith(REF_PREFIX)) {
      return JSON.stringify([gitDir, head]);
    }
    const ref = head.slice(REF_PREFIX.length);
    if (!ref.startsWith(BRANCH_REF_PREFIX)) {
      return null;
    }
    const common = resolved(
      await textOf(paths.join(gitDir, 'commondir')),
      gitDir,
    );
    let target: string | number;
    try {
      target = await textOf(paths.join(common, ref));
    } catch (error) {
      if (!isMissingFile(error)) {
        return null;
      }
      target = await files.modified(paths.join(common, 'packed-refs'));
    }
    // A symbolic ref's target moves with its text unchanged.
    const isSymbolic =
      typeof target === 'string' && target.startsWith(REF_PREFIX);
    return isSymbolic ? null : JSON.stringify([gitDir, head, target]);
  } catch {
    return null;
  }
}
