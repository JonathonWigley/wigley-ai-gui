import type { Timers } from '../../../contracts/ambient';
import type { CommandId, CommandKey } from '../../../contracts/commands';
import type { ScrollStep } from '../../../contracts/editor';
import type { PluginLog } from '../../../contracts/log';
import type { MarkdownRenderer } from '../../../contracts/markdown';
import type {
  FocusTarget,
  PaneDirection,
  ResizeTarget,
} from '../../../contracts/panes';
import type { OsName } from '../../../contracts/platform';
import type {
  CommandsRunIn,
  KeyHints,
  PageChannel,
  PushedScope,
  ShownLayouts,
  ToastTone,
} from '../../../contracts/plugin';
import type { LayoutState } from '../../../contracts/state';
import type { UiState } from '../../../contracts/ui-state';
import { callEach } from '../../../shared/call-each';
import {
  edgeText,
  type ScrollEdge,
  scrollContent,
  scrollText,
  scrollToEdge,
} from '../../../shared/content-scroll';
import { errorText } from '../../../shared/error-text';
import { element } from '../../../shared/page/dom';
import { appSlot } from '../../../shared/page/layout-host/app-slot';
import type {
  KitCommands,
  OwnerKitServices,
} from '../../../shared/page/layout-host/base-kit';
import {
  type DrawnPart,
  disposeDraws,
  type RollbackDeps,
} from '../../../shared/page/layout-host/draw-part';
import type { PromptActionInput } from '../../../shared/page/layout-host/kit';
import { createLayoutParts } from '../../../shared/page/layout-host/layout-parts';
import { createReducerStore } from '../../../shared/page/reducer-store';
import { textBoxInput } from '../../../shared/page/text-box';
import { textLineHeightPx } from '../../../shared/page/text-line';
import { inputFrame } from '../../../shared/page/ui/input-frame';
import { rowAction } from '../../../shared/page/ui/row';
import { sheet } from '../../../shared/page/ui/sheet';
import { createSplit } from '../../../shared/page/ui/split';
import { qualify } from '../../../shared/plugin-manifests';
import {
  type AnswerValue,
  BAD_REASONS,
  type BadReason,
  distanceToCalibrate,
  type LabelsChannel,
  type LabelsCriterion,
  type LabelsExample,
  type LabelsExampleRow,
  type LabelsExampleView,
  type LabelsPlace,
  type LabelsState,
  type LabelsWriteResult,
  labelsSelectCriterionCommand,
  labelsSelectExampleCommand,
  type ReadsQueue,
  type ReadsQueueRow,
  type ReadVerdict,
  type ReadView,
} from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import type {
  AnswersInput,
  AnswersKit,
  CompleteLabelsLayout,
  ConversationEntry,
  CriterionRowInput,
  DiffSegment,
  EmptyInput,
  ExampleRowInput,
  GradingBlockInput,
  JudgeHeadInput,
  JudgeTextInput,
  LabelsLayout,
  LabelValue,
  MomentPin,
  QueueRowInput,
  ReadAnswersInput,
} from '../layouts/layout';
import type { labelsManifest } from '../manifest';
import {
  answerMeanings,
  conversationEntries,
  momentPins,
  moments,
  wordDiff,
} from './judge-model';
import {
  type CursorPair,
  cursorPair,
  cursorRow,
  emptyReason,
  HOME_FILTERS,
  initialLabelsPageState,
  isCursorSettled,
  type LabelsAction,
  type LabelsFocus,
  type LabelsPageState,
  labelsReducer,
  momentCount,
  nextToLabel,
  nextUnread,
  noteFor,
  placeOf,
  poolShortfall,
  queueEmptyReason,
  readNoteFor,
  STATE_FILTERS,
  scopeOf,
  visibleExamples,
  waitingUndo,
} from './labels-state';
import { createLabelsKit, type LabelsBaseScope } from './layout/labels-kit';
import { createRestedRead } from './rested-read';

const PLUGIN_ID = 'labels';

// How long the cursor rests on a criterion or an example before the view
// asks main for its examples or its judge view.
export const READ_REST_MS = 150;

// The splits' limits in CSS pixels: the sized pane's opening and least sizes,
// and the least size it leaves the panes beside it. The criteria split holds
// the criteria pane beside the examples split, which holds the examples pane
// beside the judge.
const CRITERIA_SPLIT = { initial: 320, min: 240, endMin: 600 };
const EXAMPLES_SPLIT = { initial: 420, min: 300, endMin: 280 };

const NO_CRITERION = 'No criterion';
const READ_CONTEXT = 'Read';

// The cursor prompt of an example that is kept, of one waiting to be
// re-confirmed, and of one dropped.
const KEPT_PROMPT: readonly [LabelsCommand, string][] = [
  ['answerYes', 'yes'],
  ['answerNo', 'no'],
  ['answerNa', 'n/a'],
  ['answerBad', 'bad'],
  ['skip', 'skip'],
  ['note', 'note'],
  ['drop', 'drop'],
  ['undo', 'undo'],
];
const RECONFIRM_PROMPT: readonly [LabelsCommand, string][] = [
  ['keep', 'keep'],
  ...KEPT_PROMPT,
];
const DROPPED_PROMPT: readonly [LabelsCommand, string][] = [
  ['drop', 'undrop'],
  ['undo', 'undo'],
];
// The answers' key row under a kept example's answer rows, which carry the
// answer keys themselves.
const ANSWERS_PROMPT: readonly [LabelsCommand, string][] = [
  ['skip', 'skip'],
  ['note', 'note'],
  ['drop', 'drop'],
  ['undo', 'undo'],
];
// The queue cursor row's prompt, and the read answers' key row under the
// verdict rows, which carry the verdict keys themselves.
const QUEUE_PROMPT: readonly [LabelsCommand, string][] = [
  ['readWrong', 'wrong'],
  ['readFine', 'fine'],
  ['skip', 'skip'],
  ['note', 'note'],
  ['undo', 'undo'],
];
const READ_ANSWERS_PROMPT: readonly [LabelsCommand, string][] = [
  ['skip', 'skip'],
  ['note', 'note'],
  ['undo', 'undo'],
];

const ANSWER_VALUES: readonly LabelValue[] = ['yes', 'no', 'na', 'bad'];

// A drawn part whose root the view keeps, and the dispose of its anchors.
type DrawnRoot = DrawnPart<{ element: HTMLElement }>;

// Every page command but `showMode`, which the page part runs itself, and
// the six that take an arg: the four clicks, a bad reason's number and a
// moment's index.
export type LabelsCommand = Exclude<
  CommandsRunIn<typeof labelsManifest, 'page'>,
  | 'showMode'
  | 'selectCriterion'
  | 'selectExample'
  | 'setHomeFilter'
  | 'setStateFilter'
  | 'pickBadReason'
  | 'goToMoment'
>;

// A box with a text input: the id filter, the note or drop box, the bad
// note box with the reason picked, each but the filter with the criterion
// and example it opened on, or the note box on a queue example.
type TextBox =
  | { kind: 'filter'; scope: PushedScope }
  | { kind: 'note' | 'drop'; scope: PushedScope; pair: CursorPair }
  | { kind: 'readNote'; scope: PushedScope; example: string }
  | { kind: 'bad'; scope: PushedScope; pair: CursorPair; reason: BadReason };

// The one box open over the base scope: a text box, or the bad-example
// reason pick.
type OpenBox =
  | TextBox
  | { kind: 'badReason'; scope: PushedScope; pair: CursorPair };

// The five judge parts, in the order they draw into the judge body.
const JUDGE_PARTS = [
  'judgeHead',
  'gradingBlock',
  'conversation',
  'answers',
  'judgeText',
] as const;
type JudgePart = (typeof JUDGE_PARTS)[number];

// The judge model of one landed view, computed once per view object.
interface JudgeModel {
  view: LabelsExampleView;
  entries: ConversationEntry[];
  // Each moment's evidence `n`, by moment index.
  momentNs: number[];
  pins: MomentPin[];
  morePins: number;
  meanings: Record<LabelValue, string>;
  reworded: DiffSegment[] | null;
}

// The answers holder's draw: the grading answers, or the read view's.
type AnswersDraw =
  | { kind: 'grade'; input: AnswersInput }
  | { kind: 'read'; input: ReadAnswersInput };

// Each judge part's input for one render; null for a part that draws
// nothing.
interface JudgeInputs {
  judgeHead: JudgeHeadInput;
  gradingBlock: GradingBlockInput | null;
  conversation: { entries: readonly ConversationEntry[] } | null;
  answers: AnswersDraw | null;
  judgeText: JudgeTextInput | null;
}

// A judge part's holder in the judge body: its draw key (`undefined` before
// any draw, null while it draws nothing) and its draw.
interface JudgeHolder {
  element: HTMLElement;
  key: unknown;
  drawn: DrawnRoot | null;
}

export interface LabelsViewDeps {
  channel: PageChannel<LabelsChannel>;
  markdown: MarkdownRenderer;
  // Holds the splits' sizes.
  uiState: UiState;
  // Runs the read rest waits and the splits' resize prompt linger.
  timers: Timers;
  log: PluginLog;
  toast(text: string, tone: ToastTone): void;
  keys: KeyHints;
  platform: OsName;
  // The slots a layout's kit reads.
  state: LayoutState;
  // The commands a layout's kit runs by qualified id.
  commands: KitCommands;
  // Sets the keys' scope: the focus pane's, `queue` and `read` in Read mode.
  setScope(scope: LabelsBaseScope): void;
  // Sets the divider the resize keys move, after each `setScope`.
  setResizeTarget(target: ResizeTarget | null): void;
  // Sets the panes the focus keys move between, after each `setScope`.
  setFocusTarget(target: FocusTarget | null): void;
  pushScope(scope: 'box' | 'badReason'): PushedScope;
  run(command: CommandId): void;
  // Runs the command `key` with `arg`, as a click does: a criterion row's
  // click runs `labels.selectCriterion` and an example row's
  // `labels.selectExample`.
  runKey<A>(key: CommandKey<A>, arg: A): void;
  isShown(): boolean;
  // The title bar's detail: `Read` in Read mode, else the cursor criterion's
  // id, or `No criterion`.
  setContext(detail: string): void;
  // The `labels.state` slot's value now; `NO_LABELS_STATE` before the first.
  labelsState(): LabelsState;
  // The last page's place, put back once; null for none.
  savedPlace: LabelsPlace | null;
  // Hears the place after each change.
  placeChanged(place: LabelsPlace): void;
}

// Labels mode's view, logging under `labels`: the criteria pane beside the
// cursor criterion's examples beside the judge view of the cursor example,
// or, while the Read row holds the criteria cursor, beside the Read queue
// and the read view of the queue cursor's example. Every decision about what
// shows lives in `labelsReducer`; the view draws its state after each change,
// through the layout picked for each part, and draws with `default` until
// the first `setLayouts`. It asks main for a criterion's examples, an
// example's judge view, the queue and a queue example's read view once the
// cursor rests `READ_REST_MS`, and drops a reply a later ask replaced. It
// writes nothing itself: each answer, drop, undrop, read and undo is one
// channel call at a time.
export interface LabelsView {
  sheet: HTMLElement;
  // Takes the `labels.state` slot's value: at start, and on each change.
  load(): void;
  // Main's `changed`: reads the cursor criterion's examples and the cursor
  // example's view again at once; in Read mode the queue and the queue
  // cursor's read view.
  changed(): void;
  // Resolves once every read the cursors wait on has landed or failed.
  readsSettled(): Promise<void>;
  shown(): void;
  // Main takes the keys back: the pane that held them takes them.
  focusMain(): void;
  // Draws every pane and part again with `shown`, keeping an open box and
  // the focus.
  setLayouts(shown: ShownLayouts<LabelsLayout>): void;
  // Cancels the waiting reads and disposes the splits and every part draw.
  dispose(): void;
  commands: Record<LabelsCommand, () => void>;
  // Puts the criterion cursor on `id` and focuses the criteria pane; an id no
  // criterion holds logs `no criterion <id>`.
  selectCriterion(id: string): void;
  // Puts the example cursor on `id` and focuses the examples pane; an id not
  // shown yet waits for the read that shows it.
  selectExample(id: string): void;
  // Sets the home or state filter to `value`; a value no filter holds logs
  // `no home <value>` or `no state <value>`.
  setHomeFilter(value: string): void;
  setStateFilter(value: string): void;
  // Picks the bad reason numbered `index`, 1 to 4, while the pick is open,
  // and opens the bad note box; another number logs `no reason <index>` and
  // keeps the pick open.
  pickBadReason(index: number): void;
  // Puts the moment cursor on moment `index`; an index the view holds no
  // moment at logs `no moment <index>`.
  goToMoment(index: number): void;
}

export function createLabelsView(deps: LabelsViewDeps): LabelsView {
  const { channel } = deps;
  const store = createReducerStore(
    initialLabelsPageState(deps.savedPlace),
    labelsReducer,
  );
  // Every action goes through here, so the state change alone decides how a
  // waiting undo ended: an action that ends the wait logs the outcome.
  const dispatch = (action: LabelsAction) => {
    const undoWaited = waitingUndo(store.get());
    store.dispatch(action);
    if (undoWaited !== null && waitingUndo(store.get()) !== undoWaited) {
      logUndoEnded(undoWaited);
    }
  };

  // Logs how the wait on `example` ended: the cursor on it; hidden by the
  // filters or not cut for the cursor criterion, each toasted; else moved
  // away, by a cursor move, a criterion the slot dropped or another undo.
  const logUndoEnded = (example: string) => {
    const state = store.get();
    if (state.undoNotCut === example) {
      const criterion = state.criterion;
      deps.toast(
        `Undid ${example}; it is no longer cut for ${criterion}`,
        'info',
      );
      deps.log(`undid ${example}, not cut for ${criterion}`);
      dispatch({ type: 'undoOutcomeShown' });
    } else if (state.undoHidden === example) {
      deps.toast(`Undid ${example}; the filters hide it`, 'info');
      deps.log(`undid ${example}, hidden`);
      dispatch({ type: 'undoOutcomeShown' });
    } else if (state.example === example) {
      deps.log(`undid ${example}`);
    } else {
      deps.log(`undid ${example}, moved away`);
    }
  };

  // ── Layouts ────────────────────────────────────────────────────────────
  const parts = createLayoutParts<LabelsLayout, CompleteLabelsLayout>({
    owner: PLUGIN_ID,
    defaultLayout,
    log: deps.log,
  });
  const kitServices: OwnerKitServices = {
    markdown: deps.markdown,
    keys: deps.keys,
    commands: deps.commands,
    platform: deps.platform,
    state: deps.state,
  };
  const kitFor = (scope: LabelsBaseScope, rollback: RollbackDeps) =>
    createLabelsKit(kitServices, scope, rollback);

  // ── Elements ───────────────────────────────────────────────────────────
  // The containers stay app-owned; each pane part draws inside its own and
  // places the slots below.
  const criteriaPane = element('div', 'labels-criteria');
  criteriaPane.tabIndex = -1;
  const statusSlot = element('li', 'labels-status-slot');
  const criteriaRows = element('ol', 'labels-criteria-rows');

  const examplesPane = element('div', 'labels-examples');
  examplesPane.tabIndex = -1;
  const filterBar = element('div', 'labels-filter-bar');
  const filterFrame = inputFrame();
  filterFrame.classList.add('labels-filter');
  filterFrame.hidden = true;
  const filterBox = textBoxInput('labels-filter-input');
  filterBox.placeholder = 'Filter by id';
  filterFrame.append(filterBox);
  const exampleRows = element('ol', 'labels-example-rows');

  const judgePane = element('div', 'labels-judge');
  judgePane.tabIndex = -1;
  const judgeBody = element('div', 'labels-judge-body');
  const noteFrame = inputFrame();
  noteFrame.classList.add('labels-note');
  noteFrame.hidden = true;
  const noteBox = textBoxInput('labels-note-input');
  noteFrame.append(noteBox);
  const dropFrame = inputFrame();
  dropFrame.classList.add('labels-drop');
  dropFrame.hidden = true;
  const dropBox = textBoxInput('labels-drop-input');
  dropBox.placeholder = 'Why drop this example';
  dropFrame.append(dropBox);
  const badFrame = inputFrame();
  badFrame.classList.add('labels-bad');
  badFrame.hidden = true;
  const badBox = textBoxInput('labels-bad-input');
  badBox.placeholder = 'Optional note on why';
  badFrame.append(badBox);
  // Each judge part draws into its own holder, which adds no box, so one
  // part draws again without the others.
  const holders = {} as Record<JudgePart, JudgeHolder>;
  for (const part of JUDGE_PARTS) {
    holders[part] = {
      element: element('div', 'labels-judge-part'),
      key: undefined,
      drawn: null,
    };
    judgeBody.append(holders[part].element);
  }
  const paneElements: Record<LabelsFocus, HTMLElement> = {
    criteria: criteriaPane,
    examples: examplesPane,
    judge: judgePane,
  };

  const splitDeps = {
    uiState: deps.uiState,
    anchor: deps.keys.anchor,
    timers: deps.timers,
  };
  const examplesSplit = createSplit({
    ...EXAMPLES_SPLIT,
    ...splitDeps,
    stateKey: 'examples',
  });
  examplesSplit.element.classList.add('labels-examples-split');
  examplesSplit.start.append(examplesPane);
  examplesSplit.end.append(judgePane);
  const criteriaSplit = createSplit({
    ...CRITERIA_SPLIT,
    ...splitDeps,
    stateKey: 'criteria',
  });
  criteriaSplit.element.classList.add('labels-criteria-split');
  criteriaSplit.start.append(criteriaPane);
  criteriaSplit.end.append(examplesSplit.element);
  const contentSheet = sheet();
  contentSheet.classList.add('labels-sheet');
  contentSheet.append(criteriaSplit.element);

  // The divider each pane's resize keys move first.
  const besideCriteria: ResizeTarget = {
    nudge: (direction) =>
      examplesSplit.nudge(direction) || criteriaSplit.nudge(direction),
  };
  const resizeTargets: Record<LabelsFocus, ResizeTarget> = {
    criteria: criteriaSplit,
    examples: besideCriteria,
    judge: besideCriteria,
  };

  // ── View state ─────────────────────────────────────────────────────────
  let openBox: OpenBox | null = null;
  const textBoxOf = (box: TextBox): HTMLInputElement => {
    switch (box.kind) {
      case 'filter':
        return filterBox;
      case 'note':
      case 'readNote':
        return noteBox;
      case 'drop':
        return dropBox;
      case 'bad':
        return badBox;
    }
  };
  // The open box's input; null for the reason pick, which has none.
  const openBoxInput = (box: OpenBox): HTMLInputElement | null =>
    box.kind === 'badReason' ? null : textBoxOf(box);
  let isDisposed = false;
  let shownScope: LabelsBaseScope | null = null;
  let shownContext: string | null = null;
  let shownCriterion: string | null = null;
  let shownExample: string | null = null;
  let shownReading = false;
  let shownReadExample: string | null = null;
  // The mode the examples and judge panes last drew in, whose kits take the
  // queue and read scopes in Read mode.
  let panesReading: boolean | null = null;
  // True while a click's `focusin` hands a pane the keys: the click already
  // put the DOM focus where it belongs, so `syncFocus` leaves it there.
  let isFocusFromClick = false;
  // The status input drawn last, as JSON; null to draw again.
  let statusDrawKey: string | null = null;
  // The example the judge parts last drew, with its mode, whose scroll a
  // redraw keeps.
  let judgeExample: string | null = null;
  // The judge model of the last landed view.
  let judgeModel: JudgeModel | null = null;
  // The conversation of the last landed read view.
  let readEntries: { view: ReadView; entries: ConversationEntry[] } | null =
    null;
  // The moment cursor the judge last showed, and the entry it marks.
  let shownMoment: number | null = null;
  let momentEntry: HTMLElement | null = null;
  let criterionDraws: DrawnRoot[] = [];
  let exampleDraws: DrawnRoot[] = [];
  // The user's cursor moves, keys and clicks, which a write compares across
  // its call.
  let userMoves = 0;

  // ── Drawing ────────────────────────────────────────────────────────────
  // Draws the three panes again, then every part in them, the examples and
  // judge panes with the scopes of the mode now.
  const drawPanes = () => {
    const { isReading } = store.get();
    panesReading = isReading;
    const noun = isReading ? 'read' : 'answer';
    noteBox.placeholder = `A note sent with the next ${noun}`;
    statusDrawKey = null;
    for (const part of JUDGE_PARTS) {
      holders[part].key = undefined;
    }
    parts.redraw('criteria', criteriaPane, (criteria, into, rollback) => {
      const rows = appSlot(criteriaRows, 'rows', rollback);
      const pane = criteria(into, {
        ...kitFor('criteria', rollback),
        rows: rows.place,
      });
      rows.placeIfLeftOut(pane.element);
      return pane;
    });
    parts.redraw('examples', examplesPane, (examples, into, rollback) => {
      const slots = [
        appSlot(filterBar, 'filterBar', rollback),
        appSlot(filterFrame, 'filterBox', rollback),
        appSlot(exampleRows, 'rows', rollback),
      ] as const;
      const [bar, box, rows] = slots;
      const pane = examples(
        into,
        { isReading },
        {
          ...kitFor(scopeOf('examples', isReading), rollback),
          filterBar: bar.place,
          filterBox: box.place,
          rows: rows.place,
        },
      );
      for (const slot of slots) {
        slot.placeIfLeftOut(pane.element);
      }
      return pane;
    });
    parts.redraw('judge', judgePane, (judge, into, rollback) => {
      const body = appSlot(judgeBody, 'body', rollback);
      const pane = judge(into, {
        ...kitFor(scopeOf('judge', isReading), rollback),
        body: body.place,
      });
      body.placeIfLeftOut(pane.element);
      return pane;
    });
  };

  // Draws `status` again when its input changed.
  const drawStatus = (state: LabelsPageState) => {
    const input = {
      status: state.status,
      problem: state.problem,
      isEmpty: state.criteria.length === 0,
    };
    const drawKey = JSON.stringify(input);
    if (drawKey === statusDrawKey) {
      return;
    }
    statusDrawKey = drawKey;
    parts.redraw('status', statusSlot, (status, into, rollback) => ({
      element: status(into, input, kitFor('criteria', rollback)),
    }));
  };

  // The Read row, first in the criteria rows once the labels were read.
  const drawReadRow = (state: LabelsPageState) => {
    if (state.status !== 'ready' && state.status !== 'refused') {
      return;
    }
    const input = {
      read: state.queue?.read ?? 0,
      target: state.queue?.target ?? 0,
      isSelected: state.isReading,
    };
    const drawn = parts.draw(
      'readRow',
      criteriaRows,
      (readRow, into, rollback) => ({
        element: readRow(into, input, kitFor('criteria', rollback)),
      }),
    );
    criterionDraws.push(drawn);
    const root = drawn.built.element;
    rowAction(root, () => deps.run(qualify(PLUGIN_ID, 'selectRead')));
    root.classList.toggle('is-selected', state.isReading);
    root.classList.toggle(
      'is-cursor',
      state.isReading && state.focus === 'criteria' && openBox === null,
    );
  };

  const drawCriteria = (state: LabelsPageState) => {
    const heldDraws = criterionDraws;
    criterionDraws = [];
    disposeDraws(heldDraws);
    criteriaRows.replaceChildren();
    drawReadRow(state);
    criteriaRows.append(statusSlot);
    for (const criterion of state.criteria) {
      const drawn = parts.draw(
        'criterionRow',
        criteriaRows,
        (criterionRow, into, rollback) => ({
          element: criterionRow(
            into,
            criterionRowInput(criterion, state.need),
            kitFor('criteria', rollback),
          ),
        }),
      );
      criterionDraws.push(drawn);
      const root = drawn.built.element;
      rowAction(root, () =>
        deps.runKey(labelsSelectCriterionCommand, criterion.id),
      );
      const isSelected = criterion.id === state.criterion;
      root.classList.toggle('is-selected', isSelected);
      root.classList.toggle(
        'is-cursor',
        isSelected && state.focus === 'criteria' && openBox === null,
      );
    }
    criteriaPane.classList.toggle(
      'is-pane-inactive',
      state.focus !== 'criteria',
    );
    criteriaRows
      .querySelector('.is-selected')
      ?.scrollIntoView({ block: 'nearest' });
  };

  // Draws the filters into the filter bar, or in Read mode the queue header
  // once the queue was read, the bar hidden until then.
  const drawFilters = (state: LabelsPageState) => {
    if (!state.isReading) {
      filterBar.hidden = false;
      parts.redraw('filters', filterBar, (filters, into, rollback) => ({
        element: filters(
          into,
          { home: state.home, state: state.state, filter: state.filter },
          kitFor('examples', rollback),
        ),
      }));
      return;
    }
    const { queue } = state;
    filterBar.hidden = queue === null;
    if (queue === null) {
      return;
    }
    const input = {
      read: queue.read,
      target: queue.target,
      kinds: queue.kinds.count,
      addedInLast10: queue.kinds.addedInLast10,
    };
    parts.redraw(
      'queueHeader',
      filterBar,
      (queueHeader, into, rollback) => ({
        element: queueHeader(into, input, kitFor('queue', rollback)),
      }),
      'filters',
    );
  };

  // Draws the examples pane's empty line `input`, when there is one.
  const drawEmpty = (input: EmptyInput | null, scope: LabelsBaseScope) => {
    if (input === null) {
      return;
    }
    exampleDraws.push(
      parts.draw('empty', exampleRows, (empty, into, rollback) => ({
        element: empty(into, input, kitFor(scope, rollback)),
      })),
    );
  };

  const drawExamples = (state: LabelsPageState) => {
    const heldDraws = exampleDraws;
    exampleDraws = [];
    disposeDraws(heldDraws);
    exampleRows.replaceChildren();
    if (state.isReading) {
      drawQueueRows(state);
    } else {
      drawExampleRows(state);
    }
    examplesPane.classList.toggle(
      'is-pane-inactive',
      state.focus !== 'examples',
    );
    filterFrame.hidden =
      state.isReading ||
      (openBox?.kind !== 'filter' && state.filter.trim() === '');
    if (openBox?.kind !== 'filter') {
      filterBox.value = state.filter;
    }
    exampleRows
      .querySelector('.is-selected')
      ?.scrollIntoView({ block: 'nearest' });
  };

  const drawQueueRows = (state: LabelsPageState) => {
    for (const row of state.queue?.examples ?? []) {
      const isSelected = row.id === state.readExample;
      const drawn = parts.draw(
        'queueRow',
        exampleRows,
        (queueRow, into, rollback) => ({
          element: queueRow(
            into,
            queueRowInput(row, isSelected),
            kitFor('queue', rollback),
          ),
        }),
      );
      exampleDraws.push(drawn);
      const root = drawn.built.element;
      rowAction(root, () => deps.runKey(labelsSelectExampleCommand, row.id));
      root.classList.toggle('is-selected', isSelected);
      root.classList.toggle(
        'is-cursor',
        isSelected && state.focus === 'examples' && openBox === null,
      );
    }
    const reason = queueEmptyReason(state);
    drawEmpty(
      reason === null
        ? null
        : { reason, criterion: null, problem: state.queueProblem },
      'queue',
    );
  };

  const drawExampleRows = (state: LabelsPageState) => {
    for (const row of visibleExamples(state)) {
      const isSelected = row.id === state.example;
      const drawn = parts.draw(
        'exampleRow',
        exampleRows,
        (exampleRow, into, rollback) => ({
          element: exampleRow(
            into,
            exampleRowInput(row, isSelected ? cursorPrompt(row) : []),
            kitFor('examples', rollback),
          ),
        }),
      );
      exampleDraws.push(drawn);
      const root = drawn.built.element;
      rowAction(root, () => deps.runKey(labelsSelectExampleCommand, row.id));
      root.classList.toggle('is-selected', isSelected);
      root.classList.toggle(
        'is-cursor',
        isSelected && state.focus === 'examples' && openBox === null,
      );
    }
    const reason = emptyReason(state);
    drawEmpty(
      reason === null
        ? null
        : {
            reason,
            criterion: state.criterion,
            problem: state.examplesProblem,
          },
      'examples',
    );
  };

  // The judge model of `view`, computed once per landed view.
  const modelOf = (view: LabelsExampleView): JudgeModel => {
    if (judgeModel?.view !== view) {
      judgeModel = judgeModelOf(view);
    }
    return judgeModel;
  };

  // The conversation of `view`, built once per landed read view.
  const readEntriesOf = (view: ReadView): ConversationEntry[] => {
    if (readEntries?.view !== view) {
      readEntries = {
        view,
        entries: conversationEntries(view.evidence, 'read'),
      };
    }
    return readEntries.entries;
  };

  // Each judge part's input now; every part but the head null while the
  // head shows no example, and all null while no criterion exists outside
  // Read mode.
  const judgeInputs = (state: LabelsPageState): JudgeInputs | null => {
    if (state.isReading) {
      return readInputs(state);
    }
    if (state.criteria.length === 0) {
      return null;
    }
    const head = judgeHeadInput(state);
    const { view } = state;
    const pair = cursorPair(state);
    if (head.kind !== 'shown' || view === null || pair === null) {
      return headOnly(head);
    }
    const model = modelOf(view);
    const dropped = cursorRow(state)?.dropped ?? view.example.dropped;
    return {
      judgeHead: head,
      gradingBlock: gradingBlockInput(view, model, state.moment),
      conversation: { entries: model.entries },
      answers: {
        kind: 'grade',
        input: answersInput(view, model, {
          isBadPickOpen: openBox?.kind === 'badReason',
          dropped,
          pendingNote: noteFor(state, pair),
        }),
      },
      judgeText: { text: view.text, isShown: state.isJudgeTextShown },
    };
  };

  // The read view's parts: the head, then once the view landed the
  // conversation and the read answers; no grading block and no judge text.
  const readInputs = (state: LabelsPageState): JudgeInputs => {
    const head = readHeadInput(state);
    const view = state.readView;
    const example = state.readExample;
    if (head.kind !== 'shown' || view === null || example === null) {
      return headOnly(head);
    }
    return {
      judgeHead: head,
      gradingBlock: null,
      conversation: { entries: readEntriesOf(view) },
      answers: {
        kind: 'read',
        input: {
          verdict: view.read?.verdict ?? null,
          note: view.read?.note ?? '',
          pendingNote: readNoteFor(state, example),
          prompt: promptOf(READ_ANSWERS_PROMPT),
        },
      },
      judgeText: null,
    };
  };

  // Each judge part's draw key: the small inputs as JSON with the mode, the
  // conversation by its landed view and the judge text by its sha, never its
  // text.
  const judgeKeys = (
    state: LabelsPageState,
    inputs: JudgeInputs | null,
  ): Record<JudgePart, unknown> => {
    const mode = scopeOf('judge', state.isReading);
    const json = (input: object | null) =>
      input === null ? null : `${mode}:${JSON.stringify(input)}`;
    const judgeText = inputs?.judgeText ?? null;
    const landedView = state.isReading ? state.readView : state.view;
    return {
      judgeHead: json(inputs?.judgeHead ?? null),
      gradingBlock: json(inputs?.gradingBlock ?? null),
      conversation: (inputs?.conversation ?? null) === null ? null : landedView,
      answers: json(inputs?.answers ?? null),
      judgeText:
        judgeText === null || state.view === null
          ? null
          : `${state.view.textSha}:${judgeText.isShown}`,
    };
  };

  // Draws `holder`'s part again with `draw`, or empties it for a null draw.
  const redrawHolder = (
    holder: JudgeHolder,
    key: unknown,
    draw: ((into: HTMLElement) => DrawnRoot) | null,
  ) => {
    holder.key = key;
    const held = holder.drawn;
    holder.drawn = null;
    try {
      held?.dispose();
    } finally {
      holder.element.replaceChildren();
    }
    if (draw !== null) {
      holder.drawn = draw(holder.element);
    }
  };

  // Draws an answers part with the note, drop and bad boxes as its slots,
  // each placed at its root when the part left it out.
  const answersRoot = (
    scope: LabelsBaseScope,
    rollback: RollbackDeps,
    drawAnswers: (kit: AnswersKit) => HTMLElement,
  ): { element: HTMLElement } => {
    const slots = [
      appSlot(noteFrame, 'noteBox', rollback),
      appSlot(dropFrame, 'dropBox', rollback),
      appSlot(badFrame, 'badBox', rollback),
    ] as const;
    const [note, drop, bad] = slots;
    const root = drawAnswers({
      ...kitFor(scope, rollback),
      noteBox: note.place,
      dropBox: drop.place,
      badBox: bad.place,
    });
    for (const slot of slots) {
      slot.placeIfLeftOut(root);
    }
    return { element: root };
  };

  // The draw of judge part `part` with its input in the kit `scope`, null for
  // no input.
  const judgePartDraw = (
    part: JudgePart,
    inputs: JudgeInputs | null,
    scope: LabelsBaseScope,
  ): ((into: HTMLElement) => DrawnRoot) | null => {
    switch (part) {
      case 'judgeHead': {
        const input = inputs?.judgeHead;
        return input === undefined
          ? null
          : (into) =>
              parts.draw('judgeHead', into, (judgeHead, at, rollback) => ({
                element: judgeHead(at, input, kitFor(scope, rollback)),
              }));
      }
      case 'gradingBlock': {
        const input = inputs?.gradingBlock ?? null;
        return input === null
          ? null
          : (into) =>
              parts.draw('gradingBlock', into, (grading, at, rollback) => ({
                element: grading(at, input, kitFor(scope, rollback)),
              }));
      }
      case 'conversation': {
        const input = inputs?.conversation ?? null;
        return input === null
          ? null
          : (into) =>
              parts.draw(
                'conversation',
                into,
                (conversation, at, rollback) => ({
                  element: conversation(at, input, kitFor(scope, rollback)),
                }),
              );
      }
      case 'answers': {
        const draw = inputs?.answers ?? null;
        if (draw === null) {
          return null;
        }
        return (into) =>
          draw.kind === 'grade'
            ? parts.draw('answers', into, (answers, at, rollback) =>
                answersRoot(scope, rollback, (kit) =>
                  answers(at, draw.input, kit),
                ),
              )
            : parts.draw('readAnswers', into, (readAnswers, at, rollback) =>
                answersRoot(scope, rollback, (kit) =>
                  readAnswers(at, draw.input, kit),
                ),
              );
      }
      case 'judgeText': {
        const input = inputs?.judgeText ?? null;
        return input === null
          ? null
          : (into) =>
              parts.draw('judgeText', into, (judgeText, at, rollback) => ({
                element: judgeText(at, input, kitFor(scope, rollback)),
              }));
      }
    }
  };

  // Draws each judge part whose key changed: at the top for another example,
  // at the kept scroll for the same one. Then scrolls to the moment cursor
  // when it changed, and marks its entry while the judge holds the keys.
  const drawJudge = (state: LabelsPageState) => {
    judgePane.classList.toggle('is-pane-inactive', state.focus !== 'judge');
    const inputs = judgeInputs(state);
    const keys = judgeKeys(state, inputs);
    const changed = JUDGE_PARTS.filter(
      (part) => holders[part].key !== keys[part],
    );
    if (changed.length > 0) {
      const scope = scopeOf('judge', state.isReading);
      const example = state.isReading ? state.readExample : state.example;
      const shown = `${scope}:${example}`;
      const scrollTop = shown === judgeExample ? judgePane.scrollTop : 0;
      judgeExample = shown;
      const typing = typedBox();
      for (const part of changed) {
        redrawHolder(
          holders[part],
          keys[part],
          judgePartDraw(part, inputs, scope),
        );
      }
      if (holders.answers.drawn === null) {
        const frames = [noteFrame, dropFrame, badFrame];
        // A re-append blurs a focused input in it.
        judgeBody.append(
          ...frames.filter((frame) => frame.parentElement !== judgeBody),
        );
      }
      if (changed.includes('answers')) {
        refocusTyping(typing);
      }
      judgePane.scrollTop = scrollTop;
    }
    syncMoment(state, changed.includes('conversation'));
  };

  // The open answers box's input with its caret, which a draw of `answers`
  // moves; null while no such box is open.
  const typedBox = () => {
    const box = openBox;
    if (box === null || box.kind === 'filter' || box.kind === 'badReason') {
      return null;
    }
    const input = textBoxOf(box);
    return { input, start: input.selectionStart, end: input.selectionEnd };
  };

  const refocusTyping = (typing: ReturnType<typeof typedBox>) => {
    if (typing === null) {
      return;
    }
    typing.input.focus();
    typing.input.selectionStart = typing.start;
    typing.input.selectionEnd = typing.end;
  };

  // Scrolls the moment cursor's entry into view when the cursor moved, and
  // marks it while the judge holds the keys.
  const syncMoment = (state: LabelsPageState, isRedrawn: boolean) => {
    const isMoved = state.moment !== shownMoment;
    shownMoment = state.moment;
    if (isMoved || isRedrawn) {
      momentEntry?.classList.remove('is-cursor');
      momentEntry = momentEntryOf(state);
      if (isMoved) {
        momentEntry?.scrollIntoView({ block: 'center' });
      }
    }
    momentEntry?.classList.toggle(
      'is-cursor',
      state.focus === 'judge' && openBox === null,
    );
  };

  // The drawn conversation entry of the moment cursor; null for none.
  const momentEntryOf = (state: LabelsPageState): HTMLElement | null => {
    if (state.view === null || state.moment === null) {
      return null;
    }
    const n = String(modelOf(state.view).momentNs[state.moment]);
    for (const entry of judgeBody.querySelectorAll<HTMLElement>('[data-n]')) {
      if (entry.dataset.n === n) {
        return entry;
      }
    }
    return null;
  };

  // ── Reads ──────────────────────────────────────────────────────────────
  // The cursor criterion's examples, read once a new criterion cursor rests;
  // a failed read leaves a waiting undo to the next read that lands.
  const examplesReader = createRestedRead<string, LabelsExampleRow[]>({
    timers: deps.timers,
    restMs: READ_REST_MS,
    key: (criterion) => criterion,
    ask: (criterion) => channel.invoke('examples', criterion),
    landed: (criterion, rows) =>
      dispatch({ type: 'examplesRead', criterion, rows }),
    failed(criterion, error) {
      deps.log(`examples failed: ${errorText(error)}`);
      dispatch({
        type: 'examplesFailed',
        criterion,
        problem: errorText(error),
      });
    },
  });

  // The cursor example's judge view, read once a new example cursor rests.
  const showReader = createRestedRead<CursorPair, LabelsExampleView>({
    timers: deps.timers,
    restMs: READ_REST_MS,
    key: pairKey,
    ask: (pair) => channel.invoke('show', pair.criterion, pair.example),
    landed: (pair, view) => dispatch({ type: 'viewRead', ...pair, view }),
    failed(pair, error) {
      deps.log(`show failed: ${errorText(error)}`);
      dispatch({ type: 'viewFailed', ...pair, problem: errorText(error) });
    },
  });

  // The Read queue, read once the Read row rests; its one key makes it one
  // read.
  const queueReader = createRestedRead<'queue', ReadsQueue>({
    timers: deps.timers,
    restMs: READ_REST_MS,
    key: (target) => target,
    ask: () => channel.invoke('readQueue'),
    landed: (_target, queue) => dispatch({ type: 'queueRead', queue }),
    failed(_target, error) {
      deps.log(`queue failed: ${errorText(error)}`);
      dispatch({ type: 'queueFailed', problem: errorText(error) });
    },
  });

  // The queue cursor's read view, read once a new queue cursor rests.
  const readViewReader = createRestedRead<string, ReadView>({
    timers: deps.timers,
    restMs: READ_REST_MS,
    key: (example) => example,
    ask: (example) => channel.invoke('readShow', example),
    landed: (example, view) =>
      dispatch({ type: 'readViewRead', example, view }),
    failed(example, error) {
      deps.log(`read show failed: ${errorText(error)}`);
      dispatch({
        type: 'readViewFailed',
        example,
        problem: errorText(error),
      });
    },
  });

  // ── Focus ──────────────────────────────────────────────────────────────
  // Moves the DOM focus to the pane the keys act on, when their scope
  // changed, and logs the scope that took them; a click's own focus stays
  // put.
  const syncFocus = (state: LabelsPageState, always: boolean) => {
    const scope = scopeOf(state.focus, state.isReading);
    const isChanged = scope !== shownScope;
    if (!deps.isShown() || (!always && !isChanged)) {
      return;
    }
    shownScope = scope;
    if (isChanged) {
      deps.log(`${scope} focused`);
    }
    if (isFocusFromClick) {
      return;
    }
    paneElements[state.focus].focus();
  };

  const syncTargets = (state: LabelsPageState) => {
    if (!deps.isShown()) {
      return;
    }
    deps.setScope(scopeOf(state.focus, state.isReading));
    deps.setResizeTarget(resizeTargets[state.focus]);
    deps.setFocusTarget(focusTarget);
  };

  const logChanges = (state: LabelsPageState) => {
    const context = state.isReading
      ? READ_CONTEXT
      : (state.criterion ?? NO_CRITERION);
    if (context !== shownContext) {
      shownContext = context;
      deps.setContext(context);
    }
    if (state.criterion !== shownCriterion) {
      shownCriterion = state.criterion;
      if (state.criterion !== null) {
        deps.log(`criterion ${state.criterion}`);
      }
    }
    if (state.isReading !== shownReading) {
      shownReading = state.isReading;
      // Each visit to the Read row logs its queue cursor afresh.
      shownReadExample = null;
      if (state.isReading) {
        deps.log('read row');
      }
    }
    if (state.isReading && state.readExample !== shownReadExample) {
      shownReadExample = state.readExample;
      if (state.readExample !== null) {
        deps.log(`queue ${state.readExample}`);
      }
    }
    if (state.example !== shownExample) {
      shownExample = state.example;
      if (state.example !== null) {
        deps.log(`example ${state.example}`);
      }
    }
  };

  const render = (always = false) => {
    const state = store.get();
    if (state.isReading !== panesReading) {
      drawPanes();
    }
    drawStatus(state);
    drawCriteria(state);
    drawFilters(state);
    drawExamples(state);
    drawJudge(state);
    examplesReader.afterRest(state.criterion);
    showReader.afterRest(cursorPair(state));
    queueReader.afterRest(state.isReading ? 'queue' : null);
    readViewReader.afterRest(state.isReading ? state.readExample : null);
    logChanges(state);
    syncTargets(state);
    syncFocus(state, always);
  };

  const setFocus = (pane: LabelsFocus) => {
    dispatch({ type: 'focus', pane });
    render(true);
  };

  // A focus that lands inside a pane the keys are not on, a click on its
  // contents, hands that pane the keys and leaves the click's DOM focus. The
  // open box's input takes the focus without the keys moving: the note box
  // sits in the judge while the examples may hold them.
  for (const pane of ['criteria', 'examples', 'judge'] as const) {
    paneElements[pane].addEventListener('focusin', (event) => {
      const isHeldPane = store.get().focus === pane;
      const isOpenBoxInput =
        openBox !== null && event.target === openBoxInput(openBox);
      if (isHeldPane || isOpenBoxInput) {
        return;
      }
      isFocusFromClick = true;
      try {
        setFocus(pane);
      } finally {
        isFocusFromClick = false;
      }
    });
  }

  // The focus keys: right from the criteria to the examples to the judge,
  // left back, and down and up between the panes a stacked split puts one
  // over the other; every other move answers false.
  const focusTarget: FocusTarget = {
    move(direction) {
      const to = paneTo(store.get().focus, direction, {
        criteria: criteriaSplit.element.classList.contains('is-stacked'),
        examples: examplesSplit.element.classList.contains('is-stacked'),
      });
      if (to === null) {
        return false;
      }
      setFocus(to);
      return true;
    },
  };

  drawPanes();
  render();
  store.subscribe(() => render());
  store.subscribe(() => deps.placeChanged(placeOf(store.get())));

  // ── Writes ─────────────────────────────────────────────────────────────
  // The cursor pair a write key acts on, with whether its example is
  // dropped; null, logged, while a write is in flight or no example is under
  // the cursor.
  const writeTarget = (): (CursorPair & { isDropped: boolean }) | null => {
    const state = store.get();
    if (state.isWriting) {
      deps.log('busy');
      return null;
    }
    const pair = cursorPair(state);
    if (pair === null) {
      deps.log('no example');
      return null;
    }
    return { ...pair, isDropped: (cursorRow(state)?.dropped ?? null) !== null };
  };

  const toastDropped = (example: string) =>
    deps.toast(`${example} is dropped: x undrops it`, 'error');

  // Runs `call` as the one write in flight, then `settled` with its result
  // and whether the user moved a cursor meanwhile; a rejection logs
  // `<name> failed: <text>` and toasts the text.
  const write = <R>(
    name: string,
    call: () => Promise<R>,
    settled: (result: R, hasUserMoved: boolean) => void,
  ) => {
    const movesAtStart = userMoves;
    dispatch({ type: 'writeStarted' });
    call().then(
      (result) => {
        if (isDisposed) {
          return;
        }
        dispatch({ type: 'writeEnded' });
        settled(result, userMoves !== movesAtStart);
      },
      (error: unknown) => {
        if (isDisposed) {
          return;
        }
        dispatch({ type: 'writeEnded' });
        writeFailed(name, errorText(error));
      },
    );
  };

  const writeFailed = (name: string, problem: string) => {
    deps.toast(problem, 'error');
    deps.log(`${name} failed: ${problem}`);
  };

  // Runs `call` as a write that answers `pair`'s example: once it lands, the
  // cursor moves on as after any answer and `done` is logged. The pair's
  // pending note is cleared unless `keepsNote`.
  const writeAnswer = (
    name: string,
    pair: CursorPair,
    call: () => Promise<LabelsWriteResult>,
    done: string,
    { keepsNote } = { keepsNote: false },
  ) => {
    const { criterion, example } = pair;
    const next = nextToLabel(visibleExamples(store.get()), example);
    write(name, call, (result, hasUserMoved) => {
      if (!result.ok) {
        writeFailed(name, result.problem);
        return;
      }
      dispatch({
        type: 'answered',
        criterion,
        example,
        next,
        hasUserMoved,
        keepsNote,
      });
      deps.log(done);
    });
  };

  // The cursor pair an answer key acts on; null, toasted, on a dropped
  // example.
  const answerTarget = (): CursorPair | null => {
    const target = writeTarget();
    if (target === null) {
      return null;
    }
    if (target.isDropped) {
      toastDropped(target.example);
      return null;
    }
    return { criterion: target.criterion, example: target.example };
  };

  const answer = (value: AnswerValue) => {
    const pair = answerTarget();
    if (pair === null) {
      return;
    }
    const { criterion, example } = pair;
    const note = noteFor(store.get(), pair) ?? '';
    writeAnswer(
      'answer',
      pair,
      () => channel.invoke('answer', criterion, example, value, note),
      `answered ${example} ${value}`,
    );
  };

  // Sends the bad answer with `reason` for the pair the pick opened on: the
  // bad note box's trimmed text, else the pending note.
  const acceptBad = (pair: CursorPair, reason: BadReason) => {
    if (store.get().isWriting) {
      deps.log('busy');
      return;
    }
    const text = badBox.value.trim();
    closeBox();
    const { criterion, example } = pair;
    const note = text === '' ? (noteFor(store.get(), pair) ?? '') : text;
    writeAnswer(
      'answerBad',
      pair,
      () => channel.invoke('answerBad', criterion, example, reason, note),
      `answered ${example} bad ${reason}`,
    );
  };

  // Keeps the answer of a row waiting to be re-confirmed. The row's flag
  // decides, since the view is null for the read rest after a cursor move. A
  // keep sends no note, so a pending note stays for the next answer.
  const keep = () => {
    const pair = answerTarget();
    if (pair === null) {
      return;
    }
    const { criterion, example } = pair;
    const state = store.get();
    if (cursorRow(state)?.reconfirm !== true) {
      deps.log(`keep ignored: ${example} waits for no re-confirm`);
      return;
    }
    if (noteFor(state, pair) !== null) {
      deps.toast(
        `Keep sends no note: ${example}'s note waits for the next answer`,
        'info',
      );
      deps.log(`keep sends no note: ${example}'s note waits`);
    }
    writeAnswer(
      'keep',
      pair,
      () => channel.invoke('keep', criterion, example),
      `kept ${example}`,
      { keepsNote: true },
    );
  };

  const undrop = (example: string) => {
    write(
      'undrop',
      () => channel.invoke('undrop', example),
      (result) => {
        if (result.ok) {
          deps.log(`undropped ${example}`);
        } else {
          writeFailed('undrop', result.problem);
        }
      },
    );
  };

  // Sends the drop box's reason for the pair it opened on; a blank reason
  // keeps the box open.
  const acceptDrop = (pair: CursorPair) => {
    const reason = dropBox.value.trim();
    if (reason === '') {
      deps.toast('A drop needs a reason', 'error');
      deps.log('drop needs a reason');
      return;
    }
    closeBox();
    const { example } = pair;
    writeAnswer(
      'drop',
      pair,
      () => channel.invoke('drop', example, reason),
      `dropped ${example}`,
    );
  };

  // Stores the note box's trimmed text as the pending note of the pair it
  // opened on, or as the read note of the queue example it opened on; empty
  // text clears that note.
  const acceptNote = (pair: { criterion: string | null; example: string }) => {
    const text = noteBox.value.trim();
    closeBox();
    dispatch({ type: 'setNote', ...pair, text });
    deps.log(`${text === '' ? 'note cleared' : 'note set'} ${pair.example}`);
  };

  // The queue example a read key acts on; null, logged, while a write is in
  // flight or no queue example is under the cursor.
  const readTarget = (): string | null => {
    const state = store.get();
    if (state.isWriting) {
      deps.log('busy');
      return null;
    }
    if (!state.isReading || state.readExample === null) {
      deps.log('no example');
      return null;
    }
    return state.readExample;
  };

  // Writes the read `verdict` of the queue cursor's example with its read
  // note; once it lands, the cursor moves to the next example not read yet.
  const writeRead = (verdict: ReadVerdict) => {
    const example = readTarget();
    if (example === null) {
      return;
    }
    const state = store.get();
    const note = readNoteFor(state, example) ?? '';
    const next = nextUnread(state.queue?.examples ?? [], example);
    write(
      'read',
      () => channel.invoke('readNote', example, verdict, note),
      (result, hasUserMoved) => {
        if (!result.ok) {
          writeFailed('read', result.problem);
          return;
        }
        dispatch({ type: 'readWritten', example, next, hasUserMoved });
        deps.log(`read ${example} ${verdict}`);
      },
    );
  };

  // Moves the queue cursor to the next example not read yet, writing nothing.
  const skipRead = () => {
    const example = readTarget();
    if (example === null) {
      return;
    }
    const next = nextUnread(store.get().queue?.examples ?? [], example);
    if (next === null) {
      deps.log('nothing else to read');
      return;
    }
    userMoved(() => dispatch({ type: 'selectExample', id: next }));
    deps.log(`skipped ${example}`);
  };

  const openReadNote = () => {
    const example = readTarget();
    if (example === null || openBox !== null) {
      return;
    }
    openTextBox(
      { kind: 'readNote', scope: pushBox(), example },
      noteFrame,
      readNoteFor(store.get(), example) ?? '',
    );
  };

  // Steps back the last read; the queue cursor returns to its example.
  const undoRead = () => {
    if (store.get().isWriting) {
      deps.log('busy');
      return;
    }
    write(
      'undo read',
      () => channel.invoke('undoRead'),
      (result, hasUserMoved) => {
        if (!result.ok) {
          writeFailed('undo read', result.problem);
          return;
        }
        const { example } = result;
        if (example === null) {
          deps.log('undid read');
          return;
        }
        dispatch({ type: 'readUndone', example, hasUserMoved });
        deps.log(`undid read ${example}`);
      },
    );
  };

  const undo = () => {
    if (store.get().isWriting) {
      deps.log('busy');
      return;
    }
    write(
      'undo',
      () => channel.invoke('undo'),
      (result, hasUserMoved) => {
        if (!result.ok) {
          writeFailed('undo', result.problem);
          return;
        }
        const { criterion, example } = result;
        if (criterion === null || example === null) {
          deps.log('undid');
          return;
        }
        dispatch({ type: 'undone', criterion, example, hasUserMoved });
        if (hasUserMoved) {
          // No wait began, so `dispatch` has no outcome to log.
          deps.log(`undid ${example}, moved away`);
          return;
        }
        const cursor = store.get().criterion;
        if (cursor !== null) {
          examplesReader.now(cursor);
        }
      },
    );
  };

  // ── Boxes ──────────────────────────────────────────────────────────────
  const closeBox = () => {
    if (openBox === null) {
      return;
    }
    const closed = openBox;
    openBox = null;
    closed.scope.pop();
    switch (closed.kind) {
      case 'filter': {
        const text = store.get().filter.trim();
        deps.log(text === '' ? 'filter cleared' : `filter ${text}`);
        break;
      }
      case 'note':
      case 'readNote':
        noteFrame.hidden = true;
        break;
      case 'drop':
        dropFrame.hidden = true;
        break;
      case 'bad':
        badFrame.hidden = true;
        break;
      case 'badReason':
        break;
    }
    render(true);
  };

  // Pushes `scope`, the box scope unless named, closing the box when the base
  // scope changes under it.
  const pushBox = (scope: 'box' | 'badReason' = 'box'): PushedScope => {
    const pushed = deps.pushScope(scope);
    pushed.onBaseChanged(() => {
      if (openBox?.scope === pushed) {
        closeBox();
      }
    });
    return pushed;
  };

  // Opens `box`, its input filled with `text`, and puts the typing focus in
  // it; a box in the answers scrolls into view.
  const openTextBox = (box: TextBox, frame: HTMLElement, text: string) => {
    openBox = box;
    const input = textBoxOf(box);
    frame.hidden = false;
    input.value = text;
    render();
    input.focus();
    input.select();
    if (box.kind !== 'filter') {
      frame.scrollIntoView({ block: 'nearest' });
    }
  };

  // Opens the bad-example reason pick for `pair` and scrolls the answers
  // into view.
  const openBadPick = (pair: CursorPair) => {
    openBox = { kind: 'badReason', scope: pushBox('badReason'), pair };
    render();
    holders.answers.drawn?.built.element.scrollIntoView({ block: 'nearest' });
    deps.log('bad box open');
  };

  const logMoment = () => {
    const state = store.get();
    const count = momentCount(state);
    deps.log(
      state.moment === null
        ? 'no moments'
        : `moment ${state.moment + 1} of ${count}`,
    );
  };

  filterBox.addEventListener('input', () => {
    dispatch({ type: 'setFilter', text: filterBox.value });
  });

  // ── Commands ───────────────────────────────────────────────────────────
  // Runs the user's cursor move `move`, counting it when a cursor moved.
  const userMoved = (move: () => void) => {
    const before = store.get();
    move();
    const after = store.get();
    const isMoved =
      after.criterion !== before.criterion ||
      after.example !== before.example ||
      after.pendingExample !== before.pendingExample ||
      after.isReading !== before.isReading ||
      after.readExample !== before.readExample;
    if (isMoved) {
      userMoves += 1;
    }
  };

  const listMove = (to: 'down' | 'up' | 'top' | 'bottom') => () => {
    const { focus } = store.get();
    if (focus !== 'judge') {
      userMoved(() => dispatch({ type: 'move', pane: focus, to }));
    }
  };

  const logHome = () => deps.log(`home ${store.get().home}`);
  const logState = () => deps.log(`state ${store.get().state}`);

  const scrollJudge = (step: ScrollStep, direction: 1 | -1) => {
    const scroll = scrollContent(
      judgePane,
      step,
      direction,
      textLineHeightPx(judgePane),
    );
    deps.log(scrollText('the judge view', step, direction, scroll));
  };
  const scrollJudgeTo = (edge: ScrollEdge) => {
    scrollToEdge(judgePane, edge);
    deps.log(edgeText('the judge view', edge));
  };

  // Every key acts on Labels alone: a command run while Labels is hidden
  // logs `<command> ignored: Labels is hidden` and does nothing.
  const whileShown = (command: LabelsCommand, run: () => void) => () => {
    if (!deps.isShown()) {
      deps.log(`${command} ignored: Labels is hidden`);
      return;
    }
    run();
  };

  const commands: Record<LabelsCommand, () => void> = {
    selectRead: whileShown('selectRead', () => {
      userMoved(() => dispatch({ type: 'selectRead' }));
      setFocus('criteria');
    }),
    listDown: whileShown('listDown', listMove('down')),
    listUp: whileShown('listUp', listMove('up')),
    listTop: whileShown('listTop', listMove('top')),
    listBottom: whileShown('listBottom', listMove('bottom')),
    activate: whileShown('activate', () => {
      switch (store.get().focus) {
        case 'criteria':
          setFocus('examples');
          return;
        case 'examples':
          setFocus('judge');
          return;
        case 'judge':
          return;
      }
    }),
    rescan: whileShown('rescan', () => {
      deps.run(qualify(PLUGIN_ID, 'refresh'));
      deps.log('rescan');
    }),
    cycleHome: whileShown('cycleHome', () => {
      dispatch({ type: 'cycleHome' });
      logHome();
    }),
    cycleState: whileShown('cycleState', () => {
      dispatch({ type: 'cycleState' });
      logState();
    }),
    filter: whileShown('filter', () => {
      if (openBox === null) {
        openTextBox(
          { kind: 'filter', scope: pushBox() },
          filterFrame,
          store.get().filter,
        );
      }
    }),
    answerYes: whileShown('answerYes', () => answer('yes')),
    answerNo: whileShown('answerNo', () => answer('no')),
    answerNa: whileShown('answerNa', () => answer('na')),
    answerBad: whileShown('answerBad', () => {
      if (openBox !== null) {
        return;
      }
      const pair = answerTarget();
      if (pair !== null) {
        openBadPick(pair);
      }
    }),
    keep: whileShown('keep', keep),
    readWrong: whileShown('readWrong', () => writeRead('wrong')),
    readFine: whileShown('readFine', () => writeRead('fine')),
    skip: whileShown('skip', () => {
      if (store.get().isReading) {
        skipRead();
        return;
      }
      const target = writeTarget();
      if (target === null) {
        return;
      }
      const next = nextToLabel(visibleExamples(store.get()), target.example);
      if (next === null) {
        deps.log('nothing else to label');
        return;
      }
      userMoved(() => dispatch({ type: 'selectExample', id: next }));
      deps.log(`skipped ${target.example}`);
    }),
    note: whileShown('note', () => {
      if (store.get().isReading) {
        openReadNote();
        return;
      }
      const target = writeTarget();
      if (target === null || openBox !== null) {
        return;
      }
      if (target.isDropped) {
        toastDropped(target.example);
        return;
      }
      const pair = { criterion: target.criterion, example: target.example };
      openTextBox(
        { kind: 'note', scope: pushBox(), pair },
        noteFrame,
        noteFor(store.get(), pair) ?? '',
      );
    }),
    drop: whileShown('drop', () => {
      const target = writeTarget();
      if (target === null || openBox !== null) {
        return;
      }
      if (target.isDropped) {
        undrop(target.example);
        return;
      }
      const pair = { criterion: target.criterion, example: target.example };
      openTextBox({ kind: 'drop', scope: pushBox(), pair }, dropFrame, '');
      deps.log('drop box open');
    }),
    undo: whileShown('undo', () => {
      if (store.get().isReading) {
        undoRead();
      } else {
        undo();
      }
    }),
    toggleJudgeText: whileShown('toggleJudgeText', () => {
      dispatch({ type: 'toggleJudgeText' });
      const isShown = store.get().isJudgeTextShown;
      if (isShown) {
        holders.judgeText.drawn?.built.element.scrollIntoView({
          block: 'nearest',
        });
      }
      deps.log(isShown ? 'judge text shown' : 'judge text hidden');
    }),
    nextMoment: whileShown('nextMoment', () => {
      dispatch({ type: 'stepMoment', by: 1 });
      logMoment();
    }),
    prevMoment: whileShown('prevMoment', () => {
      dispatch({ type: 'stepMoment', by: -1 });
      logMoment();
    }),
    lineDown: whileShown('lineDown', () => scrollJudge('line', 1)),
    lineUp: whileShown('lineUp', () => scrollJudge('line', -1)),
    halfPageDown: whileShown('halfPageDown', () => scrollJudge('halfPage', 1)),
    halfPageUp: whileShown('halfPageUp', () => scrollJudge('halfPage', -1)),
    scrollTop: whileShown('scrollTop', () => scrollJudgeTo('top')),
    scrollEnd: whileShown('scrollEnd', () => scrollJudgeTo('end')),
    boxAccept: whileShown('boxAccept', () => {
      switch (openBox?.kind) {
        case 'filter':
          closeBox();
          return;
        case 'note':
          acceptNote(openBox.pair);
          return;
        case 'readNote':
          acceptNote({ criterion: null, example: openBox.example });
          return;
        case 'drop':
          acceptDrop(openBox.pair);
          return;
        case 'bad':
          acceptBad(openBox.pair, openBox.reason);
          return;
        case 'badReason':
        case undefined:
          return;
      }
    }),
    boxCancel: whileShown('boxCancel', () => {
      if (openBox?.kind === 'filter') {
        dispatch({ type: 'setFilter', text: '' });
      }
      closeBox();
    }),
  };

  return {
    sheet: contentSheet,
    load: () => dispatch({ type: 'slot', value: deps.labelsState() }),
    changed() {
      const state = store.get();
      if (state.isReading) {
        queueReader.now('queue');
        if (state.readExample !== null) {
          readViewReader.now(state.readExample);
        }
        return;
      }
      if (state.criterion !== null) {
        examplesReader.now(state.criterion);
      }
      const pair = cursorPair(state);
      if (pair !== null) {
        showReader.now(pair);
      }
    },
    readsSettled() {
      return new Promise<void>((resolve) => {
        if (isCursorSettled(store.get())) {
          resolve();
          return;
        }
        const listener = store.subscribe(() => {
          if (isCursorSettled(store.get())) {
            listener.dispose();
            resolve();
          }
        });
      });
    },
    shown() {
      render(true);
      deps.log('shown');
    },
    focusMain: () => setFocus(store.get().focus),
    setLayouts(next) {
      parts.setLayouts(next);
      drawPanes();
      render(true);
      if (openBox !== null) {
        openBoxInput(openBox)?.focus();
      }
    },
    dispose() {
      isDisposed = true;
      examplesReader.dispose();
      showReader.dispose();
      queueReader.dispose();
      readViewReader.dispose();
      const judgeDraws = JUDGE_PARTS.flatMap((part) => {
        const { drawn } = holders[part];
        holders[part].drawn = null;
        return drawn === null ? [] : [drawn];
      });
      const draws = [...criterionDraws, ...exampleDraws, ...judgeDraws];
      criterionDraws = [];
      exampleDraws = [];
      callEach<{ dispose(): void }>(
        [...draws, parts, criteriaSplit, examplesSplit],
        (each) => each.dispose(),
      );
    },
    commands,
    selectCriterion(id) {
      if (!store.get().criteria.some((criterion) => criterion.id === id)) {
        deps.log(`no criterion ${id}`);
        return;
      }
      userMoved(() => dispatch({ type: 'selectCriterion', id }));
      setFocus('criteria');
    },
    selectExample(id) {
      userMoved(() => dispatch({ type: 'selectExample', id }));
      setFocus('examples');
    },
    setHomeFilter(value) {
      const home = HOME_FILTERS.find((each) => each === value);
      if (home === undefined) {
        deps.log(`no home ${value}`);
        return;
      }
      dispatch({ type: 'setHome', home });
      logHome();
    },
    setStateFilter(value) {
      const state = STATE_FILTERS.find((each) => each === value);
      if (state === undefined) {
        deps.log(`no state ${value}`);
        return;
      }
      dispatch({ type: 'setState', state });
      logState();
    },
    pickBadReason(index) {
      const box = openBox;
      if (box?.kind !== 'badReason') {
        deps.log('no bad reason pick');
        return;
      }
      if (!Number.isInteger(index) || index < 1 || index > BAD_REASONS.length) {
        deps.log(`no reason ${index}`);
        return;
      }
      const reason = BAD_REASONS[index - 1];
      closeBox();
      deps.log(`bad reason ${reason}`);
      openTextBox(
        { kind: 'bad', scope: pushBox(), pair: box.pair, reason },
        badFrame,
        '',
      );
    },
    goToMoment(index) {
      const state = store.get();
      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= momentCount(state)
      ) {
        deps.log(`no moment ${index}`);
        return;
      }
      dispatch({ type: 'goToMoment', index });
      logMoment();
    },
  };
}

function pairKey(pair: CursorPair): string {
  return JSON.stringify([pair.criterion, pair.example]);
}

// The actions that act on the cursor example, in prompt order: a dropped
// example only undrops or undoes, and one waiting to be re-confirmed keeps
// first.
function cursorPrompt(row: LabelsExampleRow): PromptActionInput[] {
  if (row.dropped !== null) {
    return promptOf(DROPPED_PROMPT);
  }
  return promptOf(row.reconfirm ? RECONFIRM_PROMPT : KEPT_PROMPT);
}

function promptOf(
  actions: readonly [LabelsCommand, string][],
): PromptActionInput[] {
  return actions.map(([command, label]) => ({
    command: qualify(PLUGIN_ID, command),
    label,
  }));
}

// The criterion row's second detail line, `bad <total>: <code> <n>, …` with
// each reason above 0 in `BAD_REASONS` order; null with no bad answer.
function badLine(bad: LabelsCriterion['bad']): string | null {
  if (bad.total === 0) {
    return null;
  }
  const counts = BAD_REASONS.filter((reason) => bad.byReason[reason] > 0).map(
    (reason) => `${reason} ${bad.byReason[reason]}`,
  );
  return `bad ${bad.total}: ${counts.join(', ')}`;
}

function criterionRowInput(
  criterion: LabelsCriterion,
  need: number,
): CriterionRowInput {
  const { test, dev } = criterion.labels;
  return {
    id: criterion.id,
    status: criterion.status,
    bad: { total: criterion.bad.total, line: badLine(criterion.bad) },
    reconfirm: criterion.reconfirm,
    need,
    testYes: test.yes,
    testNo: test.no,
    na: test.na + dev.na,
    stale: criterion.stale,
    dropped: criterion.dropped,
    distance: distanceToCalibrate(criterion, need),
    poolShort: poolShortfall(criterion, need),
    isCalibrated: criterion.calibration?.decisive === true,
  };
}

function exampleRowInput(
  row: LabelsExampleRow,
  prompt: PromptActionInput[],
): ExampleRowInput {
  return {
    id: row.id,
    isPrivate: row.private,
    split: row.split,
    label: row.label,
    isStale: row.stale,
    isReconfirm: row.reconfirm,
    isOverride: row.flags.override,
    isNoMoment: row.flags.noMoment,
    dropped: row.dropped,
    task: row.task,
    prompt,
  };
}

// A queue row, its task left out for a private example, with the cursor
// prompt while selected.
function queueRowInput(row: ReadsQueueRow, isSelected: boolean): QueueRowInput {
  return {
    id: row.id,
    task: row.private ? null : row.task,
    isPrivate: row.private,
    verdict: row.read?.verdict ?? null,
    prompt: isSelected ? promptOf(QUEUE_PROMPT) : [],
  };
}

// The judge inputs of a head that shows no example: every other part null.
function headOnly(head: JudgeHeadInput): JudgeInputs {
  return {
    judgeHead: head,
    gradingBlock: null,
    conversation: null,
    answers: null,
    judgeText: null,
  };
}

// The read view's head for the queue cursor's example: none without one,
// failed when the read failed, reading until its view lands, else shown with
// no label.
function readHeadInput(state: LabelsPageState): JudgeHeadInput {
  const none: JudgeHeadInput = {
    kind: 'none',
    isReading: true,
    problem: null,
    example: null,
    label: null,
  };
  const view = state.readView;
  if (state.readExample === null) {
    return none;
  }
  if (state.readViewProblem !== null) {
    return { ...none, kind: 'failed', problem: state.readViewProblem };
  }
  if (view === null) {
    return { ...none, kind: 'reading' };
  }
  return { ...none, kind: 'shown', example: headExample(view.example) };
}

function headExample(example: LabelsExample): JudgeHeadInput['example'] {
  return {
    id: example.id,
    isPrivate: example.private,
    split: example.split,
    dropped: example.dropped,
  };
}

// The judge head of the cursor example: none without one, failed when the
// read failed, reading until its view lands, else shown.
function judgeHeadInput(state: LabelsPageState): JudgeHeadInput {
  const none: JudgeHeadInput = {
    kind: 'none',
    isReading: false,
    problem: null,
    example: null,
    label: null,
  };
  const { view } = state;
  if (cursorPair(state) === null) {
    return none;
  }
  if (state.viewProblem !== null) {
    return { ...none, kind: 'failed', problem: state.viewProblem };
  }
  if (view === null) {
    return { ...none, kind: 'reading' };
  }
  return {
    ...none,
    kind: 'shown',
    example: headExample(view.example),
    label:
      view.label === null
        ? null
        : {
            value: view.label.value,
            isStale: view.label.stale,
            isReconfirm: view.label.reconfirm,
          },
  };
}

// The judge model of `view`: its conversation, its moments with their pins,
// the answer rows' meanings, and the old body against the new while its
// answer waits to be re-confirmed.
function judgeModelOf(view: LabelsExampleView): JudgeModel {
  const { pins, more } = momentPins(view.evidence);
  const { previousBody, body } = view.criterion;
  const isReworded = view.label?.reconfirm === true && previousBody !== null;
  return {
    view,
    entries: conversationEntries(view.evidence, 'grade'),
    momentNs: moments(view.evidence).map((item) => item.n),
    pins,
    morePins: more,
    meanings: answerMeanings(view.criterion),
    reworded: isReworded ? wordDiff(previousBody, body) : null,
  };
}

function gradingBlockInput(
  view: LabelsExampleView,
  model: JudgeModel,
  moment: number | null,
): GradingBlockInput {
  const { id, question, yesWhen, noWhen, lookAt } = view.criterion;
  return {
    criterion: { id, question, yesWhen, noWhen, lookAt },
    pins: model.pins,
    morePins: model.morePins,
    moment: { index: moment, count: model.momentNs.length },
    isNoMoment: view.flags.noMoment,
    override: view.flags.override,
    reworded: model.reworded,
  };
}

// The answer rows, the current answer's row selected, and what sits under
// them.
function answersInput(
  view: LabelsExampleView,
  model: JudgeModel,
  under: {
    isBadPickOpen: boolean;
    dropped: string | null;
    pendingNote: string | null;
  },
): AnswersInput {
  const { label } = view;
  return {
    rows: ANSWER_VALUES.map((value) => ({
      value,
      meaning: model.meanings[value],
      isSelected: label?.value === value,
    })),
    badReason: label?.value === 'bad' ? label.reason : null,
    isReconfirm: label?.reconfirm === true,
    isBadPickOpen: under.isBadPickOpen,
    badReasons: BAD_REASONS,
    dropped: under.dropped,
    pendingNote: under.pendingNote,
    note: label?.note ?? '',
    prompt: promptOf(under.dropped === null ? ANSWERS_PROMPT : DROPPED_PROMPT),
  };
}

// Which splits stack their panes now: the criteria over the examples and the
// judge, and the examples over the judge.
interface Stacking {
  criteria: boolean;
  examples: boolean;
}

// The pane a focus move toward `direction` reaches from `from`: right from
// the criteria to the examples to the judge, left back; down and up between
// the panes a stacked split puts one over the other; null for every other
// move.
function paneTo(
  from: LabelsFocus,
  direction: PaneDirection,
  stacked: Stacking,
): LabelsFocus | null {
  switch (`${from} ${direction}`) {
    case 'criteria right':
      return 'examples';
    case 'criteria down':
      return stacked.criteria ? 'examples' : null;
    case 'examples left':
      return 'criteria';
    case 'examples up':
      return stacked.criteria ? 'criteria' : null;
    case 'examples right':
      return 'judge';
    case 'examples down':
      return stacked.examples ? 'judge' : null;
    case 'judge left':
      return 'examples';
    case 'judge up':
      if (stacked.examples) {
        return 'examples';
      }
      return stacked.criteria ? 'criteria' : null;
    default:
      return null;
  }
}
