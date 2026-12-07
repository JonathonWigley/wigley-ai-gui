import { matchesGlob } from '../../../shared/path-glob';
import type { ClaimTarget } from '../contract';

const BRANCH_PREFIX = 'branch:';
const RESOURCE_PREFIX = 'resource:';
const DRIVE_LETTER = /^[A-Za-z]:/;
const WILDCARD = /[*?]/;

// `branch:<name>` and `resource:<name>` with a name left once trimmed; any
// other text is a path glob, trimmed, `\` turned into `/`, `//` collapsed, each
// `.` segment and one trailing `/` dropped. Null for an empty name, and for a
// path that is empty, `.`, absolute (a leading `/` or a drive letter) or holds
// a `..` segment.
export function parseClaimTarget(text: string): ClaimTarget | null {
  const trimmed = text.trim();
  if (trimmed.startsWith(BRANCH_PREFIX)) {
    const branch = trimmed.slice(BRANCH_PREFIX.length).trim();
    return branch === '' ? null : { branch };
  }
  if (trimmed.startsWith(RESOURCE_PREFIX)) {
    const resource = trimmed.slice(RESOURCE_PREFIX.length).trim();
    return resource === '' ? null : { resource };
  }
  const path = normalizedPath(trimmed);
  return path === null ? null : { path };
}

// The text `parseClaimTarget` reads back as `target`.
export function claimTargetText(target: ClaimTarget): string {
  if ('branch' in target) {
    return `${BRANCH_PREFIX}${target.branch}`;
  }
  if ('resource' in target) {
    return `${RESOURCE_PREFIX}${target.resource}`;
  }
  return target.path;
}

// Two paths overlap when a file may fall under both. A literal names itself and
// everything below it, so a folder name claims the folder: two literals overlap
// when equal or one is below the other, a literal and a pattern when the
// pattern matches the literal or a path below it, two patterns when the text
// before the first wildcard of one starts the other's, so two patterns that
// share no file can still overlap. A branch overlaps only the same branch, a
// resource only the same resource, and kinds never cross.
export function claimTargetsOverlap(a: ClaimTarget, b: ClaimTarget): boolean {
  if ('path' in a && 'path' in b) {
    return pathsOverlap(a.path, b.path);
  }
  if ('branch' in a && 'branch' in b) {
    return a.branch === b.branch;
  }
  return 'resource' in a && 'resource' in b && a.resource === b.resource;
}

// Whether `path` holds a glob wildcard.
export function isPathPattern(path: string): boolean {
  return WILDCARD.test(path);
}

// Whether a path target names the repo-relative, `/`-separated `path`: a
// literal its own path and every path below it, read as `<literal>/**`, a
// pattern the paths it matches; false for a branch or a resource.
export function claimCoversPath(target: ClaimTarget, path: string): boolean {
  if (!('path' in target)) {
    return false;
  }
  return isPathPattern(target.path)
    ? matchesGlob(target.path, path)
    : isSameOrBelow(path, target.path);
}

function normalizedPath(text: string): string | null {
  const slashed = text.replaceAll('\\', '/');
  if (slashed.startsWith('/') || DRIVE_LETTER.test(slashed)) {
    return null;
  }
  const segments = slashed
    .split('/')
    .filter((segment) => segment !== '' && segment !== '.');
  if (segments.length === 0 || segments.includes('..')) {
    return null;
  }
  return segments.join('/');
}

function pathsOverlap(left: string, right: string): boolean {
  const isLeftLiteral = !WILDCARD.test(left);
  const isRightLiteral = !WILDCARD.test(right);
  if (isLeftLiteral && isRightLiteral) {
    return isSameOrBelow(left, right) || isSameOrBelow(right, left);
  }
  if (isLeftLiteral) {
    return matchesAtOrBelow(right, left);
  }
  if (isRightLiteral) {
    return matchesAtOrBelow(left, right);
  }
  const leftStem = stemOf(left);
  const rightStem = stemOf(right);
  return leftStem.startsWith(rightStem) || rightStem.startsWith(leftStem);
}

function isSameOrBelow(path: string, literal: string): boolean {
  return path === literal || path.startsWith(`${literal}/`);
}

// Whether `pattern` matches `literal` or a path below it: some run of the
// pattern's leading segments matches the literal.
function matchesAtOrBelow(pattern: string, literal: string): boolean {
  const patternSegments = pattern.split('/');
  return patternSegments.some((_, index) =>
    matchesGlob(patternSegments.slice(0, index + 1).join('/'), literal),
  );
}

// The text before the first `*` or `?`.
function stemOf(pattern: string): string {
  const wildcardAt = pattern.search(WILDCARD);
  return wildcardAt === -1 ? pattern : pattern.slice(0, wildcardAt);
}
