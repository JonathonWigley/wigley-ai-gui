import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asHtml, FakeElement, installFakeDom } from '../test-dom';
import { rowAction } from './row';

beforeEach(() => {
  installFakeDom(vi.stubGlobal);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('rowAction', () => {
  // Chromium starts no HTML5 drag from a press whose default was prevented,
  // so a draggable row that cancelled its press never dragged.
  it.each([
    { draggable: false, prevented: true },
    { draggable: true, prevented: false },
  ])(
    'rowAction_PressOnARowDraggable$draggable_PreventsDefault$prevented',
    ({ draggable, prevented }) => {
      const root = new FakeElement('div');
      rowAction(asHtml(root), () => undefined);
      asHtml(root).draggable = draggable;

      const press = root.fire('mousedown');

      expect(press.defaultPrevented).toBe(prevented);
    },
  );
});
