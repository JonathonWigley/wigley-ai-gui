import './row.css';
import { element } from '../dom';

export type RowDensity = 'list' | 'tree';

export interface RowOptions {
  density: RowDensity;
  label: string;
  detail?: string | null;
  leading?: HTMLElement | null;
  trailing?: HTMLElement | null;
  depth?: number;
  tag?: 'div' | 'li';
  onClick?: () => void;
}

// A list or tree row: leading, label, detail and trailing on one line, the
// label and detail ending in an ellipsis. The caller toggles `is-selected`,
// `is-cursor` and `is-disabled`; a disabled row drops its clicks.
export function row(options: RowOptions): HTMLElement {
  const node = element(
    options.tag ?? 'div',
    `ui-row ui-row--${options.density}`,
  );
  node.style.setProperty('--ui-row-depth', String(options.depth ?? 0));
  if (options.leading) {
    node.append(options.leading);
  }
  node.append(element('span', 'ui-row-label', options.label));
  if (options.detail) {
    node.append(element('span', 'ui-row-detail', options.detail));
  }
  if (options.trailing) {
    const trailing = element('span', 'ui-row-trailing');
    trailing.append(options.trailing);
    node.append(trailing);
  }
  if (options.onClick !== undefined) {
    rowAction(node, options.onClick);
  }
  return node;
}

// Makes `root` clickable the way a row with `onClick` is: `ui-row--action`,
// a press that keeps focus where it was (`keepFocusOnPress`), and a click that
// runs `onClick` unless the root is `is-disabled`.
export function rowAction(root: HTMLElement, onClick: () => void): void {
  root.classList.add('ui-row--action');
  // Added ahead of the focus listeners, so `onClick` runs before a click gives
  // focus back.
  root.addEventListener('click', () => {
    if (!root.classList.contains('is-disabled')) {
      onClick();
    }
  });
  keepFocusOnPress(root);
}

// A press on `root` leaves focus where it was: its mousedown takes none. A
// press on a root that is draggable at the time keeps its default, since
// Chromium starts no HTML5 drag from a mousedown whose default was prevented;
// that default moves focus to the root's nearest focusable ancestor, so the
// click or the drag's end gives focus back to the element that held it, while
// the element the press focused, or the body, still holds it. A drop that
// redraws the list detaches the root before its `dragend`, so the check names
// the pressed element rather than the root.
export function keepFocusOnPress(root: HTMLElement): void {
  // The element focused as a press on the draggable root began, undefined
  // while no such press waits on its click or drag end.
  let focusBeforePress: HTMLElement | null | undefined = undefined;
  // The element the press's default focused, read once the press ends in a
  // release or a drag start.
  let focusAfterPress: Element | null = null;
  const notePressFocus = () => {
    if (focusBeforePress !== undefined) {
      focusAfterPress = document.activeElement;
    }
  };
  const giveFocusBack = () => {
    const before = focusBeforePress;
    const pressed = focusAfterPress;
    focusBeforePress = undefined;
    focusAfterPress = null;
    if (before === undefined) {
      return;
    }
    const active = document.activeElement;
    if (active === before) {
      return;
    }
    if (active !== null && active !== document.body && active !== pressed) {
      return;
    }
    if (before !== null && before.isConnected) {
      before.focus({ preventScroll: true });
    }
    // An element the click hid, such as the composer of a session another
    // card replaced, takes no focus: drop the press's focus, as a row that
    // takes none leaves it.
    if (pressed !== null && document.activeElement === pressed) {
      (pressed as HTMLElement).blur();
    }
  };
  root.addEventListener('mousedown', (event) => {
    if (!root.draggable) {
      event.preventDefault();
      return;
    }
    focusBeforePress = document.activeElement as HTMLElement | null;
    focusAfterPress = null;
  });
  root.addEventListener('mouseup', notePressFocus);
  root.addEventListener('dragstart', notePressFocus);
  root.addEventListener('click', giveFocusBack);
  root.addEventListener('dragend', giveFocusBack);
}
