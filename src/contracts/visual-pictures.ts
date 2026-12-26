// A PNG of a visual as drawn, at two pixels per CSS pixel: `whole` is all of
// it. A visual too tall to read in one picture has that picture cut into
// `parts` from top to bottom, and its `whole` at one pixel per CSS pixel; any
// other has no parts.
export interface VisualPicture {
  whole: Uint8Array;
  parts: readonly Uint8Array[];
}

export interface VisualPictures {
  // Draws `source` out of sight as a visual frame `width` CSS pixels wide draws
  // it, on the theme's sheet colour: the same document, sandbox and theme, at
  // its content's full height, and wider when its content runs past `width`.
  // The picture is its first state, taken once its fonts and images have loaded
  // and its opening animations have ended. Rejects with an Error whose message
  // says why in words that follow the visual's name, as `draws nothing` does,
  // for a visual that draws nothing, names an image that does not load, is too
  // large, or is not drawn in time. One is drawn at a time, in call order.
  take(source: string, width: number): Promise<VisualPicture>;
}
