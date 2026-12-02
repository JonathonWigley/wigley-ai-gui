import {
  distanceToCalibrate,
  type HomeFilter,
  type LabelsCriterion,
  type LabelsExampleRow,
  type LabelsExampleView,
  type LabelsPlace,
  type LabelsState,
  type ReadsQueue,
  type ReadsQueueRow,
  type ReadView,
  type StateFilter,
} from '../contract';
import { moments } from './judge-model';
import type { LabelsBaseScope } from './layout/labels-kit';

// Where the page's keys act: the criteria list, the example list (the Read
// queue in Read mode), or the judge view (the read view in Read mode).
export type LabelsFocus = 'criteria' | 'examples' | 'judge';

// The note waiting to go with the next answer to `example` for `criterion`,
// or with the next read of `example` when `criterion` is null.
export interface PendingNote {
  criterion: string | null;
  example: string;
  text: string;
}

export interface LabelsPageState {
  // The `labels.state` slot's, criteria in main's order.
  status: LabelsState['status'];
  problem: string | null;
  need: number;
  criteria: readonly LabelsCriterion[];
  focus: LabelsFocus;
  // The cursor criterion's id.
  criterion: string | null;
  // The cursor criterion's examples, null while read.
  examples: readonly LabelsExampleRow[] | null;
  examplesProblem: string | null;
  // The cursor example's id.
  example: string | null;
  view: LabelsExampleView | null;
  viewProblem: string | null;
  home: HomeFilter;
  state: StateFilter;
  filter: string;
  pendingNote: PendingNote | null;
  // Whether What the judge reads is open; it holds across examples.
  isJudgeTextShown: boolean;
  // The moment the cursor is on, an index into the view's moments; null
  // before a step, and again for each example and each view read.
  moment: number | null;
  // An example to put under the cursor once a read shows it: the undo's
  // target, or a `selectExample` id not shown yet.
  pendingExample: string | null;
  // Whether `pendingExample` is an undo's target, which the first examples
  // read to land decides, shown, hidden or not cut; a failed read leaves it
  // waiting.
  isPendingUndo: boolean;
  // A place to put back, consumed once: a reloaded page's, or the cursor a
  // failed examples read cleared. Its criterion on the first slot value
  // holding it, its example on that criterion's first examples read; dropped
  // by the first ready slot value lacking its criterion.
  restore: { criterion: string | null; example: string | null } | null;
  // An undone example the filters hide; the view toasts and clears it.
  undoHidden: string | null;
  // An undone example the cursor criterion's read no longer holds, as it is
  // not cut for that criterion; the view toasts and clears it.
  undoNotCut: string | null;
  // A write is in flight.
  isWriting: boolean;
  // The Read row holds the criteria cursor; `criterion` is then null.
  isReading: boolean;
  // The Read queue, null until the first queue read lands.
  queue: ReadsQueue | null;
  queueProblem: string | null;
  // The queue cursor's example.
  readExample: string | null;
  readView: ReadView | null;
  readViewProblem: string | null;
  // A queue example to put under the queue cursor, consumed by the next queue
  // read: a reloaded place's, an undone read's the queue did not hold, or the
  // cursor a failed queue read cleared.
  readRestore: string | null;
}

export type LabelsAction =
  | { type: 'slot'; value: LabelsState }
  | {
      type: 'move';
      pane: 'criteria' | 'examples';
      to: 'down' | 'up' | 'top' | 'bottom';
    }
  | { type: 'selectCriterion'; id: string }
  | { type: 'selectExample'; id: string }
  | { type: 'examplesRead'; criterion: string; rows: LabelsExampleRow[] }
  | { type: 'examplesFailed'; criterion: string; problem: string }
  | {
      type: 'viewRead';
      criterion: string;
      example: string;
      view: LabelsExampleView;
    }
  | {
      type: 'viewFailed';
      criterion: string;
      example: string;
      problem: string;
    }
  // The Read row takes the criteria cursor.
  | { type: 'selectRead' }
  | { type: 'queueRead'; queue: ReadsQueue }
  | { type: 'queueFailed'; problem: string }
  | { type: 'readViewRead'; example: string; view: ReadView }
  | { type: 'readViewFailed'; example: string; problem: string }
  // After a read: clears the example's read note, and moves the queue cursor
  // to `next` only when the user has not moved since the write started.
  | {
      type: 'readWritten';
      example: string;
      next: string | null;
      hasUserMoved: boolean;
    }
  | { type: 'readUndone'; example: string; hasUserMoved: boolean }
  | { type: 'focus'; pane: LabelsFocus }
  | { type: 'cycleHome' }
  | { type: 'cycleState' }
  | { type: 'setHome'; home: HomeFilter }
  | { type: 'setState'; state: StateFilter }
  | { type: 'setFilter'; text: string }
  // The note box's text for the pair it opened on; empty clears that pair's
  // note. In Read mode it is a read note, whatever `criterion` says.
  | {
      type: 'setNote';
      criterion: string | null;
      example: string;
      text: string;
    }
  | { type: 'writeStarted' }
  | { type: 'writeEnded' }
  // After an answer, a keep or a drop: clears the pair's note unless
  // `keepsNote` (a keep sends none), and moves the cursor to `next` only when
  // the user has not moved since the write started.
  | {
      type: 'answered';
      criterion: string;
      example: string;
      next: string | null;
      hasUserMoved: boolean;
      keepsNote: boolean;
    }
  | {
      type: 'undone';
      criterion: string;
      example: string;
      hasUserMoved: boolean;
    }
  // The view showed an unshown undo's outcome: clears `undoHidden` and
  // `undoNotCut`.
  | { type: 'undoOutcomeShown' }
  | { type: 'toggleJudgeText' }
  | { type: 'stepMoment'; by: 1 | -1 }
  | { type: 'goToMoment'; index: number };

// The page's state before the first `labels.state` value arrives.
export const NO_LABELS_STATE: LabelsState = {
  status: 'loading',
  problem: null,
  need: 0,
  criteria: [],
};

// Every home and state filter value, in the order the cycle keys step
// through.
export const HOME_FILTERS: readonly HomeFilter[] = ['all', 'private', 'public'];

export const STATE_FILTERS: readonly StateFilter[] = [
  'toLabel',
  'labelled',
  'stale',
  'dropped',
  'all',
];

// The state a page starts in, with `place`'s filters set and its ids waiting
// to be put back: in Read mode its example waits for the first queue read. A
// place saved with no `read` field restores as grading.
export function initialLabelsPageState(
  place: LabelsPlace | null,
): LabelsPageState {
  const isReading = place?.read === true;
  return {
    status: NO_LABELS_STATE.status,
    problem: NO_LABELS_STATE.problem,
    need: NO_LABELS_STATE.need,
    criteria: NO_LABELS_STATE.criteria,
    focus: 'criteria',
    criterion: null,
    examples: null,
    examplesProblem: null,
    example: null,
    view: null,
    viewProblem: null,
    home: place?.home ?? 'all',
    state: place?.state ?? 'toLabel',
    filter: place?.filter ?? '',
    pendingNote: null,
    isJudgeTextShown: false,
    moment: null,
    pendingExample: null,
    isPendingUndo: false,
    restore:
      place === null || place.criterion === null || isReading
        ? null
        : { criterion: place.criterion, example: place.example },
    undoHidden: null,
    undoNotCut: null,
    isWriting: false,
    isReading,
    queue: null,
    queueProblem: null,
    readExample: null,
    readView: null,
    readViewProblem: null,
    readRestore: isReading ? (place?.example ?? null) : null,
  };
}

// The base scope the keys take in `focus`'s pane: Read mode's examples pane
// is the queue and its judge pane the read view.
export function scopeOf(
  focus: LabelsFocus,
  isReading: boolean,
): LabelsBaseScope {
  if (!isReading) {
    return focus;
  }
  switch (focus) {
    case 'criteria':
      return 'criteria';
    case 'examples':
      return 'queue';
    case 'judge':
      return 'read';
  }
}

// How many more unlabelled test examples `criterion` needs than its pool
// holds to calibrate; 0 when the pool holds enough. A not-applicable or a
// bad answer on the test split uses up its example.
export function poolShortfall(
  criterion: LabelsCriterion,
  need: number,
): number {
  const { yes, no, na, bad } = criterion.labels.test;
  const unlabelledTest = Math.max(0, criterion.pool.test - yes - no - na - bad);
  return Math.max(0, distanceToCalibrate(criterion, need) - unlabelledTest);
}

// Whether `row` waits for an answer: kept, with no current label, a stale
// one or one waiting to be re-confirmed.
export function needsLabel(row: LabelsExampleRow): boolean {
  return (
    row.dropped === null && (row.label === null || row.stale || row.reconfirm)
  );
}

// The cursor criterion's examples the three filters show, in doc-trial's
// order; none while they are read. The text filter is a trimmed,
// case-insensitive substring of the id.
export function visibleExamples(state: LabelsPageState): LabelsExampleRow[] {
  const query = state.filter.trim().toLowerCase();
  return (state.examples ?? []).filter(
    (row) =>
      isHomeShown(row, state.home) &&
      isStateShown(row, state.state) &&
      row.id.toLowerCase().includes(query),
  );
}

// The first row after `fromId` in `rows` that needs a label, wrapping to the
// start; null when none other does. A `fromId` not in `rows` searches from
// the start.
export function nextToLabel(
  rows: readonly LabelsExampleRow[],
  fromId: string,
): string | null {
  const from = rows.findIndex((row) => row.id === fromId);
  for (let step = 1; step <= rows.length; step += 1) {
    const row = rows[(from + step) % rows.length];
    if (row.id !== fromId && needsLabel(row)) {
      return row.id;
    }
  }
  return null;
}

// The first queue row after `fromId` in `rows` not read yet, wrapping to the
// start; null when none other is. A `fromId` not in `rows` searches from the
// start.
export function nextUnread(
  rows: readonly ReadsQueueRow[],
  fromId: string,
): string | null {
  const from = rows.findIndex((row) => row.id === fromId);
  for (let step = 1; step <= rows.length; step += 1) {
    const row = rows[(from + step) % rows.length];
    if (row.id !== fromId && row.read === null) {
      return row.id;
    }
  }
  return null;
}

// The part of `state` a page reload puts back: a place still waiting to be
// put back stands for the ids. In Read mode the example is the queue
// cursor's, or the queue example still waiting for a queue read.
export function placeOf(state: LabelsPageState): LabelsPlace {
  const ids = state.isReading
    ? { criterion: null, example: state.readRestore ?? state.readExample }
    : (state.restore ?? {
        criterion: state.criterion,
        example: state.example,
      });
  return {
    criterion: ids.criterion,
    example: ids.example,
    read: state.isReading,
    home: state.home,
    state: state.state,
    filter: state.filter,
  };
}

// The criterion and example under the cursors.
export interface CursorPair {
  criterion: string;
  example: string;
}

// The criterion and example under the cursors; null while either is none.
export function cursorPair(state: LabelsPageState): CursorPair | null {
  const { criterion, example } = state;
  return criterion === null || example === null ? null : { criterion, example };
}

// The example an undo waits to put under the cursor; null while none waits.
export function waitingUndo(state: LabelsPageState): string | null {
  return state.isPendingUndo ? state.pendingExample : null;
}

// The pending note's text when it is for `pair`; null otherwise.
export function noteFor(
  state: LabelsPageState,
  pair: CursorPair,
): string | null {
  const note = state.pendingNote;
  return note !== null && isNoteFor(note, pair.criterion, pair.example)
    ? note.text
    : null;
}

// The pending note's text when it is a read note for `example`; null
// otherwise.
export function readNoteFor(
  state: LabelsPageState,
  example: string,
): string | null {
  const note = state.pendingNote;
  return note !== null && isNoteFor(note, null, example) ? note.text : null;
}

// The cursor example's row as read, shown or not; null with none.
export function cursorRow(state: LabelsPageState): LabelsExampleRow | null {
  return state.examples?.find((row) => row.id === state.example) ?? null;
}

// Why the examples pane shows no rows, for its empty line; null while a row
// shows, and while no criterion exists to pick.
export type EmptyReason = 'reading' | 'failed' | 'noExamples' | 'filtered';

// Why the Read queue shows no row: read, failed, or empty; null while it
// shows rows.
export type QueueEmptyReason = 'queueReading' | 'queueFailed' | 'queueEmpty';

export function queueEmptyReason(
  state: LabelsPageState,
): QueueEmptyReason | null {
  if (state.queueProblem !== null) {
    return 'queueFailed';
  }
  if (state.queue === null) {
    return 'queueReading';
  }
  return state.queue.examples.length === 0 ? 'queueEmpty' : null;
}

// Whether every read the cursors wait on has landed or failed: in Read mode
// the queue and the queue cursor's view, else the cursor criterion's
// examples and the cursor example's view.
export function isCursorSettled(state: LabelsPageState): boolean {
  if (state.isReading) {
    const isQueueSettled = state.queue !== null || state.queueProblem !== null;
    const isViewSettled =
      state.readExample === null ||
      state.readView !== null ||
      state.readViewProblem !== null;
    return isQueueSettled && isViewSettled;
  }
  if (state.criterion === null) {
    return true;
  }
  const isExamplesSettled =
    state.examples !== null || state.examplesProblem !== null;
  const isViewSettled =
    state.example === null || state.view !== null || state.viewProblem !== null;
  return isExamplesSettled && isViewSettled;
}

export function emptyReason(state: LabelsPageState): EmptyReason | null {
  if (state.criteria.length === 0) {
    return null;
  }
  if (state.examplesProblem !== null) {
    return 'failed';
  }
  if (state.examples === null) {
    return 'reading';
  }
  if (state.examples.length === 0) {
    return 'noExamples';
  }
  return visibleExamples(state).length === 0 ? 'filtered' : null;
}

export function labelsReducer(
  state: LabelsPageState,
  action: LabelsAction,
): LabelsPageState {
  switch (action.type) {
    case 'slot':
      return slotChanged(state, action.value);
    case 'move':
      if (action.pane === 'criteria') {
        return moveCriterion(state, action.to);
      }
      return state.isReading
        ? moveQueue(state, action.to)
        : moveExample(state, action.to);
    case 'selectCriterion':
      return state.criteria.some((each) => each.id === action.id)
        ? {
            ...withCriterion(leftRead(state), action.id),
            restore: null,
            pendingExample: null,
            isPendingUndo: false,
          }
        : state;
    case 'selectExample':
      return state.isReading
        ? selectQueueExample(state, action.id)
        : selectExample(state, action.id);
    case 'selectRead':
      return readRowSelected(state);
    case 'queueRead':
      return state.isReading ? queueRead(state, action.queue) : state;
    case 'queueFailed':
      return state.isReading
        ? {
            ...state,
            queue: null,
            queueProblem: action.problem,
            readRestore: state.readRestore ?? state.readExample,
            ...withReadExample(state, null),
          }
        : state;
    case 'readViewRead':
      return isReadCursor(state, action.example)
        ? { ...state, readView: action.view, readViewProblem: null }
        : state;
    case 'readViewFailed':
      return isReadCursor(state, action.example)
        ? { ...state, readView: null, readViewProblem: action.problem }
        : state;
    case 'readWritten': {
      const pendingNote = isNoteFor(state.pendingNote, null, action.example)
        ? null
        : state.pendingNote;
      const isMoved = !action.hasUserMoved && action.next !== null;
      return {
        ...state,
        pendingNote,
        ...(isMoved ? withReadExample(state, action.next) : {}),
      };
    }
    case 'readUndone':
      return action.hasUserMoved ? state : readUndone(state, action.example);
    case 'examplesRead':
      return action.criterion === state.criterion
        ? examplesRead(state, action.rows)
        : state;
    case 'examplesFailed':
      return action.criterion === state.criterion
        ? {
            ...state,
            examples: null,
            examplesProblem: action.problem,
            restore: state.restore ?? {
              criterion: state.criterion,
              example: state.example,
            },
            ...withExample(state, null),
          }
        : state;
    case 'viewRead':
      return isCursorPair(state, action.criterion, action.example)
        ? { ...state, view: action.view, viewProblem: null, moment: null }
        : state;
    case 'viewFailed':
      return isCursorPair(state, action.criterion, action.example)
        ? { ...state, view: null, viewProblem: action.problem }
        : state;
    case 'focus':
      return state.focus === action.pane
        ? state
        : { ...state, focus: action.pane };
    case 'cycleHome':
      return refiltered(state, { home: cycled(HOME_FILTERS, state.home) });
    case 'cycleState':
      return refiltered(state, {
        state: cycled(STATE_FILTERS, state.state),
      });
    case 'setHome':
      return refiltered(state, { home: action.home });
    case 'setState':
      return refiltered(state, { state: action.state });
    case 'setFilter':
      return refiltered(state, { filter: action.text });
    case 'setNote':
      return setNote(state, action);
    case 'writeStarted':
      return { ...state, isWriting: true };
    case 'writeEnded':
      return { ...state, isWriting: false };
    case 'answered': {
      const isNoteCleared =
        !action.keepsNote &&
        isNoteFor(state.pendingNote, action.criterion, action.example);
      const pendingNote = isNoteCleared ? null : state.pendingNote;
      const isMoved = !action.hasUserMoved && action.next !== null;
      return {
        ...state,
        pendingNote,
        ...(isMoved ? withExample(state, action.next) : {}),
      };
    }
    case 'undone':
      return action.hasUserMoved ? state : undone(state, action);
    case 'undoOutcomeShown':
      return { ...state, undoHidden: null, undoNotCut: null };
    case 'toggleJudgeText':
      return { ...state, isJudgeTextShown: !state.isJudgeTextShown };
    case 'stepMoment':
      return { ...state, moment: steppedMoment(state, action.by) };
    case 'goToMoment':
      return action.index >= 0 && action.index < momentCount(state)
        ? { ...state, moment: action.index }
        : state;
  }
}

// How many moments the cursor example's view holds; none while it is read.
export function momentCount(state: LabelsPageState): number {
  return state.view === null ? 0 : moments(state.view.evidence).length;
}

// The moment a step `by` reaches: from none, the first or the last; else
// one along, clamped at both ends; none while the view holds no moment.
function steppedMoment(state: LabelsPageState, by: 1 | -1): number | null {
  const count = momentCount(state);
  if (count === 0) {
    return null;
  }
  if (state.moment === null) {
    return by === 1 ? 0 : count - 1;
  }
  return clampIndex(state.moment + by, count);
}

function isHomeShown(row: LabelsExampleRow, home: HomeFilter): boolean {
  switch (home) {
    case 'all':
      return true;
    case 'private':
      return row.private;
    case 'public':
      return !row.private;
  }
}

function isStateShown(row: LabelsExampleRow, filter: StateFilter): boolean {
  const isKept = row.dropped === null;
  switch (filter) {
    case 'toLabel':
      return needsLabel(row);
    case 'labelled':
      return isKept && row.label !== null && !row.stale && !row.reconfirm;
    case 'stale':
      return isKept && (row.stale || row.reconfirm);
    case 'dropped':
      return !isKept;
    case 'all':
      return true;
  }
}

function cycled<T>(cycle: readonly T[], value: T): T {
  return cycle[(cycle.indexOf(value) + 1) % cycle.length];
}

function clampIndex(index: number, count: number): number {
  return Math.max(0, Math.min(count - 1, index));
}

function isCursorPair(
  state: LabelsPageState,
  criterion: string,
  example: string,
): boolean {
  return state.criterion === criterion && state.example === example;
}

// Whether `note` is the one for `criterion` and `example`; a null
// `criterion` asks for the read note.
function isNoteFor(
  note: PendingNote | null,
  criterion: string | null,
  example: string,
): boolean {
  return (
    note !== null && note.criterion === criterion && note.example === example
  );
}

function isReadCursor(state: LabelsPageState, example: string): boolean {
  return state.isReading && state.readExample === example;
}

// The queue cursor on `example`, its read view cleared when it moved.
function withReadExample(
  state: LabelsPageState,
  example: string | null,
): Pick<LabelsPageState, 'readExample' | 'readView' | 'readViewProblem'> {
  if (example === state.readExample) {
    return {
      readExample: state.readExample,
      readView: state.readView,
      readViewProblem: state.readViewProblem,
    };
  }
  return { readExample: example, readView: null, readViewProblem: null };
}

// The Read row on the criteria cursor: no criterion, so no criterion's
// examples or view are read meanwhile, and no place, example or undo waits.
function readRowSelected(state: LabelsPageState): LabelsPageState {
  if (state.isReading) {
    return state;
  }
  return { ...withCriterion(state, null), isReading: true, restore: null };
}

// Read mode left; the queue, its cursor and its view are kept for the next
// visit.
function leftRead(state: LabelsPageState): LabelsPageState {
  return state.isReading ? { ...state, isReading: false } : state;
}

// The queue read: the cursor on a waiting example the queue holds (consumed
// either way), else on its example while the queue holds it, else on the
// first row not read yet, else the first row; none for an empty queue.
function queueRead(state: LabelsPageState, queue: ReadsQueue): LabelsPageState {
  const rows = queue.examples;
  const isHeld = (id: string | null) =>
    id !== null && rows.some((row) => row.id === id);
  let cursor: string | null;
  if (isHeld(state.readRestore)) {
    cursor = state.readRestore;
  } else if (isHeld(state.readExample)) {
    cursor = state.readExample;
  } else {
    cursor = (rows.find((row) => row.read === null) ?? rows[0])?.id ?? null;
  }
  return {
    ...state,
    queue,
    queueProblem: null,
    readRestore: null,
    ...withReadExample(state, cursor),
  };
}

// The queue rows' ids, none before the first queue read.
function queueIds(state: LabelsPageState): string[] {
  return (state.queue?.examples ?? []).map((row) => row.id);
}

// A user's move of the queue cursor.
function moveQueue(
  state: LabelsPageState,
  to: 'down' | 'up' | 'top' | 'bottom',
): LabelsPageState {
  const id = stepped(queueIds(state), state.readExample, to);
  if (id === null || id === state.readExample) {
    return state;
  }
  return { ...state, ...withReadExample(state, id) };
}

// The queue cursor on `id` when the queue holds it; else nothing changes.
function selectQueueExample(
  state: LabelsPageState,
  id: string,
): LabelsPageState {
  return queueIds(state).includes(id)
    ? { ...state, ...withReadExample(state, id) }
    : state;
}

// Returns the queue cursor to the undone read's example, at once when the
// queue holds it, else on the next queue read.
function readUndone(state: LabelsPageState, example: string): LabelsPageState {
  return queueIds(state).includes(example)
    ? { ...state, ...withReadExample(state, example) }
    : { ...state, readRestore: example };
}

// The example cursor on `example`, its view and moment cleared when it moved.
function withExample(
  state: LabelsPageState,
  example: string | null,
): Pick<LabelsPageState, 'example' | 'view' | 'viewProblem' | 'moment'> {
  if (example === state.example) {
    return {
      example: state.example,
      view: state.view,
      viewProblem: state.viewProblem,
      moment: state.moment,
    };
  }
  return { example, view: null, viewProblem: null, moment: null };
}

// The criterion cursor on `criterion`; a move clears its examples and the
// example cursor, to be read again.
function withCriterion(
  state: LabelsPageState,
  criterion: string | null,
): LabelsPageState {
  if (criterion === state.criterion) {
    return state;
  }
  return {
    ...state,
    criterion,
    examples: null,
    examplesProblem: null,
    example: null,
    view: null,
    viewProblem: null,
    moment: null,
    pendingExample: null,
    isPendingUndo: false,
    undoHidden: null,
    undoNotCut: null,
  };
}

// The slot's criteria in its order. The cursor keeps its criterion while the
// slot holds it, else takes the slot's first; a place waiting to be put back
// takes its criterion from the first slot value holding it, and is dropped by
// a ready one lacking it. The Read row keeps the cursor, with no criterion.
function slotChanged(
  state: LabelsPageState,
  value: LabelsState,
): LabelsPageState {
  const next: LabelsPageState = {
    ...state,
    status: value.status,
    problem: value.problem,
    need: value.need,
    criteria: value.criteria,
  };
  if (state.isReading) {
    return next;
  }
  const ids = value.criteria.map((each) => each.id);
  const restored = state.restore?.criterion ?? null;
  if (restored !== null && ids.includes(restored)) {
    return withCriterion(next, restored);
  }
  const isKept = state.criterion !== null && ids.includes(state.criterion);
  const criterion = isKept ? state.criterion : (ids[0] ?? null);
  const moved = withCriterion(next, criterion);
  const isRestoreLost = restored !== null && value.status === 'ready';
  return isRestoreLost ? { ...moved, restore: null } : moved;
}

// A user's move of the criterion cursor, which drops a waiting place. The
// Read row sits above the first criterion: `top`, or `up` from the first,
// reaches it, and from it `down` goes to the first criterion and `bottom` to
// the last.
function moveCriterion(
  state: LabelsPageState,
  to: 'down' | 'up' | 'top' | 'bottom',
): LabelsPageState {
  const ids = state.criteria.map((each) => each.id);
  if (state.isReading) {
    const id = to === 'down' ? ids[0] : to === 'bottom' ? ids.at(-1) : null;
    return id === null || id === undefined
      ? state
      : { ...withCriterion(leftRead(state), id), restore: null };
  }
  const isAtTheFirst = state.criterion === null || state.criterion === ids[0];
  if (to === 'top' || (to === 'up' && isAtTheFirst)) {
    return readRowSelected(state);
  }
  const id = stepped(ids, state.criterion, to);
  if (id === null || id === state.criterion) {
    return state;
  }
  return { ...withCriterion(state, id), restore: null };
}

// A user's move of the example cursor, which clears a waiting example.
function moveExample(
  state: LabelsPageState,
  to: 'down' | 'up' | 'top' | 'bottom',
): LabelsPageState {
  const ids = visibleExamples(state).map((row) => row.id);
  const id = stepped(ids, state.example, to);
  if (id === null || id === state.example) {
    return state;
  }
  return {
    ...state,
    ...withExample(state, id),
    pendingExample: null,
    isPendingUndo: false,
  };
}

// The id a move toward `to` reaches from `from` among `ids`, clamped at each
// end; null with no ids.
function stepped(
  ids: readonly string[],
  from: string | null,
  to: 'down' | 'up' | 'top' | 'bottom',
): string | null {
  if (ids.length === 0) {
    return null;
  }
  const index = from === null ? -1 : ids.indexOf(from);
  switch (to) {
    case 'down':
      return ids[clampIndex(index + 1, ids.length)];
    case 'up':
      return ids[clampIndex(index - 1, ids.length)];
    case 'top':
      return ids[0];
    case 'bottom':
      return ids[ids.length - 1];
  }
}

// The cursor on `id` when it shows; else `id` waits for a read that shows it.
function selectExample(state: LabelsPageState, id: string): LabelsPageState {
  const isShown = visibleExamples(state).some((row) => row.id === id);
  if (!isShown) {
    return { ...state, pendingExample: id, isPendingUndo: false };
  }
  return {
    ...state,
    ...withExample(state, id),
    pendingExample: null,
    isPendingUndo: false,
  };
}

// The cursor criterion's examples, read. A waiting example takes the cursor
// when it shows; an undo's target that does not show is set as not cut when
// the rows lack it, else as hidden. A
// waiting place puts its example back when it shows, and is consumed either
// way. Else the cursor keeps its row, or takes the first row to label on a
// first read, or the row now at its old place.
function examplesRead(
  state: LabelsPageState,
  rows: LabelsExampleRow[],
): LabelsPageState {
  let next: LabelsPageState = {
    ...state,
    examples: rows,
    examplesProblem: null,
  };
  const shownIds = visibleExamples(next).map((row) => row.id);
  const isShown = (id: string | null) => id !== null && shownIds.includes(id);
  const restored = state.restore?.example ?? null;
  const isRestoreRead = state.restore?.criterion === state.criterion;
  if (isRestoreRead) {
    next = { ...next, restore: null };
  }
  if (isShown(state.pendingExample)) {
    return {
      ...next,
      ...withExample(state, state.pendingExample),
      pendingExample: null,
      isPendingUndo: false,
    };
  }
  if (state.isPendingUndo) {
    const undoneExample = state.pendingExample;
    const isCut = rows.some((row) => row.id === undoneExample);
    next = {
      ...next,
      pendingExample: null,
      isPendingUndo: false,
      undoHidden: isCut ? undoneExample : null,
      undoNotCut: isCut ? null : undoneExample,
    };
  }
  if (isRestoreRead && isShown(restored)) {
    return { ...next, ...withExample(state, restored) };
  }
  return { ...next, ...withExample(state, keptExample(state, next)) };
}

// Where the example cursor goes after its list changed from `previous` to
// `next`: its row while it shows; the first row to label, else the first
// row, when it had none; else the row now at its old place, else the last.
function keptExample(
  previous: LabelsPageState,
  next: LabelsPageState,
): string | null {
  const rows = visibleExamples(next);
  if (previous.example === null) {
    return (rows.find(needsLabel) ?? rows[0])?.id ?? null;
  }
  if (rows.some((row) => row.id === previous.example)) {
    return previous.example;
  }
  const previousIndex = visibleExamples(previous).findIndex(
    (row) => row.id === previous.example,
  );
  return rows[clampIndex(Math.max(previousIndex, 0), rows.length)]?.id ?? null;
}

// The filters changed by `change`; the example cursor moves as `keptExample`
// says.
function refiltered(
  state: LabelsPageState,
  change: Partial<Pick<LabelsPageState, 'home' | 'state' | 'filter'>>,
): LabelsPageState {
  const next: LabelsPageState = { ...state, ...change };
  return { ...next, ...withExample(state, keptExample(state, next)) };
}

// One note waits at a time, a label note or a read note: a note for another
// pair replaces it; empty text clears the pair's own note and leaves another
// pair's. In Read mode the note is a read note.
function setNote(
  state: LabelsPageState,
  action: { criterion: string | null; example: string; text: string },
): LabelsPageState {
  const text = action.text.trim();
  const criterion = state.isReading ? null : action.criterion;
  if (text !== '') {
    return {
      ...state,
      pendingNote: { criterion, example: action.example, text },
    };
  }
  return isNoteFor(state.pendingNote, criterion, action.example)
    ? { ...state, pendingNote: null }
    : state;
}

// Returns the cursor to the undone example: its criterion selected when it
// is another, Read mode left, and the example waiting for that criterion's
// next read.
function undone(
  state: LabelsPageState,
  action: { criterion: string; example: string },
): LabelsPageState {
  const isListed = state.criteria.some((each) => each.id === action.criterion);
  const left = leftRead(state);
  const selected = isListed ? withCriterion(left, action.criterion) : left;
  return {
    ...selected,
    restore: null,
    pendingExample: action.example,
    isPendingUndo: true,
    undoHidden: null,
    undoNotCut: null,
  };
}
