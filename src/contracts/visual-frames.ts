import type { ColorScheme } from './theme';

// The page's theme as its theme applier wrote it: each custom property in
// write order (the tokens, then the reduced overrides while transparency is
// reduced, then the font settings), and the colour scheme.
export interface VisualTheme {
  properties: readonly (readonly [name: string, value: string])[];
  colorScheme: ColorScheme;
}

export interface VisualFrame {
  readonly element: HTMLElement;
  dispose(): void;
}

export interface VisualFrames {
  // Opens `source` as a live visual: a sandboxed frame, served by main, styled
  // by the page's theme and sized to its content's full height.
  // The caller places `element` once. A move by `Element.moveBefore` between
  // connected parents keeps the visual loaded; any other move (an append,
  // `replaceChildren`, a detach and re-attach) reloads it, and its scripts
  // start again with their state lost.
  // `dispose` removes `element` and stops the visual.
  open(source: string): VisualFrame;
}
