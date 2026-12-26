import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import type { UiState } from '../../../contracts/ui-state';
import { errorText } from '../../../shared/error-text';
import { isJsonObject } from '../../../shared/json';
import type { PageWidths } from '../contract';

const WIDTHS_KEY = 'page-widths';

// The parts of a round's main column the widths are read off: `items` holds the
// cards, and `capped` is another child of the column, under the same width cap,
// which a wide visual never lifts.
export interface MeasuredParts {
  items: HTMLElement;
  capped: HTMLElement;
}

export interface PageWidthReports {
  // Reports the widths the round in the main column `main` draws a live page
  // at, once it is laid out and at each resize.
  watch(main: HTMLElement, parts: () => MeasuredParts): Disposable;
}

// Tells main, through `send`, the widths the user's forms draw a live page at:
// the last ones known at once, then each change. `uiState` keeps them over a
// restart.
export function createPageWidthReports(deps: {
  uiState: UiState;
  send(widths: PageWidths): Promise<unknown>;
  log: PluginLog;
}): PageWidthReports {
  const send = (widths: PageWidths) => {
    deps
      .send(widths)
      .catch((error: unknown) =>
        deps.log(`page widths not sent: ${errorText(error)}`),
      );
  };
  let last = savedWidths(deps.uiState.get(WIDTHS_KEY));
  if (last !== null) {
    send(last);
  }
  return {
    watch(main, parts) {
      const observer = new ResizeObserver(() => {
        const widths = widthsOf(main, parts());
        const isNew =
          widths !== null &&
          (widths.reading !== last?.reading ||
            widths.readingBesideWide !== last.readingBesideWide ||
            widths.wide !== last.wide);
        if (isNew) {
          last = widths;
          deps.uiState.set(WIDTHS_KEY, widths);
          send(widths);
        }
      });
      observer.observe(main);
      return { dispose: () => observer.disconnect() };
    },
  };
}

// Null when no card shows markdown to measure, as in a hidden popup.
function widthsOf(
  main: HTMLElement,
  { items, capped }: MeasuredParts,
): PageWidths | null {
  const bodies = [...items.querySelectorAll('.md')].filter(
    (body) => body.clientWidth > 0,
  );
  const body = bodies.toSorted((a, b) => b.clientWidth - a.clientWidth)[0];
  if (body === undefined) {
    return null;
  }
  const { paddingLeft, paddingRight } = getComputedStyle(main);
  const column =
    main.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
  // What the card's padding and border take off each page.
  const inset =
    items.getBoundingClientRect().width - body.getBoundingClientRect().width;
  return pageWidthsOf({
    column,
    inset,
    cardCap: capOf(capped),
    proseCap: proseCapOf(body),
  });
}

// The widths of a round whose main column is `column` wide, whose cards take
// `inset` off each page and are capped at `cardCap` when none holds a wide page,
// and whose prose is capped at `proseCap`; null with no prose cap to go by.
export function pageWidthsOf({
  column,
  inset,
  cardCap,
  proseCap,
}: {
  column: number;
  inset: number;
  cardCap: number;
  proseCap: number;
}): PageWidths | null {
  if (!Number.isFinite(proseCap)) {
    return null;
  }
  const wide = column - inset;
  return {
    reading: Math.round(Math.min(Math.min(column, cardCap) - inset, proseCap)),
    readingBesideWide: Math.round(Math.min(wide, proseCap)),
    wide: Math.round(wide),
  };
}

// The cap on the blocks of `body` in its own font, a page's among them: the cap
// is in characters, so a small heading's is narrower.
function proseCapOf(body: Element): number {
  const { fontSize, fontFamily } = getComputedStyle(body);
  const prose = [...body.children].filter((child) => {
    const style = getComputedStyle(child);
    return style.fontSize === fontSize && style.fontFamily === fontFamily;
  });
  return Math.min(...prose.map(capOf));
}

// The element's `max-width` in pixels, Infinity for none.
function capOf(element: Element): number {
  const cap = getComputedStyle(element).maxWidth;
  return cap.endsWith('px') ? parseFloat(cap) : Infinity;
}

function savedWidths(value: unknown): PageWidths | null {
  return isJsonObject(value) &&
    typeof value.reading === 'number' &&
    typeof value.readingBesideWide === 'number' &&
    typeof value.wide === 'number'
    ? {
        reading: value.reading,
        readingBesideWide: value.readingBesideWide,
        wide: value.wide,
      }
    : null;
}
