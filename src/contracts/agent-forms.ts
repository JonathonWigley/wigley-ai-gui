import type { Disposable } from './disposable';
import type { ChannelShape } from './plugin';

// The shapes every agent form type shares: forms' rounds, the feature primer.
// The owner and sessions types are structural, so the sessions plugin's
// `AgentSession` and main exports satisfy them.

// The host record's field naming the host's soft deadline in seconds; any
// value but a positive number means the default.
export const HOST_DEADLINE_FIELD = 'deadline_seconds';

// What a form source knows about the session it serves. `host` holds what the
// host said of itself that the sessions plugin does not read, as it said it.
export interface AgentFormOwnerInfo {
  sessionId: string | null;
  pastSessionIds?: readonly string[];
  projectDir: string | null;
  host?: Readonly<Record<string, unknown>>;
}

// `id` is the app's own id for the session; `info.sessionId` is the host's.
export interface AgentFormOwner {
  id: string;
  info: AgentFormOwnerInfo;
}

// The ends a window or a reviewer gives with answers.
export type AgentFormAnswerEndKind = 'submitted' | 'cancelled';

// `rework`: a reviewer sent the held form back to its owner unanswered.
export type AgentFormEndKind = AgentFormAnswerEndKind | 'rework';

// `draft`: a waiting call's deadline passed with the form open. `open`: the
// form is open and the call returned at once without its answers.
export type AgentFormPayloadOutcome = AgentFormAnswerEndKind | 'draft' | 'open';

// Who cancelled a form through a `cancelForm` command, and why: the running
// session's title, or null when no session ran it (the user, from the app),
// and the reason it gave, ending in a full stop.
export interface AgentFormCanceller {
  by: string | null;
  reason: string;
}

// `formId` is the form's saved id, the forms `round_id`. `finishedWaiting` is
// how many other finished forms of the session wait for a collect; above 0
// only on a collect that names no form. `cancelledBy` is present only on a
// form a `cancelForm` command ended.
export interface AgentFormPayloadContext {
  formId: string;
  finishedWaiting: number;
  cancelledBy?: AgentFormCanceller;
}

export interface AgentFormEnd<Body> {
  kind: AgentFormAnswerEndKind;
  body: Body;
}

// One form as the window shows it.
export interface PresentedAgentForm<Form, Body> {
  formId: string;
  // The app's id for the session whose popup shows the form.
  sessionId: string;
  // The app's id for the session that opened the form; every rule of the form
  // keys on it.
  ownerSessionId: string;
  // `project · heading`, or the heading alone without a project; a route's
  // label for a form a route shows in another session.
  label: string;
  // `project · heading` as the owner's own popup labels the form; the close
  // guard's texts name it.
  ownerLabel: string;
  form: Form;
  draft: Body | null;
  // The answers of the newest save with the form's fingerprint that the user or
  // the reviewer submitted before the form opened, read for `form`: that save's
  // notes were published already, so a presenter that publishes notes seeds its
  // record of them from these, never from `draft`.
  lastSubmitted?: Body;
  // Set on a form that goes first in its popup, ahead of the forms open there.
  leads?: true;
}

// Where an owner's form shows: in `presentIn`'s popup under `label`, or, with
// `hold`, nowhere yet, held for `presentIn` to review; a form whose saved
// review passed it already shows, as on a reopen after an app restart.
export interface AgentFormRoute {
  presentIn: string;
  label: string;
  hold: boolean;
  // With it, a user's submit in `presentIn`'s popup waits there for review
  // before the form ends.
  holdAnswers: boolean;
}

// One picture a live page in a form counts through: its path on disk, its name,
// and whether it is what a render is judged against rather than a render.
export interface PagePicture {
  path: string;
  alt: string;
  isReference: boolean;
}

// The pictures of a form's live pages, by a key the form's kind gives each
// page.
export type PagePictures = Readonly<Record<string, readonly PagePicture[]>>;

// A form held for review. `formId` is the page's form id and the saved form's
// file name `<formId>.json`.
export interface HeldAgentForm<Form> {
  formId: string;
  ownerSessionId: string;
  form: Form;
  pagePictures: PagePictures;
}

// A form whose user's submit waits for review, with the submitted answers.
export interface HeldAgentAnswers<Form, Body> extends HeldAgentForm<Form> {
  body: Body;
  // Epoch seconds the user's submit was held, the same after an app restart;
  // null on a form already finished.
  answeredAt: number | null;
}

// What a release records in the saved form's `released` field: the reviewing
// session's host session id and the names of its tool calls made after the
// answers were held and before the release, the release call itself left out.
export interface AgentFormReleaseTrail {
  reviewer: string | null;
  calls: readonly string[];
}

// Which session presents an owner's forms. `routeOf` is asked as each form
// opens and again at each `onChanged`; null shows the form in its owner's own
// popup. `held` runs once when a form becomes held, and once more each time a
// route change moves its hold to another `presentIn`. A shown form moves only
// when its `presentIn` changes: a new `label` for the same session keeps the
// label it shows under.
export interface AgentFormRouting<Form, Body = unknown> {
  routeOf(ownerSessionId: string, form: Form): AgentFormRoute | null;
  onChanged(listener: () => void): Disposable;
  held(form: HeldAgentForm<Form>): void;
  // Runs once each time a submit is held; the form's popup has closed.
  answersHeld(answers: HeldAgentAnswers<Form, Body>): void;
}

// Who gave a finished form's answers: the user in a popup, or the reviewer
// through `finishHeld` or `sendBack`.
export type AgentFormAnsweredBy = 'user' | 'reviewer';

// One item a reviewer passed on or sent back: its kind and 1-based index,
// with each recommendation field the reviewer set and its research.
export interface AgentFormReviewItem {
  kind: string;
  index: number;
  recommend?: number;
  rationale?: string;
  recommend_action?: string;
  settle?: AgentFormSettle;
  research?: ReviewResearch;
}

// The settle test's outcomes a reviewer's research records.
export const REVIEW_RESEARCH_OUTCOMES = [
  'settled',
  'forked',
  'send_back',
  'no_hits',
] as const;

// What a reviewer looked up on one item before its review call: the research
// searches it ran, the finding and decision ids it kept, and the settle test's
// outcome.
export interface ReviewResearch {
  searches: string[];
  findings: string[];
  outcome: (typeof REVIEW_RESEARCH_OUTCOMES)[number];
}

export function isReviewResearchOutcome(
  value: unknown,
): value is ReviewResearch['outcome'] {
  return REVIEW_RESEARCH_OUTCOMES.some((outcome) => outcome === value);
}

// A reviewer's settle of one item: the 1-based `choice` (0 for a finding
// action without choices), the finding's `action`, the `cite` its source, and
// the `reason`, one plain sentence on why the source settles it, with no record
// id, kept in the saved review for the agents' record, never shown to the user.
export interface AgentFormSettle {
  choice: number;
  action?: string;
  cite: string;
  reason: string;
}

// One item the reviewer answered itself: its kind, 1-based index and the
// answer entry exactly as the form's body holds it for that item, as its kind
// read it (a choice of 0 and an action of '' when the reviewer sent none), so
// a reader can tell whether the item still holds the reviewer's answer, with
// the reviewer's research on the item.
export interface AgentFormReviewAnswer {
  kind: string;
  index: number;
  entry: Record<string, unknown>;
  research?: ReviewResearch;
}

// A reviewer's pass, answer or send-back of a held form, as the saved form
// records it. `reviewedBy` is the reviewing session's host session id;
// `answers` is null for a pass or a send-back; `note` is null when the
// reviewer sent none.
export interface AgentFormReview {
  reviewedBy: string | null;
  items: readonly AgentFormReviewItem[];
  answers: readonly AgentFormReviewAnswer[] | null;
  note: string | null;
}

// The service's held forms and held answers, reached by form id. A held form
// calls no `presenter.show`; its move to shown calls `show`, and its end calls
// `presenter.close(formId)` as a shown form's does. A form whose answers are
// held is open and shows nowhere; a route change that stops holding them for
// the same session releases them. After the service's `detach`, `heldForm` and
// `heldAnswers` still answer, while every other method returns `not-held`.
export interface AgentFormHolds<Form, Body> {
  // The held form with this id while it is open and its session live, else
  // null.
  heldForm(formId: string): HeldAgentForm<Form> | null;
  // Saves `review`, unless null, in the held form's file, then shows the held
  // form as `form` where its route says now, or in its owner with no route,
  // with the draft it opened with. A reviewer never fills an answer in: a
  // filled answer in the user's form is always the user's own.
  present(
    formId: string,
    form: Form,
    review: AgentFormReview | null,
  ): 'shown' | 'not-held';
  // Saves `review` in the held form's file, then ends the held form submitted
  // with `body`, answered by the reviewer.
  finishHeld(
    formId: string,
    body: Body,
    review: AgentFormReview,
  ): 'finished' | 'not-held';
  // Saves `review` in the held form's file, then ends the held form `rework`
  // with the body it holds and `rework`, answered by the reviewer, in one
  // write: the waiting call returns the type's `reworkPayload`, and a session
  // with no waiting call gets the wake. Throws, changing nothing, when the
  // type has no `reworkPayload`.
  sendBack(
    formId: string,
    review: AgentFormReview,
    rework: unknown,
  ): 'sent-back' | 'not-held';
  // The form whose submit waits for review, with the submitted body, while it
  // is open and its session live, else null.
  heldAnswers(formId: string): HeldAgentAnswers<Form, Body> | null;
  // Ends the form submitted with the held body, answered by the user. A
  // `trail` is saved as the form's `released` field with the release's time
  // and the time the answers were held.
  releaseAnswers(
    formId: string,
    trail?: AgentFormReleaseTrail,
  ): 'released' | 'not-held';
  // Saves `review`'s answers and reviewer in the form's file, keeping the
  // review's saved items and note, then ends the form submitted with
  // `body` in place of the held body, answered by the user: `body` is the
  // user's answers with the reviewer's answers to items the user left blank.
  releaseAnswersWith(
    formId: string,
    body: Body,
    review: AgentFormReview,
    trail?: AgentFormReleaseTrail,
  ): 'released' | 'not-held';
  // Records `callouts` with the held body in the saved form, then shows
  // `form` where its route says now, with the held body, as the saved file
  // holds it, read for `form` as its draft.
  returnAnswers(
    formId: string,
    form: Form,
    callouts: unknown,
  ): 'shown' | 'not-held';
  // Ends the open form of this id, wherever it is (shown, held, or its submit
  // held), cancelled with the answers saved last, as the user's cancel would:
  // a waiting call returns it, and with none waiting its session gets the
  // wake. `not-open` for a form no live session holds open, and after the
  // service's `detach`. `cancelledBy` names who cancelled it and why, in the
  // wake and the payload, so the asking agent does not read it as the user's.
  cancel(
    formId: string,
    cancelledBy: AgentFormCanceller | null,
  ): 'cancelled' | 'not-open';
}

export interface AgentFormOpenQuery {
  // Whether a live session whose app session id is `ownerId` holds a form
  // with no end that has not closed: shown, held, or its submit held.
  hasOpenForm(ownerId: string): boolean;
  ownedForms(
    ownerId: string,
  ): readonly { formId: string; isHeld: boolean }[] | null;
}

export interface AgentFormListener<Body> {
  // Rejects with an Error naming the reason when the draft could not be saved;
  // a form no longer open ignores the draft and resolves.
  draft(body: Body): Promise<void>;
  // Throws an Error with the reason when the answers cannot be read; the form
  // then stays open.
  finish(end: AgentFormEnd<Body>): void;
  // The closing session's cancel: ends the form cancelled with the answers
  // saved last, as the user's cancel would, but sends the session no wake; a
  // form already finished or closed ignores it.
  cancel(): void;
}

// Where open forms are shown and answered: the window, or a script in tests.
export interface AgentFormPresenter<Form, Body> {
  show(
    form: PresentedAgentForm<Form, Body>,
    listener: AgentFormListener<Body>,
  ): void;
  close(formId: string): void;
}

export interface AgentFormApproval {
  action: string;
  text: string;
}

export interface AgentFormPostedApproval extends AgentFormApproval {
  roundId: string;
}

// Tells a session what the user did in one of its forms. `formFinishedUnheard`:
// the user finished a form while no call waited to return it; true once a
// turn of the session took `text` in (the running turn, or the turn the wake
// starts), false for a session the wake cannot reach, a send dropped, or a
// send that failed (logged). It never rejects.
// `sendBeforeAnswers`: sends `text` as the user's own message into the
// session's running turn, so the agent takes it in ahead of its next step
// after the answers return; true once the agent queued it, false when it
// could not join the running turn and was not sent, or the send failed
// (logged). It never rejects.
// `canWake`: whether `formFinishedUnheard` can reach the session, so its
// calls need not wait for the answers.
export interface AgentFormWake {
  canWake(sessionId: string): boolean;
  formFinishedUnheard(
    sessionId: string,
    text: string,
    approvals?: readonly AgentFormPostedApproval[],
  ): Promise<boolean>;
  sendBeforeAnswers(
    sessionId: string,
    text: string,
    approvals?: readonly AgentFormPostedApproval[],
  ): Promise<boolean>;
}

// A form that left the window. `byFinish` is true when the page's `finish`
// for the form closed it, false when main closed it on its own.
export interface AgentFormClosed {
  formId: string;
  byFinish: boolean;
}

// Type aliases, not interfaces: ChannelShape needs index signatures an
// interface lacks.
export type AgentFormInvoke<Form, Body> = {
  openForms(): PresentedAgentForm<Form, Body>[];
  draft(formId: string, body: Body): Promise<void>;
  finish(formId: string, end: AgentFormEnd<Body>): void;
};
export type AgentFormMessages<Form, Body> = {
  formShown: PresentedAgentForm<Form, Body>;
  formClosed: AgentFormClosed;
};

// The page part invokes `openForms` on load, `draft` as the user types and
// `finish` on submit or cancel; main sends each form as it opens and each form
// that closes, a form the page finished included. A `draft` whose save failed
// rejects with the reason; a `finish` whose answers main could not take
// rejects with the reason and leaves the form open.
export interface AgentFormChannel<Form, Body> extends ChannelShape {
  invoke: AgentFormInvoke<Form, Body>;
  messages: AgentFormMessages<Form, Body>;
}

// One connected session; a session can hold several open forms of a type.
// A session the service's wake can wake (`AgentFormWake.canWake`, read at each
// call) returns every call at once; in any other a call waits, and opens its
// form only once no other form of the session is unfinished.
export interface AgentFormSession<Payload> {
  // `args` is the raw tool input; invalid input rejects with the error the
  // type's `parse` threw. A call runs only after every earlier call has
  // returned, and opens its form only once every other form the user is
  // answering finishes. Its own deadline passing first returns, without a
  // second wait, the open form's draft when that form is its own, or else a
  // draft that opens nothing and names the oldest unfinished open form, else
  // the oldest open form. A new form never closes or replaces an unfinished
  // one. A call that waits on its form, in the open tool or the collect tool,
  // and that the host cancels when no other call waits on that form, closes
  // the unfinished form in the window as end does, unless a call that
  // returned at once opened it, so the session's next form shows; a re-send of that form queued behind the
  // call counts as waiting on it. While the service's auto-answer is on for
  // the session, a call shows no form and waits on no earlier call: it saves
  // and returns the auto-answer's answers at once, and an open form stays.
  // After a user's submit whose type sends a message ahead of the answers
  // (`submitMessage`), every call of the session starts and returns only once
  // the agent queued that message or the send gave up. A call of a session
  // the wake can wake opens its form beside the open ones and returns at once
  // with outcome `open`: it waits on no earlier call and no other form, and
  // never counts as waiting on its form. It hands back only a finished form
  // whose answers no reply carried (its wake lost or not yet collected), and
  // opens nothing then.
  open(
    args: unknown,
    toolUseId: string | null,
    signal: AbortSignal,
  ): Promise<Payload>;
  // With `roundId`, the form of that id: one open in the session (waited on,
  // or returned at once with outcome `open` in a session the wake can wake),
  // the last finished one, then the owner's saved form of that id (finished: its
  // answers, again once returned; left open and held by no live session:
  // reopened); else no form. Without it: the oldest finished form not yet
  // returned, by finish time, counting the rest; else the oldest open form;
  // else the last finished form again; else every saved form an earlier
  // connection left unanswered and no live session holds, reopened, the oldest
  // attached to as an open form.
  collect(roundId: string | null, signal: AbortSignal): Promise<Payload>;
  // The session disconnected: its open forms close, and every call waiting to
  // open a form or on an unanswered one rejects; answers stay saved.
  end(): void;
}

// Form sources (MCP now, the wigley harness next) reach form logic only here.
export interface AgentFormService<Payload> {
  startSession(owner: AgentFormOwner): AgentFormSession<Payload>;
  // The app is quitting: from now on no call of any session answers and a
  // session's end leaves its form be, so the relay holds each waiting call for
  // the next app run and each unanswered form stays open on disk.
  detach(): void;
}

// What one kind of agent form supplies to the shared service.
export interface AgentFormType<Form, Body, Payload> {
  // The tool names the tool session serves and the service's texts name.
  openTool: string;
  collectTool: string;
  // The word for one form in texts and logs: 'form', 'primer'.
  noun: string;
  // The id of the plugin that owns the type, named in the note that wakes a
  // session.
  plugin: string;
  // The collect tool takes `round_id`, and the wake names the form's
  // `round_id`.
  takesRoundIds?: true;
  // The model-facing text of an error `parse` threw for a malformed call, or
  // null when `error` is not one; the tool session returns the text as the
  // tool error.
  argsErrorText(error: unknown): string | null;
  parse(args: unknown): Form;
  fingerprint(form: Form): string;
  heading(form: Form): string;
  // The heading in a saved form's raw args, or null when they hold none.
  savedHeading(args: unknown): string | null;
  // Never throws: a missing or malformed field keeps the form's own value.
  readBody(form: Form, raw: unknown): Body;
  // The five below are absent for a type that saves and shows a body as it
  // is and reads a saved form as it is. `savedBody`: `body` as the saved file
  // holds it. `shownBody`: a saved body, in the asking agent's index space,
  // read for `form` as the user sees it. `finishedBody`: a finished form's
  // saved body, read for `form` as `payload` answers the agent with it.
  // `settledForm`: `form`, read from a saved file, with the
  // settles in the saved review's `items` applied again. `returnedForm`:
  // `form`, read from a saved file and settled, as the reviewer last
  // returned it, from that `sent_back` entry's saved body and callouts.
  savedBody?(form: Form, body: Body): unknown;
  shownBody?(form: Form, saved: unknown): Body;
  finishedBody?(form: Form, saved: unknown): Body;
  settledForm?(form: Form, items: readonly AgentFormReviewItem[]): Form;
  returnedForm?(form: Form, saved: unknown, callouts: unknown): Form;
  // A new form's draft from the newest saved body with its fingerprint;
  // `finished` is true when that save holds answers (submitted or cancelled).
  prefill(form: Form, saved: Body, finished: boolean): Body;
  // `messagePosted`: the agent queued the form's `submitMessage` in its
  // running turn; false for a form that sent none. `answeredBy`: who gave
  // `body`, `'user'` for a draft.
  payload(
    form: Form,
    outcome: AgentFormPayloadOutcome,
    body: Body,
    messagePosted: boolean,
    answeredBy: AgentFormAnsweredBy,
    context: AgentFormPayloadContext,
  ): Payload;
  handedBackPayload(
    form: Form,
    outcome: AgentFormAnswerEndKind,
    body: Body,
    messagePosted: boolean,
    answeredBy: AgentFormAnsweredBy,
    context: AgentFormPayloadContext,
  ): Payload;
  // The payload of a form a reviewer sent back, with the `rework` the
  // reviewer gave, every time a call returns it; absent for a type whose forms
  // are never sent back.
  reworkPayload?(
    form: Form,
    rework: unknown,
    context: AgentFormPayloadContext,
  ): Payload;
  noFormPayload(): Payload;
  notShownPayload(form: Form, blockingHeading: string | null): Payload;
  // The message the user's submit of `form` with `body` sends into the
  // session's running turn as the user's own before any call returns the
  // answers; null, or absent, for none. Run only while a call waits on the
  // form or as its wake is sent, since only then is the message sent. The
  // service logs a throw and sends no message.
  submitMessage?(
    form: Form,
    body: Body,
    context: AgentFormSubmitContext,
  ): string | null;
  submitApprovals?(form: Form, body: Body): readonly AgentFormApproval[];
  // The fields merged into the finished form's file once its submit message
  // was sent or given up on; `queued` is true when the agent queued it, and
  // `body` is the object `submitMessage` got. Null, or absent, for none. The
  // service logs a throw and saves nothing.
  submitMessageSent?(
    form: Form,
    body: Body,
    queued: boolean,
    nowSeconds: number,
  ): Readonly<Record<string, unknown>> | null;
  // The three hooks below keep a form's own fields beside its answers, written
  // at the top level of its saved file. The service logs a throw from any of
  // them and carries on as if the hook were absent.
  // The fields a new form's file starts with, run once as the form opens and
  // never on a re-attach, replay, hand-back, auto-answer or reopen; absent
  // means `{}`.
  openFields?(
    form: Form,
    context: AgentFormOpenContext<Body>,
  ): Readonly<Record<string, unknown>>;
  // The form as the window shows it and every payload reads it, given its
  // file's fields; absent means `form` itself.
  shownForm?(form: Form, fields: Readonly<Record<string, unknown>>): Form;
  // The fields saved with `body`, run before each draft save and the finish;
  // `form` is the shown form. Absent keeps the fields as they are.
  fieldsAfterSave?(
    form: Form,
    body: Body,
    fields: Readonly<Record<string, unknown>>,
    nowSeconds: number,
  ): Readonly<Record<string, unknown>>;
}

// What a type's `openFields` reads as a new form opens.
export interface AgentFormOpenContext<Body> {
  // The app's id for the session.
  sessionId: string;
  // `owner.sessionId` is the host's id now; a saved file may carry an earlier
  // one.
  owner: AgentFormOwnerInfo;
  // Every saved form file of the type, as plain JSON.
  saved: readonly Readonly<Record<string, unknown>>[];
  owns(file: Readonly<Record<string, unknown>>): boolean;
  // The fields of this owner's newest file of the same form; null for none.
  resent: Readonly<Record<string, unknown>> | null;
  // The draft the form opens with; null for none.
  draft: Body | null;
}

// What a type's `submitMessage` reads as the user submits a form.
export interface AgentFormSubmitContext {
  // The app's id for the session.
  sessionId: string;
  // `owner.sessionId` is the host's id now; a saved file may carry an earlier
  // one.
  owner: AgentFormOwnerInfo;
  // Every saved form file of the type but the one being submitted, as plain
  // JSON.
  saved: readonly Readonly<Record<string, unknown>>[];
  owns(file: Readonly<Record<string, unknown>>): boolean;
}

// How a form type answers a form itself, with no window, while the session is
// switched to answer them so.
export interface AgentFormAutoAnswer<Form, Body, Payload> {
  // Read at each open call; `sessionId` is the app's id for the session.
  isOn(sessionId: string): boolean;
  // The answers the form is saved and returned with.
  body(form: Form): Body;
  payload(form: Form, body: Body, context: AgentFormPayloadContext): Payload;
}

// The sessions plugin's `MarkOptions`: the toast's text and what its keys do.
export interface AgentFormMarkOptions {
  text: string;
  action: string;
}

// The parts of the sessions plugin's main exports a presenter uses.
export interface AgentFormSessions {
  mark(sessionId: string, options: AgentFormMarkOptions): void;
  // `mayClose` refuses with a reason; `cancelHold` ends what it holds when
  // the user's close key asks.
  addCloseGuard(
    mayClose: (sessionId: string) => string | null,
    cancelHold?: (sessionId: string) => void,
  ): Disposable;
  // Closes a connected session's row once every close guard allows; any other
  // session is left alone.
  release(sessionId: string): void;
  // The session's side-bar label; null for a session not connected.
  label(sessionId: string): string | null;
}

// The sessions contract's ToolResult and ToolSession, restated: the contracts
// layer imports no plugin.
export interface AgentFormToolResult {
  content: { type: 'text'; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

// `toolUseId` is the host's id for the calling tool use, when it sent one.
export interface AgentFormToolSession {
  call(
    name: string,
    args: unknown,
    context: { toolUseId: string | null; signal: AbortSignal },
  ): Promise<AgentFormToolResult>;
  end(): void;
}
