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
  projectDir: string | null;
  host?: Readonly<Record<string, unknown>>;
}

// `id` is the app's own id for the session; `info.sessionId` is the host's.
export interface AgentFormOwner {
  id: string;
  info: AgentFormOwnerInfo;
}

export type AgentFormEndKind = 'submitted' | 'cancelled';

export interface AgentFormEnd<Body> {
  kind: AgentFormEndKind;
  body: Body;
}

// One form as the window shows it.
export interface PresentedAgentForm<Form, Body> {
  formId: string;
  // The app's id for the session the form belongs to.
  sessionId: string;
  // `project · heading`, or the heading alone without a project.
  label: string;
  form: Form;
  draft: Body | null;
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

// Tells a session what the user did in one of its forms. `formFinishedUnheard`:
// the user finished a form while no call waited to return it; it must not
// throw and must return at once, since delivery is fire-and-forget.
// `sendBeforeAnswers`: sends `text` as the user's own message into the
// session's running turn, so the agent takes it in ahead of its next step
// after the answers return; true once the agent queued it, false when it
// could not join the running turn and was not sent, or the send failed
// (logged). It never rejects.
export interface AgentFormWake {
  formFinishedUnheard(sessionId: string, text: string): void;
  sendBeforeAnswers(sessionId: string, text: string): Promise<boolean>;
}

// A form that left the window. `byFinish` is true when the page's `finish`
// for the form closed it, false when main closed it on its own.
export interface AgentFormClosed {
  formId: string;
  byFinish: boolean;
}

// Type aliases, not interfaces: ChannelShape needs index signatures an interface lacks.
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

// One connected session; the app keeps at most one open form of a type per
// session.
export interface AgentFormSession<Payload> {
  // `args` is the raw tool input; invalid input rejects with the error the
  // type's `parse` threw. A call runs only after every earlier call has returned, and
  // a call for a form other than the one the user is answering opens its form
  // only once that form finishes. Its own deadline passing first returns,
  // without a second wait, the open form's draft when that form is its own, or
  // else a draft that opens nothing and names the open form. A new form never
  // closes or replaces an unfinished one. A call that waits on its form, in the
  // open tool or the collect tool, and that the host cancels when no other call
  // waits on that form, closes the unfinished form in the window as end does,
  // so the session's next form shows; a re-send of that form queued behind the
  // call counts as waiting on it. While the service's auto-answer is on for
  // the session, a call shows no form and waits on no earlier call: it saves
  // and returns the auto-answer's answers at once, and an open form stays.
  // After a user's submit whose type sends a message ahead of the answers
  // (`submitMessage`), every call of the session starts and returns only once
  // the agent queued that message or the send gave up.
  open(
    args: unknown,
    toolUseId: string | null,
    signal: AbortSignal,
  ): Promise<Payload>;
  // With no form of its own, a collect reopens the session's newest saved form
  // when an earlier connection left it unanswered, as an app quit does, and no
  // live session holds it, and waits on it as on the open form.
  collect(wait: boolean, signal: AbortSignal): Promise<Payload>;
  // The session disconnected: its open form closes, and every call waiting to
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
  // A new form's draft from the newest saved body with its fingerprint; `finished` is true when that save finished.
  prefill(form: Form, saved: Body, finished: boolean): Body;
  // `messagePosted`: the agent queued the form's `submitMessage` in its
  // running turn; false for a form that sent none.
  payload(
    form: Form,
    outcome: AgentFormEndKind | 'draft',
    body: Body,
    messagePosted: boolean,
  ): Payload;
  handedBackPayload(
    form: Form,
    outcome: AgentFormEndKind,
    body: Body,
    messagePosted: boolean,
  ): Payload;
  noFormPayload(): Payload;
  notShownPayload(form: Form, blockingHeading: string | null): Payload;
  // The message the user's submit of `form` with `body` sends into the
  // session's running turn as the user's own before any call returns the
  // answers; null, or absent, for none. Run only while a call waits on the
  // form, since only then is the message sent. The service logs a throw and
  // sends no message.
  submitMessage?(
    form: Form,
    body: Body,
    context: AgentFormSubmitContext,
  ): string | null;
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
  // `owner.sessionId` is the host's id, the one saved files carry.
  owner: AgentFormOwnerInfo;
  // Every saved form file of the type, as plain JSON.
  saved: readonly Readonly<Record<string, unknown>>[];
  // The fields of this owner's newest file of the same form; null for none.
  resent: Readonly<Record<string, unknown>> | null;
  // The draft the form opens with; null for none.
  draft: Body | null;
}

// What a type's `submitMessage` reads as the user submits a form.
export interface AgentFormSubmitContext {
  // The app's id for the session.
  sessionId: string;
  // `owner.sessionId` is the host's id, the one saved files carry.
  owner: AgentFormOwnerInfo;
  // Every saved form file of the type but the one being submitted, as plain
  // JSON.
  saved: readonly Readonly<Record<string, unknown>>[];
}

// How a form type answers a form itself, with no window, while the session is
// switched to answer them so.
export interface AgentFormAutoAnswer<Form, Body, Payload> {
  // Read at each open call; `sessionId` is the app's id for the session.
  isOn(sessionId: string): boolean;
  // The answers the form is saved and returned with.
  body(form: Form): Body;
  payload(form: Form, body: Body): Payload;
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

// The sessions contract's ToolResult and ToolSession, restated: the contracts layer imports no plugin.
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
