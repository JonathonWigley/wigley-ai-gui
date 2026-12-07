const GLOBSTAR = '**';

// Whether the repo-relative, `/`-separated `path` matches the glob `pattern`:
// `*` matches within one segment, `?` one character other than `/`, and `**`
// as a whole segment any run of segments, zero included; inside a longer
// segment `**` acts as `*`. A pattern with no wildcard matches that exact path.
export function matchesGlob(pattern: string, path: string): boolean {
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
