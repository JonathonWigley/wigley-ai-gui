import { describe, expect, it } from 'vitest';
import { drawView } from './view-draw';

// A `draw` that logs each part it draws and disposes, in order.
function drawFixture() {
  const events: string[] = [];
  let count = 0;
  const draw = () => {
    count += 1;
    const index = count;
    events.push(`draw ${index}`);
    return {
      element: {} as HTMLElement,
      dispose: () => {
        events.push(`dispose ${index}`);
      },
    };
  };
  return { events, draw };
}

describe('drawView', () => {
  it('redraw_DrawsTheNewPartBeforeDisposingTheOld', () => {
    const test = drawFixture();
    const view = drawView(test.draw);

    view.redraw();

    expect(test.events).toEqual(['draw 1', 'draw 2', 'dispose 1']);
  });

  it('redraw_AfterDispose_DrawsNothing', () => {
    const test = drawFixture();
    const view = drawView(test.draw);

    view.dispose();
    view.redraw();

    expect(view.isDisposed).toBe(true);
    expect(test.events).toEqual(['draw 1', 'dispose 1']);
  });
});
