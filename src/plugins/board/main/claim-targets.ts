import type { ClaimTarget } from '../contract';

const BRANCH_PREFIX = 'branch:';
const RESOURCE_PREFIX = 'resource:';
const GLOBSTAR = '**';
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

// Two paths overlap when a file may fall under both: two literals when equal, a
// literal and a pattern when the pattern matches it, two patterns when the text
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

// Whether a path target names the repo-relative, `/`-separated `path`; false
// for a branch or a resource.
export function claimCoversPath(target: ClaimTarget, path: string): boolean {
  return 'path' in target && matchesPattern(target.path, path);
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
    return left === right;
  }
  if (isLeftLiteral) {
    return matchesPattern(right, left);
  }
  if (isRightLiteral) {
    return matchesPattern(left, right);
  }
  const leftStem = stemOf(left);
  const rightStem = stemOf(right);
  return leftStem.startsWith(rightStem) || rightStem.startsWith(leftStem);
}

// The text before the first `*` or `?`.
function stemOf(pattern: string): string {
  const wildcardAt = pattern.search(WILDCARD);
  return wildcardAt === -1 ? pattern : pattern.slice(0, wildcardAt);
}

// `**` as a whole segment matches any run of segments; inside a longer
// segment it acts as `*`.
function matchesPattern(pattern: string, path: string): boolean {
  return matchesWithStars(
    pattern.split('/'),
    path.split('/'),
    (segment) => segment === GLOBSTAR,
    segmentMatches,
  );
}

// One segment against one pattern segment: every run of `*` acts as one `*`.
function segmentMatches(pattern: string, segment: string): boolean {
  return matchesWithStars(
    Array.from(pattern),
    Array.from(segment),
    (character) => character === '*',
    (character, actual) => character === '?' || character === actual,
  );
}

// Whether `items` match `pattern`, where an item `isStar` names matches any
// run of items, zero included, and every other pattern item matches one item
// as `matchesOne` says: the greedy match that backs up to the last star.
function matchesWithStars<T>(
  pattern: readonly T[],
  items: readonly T[],
  isStar: (patternItem: T) => boolean,
  matchesOne: (patternItem: T, item: T) => boolean,
): boolean {
  let patternIndex = 0;
  let itemIndex = 0;
  let lastStar = -1;
  let itemAtLastStar = 0;
  while (itemIndex < items.length) {
    const isAtStar =
      patternIndex < pattern.length && isStar(pattern[patternIndex]);
    const isAtMatch =
      patternIndex < pattern.length &&
      !isAtStar &&
      matchesOne(pattern[patternIndex], items[itemIndex]);
    if (isAtStar) {
      lastStar = patternIndex;
      itemAtLastStar = itemIndex;
      patternIndex += 1;
    } else if (isAtMatch) {
      patternIndex += 1;
      itemIndex += 1;
    } else if (lastStar !== -1) {
      itemAtLastStar += 1;
      itemIndex = itemAtLastStar;
      patternIndex = lastStar + 1;
    } else {
      return false;
    }
  }
  while (patternIndex < pattern.length && isStar(pattern[patternIndex])) {
    patternIndex += 1;
  }
  return patternIndex === pattern.length;
}
