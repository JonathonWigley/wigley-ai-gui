import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  type AgentFormAnswerEndKind,
  type AgentFormAnsweredBy,
  type AgentFormAutoAnswer,
  type AgentFormCanceller,
  type AgentFormEndKind,
  type AgentFormHolds,
  type AgentFormListener,
  type AgentFormOpenContext,
  type AgentFormOpenQuery,
  type AgentFormOwner,
  type AgentFormOwnerInfo,
  type AgentFormPayloadContext,
  type AgentFormPostedApproval,
  type AgentFormPresenter,
  type AgentFormReleaseTrail,
  type AgentFormReview,
  type AgentFormRoute,
  type AgentFormRouting,
  type AgentFormService,
  type AgentFormSession,
  type AgentFormSubmitContext,
  type AgentFormType,
  type AgentFormWake,
  type HeldAgentAnswers,
  type HeldAgentForm,
  HOST_DEADLINE_FIELD,
} from '../../contracts/agent-forms';
import type { Clock, Timers } from '../../contracts/ambient';
import type { PluginLog } from '../../contracts/log';
import { appNoteBlock } from '../app-note';
import { errorText } from '../error-text';
import { pagePathsIn, withPageCopies } from '../page-block';
import type { KeepFormPages, TakePagePictures } from './form-pages';
import { holdsHostId, ownsForm, type PastIdClaims } from './form-owner';
import {
  type AgentFormOwnerRef,
  type AgentFormStore,
  type FinishedSavedAgentForm,
  finishedAt,
  isFinished,
  type KeptFormPages,
  NO_KEPT_PAGES,
  type SavedAgentForm,
  type SavedFormPages,
  type SavedReview,
  savedFormJson,
  stringOrNull,
} from './form-store';
import { cancellerText } from './cancelled-by';
import type { RestartGate } from './restart-gate';

// A saved form as its file's JSON, which a type's `openFields` reads.
export { savedFormJson };

export interface AgentFormServiceDeps<Form, Body, Payload> {
  type: AgentFormType<Form, Body, Payload>;
  presenter: AgentFormPresenter<Form, Body>;
  store: AgentFormStore;
  // Told when the user finishes a form no call will return. Every call of a
  // session it can wake returns at once; read at each open and collect.
  wake: AgentFormWake;
  // Reads the soft deadline when the host names none, at each use.
  defaultDeadlineSeconds(): number;
  // A plugin's timers cap a long delay at the longest a timer takes, and its
  // stop clears them with no wake, so its part ends each session before they
  // clear.
  timers: Timers;
  // Answers a session's forms with no window while its `isOn` holds; none
  // shows every form.
  autoAnswer?: AgentFormAutoAnswer<Form, Body, Payload>;
  // Shows an owner's forms in another session's popup, or holds them or the
  // user's answers for review; none shows every form in its owner's own popup.
  routing?: AgentFormRouting<Form, Body>;
  // Copies the page files a sent form's html blocks name, before the form
  // opens: the window shows the copies, while the saved args, every payload
  // and the routing keep the paths as sent, and the same args over a changed
  // page are another form. None leaves the window to read each file itself.
  keepPages?: KeepFormPages;
  // Takes the pictures a sent form's live pages count through, once its page
  // files are copied and before it opens. None takes none.
  takePictures?: TakePagePictures;
  // Stamps the `nowSeconds` the type's `fieldsAfterSave` and
  // `submitMessageSent` get; required when the type has either, read only
  // then.
  clock?: Clock;
  // Takes the line of a type hook that threw; required when the type has
  // `openFields`, `shownForm`, `settledForm`, `returnedForm`,
  // `fieldsAfterSave`, `submitMessage`, `submitApprovals` or
  // `submitMessageSent`.
  log?: PluginLog;
}

// An open tool's arguments as sent, with what is kept of the pages they show.
interface SentForm {
  args: unknown;
  kept: KeptFormPages;
}

// Who ended a form: the user in a popup, the closing session's cancel, or the
// reviewer through `finishHeld` or `sendBack`.
type FormEndedBy = 'user' | 'sessionClose' | 'reviewer';

interface FormFinish<Body> {
  kind: AgentFormEndKind;
  body: Body;
  // A turn of the agent took in the type's submit message.
  messagePosted: boolean;
  answeredBy: AgentFormAnsweredBy;
  // What the reviewer sent the form back with on a `rework` end; null on an
  // answer end.
  rework: unknown;
  // Who cancelled it through a `cancelForm` command, and why; null otherwise.
  cancelledBy: AgentFormCanceller | null;
}

// A user's submit held for review: the session it waits for, and the answers.
interface HeldSubmit<Body> {
  presentIn: string;
  body: Body;
  // Epoch seconds the submit was held, as its file keeps it.
  at: number | null;
}

// A form shown in the window, held for review, or whose user's submit is held
// for review, that no tool reply has settled yet.
interface OpenForm<Form, Body> {
  // The reviewer's copy once `present` gave one, else the owner's own form.
  form: Form;
  record: SavedAgentForm;
  latestBody: Body;
  // The draft the form opened with, which a held form shows when it moves to
  // shown.
  openedDraft: Body | null;
  // The session whose popup shows the form; null while it or its answers are
  // held.
  shownIn: string | null;
  // The session the form is held for; null once it shows.
  heldFor: string | null;
  // The user's submit waiting for review; null when none waits.
  heldSubmit: HeldSubmit<Body> | null;
  // The user's first submit or cancel; later ones are ignored.
  end: FormFinish<Body> | null;
  // Left the window: the user finished it, its session ended, or the host
  // cancelled the last call waiting for its answers.
  closed: boolean;
  // One per call waiting on this form, woken when it ends or closes.
  waiters: Set<() => void>;
  // The calls waiting for this form's own answers: those waiting on it now,
  // and re-sends of it queued behind an earlier call. A call queued for
  // another form is not one.
  callers: number;
  // A call that returned at once opened it, so no host cancel abandons it.
  atOnce: boolean;
}

// The last form to finish, kept because the reply that carried its answers
// may never have reached the agent.
interface FinishedForm<Form, Body> {
  formId: string;
  form: Form;
  outcome: AgentFormEndKind;
  body: Body;
  messagePosted: boolean;
  answeredBy: AgentFormAnsweredBy;
  // As the end that finished it held it.
  rework: unknown;
  // As the end that finished it held it.
  cancelledBy: AgentFormCanceller | null;
  fingerprint: string;
  // An open call for another form returned it with `earlier_heading`, so a
  // replay keeps that framing.
  handedBack: boolean;
  // The auto-answer answered it and no form showed, so a replay returns the
  // auto-answer's payload.
  autoAnswered: boolean;
}

// A session that can reopen the forms left open for it with no call asking.
export interface ReopeningFormSession<
  Payload,
> extends AgentFormSession<Payload> {
  reopenLeftOpen(): void;
}

export interface ReopeningFormService<
  Payload,
> extends AgentFormService<Payload> {
  startSession(owner: AgentFormOwner): ReopeningFormSession<Payload>;
}

// Shared by every session of one service; `detach` sets it at an app quit.
interface DetachState {
  detached: boolean;
}

// One connected session: the open forms by id, oldest first, and the last
// finished one.
interface SessionContext<Form, Body, Payload> {
  // The app's id for the session, which every form it opens carries as its
  // owner.
  sessionId: string;
  info: AgentFormOwnerInfo;
  // The host id at the session's start or its last forms call: the open and
  // last finished forms were made under it, or under a past id carried to it.
  formsHostId: string | null;
  defaultDeadlineSeconds: () => number;
  type: AgentFormType<Form, Body, Payload>;
  presenter: AgentFormPresenter<Form, Body>;
  store: AgentFormStore;
  wake: AgentFormWake;
  timers: Timers;
  autoAnswer: AgentFormAutoAnswer<Form, Body, Payload> | null;
  routing: AgentFormRouting<Form, Body> | null;
  // Null when the deps carry none, which only a type with no
  // `fieldsAfterSave` or `submitMessageSent` may.
  clock: Clock | null;
  log: PluginLog;
  openForms: Map<string, OpenForm<Form, Body>>;
  lastFinished: FinishedForm<Form, Body> | null;
  // Settles once every open call already made has returned; null when none
  // is pending.
  askTurn: Promise<void> | null;
  // Settles once the latest open call that copies pages, or came after one,
  // has been let through; null while none is copying.
  copyTurn: Promise<void> | null;
  // Settles once the message the user's last submit sent ahead of its
  // answers was queued or given up on; null when none is on its way. Every
  // call starts and returns only after it.
  answersHeld: Promise<void> | null;
  // The relay disconnected; no call opens a form after this.
  ended: boolean;
  // Ids of unreturned saved forms that no longer parse, already reported to
  // a call.
  reportedUnreadable: Set<string>;
  // Ids of the forms this connection showed or held, which a collect never
  // reopens.
  shownIds: Set<string>;
  hasReopenFailure: boolean;
  detach: DetachState;
  // Every session of the service not yet ended, this one included.
  liveSessions: Set<SessionContext<Form, Body, Payload>>;
}

function formOwnerOf<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): AgentFormOwnerRef {
  return { ...session.info, rowId: session.sessionId };
}

function pastIdClaimsOf<Form, Body, Payload>(
  liveSessions: ReadonlySet<SessionContext<Form, Body, Payload>>,
): PastIdClaims {
  return {
    isHeldBy: (rowId, hostSessionId) =>
      [...liveSessions].some(
        (live) =>
          live.sessionId === rowId && holdsHostId(live.info, hostSessionId),
      ),
  };
}

function sessionOwnsForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  form: Pick<SavedAgentForm, 'session_id' | 'row_id'>,
): boolean {
  return (
    session.info.sessionId !== null &&
    ownsForm(formOwnerOf(session), form, pastIdClaimsOf(session.liveSessions))
  );
}

function sessionOwnsFile<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  file: Readonly<Record<string, unknown>>,
): boolean {
  return sessionOwnsForm(session, {
    session_id: stringOrNull(file.session_id),
    row_id: stringOrNull(file.row_id),
  });
}

// The host's soft deadline when its record names a positive number of
// seconds, else `defaultSeconds`.
function deadlineSeconds(
  info: AgentFormOwnerInfo,
  defaultSeconds: number,
): number {
  const hostSeconds = info.host?.[HOST_DEADLINE_FIELD];
  const hostNamedOne =
    typeof hostSeconds === 'number' &&
    Number.isFinite(hostSeconds) &&
    hostSeconds > 0;
  return hostNamedOne ? hostSeconds : defaultSeconds;
}

// The session's soft deadline as its info says now: a relay joining after the
// session started can bring the host's fields.
function sessionDeadlineSeconds<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): number {
  return deadlineSeconds(session.info, session.defaultDeadlineSeconds());
}

// The type's fingerprint of `form`, over the content of the pages it names
// too when it names any: each copy is named by its content.
function fingerprintOf<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  form: Form,
  pages: SavedFormPages,
): string {
  const own = type.fingerprint(form);
  return Object.keys(pages).length === 0
    ? own
    : createHash('sha256')
        .update(JSON.stringify([own, pages]))
        .digest('hex');
}

function formLabel(projectDir: string | null, heading: string): string {
  return projectDir === null
    ? heading
    : `${path.basename(projectDir)} · ${heading}`;
}

// What a type hook returns, or `fallback` once the hook throws, logged.
function hookOrFallback<Form, Body, Payload, Result>(
  session: SessionContext<Form, Body, Payload>,
  hook: string,
  run: () => Result,
  fallback: Result,
): Result {
  try {
    return run();
  } catch (error) {
    session.log(
      `${session.type.noun} ${hook} failed, so it was skipped: ${errorText(error)}`,
    );
    return fallback;
  }
}

// The form as the type shows it given its file's `fields`: `form` itself when
// the type shows every form as parsed, or when its `shownForm` throws.
function shownFormOf<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  form: Form,
  fields: Readonly<Record<string, unknown>>,
): Form {
  const { shownForm } = session.type;
  if (shownForm === undefined) {
    return form;
  }
  return hookOrFallback(
    session,
    'shownForm',
    () => shownForm(form, fields),
    form,
  );
}

// The fields a new form's file starts with: `{}` when the type has no
// `openFields`, or when it throws.
function openFieldsOf<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  form: Form,
  resent: Readonly<Record<string, unknown>> | null,
  draft: Body | null,
): Readonly<Record<string, unknown>> {
  const { openFields } = session.type;
  if (openFields === undefined) {
    return {};
  }
  const openContext = (): AgentFormOpenContext<Body> => ({
    sessionId: session.sessionId,
    owner: session.info,
    saved: session.store.all().map(savedFormJson),
    owns: (file) => sessionOwnsFile(session, file),
    resent,
    draft,
  });
  return hookOrFallback(
    session,
    'openFields',
    () => openFields(form, openContext()),
    {},
  );
}

// Sets the record's fields to what the type's `fieldsAfterSave` makes of
// `body`, ahead of the store saving it; leaves them when the type has no such
// hook or it throws.
function updateFieldsForSave<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  body: Body,
): void {
  const { fieldsAfterSave } = session.type;
  const { clock } = session;
  if (fieldsAfterSave === undefined || clock === null) {
    return;
  }
  const { record } = open;
  record.fields = hookOrFallback(
    session,
    'fieldsAfterSave',
    () => fieldsAfterSave(open.form, body, record.fields, clock.now() / 1000),
    record.fields,
  );
}

// A new form's draft from the newest save with its fingerprint, which the
// type pre-fills by whether that save holds answers.
function prefillDraft<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  form: Form,
  saved: SavedAgentForm | null,
): Body | null {
  if (saved === null) {
    return null;
  }
  const holdsAnswers =
    saved.outcome === 'submitted' || saved.outcome === 'cancelled';
  return type.prefill(
    form,
    savedBodyRead(type, form, saved.body),
    holdsAnswers,
  );
}

// The payload context of the form `formId`, with `finishedWaiting` other
// finished forms waiting for a collect.
function payloadContext(
  formId: string,
  finishedWaiting = 0,
  cancelledBy: AgentFormCanceller | null = null,
): AgentFormPayloadContext {
  return cancelledBy === null
    ? { formId, finishedWaiting }
    : { formId, finishedWaiting, cancelledBy };
}

function noReworkPayloadError<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
): Error {
  return new Error(
    `The ${type.noun} type has no reworkPayload, so its forms cannot be sent back.`,
  );
}

// The type's payload for a form a reviewer sent back with `rework`. Throws
// when the type has no `reworkPayload`, as for a saved `rework` file of a type
// whose forms are never sent back.
function reworkPayloadOf<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  form: Form,
  rework: unknown,
  context: AgentFormPayloadContext,
): Payload {
  const { reworkPayload } = type;
  if (reworkPayload === undefined) {
    throw noReworkPayloadError(type);
  }
  return reworkPayload(form, rework, context);
}

function finishedPayload<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  finished: FinishedForm<Form, Body>,
  finishedWaiting = 0,
): Payload {
  const context = payloadContext(
    finished.formId,
    finishedWaiting,
    finished.cancelledBy,
  );
  if (finished.outcome === 'rework') {
    return reworkPayloadOf(type, finished.form, finished.rework, context);
  }
  return type.payload(
    finished.form,
    finished.outcome,
    finished.body,
    finished.messagePosted,
    finished.answeredBy,
    context,
  );
}

// `last` holds submitted answers the user or the reviewer gave to the form
// `formFingerprint` names, which a re-send of that form gets back.
function isSubmittedAnswersOf<Form, Body>(
  last: FinishedForm<Form, Body>,
  formFingerprint: string,
): boolean {
  return (
    last.fingerprint === formFingerprint &&
    last.outcome === 'submitted' &&
    !last.autoAnswered
  );
}

// The last finished form's answers again, framed as its first return framed
// them: auto-answered, handed back, or plain.
function lastFinishedPayload<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  last: FinishedForm<Form, Body>,
): Payload {
  const { autoAnswer } = session;
  if (last.autoAnswered && autoAnswer !== null) {
    return autoAnswer.payload(
      last.form,
      last.body,
      payloadContext(last.formId),
    );
  }
  return last.handedBack
    ? handedBackFinishedPayload(session.type, last)
    : finishedPayload(session.type, last);
}

function handedBackFinishedPayload<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  finished: FinishedForm<Form, Body>,
): Payload {
  const context = payloadContext(finished.formId, 0, finished.cancelledBy);
  if (finished.outcome === 'rework') {
    return reworkPayloadOf(type, finished.form, finished.rework, context);
  }
  return type.handedBackPayload(
    finished.form,
    finished.outcome,
    finished.body,
    finished.messagePosted,
    finished.answeredBy,
    context,
  );
}

function unreadableFormError<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  record: SavedAgentForm,
  causeText: string,
): Error {
  const { noun, openTool } = type;
  const heading = type.savedHeading(record.args);
  const named =
    heading === null ? `A saved ${noun}` : `The saved ${noun} '${heading}'`;
  const state = isFinished(record)
    ? 'was finished but never returned'
    : 'was left open with no answer';
  return new Error(
    `${named} (file ${record.id}.json) ${state}, and ` +
      `its answers cannot be read: it was saved in a shape this app no longer ` +
      `accepts (${causeText}). Its file is left as it was. Tell the user ` +
      `its answers were not returned. Later calls in this session pass over ` +
      `it, so send your ${noun} again with ${openTool}.`,
  );
}

// A saved form the current parser rejects stays unreturned on disk and is
// reported to the first call that meets it in this session; later calls pass
// over it, so it never blocks the session's forms.
function formFromRecord<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  record: SavedAgentForm,
): Form {
  try {
    return session.type.parse(record.args);
  } catch (error) {
    const text = session.type.argsErrorText(error);
    if (text !== null) {
      session.reportedUnreadable.add(record.id);
      throw unreadableFormError(session.type, record, text);
    }
    throw error;
  }
}

// The form a saved file shows: its args as the type shows them given its
// fields, with the settles its saved review holds applied again, then as the
// reviewer last returned it; without either when the type's hook for it
// throws. Throws as formFromRecord does.
function savedShownForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  record: SavedAgentForm,
): Form {
  const form = shownFormOf(
    session,
    formFromRecord(session, record),
    record.fields,
  );
  const settled = savedSettledForm(session, record, form);
  // A return's callouts name items of the settled form, so a form whose
  // settles failed shows whole rather than with the wrong items.
  return settled === null ? form : savedReturnedForm(session, record, settled);
}

// `form` with the settles the saved review of `record` holds applied again;
// `form` itself when it holds none, and null when the type's `settledForm`
// throws.
function savedSettledForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  record: SavedAgentForm,
  form: Form,
): Form | null {
  const { settledForm } = session.type;
  const items = record.review?.items ?? [];
  const holdsSettle = items.some((item) => item.settle !== undefined);
  if (settledForm === undefined || !holdsSettle) {
    return form;
  }
  return hookOrFallback<Form, Body, Payload, Form | null>(
    session,
    'settledForm',
    () => settledForm(form, items),
    null,
  );
}

// `form` as the reviewer last returned it, from the newest `sent_back` entry
// of `record`; `form` itself when it was never returned or the type's
// `returnedForm` throws.
function savedReturnedForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  record: SavedAgentForm,
  form: Form,
): Form {
  const { returnedForm } = session.type;
  const last = record.sent_back.at(-1);
  if (returnedForm === undefined || last === undefined) {
    return form;
  }
  return hookOrFallback(
    session,
    'returnedForm',
    () => returnedForm(form, last.body, last.callouts),
    form,
  );
}

// A saved body, as the saved file holds it, read for `form` as the user sees
// it.
function savedBodyRead<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  form: Form,
  raw: unknown,
): Body {
  return type.shownBody?.(form, raw) ?? type.readBody(form, raw);
}

// A finished form's saved body, read for `form` as the agent is answered with
// it.
function finishedBodyRead<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  form: Form,
  raw: unknown,
): Body {
  return type.finishedBody?.(form, raw) ?? savedBodyRead(type, form, raw);
}

// `body`, given for `form`, as the saved file holds it.
function bodyToSave<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  form: Form,
  body: Body,
): unknown {
  return type.savedBody?.(form, body) ?? body;
}

function closeInWindow<Form, Body>(
  open: OpenForm<Form, Body>,
  presenter: AgentFormPresenter<Form, Body>,
): void {
  open.closed = true;
  presenter.close(open.record.id);
}

function wakeWaiters<Form, Body>(open: OpenForm<Form, Body>): void {
  for (const wake of open.waiters) {
    wake();
  }
}

// The form that opened first of those still open; null when none is.
function oldestOpenForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): OpenForm<Form, Body> | null {
  return session.openForms.values().next().value ?? null;
}

// The open form with `formFingerprint`; null when none is open.
function openFormWithFingerprint<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  formFingerprint: string,
): OpenForm<Form, Body> | null {
  for (const open of session.openForms.values()) {
    if (open.record.fingerprint === formFingerprint) {
      return open;
    }
  }
  return null;
}

// Whether a form a hand-back takes before a replay is open: any open form but
// an unfinished one a call that returned at once opened, which the agent sent
// to stay open. A finished one is handed back like any other.
function holdsFormAheadOfReplay<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): boolean {
  for (const open of session.openForms.values()) {
    if (!open.atOnce || open.end !== null) {
      return true;
    }
  }
  return false;
}

function holdsOpenForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
): boolean {
  return session.openForms.get(open.record.id) === open;
}

// The open form's answers reach a tool reply: keep them for replay and mark
// the file returned.
function settle<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  end: FormFinish<Body>,
): FinishedForm<Form, Body> {
  const finished: FinishedForm<Form, Body> = {
    formId: open.record.id,
    form: open.form,
    outcome: end.kind,
    body: end.body,
    messagePosted: end.messagePosted,
    answeredBy: end.answeredBy,
    rework: end.rework,
    cancelledBy: end.cancelledBy,
    fingerprint: open.record.fingerprint,
    handedBack: false,
    autoAnswered: false,
  };
  session.lastFinished = finished;
  session.openForms.delete(open.record.id);
  session.store.markReturned(open.record);
  return finished;
}

function sessionEndedUnansweredError<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
): Error {
  return new Error(
    `The session ended before the ${type.noun} was answered, and it has closed. ` +
      `Send it again with ${type.openTool}: the answers saved so far fill in.`,
  );
}

// The open form's answers once it finished, else its answers so far as
// `unfinished`. A session that ended took its unfinished form out of the
// window, so a call it woke has no draft to report.
function openFormPayload<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  unfinished: 'draft' | 'open' = 'draft',
): Payload {
  const end = open.end;
  const context = payloadContext(open.record.id, 0, end?.cancelledBy ?? null);
  if (end === null) {
    if (session.ended) {
      throw sessionEndedUnansweredError(session.type);
    }
    return session.type.payload(
      open.form,
      unfinished,
      open.latestBody,
      false,
      'user',
      context,
    );
  }
  if (holdsOpenForm(session, open)) {
    settle(session, open, end);
  }
  if (end.kind === 'rework') {
    return reworkPayloadOf(session.type, open.form, end.rework, context);
  }
  return session.type.payload(
    open.form,
    end.kind,
    end.body,
    end.messagePosted,
    end.answeredBy,
    context,
  );
}

// Whether the session's calls never wait: its wake can bring it the answers.
function returnsAtOnce<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): boolean {
  return session.wake.canWake(session.sessionId);
}

function waitForEndOrDeadline<Form, Body>(
  timers: Timers,
  open: OpenForm<Form, Body>,
  seconds: number,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    const wake = () => {
      timers.clear(timer);
      signal.removeEventListener('abort', wake);
      open.waiters.delete(wake);
      resolve();
    };
    const timer = timers.set(wake, seconds * 1000);
    signal.addEventListener('abort', wake);
    open.waiters.add(wake);
  });
}

// No call is left to collect the form's answers: it leaves the window as on
// a disconnect, its file still open, so a re-send opens it pre-filled. A form
// the user already finished stays for the next call to collect, and so does a
// form opened at once, which the agent sent to stay open.
function abandonForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
): void {
  const isUnfinishedOpenForm =
    holdsOpenForm(session, open) && open.end === null;
  if (isUnfinishedOpenForm && !open.atOnce) {
    closeForm(session, open);
  }
}

// A call stops waiting on the open form: the host cancelling the last one
// abandons the form, so the session's next form shows. After a detach the
// form stays, since the quit, not the host, ended the call.
function releaseCaller<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  host: AbortSignal,
): void {
  open.callers -= 1;
  const hostLeftTheForm =
    host.aborted && open.callers === 0 && !session.detach.detached;
  if (hostLeftTheForm) {
    abandonForm(session, open);
  }
}

// A deadline running out is a draft, never a failure: the form stays open
// for the collect tool. The session ending with no answer rejects the call.
// `signal` wakes the wait early; `host` is the caller's own signal, which a
// queued call's deadline leaves alone.
async function presentOpen<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  seconds: number,
  signal: AbortSignal,
  host: AbortSignal = signal,
): Promise<Payload> {
  const mustWait =
    open.end === null && !open.closed && seconds > 0 && !signal.aborted;
  if (!mustWait) {
    return openFormPayload(session, open);
  }
  open.callers += 1;
  await waitForEndOrDeadline(session.timers, open, seconds, signal);
  try {
    return openFormPayload(session, open);
  } finally {
    releaseCaller(session, open, host);
  }
}

// The finished saved form as the session returns it. Throws when it no
// longer parses.
function finishedFromRecord<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  record: FinishedSavedAgentForm,
): FinishedForm<Form, Body> {
  const form = savedShownForm(session, record);
  return {
    formId: record.id,
    form,
    outcome: record.outcome,
    body: finishedBodyRead(session.type, form, record.body),
    messagePosted: record.message_posted,
    answeredBy: record.answered_by,
    rework: record.rework,
    cancelledBy: record.cancelled_by,
    fingerprint: record.fingerprint,
    handedBack: false,
    autoAnswered: record.auto_answered,
  };
}

// The finished saved form no reply has carried, now returned: marked returned
// and kept as the last finished form. Throws when it no longer parses.
function returnFinishedRecord<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  record: FinishedSavedAgentForm,
): FinishedForm<Form, Body> {
  const finished = finishedFromRecord(session, record);
  session.store.markReturned(record);
  session.lastFinished = finished;
  return finished;
}

// The finished form in the session's open forms that finished first; null
// when none is.
function firstFinishedOpenForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): OpenForm<Form, Body> | null {
  let first: OpenForm<Form, Body> | null = null;
  for (const open of session.openForms.values()) {
    const finishedEarlier =
      first === null || finishedAt(open.record) < finishedAt(first.record);
    if (open.end !== null && finishedEarlier) {
      first = open;
    }
  }
  return first;
}

// A finished form whose answers no tool reply has carried, for an open call
// to hand back: the open form the user finished first after its last reply,
// else the newest such file this session left on disk before an app restart,
// passing over the files already reported unreadable. A form opened at once
// is one too: its wake may never have reached the agent. Throws when that
// file no longer parses.
function takeUnreturnedFinished<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): FinishedForm<Form, Body> | null {
  const open = firstFinishedOpenForm(session);
  if (open !== null && open.end !== null) {
    return settle(session, open, open.end);
  }
  const record = session.store
    .unreturnedFinished(
      formOwnerOf(session),
      session.reportedUnreadable,
      pastIdClaimsOf(session.liveSessions),
    )
    .at(-1);
  return record === undefined ? null : returnFinishedRecord(session, record);
}

// Takes `open` out of the window and the session's open forms, and wakes the
// calls waiting on it; its file and the last finished form stay as they are.
function closeForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
): void {
  if (!open.closed) {
    closeInWindow(open, session.presenter);
  }
  session.openForms.delete(open.record.id);
  wakeWaiters(open);
}

function closeOpenForms<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): void {
  for (const open of session.openForms.values()) {
    closeForm(session, open);
  }
}

function wereFormsCarried<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): boolean {
  const { formsHostId, info } = session;
  return (
    formsHostId !== null && (info.pastSessionIds ?? []).includes(formsHostId)
  );
}

// After the host moves the session to a new id, as `/clear` does, the forms
// made under the old id leave it as on a disconnect: an unfinished one leaves
// the window with its file open, a finished one stays unreturned on disk. A
// move that keeps the old id among the session's past ids keeps its forms.
function leaveFormsOfPastHost<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): void {
  const hostId = session.info.sessionId;
  if (session.formsHostId === hostId) {
    return;
  }
  const isCarried = wereFormsCarried(session);
  session.formsHostId = hostId;
  if (isCarried) {
    return;
  }
  session.lastFinished = null;
  closeOpenForms(session);
}

// The message that points the session at the collect tool for the open form
// the user finished while no call waited on it, naming its round id when the
// type takes round ids.
function formFinishedUnheardText<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  kind: AgentFormAnswerEndKind,
): string {
  const { noun, collectTool } = type;
  const heading = type.heading(open.form);
  const id = open.record.id;
  return type.takesRoundIds
    ? `The user ${kind} the ${noun} "${heading}" (round_id ${id}) in the forms app. Call ${collectTool} with round_id "${id}" for its answers.`
    : `The user ${kind} the ${noun} "${heading}" in the forms app. Call ${collectTool} for its answers.`;
}

// The same pointer for a form the reviewer answered.
function formAnsweredUnheardText<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
): string {
  const { noun, collectTool } = type;
  const heading = type.heading(open.form);
  const id = open.record.id;
  return type.takesRoundIds
    ? `Your ${noun} "${heading}" (round_id ${id}) was answered in the forms app. Call ${collectTool} with round_id "${id}" for its answers.`
    : `Your ${noun} "${heading}" was answered in the forms app. Call ${collectTool} for its answers.`;
}

// The same pointer for a form the reviewer sent back.
function formSentBackUnheardText<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
): string {
  const { noun, collectTool } = type;
  const heading = type.heading(open.form);
  const id = open.record.id;
  return type.takesRoundIds
    ? `Your ${noun} "${heading}" (round_id ${id}) was sent back unanswered by its reviewer. Call ${collectTool} with round_id "${id}" for what to fix.`
    : `Your ${noun} "${heading}" was sent back unanswered by its reviewer. Call ${collectTool} for what to fix.`;
}

// The same pointer for a form a `cancelForm` command ended, naming who ran it
// and why, so the agent does not read it as the user's cancel.
function formCancelledUnheardText<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  cancelledBy: AgentFormCanceller,
): string {
  const { noun, collectTool } = type;
  const heading = type.heading(open.form);
  const id = open.record.id;
  const who = cancellerText(cancelledBy);
  const { reason } = cancelledBy;
  return type.takesRoundIds
    ? `${who} cancelled your ${noun} "${heading}" (round_id ${id}): ${reason} Call ${collectTool} with round_id "${id}" for the answers saved so far.`
    : `${who} cancelled your ${noun} "${heading}": ${reason} Call ${collectTool} for the answers saved so far.`;
}

// The pointer the wake for the open form's `end` sends.
function wakeLineOf<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  end: FormFinish<Body>,
  endedBy: FormEndedBy,
): string {
  if (end.cancelledBy !== null) {
    return formCancelledUnheardText(type, open, end.cancelledBy);
  }
  if (end.kind === 'rework') {
    return formSentBackUnheardText(type, open);
  }
  if (endedBy === 'reviewer') {
    return formAnsweredUnheardText(type, open);
  }
  return formFinishedUnheardText(type, open, end.kind);
}

// The type's message for the user's submit of the open form, or null for a
// cancel, a closing session's cancel, the reviewer's finish or send-back, a
// submit the type sends nothing for, or a `submitMessage` that throws, logged.
// Its context's saved forms leave the open form's own file out.
function submitMessageOf<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  kind: AgentFormEndKind,
  body: Body,
  endedBy: FormEndedBy,
): string | null {
  const { submitMessage } = session.type;
  const isUserSubmit = endedBy === 'user' && kind === 'submitted';
  if (submitMessage === undefined || !isUserSubmit) {
    return null;
  }
  const submitContext = (): AgentFormSubmitContext => ({
    sessionId: session.sessionId,
    owner: session.info,
    saved: session.store
      .all()
      .filter((record) => record.id !== open.record.id)
      .map(savedFormJson),
    owns: (file) => sessionOwnsFile(session, file),
  });
  return hookOrFallback(
    session,
    'submitMessage',
    () => submitMessage(open.form, body, submitContext()),
    null,
  );
}

function submitApprovalsOf<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  body: Body,
): readonly AgentFormPostedApproval[] {
  const { submitApprovals } = session.type;
  if (submitApprovals === undefined) {
    return [];
  }
  return hookOrFallback<
    Form,
    Body,
    Payload,
    readonly AgentFormPostedApproval[]
  >(
    session,
    'submitApprovals',
    () =>
      submitApprovals(open.form, body).map((approval) => ({
        ...approval,
        roundId: open.record.id,
      })),
    [],
  );
}

// Merges into the open form's file the fields the type's `submitMessageSent`
// gives once its submit message was sent or given up on; saves nothing when
// the type has no such hook, it gives null, or it throws, logged.
function saveSubmitMessageFields<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  body: Body,
  isQueued: boolean,
): void {
  const { submitMessageSent } = session.type;
  const { clock } = session;
  if (submitMessageSent === undefined || clock === null) {
    return;
  }
  const fields = hookOrFallback(
    session,
    'submitMessageSent',
    () => submitMessageSent(open.form, body, isQueued, clock.now() / 1000),
    null,
  );
  if (fields !== null) {
    session.store.saveFields(open.record, fields);
  }
}

// Measured from write to `queued` in well under a second
// (claude-stream.md § Message lifecycle); past this the answers go without it.
export const MESSAGE_QUEUE_TIMEOUT_MS = 3000;

// `send`'s result, or false at the timeout; a later one goes to `onLateResult`.
function sendAheadOfAnswers<Form, Body, Payload>(
  send: (sessionId: string, text: string) => Promise<boolean>,
  session: SessionContext<Form, Body, Payload>,
  message: string,
  onLateResult: (isQueued: boolean) => void,
): Promise<boolean> {
  return new Promise((resolve) => {
    let isTimedOut = false;
    const timer = session.timers.set(() => {
      isTimedOut = true;
      resolve(false);
    }, MESSAGE_QUEUE_TIMEOUT_MS);
    void send(session.sessionId, message).then((isQueued) => {
      if (isTimedOut) {
        onLateResult(isQueued);
        return;
      }
      session.timers.clear(timer);
      resolve(isQueued);
    });
  });
}

// Holds every call's return until `sending` settles, unless a later submit's
// send has replaced it.
function holdAnswersUntil<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  sending: Promise<void>,
): void {
  const held = sending.then(() => {
    if (session.answersHeld === held) {
      session.answersHeld = null;
    }
  });
  session.answersHeld = held;
}

function markSubmitMessagePosted<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  end: FormFinish<Body>,
): void {
  end.messagePosted = true;
  session.store.markMessagePosted(open.record);
  const last = session.lastFinished;
  if (last !== null && last.formId === open.record.id) {
    last.messagePosted = true;
  }
}

// A send a turn takes in after the timeout still marks the message posted.
function sendSubmitMessage<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  end: FormFinish<Body>,
  send: (sessionId: string, text: string) => Promise<boolean>,
  text: string,
): Promise<void> {
  const onLateResult = (isPosted: boolean) => {
    if (isPosted) {
      markSubmitMessagePosted(session, open, end);
      saveSubmitMessageFields(session, open, end.body, true);
    }
  };
  return sendAheadOfAnswers(send, session, text, onLateResult).then(
    (isPosted) => {
      if (isPosted) {
        markSubmitMessagePosted(session, open, end);
      }
      saveSubmitMessageFields(session, open, end.body, isPosted);
    },
  );
}

// The wake for a form no call will return, with the type's submit `message`
// after it; only a wake with a message holds every call's return. A wake no
// turn took in leaves the form unreturned, so the session's next open hands
// it back and its next collect returns it.
function wakeForFinishedForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  end: FormFinish<Body>,
  endedBy: FormEndedBy,
  message: string | null,
  approvals: readonly AgentFormPostedApproval[],
): void {
  const wakeLine = appNoteBlock(
    session.type.plugin,
    wakeLineOf(session.type, open, end, endedBy),
  );
  if (message === null) {
    void session.wake.formFinishedUnheard(session.sessionId, wakeLine);
    return;
  }
  const sendWake = (sessionId: string, text: string) =>
    session.wake.formFinishedUnheard(sessionId, text, approvals);
  holdAnswersUntil(
    session,
    sendSubmitMessage(session, open, end, sendWake, `${wakeLine}\n${message}`),
  );
}

// The user's submit or cancel, the reviewer's submit or send-back, or a cancel
// for the closing session: the form ends with `body`, and with `rework` on a
// send-back, leaves the window and wakes its waiting calls. A form the user or
// the reviewer finished that no call will return, made under the session's
// current host id or one of its past ids, wakes the session; the closing
// session's cancel wakes none.
// A call queued for another form keeps the wake of any form, one opened at once
// included: that call hands it back, unless its deadline passes or its host
// cancels it first. With a call waiting, the type's submit
// message is sent into the session's running turn first, and the waiting calls
// wake, and every call returns, only once the agent queued it or the send gave
// up; the answers say which, and the type's `submitMessageSent` fields are
// merged into the file before the calls wake. With no call waiting the message
// rides the wake instead. The store logs a failed finish write rather than
// throwing, so the answers still reach the waiting calls. The type's
// `fieldsAfterSave` updates the file's fields first.
function endForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  kind: AgentFormEndKind,
  body: Body,
  endedBy: FormEndedBy,
  rework: unknown = null,
  cancelledBy: AgentFormCanceller | null = null,
): void {
  const answeredBy: AgentFormAnsweredBy =
    endedBy === 'reviewer' ? 'reviewer' : 'user';
  const end: FormFinish<Body> = {
    kind,
    body,
    messagePosted: false,
    answeredBy,
    rework,
    cancelledBy,
  };
  open.end = end;
  open.latestBody = body;
  updateFieldsForSave(session, open, body);
  session.store.finish(
    open.record,
    kind,
    bodyToSave(session.type, open.form, body),
    answeredBy,
    rework,
    cancelledBy,
  );
  closeInWindow(open, session.presenter);
  const noCallWaits = open.callers === 0 && session.askTurn === null;
  const isMadeUnderHeldHost =
    session.formsHostId === session.info.sessionId || wereFormsCarried(session);
  const wakesSession =
    noCallWaits && isMadeUnderHeldHost && endedBy !== 'sessionClose';
  const message =
    noCallWaits && !wakesSession
      ? null
      : submitMessageOf(session, open, kind, body, endedBy);
  const approvals =
    message === null ? [] : submitApprovalsOf(session, open, body);
  if (!noCallWaits && message !== null) {
    const sendIntoTurn = (sessionId: string, text: string) =>
      session.wake.sendBeforeAnswers(sessionId, text, approvals);
    holdAnswersUntil(
      session,
      sendSubmitMessage(session, open, end, sendIntoTurn, message).then(() => {
        wakeWaiters(open);
      }),
    );
  } else {
    wakeWaiters(open);
  }
  if (wakesSession) {
    wakeForFinishedForm(session, open, end, endedBy, message, approvals);
  }
}

function formListener<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
): AgentFormListener<Body> {
  return {
    draft: (body) => {
      if (open.end !== null || open.closed) {
        return Promise.resolve();
      }
      open.latestBody = session.type.readBody(open.form, body);
      updateFieldsForSave(session, open, open.latestBody);
      // Rejects when the disk write fails, so the page shows the draft
      // unsaved; the reply still carries it.
      return session.store.saveBody(
        open.record,
        bodyToSave(session.type, open.form, open.latestBody),
      );
    },
    finish: (end) => {
      if (open.end !== null || open.closed) {
        return;
      }
      const body = session.type.readBody(open.form, end.body);
      const waitsIn = submitWaitsIn(session, open, end.kind);
      if (waitsIn === null) {
        endForm(session, open, end.kind, body, 'user');
      } else {
        holdSubmit(session, open, waitsIn, body);
      }
    },
    cancel: () => {
      if (open.end !== null || open.closed) {
        return;
      }
      endForm(session, open, 'cancelled', open.latestBody, 'sessionClose');
    },
  };
}

// The label the owner's own popup gives `form`.
function ownLabel<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  form: Form,
): string {
  return formLabel(session.info.projectDir, session.type.heading(form));
}

// The route the session's routing gives `form` now; null without routing.
function routeOf<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  form: Form,
): AgentFormRoute | null {
  return session.routing?.routeOf(session.sessionId, form) ?? null;
}

// The session whose popup shows a form, and the label it shows it under.
interface FormPlace {
  presentIn: string;
  label: string;
}

// Where `form` shows under `route`, its hold aside: the route's session and
// label, or with no route the owner's own popup.
function placeOf<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  form: Form,
  route: AgentFormRoute | null,
): FormPlace {
  return route === null
    ? { presentIn: session.sessionId, label: ownLabel(session, form) }
    : { presentIn: route.presentIn, label: route.label };
}

function heldFormOf<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
): HeldAgentForm<Form> {
  return {
    formId: open.record.id,
    ownerSessionId: session.sessionId,
    form: open.form,
    pagePictures: open.record.page_pictures,
  };
}

function lastSubmittedOf<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
): Body | null {
  const saved = session.store.lastSubmittedBefore(open.record);
  return hookOrFallback(
    session,
    'prefill',
    () => prefillDraft(session.type, open.form, saved),
    null,
  );
}

// Shows the open form in `place` with `draft`, and marks its file shown; it is
// no longer held.
function showIn<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  place: FormPlace,
  draft: Body | null,
): void {
  open.shownIn = place.presentIn;
  open.heldFor = null;
  const lastSubmitted = lastSubmittedOf(session, open);
  session.presenter.show(
    {
      formId: open.record.id,
      sessionId: place.presentIn,
      ownerSessionId: session.sessionId,
      label: place.label,
      ownerLabel: ownLabel(session, open.form),
      form: withPageCopies(open.form, open.record.pages),
      draft,
      ...(lastSubmitted === null ? {} : { lastSubmitted }),
    },
    formListener(session, open),
  );
  session.store.markShown(open.record);
}

function heldAnswersOf<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  held: HeldSubmit<Body>,
): HeldAgentAnswers<Form, Body> {
  return {
    ...heldFormOf(session, open),
    body: held.body,
    answeredAt: held.at,
  };
}

// The session where the user's `kind` end of the shown form waits for review
// under its route now; null when the end finishes the form. A cancel never
// waits.
function submitWaitsIn<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  kind: AgentFormEndKind,
): string | null {
  if (kind !== 'submitted' || open.shownIn === null) {
    return null;
  }
  const route = routeOf(session, open.form);
  const holdsAnswersWhereShown =
    route !== null && route.holdAnswers && route.presentIn === open.shownIn;
  return holdsAnswersWhereShown ? open.shownIn : null;
}

// Holds the user's submit of the shown form for `presentIn` to review: the
// form stays open with `body` as its answers, saved, and leaves the window.
// The routing hears of it after the close, which drops a presenter wrapper's
// record of the form.
function holdSubmit<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  presentIn: string,
  body: Body,
): void {
  open.latestBody = body;
  open.shownIn = null;
  // Answers never released (an app quit, or the session ending, while they are
  // held) would otherwise be lost with no trace.
  const saved = bodyToSave(session.type, open.form, body);
  void session.store.holdAnswers(open.record, saved).catch((error: unknown) => {
    session.log(
      `${session.type.noun} held answers not saved: ${errorText(error)}`,
    );
  });
  const held = { presentIn, body, at: open.record.answers_held_at };
  open.heldSubmit = held;
  session.presenter.close(open.record.id);
  session.routing?.answersHeld(heldAnswersOf(session, open, held));
}

// Ends the form submitted with the held answers, as the user's submit would.
function releaseSubmit<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  held: HeldSubmit<Body>,
  trail?: AgentFormReleaseTrail,
): void {
  open.heldSubmit = null;
  endForm(session, open, 'submitted', held.body, 'user');
  if (trail !== undefined && session.clock !== null) {
    session.store.saveFields(open.record, {
      released: {
        at: session.clock.now() / 1000,
        answered_at: held.at,
        reviewer: trail.reviewer,
        calls: trail.calls,
      },
    });
  }
}

// Holds the open form for `presentIn` and tells the routing.
function holdFor<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  presentIn: string,
): void {
  open.shownIn = null;
  open.heldFor = presentIn;
  session.routing?.held(heldFormOf(session, open));
}

// The answers a saved file says a review holds, read back: held again for the
// session its route holds answers in, the routing told as at the submit, or
// released at once with no such route, as followRoute releases them.
function reholdSubmit<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  route: AgentFormRoute | null,
  at: number,
): void {
  const isStillHeld = route !== null && route.holdAnswers;
  const held = {
    presentIn: isStillHeld ? route.presentIn : session.sessionId,
    body: open.latestBody,
    at,
  };
  open.heldSubmit = held;
  if (isStillHeld) {
    session.routing?.answersHeld(heldAnswersOf(session, open, held));
  } else {
    releaseSubmit(session, open, held);
  }
}

// Adds the form of `record` to the session's open forms with `draft`, then
// holds it when its route holds and it is not past its review already, or
// else shows it where its route says. A record whose submitted answers a
// review held is neither: its submit is held again or released.
function openForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  form: Form,
  record: SavedAgentForm,
  draft: Body | null,
): OpenForm<Form, Body> {
  const open: OpenForm<Form, Body> = {
    form,
    record,
    latestBody: draft ?? session.type.readBody(form, {}),
    openedDraft: draft,
    shownIn: null,
    heldFor: null,
    heldSubmit: null,
    end: null,
    closed: false,
    waiters: new Set(),
    callers: 0,
    atOnce: record.at_once,
  };
  session.shownIds.add(record.id);
  session.openForms.set(record.id, open);
  const route = routeOf(session, form);
  // Only a pass leaves a review on a form still open, and only a form the
  // user answered has a return: either, like a form the user already saw
  // unreviewed, is past its review before the user.
  const isPassedEarlier =
    record.review !== null ||
    record.sent_back.length > 0 ||
    record.shown_to_user;
  if (record.answers_held_at !== null) {
    reholdSubmit(session, open, route, record.answers_held_at);
  } else if (route !== null && route.hold && !isPassedEarlier) {
    holdFor(session, open, route.presentIn);
  } else {
    showIn(session, open, placeOf(session, form, route), draft);
  }
  return open;
}

// Moves the unfinished open form to where its route says now. A held form
// stays held under a holding route, told to the routing again when that route
// holds it for another session, and shows otherwise, with the draft it opened
// with. A shown form moves only when its session changes, with its latest
// answers, and never goes back to held. A held submit stays held while its
// route holds answers in the same session, and is released otherwise; it
// never shows from there.
function followRoute<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
): void {
  const route = routeOf(session, open.form);
  const { heldSubmit } = open;
  if (heldSubmit !== null) {
    const stillHeld =
      route !== null &&
      route.holdAnswers &&
      route.presentIn === heldSubmit.presentIn;
    if (!stillHeld) {
      releaseSubmit(session, open, heldSubmit);
    }
    return;
  }
  const { heldFor } = open;
  if (heldFor !== null) {
    if (route === null || !route.hold) {
      showIn(
        session,
        open,
        placeOf(session, open.form, route),
        open.openedDraft,
      );
    } else if (route.presentIn !== heldFor) {
      holdFor(session, open, route.presentIn);
    }
    return;
  }
  const place = placeOf(session, open.form, route);
  if (place.presentIn !== open.shownIn) {
    session.presenter.close(open.record.id);
    showIn(session, open, place, open.latestBody);
  }
}

// Saves and shows a new form: its draft pre-filled from the newest save with
// its fingerprint, read as the form this owner's newest copy showed, and its
// file's fields from the type's `openFields`, which only this path runs. The
// window and every payload get the form as those fields show it. `atOnce`:
// a call that returns at once opens it.
function openNewForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  form: Form,
  formFingerprint: string,
  sent: SentForm,
  toolUseId: string | null,
  atOnce: boolean,
): OpenForm<Form, Body> {
  const { store } = session;
  const owner = formOwnerOf(session);
  const claims = pastIdClaimsOf(session.liveSessions);
  const resent =
    store.newestOwnedFor(owner, formFingerprint, claims)?.fields ?? null;
  const resentForm =
    resent === null ? form : shownFormOf(session, form, resent);
  const newest = store.newestFor(formFingerprint);
  const draft = prefillDraft(session.type, resentForm, newest);
  const fields = openFieldsOf(session, form, resent, draft);
  const record = store.create(
    owner,
    formFingerprint,
    sent.args,
    draft,
    toolUseId,
    fields,
    atOnce,
    sent.kept,
  );
  return openForm(session, shownFormOf(session, form, fields), record, draft);
}

function isOpenInLiveSession<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  formId: string,
): boolean {
  return [...session.liveSessions].some((live) => live.openForms.has(formId));
}

// The session's saved forms an earlier connection left with no answer, open
// again oldest first with their saved answers, shown or held as openForm
// says. A form sent again since reopens only as its newer copy, and only a
// file no live session holds and whose fingerprint no open form has reopens;
// with `only`, a file with that fingerprint alone.
// A file that fails to reopen, as one that no longer parses does, is passed to
// `onFailure`; if that throws, the forms before it stay open.
function reopenFormsLeftOpen<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  onFailure: (record: SavedAgentForm, error: unknown) => void,
  only: string | null = null,
): OpenForm<Form, Body>[] {
  const reopened: OpenForm<Form, Body>[] = [];
  const records = session.store.openOwned(
    formOwnerOf(session),
    pastIdClaimsOf(session.liveSessions),
  );
  for (const record of records) {
    const isLeftOpenEarlier =
      (only === null || record.fingerprint === only) &&
      !session.shownIds.has(record.id) &&
      !session.reportedUnreadable.has(record.id) &&
      !isOpenInLiveSession(session, record.id) &&
      openFormWithFingerprint(session, record.fingerprint) === null;
    if (!isLeftOpenEarlier) {
      continue;
    }
    try {
      const form = savedShownForm(session, record);
      reopened.push(
        openForm(
          session,
          form,
          record,
          savedBodyRead(session.type, form, record.body),
        ),
      );
    } catch (error) {
      session.shownIds.delete(record.id);
      session.openForms.delete(record.id);
      onFailure(record, error);
    }
  }
  return reopened;
}

function reopenOrReport<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): OpenForm<Form, Body>[] {
  const reopened = reopenFormsLeftOpen(session, (record, error) => {
    session.reportedUnreadable.add(record.id);
    throw error;
  });
  session.hasReopenFailure = false;
  return reopened;
}

// Reopens the forms left open for a session its wake can wake, with no call
// asking: a call that returned at once left none waiting to bring its form
// back. In any other session the relay sends its waiting call again. A session
// with no host id yet reopens nothing: a file its project folder holds with
// none is another conversation's. A file that fails is logged and left for a
// later collect to report. Never throws.
function reopenWithoutCall<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): void {
  const isGone = session.ended || session.detach.detached;
  if (isGone || session.info.sessionId === null) {
    return;
  }
  try {
    leaveFormsOfPastHost(session);
    if (!returnsAtOnce(session)) {
      return;
    }
    reopenOrLog(session);
  } catch (error) {
    noteReopenFailure(session, `saved ${session.type.noun}s`, error);
  }
}

function noteReopenFailure<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  subject: string,
  error: unknown,
): void {
  session.hasReopenFailure = true;
  session.log(`${subject} not reopened: ${errorText(error)}`);
}

function reopenOrLog<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  only: string | null = null,
): OpenForm<Form, Body>[] {
  return reopenFormsLeftOpen(
    session,
    (record, error) => {
      session.reportedUnreadable.delete(record.id);
      noteReopenFailure(
        session,
        `saved ${session.type.noun} ${record.id}`,
        error,
      );
    },
    only,
  );
}

// The draft a call returns when its form was never shown, so its answers are
// blank; it names the blocking form, when one is open, for the agent to point
// the user at.
function formNotShownPayload<Form, Body, Payload>(
  type: AgentFormType<Form, Body, Payload>,
  form: Form,
  blocking: Form | null,
): Payload {
  return type.notShownPayload(
    form,
    blocking === null ? null : type.heading(blocking),
  );
}

// Rejects a call whose caller is gone, so its form never opens in the window
// with no one to answer it.
function requireLiveCaller<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  signal: AbortSignal,
): void {
  const { openTool } = session.type;
  if (session.ended) {
    throw new Error(`The session ended before this ${openTool} ran.`);
  }
  if (signal.aborted) {
    throw new Error(`${openTool} was cancelled before it ran.`);
  }
}

// Rejects a queued call made under a host id the session has since left, so
// the old conversation's form never opens, or reads a form, under the new id.
function requireCallerHostId<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  callerHostId: string | null,
): void {
  if (session.info.sessionId !== callerHostId) {
    throw new Error(
      `The session moved to a new host id before this ${session.type.openTool} ran.`,
    );
  }
}

// The answers of a finished form no reply has carried, which win over the
// call's own form: as its answers when it is the call's form, or else handed
// back so the agent sends its form again. A form a reviewer sent back returns
// its rework plainly whatever form the call sends, never marked handed back:
// the agent sends its form again after any rework.
function unreturnedFinishedPayload<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  formFingerprint: string,
): Payload | null {
  const handed = takeUnreturnedFinished(session);
  if (handed === null) {
    return null;
  }
  const isCallsOwnForm = handed.fingerprint === formFingerprint;
  const isSentBack = handed.outcome === 'rework';
  if (isCallsOwnForm || isSentBack) {
    return finishedPayload(session.type, handed);
  }
  handed.handedBack = true;
  return handedBackFinishedPayload(session.type, handed);
}

// `signal` wakes the call's wait early; `host` is the caller's own signal,
// whose abort may abandon the form.
async function openParsedForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  form: Form,
  formFingerprint: string,
  sent: SentForm,
  toolUseId: string | null,
  signal: AbortSignal,
  host: AbortSignal = signal,
): Promise<Payload> {
  requireLiveCaller(session, signal);
  leaveFormsOfPastHost(session);
  const open = openFormWithFingerprint(session, formFingerprint);
  if (open !== null) {
    return presentOpen(
      session,
      open,
      sessionDeadlineSeconds(session),
      signal,
      host,
    );
  }
  const last = session.lastFinished;
  // A cancelled form the agent already received opens again, pre-filled, as
  // does an auto-answered one once the auto-answer is off.
  const replaysLast =
    !holdsFormAheadOfReplay(session) &&
    last !== null &&
    isSubmittedAnswersOf(last, formFingerprint);
  if (replaysLast) {
    return finishedPayload(session.type, last);
  }
  const unreturned = unreturnedFinishedPayload(session, formFingerprint);
  if (unreturned !== null) {
    return unreturned;
  }
  // An unfinished form is never replaced.
  const unfinished = otherUnfinishedForm(session, formFingerprint);
  if (unfinished !== null) {
    return formNotShownPayload(session.type, form, unfinished.form);
  }
  session.lastFinished = null;
  const opened = openNewForm(
    session,
    form,
    formFingerprint,
    sent,
    toolUseId,
    false,
  );
  return presentOpen(
    session,
    opened,
    sessionDeadlineSeconds(session),
    signal,
    host,
  );
}

// The oldest form the user is still answering that is not this call's own
// form.
function otherUnfinishedForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  formFingerprint: string,
): OpenForm<Form, Body> | null {
  for (const open of session.openForms.values()) {
    const blocks =
      open.end === null && open.record.fingerprint !== formFingerprint;
    if (blocks) {
      return open;
    }
  }
  return null;
}

function settledOrAborted(
  earlier: Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const wake = () => {
      signal.removeEventListener('abort', wake);
      resolve();
    };
    signal.addEventListener('abort', wake);
    void earlier.then(wake);
  });
}

// Waits for the earlier calls to return, then for every other form still open
// to finish: the user's submit or cancel, or the session ending.
async function waitForOtherFormToFinish<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  earlier: Promise<void>,
  formFingerprint: string,
  signal: AbortSignal,
): Promise<void> {
  await settledOrAborted(earlier, signal);
  let other = otherUnfinishedForm(session, formFingerprint);
  while (other !== null && !signal.aborted && !session.ended) {
    await waitForEndOrDeadline(
      session.timers,
      other,
      sessionDeadlineSeconds(session),
      signal,
    );
    other = otherUnfinishedForm(session, formFingerprint);
  }
}

// A queued call whose deadline passed before it ran: the open form's answers
// so far when one is its own, or else a not-shown draft naming the oldest
// unfinished open form, else the oldest open form. Neither waits again.
function queuedDeadlinePayload<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  form: Form,
  formFingerprint: string,
): Payload {
  leaveFormsOfPastHost(session);
  const own = openFormWithFingerprint(session, formFingerprint);
  if (own !== null) {
    return openFormPayload(session, own);
  }
  const blocking =
    otherUnfinishedForm(session, formFingerprint) ?? oldestOpenForm(session);
  return formNotShownPayload(session.type, form, blocking?.form ?? null);
}

// Opens this call's form only once every earlier call has returned and every
// other form the user is answering has finished. Its own deadline bounds the
// whole call: passing first returns without opening a form and leaves the
// open forms be. A re-send of the open form waits on that form while queued, so
// the host cancelling the call ahead of it leaves the form open.
async function openFormWhenFree<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  earlier: Promise<void>,
  form: Form,
  formFingerprint: string,
  sent: SentForm,
  toolUseId: string | null,
  callerHostId: string | null,
  signal: AbortSignal,
): Promise<Payload> {
  const deadline = new AbortController();
  const timer = session.timers.set(
    () => deadline.abort(),
    sessionDeadlineSeconds(session) * 1000,
  );
  const callSignal = AbortSignal.any([signal, deadline.signal]);
  const resentOpen = openFormWithFingerprint(session, formFingerprint);
  if (resentOpen !== null) {
    resentOpen.callers += 1;
  }
  try {
    await waitForOtherFormToFinish(
      session,
      earlier,
      formFingerprint,
      callSignal,
    );
    if (resentOpen !== null) {
      releaseCaller(session, resentOpen, signal);
    }
    requireCallerHostId(session, callerHostId);
    const deadlinePassed =
      deadline.signal.aborted && !signal.aborted && !session.ended;
    if (deadlinePassed) {
      return queuedDeadlinePayload(session, form, formFingerprint);
    }
    return await openParsedForm(
      session,
      form,
      formFingerprint,
      sent,
      toolUseId,
      callSignal,
      signal,
    );
  } finally {
    session.timers.clear(timer);
  }
}

// Runs a call at once only when no earlier call is pending and no other form
// is unfinished; any other call waits for both, so a new form never replaces
// a form the user has not submitted or cancelled. A call the type cannot
// parse rejects before anything is saved or shown.
async function openFormQueuedOrNow<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  earlier: Promise<void> | null,
  sent: SentForm,
  toolUseId: string | null,
  signal: AbortSignal,
): Promise<Payload> {
  const form = session.type.parse(sent.args);
  const formFingerprint = fingerprintOf(session.type, form, sent.kept.pages);
  const callerHostId = session.info.sessionId;
  leaveFormsOfPastHost(session);
  const runsNow =
    earlier === null && otherUnfinishedForm(session, formFingerprint) === null;
  if (runsNow) {
    return openParsedForm(
      session,
      form,
      formFingerprint,
      sent,
      toolUseId,
      signal,
    );
  }
  return openFormWhenFree(
    session,
    earlier ?? Promise.resolve(),
    form,
    formFingerprint,
    sent,
    toolUseId,
    callerHostId,
    signal,
  );
}

// Runs `end` and resolves once `asking` and `earlier` have both settled, in
// the same tick as the later of the two, so a caller awaiting `asking` sees
// its turn already over.
function endOnceBothSettle(
  earlier: Promise<void> | null,
  asking: Promise<unknown>,
  end: () => void,
): Promise<void> {
  return new Promise((resolve) => {
    let pending = earlier === null ? 1 : 2;
    const settleOne = () => {
      pending -= 1;
      if (pending === 0) {
        end();
        resolve();
      }
    };
    void asking.then(settleOne, settleOne);
    void earlier?.then(settleOne);
  });
}

// Each call's turn ends once it and every earlier call have returned, so at
// most one call is ever past its wait: a call that returns early, aborted or
// not shown, never frees a later call while an earlier one is pending.
function openFormInTurn<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  sent: SentForm,
  toolUseId: string | null,
  signal: AbortSignal,
): Promise<Payload> {
  const earlier = session.askTurn;
  const asking = openFormQueuedOrNow(session, earlier, sent, toolUseId, signal);
  const endTurn = () => {
    if (session.askTurn === turn) {
      session.askTurn = null;
    }
  };
  const turn = endOnceBothSettle(earlier, asking, endTurn);
  session.askTurn = turn;
  return asking;
}

// A collect's payload for the open form: in a session that returns at once,
// its answers once finished, else `open`; in any other, waiting on it up to
// the deadline.
function attachToOpenForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  open: OpenForm<Form, Body>,
  signal: AbortSignal,
): Promise<Payload> {
  if (returnsAtOnce(session)) {
    return Promise.resolve(openFormPayload(session, open, 'open'));
  }
  return presentOpen(session, open, sessionDeadlineSeconds(session), signal);
}

// The answers of the owner's saved finished form again, as its first return
// framed them: the auto-answer's payload for an auto-answered one.
function returnedAgainPayload<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  record: FinishedSavedAgentForm,
): Payload {
  const finished = finishedFromRecord(session, record);
  const { autoAnswer } = session;
  if (finished.autoAnswered && autoAnswer !== null) {
    return autoAnswer.payload(
      finished.form,
      finished.body,
      payloadContext(finished.formId),
    );
  }
  return finishedPayload(session.type, finished);
}

// The form `formId` names: one in the session's open forms, the last
// finished one, then the owner's saved file of that id, reopening a file left
// open that no live session holds, or attaching to the open form with its
// fingerprint when one is; no form for any other id.
async function collectFormById<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  formId: string,
  signal: AbortSignal,
): Promise<Payload> {
  const open = session.openForms.get(formId);
  if (open !== undefined) {
    return attachToOpenForm(session, open, signal);
  }
  const last = session.lastFinished;
  if (last?.formId === formId) {
    return lastFinishedPayload(session, last);
  }
  const record = session.store.ownedForm(
    formOwnerOf(session),
    formId,
    pastIdClaimsOf(session.liveSessions),
  );
  if (record === null) {
    return session.type.noFormPayload();
  }
  if (isFinished(record)) {
    return record.returned
      ? returnedAgainPayload(session, record)
      : finishedPayload(session.type, returnFinishedRecord(session, record));
  }
  const isLeftOpen =
    !session.reportedUnreadable.has(formId) &&
    !isOpenInLiveSession(session, formId);
  if (!isLeftOpen) {
    return session.type.noFormPayload();
  }
  // One form per fingerprint is open, as reopenFormsLeftOpen keeps it.
  const sameForm = openFormWithFingerprint(session, record.fingerprint);
  if (sameForm !== null) {
    return attachToOpenForm(session, sameForm, signal);
  }
  const form = savedShownForm(session, record);
  const reopened = openForm(
    session,
    form,
    record,
    savedBodyRead(session.type, form, record.body),
  );
  return attachToOpenForm(session, reopened, signal);
}

// The finished form that finished first and no reply has carried, in the
// session's open forms or on disk, now returned, counting the finished forms
// still waiting after it; null when none waits.
function returnFirstUnreturnedFinished<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): Payload | null {
  const unreturned = () =>
    session.store.unreturnedFinished(
      formOwnerOf(session),
      session.reportedUnreadable,
      pastIdClaimsOf(session.liveSessions),
    );
  const [first] = unreturned();
  if (first === undefined) {
    return null;
  }
  const open = session.openForms.get(first.id);
  const end = open?.end ?? null;
  const finished =
    open !== undefined && end !== null
      ? settle(session, open, end)
      : returnFinishedRecord(session, first);
  return finishedPayload(session.type, finished, unreturned().length);
}

// With no form named: the finished form that finished first and no reply
// carried, the forms the reopen with no call failed to bring back, the oldest
// open form, the last finished form again, then the forms an earlier
// connection left open, reopened; else no form. Rejects when one of those
// fails to reopen, once for each.
async function collectLastForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  signal: AbortSignal,
): Promise<Payload> {
  const finished = returnFirstUnreturnedFinished(session);
  if (finished !== null) {
    return finished;
  }
  if (session.hasReopenFailure) {
    reopenOrReport(session);
  }
  const open = oldestOpenForm(session);
  if (open !== null) {
    return attachToOpenForm(session, open, signal);
  }
  const last = session.lastFinished;
  if (last !== null) {
    return lastFinishedPayload(session, last);
  }
  const [firstReopened] = reopenOrReport(session);
  if (firstReopened === undefined) {
    return session.type.noFormPayload();
  }
  return attachToOpenForm(session, firstReopened, signal);
}

function collectForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  roundId: string | null,
  signal: AbortSignal,
): Promise<Payload> {
  leaveFormsOfPastHost(session);
  return roundId === null
    ? collectLastForm(session, signal)
    : collectFormById(session, roundId, signal);
}

// The checks a call outside the call queue runs first: its args parsed and
// fingerprinted, a live caller, and the host id the session's forms were made
// under; with its own form when that is open, or was left open for a session
// that can be woken and has not reopened yet, else null.
function startUnqueuedCall<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  sent: SentForm,
  signal: AbortSignal,
): { form: Form; formFingerprint: string; own: OpenForm<Form, Body> | null } {
  const form = session.type.parse(sent.args);
  const formFingerprint = fingerprintOf(session.type, form, sent.kept.pages);
  requireLiveCaller(session, signal);
  leaveFormsOfPastHost(session);
  const mayBeLeftOpen =
    session.info.sessionId !== null && returnsAtOnce(session);
  const own =
    openFormWithFingerprint(session, formFingerprint) ??
    (mayBeLeftOpen ? reopenOrLog(session, formFingerprint)[0] : undefined) ??
    null;
  return { form, formFingerprint, own };
}

// A call that returns at once, outside the call queue, after the checks
// every call runs: its own form already open (its answers once finished, else
// `open`), a finished form no reply has carried (its answers when it is the
// call's form, else handed back, opening nothing), the user's last submitted
// answers to its form, else its form opened beside the open ones. It never
// waits.
async function openFormAtOnce<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  sent: SentForm,
  toolUseId: string | null,
  signal: AbortSignal,
): Promise<Payload> {
  const { form, formFingerprint, own } = startUnqueuedCall(
    session,
    sent,
    signal,
  );
  if (own !== null) {
    return openFormPayload(session, own, 'open');
  }
  const unreturned = unreturnedFinishedPayload(session, formFingerprint);
  if (unreturned !== null) {
    return unreturned;
  }
  const last = session.lastFinished;
  if (last !== null && isSubmittedAnswersOf(last, formFingerprint)) {
    return finishedPayload(session.type, last);
  }
  const opened = openNewForm(
    session,
    form,
    formFingerprint,
    sent,
    toolUseId,
    true,
  );
  return openFormPayload(session, opened, 'open');
}

// Answers the call's form with `autoAnswer` at once, outside the call queue,
// after the checks every call runs: the args, a live caller, and the host id
// the session's forms were made under. Answers the user gave come first: a
// re-send of the form still unfinished in the window takes the normal path
// and waits on it, a finished form no reply has carried is returned as the
// normal path returns it (its answers for its own re-send, else handed
// back), and a re-send of the form the user last submitted gets those
// answers again. A form open in the window stays, unless the host moved. A
// re-send of the form last auto-answered returns its answers again; any
// other form, a re-send of one the user cancelled included, is saved
// answered and returned, and shows nowhere. A call that returns at once
// (`atOnce`) never waits: its own form still open returns `open`, or its
// answers once finished.
async function autoAnswerForm<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  autoAnswer: AgentFormAutoAnswer<Form, Body, Payload>,
  sent: SentForm,
  toolUseId: string | null,
  signal: AbortSignal,
  atOnce: boolean,
): Promise<Payload> {
  const {
    form,
    formFingerprint,
    own: open,
  } = startUnqueuedCall(session, sent, signal);
  if (atOnce && open !== null) {
    return openFormPayload(session, open, 'open');
  }
  const resendsUnfinishedOpen = open !== null && open.end === null;
  if (resendsUnfinishedOpen) {
    return openFormInTurn(session, sent, toolUseId, signal);
  }
  const unreturned = unreturnedFinishedPayload(session, formFingerprint);
  if (unreturned !== null) {
    return unreturned;
  }
  const last = session.lastFinished;
  if (last !== null && isSubmittedAnswersOf(last, formFingerprint)) {
    return finishedPayload(session.type, last);
  }
  const replaysLastAutoAnswered =
    last !== null && last.autoAnswered && last.fingerprint === formFingerprint;
  if (replaysLastAutoAnswered) {
    return autoAnswer.payload(
      last.form,
      last.body,
      payloadContext(last.formId),
    );
  }
  const body = autoAnswer.body(form);
  const record = session.store.createAutoAnswered(
    formOwnerOf(session),
    formFingerprint,
    sent.args,
    body,
    toolUseId,
    {},
    sent.kept,
  );
  session.lastFinished = {
    formId: record.id,
    form,
    outcome: 'submitted',
    body,
    messagePosted: false,
    answeredBy: 'user',
    rework: null,
    cancelledBy: null,
    fingerprint: formFingerprint,
    handedBack: false,
    autoAnswered: true,
  };
  return autoAnswer.payload(form, body, payloadContext(record.id));
}

// `call`'s answer, started and returned only while no message a submit sends
// ahead of the answers is on its way.
// With none on its way, `call` starts at once.
async function afterHeldAnswers<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  call: () => Promise<Payload>,
): Promise<Payload> {
  const held = session.answersHeld;
  const payload = await (held === null ? call() : held.then(call));
  await session.answersHeld;
  return payload;
}

// After a detach the open forms stay as they are, in the window and on disk.
function endSession<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
): void {
  session.ended = true;
  session.liveSessions.delete(session);
  if (!session.detach.detached) {
    closeOpenForms(session);
  }
}

// The call's answer, or none at all once the service detached: a call made
// after the detach never runs, and one settling after it never settles.
function answerUnlessDetached<Payload>(
  detach: DetachState,
  run: () => Promise<Payload>,
): Promise<Payload> {
  if (detach.detached) {
    return new Promise(() => {});
  }
  const call = run();
  return new Promise((resolve, reject) => {
    call.then(
      (payload) => {
        if (!detach.detached) {
          resolve(payload);
        }
      },
      (error: unknown) => {
        if (!detach.detached) {
          reject(error);
        }
      },
    );
  });
}

// Past this, one page that never reads (a dead network drive) would hold back
// every later form of its session.
const COPY_LIMIT_MS = 10_000;

// The copies `keepPages` makes for `args`; rejects past COPY_LIMIT_MS, naming
// the pages.
function copiedInTime(
  timers: Timers,
  keepPages: KeepFormPages,
  args: unknown,
): Promise<SavedFormPages> {
  const { promise, resolve, reject } = Promise.withResolvers<SavedFormPages>();
  const timer = timers.set(() => {
    reject(
      new Error(
        `Nothing was opened: a page an html block names took too long to ` +
          `read. Move it to a folder on this computer, then send again: ` +
          `${pagePathsIn(args).join('; ')}.`,
      ),
    );
  }, COPY_LIMIT_MS);
  const settled = keepPages(args).finally(() => timers.clear(timer));
  settled.then(resolve, reject);
  return promise;
}

// How a service keeps the pages a sent form shows.
type PageKeepers = Pick<
  AgentFormServiceDeps<unknown, unknown, unknown>,
  'keepPages' | 'takePictures'
>;

// What `keepers` keep of the pages `args` shows: the copies, then the pictures
// taken from them.
async function keptPagesOf(
  timers: Timers,
  { keepPages, takePictures }: PageKeepers,
  args: unknown,
): Promise<KeptFormPages> {
  const pages =
    keepPages !== undefined && pagePathsIn(args).length > 0
      ? await copiedInTime(timers, keepPages, args)
      : {};
  const pictures =
    takePictures?.needs(args) === true
      ? await takePictures.take(args, pages)
      : {};
  return { pages, pictures };
}

// Runs `open` with the sent form once the pages it shows are kept, calls in
// the order they came: at once when it has none to keep and no earlier call is
// keeping. Rejects, opening nothing, when a page cannot be kept or the session
// has since moved to another host id; never settles once the service detached.
async function withKeptPages<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  keepers: PageKeepers,
  args: unknown,
  open: (sent: SentForm) => Promise<Payload>,
): Promise<Payload> {
  const keeps =
    (keepers.keepPages !== undefined && pagePathsIn(args).length > 0) ||
    keepers.takePictures?.needs(args) === true;
  const earlier = session.copyTurn;
  if (!keeps && earlier === null) {
    return open({ args, kept: NO_KEPT_PAGES });
  }
  const callerHostId = session.info.sessionId;
  const { promise: turn, resolve: endTurn } = Promise.withResolvers<void>();
  session.copyTurn = turn;
  try {
    const [kept] = await Promise.allSettled([
      keptPagesOf(session.timers, keepers, args),
      earlier,
    ]);
    if (session.detach.detached) {
      return new Promise(() => {});
    }
    if (kept.status === 'rejected') {
      throw kept.reason;
    }
    requireCallerHostId(session, callerHostId);
    return open({ args, kept: kept.value });
  } finally {
    if (session.copyTurn === turn) {
      session.copyTurn = null;
    }
    endTurn();
  }
}

// Runs `collect` once the forms sent before it opened: at once when no call is
// copying pages. Rejects when the session has since moved to another host id;
// never settles once the service detached.
async function afterCopies<Form, Body, Payload>(
  session: SessionContext<Form, Body, Payload>,
  collect: () => Promise<Payload>,
): Promise<Payload> {
  if (session.copyTurn === null) {
    return collect();
  }
  const callerHostId = session.info.sessionId;
  await session.copyTurn;
  if (session.detach.detached) {
    return new Promise(() => {});
  }
  requireCallerHostId(session, callerHostId);
  return collect();
}

function startSession<Form, Body, Payload>(
  owner: AgentFormOwner,
  deps: AgentFormServiceDeps<Form, Body, Payload>,
  detach: DetachState,
  liveSessions: Set<SessionContext<Form, Body, Payload>>,
): ReopeningFormSession<Payload> {
  const { info } = owner;
  const session: SessionContext<Form, Body, Payload> = {
    sessionId: owner.id,
    info,
    formsHostId: info.sessionId,
    defaultDeadlineSeconds: () => deps.defaultDeadlineSeconds(),
    type: deps.type,
    presenter: deps.presenter,
    store: deps.store,
    wake: deps.wake,
    timers: deps.timers,
    autoAnswer: deps.autoAnswer ?? null,
    routing: deps.routing ?? null,
    clock: deps.clock ?? null,
    // Only a hook's failure logs, and requireHookDeps refuses such hooks
    // without a log, so the no-op is never reached.
    log: deps.log ?? (() => {}),
    openForms: new Map(),
    lastFinished: null,
    askTurn: null,
    copyTurn: null,
    answersHeld: null,
    ended: false,
    reportedUnreadable: new Set(),
    shownIds: new Set(),
    hasReopenFailure: false,
    detach,
    liveSessions,
  };
  liveSessions.add(session);
  return {
    open: (args, toolUseId, signal) =>
      answerUnlessDetached(detach, () => {
        const { autoAnswer } = session;
        const open = (sent: SentForm) => {
          const atOnce = returnsAtOnce(session);
          if (autoAnswer?.isOn(session.sessionId)) {
            return autoAnswerForm(
              session,
              autoAnswer,
              sent,
              toolUseId,
              signal,
              atOnce,
            );
          }
          return atOnce
            ? openFormAtOnce(session, sent, toolUseId, signal)
            : openFormInTurn(session, sent, toolUseId, signal);
        };
        return withKeptPages(session, deps, args, (sent) =>
          afterHeldAnswers(session, () => open(sent)),
        );
      }),
    collect: (roundId, signal) =>
      answerUnlessDetached(detach, () =>
        afterCopies(session, () =>
          afterHeldAnswers(session, () =>
            collectForm(session, roundId, signal),
          ),
        ),
      ),
    end: () => endSession(session),
    reopenLeftOpen: () => reopenWithoutCall(session),
  };
}

// An open form and the live session that owns it.
interface OwnedOpenForm<Form, Body, Payload> {
  session: SessionContext<Form, Body, Payload>;
  open: OpenForm<Form, Body>;
}

// The open form `formId` names in a live session, while it has no end, is not
// closed and `isInState` holds for it.
function findOpenForm<Form, Body, Payload>(
  liveSessions: ReadonlySet<SessionContext<Form, Body, Payload>>,
  formId: string,
  isInState: (open: OpenForm<Form, Body>) => boolean,
): OwnedOpenForm<Form, Body, Payload> | null {
  for (const session of liveSessions) {
    const open = session.openForms.get(formId);
    const isMatchingOpenForm =
      open !== undefined &&
      open.end === null &&
      !open.closed &&
      isInState(open);
    if (isMatchingOpenForm) {
      return { session, open };
    }
  }
  return null;
}

// The held form `formId` names in a live session, while it has no end and is
// not closed.
function findHeld<Form, Body, Payload>(
  liveSessions: ReadonlySet<SessionContext<Form, Body, Payload>>,
  formId: string,
): OwnedOpenForm<Form, Body, Payload> | null {
  return findOpenForm(liveSessions, formId, (open) => open.heldFor !== null);
}

// An open form whose user's submit is held, with that submit.
interface OwnedHeldSubmit<Form, Body, Payload> extends OwnedOpenForm<
  Form,
  Body,
  Payload
> {
  held: HeldSubmit<Body>;
}

// The form `formId` names in a live session whose user's submit is held,
// while it has no end and is not closed.
function findHeldSubmit<Form, Body, Payload>(
  liveSessions: ReadonlySet<SessionContext<Form, Body, Payload>>,
  formId: string,
): OwnedHeldSubmit<Form, Body, Payload> | null {
  const owned = findOpenForm(
    liveSessions,
    formId,
    (open) => open.heldSubmit !== null,
  );
  const held = owned?.open.heldSubmit ?? null;
  return owned === null || held === null ? null : { ...owned, held };
}

// Records the reviewer's `callouts` with the held answers, then shows `form`
// where its route says now with those answers, as the saved file holds
// them, read for `form` as its draft, so a form that shows other items than
// the held one keeps each answer on its item; the user's next submit may be
// held again.
function returnSubmit<Form, Body, Payload>(
  owned: OwnedHeldSubmit<Form, Body, Payload>,
  form: Form,
  callouts: unknown,
): void {
  const { session, open, held } = owned;
  const saved = bodyToSave(session.type, open.form, held.body);
  session.store.sentBack(open.record, saved, callouts);
  open.form = form;
  open.latestBody = savedBodyRead(session.type, form, saved);
  open.heldSubmit = null;
  showIn(
    session,
    open,
    placeOf(session, form, routeOf(session, form)),
    open.latestBody,
  );
}

// The reviewer's copy of the held form shows where its route says now, also
// under a holding route; the saved record keeps the owner's args and
// fingerprint, so the owner's re-send still re-attaches. It writes no file:
// the service's `present` saved any review just before. It shows the draft
// the form opened with, saved as the held form showed it and read for the
// reviewer's copy, never one of the reviewer's; a form that opened with no
// draft shows with none.
function presentHeld<Form, Body, Payload>(
  held: OwnedOpenForm<Form, Body, Payload>,
  form: Form,
): void {
  const { session, open } = held;
  const shownDraft = open.openedDraft;
  const savedDraft =
    shownDraft === null ? {} : bodyToSave(session.type, open.form, shownDraft);
  open.form = form;
  open.latestBody = savedBodyRead(session.type, form, savedDraft);
  showIn(
    session,
    open,
    placeOf(session, form, routeOf(session, form)),
    shownDraft === null ? null : open.latestBody,
  );
}

// `review` with the items and note of the form's saved review `saved`, when it
// has one: a release's answers join the review that showed the form.
function answersOverSavedReview(
  saved: SavedReview | null,
  review: AgentFormReview,
): AgentFormReview {
  return saved === null
    ? review
    : { ...review, items: saved.items, note: saved.note };
}

// Whether the live session whose owner id is `ownerId` holds a form with no
// end that has not closed.
function ownerHasOpenForm<Form, Body, Payload>(
  liveSessions: ReadonlySet<SessionContext<Form, Body, Payload>>,
  ownerId: string,
): boolean {
  for (const session of liveSessions) {
    if (session.sessionId !== ownerId) {
      continue;
    }
    for (const open of session.openForms.values()) {
      if (open.end === null && !open.closed) {
        return true;
      }
    }
  }
  return false;
}

function ownedFormsOf<Form, Body, Payload>(
  liveSessions: ReadonlySet<SessionContext<Form, Body, Payload>>,
  ownerId: string,
): ReturnType<AgentFormOpenQuery['ownedForms']> {
  const session = [...liveSessions].find((live) => live.sessionId === ownerId);
  if (session === undefined) {
    return null;
  }
  const ownSession = new Set([session]);
  const isHeldForReview = (open: OpenForm<Form, Body>) =>
    open.heldFor !== null || open.heldSubmit !== null;
  return session.store
    .all()
    .filter((record) => sessionOwnsForm(session, record))
    .map(({ id }) => ({
      formId: id,
      isHeld: findOpenForm(ownSession, id, isHeldForReview) !== null,
    }));
}

// Each unfinished open form of a live session follows its route; nothing
// moves after a detach.
function followRoutes<Form, Body, Payload>(
  liveSessions: ReadonlySet<SessionContext<Form, Body, Payload>>,
  detach: DetachState,
): void {
  if (detach.detached) {
    return;
  }
  for (const session of liveSessions) {
    for (const open of session.openForms.values()) {
      const isUnfinished = open.end === null && !open.closed;
      if (isUnfinished) {
        followRoute(session, open);
      }
    }
  }
}

function requireHookDeps<Form, Body, Payload>(
  deps: AgentFormServiceDeps<Form, Body, Payload>,
): void {
  const { type } = deps;
  const hasLoggedHook =
    type.openFields !== undefined ||
    type.shownForm !== undefined ||
    type.settledForm !== undefined ||
    type.returnedForm !== undefined ||
    type.fieldsAfterSave !== undefined ||
    type.submitMessage !== undefined ||
    type.submitApprovals !== undefined ||
    type.submitMessageSent !== undefined;
  const hasTimedHook =
    type.fieldsAfterSave !== undefined || type.submitMessageSent !== undefined;
  if (hasLoggedHook && deps.log === undefined) {
    throw new Error(
      `The ${type.noun} type has hooks whose throws are logged, so its service needs a log.`,
    );
  }
  if (hasTimedHook && deps.clock === undefined) {
    throw new Error(
      `The ${type.noun} type has fieldsAfterSave or submitMessageSent, so its service needs a clock.`,
    );
  }
}

// Form logic every form source reaches, for one form type: validation,
// re-send, replay, hand-back, pre-fill, the soft deadline, the saved forms
// with the type's own fields, the wake for a form no call will return, the
// type's submit message sent ahead of the answers, the optional auto-answer,
// the optional routing that shows a form in another session or holds it, or
// the user's submit of it, for review, the reviewer's send-back of a held form
// with the type's opaque rework, the detach at an app quit, whether an owner
// holds a form open, and the saved forms it owns. The routing's owner drops
// the route-change listener at its own stop. Throws when the type has a hook
// and `deps` lacks what it needs: a log for any hook the service logs a throw
// from, a clock for `fieldsAfterSave` and `submitMessageSent`.
export function createAgentFormService<Form, Body, Payload>(
  deps: AgentFormServiceDeps<Form, Body, Payload>,
): ReopeningFormService<Payload> &
  AgentFormHolds<Form, Body> &
  AgentFormOpenQuery {
  requireHookDeps(deps);
  const detach: DetachState = { detached: false };
  const liveSessions = new Set<SessionContext<Form, Body, Payload>>();
  deps.routing?.onChanged(() => followRoutes(liveSessions, detach));
  const heldUnlessDetached = (formId: string) =>
    detach.detached ? null : findHeld(liveSessions, formId);
  const heldSubmitUnlessDetached = (formId: string) =>
    detach.detached ? null : findHeldSubmit(liveSessions, formId);
  return {
    startSession: (owner) => startSession(owner, deps, detach, liveSessions),
    detach: () => {
      detach.detached = true;
    },
    heldForm: (formId) => {
      const held = findHeld(liveSessions, formId);
      return held === null ? null : heldFormOf(held.session, held.open);
    },
    present: (formId, form, review) => {
      const held = heldUnlessDetached(formId);
      if (held === null) {
        return 'not-held';
      }
      if (review !== null) {
        held.session.store.reviewed(held.open.record, review);
      }
      presentHeld(held, form);
      return 'shown';
    },
    finishHeld: (formId, body, review) => {
      const held = heldUnlessDetached(formId);
      if (held === null) {
        return 'not-held';
      }
      const { session, open } = held;
      session.store.reviewed(open.record, review);
      endForm(
        session,
        open,
        'submitted',
        session.type.readBody(open.form, body),
        'reviewer',
      );
      return 'finished';
    },
    sendBack: (formId, review, rework) => {
      const held = heldUnlessDetached(formId);
      if (held === null) {
        return 'not-held';
      }
      const { session, open } = held;
      if (session.type.reworkPayload === undefined) {
        throw noReworkPayloadError(session.type);
      }
      session.store.reviewed(open.record, review);
      endForm(session, open, 'rework', open.latestBody, 'reviewer', rework);
      return 'sent-back';
    },
    heldAnswers: (formId) => {
      const owned = findHeldSubmit(liveSessions, formId);
      return owned === null
        ? null
        : heldAnswersOf(owned.session, owned.open, owned.held);
    },
    releaseAnswers: (formId, trail) => {
      const owned = heldSubmitUnlessDetached(formId);
      if (owned === null) {
        return 'not-held';
      }
      releaseSubmit(owned.session, owned.open, owned.held, trail);
      return 'released';
    },
    releaseAnswersWith: (formId, body, review, trail) => {
      const owned = heldSubmitUnlessDetached(formId);
      if (owned === null) {
        return 'not-held';
      }
      const { session, open } = owned;
      session.store.reviewed(
        open.record,
        answersOverSavedReview(open.record.review, review),
      );
      releaseSubmit(
        session,
        open,
        { ...owned.held, body: session.type.readBody(open.form, body) },
        trail,
      );
      return 'released';
    },
    returnAnswers: (formId, form, callouts) => {
      const owned = heldSubmitUnlessDetached(formId);
      if (owned === null) {
        return 'not-held';
      }
      returnSubmit(owned, form, callouts);
      return 'shown';
    },
    cancel: (formId, cancelledBy) => {
      const owned = detach.detached
        ? null
        : findOpenForm(liveSessions, formId, () => true);
      if (owned === null) {
        return 'not-open';
      }
      const { session, open } = owned;
      open.heldSubmit = null;
      endForm(
        session,
        open,
        'cancelled',
        open.latestBody,
        'user',
        null,
        cancelledBy,
      );
      return 'cancelled';
    },
    hasOpenForm: (ownerId) => ownerHasOpenForm(liveSessions, ownerId),
    ownedForms: (ownerId) => ownedFormsOf(liveSessions, ownerId),
  };
}

// Cancels the open form `arg.round_id` names through `holds`, as an agent's
// `cancelForm` command run does, naming `byTitle` (the running session's
// title; null when no session ran it) and `arg.reason`, given a closing full
// stop when it has none, to the asking session; throws on a blank reason or
// when no form is open, so the run reports it.
export function cancelOpenForm(
  holds: Pick<AgentFormHolds<unknown, unknown>, 'cancel'>,
  arg: { round_id: string; reason: string },
  noun: string,
  byTitle: string | null,
): void {
  const trimmed = arg.reason.trim();
  if (trimmed === '') {
    throw new Error(
      `Give the reason the ${noun} is cancelled: the session that asked reads it.`,
    );
  }
  const reason = /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
  const cancelledBy = { by: byTitle, reason };
  if (holds.cancel(arg.round_id, cancelledBy) === 'not-open') {
    throw new Error(`No open ${noun} ${arg.round_id}.`);
  }
}

// `service` whose sessions reopen the forms left open for them once
// `gate.ready` and the session's `gate.settled` settle; `open` and `collect`
// wait only for `gate.ready`, and a form either reopened first is passed over.
// `end` and `detach` run at once. A gate that rejects reopens nothing.
export function afterLoad<Payload>(
  gate: RestartGate,
  service: ReopeningFormService<Payload>,
): AgentFormService<Payload> {
  const { ready } = gate;
  return {
    startSession: (owner) => {
      const session = service.startSession(owner);
      void ready
        .then(() => gate.settled(owner.id))
        .then(
          () => session.reopenLeftOpen(),
          () => {},
        );
      return {
        open: (args, toolUseId, signal) =>
          ready.then(() => session.open(args, toolUseId, signal)),
        collect: (roundId, signal) =>
          ready.then(() => session.collect(roundId, signal)),
        end: () => session.end(),
      };
    },
    detach: () => service.detach(),
  };
}
