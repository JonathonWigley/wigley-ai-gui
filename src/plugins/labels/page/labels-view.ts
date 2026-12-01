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
  distanceToCalibrate,
  type HomeFilter,
  type LabelsChannel,
  type LabelsCriterion,
  type LabelsExampleRow,
  type LabelsPlace,
  type LabelsState,
  type LabelValue,
  labelsSelectCriterionCommand,
  labelsSelectExampleCommand,
  type StateFilter,
} from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import type {
  CompleteLabelsLayout,
  CriterionRowInput,
  ExampleRowInput,
  JudgeItemInput,
  LabelsLayout,
} from '../layouts/layout';
import type { labelsManifest } from '../manifest';
import {
  cursorRow,
  emptyReason,
  initialLabelsPageState,
  type LabelsFocus,
  type LabelsPageState,
  labelsReducer,
  nextToLabel,
  placeOf,
  poolShortfall,
  visibleExamples,
} from './labels-state';
import { createLabelsKit, type LabelsBaseScope } from './layout/labels-kit';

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

const HOME_FILTERS: readonly HomeFilter[] = ['all', 'private', 'public'];

const STATE_FILTERS: readonly StateFilter[] = [
  'toLabel',
  'labelled',
  'stale',
  'dropped',
  'all',
];

// The cursor prompt of an example that is kept, and of one dropped.
const KEPT_PROMPT: readonly [LabelsCommand, string][] = [
  ['answerYes', 'yes'],
  ['answerNo', 'no'],
  ['answerNa', 'n/a'],
  ['skip', 'skip'],
  ['note', 'note'],
  ['drop', 'drop'],
  ['undo', 'undo'],
];
const DROPPED_PROMPT: readonly [LabelsCommand, string][] = [
  ['drop', 'undrop'],
  ['undo', 'undo'],
];

// A drawn part whose root the view keeps, and the dispose of its anchors.
type DrawnRoot = DrawnPart<{ element: HTMLElement }>;

// Every page command but `showMode`, which the page part runs itself, and
// the four clicks, which take an arg.
export type LabelsCommand = Exclude<
  CommandsRunIn<typeof labelsManifest, 'page'>,
  | 'showMode'
  | 'selectCriterion'
  | 'selectExample'
  | 'setHomeFilter'
  | 'setStateFilter'
>;

// The one box open over the base scope: the id filter, or the note or drop
// box with the criterion and example it opened on.
type OpenBox =
  | { kind: 'filter'; scope: PushedScope }
  | { kind: 'note' | 'drop'; scope: PushedScope; pair: CursorPair };

interface CursorPair {
  criterion: string;
  example: string;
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
  setScope(scope: LabelsBaseScope): void;
  // Sets the divider the resize keys move, after each `setScope`.
  setResizeTarget(target: ResizeTarget | null): void;
  // Sets the panes the focus keys move between, after each `setScope`.
  setFocusTarget(target: FocusTarget | null): void;
  pushScope(scope: 'box'): PushedScope;
  run(command: CommandId): void;
  // Runs the command `key` with `arg`, as a click does: a criterion row's
  // click runs `labels.selectCriterion` and an example row's
  // `labels.selectExample`.
  runKey<A>(key: CommandKey<A>, arg: A): void;
  isShown(): boolean;
  // The title bar's detail: the cursor criterion's id, or `No criterion`.
  setContext(detail: string): void;
  // The `labels.state` slot's value now; `NO_LABELS_STATE` before the first.
  labelsState(): LabelsState;
  // The last page's place, put back once; null for none.
  savedPlace: LabelsPlace | null;
  // Hears the place after each change.
  placeChanged(place: LabelsPlace): void;
}

// Labels mode's view, logging under `labels`: the criteria pane beside the
// cursor criterion's examples beside the judge view of the cursor example.
// Every decision about what shows lives in `labelsReducer`; the view draws its
// state after each change, through the layout picked for each part, and draws
// with `default` until the first `setLayouts`. It asks main for a criterion's
// examples and an example's judge view once the cursor rests `READ_REST_MS`,
// and drops a reply a later ask replaced. It writes nothing itself: each
// answer, drop, undrop and undo is one channel call at a time.
export interface LabelsView {
  sheet: HTMLElement;
  // Takes the `labels.state` slot's value: at start, and on each change.
  load(): void;
  // Main's `changed`: reads the cursor criterion's examples and the cursor
  // example's view again at once.
  changed(): void;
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
}

export function createLabelsView(deps: LabelsViewDeps): LabelsView {
  const { channel } = deps;
  const store = createReducerStore(
    initialLabelsPageState(deps.savedPlace),
    labelsReducer,
  );
  const dispatch = store.dispatch;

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
  const statusSlot = element('div', 'labels-status-slot');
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
  noteBox.placeholder = 'A note sent with the next answer';
  noteFrame.append(noteBox);
  const dropFrame = inputFrame();
  dropFrame.classList.add('labels-drop');
  dropFrame.hidden = true;
  const dropBox = textBoxInput('labels-drop-input');
  dropBox.placeholder = 'Why drop this example';
  dropFrame.append(dropBox);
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
  const openBoxInput = (box: OpenBox): HTMLInputElement => {
    switch (box.kind) {
      case 'filter':
        return filterBox;
      case 'note':
        return noteBox;
      case 'drop':
        return dropBox;
    }
  };
  let isDisposed = false;
  let shownFocus: LabelsFocus | null = null;
  let shownCriterion: string | null = null;
  let shownExample: string | null = null;
  // True while a click's `focusin` hands a pane the keys: the click already
  // put the DOM focus where it belongs, so `syncFocus` leaves it there.
  let isFocusFromClick = false;
  // The status and judge item inputs drawn last, as JSON; null to draw again.
  let statusDrawKey: string | null = null;
  let judgeDrawKey: string | null = null;
  let judgeExample: string | null = null;
  let criterionDraws: DrawnRoot[] = [];
  let exampleDraws: DrawnRoot[] = [];
  let judgeDraws: DrawnRoot[] = [];
  // The reads asked: what each was for, its waiting timer, and its number, so
  // a reply a later ask replaced is dropped.
  let examplesFor: string | null = null;
  let examplesTimer: number | null = null;
  let examplesAsk = 0;
  let showFor: string | null = null;
  let showTimer: number | null = null;
  let showAsk = 0;
  // The user's cursor moves, keys and clicks, which a write compares across
  // its call.
  let userMoves = 0;
  // The example an undo returned, whose outcome the next examples read logs.
  let undoWaiting: string | null = null;

  // ── Drawing ────────────────────────────────────────────────────────────
  // Draws the three panes again, then every part in them.
  const drawPanes = () => {
    statusDrawKey = null;
    judgeDrawKey = null;
    parts.redraw('criteria', criteriaPane, (criteria, into, rollback) => {
      const slots = [
        appSlot(statusSlot, 'status', rollback),
        appSlot(criteriaRows, 'rows', rollback),
      ] as const;
      const [status, rows] = slots;
      const pane = criteria(into, {
        ...kitFor('criteria', rollback),
        status: status.place,
        rows: rows.place,
      });
      for (const slot of slots) {
        slot.placeIfLeftOut(pane.element);
      }
      return pane;
    });
    parts.redraw('examples', examplesPane, (examples, into, rollback) => {
      const slots = [
        appSlot(filterBar, 'filterBar', rollback),
        appSlot(filterFrame, 'filterBox', rollback),
        appSlot(exampleRows, 'rows', rollback),
      ] as const;
      const [bar, box, rows] = slots;
      const pane = examples(into, {
        ...kitFor('examples', rollback),
        filterBar: bar.place,
        filterBox: box.place,
        rows: rows.place,
      });
      for (const slot of slots) {
        slot.placeIfLeftOut(pane.element);
      }
      return pane;
    });
    parts.redraw('judge', judgePane, (judge, into, rollback) => {
      const slots = [
        appSlot(noteFrame, 'noteBox', rollback),
        appSlot(dropFrame, 'dropBox', rollback),
        appSlot(judgeBody, 'body', rollback),
      ] as const;
      const [note, drop, body] = slots;
      const pane = judge(into, {
        ...kitFor('judge', rollback),
        noteBox: note.place,
        dropBox: drop.place,
        body: body.place,
      });
      for (const slot of slots) {
        slot.placeIfLeftOut(pane.element);
      }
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

  const drawCriteria = (state: LabelsPageState) => {
    const heldDraws = criterionDraws;
    criterionDraws = [];
    disposeDraws(heldDraws);
    criteriaRows.replaceChildren();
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

  const drawFilters = (state: LabelsPageState) => {
    parts.redraw('filters', filterBar, (filters, into, rollback) => ({
      element: filters(
        into,
        { home: state.home, state: state.state, filter: state.filter },
        kitFor('examples', rollback),
      ),
    }));
  };

  const drawExamples = (state: LabelsPageState) => {
    const heldDraws = exampleDraws;
    exampleDraws = [];
    disposeDraws(heldDraws);
    exampleRows.replaceChildren();
    for (const row of visibleExamples(state)) {
      const isSelected = row.id === state.example;
      const drawn = parts.draw(
        'exampleRow',
        exampleRows,
        (exampleRow, into, rollback) => ({
          element: exampleRow(
            into,
            exampleRowInput(row, isSelected ? cursorPrompt(row.dropped) : []),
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
    if (reason !== null) {
      exampleDraws.push(
        parts.draw('empty', exampleRows, (empty, into, rollback) => ({
          element: empty(
            into,
            {
              reason,
              criterion: state.criterion,
              problem: state.examplesProblem,
            },
            kitFor('examples', rollback),
          ),
        })),
      );
    }
    examplesPane.classList.toggle(
      'is-pane-inactive',
      state.focus !== 'examples',
    );
    filterFrame.hidden =
      openBox?.kind !== 'filter' && state.filter.trim() === '';
    if (openBox?.kind !== 'filter') {
      filterBox.value = state.filter;
    }
    exampleRows
      .querySelector('.is-selected')
      ?.scrollIntoView({ block: 'nearest' });
  };

  // Draws the cursor example's judge item when its input changed: at the top
  // for another example, at the kept scroll for the same one. Nothing draws
  // while no criterion exists.
  const drawJudge = (state: LabelsPageState) => {
    judgePane.classList.toggle('is-pane-inactive', state.focus !== 'judge');
    const input = state.criteria.length === 0 ? null : judgeItemInput(state);
    const drawKey = JSON.stringify(input);
    if (drawKey === judgeDrawKey) {
      return;
    }
    const scrollTop = state.example === judgeExample ? judgePane.scrollTop : 0;
    judgeDrawKey = drawKey;
    judgeExample = state.example;
    const heldDraws = judgeDraws;
    judgeDraws = [];
    disposeDraws(heldDraws);
    judgeBody.replaceChildren();
    if (input !== null) {
      judgeDraws.push(
        parts.draw('judgeItem', judgeBody, (judgeItem, into, rollback) => ({
          element: judgeItem(into, input, kitFor('judge', rollback)),
        })),
      );
    }
    judgePane.scrollTop = scrollTop;
  };

  // ── Reads ──────────────────────────────────────────────────────────────
  const clearExamplesTimer = () => {
    if (examplesTimer !== null) {
      deps.timers.clear(examplesTimer);
      examplesTimer = null;
    }
  };
  const clearShowTimer = () => {
    if (showTimer !== null) {
      deps.timers.clear(showTimer);
      showTimer = null;
    }
  };

  // Asks for `criterion`'s examples now, replacing any ask before it.
  const readExamples = (criterion: string) => {
    clearExamplesTimer();
    examplesFor = criterion;
    const ask = ++examplesAsk;
    channel.invoke('examples', criterion).then(
      (rows) => {
        if (isDisposed || ask !== examplesAsk) {
          return;
        }
        dispatch({ type: 'examplesRead', criterion, rows });
        logUndoOutcome();
      },
      (error: unknown) => {
        if (isDisposed || ask !== examplesAsk) {
          return;
        }
        deps.log(`examples failed: ${errorText(error)}`);
        dispatch({
          type: 'examplesFailed',
          criterion,
          problem: errorText(error),
        });
      },
    );
  };

  // Asks for the judge view of `pair` now, replacing any ask before it.
  const readShow = (pair: CursorPair) => {
    clearShowTimer();
    showFor = pairKey(pair);
    const ask = ++showAsk;
    channel.invoke('show', pair.criterion, pair.example).then(
      (view) => {
        if (!isDisposed && ask === showAsk) {
          dispatch({ type: 'viewRead', ...pair, view });
        }
      },
      (error: unknown) => {
        if (isDisposed || ask !== showAsk) {
          return;
        }
        deps.log(`show failed: ${errorText(error)}`);
        dispatch({ type: 'viewFailed', ...pair, problem: errorText(error) });
      },
    );
  };

  // A new criterion cursor waits `READ_REST_MS` before its examples are
  // asked for; a further move restarts the wait.
  const syncExamplesRead = (state: LabelsPageState) => {
    if (state.criterion === examplesFor) {
      return;
    }
    examplesFor = state.criterion;
    clearExamplesTimer();
    examplesAsk += 1;
    const { criterion } = state;
    if (criterion !== null) {
      examplesTimer = deps.timers.set(() => {
        examplesTimer = null;
        readExamples(criterion);
      }, READ_REST_MS);
    }
  };

  // A new example cursor waits `READ_REST_MS` before its view is asked for.
  const syncShowRead = (state: LabelsPageState) => {
    const pair = cursorPair(state);
    const key = pair === null ? null : pairKey(pair);
    if (key === showFor) {
      return;
    }
    showFor = key;
    clearShowTimer();
    showAsk += 1;
    if (pair !== null) {
      showTimer = deps.timers.set(() => {
        showTimer = null;
        readShow(pair);
      }, READ_REST_MS);
    }
  };

  // Logs how the undo the first read since it decided turned out: the cursor
  // on its example, the example hidden by the filters, or the user gone
  // elsewhere first.
  const logUndoOutcome = () => {
    const example = undoWaiting;
    if (example === null) {
      return;
    }
    undoWaiting = null;
    const state = store.get();
    if (state.undoHidden === example) {
      deps.toast(`Undid ${example}; the filters hide it`, 'info');
      deps.log(`undid ${example}, hidden`);
      dispatch({ type: 'undoHiddenShown' });
    } else if (state.example === example) {
      deps.log(`undid ${example}`);
    } else {
      deps.log(`undid ${example}, moved away`);
    }
  };

  // ── Focus ──────────────────────────────────────────────────────────────
  // Moves the DOM focus to the pane the keys act on, when that changed, and
  // logs the pane that took them; a click's own focus stays put.
  const syncFocus = (state: LabelsPageState, always: boolean) => {
    const isChanged = state.focus !== shownFocus;
    if (!deps.isShown() || (!always && !isChanged)) {
      return;
    }
    shownFocus = state.focus;
    if (isChanged) {
      deps.log(`${state.focus} focused`);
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
    deps.setScope(state.focus);
    deps.setResizeTarget(resizeTargets[state.focus]);
    deps.setFocusTarget(focusTarget);
  };

  const logChanges = (state: LabelsPageState) => {
    if (state.criterion !== shownCriterion) {
      shownCriterion = state.criterion;
      deps.setContext(state.criterion ?? NO_CRITERION);
      if (state.criterion !== null) {
        deps.log(`criterion ${state.criterion}`);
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
    drawStatus(state);
    drawCriteria(state);
    drawFilters(state);
    drawExamples(state);
    drawJudge(state);
    syncExamplesRead(state);
    syncShowRead(state);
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
  // left back; every other move answers false.
  const focusTarget: FocusTarget = {
    move(direction) {
      const to = paneTo(store.get().focus, direction);
      if (to === null) {
        return false;
      }
      setFocus(to);
      return true;
    },
  };

  drawPanes();
  render();
  deps.setContext(NO_CRITERION);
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

  const answer = (value: LabelValue) => {
    const target = writeTarget();
    if (target === null) {
      return;
    }
    const { criterion, example } = target;
    if (target.isDropped) {
      toastDropped(example);
      return;
    }
    const state = store.get();
    const next = nextToLabel(visibleExamples(state), example);
    const note = noteFor(state, target) ?? '';
    write(
      'answer',
      () => channel.invoke('answer', criterion, example, value, note),
      (result, hasUserMoved) => {
        if (!result.ok) {
          writeFailed('answer', result.problem);
          return;
        }
        dispatch({ type: 'answered', criterion, example, next, hasUserMoved });
        deps.log(`answered ${example} ${value}`);
      },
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
    const { criterion, example } = pair;
    const next = nextToLabel(visibleExamples(store.get()), example);
    write(
      'drop',
      () => channel.invoke('drop', example, reason),
      (result, hasUserMoved) => {
        if (!result.ok) {
          writeFailed('drop', result.problem);
          return;
        }
        dispatch({ type: 'answered', criterion, example, next, hasUserMoved });
        deps.log(`dropped ${example}`);
      },
    );
  };

  // Stores the note box's trimmed text as the pending note of the pair it
  // opened on; empty text clears that pair's note.
  const acceptNote = (pair: CursorPair) => {
    const text = noteBox.value.trim();
    closeBox();
    dispatch({ type: 'setNote', ...pair, text });
    deps.log(`${text === '' ? 'note cleared' : 'note set'} ${pair.example}`);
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
          deps.log(`undid ${example}, moved away`);
          return;
        }
        undoWaiting = example;
        const cursor = store.get().criterion;
        if (cursor !== null) {
          readExamples(cursor);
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
        noteFrame.hidden = true;
        break;
      case 'drop':
        dropFrame.hidden = true;
        break;
    }
    render(true);
  };

  // Pushes the box scope, closing the box when the base scope changes under
  // it.
  const pushBox = (): PushedScope => {
    const scope = deps.pushScope('box');
    scope.onBaseChanged(() => {
      if (openBox?.scope === scope) {
        closeBox();
      }
    });
    return scope;
  };

  // Opens `box`, its input filled with `text`, and puts the typing focus in
  // it.
  const openTextBox = (box: OpenBox, frame: HTMLElement, text: string) => {
    openBox = box;
    const input = openBoxInput(box);
    frame.hidden = false;
    input.value = text;
    render();
    input.focus();
    input.select();
  };

  filterBox.addEventListener('input', () => {
    dispatch({ type: 'setFilter', text: filterBox.value });
  });

  // ── Commands ───────────────────────────────────────────────────────────
  const userMoved = (move: () => void) => {
    const before = store.get();
    move();
    const after = store.get();
    if (
      after.criterion !== before.criterion ||
      after.example !== before.example ||
      after.pendingExample !== before.pendingExample
    ) {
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

  const handlers: Record<LabelsCommand, () => void> = {
    listDown: listMove('down'),
    listUp: listMove('up'),
    listTop: listMove('top'),
    listBottom: listMove('bottom'),
    activate() {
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
    },
    rescan() {
      deps.run(qualify(PLUGIN_ID, 'refresh'));
      deps.log('rescan');
    },
    cycleHome() {
      dispatch({ type: 'cycleHome' });
      logHome();
    },
    cycleState() {
      dispatch({ type: 'cycleState' });
      logState();
    },
    filter() {
      if (openBox === null) {
        openTextBox(
          { kind: 'filter', scope: pushBox() },
          filterFrame,
          store.get().filter,
        );
      }
    },
    answerYes: () => answer('yes'),
    answerNo: () => answer('no'),
    answerNa: () => answer('na'),
    skip() {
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
    },
    note() {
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
    },
    drop() {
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
    },
    undo,
    toggleBody() {
      dispatch({ type: 'toggleBody' });
      deps.log(store.get().isBodyShown ? 'body shown' : 'body hidden');
    },
    lineDown: () => scrollJudge('line', 1),
    lineUp: () => scrollJudge('line', -1),
    halfPageDown: () => scrollJudge('halfPage', 1),
    halfPageUp: () => scrollJudge('halfPage', -1),
    scrollTop: () => scrollJudgeTo('top'),
    scrollEnd: () => scrollJudgeTo('end'),
    boxAccept() {
      switch (openBox?.kind) {
        case 'filter':
          closeBox();
          return;
        case 'note':
          acceptNote(openBox.pair);
          return;
        case 'drop':
          acceptDrop(openBox.pair);
          return;
        case undefined:
          return;
      }
    },
    boxCancel() {
      if (openBox?.kind === 'filter') {
        dispatch({ type: 'setFilter', text: '' });
      }
      closeBox();
    },
  };

  // Every key acts on Labels alone: a key pressed while another mode shows
  // logs `<command> ignored: Labels is hidden` and does nothing.
  const commands = Object.fromEntries(
    Object.entries(handlers).map(([command, run]) => [
      command,
      () => {
        if (!deps.isShown()) {
          deps.log(`${command} ignored: Labels is hidden`);
          return;
        }
        run();
      },
    ]),
  ) as Record<LabelsCommand, () => void>;

  return {
    sheet: contentSheet,
    load: () => dispatch({ type: 'slot', value: deps.labelsState() }),
    changed() {
      const state = store.get();
      if (state.criterion !== null) {
        readExamples(state.criterion);
      }
      const pair = cursorPair(state);
      if (pair !== null) {
        readShow(pair);
      }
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
        openBoxInput(openBox).focus();
      }
    },
    dispose() {
      isDisposed = true;
      clearExamplesTimer();
      clearShowTimer();
      const draws = [...criterionDraws, ...exampleDraws, ...judgeDraws];
      criterionDraws = [];
      exampleDraws = [];
      judgeDraws = [];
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
  };
}

// The criterion and example under the cursors; null while either is none.
function cursorPair(state: LabelsPageState): CursorPair | null {
  const { criterion, example } = state;
  return criterion === null || example === null ? null : { criterion, example };
}

function pairKey(pair: CursorPair): string {
  return JSON.stringify([pair.criterion, pair.example]);
}

// The pending note's text when it is for `pair`; null otherwise.
function noteFor(state: LabelsPageState, pair: CursorPair): string | null {
  const note = state.pendingNote;
  const isForPair =
    note?.criterion === pair.criterion && note.example === pair.example;
  return isForPair ? note.text : null;
}

// The actions that act on the cursor example, in prompt order: a dropped
// example only undrops or undoes.
function cursorPrompt(dropped: string | null): PromptActionInput[] {
  return (dropped === null ? KEPT_PROMPT : DROPPED_PROMPT).map(
    ([command, label]) => ({ command: qualify(PLUGIN_ID, command), label }),
  );
}

function criterionRowInput(
  criterion: LabelsCriterion,
  need: number,
): CriterionRowInput {
  const { test, dev } = criterion.labels;
  return {
    id: criterion.id,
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
    dropped: row.dropped,
    task: row.task,
    prompt,
  };
}

// The judge item of the cursor example: none without one, reading until its
// view lands, failed when the read failed, else shown.
function judgeItemInput(state: LabelsPageState): JudgeItemInput {
  const pair = cursorPair(state);
  const none: JudgeItemInput = {
    kind: 'none',
    problem: null,
    criterion: null,
    example: null,
    text: '',
    label: null,
    pendingNote: null,
    isBodyShown: state.isBodyShown,
    prompt: [],
  };
  if (pair === null) {
    return none;
  }
  const { view } = state;
  const dropped = cursorRow(state)?.dropped ?? view?.example.dropped ?? null;
  const prompt = cursorPrompt(dropped);
  if (state.viewProblem !== null) {
    return { ...none, kind: 'failed', problem: state.viewProblem, prompt };
  }
  if (view === null) {
    return { ...none, kind: 'reading', prompt };
  }
  return {
    kind: 'shown',
    problem: null,
    criterion: view.criterion,
    example: {
      id: view.example.id,
      isPrivate: view.example.private,
      split: view.example.split,
      dropped: view.example.dropped,
      task: view.example.task,
    },
    text: view.text,
    label:
      view.label === null
        ? null
        : {
            value: view.label.value,
            note: view.label.note,
            at: view.label.at,
            isStale: view.label.stale,
          },
    pendingNote: noteFor(state, pair),
    isBodyShown: state.isBodyShown,
    prompt,
  };
}

// The pane a focus move toward `direction` reaches from `from`: right from
// the criteria to the examples to the judge, left back; null for every other
// move.
function paneTo(
  from: LabelsFocus,
  direction: PaneDirection,
): LabelsFocus | null {
  switch (`${from} ${direction}`) {
    case 'criteria right':
      return 'examples';
    case 'examples left':
      return 'criteria';
    case 'examples right':
      return 'judge';
    case 'judge left':
      return 'examples';
    default:
      return null;
  }
}
