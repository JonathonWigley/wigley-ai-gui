import { createHash } from 'node:crypto';
import path from 'node:path';
import type { PagePictures } from '../../../contracts/agent-forms';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { type PageBlock, pageBlocksIn } from '../../../shared/page-block';
import type { MarkdownImage } from '../contract';
import { oneLine } from './mcp-wording';

// The patterns of agent-plugin/scripts/look-checks/looks.py, so the app and
// the look-checks hook read the same images in a text.
const MARKDOWN_IMAGE =
  /!\[(?<alt>[^\]]*)\]\(\s*(?:<(?<angled>[^>]*)>|(?<plain>[^\s)]+))(?:\s+"[^"]*")?\s*\)/g;
const HTML_IMAGE =
  /<img\b(?=[^>]*?(?<![\w-])src\s*=\s*(?<srcQuote>["'])(?<src>[^>]*?)\k<srcQuote>)(?=(?:[^>]*?(?<![\w-])alt\s*=\s*(?<altQuote>["'])(?<alt>[^>]*?)\k<altQuote>)?)[^>]*>/gi;
const REFERENCE_PREFIXES = ['reference', 'mock'];
// The comment that says which side of a look sign-off a live page is.
const PAGE_LABEL = /<!--\s*((?:reference|mock|render(?![a-z]))[^]*?)-->/i;
const PAGE_LABEL_MAX = 80;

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

// Which side of a look the live page `html` is, by its first `Mock`,
// `Reference` or `Render` comment, named by that comment's text. Null for a
// page that is no side itself and counts by the images inside it: one with no
// such comment, or one holding a reference image.
export function pageLabelOf(
  html: string,
): { alt: string; isReference: boolean } | null {
  const label = PAGE_LABEL.exec(html)?.[1];
  const holdsReference = markdownImages(html, null).some(
    (image) => image.isReference,
  );
  if (label === undefined || holdsReference) {
    return null;
  }
  return {
    alt: cutToCodePoints(oneLine(label.trim()), PAGE_LABEL_MAX),
    isReference: isReferenceAlt(label),
  };
}

// The key of an html block's entry in a form's `PagePictures`: the page file it
// names, or a hash of the page it holds.
export function pageKeyOf(block: PageBlock): string {
  return (
    block.path ?? createHash('sha256').update(block.text.trim()).digest('hex')
  );
}

// The images `text` shows, as `markdownImages` finds them, but each html block
// with an entry in `pictures` shows that entry's pictures instead.
export function shownImages(
  text: string,
  homeDir: string | null,
  pictures: PagePictures = {},
): MarkdownImage[] {
  return imagesByBlock(text, homeDir, (block) => {
    const key = pageKeyOf(block);
    return Object.hasOwn(pictures, key) ? [...pictures[key]] : null;
  });
}

// The images `text` shows as far as the text alone tells: an html block that is
// one side of a look stands for one image of it, with no path yet. `isWhole` is
// false when a block names a page file, whose images are not among them.
export function imagesInText(text: string): {
  images: MarkdownImage[];
  isWhole: boolean;
} {
  return {
    images: imagesByBlock(text, null, (block) => {
      const label = pageLabelOf(block.text);
      return label === null ? null : [{ path: '', ...label }];
    }),
    isWhole: pageBlocksIn(text).every((block) => block.path === null),
  };
}

// The images of `text` in order, an html block's being those `ofBlock` gives,
// or the ones written in it when that is null.
function imagesByBlock(
  text: string,
  homeDir: string | null,
  ofBlock: (block: PageBlock) => MarkdownImage[] | null,
): MarkdownImage[] {
  const lines = text.split('\n');
  const images: MarkdownImage[] = [];
  let from = 0;
  for (const block of pageBlocksIn(text)) {
    const given = ofBlock(block);
    if (given !== null) {
      const before = lines.slice(from, block.start).join('\n');
      images.push(...markdownImages(before, homeDir), ...given);
      from = block.end + 1;
    }
  }
  const rest = lines.slice(from).join('\n');
  return [...images, ...markdownImages(rest, homeDir)];
}

// What a look sign-off showing `images` lacks, as a RoundError's fields; null
// with at least one reference and one render.
export function lookShortfall(
  images: readonly MarkdownImage[],
): { problem: string; detail: string } | null {
  const references = images.filter((image) => image.isReference).length;
  const renders = images.length - references;
  if (references > 0 && renders > 0) {
    return null;
  }
  return {
    problem:
      `has a look field but shows ${references} Reference or Mock ` +
      `image${references === 1 ? '' : 's'} and ${renders} render ` +
      `image${renders === 1 ? '' : 's'} in its summary and context; a ` +
      'look sign-off shows at least one of each.',
    detail:
      'Show the reference as an image whose alt text starts with ' +
      '"Reference" or "Mock", and each render as another image, both by ' +
      'absolute path: ![Reference](/abs/ref.png) ![Render](/abs/render.png). ' +
      'An html page counts as one of them when it holds the comment ' +
      '<!-- Mock --> or <!-- Render -->.',
  };
}
