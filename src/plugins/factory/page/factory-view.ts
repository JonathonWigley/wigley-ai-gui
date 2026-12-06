import type { Clock, Timers } from '../../../contracts/ambient';
import type { CommandKey } from '../../../contracts/commands';
import type { Disposable } from '../../../contracts/disposable';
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
  PushedScope,
  ShownLayouts,
  ToastAction,
  ToastTone,
} from '../../../contracts/plugin';
import type { LayoutState } from '../../../contracts/state';
import type { UiState } from '../../../contracts/ui-state';
import { callEach } from '../../../shared/call-each';
import {
  type ScrollEdge,
  scrollContent,
  scrollText,
  scrollToEdge,
  edgeText,
} from '../../../shared/content-scroll';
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
import { sessionsSelectRowCommand } from '../../sessions/contract';
import {
  BATCH_TOAST,
  type DecisionKey,
  type FactoryDecision,
  type FactoryState,
  type FactoryTaskRow,
  type FactoryToast,
  memoryReviewOf,
} from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import type {
  CompleteFactoryLayout,
  EmptyInput,
  FactoryLayout,
} from '../layouts/layout';
import type { factoryManifest } from '../manifest';
import {
  applySheetOf,
  bottomBarOf,
  cardOf,
  confirmSheetOf,
  decisionOf,
  factoryOf,
  kindInWords,
  markOf,
  overviewBodyOf,
  resultOf,
  scheduledText,
  statsOf,
  summaryLine,
  weekDetail,
  weekSentence,
} from './factory-model';
import {
  cursorFinding,
  decisionCount,
  type FactoryFinding,
  type FactoryPageAction,
  type FactoryPageState,
  type FactoryScreen,
  factoryReducer,
  findingsOf,
  initialFactoryPageState,
  nextTaskToDecide,
  passedNotice,
  reasonOf,
  taskOf,
} from './factory-state';
import {
  createFactoryKit,
  type FactoryBaseScope,
  type FactoryKitScope,
} from './layout/factory-kit';

const PLUGIN_ID = 'factory';

// A drawn part whose root the view keeps.
type DrawnRoot = DrawnPart<{ element: HTMLElement }>;

// Every page command but `open`, which the page part runs itself, and the
// commands that take an arg: the clicks and the report and session opens.
export type FactoryCommand = Exclude<
  CommandsRunIn<typeof factoryManifest, 'page'>,
  | 'open'
  | 'openReport'
  | 'openSession'
  | 'reviewTask'
  | 'selectTask'
  | 'selectFinding'
>;

// The mini-list's split, in CSS pixels: its opening and least widths, and the
// least width it leaves the card.
const LIST_SPLIT = { initial: 240, min: 160, endMin: 320 };

const OPEN_ACTION: ToastAction = { label: 'Open', command: 'factory.open' };

// The decision each decision key saves on a Memory Review card.
const MEMORY_REVIEW_DECISIONS = {
  approve: 'rule_keep',
  reject: 'rule_discard',
  keep: 'keep',
  replace: 'rule_replace',
} as const satisfies Record<string, FactoryDecision>;

export interface FactoryViewDeps {
  markdown: MarkdownRenderer;
  clock: Clock;
  // Holds the split's width.
  uiState: UiState;
  // Runs the split's resize prompt linger.
  timers: Timers;
  log: PluginLog;
  toast(text: string, tone: ToastTone, action?: ToastAction): void;
  keys: KeyHints;
  platform: OsName;
  // The slots a layout's kit reads.
  state: LayoutState;
  // The commands a layout's kit runs by qualified id; the view runs main's
  // decide, undecide, apply and refresh through it too.
  commands: KitCommands;
  openDoc(path: string): void;
  setScope(scope: FactoryBaseScope): void;
  // Sets the divider the resize keys move, after each `setScope`.
  setResizeTarget(target: ResizeTarget | null): void;
  // Sets the panes the focus keys move between, after each `setScope`.
  setFocusTarget(target: FocusTarget | null): void;
  pushScope(scope: 'confirm' | 'box'): PushedScope;
  // Runs the command `key` with `arg`, as a click does.
  runKey<A>(key: CommandKey<A>, arg: A): void;
  isShown(): boolean;
  // Whether the app's window has the OS focus.
  isWindowFocused(): boolean;
  // The title bar's detail.
  setContext(detail: string): void;
  // The activity item's count; null for none.
  setCount(count: number | null): void;
  // Tells main the batch toast of `day` showed.
  batchToastShown(day: string): void;
}

// Factory mode's view, logging under `factory`: the week's overview, one
// task's walk of its findings, the summary, and the apply's confirm, running
// and done sheets. Every decision about what shows lives in `factoryReducer`;
// the view draws its state after each change, every part through the layout
// picked for it, with `default` until the first `setLayouts`. The view never
// writes a decision itself: it runs main's `factory.decide` and
// `factory.undecide` and records the change locally until main's slot echoes
// it.
export interface FactoryView {
  sheet: HTMLElement;
  // Main's `factory.state` value. A `batchToastDay` this view has not shown
  // shows the batch toast once, unless Factory shows in a focused window,
  // and either way tells main through `batchToastShown`.
  stateChanged(state: FactoryState): void;
  // Main's toast message: shown with the Open action when it offers one.
  toastReceived(toast: FactoryToast): void;
  shown(): void;
  // Main takes the keys back: the pane that held them takes them.
  focusMain(): void;
  setLayouts(shown: ShownLayouts<FactoryLayout>): void;
  dispose(): void;
  commands: Record<FactoryCommand, () => void>;
  // Opens `factory`'s report in Docs; logs `no report for <factory>` for none.
  openReport(factory: string): void;
  // Selects the session row `rowId`.
  openSession(rowId: string): void;
  // Opens the walk of the task `taskId`.
  reviewTask(taskId: string): void;
  // Puts the overview cursor on the task `taskId`.
  selectTask(taskId: string): void;
  // Shows the finding `key` names in the walk and focuses the list.
  selectFinding(key: DecisionKey): void;
}

export function createFactoryView(deps: FactoryViewDeps): FactoryView {
  const store = createReducerStore(
    initialFactoryPageState(),
    (state: FactoryPageState, action: FactoryPageAction) =>
      factoryReducer(state, action),
  );
  const dispatch = store.dispatch;
  const runCommand = (short: string, arg?: Parameters<KitCommands['run']>[1]) =>
    deps.commands.run(qualify(PLUGIN_ID, short), arg);

  // ── Layouts ────────────────────────────────────────────────────────────
  const parts = createLayoutParts<FactoryLayout, CompleteFactoryLayout>({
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
  const kitFor = (scope: FactoryKitScope, rollback: RollbackDeps) =>
    createFactoryKit(kitServices, scope, rollback);

  // ── Elements ───────────────────────────────────────────────────────────
  const overviewHost = element('div', 'factory-overview-host');
  overviewHost.tabIndex = -1;
  const overviewTop = element('div', 'factory-overview-top');
  // The column heads and the task rows share one box that scrolls sideways.
  const tableBox = element('div', 'factory-table');
  const tableHead = element('div', 'factory-table-head');
  const taskRows = element('ol', 'factory-task-rows');
  tableBox.append(tableHead, taskRows);
  const overviewBottom = element('div', 'factory-bottom');

  const walkHost = element('div', 'factory-walk-host');
  const walkHeader = element('div', 'factory-walk-header');
  const findingsList = element('ol', 'factory-findings');
  findingsList.tabIndex = -1;
  const cardPane = element('div', 'factory-card-pane');
  cardPane.tabIndex = -1;
  const walkBottom = element('div', 'factory-bottom');
  const reasonFrame = inputFrame();
  reasonFrame.classList.add('factory-reason');
  const reasonInput = textBoxInput('factory-reason-input');
  reasonInput.placeholder =
    "Reason (optional, kept so this isn't proposed again)";
  reasonFrame.append(reasonInput);

  const listSplit = createSplit({
    ...LIST_SPLIT,
    uiState: deps.uiState,
    anchor: deps.keys.anchor,
    timers: deps.timers,
    stateKey: 'listWidth',
  });
  listSplit.element.classList.add('factory-walk-split');
  listSplit.start.append(findingsList);
  listSplit.end.append(cardPane);

  const summaryHost = element('div', 'factory-summary-host');
  summaryHost.tabIndex = -1;
  const overlay = element('div', 'factory-overlay');
  overlay.tabIndex = -1;

  const contentSheet = sheet();
  contentSheet.classList.add('factory-sheet');
  contentSheet.append(overviewHost, walkHost, summaryHost, overlay);

  // ── Drawing ────────────────────────────────────────────────────────────
  let topDraws: DrawnRoot[] = [];
  let rowDraws: DrawnRoot[] = [];
  let walkDraws: DrawnRoot[] = [];
  let cardDraws: DrawnRoot[] = [];
  let summaryDraws: DrawnRoot[] = [];
  let overlayDraws: DrawnRoot[] = [];
  // What the card pane drew last, so a render that changes nothing in it
  // keeps its scroll and its markdown.
  let cardDrawKey: string | null = null;
  let cardFindingKey: DecisionKey | null = null;
  // The pushed confirm and box scopes, each with its watch on the base scope.
  let confirmScope: PushedScope | null = null;
  let confirmBaseWatch: Disposable | null = null;
  let boxScope: PushedScope | null = null;
  let boxBaseWatch: Disposable | null = null;
  // What the logs and title bar last showed.
  let shownScreen: FactoryScreen = 'overview';
  let shownCursor: string | null = null;
  let shownWalk: string | null = null;
  let shownFinding: DecisionKey | null = null;
  let shownFocus: FactoryPageState['focus'] = 'list';
  let shownContext: string | null = null;
  let shownStatus: string | null = null;
  let shownTaskCount = -1;
  let shownBatchToastDay: string | null = null;

  // Draws both panes again, each placing its slots.
  const drawPanes = () => {
    parts.redraw('overview', overviewHost, (overview, into, rollback) => {
      const slots = [
        appSlot(overviewTop, 'top', rollback),
        appSlot(tableBox, 'rows', rollback),
        appSlot(overviewBottom, 'bottom', rollback),
      ] as const;
      const [topSlot, rowsSlot, bottomSlot] = slots;
      const pane = overview(into, {
        ...kitFor('overview', rollback),
        top: topSlot.place,
        rows: rowsSlot.place,
        bottom: bottomSlot.place,
      });
      for (const slot of slots) {
        slot.placeIfLeftOut(pane.element);
      }
      return pane;
    });
    parts.redraw('walk', walkHost, (walk, into, rollback) => {
      const slots = [
        appSlot(walkHeader, 'header', rollback),
        appSlot(listSplit.element, 'split', rollback),
        appSlot(walkBottom, 'bottom', rollback),
      ] as const;
      const [headerSlot, splitSlot, bottomSlot] = slots;
      const pane = walk(into, {
        ...kitFor('walk', rollback),
        header: headerSlot.place,
        split: splitSlot.place,
        bottom: bottomSlot.place,
      });
      for (const slot of slots) {
        slot.placeIfLeftOut(pane.element);
      }
      return pane;
    });
  };

  // The screen the sheets lie over.
  const baseScreenOf = (state: FactoryPageState) => {
    switch (state.screen) {
      case 'confirm':
        return state.confirmFrom;
      case 'running':
      case 'done':
        return 'overview';
      default:
        return state.screen;
    }
  };

  const baseScopeOf = (state: FactoryPageState): FactoryBaseScope =>
    state.screen === 'running' || state.screen === 'done'
      ? 'sheet'
      : baseScreenOf(state);

  const drawBottomBar = (
    into: HTMLElement,
    scope: FactoryKitScope,
    data: FactoryState | null,
  ): DrawnRoot =>
    parts.draw('bottomBar', into, (bottomBar, parent, rollback) => ({
      element: bottomBar(parent, bottomBarOf(data), kitFor(scope, rollback)),
    }));

  // The cursor row's prompt: `report` when its factory has one, `session`
  // when its newest run has a row.
  const promptOf = (
    data: FactoryState,
    row: FactoryTaskRow,
  ): PromptActionInput[] => {
    const prompt: PromptActionInput[] = [];
    if (factoryOf(data, row.factory)?.report != null) {
      prompt.push({
        command: qualify(PLUGIN_ID, 'showReport'),
        label: 'report',
      });
    }
    if ((row.runs[0]?.rowId ?? null) !== null) {
      prompt.push({
        command: qualify(PLUGIN_ID, 'showSession'),
        label: 'session',
      });
    }
    return prompt;
  };

  const drawOverview = (state: FactoryPageState) => {
    const heldDraws = [...topDraws, ...rowDraws];
    topDraws = [];
    rowDraws = [];
    disposeDraws(heldDraws);
    overviewTop.replaceChildren();
    tableHead.replaceChildren();
    taskRows.replaceChildren();
    overviewBottom.replaceChildren();
    const { data } = state;
    const body = overviewBodyOf(data);
    if (data !== null) {
      topDraws.push(
        parts.draw('header', overviewTop, (header, into, rollback) => ({
          element: header(
            into,
            { sentence: weekSentence(data.week.start) },
            kitFor('overview', rollback),
          ),
        })),
      );
    }
    if (body.pickProblem !== null) {
      topDraws.push(drawEmptyLine(body.pickProblem));
    }
    const items = body.attention;
    if (items.length > 0) {
      topDraws.push(
        parts.draw('attention', overviewTop, (attention, into, rollback) => ({
          element: attention(into, { items }, kitFor('overview', rollback)),
        })),
      );
    }
    if (data !== null && body.hasStats) {
      topDraws.push(
        parts.draw('stats', overviewTop, (stats, into, rollback) => ({
          element: stats(into, statsOf(data), kitFor('overview', rollback)),
        })),
      );
    }
    if (body.tableEmpty !== null) {
      topDraws.push(drawEmptyLine(body.tableEmpty));
    } else if (data !== null) {
      topDraws.push(
        parts.draw('columns', tableHead, (columns, into, rollback) => ({
          element: columns(into, kitFor('overview', rollback)),
        })),
      );
      for (const row of data.tasks) {
        rowDraws.push(drawTaskRow(state, data, row));
      }
    }
    topDraws.push(drawBottomBar(overviewBottom, 'overview', data));
    taskRows.querySelector('.is-cursor')?.scrollIntoView({ block: 'nearest' });
  };

  const drawEmptyLine = (input: EmptyInput): DrawnRoot =>
    parts.draw('empty', overviewTop, (empty, into, rollback) => ({
      element: empty(into, input, kitFor('overview', rollback)),
    }));

  const drawTaskRow = (
    state: FactoryPageState,
    data: FactoryState,
    row: FactoryTaskRow,
  ): DrawnRoot => {
    const isCursor = row.taskId === state.taskCursor;
    const result = resultOf(row, factoryOf(data, row.factory));
    const drawn = parts.draw(
      'taskRow',
      taskRows,
      (taskRow, into, rollback) => ({
        element: taskRow(
          into,
          {
            taskId: row.taskId,
            name: row.name,
            scheduled: scheduledText(row.due, deps.clock.now()),
            result: result.text,
            dot: result.dot,
            toDecide: row.toDecide,
            hasFindings: findingsOf(data, row.taskId).length > 0,
            sessionRow: row.runs[0]?.rowId ?? null,
            isCursor,
            prompt: isCursor ? promptOf(data, row) : [],
          },
          kitFor('overview', rollback),
        ),
      }),
    );
    const root = drawn.built.element;
    rowAction(root, () => runCommand('selectTask', row.taskId));
    root.classList.toggle('is-cursor', isCursor);
    return drawn;
  };

  const walkHeaderInput = (state: FactoryPageState, isSummary: boolean) => {
    const findings = findingsOf(state.data, state.walkTask);
    const at = findings.findIndex(
      (finding) => finding.key === state.findingCursor,
    );
    const decided = findings.filter(
      (finding) => state.data?.decisions[finding.key] !== undefined,
    ).length;
    const count = String(findings.length);
    return {
      taskName: taskOf(state.data, state.walkTask)?.name ?? '',
      place: isSummary
        ? `${String(decided)} of ${count} decided`
        : `${String(at + 1)} of ${count}`,
      hasPrev: isSummary ? findings.length > 0 : at > 0,
      hasNext: !isSummary,
    };
  };

  const drawWalk = (state: FactoryPageState) => {
    const heldDraws = walkDraws;
    walkDraws = [];
    disposeDraws(heldDraws);
    walkHeader.replaceChildren();
    findingsList.replaceChildren();
    walkBottom.replaceChildren();
    walkDraws.push(
      parts.draw('walkHeader', walkHeader, (header, into, rollback) => ({
        element: header(
          into,
          walkHeaderInput(state, false),
          kitFor('walk', rollback),
        ),
      })),
    );
    for (const finding of findingsOf(state.data, state.walkTask)) {
      walkDraws.push(drawFindingItem(state, finding));
    }
    walkDraws.push(drawBottomBar(walkBottom, 'walk', state.data));
    findingsList.classList.toggle('is-pane-inactive', state.focus !== 'list');
    cardPane.classList.toggle('is-pane-inactive', state.focus !== 'card');
    findingsList
      .querySelector('.is-cursor')
      ?.scrollIntoView({ block: 'nearest' });
    drawCard(state);
  };

  const drawFindingItem = (
    state: FactoryPageState,
    finding: FactoryFinding,
  ): DrawnRoot => {
    const isCursor = finding.key === state.findingCursor;
    const decision = state.data?.decisions[finding.key]?.decision ?? null;
    const hasFailure = state.data?.failures[finding.key] !== undefined;
    const drawn = parts.draw(
      'findingItem',
      findingsList,
      (findingItem, into, rollback) => ({
        element: findingItem(
          into,
          {
            title: finding.candidate.title,
            kind: kindInWords(finding.candidate.kind),
            isCursor,
            ...markOf(finding.candidate.queue, decision, hasFailure, isCursor),
          },
          kitFor('walk', rollback),
        ),
      }),
    );
    const root = drawn.built.element;
    rowAction(root, () => runCommand('selectFinding', finding.key));
    root.classList.toggle('is-cursor', isCursor);
    return drawn;
  };

  // Draws the cursor finding's card and decision area when either changed: at
  // the top for another finding, at its scroll for the same.
  const drawCard = (state: FactoryPageState) => {
    const finding = cursorFinding(state);
    const card = finding === null ? null : cardOf(finding.candidate);
    const decision = finding === null ? null : decisionOf(finding, state.data);
    const drawKey = JSON.stringify([finding?.key, card, decision]);
    if (drawKey === cardDrawKey) {
      return;
    }
    const scrollTop = finding?.key === cardFindingKey ? cardPane.scrollTop : 0;
    cardDrawKey = drawKey;
    cardFindingKey = finding?.key ?? null;
    const heldDraws = cardDraws;
    cardDraws = [];
    disposeDraws(heldDraws);
    cardPane.replaceChildren();
    if (finding === null || card === null || decision === null) {
      return;
    }
    cardDraws.push(
      parts.draw('card', cardPane, (cardPart, into, rollback) => ({
        element: cardPart(into, card, kitFor('walk', rollback)),
      })),
    );
    cardDraws.push(
      parts.draw('decision', cardPane, (decisionPart, into, rollback) => {
        const slot = appSlot(reasonFrame, 'reasonBox', rollback);
        const root = decisionPart(into, decision, {
          ...kitFor('walk', rollback),
          reasonBox: slot.place,
        });
        slot.placeIfLeftOut(root);
        return { element: root };
      }),
    );
    cardPane.scrollTop = scrollTop;
  };

  const drawSummary = (state: FactoryPageState) => {
    const heldDraws = summaryDraws;
    summaryDraws = [];
    disposeDraws(heldDraws);
    summaryHost.replaceChildren();
    const findings = findingsOf(state.data, state.walkTask);
    const taskName = taskOf(state.data, state.walkTask)?.name ?? '';
    summaryDraws.push(
      parts.draw('walkHeader', summaryHost, (header, into, rollback) => ({
        element: header(
          into,
          walkHeaderInput(state, true),
          kitFor('summary', rollback),
        ),
      })),
      parts.draw('summary', summaryHost, (summary, into, rollback) => ({
        element: summary(
          into,
          {
            line: summaryLine(taskName, findings, state.data),
            hasNextTask: nextTaskToDecide(state) !== null,
          },
          kitFor('summary', rollback),
        ),
      })),
      drawBottomBar(summaryHost, 'summary', state.data),
    );
  };

  const drawOverlay = (state: FactoryPageState) => {
    const heldDraws = overlayDraws;
    overlayDraws = [];
    disposeDraws(heldDraws);
    overlay.replaceChildren();
    const { data } = state;
    if (data === null) {
      return;
    }
    if (state.screen === 'confirm') {
      overlayDraws.push(
        parts.draw('confirmSheet', overlay, (confirmSheet, into, rollback) => ({
          element: confirmSheet(
            into,
            confirmSheetOf(data),
            kitFor('confirm', rollback),
          ),
        })),
      );
    } else if (state.screen === 'running' || state.screen === 'done') {
      overlayDraws.push(
        parts.draw('applySheet', overlay, (applySheet, into, rollback) => ({
          element: applySheet(
            into,
            applySheetOf(data),
            kitFor('sheet', rollback),
          ),
        })),
      );
    }
  };

  // Keeps the reason box's text on the cursor finding's draft, else its
  // saved reason, while the box is closed.
  const syncReasonText = (state: FactoryPageState) => {
    if (boxScope !== null) {
      return;
    }
    const key = state.findingCursor;
    reasonInput.value = key === null ? '' : (reasonOf(state, key) ?? '');
  };

  // Pops the confirm and box scopes the state no longer shows, and pushes the
  // confirm scope while the confirm sheet shows; a base change while it is
  // pushed closes the sheet, as it closes the box.
  const syncPushedScopes = (state: FactoryPageState) => {
    if (state.screen !== 'confirm' && confirmScope !== null) {
      const popped = confirmScope;
      confirmScope = null;
      confirmBaseWatch?.dispose();
      confirmBaseWatch = null;
      popped.pop();
    }
    if (!state.isReasonOpen && boxScope !== null) {
      const popped = boxScope;
      boxScope = null;
      boxBaseWatch?.dispose();
      boxBaseWatch = null;
      popped.pop();
      reasonInput.blur();
    }
    if (state.screen === 'confirm' && confirmScope === null && deps.isShown()) {
      const scope = deps.pushScope('confirm');
      confirmScope = scope;
      confirmBaseWatch = scope.onBaseChanged(() => {
        if (confirmScope === scope) {
          dispatch({ type: 'back' });
        }
      });
    }
  };

  const syncTargets = (state: FactoryPageState) => {
    if (!deps.isShown()) {
      return;
    }
    const scope = baseScopeOf(state);
    deps.setScope(scope);
    deps.setResizeTarget(scope === 'walk' ? listSplit : null);
    deps.setFocusTarget(scope === 'walk' ? focusTarget : null);
  };

  // Moves the DOM focus to what the keys act on.
  const syncFocus = (state: FactoryPageState) => {
    if (!deps.isShown()) {
      return;
    }
    if (boxScope !== null) {
      reasonInput.focus();
      return;
    }
    switch (baseScopeOf(state)) {
      case 'overview':
        (state.screen === 'confirm' ? overlay : overviewHost).focus();
        return;
      case 'walk':
        if (state.screen === 'confirm') {
          overlay.focus();
        } else {
          (state.focus === 'list' ? findingsList : cardPane).focus();
        }
        return;
      case 'summary':
        (state.screen === 'confirm' ? overlay : summaryHost).focus();
        return;
      case 'sheet':
        overlay.focus();
        return;
    }
  };

  const contextOf = (state: FactoryPageState): string => {
    const base = baseScreenOf(state);
    const walked = taskOf(state.data, state.walkTask);
    if ((base === 'walk' || base === 'summary') && walked !== null) {
      return walked.name;
    }
    return state.data === null ? '' : weekDetail(state.data.week.start);
  };

  const logChanges = (state: FactoryPageState) => {
    const { screen } = state;
    if (state.taskCursor !== shownCursor) {
      shownCursor = state.taskCursor;
      const task = taskOf(state.data, state.taskCursor);
      if (task !== null) {
        deps.log(`selected ${task.name}`);
      }
    }
    const isScreenChanged = screen !== shownScreen;
    const findings = findingsOf(state.data, state.walkTask);
    const count = String(findings.length);
    const at = findings.findIndex(
      (finding) => finding.key === state.findingCursor,
    );
    const taskName = taskOf(state.data, state.walkTask)?.name ?? '';
    const isWalkOpened = screen === 'walk' && state.walkTask !== shownWalk;
    if (isWalkOpened) {
      deps.log(`walk ${taskName} ${String(at + 1)} of ${count}`);
      shownFocus = state.focus;
    }
    const isFindingShown =
      screen === 'walk' &&
      (isWalkOpened ||
        state.findingCursor !== shownFinding ||
        shownScreen === 'summary');
    if (isFindingShown && at >= 0) {
      deps.log(
        `finding ${String(at + 1)} of ${count} ${findings[at].candidate.title}`,
      );
    }
    if (screen === 'walk' && state.focus !== shownFocus) {
      deps.log(`${state.focus} focused`);
    }
    if (isScreenChanged) {
      logScreen(state, taskName);
    }
    const base = baseScreenOf(state);
    shownWalk = base === 'walk' || base === 'summary' ? state.walkTask : null;
    if (screen === 'walk') {
      shownFinding = state.findingCursor;
      shownFocus = state.focus;
    }
    shownScreen = screen;
    const context = contextOf(state);
    if (context !== shownContext) {
      shownContext = context;
      deps.setContext(context);
    }
  };

  const logScreen = (state: FactoryPageState, taskName: string) => {
    switch (state.screen) {
      case 'overview':
        deps.log('overview');
        return;
      case 'summary':
        deps.log(`summary ${taskName}`);
        return;
      case 'confirm':
        deps.log(`confirm ${String(decisionCount(state.data))} decisions`);
        return;
      case 'running':
        deps.log('apply running');
        return;
      case 'done': {
        const steps = state.data?.apply.steps ?? [];
        const done = steps.filter((step) => step.result === 'done').length;
        deps.log(`apply done ${String(done)} of ${String(steps.length)}`);
        return;
      }
      case 'walk':
        return;
    }
  };

  const render = () => {
    const state = store.get();
    const base = baseScreenOf(state);
    overviewHost.hidden = base !== 'overview';
    walkHost.hidden = base !== 'walk';
    summaryHost.hidden = base !== 'summary';
    overlay.hidden =
      state.screen !== 'confirm' &&
      state.screen !== 'running' &&
      state.screen !== 'done';
    if (base === 'overview') {
      drawOverview(state);
    } else if (base === 'walk') {
      drawWalk(state);
    } else {
      drawSummary(state);
    }
    if (base !== 'walk') {
      cardDrawKey = null;
    }
    drawOverlay(state);
    logChanges(state);
    syncPushedScopes(state);
    syncReasonText(state);
    syncTargets(state);
    syncFocus(state);
  };

  // The focus keys move between the mini-list and the card.
  const focusTarget: FocusTarget = {
    move(direction: PaneDirection) {
      const state = store.get();
      const to =
        direction === 'right' && state.focus === 'list'
          ? 'card'
          : direction === 'left' && state.focus === 'card'
            ? 'list'
            : null;
      if (to === null || state.screen !== 'walk') {
        return false;
      }
      dispatch({ type: 'focus', focus: to });
      return true;
    },
  };

  drawPanes();
  store.subscribe(() => render());

  // ── Decisions ──────────────────────────────────────────────────────────
  const runDecide = (
    finding: FactoryFinding,
    decision: FactoryDecision,
    reason: string | null,
  ) => {
    runCommand('decide', {
      factory: finding.factory,
      slug: finding.candidate.slug,
      decision,
      reason: reason ?? '',
    });
  };

  // Dispatches a walk move, saving `keep` on the undecided notice it leaves
  // first.
  const moveWalk = (action: FactoryPageAction) => {
    const state = store.get();
    const passed = passedNotice(state, action);
    const finding = findingsOf(state.data, state.walkTask).find(
      (each) => each.key === passed,
    );
    if (finding !== undefined) {
      runDecide(finding, 'keep', reasonOf(state, finding.key));
      dispatch({ type: 'noticePassed', key: finding.key });
      deps.log(`decided ${finding.candidate.slug} keep`);
    }
    dispatch(action);
  };

  // Saves `decision` on `finding`, or clears it when it is the one held.
  const saveOrClear = (
    state: FactoryPageState,
    finding: FactoryFinding,
    decision: FactoryDecision,
  ) => {
    const { candidate, key } = finding;
    const held = state.data?.decisions[key];
    if (held?.decision === decision) {
      runCommand('undecide', {
        factory: finding.factory,
        slug: candidate.slug,
      });
      dispatch({ type: 'undecided', key });
      deps.log(`undecided ${candidate.slug}`);
      return;
    }
    runDecide(finding, decision, reasonOf(state, key));
    dispatch({ type: 'decided', key, decision });
    deps.log(`decided ${candidate.slug} ${decision}`);
  };

  // The finding's decision from a pressed key: on a Memory Review card,
  // approve keeps the rule, reject discards it, replace replaces it and keep
  // is Later; replace on any other finding is ignored. On a notice, reject
  // reverts and approve is ignored. The decision held already is cleared.
  const decide = (pressed: 'approve' | 'reject' | 'keep' | 'replace') => {
    const state = store.get();
    const finding = state.screen === 'walk' ? cursorFinding(state) : null;
    if (finding === null) {
      return;
    }
    const { candidate } = finding;
    const review = memoryReviewOf(candidate);
    if (review !== null) {
      if (pressed === 'replace' && review.replacement === null) {
        deps.log(
          `replace ignored: ${candidate.slug} has no proposed wording`,
        );
        return;
      }
      saveOrClear(state, finding, MEMORY_REVIEW_DECISIONS[pressed]);
      return;
    }
    if (pressed === 'replace') {
      deps.log(`replace ignored: ${candidate.slug} is not a memory review`);
      return;
    }
    const isNotice = candidate.queue === 'notice';
    if (isNotice && pressed === 'approve') {
      deps.log(`approve ignored: ${candidate.slug} is a notice`);
      return;
    }
    if (isNotice && pressed === 'reject' && candidate.status === 'rejected') {
      deps.log(`reject ignored: ${candidate.slug} has nothing to revert`);
      return;
    }
    saveOrClear(
      state,
      finding,
      isNotice && pressed === 'reject' ? 'revert' : pressed,
    );
  };

  // ── Reason box ─────────────────────────────────────────────────────────
  const openReason = () => {
    const state = store.get();
    if (state.screen !== 'walk' || state.findingCursor === null) {
      return;
    }
    if (boxScope !== null) {
      reasonInput.focus();
      return;
    }
    const scope = deps.pushScope('box');
    boxScope = scope;
    boxBaseWatch = scope.onBaseChanged(() => {
      if (boxScope === scope) {
        dispatch({ type: 'reasonClosed', text: null });
      }
    });
    dispatch({ type: 'reasonOpened' });
    reasonInput.focus();
    reasonInput.select();
  };

  // A click into the closed box opens it, as `i` does.
  reasonInput.addEventListener('focus', () => {
    if (boxScope === null && deps.isShown()) {
      openReason();
    }
  });

  const acceptReason = () => {
    const state = store.get();
    const finding = cursorFinding(state);
    if (boxScope === null || finding === null) {
      return;
    }
    dispatch({ type: 'reasonClosed', text: reasonInput.value });
    deps.log(`reason saved ${finding.candidate.slug}`);
    const after = store.get();
    const held = after.data?.decisions[finding.key];
    if (held !== undefined) {
      runDecide(
        finding,
        held.decision,
        after.reasonDrafts[finding.key] ?? null,
      );
    }
  };

  // ── Opens and scroll ───────────────────────────────────────────────────
  const openReport = (factoryName: string) => {
    const data = store.get().data;
    const path =
      data === null ? null : (factoryOf(data, factoryName)?.report ?? null);
    if (path === null) {
      deps.log(`no report for ${factoryName}`);
      return;
    }
    deps.openDoc(path);
  };

  const openSession = (rowId: string) =>
    deps.runKey(sessionsSelectRowCommand, rowId);

  // The element the scroll keys move: the card in the walk, the apply sheet
  // while it shows; null elsewhere.
  const scrolled = (): HTMLElement | null => {
    const { screen } = store.get();
    if (screen === 'walk') {
      return cardPane;
    }
    return screen === 'running' || screen === 'done' ? overlay : null;
  };

  const scroll = (step: ScrollStep, direction: 1 | -1) => {
    const target = scrolled();
    if (target === null) {
      return;
    }
    const moved = scrollContent(
      target,
      step,
      direction,
      textLineHeightPx(target),
    );
    deps.log(scrollText(scrollName(target), step, direction, moved));
  };

  const scrollTo = (edge: ScrollEdge) => {
    const target = scrolled();
    if (target !== null) {
      scrollToEdge(target, edge);
      deps.log(edgeText(scrollName(target), edge));
    }
  };

  const scrollName = (target: HTMLElement) =>
    target === cardPane ? 'the card' : 'the apply sheet';

  // A list key: the card's scroll while the card holds the walk's keys, else
  // the cursor's move.
  const listKey = (to: 'down' | 'up' | 'top' | 'bottom') => () => {
    const state = store.get();
    if (state.screen === 'walk' && state.focus === 'card') {
      if (to === 'top' || to === 'bottom') {
        scrollTo(to === 'top' ? 'top' : 'end');
      } else {
        scroll('line', to === 'down' ? 1 : -1);
      }
      return;
    }
    moveWalk({ type: 'move', to });
  };

  // Opens the walk of `taskId`, else of the cursor task; logs a task with no
  // findings.
  const review = (taskId: string | null) => {
    dispatch({ type: 'review', taskId });
    const after = store.get();
    const task = taskOf(after.data, taskId ?? after.taskCursor);
    if (task !== null && findingsOf(after.data, task.taskId).length === 0) {
      deps.log(`nothing to review on ${task.name}`);
    }
  };

  const showSession = () => {
    const state = store.get();
    if (state.screen === 'running' || state.screen === 'done') {
      const row = state.data?.apply.sessionRow ?? null;
      if (row === null) {
        deps.log('no apply session');
      } else {
        openSession(row);
      }
      return;
    }
    const task = taskOf(state.data, state.taskCursor);
    if (state.screen !== 'overview' || task === null) {
      return;
    }
    const row = task.runs[0]?.rowId ?? null;
    if (row === null) {
      deps.log(`no session for ${task.name}`);
    } else {
      openSession(row);
    }
  };

  const showReport = () => {
    const state = store.get();
    const task = taskOf(state.data, state.taskCursor);
    if (state.screen !== 'overview' || task === null) {
      return;
    }
    openReport(task.factory ?? task.name);
  };

  // ── Commands ───────────────────────────────────────────────────────────
  // A key acts on Factory alone: while another mode shows, it does nothing.
  const whileShown = (command: FactoryCommand, run: () => void) => () => {
    if (!deps.isShown()) {
      deps.log(`${command} ignored: Factory is hidden`);
      return;
    }
    run();
  };

  const commandRuns: Record<FactoryCommand, () => void> = {
    down: listKey('down'),
    up: listKey('up'),
    top: listKey('top'),
    bottom: listKey('bottom'),
    lineDown: () => scroll('line', 1),
    lineUp: () => scroll('line', -1),
    halfPageDown: () => scroll('halfPage', 1),
    halfPageUp: () => scroll('halfPage', -1),
    review: () => review(null),
    back: () => dispatch({ type: 'back' }),
    nextFinding: () => moveWalk({ type: 'nextFinding' }),
    prevFinding: () => moveWalk({ type: 'prevFinding' }),
    nextTask() {
      const before = store.get();
      moveWalk({ type: 'nextTask' });
      if (store.get().walkTask === before.walkTask) {
        deps.log('no next task');
      }
    },
    focusList: () => dispatch({ type: 'focus', focus: 'list' }),
    focusCard: () => dispatch({ type: 'focus', focus: 'card' }),
    approve: () => decide('approve'),
    reject: () => decide('reject'),
    keep: () => decide('keep'),
    replace: () => decide('replace'),
    reason: openReason,
    confirmApply() {
      if (store.get().screen === 'confirm') {
        runCommand('apply');
        return;
      }
      dispatch({ type: 'openConfirm' });
    },
    rescan: () => runCommand('refresh'),
    showReport,
    showSession,
    boxAccept: acceptReason,
    boxCancel() {
      if (boxScope !== null) {
        dispatch({ type: 'reasonClosed', text: null });
      }
    },
  };
  const commands = Object.fromEntries(
    Object.entries(commandRuns).map(([command, run]) => [
      command,
      whileShown(command as FactoryCommand, run),
    ]),
  ) as Record<FactoryCommand, () => void>;

  const showToast = (toast: FactoryToast) => {
    if (toast.offersOpen) {
      deps.toast(toast.text, toast.tone, OPEN_ACTION);
    } else {
      deps.toast(toast.text, toast.tone);
    }
  };

  return {
    sheet: contentSheet,
    stateChanged(state) {
      const day = state.batchToastDay;
      if (day !== null && day !== shownBatchToastDay) {
        shownBatchToastDay = day;
        const isLookingAtFactory = deps.isShown() && deps.isWindowFocused();
        if (!isLookingAtFactory) {
          showToast(BATCH_TOAST);
        }
        deps.batchToastShown(day);
      }
      if (
        state.status !== shownStatus ||
        state.tasks.length !== shownTaskCount
      ) {
        shownStatus = state.status;
        shownTaskCount = state.tasks.length;
        deps.log(`state ${state.status} ${String(state.tasks.length)} tasks`);
      }
      deps.setCount(state.unseen || null);
      dispatch({ type: 'stateChanged', state });
    },
    toastReceived: showToast,
    shown() {
      render();
      deps.log('shown');
    },
    focusMain: render,
    setLayouts(next) {
      parts.setLayouts(next);
      cardDrawKey = null;
      drawPanes();
      render();
    },
    dispose() {
      const draws = [
        ...topDraws,
        ...rowDraws,
        ...walkDraws,
        ...cardDraws,
        ...summaryDraws,
        ...overlayDraws,
      ];
      topDraws = [];
      rowDraws = [];
      walkDraws = [];
      cardDraws = [];
      summaryDraws = [];
      overlayDraws = [];
      callEach<{ dispose(): void }>([...draws, parts, listSplit], (each) =>
        each.dispose(),
      );
    },
    commands,
    openReport,
    openSession,
    reviewTask: (taskId) => review(taskId),
    selectTask: (taskId) => dispatch({ type: 'selectTask', taskId }),
    selectFinding: (key) => moveWalk({ type: 'selectFinding', key }),
  };
}
