import type { DrawnSize } from './picture-script';

// The tallest and widest visual drawn, in CSS pixels.
export const MAX_HEIGHT = 8000;
export const MAX_WIDTH = 4000;
// The most square pixels drawn: the whole frame is held in memory, at four
// times as many pixels.
export const MAX_AREA = 12_000_000;

// The height past which a picture is also cut into parts, and each part's:
// about what a model reads small text in.
const PART_HEIGHT = 1000;

// The width a visual starts at for a page `width` wide: on a window wider than
// is drawn, a visual that fills it would always be refused.
export function startWidthOf(width: number): number {
  return Math.min(Math.round(width), MAX_WIDTH);
}

// Why a visual of this size cannot be shown, or null. Before the window takes
// the content's height it is one pixel tall, so a visual sized by the window
// reads as one.
export function drawnProblem(size: DrawnSize): string | null {
  if (size.brokenImages.length > 0) {
    const plural = size.brokenImages.length > 1;
    return (
      `names ${plural ? 'images that do' : 'an image that does'} not load: ` +
      size.brokenImages.join(', ')
    );
  }
  if (size.height <= 1) {
    return (
      'draws nothing: its content has no height (one tied to the window, as ' +
      '100vh is, measures zero)'
    );
  }
  if (size.height > MAX_HEIGHT) {
    return `is ${size.height} px tall, over ${MAX_HEIGHT}: split it into pages`;
  }
  if (size.width > MAX_WIDTH) {
    return `is ${size.width} px wide, over ${MAX_WIDTH}: split it into pages`;
  }
  return size.width * size.height > MAX_AREA
    ? `is ${size.width} by ${size.height} px, too large to draw: split it into pages`
    : null;
}

// Whether every pixel of the four-byte `bitmap` is the same.
export function isOneColour(bitmap: Uint8Array): boolean {
  const pixels = new Uint32Array(
    bitmap.buffer,
    bitmap.byteOffset,
    Math.floor(bitmap.byteLength / 4),
  );
  return pixels.every((pixel) => pixel === pixels[0]);
}

// The top and height of each part a visual `height` tall is cut into; none for
// one a single picture shows.
export function partsOf(height: number): { y: number; height: number }[] {
  if (height <= PART_HEIGHT) {
    return [];
  }
  const count = Math.ceil(height / PART_HEIGHT);
  const tall = Math.ceil(height / count);
  return Array.from({ length: count }, (_, i) => ({
    y: i * tall,
    height: Math.min(tall, height - i * tall),
  }));
}
