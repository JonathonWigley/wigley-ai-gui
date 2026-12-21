import { describe, expect, it } from 'vitest';
import type {
  EvidenceItem,
  LabelCounts,
  LabelsCriterion,
  LabelsExampleRow,
  LabelsExampleView,
  LabelsPlace,
  LabelsState,
  ReadsQueue,
  ReadsQueueRow,
  ReadVerdict,
  ReadView,
} from '../contract';
import {
  initialLabelsPageState,
  isCursorSettled,
  type LabelsAction,
  type LabelsPageState,
  labelsReducer,
  nextToLabel,
  nextUnread,
  noteFor,
  placeOf,
  poolShortfall,
  queueEmptyReason,
  readNoteFor,
  scopeOf,
  visibleExamples,
} from './labels-state';

const NEED = 30;

function criterion(
  id: string,
  test: Partial<LabelCounts>,
  poolTest = 100,
  dev: Partial<LabelCounts> = {},
): LabelsCriterion {
  return {
    id,
    status: 'active',
    pool: { test: poolTest, dev: 20 },
    labels: {
      test: { yes: 0, no: 0, na: 0, bad: 0, ...test },
      dev: { yes: 0, no: 0, na: 0, bad: 0, ...dev },
    },
    stale: 0,
    dropped: 0,
    bad: {
      total: 0,
      byReason: { instruction: 0, 'no-moment': 0, cut: 0, other: 0 },
    },
    reconfirm: 0,
    calibration: null,
  };
}

const NEAR = criterion('a-near', { yes: 28, no: 29 });
const FAR = criterion('b-far', { yes: 2, no: 0 });

function row(
  id: string,
  overrides: Partial<LabelsExampleRow> = {},
): LabelsExampleRow {
  return {
    id,
    private: false,
    split: 'test',
    label: null,
    stale: false,
    staleReason: null,
    reconfirm: false,
    flags: { noMoment: false, override: false },
    dropped: null,
    task: `${id} task`,
    ...overrides,
  };
}

// e1 and e2 unlabelled, e3 labelled, e4 stale: `toLabel` shows e1, e2, e4.
const ROWS = [
  row('e1'),
  row('e2'),
  row('e3', { label: 'yes' }),
  row('e4', { label: 'no', stale: true }),
];

function ready(criteria: LabelsCriterion[] = [NEAR, FAR]): LabelsState {
  return { status: 'ready', problem: null, need: NEED, criteria };
}

function reduce(
  state: LabelsPageState,
  ...actions: LabelsAction[]
): LabelsPageState {
  return actions.reduce(labelsReducer, state);
}

// A page that took the slot `ready()`, its cursor on a-near, from `initialPlace`.
function started(initialPlace: LabelsPlace | null = null): LabelsPageState {
  return reduce(initialLabelsPageState(initialPlace), {
    type: 'slot',
    value: ready(),
  });
}

function read(rows: LabelsExampleRow[], criterionId = 'a-near'): LabelsAction {
  return { type: 'examplesRead', criterion: criterionId, rows };
}

// a-near's `ROWS` read, the cursor on e1.
function readNear(): LabelsPageState {
  return reduce(started(), read(ROWS));
}

// A user message, item `n`, a moment when `focus` is set.
function said(n: number, focus: boolean): EvidenceItem {
  return {
    n,
    turn: 1,
    kind: 'message',
    judged: true,
    focus,
    task: false,
    text: `message ${n}`,
    call: null,
    form: null,
  };
}

function view(
  example: string,
  evidence: EvidenceItem[] = [],
): LabelsExampleView {
  return {
    criterion: {
      id: 'a-near',
      body: 'body',
      question: 'question',
      yesWhen: [],
      noWhen: [],
      lookAt: null,
      notFor: null,
      focus: [],
      status: 'active',
      previousBody: null,
    },
    example: {
      id: example,
      private: false,
      split: 'test',
      dropped: null,
      task: 'task',
    },
    evidence,
    flags: { noMoment: false, override: null },
    text: 'text',
    textSha: '',
    label: null,
  };
}

function place(overrides: Partial<LabelsPlace> = {}): LabelsPlace {
  return {
    criterion: null,
    example: null,
    read: false,
    home: 'all',
    state: 'toLabel',
    filter: '',
    ...overrides,
  };
}

function queueRow(
  id: string,
  verdict: ReadVerdict | null = null,
): ReadsQueueRow {
  return {
    id,
    private: false,
    task: `${id} task`,
    read: verdict === null ? null : { verdict, at: '2026-11-30T10:00:00Z' },
  };
}

function queue(rows: ReadsQueueRow[]): ReadsQueue {
  return {
    target: 40,
    read: rows.filter((each) => each.read !== null).length,
    kinds: { count: 0, groupedAt: null, addedInLast10: null },
    examples: rows,
  };
}

function readView(example: string): ReadView {
  return {
    example: {
      id: example,
      private: false,
      split: 'test',
      dropped: null,
      task: 'task',
    },
    evidence: [],
    read: null,
  };
}

// q2 is read, q1, q3 and q4 are not.
const QUEUE = [
  queueRow('q1'),
  queueRow('q2', 'fine'),
  queueRow('q3'),
  queueRow('q4'),
];

function queueRead(rows: ReadsQueueRow[] = QUEUE): LabelsAction {
  return { type: 'queueRead', queue: queue(rows) };
}

// a-near's rows read, then the Read row with `QUEUE` read, the queue cursor
// on q1.
function reading(): LabelsPageState {
  return reduce(readNear(), { type: 'selectRead' }, queueRead());
}

describe('labels page state helpers', () => {
  it('slot_KeepsTheSlotsOrder', () => {
    const state = reduce(initialLabelsPageState(null), {
      type: 'slot',
      value: ready([FAR, NEAR]),
    });

    expect(state.criteria.map((each) => each.id)).toEqual(['b-far', 'a-near']);
  });

  it.each([
    { name: 'enough pool', test: { yes: 28, no: 29 }, pool: 100, short: 0 },
    { name: 'short pool', test: { yes: 10, no: 12 }, pool: 27, short: 33 },
    {
      name: 'n/a used up',
      test: { yes: 10, no: 12, na: 5 },
      pool: 27,
      short: 38,
    },
    {
      name: 'test bad used up',
      test: { yes: 10, no: 12, bad: 4 },
      pool: 27,
      short: 37,
    },
    {
      name: 'dev bad leaves it',
      test: { yes: 10, no: 12 },
      dev: { bad: 4 },
      pool: 27,
      short: 33,
    },
  ])('poolShortfall_$name', ({ test, pool, short, ...rest }) => {
    const dev = 'dev' in rest ? rest.dev : {};

    expect(poolShortfall(criterion('c', test, pool, dev), NEED)).toBe(short);
  });

  // e1 public unlabelled, e2 private yes, e3 public stale, e4 private dropped
  // with an old label, Ab-5 private unlabelled, e6 public yes waiting to be
  // re-confirmed, e7 public bad.
  const FILTER_ROWS = [
    row('e1'),
    row('e2', { private: true, label: 'yes' }),
    row('e3', { label: 'no', stale: true }),
    row('e4', { private: true, label: 'yes', dropped: 'broken' }),
    row('Ab-5', { private: true }),
    row('e6', { label: 'yes', reconfirm: true }),
    row('e7', { label: 'bad' }),
  ];

  it.each([
    { filters: { state: 'toLabel' }, ids: ['e1', 'e3', 'Ab-5', 'e6'] },
    { filters: { state: 'labelled' }, ids: ['e2', 'e7'] },
    { filters: { state: 'stale' }, ids: ['e3', 'e6'] },
    { filters: { state: 'dropped' }, ids: ['e4'] },
    {
      filters: { state: 'all' },
      ids: ['e1', 'e2', 'e3', 'e4', 'Ab-5', 'e6', 'e7'],
    },
    { filters: { state: 'all', home: 'private' }, ids: ['e2', 'e4', 'Ab-5'] },
    {
      filters: { state: 'all', home: 'public' },
      ids: ['e1', 'e3', 'e6', 'e7'],
    },
    { filters: { state: 'all', filter: ' aB ' }, ids: ['Ab-5'] },
    {
      filters: { state: 'toLabel', home: 'public', filter: '3' },
      ids: ['e3'],
    },
  ] as const)('visibleExamples_$filters', ({ filters, ids }) => {
    const state = {
      ...reduce(started(), read(FILTER_ROWS)),
      home: 'all' as const,
      filter: '',
      ...filters,
    };

    expect(visibleExamples(state).map((each) => each.id)).toEqual(ids);
  });

  // e1 and e4 need a label; e3 is dropped.
  const NEXT_ROWS = [
    row('e1'),
    row('e2', { label: 'yes' }),
    row('e3', { dropped: 'broken' }),
    row('e4'),
    row('e5', { label: 'no' }),
  ];

  it.each([
    { name: 'next after', rows: NEXT_ROWS, from: 'e1', next: 'e4' },
    { name: 'wrap', rows: NEXT_ROWS, from: 'e4', next: 'e1' },
    { name: 'dropped skipped', rows: NEXT_ROWS, from: 'e2', next: 'e4' },
    { name: 'from not in rows', rows: NEXT_ROWS, from: 'zz', next: 'e1' },
    {
      name: 'from row skipped',
      rows: [row('e1'), row('e2', { label: 'yes' })],
      from: 'e1',
      next: null,
    },
    {
      name: 'none left',
      rows: [row('e1', { label: 'yes' }), row('e2', { label: 'no' })],
      from: 'e2',
      next: null,
    },
    {
      name: 're-confirm waiting',
      rows: [
        row('e1', { label: 'yes' }),
        row('e2', { label: 'bad' }),
        row('e3', { label: 'no', reconfirm: true }),
      ],
      from: 'e1',
      next: 'e3',
    },
  ])('nextToLabel_$name', ({ rows, from, next }) => {
    expect(nextToLabel(rows, from)).toBe(next);
  });

  it.each([
    {
      name: 'the queue not read',
      state: () => reduce(readNear(), { type: 'selectRead' }),
      reason: 'queueReading',
    },
    {
      name: 'the queue failed',
      state: () =>
        reduce(
          readNear(),
          { type: 'selectRead' },
          {
            type: 'queueFailed',
            problem: 'unreadable',
          },
        ),
      reason: 'queueFailed',
    },
    {
      name: 'the queue empty',
      state: () => reduce(readNear(), { type: 'selectRead' }, queueRead([])),
      reason: 'queueEmpty',
    },
    { name: 'rows showing', state: reading, reason: null },
  ] as const)('queueEmptyReason_$name', ({ state, reason }) => {
    expect(queueEmptyReason(state())).toBe(reason);
  });

  it.each([
    {
      name: 'the queue not read',
      state: () => reduce(readNear(), { type: 'selectRead' }),
      isSettled: false,
    },
    {
      name: 'the queue read, the cursor view not',
      state: reading,
      isSettled: false,
    },
    {
      name: 'the cursor view read',
      state: () =>
        reduce(reading(), {
          type: 'readViewRead',
          example: 'q1',
          view: readView('q1'),
        }),
      isSettled: true,
    },
    {
      name: 'the cursor view failed',
      state: () =>
        reduce(reading(), {
          type: 'readViewFailed',
          example: 'q1',
          problem: 'unreadable',
        }),
      isSettled: true,
    },
  ])('isCursorSettled_InReadMode_$name', ({ state, isSettled }) => {
    expect(isCursorSettled(state())).toBe(isSettled);
  });

  it('placeOf_HoldsOnlyTheIdsAndFilters', () => {
    const state = reduce(
      readNear(),
      { type: 'setHome', home: 'public' },
      { type: 'setFilter', text: 'e' },
      {
        type: 'viewRead',
        criterion: 'a-near',
        example: 'e1',
        view: view('e1'),
      },
      { type: 'setNote', criterion: 'a-near', example: 'e1', text: 'secret' },
    );

    expect(placeOf(state)).toEqual({
      criterion: 'a-near',
      example: 'e1',
      read: false,
      home: 'public',
      state: 'toLabel',
      filter: 'e',
    });
  });
});

describe('labelsReducer', () => {
  it.each([
    { name: 'kept', criteria: [FAR, NEAR], cursor: 'a-near' },
    { name: 'moved to the first', criteria: [FAR], cursor: 'b-far' },
  ])('slot_CriterionCursor_$name', ({ criteria, cursor }) => {
    const state = reduce(started(), { type: 'slot', value: ready(criteria) });

    expect(state.criterion).toBe(cursor);
  });

  it('examplesRead_ForAnotherCriterion_IsDropped', () => {
    const before = started();

    expect(labelsReducer(before, read(ROWS, 'b-far'))).toBe(before);
  });

  it('viewRead_ForAnotherExample_IsDropped', () => {
    const before = readNear();

    expect(
      labelsReducer(before, {
        type: 'viewRead',
        criterion: 'a-near',
        example: 'e2',
        view: view('e2'),
      }),
    ).toBe(before);
  });

  it.each([
    {
      name: 'the row now at its old index',
      moves: 1,
      rows: [row('e1'), row('e4', { stale: true, label: 'no' })],
      cursor: 'e4',
    },
    {
      name: 'the last row',
      moves: 2,
      rows: [row('e1'), row('e2')],
      cursor: 'e2',
    },
  ])('examplesRead_CursorRowLost_$name', ({ moves, rows, cursor }) => {
    const moved = reduce(
      readNear(),
      ...Array.from({ length: moves }, (): LabelsAction => ({
        type: 'move',
        pane: 'examples',
        to: 'down',
      })),
    );

    expect(reduce(moved, read(rows)).example).toBe(cursor);
  });

  it.each([
    {
      name: 'the first row to label',
      rows: [row('x', { label: 'yes' }), row('y'), row('z')],
      cursor: 'y',
    },
    {
      name: 'the first row when none needs a label',
      rows: [row('x', { label: 'yes' }), row('y', { label: 'no' })],
      cursor: 'x',
    },
  ])('examplesRead_FirstRead_CursorOn_$name', ({ rows, cursor }) => {
    const state = reduce(
      started(),
      { type: 'setState', state: 'all' },
      read(rows),
    );

    expect(state.example).toBe(cursor);
  });

  it('restore_ReadHoldsItsExample_CursorOnIt', () => {
    const state = reduce(
      started(place({ criterion: 'b-far', example: 'e2' })),
      read(ROWS, 'b-far'),
    );

    expect([state.criterion, state.example, state.restore]).toEqual([
      'b-far',
      'e2',
      null,
    ]);
  });

  it('restore_ReadLacksItsExample_FirstCursorAndConsumed', () => {
    const lacking = reduce(
      started(place({ criterion: 'b-far', example: 'e2' })),
      read([row('e1'), row('e4')], 'b-far'),
    );
    const later = reduce(lacking, read(ROWS, 'b-far'));

    expect([lacking.example, later.example]).toEqual(['e1', 'e1']);
  });

  it.each([
    { status: 'ready', criterion: 'a-near', example: 'e2' },
    { status: 'refused', criterion: 'gone', example: 'x' },
  ] as const)(
    'restore_SlotLacksItsCriterion_ThenAnExampleMove_PlaceWritten_$status',
    ({ status, criterion: placed, example }) => {
      const state = reduce(
        initialLabelsPageState(place({ criterion: 'gone', example: 'x' })),
        { type: 'slot', value: { ...ready(), status } },
        read(ROWS),
        { type: 'move', pane: 'examples', to: 'down' },
      );

      expect(placeOf(state)).toMatchObject({ criterion: placed, example });
    },
  );

  it('selectExample_NotReadYet_WaitsThenTakesTheCursor', () => {
    const waiting = reduce(readNear(), { type: 'selectExample', id: 'e9' });
    const shown = reduce(waiting, read([...ROWS, row('e9')]));

    expect([waiting.example, waiting.pendingExample]).toEqual(['e1', 'e9']);
    expect([shown.example, shown.pendingExample]).toEqual(['e9', null]);
  });

  it('selectExample_UserMovesBeforeTheRead_ClearsIt', () => {
    const state = reduce(
      readNear(),
      { type: 'selectExample', id: 'e9' },
      { type: 'move', pane: 'examples', to: 'down' },
      read([...ROWS, row('e9')]),
    );

    expect([state.example, state.pendingExample]).toEqual(['e2', null]);
  });

  const WHY = { criterion: 'a-near', example: 'e2', text: 'why' };

  it.each([
    {
      name: 'to next',
      next: 'e4',
      hasUserMoved: false,
      keepsNote: false,
      cursor: 'e4',
      note: null,
    },
    {
      name: 'none next',
      next: null,
      hasUserMoved: false,
      keepsNote: false,
      cursor: 'e2',
      note: null,
    },
    {
      name: 'after a user move',
      next: 'e4',
      hasUserMoved: true,
      keepsNote: false,
      cursor: 'e2',
      note: null,
    },
    {
      name: 'a keep',
      next: 'e4',
      hasUserMoved: false,
      keepsNote: true,
      cursor: 'e4',
      note: WHY,
    },
  ])('answered_$name', ({ next, hasUserMoved, keepsNote, cursor, note }) => {
    const state = reduce(
      readNear(),
      { type: 'move', pane: 'examples', to: 'down' },
      { type: 'setNote', ...WHY },
      {
        type: 'answered',
        criterion: 'a-near',
        example: 'e2',
        next,
        hasUserMoved,
        keepsNote,
      },
    );

    expect([state.example, state.pendingNote]).toEqual([cursor, note]);
  });

  it('answered_OtherExample_LeavesThePendingNote', () => {
    const note = { criterion: 'a-near', example: 'e2', text: 'why' };
    const state = reduce(
      readNear(),
      { type: 'setNote', ...note },
      {
        type: 'answered',
        criterion: 'a-near',
        example: 'e1',
        next: 'e2',
        hasUserMoved: false,
        keepsNote: false,
      },
    );

    expect(state.pendingNote).toEqual(note);
  });

  it.each([
    {
      name: 'empty clears it',
      note: { example: 'e2', text: '  ' },
      pending: null,
    },
    {
      name: 'another example replaces it',
      note: { example: 'e1', text: ' other ' },
      pending: { criterion: 'a-near', example: 'e1', text: 'other' },
    },
  ])('setNote_$name', ({ note, pending }) => {
    const state = reduce(
      readNear(),
      { type: 'setNote', criterion: 'a-near', example: 'e2', text: 'why' },
      { type: 'setNote', criterion: 'a-near', ...note },
    );

    expect(state.pendingNote).toEqual(pending);
  });

  it('undone_AcrossCriteria_CursorOnTheExampleOnceRead', () => {
    const undone = reduce(readNear(), {
      type: 'undone',
      criterion: 'b-far',
      example: 'e2',
      hasUserMoved: false,
    });
    const readState = reduce(undone, read(ROWS, 'b-far'));

    expect([undone.criterion, undone.examples]).toEqual(['b-far', null]);
    expect([
      readState.example,
      readState.pendingExample,
      readState.undoHidden,
    ]).toEqual(['e2', null, null]);
  });

  it('undone_SameCriterion_CursorOnTheExampleOnceRead', () => {
    const undone = reduce(readNear(), {
      type: 'undone',
      criterion: 'a-near',
      example: 'e4',
      hasUserMoved: false,
    });
    const readState = reduce(undone, read(ROWS));

    expect([undone.example, readState.example]).toEqual(['e1', 'e4']);
  });

  it('undone_ItsReadFails_TheNextReadPlacesTheCursor', () => {
    const state = reduce(
      readNear(),
      {
        type: 'undone',
        criterion: 'a-near',
        example: 'e4',
        hasUserMoved: false,
      },
      { type: 'examplesFailed', criterion: 'a-near', problem: 'unreadable' },
      read(ROWS),
    );

    expect([state.example, state.pendingExample, state.isPendingUndo]).toEqual([
      'e4',
      null,
      false,
    ]);
  });

  it.each([
    {
      name: 'FiltersHideTheExample_HiddenSet',
      example: 'e3',
      undoHidden: 'e3',
      undoNotCut: null,
    },
    {
      name: 'TheReadLacksTheExample_NotCutSet',
      example: 'e9',
      undoHidden: null,
      undoNotCut: 'e9',
    },
  ])('undone_$name_CursorKept', ({ example, undoHidden, undoNotCut }) => {
    const state = reduce(
      readNear(),
      { type: 'undone', criterion: 'a-near', example, hasUserMoved: false },
      read(ROWS),
    );

    expect([
      state.example,
      state.pendingExample,
      state.undoHidden,
      state.undoNotCut,
    ]).toEqual(['e1', null, undoHidden, undoNotCut]);
  });

  it('undone_UserMovesBeforeTheRead_NothingWaits', () => {
    const state = reduce(
      readNear(),
      {
        type: 'undone',
        criterion: 'a-near',
        example: 'e3',
        hasUserMoved: false,
      },
      { type: 'move', pane: 'examples', to: 'down' },
      read(ROWS),
    );

    expect([state.example, state.pendingExample, state.undoHidden]).toEqual([
      'e2',
      null,
      null,
    ]);
  });

  it('undone_WithUserMoved_LeavesBothCursors', () => {
    const before = readNear();

    expect(
      labelsReducer(before, {
        type: 'undone',
        criterion: 'b-far',
        example: 'e2',
        hasUserMoved: true,
      }),
    ).toBe(before);
  });

  it('undone_InReadMode_LeavesReadMode', () => {
    const state = reduce(reading(), {
      type: 'undone',
      criterion: 'a-near',
      example: 'e1',
      hasUserMoved: false,
    });

    expect([state.isReading, state.criterion, state.pendingExample]).toEqual([
      false,
      'a-near',
      'e1',
    ]);
  });

  it.each([
    {
      name: 'queueFailed',
      start: reading,
      failed: { type: 'queueFailed', problem: 'unreadable' },
      reread: queueRead(),
      cursor: (state: LabelsPageState) => state.readExample,
      moved: 'q2',
    },
    {
      name: 'examplesFailed',
      start: readNear,
      failed: {
        type: 'examplesFailed',
        criterion: 'a-near',
        problem: 'unreadable',
      },
      reread: read(ROWS),
      cursor: (state: LabelsPageState) => state.example,
      moved: 'e2',
    },
  ] as const)(
    '$name_TheNextReadPutsTheCursorBack',
    ({ start, failed, reread, cursor, moved }) => {
      const failedState = reduce(
        start(),
        { type: 'move', pane: 'examples', to: 'down' },
        failed,
      );
      const rereadState = reduce(failedState, reread);

      expect([cursor(failedState), cursor(rereadState)]).toEqual([null, moved]);
    },
  );

  it('writeStartedThenEnded_SetsThenClearsIsWriting', () => {
    const writing = reduce(readNear(), { type: 'writeStarted' });
    const ended = reduce(writing, { type: 'writeEnded' });

    expect([writing.isWriting, ended.isWriting]).toEqual([true, false]);
  });

  it.each([
    {
      action: { type: 'cycleState' } as const,
      read: (state: LabelsPageState) => state.state,
      values: ['labelled', 'stale', 'dropped', 'all', 'toLabel'],
    },
    {
      action: { type: 'cycleHome' } as const,
      read: (state: LabelsPageState) => state.home,
      values: ['private', 'public', 'all'],
    },
  ])('$action.type_CyclesEveryValue', ({ action, read: value, values }) => {
    let state = readNear();
    const seen = values.map(() => {
      state = labelsReducer(state, action);
      return value(state);
    });

    expect(seen).toEqual(values);
  });

  // e1's view landed with moments at items 2, 4 and 5 of five.
  const MOMENTS = [
    said(1, false),
    said(2, true),
    said(3, false),
    said(4, true),
    said(5, true),
  ];

  function landed(evidence: EvidenceItem[] = MOMENTS): LabelsPageState {
    return reduce(readNear(), {
      type: 'viewRead',
      criterion: 'a-near',
      example: 'e1',
      view: view('e1', evidence),
    });
  }

  it.each([
    {
      name: 'null by 1 is the first',
      state: () => landed(),
      actions: [{ type: 'stepMoment', by: 1 }],
      moment: 0,
    },
    {
      name: 'null by -1 is the last',
      state: () => landed(),
      actions: [{ type: 'stepMoment', by: -1 }],
      moment: 2,
    },
    {
      name: 'the last by 1 stays',
      state: () => landed(),
      actions: [
        { type: 'goToMoment', index: 2 },
        { type: 'stepMoment', by: 1 },
      ],
      moment: 2,
    },
    {
      name: 'the first by -1 stays',
      state: () => landed(),
      actions: [
        { type: 'stepMoment', by: 1 },
        { type: 'stepMoment', by: -1 },
      ],
      moment: 0,
    },
    {
      name: 'no moments stays null',
      state: () => landed([said(1, false)]),
      actions: [{ type: 'stepMoment', by: 1 }],
      moment: null,
    },
    {
      name: 'no view stays null',
      state: () => readNear(),
      actions: [{ type: 'stepMoment', by: 1 }],
      moment: null,
    },
    {
      name: 'goToMoment outside the range is ignored',
      state: () => landed(),
      actions: [
        { type: 'goToMoment', index: 1 },
        { type: 'goToMoment', index: 3 },
      ],
      moment: 1,
    },
    {
      name: 'selectExample of another example sets null',
      state: () => landed(),
      actions: [
        { type: 'stepMoment', by: 1 },
        { type: 'selectExample', id: 'e2' },
      ],
      moment: null,
    },
    {
      name: 'a new view sets null',
      state: () => landed(),
      actions: [
        { type: 'stepMoment', by: 1 },
        {
          type: 'viewRead',
          criterion: 'a-near',
          example: 'e1',
          view: view('e1', MOMENTS),
        },
      ],
      moment: null,
    },
  ] satisfies {
    name: string;
    state: () => LabelsPageState;
    actions: LabelsAction[];
    moment: number | null;
  }[])('stepMoment_StepsAndClamps_$name', ({ state, actions, moment }) => {
    expect(reduce(state(), ...actions).moment).toBe(moment);
  });

  it.each([
    { focus: 'criteria', isReading: false, scope: 'criteria' },
    { focus: 'examples', isReading: false, scope: 'examples' },
    { focus: 'judge', isReading: false, scope: 'judge' },
    { focus: 'criteria', isReading: true, scope: 'criteria' },
    { focus: 'examples', isReading: true, scope: 'queue' },
    { focus: 'judge', isReading: true, scope: 'read' },
  ] as const)(
    'scopeOf_MapsPaneAndMode_$focus_$isReading',
    ({ focus, isReading, scope }) => {
      expect(scopeOf(focus, isReading)).toBe(scope);
    },
  );

  it.each([
    { name: 'next after, past a read row', from: 'q1', next: 'q3' },
    { name: 'the row after', from: 'q3', next: 'q4' },
    { name: 'wraps to the top', from: 'q4', next: 'q1' },
    { name: 'from not in rows', from: 'zz', next: 'q1' },
    {
      name: 'every other row read',
      rows: [queueRow('q1'), queueRow('q2', 'wrong'), queueRow('q3', 'fine')],
      from: 'q1',
      next: null,
    },
  ])('nextUnread_SkipsReadRowsAndWraps_$name', ({ from, next, ...rest }) => {
    const rows = rest.rows ?? QUEUE;

    expect(nextUnread(rows, from)).toBe(next);
  });

  it.each([
    {
      name: 'gg from a criterion',
      state: () => reduce(readNear(), { type: 'selectCriterion', id: 'b-far' }),
      to: 'top',
      isReading: true,
      criterion: null,
    },
    {
      name: 'k from the first criterion',
      state: () => readNear(),
      to: 'up',
      isReading: true,
      criterion: null,
    },
    {
      name: 'j from the Read row',
      state: reading,
      to: 'down',
      isReading: false,
      criterion: 'a-near',
    },
    {
      name: 'G from the Read row',
      state: reading,
      to: 'bottom',
      isReading: false,
      criterion: 'b-far',
    },
    {
      name: 'k on the Read row stays',
      state: reading,
      to: 'up',
      isReading: true,
      criterion: null,
    },
  ] as const)(
    'readRow_Moves_$name',
    ({ state, to, isReading, criterion: cursor }) => {
      const moved = reduce(state(), { type: 'move', pane: 'criteria', to });

      expect([moved.isReading, moved.criterion]).toEqual([isReading, cursor]);
    },
  );

  it('readRow_LeftAndVisitedAgain_KeepsTheQueueCursor', () => {
    const left = reduce(
      reading(),
      { type: 'move', pane: 'examples', to: 'down' },
      { type: 'move', pane: 'criteria', to: 'down' },
    );
    const back = reduce(left, { type: 'selectRead' });

    expect([left.isReading, back.isReading, back.readExample]).toEqual([
      false,
      true,
      'q2',
    ]);
  });

  it('slot_WhileReading_LeavesCriterionNull', () => {
    const state = reduce(reading(), {
      type: 'slot',
      value: ready([FAR, NEAR]),
    });

    expect([state.isReading, state.criterion]).toEqual([true, null]);
  });

  it.each([
    {
      name: 'the restore example held',
      state: () => started(place({ read: true, example: 'q3' })),
      rows: QUEUE,
      cursor: 'q3',
    },
    {
      name: 'the restore example missing falls to the first unread',
      state: () => started(place({ read: true, example: 'gone' })),
      rows: QUEUE,
      cursor: 'q1',
    },
    {
      name: 'the kept queue cursor',
      state: () =>
        reduce(reading(), { type: 'move', pane: 'examples', to: 'bottom' }),
      rows: QUEUE,
      cursor: 'q4',
    },
    {
      name: 'every row read gives the first row',
      state: () => reduce(readNear(), { type: 'selectRead' }),
      rows: [queueRow('q1', 'fine'), queueRow('q2', 'wrong')],
      cursor: 'q1',
    },
    {
      name: 'an empty queue gives none',
      state: () => reduce(readNear(), { type: 'selectRead' }),
      rows: [],
      cursor: null,
    },
  ])('queueRead_PlacesTheCursor_$name', ({ state, rows, cursor }) => {
    const placed = reduce(state(), queueRead(rows));

    expect([placed.readExample, placed.readRestore]).toEqual([cursor, null]);
  });

  it.each([
    {
      name: 'queue out of read mode',
      state: readNear,
      action: queueRead(),
    },
    {
      name: 'view out of read mode',
      state: () => reduce(reading(), { type: 'selectCriterion', id: 'a-near' }),
      action: { type: 'readViewRead', example: 'q1', view: readView('q1') },
    },
    {
      name: 'view for another example',
      state: reading,
      action: { type: 'readViewRead', example: 'q3', view: readView('q3') },
    },
    {
      name: 'view failure for another example',
      state: reading,
      action: { type: 'readViewFailed', example: 'q3', problem: 'unreadable' },
    },
  ] satisfies {
    name: string;
    state: () => LabelsPageState;
    action: LabelsAction;
  }[])(
    'readReplies_OutOfReadModeOrForAnotherExample_Ignored_$name',
    ({ state, action }) => {
      const before = state();

      expect(labelsReducer(before, action)).toBe(before);
    },
  );

  it('place_SavesAndRestoresReadMode', () => {
    const saved = placeOf(
      reduce(reading(), { type: 'move', pane: 'examples', to: 'down' }),
    );
    const restored = initialLabelsPageState(saved);
    const { read: _read, ...savedBeforeRead } = place({
      criterion: 'b-far',
      example: 'e2',
    });
    const legacy = initialLabelsPageState(savedBeforeRead as LabelsPlace);

    expect(saved).toMatchObject({ read: true, criterion: null, example: 'q2' });
    expect([
      restored.isReading,
      restored.readRestore,
      restored.restore,
    ]).toEqual([true, 'q2', null]);
    expect([legacy.isReading, legacy.restore]).toEqual([
      false,
      { criterion: 'b-far', example: 'e2' },
    ]);
  });

  it('setNote_ReadNoteAndLabelNoteForOneExample_OneWaits', () => {
    const state = reduce(
      readNear(),
      { type: 'setNote', criterion: 'a-near', example: 'e1', text: 'label' },
      { type: 'selectRead' },
      { type: 'setNote', criterion: null, example: 'e1', text: 'read' },
    );

    expect([
      readNoteFor(state, 'e1'),
      noteFor(state, { criterion: 'a-near', example: 'e1' }),
    ]).toEqual(['read', null]);
  });

  it.each([
    { name: 'moves to next', hasUserMoved: false, next: 'q3', cursor: 'q3' },
    { name: 'none next stays', hasUserMoved: false, next: null, cursor: 'q1' },
    {
      name: 'after a user move stays',
      hasUserMoved: true,
      next: 'q3',
      cursor: 'q1',
    },
  ])('readWritten_$name', ({ hasUserMoved, next, cursor }) => {
    const state = reduce(
      reading(),
      { type: 'setNote', criterion: null, example: 'q1', text: 'why' },
      { type: 'readWritten', example: 'q1', next, hasUserMoved },
    );

    expect([state.readExample, state.pendingNote]).toEqual([cursor, null]);
  });

  it.each([
    { name: 'held moves at once', example: 'q3', cursor: 'q3', restore: null },
    {
      name: 'not held waits for the queue',
      example: 'q9',
      cursor: 'q1',
      restore: 'q9',
    },
  ])('readUndone_$name', ({ example, cursor, restore }) => {
    const state = reduce(reading(), {
      type: 'readUndone',
      example,
      hasUserMoved: false,
    });

    expect([state.readExample, state.readRestore]).toEqual([cursor, restore]);
  });

  it('readUndone_WithUserMoved_LeavesTheState', () => {
    const before = reading();

    expect(
      labelsReducer(before, {
        type: 'readUndone',
        example: 'q3',
        hasUserMoved: true,
      }),
    ).toBe(before);
  });

  it('toggleJudgeText_StartsClosedThenFlips', () => {
    const closed = landed();
    const opened = reduce(closed, { type: 'toggleJudgeText' });
    const moved = reduce(opened, { type: 'selectExample', id: 'e2' });

    expect([
      closed.isJudgeTextShown,
      opened.isJudgeTextShown,
      moved.isJudgeTextShown,
    ]).toEqual([false, true, true]);
  });
});
