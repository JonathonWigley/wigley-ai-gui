import type {
  AgentFormClosed,
  AgentFormEnd,
  AgentFormAnswerEndKind,
} from '../../contracts/agent-forms';
import type { Disposable } from '../../contracts/disposable';
import type { PluginLog } from '../../contracts/log';
import type { ToastTone } from '../../contracts/plugin';
import { errorText } from '../error-text';
import {
  type DraftRevisions,
  finishSave,
  saveState,
  startSave,
} from './autosave';
import type { ReducerStore } from './reducer-store';
import type { PopupForm } from './session-form-popups';

// A finish handed to main and not yet answered by it.
export interface FormSend {
  kind: AgentFormAnswerEndKind;
}

// What the lifecycle reads of one open form; a plugin's form state extends it.
export interface SessionForm extends DraftRevisions {
  formId: string;
  // The session whose popup the form fills.
  sessionId: string;
  // The session that opened the form; the close rules key on it.
  ownerSessionId: string;
  label: string;
  // Set from the send until main's close removes the form or the send fails;
  // a form main closes on its own fails its send first.
  sending: FormSend | null;
  // Set on a form that goes first in its popup, ahead of the forms open there.
  leads?: true;
  // On a leading form, the form it took the popup from and that form's view,
  // null when its session was not focused: the leading form's close gives
  // them back, so a command the Allow let through acts on what it aimed at.
  displaced?: DisplacedForm;
  // Set on the form the user picked in its session's popup; view state, never
  // saved.
  picked?: true;
}

// The active form a leading form displaced, and the view it was in.
export interface DisplacedForm {
  formId: string;
  view: string | null;
}

// `FormView` names the view that shows the form itself, e.g. `forms`.
export type SessionFormsView<FormView extends string> =
  | FormView
  | 'review'
  | 'confirm'
  | 'idle';

// The active form is the active form of the session the sessions plugin
// focuses (`formOfSession`), or null when that session has none; keys and
// `view` act on it alone.
export interface SessionFormsState<
  Form extends SessionForm,
  FormView extends string,
> {
  // Popup order: each session's leading forms first, newest first, then the
  // rest oldest first.
  forms: Form[];
  activeFormId: string | null;
  activeSessionId: string | null;
  view: SessionFormsView<FormView>;
  // Where keeping the form from the cancel prompt returns.
  confirmReturnView: FormView | 'review';
  // The forms a `formClosed` removed with edits not saved and no send under
  // way, since the last `formShown`; a `formShown` of one of them keeps its
  // edits. Autosave's `keptDrafts` fits: each saves at once as it closes.
  closedUnsaved: Form[];
}

// `Presented` is the form as main sends it.
export type SessionFormsAction<Presented> =
  | { type: 'formShown'; form: Presented }
  | { type: 'formClosed'; formId: string }
  | { type: 'sessionActivated'; sessionId: string | null }
  // The user picked the form in its session's popup (`selectForm`).
  | { type: 'formSelected'; formId: string }
  | { type: 'closeReview' }
  | { type: 'askCancel' }
  | { type: 'dismissConfirm' }
  // The form's finish went to main; it closes on main's formClosed.
  | { type: 'sendStarted'; formId: string; kind: AgentFormAnswerEndKind }
  // The finish never reached the agent: main refused it, or closed the form
  // on its own first.
  | { type: 'sendFailed'; formId: string }
  | { type: 'saveStarted'; formId: string; revision: number }
  // `error` is null for a save that succeeded.
  | {
      type: 'saveFinished';
      formId: string;
      revision: number;
      error: string | null;
    };

// `formView` is the view a shown form opens in; `restore` builds a form from
// what main sent. `applyOwn` applies the plugin's own actions, of which
// `sendingActions` still apply while the active form is sending.
export interface SessionFormsReducerConfig<
  Form extends SessionForm,
  FormView extends string,
  Presented,
  Own extends { type: string },
> {
  formView: FormView;
  restore(presented: Presented): Form;
  sendingActions: ReadonlySet<Own['type']>;
  applyOwn(
    state: SessionFormsState<Form, FormView>,
    action: Own,
  ): SessionFormsState<Form, FormView>;
}

const LIFECYCLE_ACTIONS: ReadonlySet<string> = new Set<
  SessionFormsAction<unknown>['type']
>([
  'formShown',
  'formClosed',
  'sessionActivated',
  'formSelected',
  'closeReview',
  'askCancel',
  'dismissConfirm',
  'sendStarted',
  'sendFailed',
  'saveStarted',
  'saveFinished',
]);

// The lifecycle actions that still apply while the active form is sending:
// forms opening and closing, the focused session, saves, and the send's own
// failure.
const SENDING_LIFECYCLE_ACTIONS: ReadonlySet<string> = new Set<
  SessionFormsAction<unknown>['type']
>([
  'formShown',
  'formClosed',
  'sessionActivated',
  'saveStarted',
  'saveFinished',
  'sendFailed',
]);

export function emptySessionForms<
  Form extends SessionForm,
  FormView extends string,
>(activeSessionId: string | null): SessionFormsState<Form, FormView> {
  return {
    forms: [],
    activeFormId: null,
    activeSessionId,
    view: 'idle',
    confirmReturnView: 'review',
    closedUnsaved: [],
  };
}

// The reducer over the lifecycle actions and the plugin's own. It returns
// `state` itself when the action changes nothing; while the active form is
// sending, only the sending lifecycle actions and `sendingActions` apply.
export function createSessionFormsReducer<
  Form extends SessionForm,
  FormView extends string,
  Presented,
  Own extends { type: string },
>(
  config: SessionFormsReducerConfig<Form, FormView, Presented, Own>,
): (
  state: SessionFormsState<Form, FormView>,
  action: SessionFormsAction<Presented> | Own,
) => SessionFormsState<Form, FormView> {
  return (state, action) => {
    const isActiveSending = (activeForm(state)?.sending ?? null) !== null;
    const appliesWhileSending =
      SENDING_LIFECYCLE_ACTIONS.has(action.type) ||
      config.sendingActions.has(action.type);
    if (isActiveSending && !appliesWhileSending) {
      return state;
    }
    return isLifecycleAction<Presented>(action)
      ? applyLifecycle(state, action, config)
      : config.applyOwn(state, action as Own);
  };
}

export function activeForm<Form extends SessionForm>(
  state: SessionFormsState<Form, string>,
): Form | null {
  return state.forms.find((form) => form.formId === state.activeFormId) ?? null;
}

// The session's active form: its picked form, else its first open form in
// popup order.
export function formOfSession<Form extends SessionForm>(
  state: SessionFormsState<Form, string>,
  sessionId: string | null,
): Form | undefined {
  const forms = state.forms.filter((form) => form.sessionId === sessionId);
  return forms.find((form) => form.picked === true) ?? forms[0];
}

// The session's open forms in popup order.
export function formsOfSession<Form extends SessionForm>(
  state: SessionFormsState<Form, string>,
  sessionId: string,
): Form[] {
  return state.forms.filter((form) => form.sessionId === sessionId);
}

// The session's popup form for `SessionFormPopups.sync`: its active form's id
// and `statusOf` status, its open form count, and a tab per open form in popup
// order, headed by `headingOf`, whose sender is the form's label when another
// session owns it; null for a session with no open form.
export function popupFormOf<Form extends SessionForm>(
  state: SessionFormsState<Form, string>,
  sessionId: string,
  statusOf: (form: Form) => string,
  headingOf: (form: Form) => string,
): PopupForm | null {
  const forms = formsOfSession(state, sessionId);
  const active = formOfSession(state, sessionId);
  if (active === undefined) {
    return null;
  }
  return {
    formId: active.formId,
    status: statusOf(active),
    count: forms.length,
    tabs: forms.map((form) => ({
      formId: form.formId,
      heading: headingOf(form),
      sender: form.ownerSessionId === form.sessionId ? null : form.label,
    })),
  };
}

// The form `step` places after (1) or before (-1) the session's active form in
// popup order, wrapping at both ends; null while the session holds fewer than
// two forms.
export function formAfter<Form extends SessionForm>(
  state: SessionFormsState<Form, string>,
  sessionId: string,
  step: 1 | -1,
): Form | null {
  const forms = formsOfSession(state, sessionId);
  const active = formOfSession(state, sessionId);
  if (forms.length < 2 || active === undefined) {
    return null;
  }
  const place = forms.indexOf(active);
  return forms[(place + step + forms.length) % forms.length];
}

// Makes form `formId` its session's active form, keeping popup order: the
// form carries `picked` and its session's other forms drop it. In the focused
// session it also becomes `activeFormId`, opening in `formView` from any view,
// the review included. Returns `state` itself for a form not open, one already
// active, or a form of the focused session while the cancel prompt is up.
export function selectForm<Form extends SessionForm, FormView extends string>(
  state: SessionFormsState<Form, FormView>,
  formId: string,
  formView: FormView,
): SessionFormsState<Form, FormView> {
  const form = formById(state, formId);
  if (form === undefined) {
    return state;
  }
  const { sessionId } = form;
  const isFocusedSession = sessionId === state.activeSessionId;
  const isAlreadyActive = formOfSession(state, sessionId) === form;
  const isCancelAsked = isFocusedSession && state.view === 'confirm';
  if (isAlreadyActive || isCancelAsked) {
    return state;
  }
  const forms = state.forms.map((each) =>
    each.sessionId === sessionId
      ? withPick(each, each.formId === formId)
      : each,
  );
  return isFocusedSession
    ? { ...state, forms, activeFormId: formId, view: formView }
    : { ...state, forms };
}

// `form` carrying `picked` when `isPicked`, else without it; `form` itself
// when it already is.
function withPick<Form extends SessionForm>(
  form: Form,
  isPicked: boolean,
): Form {
  if ((form.picked === true) === isPicked) {
    return form;
  }
  if (isPicked) {
    return { ...form, picked: true };
  }
  const { picked: _picked, ...unpicked } = form;
  return unpicked as Form;
}

// The owners of the open forms shown in another session's popup than their
// owner's.
export function ownersShownElsewhere<Form extends SessionForm>(
  state: SessionFormsState<Form, string>,
): ReadonlySet<string> {
  return new Set(
    state.forms
      .filter((form) => form.ownerSessionId !== form.sessionId)
      .map((form) => form.ownerSessionId),
  );
}

export function formById<Form extends SessionForm>(
  state: SessionFormsState<Form, string>,
  formId: string,
): Form | undefined {
  return state.forms.find((form) => form.formId === formId);
}

// The view whose pane shows: under the cancel prompt, the view keeping the
// form returns to.
export function paneView<FormView extends string>(
  state: Pick<
    SessionFormsState<SessionForm, FormView>,
    'view' | 'confirmReturnView'
  >,
): FormView | 'review' | 'idle' {
  const { view } = state;
  return view === 'confirm' ? state.confirmReturnView : view;
}

// The view the form's popup draws it in, focused or not: the active session's
// active form in `paneView`, every other session's active form in `formView`,
// the view it opens in once its session is active; 'idle' for a form that is
// not its session's active form, or not open.
export function sessionPaneView<FormView extends string>(
  state: SessionFormsState<SessionForm, FormView>,
  formId: string,
  formView: FormView,
): FormView | 'review' | 'idle' {
  const form = formById(state, formId);
  if (
    form === undefined ||
    formOfSession(state, form.sessionId)?.formId !== formId
  ) {
    return 'idle';
  }
  return form.sessionId === state.activeSessionId ? paneView(state) : formView;
}

// Returns `state` itself when `change` returns the form it was given.
export function updateForm<Form extends SessionForm, FormView extends string>(
  state: SessionFormsState<Form, FormView>,
  formId: string | null,
  change: (form: Form) => Form,
): SessionFormsState<Form, FormView> {
  let changed = false;
  const forms = state.forms.map((form) => {
    if (form.formId !== formId) {
      return form;
    }
    const next = change(form);
    changed = changed || next !== form;
    return next;
  });
  return changed ? { ...state, forms } : state;
}

function isLifecycleAction<Presented>(action: {
  type: string;
}): action is SessionFormsAction<Presented> {
  return LIFECYCLE_ACTIONS.has(action.type);
}

function applyLifecycle<
  Form extends SessionForm,
  FormView extends string,
  Presented,
>(
  state: SessionFormsState<Form, FormView>,
  action: SessionFormsAction<Presented>,
  config: Pick<
    SessionFormsReducerConfig<Form, FormView, Presented, never>,
    'formView' | 'restore'
  >,
): SessionFormsState<Form, FormView> {
  switch (action.type) {
    case 'formShown':
      return showForm(state, config.restore(action.form), config.formView);
    case 'formClosed':
      return closeForm(state, action.formId, config.formView);
    case 'sessionActivated':
      return activateSession(state, action.sessionId, config.formView);
    case 'formSelected':
      return selectForm(state, action.formId, config.formView);
    case 'closeReview':
      return state.view === 'review'
        ? { ...state, view: config.formView }
        : state;
    case 'askCancel':
      return state.view === 'review'
        ? {
            ...state,
            view: 'confirm',
            confirmReturnView: 'review',
          }
        : state;
    case 'dismissConfirm':
      return state.view === 'confirm'
        ? { ...state, view: state.confirmReturnView }
        : state;
    case 'sendStarted':
      return updateForm(state, action.formId, (form: Form) =>
        form.sending === null
          ? { ...form, sending: { kind: action.kind } }
          : form,
      );
    case 'sendFailed':
      return updateForm(state, action.formId, (form: Form) =>
        form.sending === null ? form : { ...form, sending: null },
      );
    case 'saveStarted':
      return updateForm(state, action.formId, (form: Form) =>
        startSave(form, action.revision),
      );
    case 'saveFinished':
      return updateForm(state, action.formId, (form: Form) =>
        finishSave(form, action.revision, action.error),
      );
  }
}

// A leading form goes ahead of every form open in its session and becomes
// its session's active form, every pick in the session dropped; in the
// focused session it opens in `formView`, whatever view was up. The forms
// behind it keep their edits and sends. Any other form goes last and changes
// no pick; it becomes active when its session is focused and has no other
// open form, else it waits in the background, behind its session's active
// form or drawn in its own popup. A leading form records the session's active
// form and its view as `displaced`, which its close gives back (closeForm). A
// form already open stays as it is. A form
// `closedUnsaved` holds comes back with its edits, in the session and under
// the label it is shown with now; `closedUnsaved` then empties.
function showForm<Form extends SessionForm, FormView extends string>(
  state: SessionFormsState<Form, FormView>,
  restored: Form,
  formView: FormView,
): SessionFormsState<Form, FormView> {
  const cleared =
    state.closedUnsaved.length === 0 ? state : { ...state, closedUnsaved: [] };
  if (formById(state, restored.formId) !== undefined) {
    return cleared;
  }
  const isLeading = restored.leads === true;
  const isFocusedSession = restored.sessionId === state.activeSessionId;
  const sessionForm = formOfSession(state, restored.sessionId);
  const kept = keptEdits(state, restored);
  const shown =
    isLeading && sessionForm !== undefined
      ? {
          ...kept,
          displaced: {
            formId: sessionForm.formId,
            view: isFocusedSession ? state.view : null,
          },
        }
      : kept;
  const forms = isLeading
    ? aheadOfSessionForms(
        unpickedInSession(state.forms, shown.sessionId),
        shown,
      )
    : [...state.forms, shown];
  const waits = !isLeading && sessionForm !== undefined;
  if (!isFocusedSession || waits) {
    return { ...cleared, forms };
  }
  return {
    ...cleared,
    forms,
    activeFormId: shown.formId,
    view: formView,
  };
}

// `forms` with `shown` placed ahead of the first form of its session, or last
// when its session has none.
function aheadOfSessionForms<Form extends SessionForm>(
  forms: readonly Form[],
  shown: Form,
): Form[] {
  const first = forms.findIndex((form) => form.sessionId === shown.sessionId);
  return first < 0
    ? [...forms, shown]
    : [...forms.slice(0, first), shown, ...forms.slice(first)];
}

// `forms` with no form of `sessionId` carrying `picked`.
function unpickedInSession<Form extends SessionForm>(
  forms: readonly Form[],
  sessionId: string,
): Form[] {
  return forms.map((form) =>
    form.sessionId === sessionId ? withPick(form, false) : form,
  );
}

// The form `closedUnsaved` holds under the restored form's id, with the
// restored form's session, owner and label, no save in flight, since
// autosave reports the closed instance's saves to it no more, and no pick;
// else the restored form.
function keptEdits<Form extends SessionForm>(
  state: SessionFormsState<Form, string>,
  restored: Form,
): Form {
  const carried = state.closedUnsaved.find(
    (form) => form.formId === restored.formId,
  );
  if (carried === undefined) {
    return restored;
  }
  const { sessionId, ownerSessionId, label } = restored;
  return withPick(
    {
      ...carried,
      sessionId,
      ownerSessionId,
      label,
      sending: null,
      savingRevision: null,
    },
    false,
  );
}

// A form closed with edits not saved joins `closedUnsaved`, unless it closed
// while sending: its finish ended it. The active form closing makes the
// focused session's active form (`formOfSession`: its first open form in
// popup order, as the closed form took its pick with it) active in
// `formView`, or leaves the session focused with no form. A leading form
// whose `displaced` form is still open, while no form of its session holds a
// newer pick and no other leading form of it is open, picks that form again,
// and when it was active brings it back in the view it had (`formView` when
// that view is unknown). A leading form that displaced the closed one takes
// over its `displaced`, so the last Allow to close gives the form back.
function closeForm<Form extends SessionForm, FormView extends string>(
  state: SessionFormsState<Form, FormView>,
  formId: string,
  formView: FormView,
): SessionFormsState<Form, FormView> {
  const closed = formById(state, formId);
  if (closed === undefined) {
    return state;
  }
  const forms = withDisplacedBack(
    state.forms.filter((form) => form.formId !== formId),
    closed,
  );
  const keepsEdits = closed.sending === null && saveState(closed) !== 'saved';
  const closedUnsaved = keepsEdits
    ? [...state.closedUnsaved, closed]
    : state.closedUnsaved;
  const kept = { ...state, forms, closedUnsaved };
  if (formId !== state.activeFormId) {
    return kept;
  }
  const next = formOfSession(kept, state.activeSessionId);
  const isDisplacedBack =
    next !== undefined && next.formId === closed.displaced?.formId;
  const backView = isDisplacedBack ? closed.displaced?.view : null;
  return {
    ...kept,
    activeFormId: next?.formId ?? null,
    view:
      next === undefined
        ? 'idle'
        : ((backView as SessionFormsView<FormView> | null | undefined) ??
          formView),
  };
}

// `forms` with the closed form's `displaced` form picked again in its session,
// when it is still open, no form of that session holds a pick and no leading
// form of it is still open; `forms` itself otherwise. A form the closed form
// displaced takes over the closed form's `displaced` first.
function withDisplacedBack<Form extends SessionForm>(
  forms: Form[],
  closed: Form,
): Form[] {
  const displaced = closed.displaced;
  if (displaced === undefined) {
    return forms;
  }
  const handedOn = forms.map((form) =>
    form.displaced?.formId === closed.formId ? { ...form, displaced } : form,
  );
  const sessionForms = handedOn.filter(
    (form) => form.sessionId === closed.sessionId,
  );
  const isOpen = sessionForms.some((form) => form.formId === displaced.formId);
  const hasPick = sessionForms.some((form) => form.picked === true);
  const hasLeading = sessionForms.some((form) => form.leads === true);
  if (!isOpen || hasPick || hasLeading) {
    return handedOn;
  }
  return handedOn.map((form) =>
    form.sessionId === closed.sessionId
      ? withPick(form, form.formId === displaced.formId)
      : form,
  );
}

// Shows the newly active session's form, or the idle view; a pending prompt
// is dismissed.
function activateSession<Form extends SessionForm, FormView extends string>(
  state: SessionFormsState<Form, FormView>,
  sessionId: string | null,
  formView: FormView,
): SessionFormsState<Form, FormView> {
  if (sessionId === state.activeSessionId) {
    return state;
  }
  const form = formOfSession(state, sessionId);
  return {
    ...state,
    activeSessionId: sessionId,
    activeFormId: form?.formId ?? null,
    view: form === undefined ? 'idle' : formView,
  };
}

// The lifecycle actions the commands below dispatch.
type LifecycleCommand = Extract<
  SessionFormsAction<never>,
  { type: 'sendStarted' | 'sendFailed' | 'formClosed' }
>;

// The store the commands below read and dispatch to; a plugin's store over
// its SessionFormsState fits.
export interface SessionFormsStore<Form extends SessionForm> {
  get(): SessionFormsState<Form, string>;
  dispatch(action: LifecycleCommand): void;
}

// How the log and toasts name a form: `noun` as in `form`, `sent` as the
// toast after a submit, as in `Answers sent`.
export interface SessionFormWords {
  noun: string;
  sent: string;
}

export interface SessionFormCommandDeps<Form extends SessionForm> {
  store: SessionFormsStore<Form>;
  words: SessionFormWords;
  toast(text: string, tone: ToastTone): void;
  log: PluginLog;
}

// The open forms the session owns, in popup order, wherever they show.
function ownedForms<Form extends SessionForm>(
  state: SessionFormsState<Form, string>,
  sessionId: string,
): Form[] {
  return state.forms.filter((form) => form.ownerSessionId === sessionId);
}

// Whether the close key closes the session at once: it owns an open form and
// none it owns is being sent; main cancels them as the session closes.
export function formClosesAtOnce<Form extends SessionForm>(
  store: Pick<SessionFormsStore<Form>, 'get'>,
  sessionId: string,
): boolean {
  const owned = ownedForms(store.get(), sessionId);
  return owned.length > 0 && owned.every((form) => form.sending === null);
}

// A form being sent keeps the session that owns it, so the answers on their
// way are not cancelled: the popup logs and toasts the first such form's
// send. Any other session may close, one showing another session's sending
// form included; main's close guard refuses an open form's plain close with
// its reason.
export function mayCloseSessionForm<Form extends SessionForm>(
  deps: Pick<SessionFormCommandDeps<Form>, 'store' | 'words' | 'toast' | 'log'>,
  sessionId: string,
): boolean {
  const form = ownedForms(deps.store.get(), sessionId).find(
    (owned) => owned.sending !== null,
  );
  if (form === undefined) {
    return true;
  }
  deps.log(`session close kept: ${form.label} is sending`);
  deps.toast(`Sending ${form.label}'s ${deps.words.noun}…`, 'info');
  return false;
}

// `finish` hands the finished form to main and rejects with the reason when
// main keeps the form open; `isStopped` says whether the page part stopped.
export interface FinishFormDeps<
  Form extends SessionForm,
  Body,
> extends SessionFormCommandDeps<Form> {
  finish(formId: string, end: AgentFormEnd<Body>): Promise<void>;
  bodyOf(form: Form): Body;
  isStopped(): boolean;
}

// Marks the active form sending and hands main its body, when the view is
// `from` and the form is not sending already; main's `formClosed` then closes
// it through closeFormFromMain. A rejected finish clears the mark, keeping
// the form as it was, and toasts the reason; once the part stopped, it does
// nothing.
export function finishActiveForm<Form extends SessionForm, Body>(
  deps: FinishFormDeps<Form, Body>,
  from: string,
  kind: AgentFormAnswerEndKind,
): void {
  const { words } = deps;
  const state = deps.store.get();
  const form = activeForm(state);
  if (state.view !== from || form === null || form.sending !== null) {
    return;
  }
  const { formId } = form;
  const body = deps.bodyOf(form);
  deps.store.dispatch({ type: 'sendStarted', formId, kind });
  void deps.finish(formId, { kind, body }).catch((error) => {
    if (deps.isStopped()) {
      return;
    }
    deps.store.dispatch({ type: 'sendFailed', formId });
    deps.log(`${words.noun} ${formId} not finished: ${errorText(error)}`);
    deps.toast(
      `${capitalized(words.noun)} not sent: ${errorText(error)}`,
      'error',
    );
  });
}

// Closes a form main closed. Only a form the page's finish closed logs and
// toasts its send; one main closed on its own stays quiet, since main dropped
// those edits or cancelled them for its closing session, and its send is
// failed first, so its finish event says `closed`.
export function closeFormFromMain<Form extends SessionForm>(
  deps: SessionFormCommandDeps<Form>,
  closed: AgentFormClosed,
): void {
  const { formId } = closed;
  const { words } = deps;
  const form = formById(deps.store.get(), formId);
  const sending = form?.sending ?? null;
  if (!closed.byFinish && sending !== null) {
    deps.store.dispatch({ type: 'sendFailed', formId });
  }
  deps.store.dispatch({ type: 'formClosed', formId });
  if (form === undefined || sending === null) {
    return;
  }
  if (closed.byFinish) {
    const isSubmit = sending.kind === 'submitted';
    deps.log(sending.kind);
    deps.toast(
      isSubmit
        ? `${words.sent}: ${form.label}`
        : `${capitalized(words.noun)} cancelled: ${form.label}`,
      isSubmit ? 'success' : 'info',
    );
  }
}

// Emits the events of each store change, diffed by `eventsBetween` against
// the state the last change left (the store's state at start for the first).
// A change a listener's own dispatch makes is diffed at once but queued, and
// its events go out after the events already queued, in change order, so the
// last event a host hears matches the state. Disposing it stops the events.
export function startFormEvents<State, Event>(
  store: Pick<ReducerStore<State, never>, 'get' | 'subscribe'>,
  eventsBetween: (previous: State, next: State) => Event[],
  emit: (event: Event) => void,
): Disposable {
  let previous = store.get();
  const queued: Event[] = [];
  let isEmitting = false;
  return store.subscribe(() => {
    const next = store.get();
    queued.push(...eventsBetween(previous, next));
    previous = next;
    if (isEmitting) {
      return;
    }
    isEmitting = true;
    try {
      for (
        let event = queued.shift();
        event !== undefined;
        event = queued.shift()
      ) {
        emit(event);
      }
    } finally {
      queued.length = 0;
      isEmitting = false;
    }
  });
}

function capitalized(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}
