import path from 'node:path';
import type { MarkdownImage } from '../contract';

// The patterns of agent-plugin/scripts/look-checks/looks.py, so the app and
// the look-checks hook read the same images in a text. The hook also reads the
// page files its html blocks name; the app's look check and hand-off do not.
const MARKDOWN_IMAGE =
  /!\[(?<alt>[^\]]*)\]\(\s*(?:<(?<angled>[^>]*)>|(?<plain>[^\s)]+))(?:\s+"[^"]*")?\s*\)/g;
const HTML_IMAGE =
  /<img\b(?=[^>]*?(?<![\w-])src\s*=\s*(?<srcQuote>["'])(?<src>[^>]*?)\k<srcQuote>)(?=(?:[^>]*?(?<![\w-])alt\s*=\s*(?<altQuote>["'])(?<alt>[^>]*?)\k<altQuote>)?)[^>]*>/gi;
const REFERENCE_PREFIXES = ['reference', 'mock'];

interface FoundImage {
  start: number;
  rawPath: string;
  alt: string;
}

function isReferenceAlt(alt: string): boolean {
  const lowered = alt.trimStart().toLowerCase();
  return REFERENCE_PREFIXES.some((prefix) => lowered.startsWith(prefix));
}

// `~user/…` is not one: it never expands.
function isHomePath(imagePath: string): boolean {
  return imagePath === '~' || imagePath.startsWith('~/');
}

// The markdown and `<img>` images in `text`, in text order, each path trimmed
// and `~`-expanded against `homeDir`, keeping only absolute ones; with
// `homeDir` null a `~` path is kept as written. Reads the text only, never
// the disk.
export function markdownImages(
  text: string,
  homeDir: string | null,
): MarkdownImage[] {
  const found: FoundImage[] = [];
  for (const match of text.matchAll(MARKDOWN_IMAGE)) {
    const groups = match.groups ?? {};
    found.push({
      start: match.index,
      rawPath: groups.angled ?? groups.plain ?? '',
      alt: groups.alt ?? '',
    });
  }
  for (const match of text.matchAll(HTML_IMAGE)) {
    const groups = match.groups ?? {};
    found.push({
      start: match.index,
      rawPath: groups.src ?? '',
      alt: groups.alt ?? '',
    });
  }
  found.sort((a, b) => a.start - b.start);
  const images: MarkdownImage[] = [];
  for (const { rawPath, alt } of found) {
    const trimmed = rawPath.trim();
    const isHome = isHomePath(trimmed);
    const imagePath =
      isHome && homeDir !== null
        ? path.join(homeDir, trimmed.slice(1))
        : trimmed;
    const keepsUnexpandedHome = isHome && homeDir === null;
    if (keepsUnexpandedHome || path.isAbsolute(imagePath)) {
      images.push({ path: imagePath, alt, isReference: isReferenceAlt(alt) });
    }
  }
  return images;
}
