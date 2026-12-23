import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asHtml,
  FakeElement,
  type FocusFakeDocument,
  FocusFakeElement,
  installFocusFakeDom,
} from '../test-dom';
import { rowAction } from './row';

let doc: FocusFakeDocument;

beforeEach(() => {
  doc = installFocusFakeDom(vi.stubGlobal);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// A focused text box beside a list box holding a draggable row, as the side
// bar's rows box holds a manager card while a chat composer has focus.
function draggableRowBesideFocusedBox(onClick: () => void = () => undefined) {
  const page = new FocusFakeElement('div');
  page.isPageRoot = true;
  const box = new FocusFakeElement('textarea');
  const list = new FocusFakeElement('div');
  const root = new FocusFakeElement('div');
  page.append(box, list);
  list.append(root);
  rowAction(asHtml(root), onClick);
  asHtml(root).draggable = true;
  box.focus();
  return { box, list, root };
}

describe('rowAction', () => {
  // Chromium starts no HTML5 drag from a press whose default was prevented,
  // so a draggable row that cancelled its press never dragged.
  it.each([
    { draggable: false, prevented: true },
    { draggable: true, prevented: false },
  ])(
    'rowAction_PressOnARow draggable $draggable PreventsDefault $prevented',
    ({ draggable, prevented }) => {
      const root = new FakeElement('div');
      rowAction(asHtml(root), () => undefined);
      asHtml(root).draggable = draggable;

      const press = root.fire('mousedown');

      expect(press.defaultPrevented).toBe(prevented);
    },
  );

  // The press's default focuses the list box over the row; a click on a
  // manager card left the composer's focus there, with no list holding keys.
  it.each([
    { pressEnd: 'mouseup', end: 'click' },
    { pressEnd: 'dragstart', end: 'dragend' },
  ])(
    'rowAction_APressMovedFocusOverADraggableRow then $end GivesFocusBack',
    ({ pressEnd, end }) => {
      const { box, list, root } = draggableRowBesideFocusedBox();

      root.fire('mousedown');
      list.focus();
      root.fire(pressEnd);
      root.fire(end);

      expect(doc.activeElement).toBe(box);
    },
  );

  // A drop into a new place redraws the list, so the dragged row is gone by
  // its `dragend` while the list box keeps the press's focus.
  it('rowAction_DragendAfterTheDropDetachedTheRow_GivesFocusBack', () => {
    const { box, list, root } = draggableRowBesideFocusedBox();

    root.fire('mousedown');
    list.focus();
    root.fire('dragstart');
    root.remove();
    root.fire('dragend');

    expect(doc.activeElement).toBe(box);
  });

  // A click on another manager card swaps the session out, so its composer
  // can take no focus back; the list box kept it, with no list holding keys.
  it('rowAction_ClickRemovedTheElementThatHadFocus_DropsThePressFocus', () => {
    const { box, list, root } = draggableRowBesideFocusedBox(() =>
      box.remove(),
    );

    root.fire('mousedown');
    list.focus();
    root.fire('mouseup');
    root.fire('click');

    expect(doc.activeElement).toBeNull();
  });

  it('rowAction_ClickOnADraggableRowFocusesElsewhere_KeepsThatFocus', () => {
    const pane = new FocusFakeElement('div');
    const { list, root } = draggableRowBesideFocusedBox(() => pane.focus());

    root.fire('mousedown');
    list.focus();
    root.fire('mouseup');
    root.fire('click');

    expect(doc.activeElement).toBe(pane);
  });
});
