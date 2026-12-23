import type { Paths } from '../../../contracts/paths';

export interface FullPathDeps {
  paths: Pick<Paths, 'isAbsolute' | 'join' | 'expandTilde'>;
  homeDir: string;
}

// `path` as a full path: `~` from the home folder, a relative path from
// `baseFolder`; null for a relative path when that folder is unknown.
export function fullPathOf(
  path: string,
  baseFolder: string | null,
  deps: FullPathDeps,
): string | null {
  if (path.startsWith('~')) {
    return deps.paths.expandTilde(path, deps.homeDir);
  }
  if (deps.paths.isAbsolute(path)) {
    return path;
  }
  return baseFolder === null ? null : deps.paths.join(baseFolder, path);
}
