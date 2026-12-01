import {
  type DecisionKey,
  decisionKey,
  type FactoryCandidate,
  type FactoryDecision,
  type FactoryState,
  type FactoryTaskRow,
} from '../contract';

// The page's screens: the week's overview, one task's walk of its findings,
// the summary after its last finding, the apply's confirm sheet, and the
// apply's running and done sheets.
export type FactoryScreen =
  | 'overview'
  | 'walk'
  | 'summary'
  | 'confirm'
  | 'running'
  | 'done';

// The screens the confirm sheet opens over, and goes back to.
export type ConfirmFrom = 'overview' | 'walk' | 'summary';

// The walk's pane that holds the keys: the findings list or the card.
export type WalkFocus = 'list' | 'card';

export type ListMove = 'down' | 'up' | 'top' | 'bottom';

// `taskCursor`: the overview's cursor row, by taskId. `walkTask`: the task the
// walk and summary show. `data`: main's last `factory.state` value, its
// `decisions` carrying the page's own decisions until main echoes them.
export interface FactoryPageState {
  screen: FactoryScreen;
  confirmFrom: ConfirmFrom;
  taskCursor: string | null;
  walkTask: string | null;
  findingCursor: DecisionKey | null;
  focus: WalkFocus;
  reasonDrafts: Record<DecisionKey, string>;
  isReasonOpen: boolean;
  data: FactoryState | null;
}

export type FactoryPageAction =
  | { type: 'stateChanged'; state: FactoryState }
  | { type: 'move'; to: ListMove }
  | { type: 'selectTask'; taskId: string }
  | { type: 'review'; taskId: string | null }
  | { type: 'back' }
  | { type: 'nextFinding' }
  | { type: 'prevFinding' }
  | { type: 'nextTask' }
  | { type: 'focus'; focus: WalkFocus }
  | { type: 'selectFinding'; key: DecisionKey }
  | { type: 'decided'; key: DecisionKey; decision: FactoryDecision }
  | { type: 'undecided'; key: DecisionKey }
  | { type: 'noticePassed'; key: DecisionKey }
  | { type: 'openConfirm' }
  | { type: 'reasonOpened' }
  | { type: 'reasonClosed'; text: string | null };

// One finding of a task: its decision key, the factory it belongs to, and the
// report's candidate.
export interface FactoryFinding {
  key: DecisionKey;
  factory: string;
  candidate: FactoryCandidate;
}

// The actions that move the walk cursor, so leaving an undecided notice by
// one of them passes it.
const MOVING_ACTIONS: ReadonlySet<FactoryPageAction['type']> = new Set([
  'move',
  'nextFinding',
  'prevFinding',
  'selectFinding',
  'nextTask',
]);

export function initialFactoryPageState(): FactoryPageState {
  return {
    screen: 'overview',
    confirmFrom: 'overview',
    taskCursor: null,
    walkTask: null,
    findingCursor: null,
    focus: 'list',
    reasonDrafts: {},
    isReasonOpen: false,
    data: null,
  };
}

// The row of `taskId` in `data`, or null.
export function taskOf(
  data: FactoryState | null,
  taskId: string | null,
): FactoryTaskRow | null {
  return data?.tasks.find((task) => task.taskId === taskId) ?? null;
}

// The findings of the task `taskId`: the candidates of the report factory its
// row names, in report order; none for a row with no factory, or a factory
// the report lacks.
export function findingsOf(
  data: FactoryState | null,
  taskId: string | null,
): FactoryFinding[] {
  const factoryName = taskOf(data, taskId)?.factory ?? null;
  const factory = data?.report?.factories.find(
    (each) => each.name === factoryName,
  );
  if (factoryName === null || factory === undefined) {
    return [];
  }
  return factory.candidates.map((candidate) => ({
    key: decisionKey(factoryName, candidate.slug),
    factory: factoryName,
    candidate,
  }));
}

// The finding the walk cursor is on, or null.
export function cursorFinding(state: FactoryPageState): FactoryFinding | null {
  return (
    findingsOf(state.data, state.walkTask).find(
      (finding) => finding.key === state.findingCursor,
    ) ?? null
  );
}

export function isDecided(
  data: FactoryState | null,
  key: DecisionKey,
): boolean {
  return data !== null && Object.hasOwn(data.decisions, key);
}

// The reason a decision on `key` carries: its draft, else its saved reason,
// else null.
export function reasonOf(
  state: FactoryPageState,
  key: DecisionKey,
): string | null {
  return state.reasonDrafts[key] ?? state.data?.decisions[key]?.reason ?? null;
}

export function decisionCount(data: FactoryState | null): number {
  return data === null ? 0 : Object.keys(data.decisions).length;
}

// The undecided notice `action` moves the walk cursor off, to another finding
// or to the summary, else null: the view saves `keep` on it before the move.
export function passedNotice(
  state: FactoryPageState,
  action: FactoryPageAction,
): DecisionKey | null {
  if (state.screen !== 'walk' || !MOVING_ACTIONS.has(action.type)) {
    return null;
  }
  const finding = cursorFinding(state);
  const isUndecidedNotice =
    finding !== null &&
    finding.candidate.queue === 'notice' &&
    !isDecided(state.data, finding.key);
  if (finding === null || !isUndecidedNotice) {
    return null;
  }
  const next = factoryReducer(state, action);
  const isMovedOff =
    next.screen === 'summary' ||
    (next.screen === 'walk' && next.findingCursor !== finding.key);
  return isMovedOff ? finding.key : null;
}

export function factoryReducer(
  state: FactoryPageState,
  action: FactoryPageAction,
): FactoryPageState {
  switch (action.type) {
    case 'stateChanged':
      return stateChanged(state, action.state);
    case 'move':
      return move(state, action.to);
    case 'selectTask':
      return taskOf(state.data, action.taskId) === null
        ? state
        : { ...state, taskCursor: action.taskId };
    case 'review':
      return review(state, action.taskId);
    case 'back':
      return back(state);
    case 'nextFinding':
      return nextFinding(state);
    case 'prevFinding':
      return prevFinding(state);
    case 'nextTask':
      return nextTask(state);
    case 'focus':
      return state.screen === 'walk'
        ? { ...state, focus: action.focus }
        : state;
    case 'selectFinding':
      return selectFinding(state, action.key);
    case 'decided':
      return decided(state, action.key, action.decision);
    case 'undecided':
      return withDecisions(state, (decisions) => {
        delete decisions[action.key];
      });
    case 'noticePassed':
      return withDecision(state, action.key, 'keep');
    case 'openConfirm':
      return openConfirm(state);
    case 'reasonOpened':
      return state.findingCursor === null
        ? state
        : { ...state, isReasonOpen: true };
    case 'reasonClosed':
      return reasonClosed(state, action.text);
  }
}

// Keeps the cursors on what they named, takes the apply's phase into the
// screen, and replaces `data` whole.
function stateChanged(
  state: FactoryPageState,
  data: FactoryState,
): FactoryPageState {
  const before = state.data;
  const next: FactoryPageState = {
    ...state,
    data,
    taskCursor: keptTaskCursor(before, data, state.taskCursor),
  };
  const walked = keptWalk(next);
  return { ...walked, screen: applyScreen(walked, before, data) };
}

// The cursor's task while it stays; else the row at its old index, clamped;
// the first row for no cursor; null for no rows.
function keptTaskCursor(
  before: FactoryState | null,
  data: FactoryState,
  cursor: string | null,
): string | null {
  if (data.tasks.length === 0) {
    return null;
  }
  if (data.tasks.some((task) => task.taskId === cursor)) {
    return cursor;
  }
  const oldIndex =
    before?.tasks.findIndex((task) => task.taskId === cursor) ?? -1;
  const index = Math.min(Math.max(oldIndex, 0), data.tasks.length - 1);
  return data.tasks[index].taskId;
}

// The walk keeps its finding while the walked task still lists it, else goes
// to the task's first finding, else back to the overview.
function keptWalk(state: FactoryPageState): FactoryPageState {
  if (state.walkTask === null) {
    return state;
  }
  const findings = findingsOf(state.data, state.walkTask);
  if (findings.some((finding) => finding.key === state.findingCursor)) {
    return state;
  }
  if (findings.length > 0) {
    return { ...state, findingCursor: findings[0].key };
  }
  const isOnWalk = state.screen === 'walk' || state.screen === 'summary';
  return {
    ...state,
    screen: isOnWalk ? 'overview' : state.screen,
    confirmFrom: 'overview',
    walkTask: null,
    findingCursor: null,
    isReasonOpen: false,
  };
}

// The screen once `data`'s apply phase arrives, one rule per phase: idle
// leaves the apply's sheets for the screen the confirm sheet came from;
// running takes the confirm sheet, or the first value, to the running sheet;
// done, as it arrives, takes the running sheet, or a confirm sheet with
// steps to show, to the done sheet. Every other screen stays.
function applyScreen(
  state: FactoryPageState,
  before: FactoryState | null,
  data: FactoryState,
): FactoryScreen {
  const { screen } = state;
  switch (data.apply.phase) {
    case 'idle': {
      const isOnApplySheet = screen === 'running' || screen === 'done';
      return isOnApplySheet ? state.confirmFrom : screen;
    }
    case 'running': {
      const isFirstValue = before === null;
      return isFirstValue || screen === 'confirm' ? 'running' : screen;
    }
    case 'done': {
      const isArriving = before?.apply.phase !== 'done';
      const hasSteps = data.apply.steps.length > 0;
      const isFinishing =
        screen === 'running' || (screen === 'confirm' && hasSteps);
      return isArriving && isFinishing ? 'done' : screen;
    }
  }
}

function move(state: FactoryPageState, to: ListMove): FactoryPageState {
  if (state.screen === 'overview') {
    const ids = (state.data?.tasks ?? []).map((task) => task.taskId);
    const taskCursor = movedIn(ids, state.taskCursor, to);
    return taskCursor === null ? state : { ...state, taskCursor };
  }
  if (state.screen === 'walk' && state.focus === 'list') {
    const keys = findingsOf(state.data, state.walkTask).map(
      (finding) => finding.key,
    );
    const findingCursor = movedIn(keys, state.findingCursor, to);
    return findingCursor === null ? state : { ...state, findingCursor };
  }
  return state;
}

// The item `to` reaches from `cursor` in `items`, clamped at both ends; the
// first item for a cursor not in `items`; null for no items.
function movedIn(
  items: readonly string[],
  cursor: string | null,
  to: ListMove,
): string | null {
  if (items.length === 0) {
    return null;
  }
  const at = Math.max(items.indexOf(cursor ?? ''), 0);
  const last = items.length - 1;
  switch (to) {
    case 'down':
      return items[Math.min(at + 1, last)];
    case 'up':
      return items[Math.max(at - 1, 0)];
    case 'top':
      return items[0];
    case 'bottom':
      return items[last];
  }
}

// Opens the walk of `taskId`, else of the cursor task, on its first undecided
// finding, else its first; a task with no findings opens nothing.
function review(
  state: FactoryPageState,
  taskId: string | null,
): FactoryPageState {
  const isReviewable =
    state.screen === 'overview' ||
    state.screen === 'walk' ||
    state.screen === 'summary';
  if (!isReviewable) {
    return state;
  }
  const isGivenTask = taskId !== null && taskOf(state.data, taskId) !== null;
  const cursored = isGivenTask ? { ...state, taskCursor: taskId } : state;
  return openWalk(cursored, cursored.taskCursor) ?? cursored;
}

// The walk of `taskId` on its first undecided finding, else its first; null
// for a task with no findings.
function openWalk(
  state: FactoryPageState,
  taskId: string | null,
): FactoryPageState | null {
  const findings = findingsOf(state.data, taskId);
  if (findings.length === 0) {
    return null;
  }
  const opening =
    findings.find((finding) => !isDecided(state.data, finding.key)) ??
    findings[0];
  return {
    ...state,
    screen: 'walk',
    walkTask: taskId,
    findingCursor: opening.key,
    focus: 'list',
    isReasonOpen: false,
  };
}

function back(state: FactoryPageState): FactoryPageState {
  switch (state.screen) {
    case 'overview':
      return state;
    case 'walk':
    case 'summary':
      return {
        ...state,
        screen: 'overview',
        taskCursor: state.walkTask ?? state.taskCursor,
        isReasonOpen: false,
      };
    case 'confirm':
      return { ...state, screen: state.confirmFrom };
    case 'running':
    case 'done':
      return { ...state, screen: 'overview' };
  }
}

function nextFinding(state: FactoryPageState): FactoryPageState {
  if (state.screen !== 'walk') {
    return state;
  }
  const keys = findingsOf(state.data, state.walkTask).map(
    (finding) => finding.key,
  );
  const at = keys.indexOf(state.findingCursor ?? '');
  if (at === keys.length - 1) {
    return { ...state, screen: 'summary', isReasonOpen: false };
  }
  return { ...state, findingCursor: keys[at + 1], isReasonOpen: false };
}

function prevFinding(state: FactoryPageState): FactoryPageState {
  const keys = findingsOf(state.data, state.walkTask).map(
    (finding) => finding.key,
  );
  if (state.screen === 'summary' && keys.length > 0) {
    return { ...state, screen: 'walk', findingCursor: keys[keys.length - 1] };
  }
  const at = keys.indexOf(state.findingCursor ?? '');
  if (state.screen !== 'walk' || at <= 0) {
    return state;
  }
  return { ...state, findingCursor: keys[at - 1], isReasonOpen: false };
}

// The walk of the next task in table order after the walked one with a
// finding to decide; no change with none.
function nextTask(state: FactoryPageState): FactoryPageState {
  if (state.screen !== 'walk' && state.screen !== 'summary') {
    return state;
  }
  const next = nextTaskToDecide(state);
  if (next === null) {
    return state;
  }
  const opened = openWalk({ ...state, taskCursor: next.taskId }, next.taskId);
  return opened ?? state;
}

// The task after the walked one, in table order, whose `toDecide` is above 0;
// null for none.
export function nextTaskToDecide(
  state: FactoryPageState,
): FactoryTaskRow | null {
  const tasks = state.data?.tasks ?? [];
  const at = tasks.findIndex((task) => task.taskId === state.walkTask);
  return tasks.slice(at + 1).find((task) => (task.toDecide ?? 0) > 0) ?? null;
}

function selectFinding(
  state: FactoryPageState,
  key: DecisionKey,
): FactoryPageState {
  const isListed = findingsOf(state.data, state.walkTask).some(
    (finding) => finding.key === key,
  );
  const isOnWalk = state.screen === 'walk' || state.screen === 'summary';
  if (!isListed || !isOnWalk) {
    return state;
  }
  return {
    ...state,
    screen: 'walk',
    findingCursor: key,
    focus: 'list',
    isReasonOpen: false,
  };
}

// Records the decision, then moves the cursor to the first undecided finding
// after it, or to the summary with none after it.
function decided(
  state: FactoryPageState,
  key: DecisionKey,
  decision: FactoryDecision,
): FactoryPageState {
  const recorded = withDecision(state, key, decision);
  if (recorded.screen !== 'walk' || recorded.findingCursor !== key) {
    return recorded;
  }
  const findings = findingsOf(recorded.data, recorded.walkTask);
  const at = findings.findIndex((finding) => finding.key === key);
  const next = findings
    .slice(at + 1)
    .find((finding) => !isDecided(recorded.data, finding.key));
  if (next === undefined) {
    return { ...recorded, screen: 'summary', isReasonOpen: false };
  }
  return { ...recorded, findingCursor: next.key, isReasonOpen: false };
}

// `key` holding `decision`, its saved reason kept.
function withDecision(
  state: FactoryPageState,
  key: DecisionKey,
  decision: FactoryDecision,
): FactoryPageState {
  return withDecisions(state, (decisions) => {
    decisions[key] = { decision, reason: decisions[key]?.reason ?? null };
  });
}

// `data` with its decisions changed by `change`, on a copy.
function withDecisions(
  state: FactoryPageState,
  change: (decisions: FactoryState['decisions']) => void,
): FactoryPageState {
  if (state.data === null) {
    return state;
  }
  const decisions = { ...state.data.decisions };
  change(decisions);
  return { ...state, data: { ...state.data, decisions } };
}

// The running sheet while an apply runs; else the confirm sheet over the
// screen it came from while decisions wait; else the done sheet of a finished
// apply with steps; else nothing.
function openConfirm(state: FactoryPageState): FactoryPageState {
  const apply = state.data?.apply;
  if (apply?.phase === 'running') {
    return { ...state, screen: 'running', isReasonOpen: false };
  }
  if (decisionCount(state.data) === 0) {
    const hasDoneSheet = apply?.phase === 'done' && apply.steps.length > 0;
    return hasDoneSheet
      ? { ...state, screen: 'done', isReasonOpen: false }
      : state;
  }
  const confirmFrom = confirmFromOf(state.screen);
  if (confirmFrom === null) {
    return state;
  }
  return { ...state, screen: 'confirm', confirmFrom, isReasonOpen: false };
}

// `screen` as a screen the confirm sheet opens over; null for the sheets.
function confirmFromOf(screen: FactoryScreen): ConfirmFrom | null {
  switch (screen) {
    case 'overview':
    case 'walk':
    case 'summary':
      return screen;
    default:
      return null;
  }
}

// Saves the trimmed text as the cursor finding's draft, an empty text
// removing it; null keeps the draft as it was.
function reasonClosed(
  state: FactoryPageState,
  text: string | null,
): FactoryPageState {
  const closed = { ...state, isReasonOpen: false };
  const key = state.findingCursor;
  if (text === null || key === null) {
    return closed;
  }
  const reasonDrafts = { ...state.reasonDrafts };
  const trimmed = text.trim();
  if (trimmed === '') {
    delete reasonDrafts[key];
  } else {
    reasonDrafts[key] = trimmed;
  }
  return { ...closed, reasonDrafts };
}
