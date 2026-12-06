import './drag-reorder.css';

// The only data a drag carries: with no `text/plain`, a drop on a text box
// inserts nothing.
const REORDER_TYPE = 'application/x-wigley-reorder';

// What ends a drag whose `dragend` never came. A native drag fires neither, and
// its own press came before `dragstart`.
const LOST_DRAG_END_EVENTS = ['pointerdown', 'keydown'] as const;

// The class of the one drop line a mark draws in its zone.
const LINE_CLASS = 'ui-drag-reorder-line';

// A finished drop: the dragged item's key, the zone it landed on, and where it
// lands among that zone's items other than the dragged one; 0 in an unordered
// zone.
export interface ReorderDrop {
  key: string;
  zone: string;
  index: number;
}

// `started` runs inside `dragstart`, where a layout change can cancel the drag
// in Chromium, so a view defers one. `dropped` may call `clear` to redraw.
// `ended` runs once per drag, after `dropped`, or inside it when `dropped` calls
// `clear`. A drag `clear` ended has no registrations left by then; after any
// other end they stand, so `ended` calls `clear` before it registers again.
export interface DragReorderEvents {
  dropped(drop: ReorderDrop): void;
  started(): void;
  ended(): void;
}

// A view registers what it drew and hears what a drop means; the order is the
// view's to change. Each item lies inside its zone's element and items are
// registered in drawn order, top to bottom; zones do not nest. An item's
// `followers` are elements drawn under it that move with it, such as its nested
// rows: they fade with it while it drags, its midpoint spans them, and a drop
// after it lines up under the last of them. `clear` undoes
// every registration and ends a running drag, so a view calls it before it
// redraws; `dispose` does the same when the view drops the primitive. A drag
// whose `dragend` never comes ends at the next press or key press in the window,
// listened for only while a drag runs and left to reach its own handlers, or at
// the next `dragstart`, which is cancelled when `ended` redrew its item away.
export interface DragReorder {
  zone(
    element: HTMLElement,
    zoneId: string,
    options: { ordered: boolean },
  ): void;
  item(
    element: HTMLElement,
    source: HTMLElement,
    key: string,
    zoneId: string,
    followers?: readonly HTMLElement[],
  ): void;
  isDragging(): boolean;
  clear(): void;
  dispose(): void;
}

interface Zone {
  element: HTMLElement;
  id: string;
  isOrdered: boolean;
}

interface Item {
  element: HTMLElement;
  followers: readonly HTMLElement[];
  key: string;
  zoneId: string;
}

// The one drop mark on screen, so marks live in one zone at a time: the state
// class on `element`, and for a line the item it marks and the zone it draws in.
interface DropMark {
  element: HTMLElement;
  state: 'is-drop-before' | 'is-drop-after' | 'is-drop-target';
  item: Item | null;
  zone: HTMLElement;
}

// Where a pointer at `pointerY` lands, counted without the dragged item:
// `midpoints` are every item's in order, `draggedIndex` the dragged item's
// position among them, null when it comes from another zone.
export function dropIndex(
  midpoints: readonly number[],
  pointerY: number,
  draggedIndex: number | null,
): number {
  let index = 0;
  for (let position = 0; position < midpoints.length; position++) {
    if (position !== draggedIndex && pointerY >= midpoints[position]) {
      index++;
    }
  }
  return index;
}

// The last element an item draws: its last follower, else itself.
function tailOf(item: Item): HTMLElement {
  return item.followers.at(-1) ?? item.element;
}

function midpointOf(item: Item): number {
  const { top } = item.element.getBoundingClientRect();
  const { top: tailTop, height } = tailOf(item).getBoundingClientRect();
  return (top + tailTop + height) / 2;
}

// Draws `mark`'s line in its zone, across its item's head, on the head's top
// edge for a drop before it and on its tail's bottom edge for a drop after.
// Returns the line, or null for a zone mark, which draws none.
function drawLine(mark: DropMark): HTMLElement | null {
  if (mark.item === null) {
    return null;
  }
  const zone = mark.zone.getBoundingClientRect();
  const head = mark.item.element.getBoundingClientRect();
  // Screen pixels per zone pixel, so a zoomed page sets its insets in the
  // zone's own pixels.
  const scale =
    mark.zone.offsetWidth > 0 ? zone.width / mark.zone.offsetWidth : 1;
  const inset = (screenPixels: number) => `${screenPixels / scale}px`;
  const line = document.createElement('div');
  line.className = LINE_CLASS;
  const isAfter = mark.state === 'is-drop-after';
  line.classList.toggle('is-after', isAfter);
  const startInset = head.left - zone.left;
  const endInset = zone.left + zone.width - (head.left + head.width);
  line.style.setProperty('--ui-drag-reorder-line-start', inset(startInset));
  line.style.setProperty('--ui-drag-reorder-line-end', inset(endInset));
  if (isAfter) {
    const tail = tailOf(mark.item).getBoundingClientRect();
    const bottomInset = zone.top + zone.height - (tail.top + tail.height);
    line.style.setProperty('--ui-drag-reorder-line-bottom', inset(bottomInset));
  } else {
    line.style.setProperty(
      '--ui-drag-reorder-line-top',
      inset(head.top - zone.top),
    );
  }
  mark.zone.append(line);
  return line;
}

function dropIndexIn(
  zone: Zone,
  zoneItems: readonly Item[],
  dragged: Item,
  pointerY: number,
): number {
  if (!zone.isOrdered) {
    return 0;
  }
  const draggedIndex = zoneItems.indexOf(dragged);
  return dropIndex(
    zoneItems.map(midpointOf),
    pointerY,
    draggedIndex === -1 ? null : draggedIndex,
  );
}

// An ordered zone with no other item has nothing to mark a line on, so the
// zone takes the mark an unordered one does; when the dragged item is that
// zone's only one, a drop moves nothing, so it takes no mark.
function dropMarkIn(
  zone: Zone,
  zoneItems: readonly Item[],
  dragged: Item,
  pointerY: number,
): DropMark | null {
  const others = zoneItems.filter((item) => item !== dragged);
  const last = others.at(-1);
  if (zone.isOrdered && last === undefined && zoneItems.includes(dragged)) {
    return null;
  }
  if (!zone.isOrdered || last === undefined) {
    return {
      element: zone.element,
      state: 'is-drop-target',
      item: null,
      zone: zone.element,
    };
  }
  const index = dropIndexIn(zone, zoneItems, dragged, pointerY);
  const item = index < others.length ? others[index] : last;
  return {
    element: item.element,
    state: index < others.length ? 'is-drop-before' : 'is-drop-after',
    item,
    zone: zone.element,
  };
}

// HTML5 drag to reorder over drop zones. It acts only on a drag it started, so
// a file drag passing over a zone gets no mark, no `preventDefault` and no
// `dropEffect` from it.
export function createDragReorder(events: DragReorderEvents): DragReorder {
  let items: Item[] = [];
  let undos: (() => void)[] = [];
  let dragged: Item | null = null;
  let mark: DropMark | null = null;
  let line: HTMLElement | null = null;

  const itemsOf = (zone: Zone) =>
    items.filter((item) => item.zoneId === zone.id);

  // The item this primitive's running drag holds, null for any other drag. The
  // type also turns away a file drag after a drag whose `dragend` never came.
  const ownDragged = (event: DragEvent): Item | null =>
    event.dataTransfer?.types.includes(REORDER_TYPE) ? dragged : null;

  const showMark = (next: DropMark | null) => {
    const isSame =
      mark?.element === next?.element && mark?.state === next?.state;
    if (isSame) {
      return;
    }
    mark?.element.classList.remove(mark.state);
    line?.remove();
    line = null;
    next?.element.classList.add(next.state);
    mark = next;
    if (next !== null) {
      line = drawLine(next);
    }
  };

  const endDrag = () => {
    if (dragged === null) {
      return;
    }
    for (const type of LOST_DRAG_END_EVENTS) {
      window.removeEventListener(type, endDrag, true);
    }
    for (const element of [dragged.element, ...dragged.followers]) {
      element.classList.remove('is-dragging');
    }
    dragged = null;
    showMark(null);
    events.ended();
  };

  const startDrag = (item: Item, source: HTMLElement, event: DragEvent) => {
    // A text selection or a link inside the source starts its own drag.
    if (event.target !== source) {
      return;
    }
    endDrag();
    if (!items.includes(item)) {
      event.preventDefault();
      return;
    }
    const transfer = event.dataTransfer!;
    transfer.setData(REORDER_TYPE, item.key);
    transfer.effectAllowed = 'move';
    for (const element of [item.element, ...item.followers]) {
      element.classList.add('is-dragging');
    }
    dragged = item;
    for (const type of LOST_DRAG_END_EVENTS) {
      window.addEventListener(type, endDrag, true);
    }
    events.started();
  };

  const hover = (zone: Zone, event: DragEvent) => {
    const item = ownDragged(event);
    if (item === null) {
      return;
    }
    event.preventDefault();
    event.dataTransfer!.dropEffect = 'move';
    showMark(dropMarkIn(zone, itemsOf(zone), item, event.clientY));
  };

  const leave = (zone: Zone, event: DragEvent) => {
    if (ownDragged(event) === null) {
      return;
    }
    const staysInZone = zone.element.contains(
      event.relatedTarget as Node | null,
    );
    const zoneHoldsMark = mark !== null && zone.element.contains(mark.element);
    if (!staysInZone && zoneHoldsMark) {
      showMark(null);
    }
  };

  const drop = (zone: Zone, event: DragEvent) => {
    const item = ownDragged(event);
    if (item === null) {
      return;
    }
    event.preventDefault();
    events.dropped({
      key: item.key,
      zone: zone.id,
      index: dropIndexIn(zone, itemsOf(zone), item, event.clientY),
    });
    endDrag();
  };

  const listen = (
    element: HTMLElement,
    type:
      | 'dragstart'
      | 'dragend'
      | 'dragleave'
      | 'drop'
      | 'dragenter'
      | 'dragover',
    listener: (event: DragEvent) => void,
  ) => {
    element.addEventListener(type, listener);
    undos.push(() => element.removeEventListener(type, listener));
  };

  const clear = () => {
    for (const undo of undos) {
      undo();
    }
    undos = [];
    items = [];
    endDrag();
  };

  return {
    zone(element, zoneId, options) {
      const zone: Zone = { element, id: zoneId, isOrdered: options.ordered };
      element.classList.add('ui-drag-reorder-zone');
      undos.push(() => element.classList.remove('ui-drag-reorder-zone'));
      listen(element, 'dragenter', (event) => hover(zone, event));
      listen(element, 'dragover', (event) => hover(zone, event));
      listen(element, 'dragleave', (event) => leave(zone, event));
      listen(element, 'drop', (event) => drop(zone, event));
    },
    item(element, source, key, zoneId, followers = []) {
      const item: Item = { element, followers, key, zoneId };
      items.push(item);
      element.classList.add('ui-drag-reorder-item');
      for (const follower of followers) {
        follower.classList.add('ui-drag-reorder-follower');
      }
      source.draggable = true;
      undos.push(() => {
        element.classList.remove('ui-drag-reorder-item');
        for (const follower of followers) {
          follower.classList.remove('ui-drag-reorder-follower');
        }
        source.draggable = false;
      });
      listen(source, 'dragstart', (event) => startDrag(item, source, event));
      listen(source, 'dragend', endDrag);
    },
    isDragging: () => dragged !== null,
    clear,
    dispose: clear,
  };
}
