import type { FenceDrawn } from '../fence-view';
import type { Drawn } from '../layout/explain-parts';

// A format view's part in its host. `redraw` runs `draw` again, which reads the
// view's state as it is now, then disposes the part it replaces, so the host
// never stands empty; it draws nothing once `dispose` has run. `isDisposed` is
// set by `dispose`'s first line, for a continuation to check.
export interface ViewDraw extends FenceDrawn {
  readonly isDisposed: boolean;
}

// Runs `draw` at once.
export function drawView(draw: () => Drawn): ViewDraw {
  let drawn = draw();
  let isDisposed = false;
  return {
    get isDisposed() {
      return isDisposed;
    },
    redraw() {
      if (isDisposed) {
        return;
      }
      const last = drawn;
      drawn = draw();
      last.dispose();
    },
    dispose() {
      isDisposed = true;
      drawn.dispose();
    },
  };
}
