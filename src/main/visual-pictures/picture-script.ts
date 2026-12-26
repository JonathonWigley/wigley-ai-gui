import type { VisualTheme } from '../../contracts/visual-frames';
import {
  VISUAL_MESSAGES,
  type VisualThemeMessage,
} from '../../shared/visual-messages';

// How long a visual's opening animations may hold its picture back.
const ANIMATIONS_MS = 1500;

// What the page reports: its content's size in CSS pixels, and the address of
// each image that did not load.
export interface DrawnSize {
  width: number;
  height: number;
  brokenImages: string[];
}

// The script that themes a visual drawn as its own window, where the document's
// `window.parent` is itself, puts the sheet colour behind one with no background
// of its own, and settles to its `DrawnSize` once its fonts and
// images have loaded and its opening animations have ended.
export function settleScript(theme: VisualTheme | null): string {
  const message: VisualThemeMessage = {
    type: VISUAL_MESSAGES.theme,
    properties: theme?.properties ?? [],
    colorScheme: theme?.colorScheme ?? 'dark',
  };
  return `(async () => {
    const root = document.documentElement;
    const themed = new Promise((resolve) => {
      const onMessage = (event) => {
        if (event.data?.type === ${JSON.stringify(VISUAL_MESSAGES.theme)}) {
          window.removeEventListener('message', onMessage);
          resolve();
        }
      };
      window.addEventListener('message', onMessage);
    });
    window.postMessage(${JSON.stringify(message)}, '*');
    await themed;
    const isClear = [root, document.body].every((element) => {
      const { backgroundColor, backgroundImage } = getComputedStyle(element);
      return backgroundColor === 'rgba(0, 0, 0, 0)' && backgroundImage === 'none';
    });
    if (isClear) {
      root.style.background = 'var(--wg-sheet-background)';
    }
    await document.fonts.ready;
    const brokenImages = [];
    await Promise.all([...document.images].map((image) => {
      image.loading = 'eager';
      return image.decode().catch(() => {
        brokenImages.push(image.getAttribute('src') ?? '');
      });
    }));
    const opening = document.getAnimations()
      .filter((each) => each.effect?.getComputedTiming().endTime !== Infinity)
      .map((each) => each.finished.catch(() => undefined));
    await Promise.race([
      Promise.all(opening),
      new Promise((resolve) => setTimeout(resolve, ${ANIMATIONS_MS})),
    ]);
    return { ...(${sizeOf.toString()})(root, window.innerHeight), brokenImages };
  })()`;
}

// The script that settles to the page's size once it has laid out again.
export const SIZE_SCRIPT = `new Promise((resolve) =>
  requestAnimationFrame(() => requestAnimationFrame(() =>
    resolve((${sizeOf.toString()})(document.documentElement, window.innerHeight)))))`;

// Runs in the page as its source text, so it reads nothing outside itself. The
// height is the root's, with a horizontal scrollbar's added.
function sizeOf(
  root: HTMLElement,
  viewport: number,
): Omit<DrawnSize, 'brokenImages'> {
  return {
    width: root.scrollWidth,
    height:
      Math.ceil(root.getBoundingClientRect().height) +
      viewport -
      root.clientHeight,
  };
}
