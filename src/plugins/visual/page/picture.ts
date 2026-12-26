import type { Disposable } from '../../../contracts/disposable';

// The class of every local image and video the markdown adapter draws.
const PICTURE_CLASS = 'md-picture';

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

function escaped(text: string): string {
  return text.replace(/[&<>"]/g, (char) => HTML_ESCAPES[char]);
}

// Whether `node` is a drawn image. A video is none: a click on one works its
// own controls.
export function isPicture(node: Element): boolean {
  return node.tagName === 'IMG' && node.classList.contains(PICTURE_CLASS);
}

// Every drawn picture under `root`, in document order.
export function picturesIn(
  root: Pick<ParentNode, 'querySelectorAll'>,
): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(`.${PICTURE_CLASS}`)].filter(
    isPicture,
  );
}

// The page that shows `picture` alone, so the full-size overlay opens it as it
// opens a visual: at its own size, at most the overlay's width, and as tall as
// that makes it.
export function pictureSource(picture: Element): string {
  const src = escaped(picture.getAttribute('src') ?? '');
  const alt = escaped(picture.getAttribute('alt') ?? '');
  return (
    `<!doctype html><html><head><title>${alt}</title><style>` +
    'body { margin: 0; background: transparent; } ' +
    'img { display: block; margin: 0 auto; max-width: 100%; height: auto; }' +
    `</style></head><body><img src="${src}" alt="${alt}"></body></html>`
  );
}

// Runs `expand` with the source of the picture a click under `root` lands on,
// until the `Disposable`'s dispose. That click does nothing else: a picture in a
// form's choice opens without picking the choice.
export function listenToPictureClicks(
  root: Pick<Document, 'addEventListener' | 'removeEventListener'>,
  expand: (source: string) => void,
): Disposable {
  const onClick = (event: Event) => {
    // A click's target is always an element, and a picture holds none.
    const target = event.target as Element;
    if (isPicture(target)) {
      event.stopPropagation();
      expand(pictureSource(target));
    }
  };
  root.addEventListener('click', onClick, true);
  return { dispose: () => root.removeEventListener('click', onClick, true) };
}
