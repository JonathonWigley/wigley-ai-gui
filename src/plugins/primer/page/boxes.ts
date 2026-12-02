import type { BoxIdentity } from '../../../shared/page/editor-boxes';
import {
  activeForm,
  formById,
  sessionPaneView,
} from '../../../shared/page/session-forms';
import { MAX_PRIMER_ITEMS, type PrimerEntry } from '../contract';
import {
  cardRow,
  FEATURE_FIELDS,
  type OpenPrimer,
  type PrimerAction,
  type PrimerState,
  selectedEntry,
  type TextTarget,
} from './primer-state';

// One text box: the primer it belongs to and the field it edits.
export interface PrimerBox {
  primerId: string;
  target: TextTarget;
}

export function boxKey(box: PrimerBox): string {
  const { primerId, target } = box;
  switch (target.field) {
    case 'feature':
      return `${primerId}/feature/${target.name}`;
    case 'taskName':
      return `${primerId}/task/${target.entryId}/name`;
    case 'itemText':
      return `${primerId}/task/${target.entryId}/item/${target.item}/text`;
    case 'itemComment':
      return `${primerId}/task/${target.entryId}/item/${target.item}/comment`;
    case 'newItem':
      return `${primerId}/task/${target.entryId}/new-item`;
    case 'taskComment':
      return `${primerId}/task/${target.entryId}/comment`;
  }
}

// How the log names a box, e.g. `comment on item 2 of task 3`.
export function boxDescription(box: PrimerBox): string {
  const { target } = box;
  switch (target.field) {
    case 'feature':
      return target.name === 'notes'
        ? 'notes on the feature'
        : `${target.name} of the feature`;
    case 'taskName':
      return `name of task ${target.entryId}`;
    case 'itemText':
      return `text of item ${target.item} of task ${target.entryId}`;
    case 'itemComment':
      return `comment on item ${target.item} of task ${target.entryId}`;
    case 'newItem':
      return `new item on task ${target.entryId}`;
    case 'taskComment':
      return `comment on task ${target.entryId}`;
  }
}

// The primer's boxes, one primer's boxes to a form.
export const PRIMER_BOX_IDENTITY: BoxIdentity<PrimerBox> = {
  formIdOf: (box) => box.primerId,
  keyOf: boxKey,
  describe: boxDescription,
};

// The boxes the user can reach now, in Tab order: the active primer's
// boxes in `state.view`.
export function shownBoxes(state: PrimerState): PrimerBox[] {
  const primer = activeForm(state);
  return primer === null ? [] : boxesInView(primer, state.view);
}

// The boxes primer `primerId`'s view draws, focused or not: its boxes in the
// view its session's pane draws it in; none for a primer waiting behind its
// session's active primer, or the active primer under the cancel prompt.
export function primerViewBoxes(
  state: PrimerState,
  primerId: string,
): PrimerBox[] {
  const primer = formById(state, primerId);
  const isUnderPrompt =
    state.view === 'confirm' && state.activeFormId === primerId;
  return primer === undefined || isUnderPrompt
    ? []
    : boxesInView(primer, sessionPaneView(state, primerId, 'primer'));
}

// The boxes of the card the card row shows in view 'primer', none in any
// other view.
function boxesInView(
  primer: OpenPrimer,
  view: PrimerState['view'],
): PrimerBox[] {
  if (view !== 'primer') {
    return [];
  }
  const primerId = primer.formId;
  const row = cardRow(primer);
  const entry = selectedEntry(primer);
  if (row.kind === 'item') {
    return itemTargets(entry, row.item).map((target) => ({
      primerId,
      target,
    }));
  }
  if (entry === null) {
    return FEATURE_FIELDS.map(([name]) => ({
      primerId,
      target: { field: 'feature', name },
    }));
  }
  return taskTargets(entry).map((target) => ({ primerId, target }));
}

// What a task card's box edits.
export type TaskTarget = Extract<
  TextTarget,
  { field: 'taskName' | 'newItem' | 'taskComment' }
>;

// A task card's boxes, in card order: an extra task's name, the add-item box
// unless the task is full, then the task's comment.
export function taskTargets(entry: PrimerEntry): TaskTarget[] {
  const entryId = entry.id;
  const name: TaskTarget[] =
    entry.group === 'extra' ? [{ field: 'taskName', entryId }] : [];
  const newItem: TaskTarget[] = hasAddItemBox(entry)
    ? [{ field: 'newItem', entryId }]
    : [];
  return [...name, ...newItem, { field: 'taskComment', entryId }];
}

// What an item card's box edits.
export type ItemTarget = Extract<
  TextTarget,
  { field: 'itemText' | 'itemComment' }
>;

// Item `item`'s (1-based) card's boxes, in card order: the text of an item
// the user added, then the item's comment. `entry` null, as for a card row of
// a task the primer no longer holds, gives none.
export function itemTargets(
  entry: PrimerEntry | null,
  item: number,
): ItemTarget[] {
  const shown = entry?.items[item - 1];
  if (entry === null || shown === undefined) {
    return [];
  }
  const entryId = entry.id;
  const text: ItemTarget[] = shown.added
    ? [{ field: 'itemText', entryId, item }]
    : [];
  return [...text, { field: 'itemComment', entryId, item }];
}

// A task holding MAX_PRIMER_ITEMS items takes no more.
export function hasAddItemBox(entry: PrimerEntry): boolean {
  return entry.items.length < MAX_PRIMER_ITEMS;
}

// The text a box mounts with. Throws when the primer has no such task or
// item.
export function boxText(primer: OpenPrimer, target: TextTarget): string {
  if (target.field === 'feature') {
    return primer.feature[target.name];
  }
  if (target.field === 'newItem') {
    return primer.newItemTexts[target.entryId] ?? '';
  }
  const entry = primer.entries.find(
    (candidate) => candidate.id === target.entryId,
  );
  if (entry === undefined) {
    throw new Error(`primer ${primer.formId} has no task ${target.entryId}`);
  }
  switch (target.field) {
    case 'taskName':
      return entry.task;
    case 'taskComment':
      return entry.comment;
    case 'itemText':
    case 'itemComment': {
      const item = entry.items[target.item - 1];
      if (item === undefined) {
        throw new Error(
          `task ${entry.id} of primer ${primer.formId} has no item ${target.item}`,
        );
      }
      return target.field === 'itemText' ? item.text : item.comment;
    }
  }
}

// Shows the box's row in the active primer; null for a box of
// another primer or outside view 'primer'.
export function focusActionFor(
  state: PrimerState,
  box: PrimerBox,
): PrimerAction | null {
  const isActiveBox = state.activeFormId === box.primerId;
  if (!isActiveBox || state.view !== 'primer') {
    return null;
  }
  return { type: 'showTarget', formId: box.primerId, target: box.target };
}
