import type {
  ContentScroll,
  FocusOptions,
  ScrollStep,
} from '../../../contracts/editor';
import type { PluginLog } from '../../../contracts/log';
import type {
  PageCommandContext,
  PageStart,
  ToastTone,
} from '../../../contracts/plugin';
import type {
  AgentFormClosed,
  AgentFormAnswerEndKind,
} from '../../../contracts/agent-forms';
import { errorText } from '../../../shared/error-text';
import { scrollText } from '../../../shared/content-scroll';
import { type EditorBoxes, stepBox } from '../../../shared/page/editor-boxes';
import {
  activeForm,
  closeFormFromMain,
  finishActiveForm,
  formAfter,
  formById,
  formOfSession,
  formsOfSession,
  mayCloseSessionForm,
  type SessionFormWords,
} from '../../../shared/page/session-forms';
import type { FormsScreen, ItemAnswer, RoundEnd } from '../contract';
import type { formsManifest } from '../manifest';
import {
  type BoxField,
  type BoxRef,
  boxKey,
  focusActionFor,
  shownBox,
  shownBoxes,
} from './boxes';
import type { FormsAction, FormsState, FormsStore } from './form-state';
import { itemAnswer, pickNumber, unansweredItem } from './round-answers';
import { buildBody } from './round-draft';
import {
  type AnswerableItem,
  focusedItem,
  isAnswerable,
  isNoticesStop,
  answerableItems,
  type RailItem,
  railItems,
  railPosition,
  type RoundState,
} from './round-model';
import {
  itemName,
  jumpedToLine,
  jumpMoved,
  lineCursorLine,
  pickRailItem,
  reviewRowsByRailPosition,
  toggleNoticeLine,
} from './view-model';

export interface FormsCommandDeps {
  store: FormsStore;
  boxes: Pick<EditorBoxes<BoxRef>, 'focus' | 'leave' | 'active' | 'boxOf'>;
  // Hands the finished round to main; rejects with the reason when main keeps
  // the round open.
  finish(roundId: string, end: RoundEnd): Promise<void>;
  layouts: LayoutCommandChannel;
  // Scrolls the active round's main column by `step`, down for 1 and up for
  // -1; null when no round is shown to scroll.
  scrollForm(step: ScrollStep, direction: 1 | -1): ContentScroll | null;
  toast(text: string, tone: ToastTone): void;
  log: PluginLog;
  // Whether the page part stopped.
  isStopped(): boolean;
}

// How the forms page's log and toasts name a round.
const ROUND_WORDS: SessionFormWords = {
  noun: 'form',
  sent: 'Answers sent',
};

// Main's layout method the preview key invokes; what it resolves to is unused.
export interface LayoutCommandChannel {
  openPreview(): Promise<unknown>;
}

type EditorContext = Pick<PageCommandContext, 'editor'>;

type Handler = (context: EditorContext) => void;

type DescribeChange = (answer: ItemAnswer, item: AnswerableItem) => string;

const ANSWER_FIELDS: BoxField[] = ['notes', 'comment'];

const APPEND: FocusOptions = { insertAtEnd: true };

const DESCRIBE_CLEAR: DescribeChange = (_answer, item) =>
  `cleared the choice on ${itemName(item)}`;

const DESCRIBE_ACCEPT: DescribeChange = (_answer, item) =>
  `accepted the recommendation on ${itemName(item)}`;

const DESCRIBE_NOT_APPLICABLE: DescribeChange = (answer, item) =>
  answer.notApplicable
    ? `not applicable on ${itemName(item)}`
    : `applicable again on ${itemName(item)}`;

const DESCRIBE_DONT_ASK: DescribeChange = (answer, item) =>
  answer.dontAsk
    ? `don't ask on ${itemName(item)}`
    : `ask again on ${itemName(item)}`;

// Every forms command's handler, by short id. A command fired in a box first
// focuses that box's item, so it acts where the user is typing; an `At`
// command acts on the item its arg names instead, as a card's click does.
export function formsCommandHandlers(
  deps: FormsCommandDeps,
): PageStart<typeof formsManifest>['commands'] {
  const { store, boxes, log } = deps;
  // Applies its form-state action and nothing more.
  const plain =
    (action: FormsAction): Handler =>
    (context) => {
      focusBoxItem(store, boxIn(deps, context));
      store.dispatch(action);
    };
  const layoutCommand =
    (invoke: () => Promise<unknown>): Handler =>
    () =>
      void invoke().catch((error) => {
        if (deps.isStopped()) {
          return;
        }
        log(`layout command failed: ${errorText(error)}`);
        deps.toast(`Layout command failed: ${errorText(error)}`, 'error');
      });

  return {
    closeReview: plain({ type: 'closeReview' }),
    reviewNext: plain({ type: 'reviewNext' }),
    reviewPrev: plain({ type: 'reviewPrev' }),
    reviewTop: plain({ type: 'reviewTop' }),
    reviewBottom: plain({ type: 'reviewBottom' }),
    reviewJump: plain({ type: 'reviewJump' }),
    askCancel: plain({ type: 'askCancel' }),
    dismissConfirm: plain({ type: 'dismissConfirm' }),
    // Main refuses a round whose question choices or finding entries outnumber
    // the number keys, so every numbered entry has one. Logs the number the item
    // now holds, a question's choice or a finding's entry, or the clear when the
    // same number was held.
    choose: (context) => {
      const number = context.arg;
      changeAnswer(
        deps,
        context,
        { type: 'choose', number },
        describeChoice(store, number),
      );
    },
    clearChoice: (context) => {
      changeAnswer(deps, context, { type: 'clearChoice' }, DESCRIBE_CLEAR);
    },
    // On the notices stop, opens or closes the line under the cursor.
    acceptRecommendation: (context) => {
      focusBoxItem(store, boxIn(deps, context));
      const stop = noticesStop(store.get());
      if (stop !== null) {
        toggleCursorLine(deps, stop);
        return;
      }
      changeAnswer(
        deps,
        context,
        { type: 'acceptRecommendation' },
        DESCRIBE_ACCEPT,
      );
    },
    keepPick: (context) => {
      focusBoxItem(store, boxIn(deps, context));
      keepFocusedPick(deps);
    },
    toggleNotApplicable: (context) => {
      changeAnswer(
        deps,
        context,
        { type: 'toggleNotApplicable' },
        DESCRIBE_NOT_APPLICABLE,
      );
    },
    toggleDontAsk: (context) => {
      focusReasonBoxWhenOn(
        deps,
        changeAnswer(
          deps,
          context,
          { type: 'toggleDontAsk' },
          DESCRIBE_DONT_ASK,
        ),
      );
    },
    chooseAt: ({ arg }) => {
      if (focusNamedItem(deps, arg.item)) {
        applyAnswer(
          deps,
          { type: 'choose', number: arg.number },
          describeChoice(store, arg.number),
        );
      }
    },
    clearChoiceAt: ({ arg }) => {
      if (focusNamedItem(deps, arg)) {
        applyAnswer(deps, { type: 'clearChoice' }, DESCRIBE_CLEAR);
      }
    },
    acceptRecommendationAt: ({ arg }) => {
      if (focusNamedItem(deps, arg)) {
        applyAnswer(deps, { type: 'acceptRecommendation' }, DESCRIBE_ACCEPT);
      }
    },
    keepPickAt: ({ arg }) => {
      if (focusNamedItem(deps, arg)) {
        keepFocusedPick(deps);
      }
    },
    toggleNotApplicableAt: ({ arg }) => {
      if (focusNamedItem(deps, arg)) {
        applyAnswer(
          deps,
          { type: 'toggleNotApplicable' },
          DESCRIBE_NOT_APPLICABLE,
        );
      }
    },
    toggleDontAskAt: ({ arg }) => {
      if (focusNamedItem(deps, arg)) {
        focusReasonBoxWhenOn(
          deps,
          applyAnswer(deps, { type: 'toggleDontAsk' }, DESCRIBE_DONT_ASK),
        );
      }
    },
    toggleNoticeAt: ({ arg }) => toggleNamedNotice(deps, arg),
    focusNoticeAt: ({ arg }) => {
      focusNamedNotice(deps, arg);
    },
    focusItem: ({ arg }) => {
      focusNamedItem(deps, arg);
    },
    pickRailItem: ({ arg }) => pickNamedRailItem(deps, arg),
    reviewJumpAt: ({ arg }) => jumpToReviewRow(deps, arg),
    // As vim's `A`: `a` and `o` start typing after the box's text. On the
    // notices stop, opens the line under the cursor first.
    editNotes: () => {
      const stop = noticesStop(store.get());
      if (stop === null) {
        focusShownBox(deps, ANSWER_FIELDS, APPEND);
        return;
      }
      if (!stop.openNotices[stop.noticeLine - 1]) {
        toggleCursorLine(deps, stop);
      }
      focusCursorLineBox(deps, APPEND);
    },
    editNote: () => focusShownBox(deps, ['note'], APPEND),
    nextBox: (context) => stepFocus(deps, context, 1),
    prevBox: (context) => stepFocus(deps, context, -1),
    leaveBox: () => {
      boxes.leave();
      log('left the box');
    },
    selectForm: ({ arg }) => {
      const form = formById(store.get(), arg);
      if (form === undefined) {
        log(`no form ${arg}`);
        return;
      }
      pickForm(deps, form);
    },
    nextForm: () => stepForm(deps, 1),
    prevForm: () => stepForm(deps, -1),
    lineDown: () => scrollForm(deps, 'line', 1),
    lineUp: () => scrollForm(deps, 'line', -1),
    halfPageDown: () => scrollForm(deps, 'halfPage', 1),
    halfPageUp: () => scrollForm(deps, 'halfPage', -1),
    nextItem: (context) => moveItem(deps, context, { type: 'nextItem' }),
    prevItem: (context) => moveItem(deps, context, { type: 'prevItem' }),
    firstItem: (context) => moveItem(deps, context, { type: 'firstItem' }),
    lastItem: (context) => moveItem(deps, context, { type: 'lastItem' }),
    nextLine: (context) => moveLine(deps, context, 1),
    prevLine: (context) => moveLine(deps, context, -1),
    toggleNotice: (context) => {
      focusBoxItem(store, boxIn(deps, context));
      const stop = noticesStop(store.get());
      if (stop !== null) {
        toggleCursorLine(deps, stop);
      }
    },
    nextUnanswered: (context) => jumpToUnanswered(deps, context, 1),
    prevUnanswered: (context) => jumpToUnanswered(deps, context, -1),
    openReview: (context) => {
      focusBoxItem(store, boxIn(deps, context));
      const wasForms = store.get().view === 'forms';
      store.dispatch({ type: 'openReview' });
      if (wasForms && store.get().view === 'review') {
        log('review opened');
      }
    },
    submit: () => finishActiveRound(deps, 'review', 'submitted'),
    confirmCancel: () => finishActiveRound(deps, 'confirm', 'cancelled'),
    openPreview: layoutCommand(() => deps.layouts.openPreview()),
  };
}

// Picks the form `step` places after (1) or before (-1) the focused session's
// active form in its popup; logs when the session holds no other form.
function stepForm(deps: FormsCommandDeps, step: 1 | -1) {
  const state = deps.store.get();
  const { activeSessionId } = state;
  const form =
    activeSessionId === null ? null : formAfter(state, activeSessionId, step);
  if (form === null) {
    deps.log('no other form in the popup');
    return;
  }
  pickForm(deps, form);
}

// Makes `form` its session's active form, logging its place in the popup only
// when the reducer took the pick: it refuses one while the active form sends
// or the cancel prompt is up, and a form already active changes nothing. It
// leaves the DOM focus where it is.
function pickForm(deps: FormsCommandDeps, form: RoundState) {
  const { store } = deps;
  const { formId, sessionId } = form;
  const before = formOfSession(store.get(), sessionId);
  store.dispatch({ type: 'formSelected', formId });
  const after = store.get();
  const isPicked =
    before?.formId !== formId &&
    formOfSession(after, sessionId)?.formId === formId;
  if (!isPicked) {
    return;
  }
  const forms = formsOfSession(after, sessionId);
  const place = forms.findIndex((each) => each.formId === formId) + 1;
  deps.log(`form ${place} of ${forms.length}: ${form.round.heading}`);
}

// The forms box the command's editor edits. A key with no editor in its
// context acts on the focused box: a page key never fires while a box has
// focus, and a chord bind fires inside one without naming the editor.
function boxIn(
  deps: FormsCommandDeps,
  context: EditorContext,
): BoxRef | undefined {
  return context.editor === undefined
    ? (deps.boxes.active() ?? undefined)
    : deps.boxes.boxOf(context.editor);
}

function focusBoxItem(store: FormsStore, box: BoxRef | undefined) {
  if (box === undefined) {
    return;
  }
  const action = focusActionFor(store.get(), box);
  if (action !== null) {
    store.dispatch(action);
  }
}

// The number `item` holds in the active round, 0 for none or no round.
function activePickNumber(state: FormsState, item: AnswerableItem): number {
  const round = activeForm(state);
  return round === null ? 0 : pickNumber(round, item);
}

// The focused item's answer; null off a stop of an answerable kind.
function focusedAnswer(
  state: FormsState,
): { item: AnswerableItem; answer: ItemAnswer } | null {
  const round = activeForm(state);
  const focused = round === null ? null : focusedItem(round);
  if (round === null || focused === null || isNoticesStop(focused)) {
    return null;
  }
  const item = { kind: focused.kind, index: focused.index };
  return isAnswerable(round, item)
    ? { item, answer: itemAnswer(round, item) }
    : null;
}

// The log line of a pick of `number`: the number the item now holds, or the
// clear when the same number was held.
function describeChoice(store: FormsStore, number: number): DescribeChange {
  return (_answer, item) =>
    activePickNumber(store.get(), item) === number
      ? `chose ${number} on ${itemName(item)}`
      : `cleared the choice on ${itemName(item)}`;
}

// Focuses the item of the command's box, then applies the answer action as
// applyAnswer does.
function changeAnswer(
  deps: FormsCommandDeps,
  context: EditorContext,
  action: FormsAction,
  describe: DescribeChange,
): ItemAnswer | null {
  focusBoxItem(deps.store, boxIn(deps, context));
  return applyAnswer(deps, action, describe);
}

// Applies an answer action to the focused question or finding and logs the
// change; returns the changed answer, or null when nothing changed.
function applyAnswer(
  deps: FormsCommandDeps,
  action: FormsAction,
  describe: DescribeChange,
): ItemAnswer | null {
  const before = focusedAnswer(deps.store.get());
  deps.store.dispatch(action);
  const after = focusedAnswer(deps.store.get());
  if (before === null || after === null || after.answer === before.answer) {
    return null;
  }
  deps.log(describe(after.answer, after.item));
  return after.answer;
}

// Keeps the focused blind question's pick and logs it; a Keep changes no
// answer, so applyAnswer's answer comparison cannot see it, and the log line
// follows the round state changing instead.
function keepFocusedPick(deps: FormsCommandDeps) {
  const before = deps.store.get();
  deps.store.dispatch({ type: 'keepPick' });
  const kept = focusedAnswer(deps.store.get());
  if (deps.store.get() !== before && kept !== null) {
    deps.log(`kept the pick on ${itemName(kept.item)}`);
  }
}

// Focuses Don't ask's reason box when `answer`, the toggled one, turned it on.
function focusReasonBoxWhenOn(
  deps: FormsCommandDeps,
  answer: ItemAnswer | null,
) {
  if (answer?.dontAsk) {
    focusShownBox(deps, ['dontAskReason']);
  }
}

// The active round and its rail item at `position`; null with no round, and
// null with the miss logged for a position the rail lacks, as a click drawn
// before the round changed sends.
function railItemAt(
  deps: FormsCommandDeps,
  position: number,
): { round: RoundState; item: RailItem } | null {
  const round = activeForm(deps.store.get());
  if (round === null) {
    return null;
  }
  const item = railItems(round)[position];
  if (item === undefined) {
    deps.log(`no rail item at ${position}`);
    return null;
  }
  return { round, item };
}

// Focuses the item at rail `position` whatever box holds focus, so a click's
// answer lands on its own card; false when railItemAt found none.
function focusNamedItem(deps: FormsCommandDeps, position: number): boolean {
  if (railItemAt(deps, position) === null) {
    return false;
  }
  deps.store.dispatch({ type: 'focusItem', item: position });
  return true;
}

// The rail entry at `position` picked in the view the store shows now, with
// the review row the item has there.
function pickNamedRailItem(deps: FormsCommandDeps, position: number) {
  const found = railItemAt(deps, position);
  if (found === null) {
    return;
  }
  const { store, log } = deps;
  pickRailItem(
    {
      dispatch: (action) => store.dispatch(action),
      getState: () => store.get(),
      log,
    },
    store.get().view,
    found.item,
    position,
    reviewRowsByRailPosition(found.round)[position],
  );
}

// Moves the active round's line cursor onto notice `notice`, 1-based, which
// focuses the notices stop; returns the round, or null with no round, and null
// with the miss logged for a notice the round lacks.
function focusNamedNotice(
  deps: FormsCommandDeps,
  notice: number,
): RoundState | null {
  const round = activeForm(deps.store.get());
  if (round === null) {
    return null;
  }
  if (round.openNotices[notice - 1] === undefined) {
    deps.log(`no notice ${notice}`);
    return null;
  }
  deps.store.dispatch({ type: 'focusNotice', notice });
  return round;
}

// Focuses notice `notice` as focusNamedNotice does, then opens or closes its
// line, as a click on its head does.
function toggleNamedNotice(deps: FormsCommandDeps, notice: number) {
  const { store, log } = deps;
  const round = focusNamedNotice(deps, notice);
  if (round === null) {
    return;
  }
  toggleNoticeLine(
    { dispatch: store.dispatch, getState: store.get, log },
    round.formId,
    notice,
  );
}

// Moves the review cursor to `row` and shows its item, as Enter on the row
// does; a row the review lacks is logged.
function jumpToReviewRow(deps: FormsCommandDeps, row: number) {
  const round = activeForm(deps.store.get());
  if (round === null) {
    return;
  }
  if (answerableItems(round)[row] === undefined) {
    deps.log(`no review row ${row}`);
    return;
  }
  deps.store.dispatch({ type: 'reviewJump', row });
}

function focusShownBox(
  deps: FormsCommandDeps,
  fields: BoxField[],
  options?: FocusOptions,
) {
  const box = shownBox(deps.store.get(), fields);
  if (box !== null) {
    deps.boxes.focus(box, options);
  }
}

function stepFocus(
  deps: FormsCommandDeps,
  context: EditorContext,
  step: number,
) {
  const from = boxIn(deps, context) ?? null;
  const next = stepBox(shownBoxes(deps.store.get()), boxKey, from, step);
  if (next !== null) {
    deps.boxes.focus(next);
  }
}

// Leaves focus where it is, so a box keeps focus and its vim mode.
function scrollForm(
  deps: FormsCommandDeps,
  step: ScrollStep,
  direction: 1 | -1,
) {
  const scroll = deps.scrollForm(step, direction);
  deps.log(
    scroll === null
      ? 'no form to scroll'
      : scrollText('the form', step, direction, scroll),
  );
}

// From inside a box the user stays typing: the new item's notes box takes
// focus, or on the notices stop the cursor line's comment box, focus leaving
// the box when that line is closed. From the page, focus stays on the page.
function moveItem(
  deps: FormsCommandDeps,
  context: EditorContext,
  action: FormsAction,
) {
  const box = boxIn(deps, context);
  focusBoxItem(deps.store, box);
  const before = activeForm(deps.store.get())?.focus;
  deps.store.dispatch(action);
  const after = activeForm(deps.store.get())?.focus;
  if (box === undefined || after === before) {
    return;
  }
  if (noticesStop(deps.store.get()) === null) {
    focusShownBox(deps, ANSWER_FIELDS);
  } else if (!focusCursorLineBox(deps)) {
    deps.boxes.leave();
  }
}

// On the notices stop, moves the line cursor and logs it; past either end of
// the lines, and on any other stop, moves by item as nextItem and prevItem do.
function moveLine(
  deps: FormsCommandDeps,
  context: EditorContext,
  delta: 1 | -1,
) {
  focusBoxItem(deps.store, boxIn(deps, context));
  const stop = noticesStop(deps.store.get());
  if (stop !== null) {
    deps.store.dispatch({ type: 'moveNoticeLine', delta });
    const line = activeForm(deps.store.get())?.noticeLine;
    if (line !== undefined && line !== stop.noticeLine) {
      deps.log(lineCursorLine(line));
      return;
    }
  }
  moveItem(deps, context, { type: delta === 1 ? 'nextItem' : 'prevItem' });
}

// The active round while the forms view shows its notices stop, else null.
function noticesStop(state: FormsState): RoundState | null {
  const round = activeForm(state);
  const focused = round === null ? null : focusedItem(round);
  const isOnNoticesStop =
    state.view === 'forms' && focused !== null && isNoticesStop(focused);
  return isOnNoticesStop ? round : null;
}

// Opens or closes the notices stop's cursor line, and logs it.
function toggleCursorLine(deps: FormsCommandDeps, stop: RoundState) {
  toggleNoticeLine(
    {
      dispatch: deps.store.dispatch,
      getState: deps.store.get,
      log: deps.log,
    },
    stop.formId,
    stop.noticeLine,
  );
}

// Focuses the comment box of the notices stop's cursor line while that line is
// open; false when it is closed or the notices stop is not shown.
function focusCursorLineBox(
  deps: FormsCommandDeps,
  options?: FocusOptions,
): boolean {
  const stop = noticesStop(deps.store.get());
  if (stop === null || !stop.openNotices[stop.noticeLine - 1]) {
    return false;
  }
  deps.boxes.focus(
    {
      roundId: stop.formId,
      target: {
        field: 'comment',
        item: { kind: 'notice', index: stop.noticeLine },
      },
    },
    options,
  );
  return true;
}

function jumpToUnanswered(
  deps: FormsCommandDeps,
  context: EditorContext,
  step: 1 | -1,
) {
  focusBoxItem(deps.store, boxIn(deps, context));
  const state = deps.store.get();
  const round = activeForm(state);
  if (state.view !== 'forms' || round === null) {
    return;
  }
  const item = unansweredItem(round, step);
  if (item === null) {
    deps.log('no unanswered item');
    return;
  }
  const isFocusedItem = railPosition(round, item) === round.focus;
  if (isFocusedItem) {
    deps.log('no other unanswered item');
    return;
  }
  moveItem(deps, context, {
    type: 'focusItem',
    item: railPosition(round, item),
  });
  if (jumpMoved(state, deps.store.get())) {
    deps.log(jumpedToLine(item));
  }
}

// Whether the session's popup lets it close, as mayCloseSessionForm decides.
export function mayCloseRound(
  deps: Pick<FormsCommandDeps, 'store' | 'toast' | 'log'>,
  sessionId: string,
): boolean {
  return mayCloseSessionForm({ ...deps, words: ROUND_WORDS }, sessionId);
}

// Hands main the active round's finish, as finishActiveForm sends it.
function finishActiveRound(
  deps: FormsCommandDeps,
  from: FormsScreen,
  kind: AgentFormAnswerEndKind,
) {
  finishActiveForm(
    { ...deps, bodyOf: buildBody, words: ROUND_WORDS },
    from,
    kind,
  );
}

export type CloseRoundFromMainDeps = Pick<
  FormsCommandDeps,
  'store' | 'toast' | 'log'
>;

// Closes a round main closed, as closeFormFromMain closes it.
export function closeRoundFromMain(
  deps: CloseRoundFromMainDeps,
  closed: AgentFormClosed,
): void {
  closeFormFromMain({ ...deps, words: ROUND_WORDS }, closed);
}
