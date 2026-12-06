import type { FileStat, Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';

export interface RealPathDeps {
  readonly files: Pick<Files, 'stat' | 'realPath'>;
  readonly paths: Pick<Paths, 'parent' | 'join' | 'segmentsBelow'>;
}

// `path` with its longest existing part's symlinks resolved; `existing` is that part, `stat` what is there.
export interface RealPath {
  readonly path: string;
  readonly existing: string;
  readonly stat: FileStat | null;
}

export async function realPathOf(
  deps: RealPathDeps,
  path: string,
): Promise<RealPath> {
  const { files, paths } = deps;
  let existing = path;
  let stat = await files.stat(existing);
  while (stat === null && paths.parent(existing) !== existing) {
    existing = paths.parent(existing);
    stat = await files.stat(existing);
  }
  const real = await files.realPath(existing);
  const below = paths.segmentsBelow(path, existing) ?? [];
  return { path: paths.join(real, ...below), existing: real, stat };
}
