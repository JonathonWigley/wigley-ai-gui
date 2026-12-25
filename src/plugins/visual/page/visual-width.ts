// A visual's width: the reading width its markdown keeps, or wide, its
// column's whole width. A wide visual's `div.visual-host` carries `is-wide`,
// and `visual.css` lifts the reading width off the block holding it.
const WIDE_CLASS = 'is-wide';

// Sets `host` wide or back to the reading width.
export function setWide(host: HTMLElement, isWide: boolean): void {
  host.classList.toggle(WIDE_CLASS, isWide);
}

// Flips `host` between the reading width and wide, and logs
// `visual width: wide` or `visual width: reading`.
export function toggleWidth(
  host: HTMLElement,
  log: (message: string) => void,
): void {
  const isWide = !host.classList.contains(WIDE_CLASS);
  setWide(host, isWide);
  log(`visual width: ${isWide ? 'wide' : 'reading'}`);
}
