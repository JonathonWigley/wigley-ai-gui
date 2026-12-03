# 03 — Sends that return at once, collect by round_id, the wake

Status: done
Type: Task
Rung: deep · adds a second open path beside the call queue, and changes collect, the wake and the approval posting under concurrent calls
Wave: 3 · Depends on: 02
Plan: [plan.md](plan.md)

Task 02 left a map of open forms per session (`SessionContext.openForms`, keyed by form id, oldest first) and
`AgentFormOpenOptions { wait?: boolean }` with no reader. This task adds the send that returns at once, collect
by form id, the oldest-finished-first collect, the wake that names the form and carries the approval line, and
the tool-session reading of `wait` and `round_id`. The forms tool schemas, the outcome `open` in the forms
contract, the payload's `round_id` field and the `open` wording are task 05's. Line numbers are from this tree
at f5dc1d89, before task 02. Re-read each member after 02 and the rebase.

Files:
- modify `src/shared/agent-forms/form-service.ts`
- modify `src/shared/agent-forms/form-store.ts`
- modify `src/shared/agent-forms/memory-form-store.ts`
- modify `src/shared/agent-forms/tool-session.ts`
- modify `src/shared/agent-forms/chat-wake.ts`
- modify `src/shared/agent-forms/test-form-type.ts`
- modify `src/shared/agent-forms/agent-form-preview.ts`
- modify `src/shared/agent-forms/demo-form.ts`
- modify `src/contracts/agent-forms.ts`
- modify `src/plugins/forms/main/round-type.ts` (pass-through in `withKnownLayouts` only)
- test `src/shared/agent-forms/form-service.test.ts`
- test `src/shared/agent-forms/tool-session.test.ts`
- test `src/shared/agent-forms/chat-wake.test.ts`
- test `src/shared/agent-forms/form-store.test.ts`
- test `src/shared/agent-forms/memory-form-store.test.ts`
- test `src/shared/agent-forms/agent-form-preview.test.ts`
- test `src/plugins/forms/main/round-type.test.ts`
- test `src/plugins/forms/main/preview/layout-preview.test.ts`
- test `src/plugins/primer/main/preview/primer-preview.test.ts`

The test fakes in the last three files implement `AgentFormSession.collect` or `AgentFormWake`; they change
only to fit the new signatures. Every other caller that `npm run typecheck` names changes the same way.

Consumes:
- `SessionContext.openForms`, `closeForm`, `store.openOwned` ← 02
- `AgentFormOpenOptions { wait?: boolean }` and the `options?` parameter of `AgentFormSession.open` ← 02

Produces (all in `src/contracts/agent-forms.ts` unless named):
- `export type AgentFormPayloadOutcome = AgentFormEndKind | 'draft' | 'open';` — `'open'`: the form is open
  and the call returned at once without its answers.
- `export interface AgentFormPayloadContext { formId: string; finishedWaiting: number; }` — `formId` is the
  form's `record.id`, the forms `round_id`. `finishedWaiting` is how many other finished forms of the session
  wait for a collect; it is above 0 only on a collect without a form id.
- `AgentFormType.payload(form: Form, outcome: AgentFormPayloadOutcome, body: Body, messagePosted: boolean, answeredBy: AgentFormAnsweredBy, context: AgentFormPayloadContext): Payload`
- `AgentFormType.handedBackPayload(form, outcome: AgentFormEndKind, body, messagePosted, answeredBy, context: AgentFormPayloadContext): Payload`
- `AgentFormAutoAnswer.payload(form: Form, body: Body, context: AgentFormPayloadContext): Payload`
- `AgentFormType.takesRoundIds?: true` — the type's open tool takes `wait` and its collect tool takes
  `round_id`. The tool session reads both only then, and the wake names the form's `round_id` only then.
  Task 05 sets it on the forms round type. Primer and audio picker leave it out.
- `AgentFormSession.collect(wait: boolean, roundId: string | null, signal: AbortSignal): Promise<Payload>`
- `AgentFormWake.formFinishedUnheard(sessionId: string, text: string): Promise<boolean>` — true once a turn of
  the session took the text in; false for a session chat does not own, a send chat dropped, or a send that
  rejected (logged). It never rejects.
- In `src/shared/agent-forms/chat-wake.ts`: `ChatFormWakeTarget` gains
  `sendForReview(sessionId: string, message: UserMessage): Promise<number | null>` (chat's own member,
  `src/plugins/chat/contract.ts:868-871`; the three `createChatFormWake` callers pass `ChatMainExports`, which has
  it).
- In `src/shared/agent-forms/form-service.ts`: `AgentFormServiceDeps.sendsAtOnce?: (sessionId: string) => boolean`
  — `sessionId` is the app's id, as `autoAnswer.isOn` reads it. Absent means false. Read at each `open` and
  each `collect`.
- In `src/shared/agent-forms/form-store.ts`, on `AgentFormStore` and in `formQueries`:
  - `unreturnedFinished(owner: AgentFormOwnerRef, excluding: ReadonlySet<string>): FinishedSavedAgentForm[]`
    — oldest first by finish time (`finishedAt`, below). It replaces `newestUnreturnedFinished`
    (form-store.ts:182-185, 457-466).
  - `ownedForm(owner: AgentFormOwnerRef, formId: string): SavedAgentForm | null` — the owner's form with this
    id, in any state.
  - `markMessagePosted(record: SavedAgentForm): void` — sets `message_posted` true and writes the file. A failed
    write is logged, never thrown.
  - `create` gains a last parameter `atOnce?: boolean` (default false), saved as `at_once`.
- In `src/shared/agent-forms/form-store.ts`, `SavedAgentForm` gains three shared fields, added to
  `SHARED_FIELDS` (form-store.ts:87-104) after `updated` and read back in `savedFormFrom` (:335-368):
  - `at_once: boolean` — a send at once opened the form. A file without it reads false.
  - `finished: number | null` — epoch seconds; `finish` sets it to now (both stores: form-store.ts:744-749,
    memory-form-store.ts:71-76). Null while the form is open. A file without it reads null.
  - `message_posted: boolean` — the approval message reached a turn of the session (`markMessagePosted`). A
    file without it reads false.
  - `export function finishedAt(record: SavedAgentForm): number` — `record.finished ?? record.updated`. A
    finished file written before the field existed sorts by `updated`. `save` re-stamps `updated` on every write
    (form-store.ts:559), so `updated` alone is not the finish time.

Decisions:
- **Which outcome tells the type "open, returned at once".** The service passes `'open'` in
  `AgentFormPayloadOutcome`. `'draft'` keeps its meaning: a waiting call's deadline passed. Primer and audio
  picker builders keep their `AgentFormEndKind | 'draft'` parameter: they never get `'open'`, since they get
  no `sendsAtOnce` and no `wait`. `payload` is a method signature in `AgentFormType`, so the narrower
  parameter still type-checks. Task 05 maps `'open'` to the forms `Outcome` `'open'` and its wording.
- **"Oldest finished first" means finish order.** Everywhere this task says oldest finished, it means the
  smallest `finishedAt(record)`, for a form in the map and for a file in the store alike. A form in the map
  shares its `record` object with the store (`finish` writes the same object), so its finish time is
  `finishedAt(open.record)`. This replaces 02's "the oldest form in the map that has an `end`" (open order) in
  `takeUnreturnedFinished`. When A opened before B but B finished first, B comes first.
- **A send at once with auto-answer on.** `open` is at once when `deps.sendsAtOnce?.(session.sessionId)` is true
  or `options?.wait === false`. While auto-answer is on, `autoAnswerForm` (form-service.ts:1471-1522) runs, told
  the call is at once. An at-once call there never waits and never hands back:
  - a form of its fingerprint in the map: unfinished → that form's `'open'` payload at once (not
    `openFormInTurn`, :1482-1487); finished → settles it and returns its answers;
  - it skips `unreturnedFinishedPayload` (:1488-1491);
  - then the auto-answer steps as now: `lastFinished`'s submitted answers of its fingerprint, the replay of the
    last auto-answered form, else a new auto-answered form;
  - a new auto-answered form returns `autoAnswer.payload(form, body, { formId: record.id, finishedWaiting: 0 })`,
    where `record` is what `store.createAutoAnswered` returns (:1504). So the call carries the auto-answered
    form's `round_id`.
  A call that waits runs `autoAnswerForm` as now.
- **A send at once** with auto-answer off:
  - runs inside `afterHeldAnswers`, as every call does now;
  - never chains on `askTurn` and never sets it;
  - parses the args (an invalid call rejects as now), runs `requireLiveCaller` and `leaveFormsOfPastHost`;
  - with a form of its fingerprint in the map: unfinished → that form's `'open'` payload; finished → settles
    it and returns its answers;
  - else, when `lastFinished` holds submitted answers of its fingerprint (`isSubmittedAnswersOf`) → those
    answers, as the waiting path does;
  - else opens a new form beside the others (`openNewForm`) and returns its `'open'` payload. It does not
    clear `lastFinished`. It never returns the not-shown draft;
  - never hands back (D-c). A finished form of another fingerprint, in the map or on disk, stays for collect;
  - never counts as a caller (`callers` is not changed).
- **A cancelled at-once form sent again.** A cancelled, finished form of its fingerprint in the map returns its
  cancelled answers once (it settles). The next send at once finds `lastFinished` holding a cancel, which is not
  submitted answers (`isSubmittedAnswersOf`), so it opens the form again, pre-filled. The waiting path does the
  same for a cancelled form (form-service.ts:1196-1203). This is intended, not a dedupe bug.
- `OpenForm` gains `atOnce: boolean`, set from `record.at_once` in `openForm` (form-service.ts:966), so a form
  reopened after an app quit keeps it. A send at once creates its record with `atOnce` true
  (`openNewForm`, :1044-1071, the `store.create` call at :1062). A waiting call that re-sends it does not change
  it.
- **A form opened at once is never abandoned.** `abandonForm` passes over a form with `atOnce`. A host cancel
  of a collect waiting on it leaves it open. The agent sent it to stay open while the agent works.
- **A waiting call never hands back a form opened at once.** The waiting path's hand-back
  (`unreturnedFinishedPayload`) takes the oldest finished form in the map with `atOnce` false, else the newest
  file of `store.unreturnedFinished` whose `at_once` is false (its last such entry, today's newest). Every
  finished map form also has a finished, unreturned file (`endForm` calls `store.finish`, form-service.ts:761), so
  the store branch passes over `at_once` files, map forms' files included. `at_once` is saved, so this holds
  after an app quit too. A form opened at once reaches the agent through its wake and collect alone.
- **The wake.** In `endForm` (form-service.ts:763) `noCallWaits` becomes
  `open.callers === 0 && (open.atOnce || session.askTurn === null)`. A queued or running call for another
  form no longer silences the wake of a form opened at once. A form opened by a waiting call keeps today's
  rule, because a queued waiting call hands it back.
- **The wake text** (form-service.ts:618-632). With `type.takesRoundIds`, the texts are the pinned values
  below. Without it, they stay as now. `<heading>` is `type.heading(form)`; `<id>` is `open.record.id`.
- **The approval line in the wake (D-b).** When the wake is sent, `endForm` also makes
  `submitMessageOf(session, open, kind, body, endedBy)`. When that is not null, the wake text is the wake
  line, `\n`, then that message. `endForm` then holds every call's return (`holdAnswersUntil`) until the wake
  send settles or `MESSAGE_QUEUE_TIMEOUT_MS` passes, whichever is first. On true: `end.messagePosted = true` and
  `store.markMessagePosted(open.record)`. On false or the timeout: it stays false. Either way it calls
  `saveSubmitMessageFields(session, open, body, <that result>)`. With no message (a cancel, a type with no
  `submitMessage`, no `approves` pick), the wake is sent, nothing is held, and `messagePosted` stays false.
- **The wake's route.** `approval_posted: true` must mean a turn of the session took the approval in, so the
  classifier reads it before the agent acts on it. `chat.send` alone resolves once the message is queued while a
  turn runs (it is delivered after the turn), so it does not prove that. `createChatFormWake`'s
  `formFinishedUnheard` calls `chat.sendForReview(sessionId, { text, images: [] })`
  (`src/plugins/chat/contract.ts:860-871`): while the session's turn runs it writes into that turn as
  `sendIntoTurn` does (the route today's `Approved in form:` post takes through `sendBeforeAnswers`,
  chat-wake.ts:31-41); with no turn running it sends as `chat.send` does, and the wake starts a turn. It resolves
  true when `sendForReview` resolves a turn number, false when it resolves null or rejects (logged as now), and
  false for a session chat does not own. The forms review notice uses the same call (`src/plugins/forms/main/
  review.ts:331`).
- **Who times the wake.** `sendAheadOfAnswers` (form-service.ts:697-713) gains a first parameter
  `send: (sessionId: string, text: string) => Promise<boolean>`. The in-turn approval passes
  `session.wake.sendBeforeAnswers`; the wake with approval passes `session.wake.formFinishedUnheard`. Both get the
  same `MESSAGE_QUEUE_TIMEOUT_MS` timer.
- **A finished form read back from the store** (`takeUnreturnedFinished`'s builder, :573-582, and collect by id
  step 3) builds `messagePosted: record.message_posted`, not `false`. So a second collect of B, after C replaced
  `lastFinished`, still says `approval_posted: true` when the first did.
- **Collect with a form id** (`roundId` not null), in this order:
  1. The map holds the id: finished → settle it, return its answers. Unfinished → in a session where
     `sendsAtOnce` is true, or when `wait` is false, its `'open'` payload at once; else `presentOpen` with the
     deadline, as now.
  2. `lastFinished` has this id → `lastFinishedPayload`, as now.
  3. `store.ownedForm(session.info, roundId)`: finished and not returned → mark returned, set `lastFinished`,
     return its answers. Finished and returned → its answers again (auto-answered ones through
     `autoAnswer.payload`). `open`, held by no live session and not reported unreadable → reopen it with
     `openForm` (even when this connection showed it before), then as step 1 for an unfinished form.
  4. Else `noFormPayload()`. A form id of another owner reaches this step.
- **Collect without a form id**, in this order:
  1. and 2. The first file of `store.unreturnedFinished(session.info, session.reportedUnreadable)`, the oldest by
     finish time: when the map holds its id, settle that map form and return its answers; else build it as
     `takeUnreturnedFinished` builds it now (with `messagePosted` from the record). A finished map form always
     has such a file, so one ordered list covers the map and the store.
  3. No finished form waits: re-attach to the oldest form in the map. Where `sendsAtOnce` is true, or `wait` is
     false, return its `'open'` payload at once. Else `presentOpen` with the deadline, as now.
  4. `lastFinished` → `lastFinishedPayload`.
  5. Reopen the forms left open (02's `reopenFormsLeftOpen`) and present the first, as in step 3.
  6. Else `noFormPayload()`.

  In steps 1 and 2, `context.finishedWaiting` is the length of `store.unreturnedFinished(session.info,
  session.reportedUnreadable)` read after the returned form is marked returned. Each other payload carries 0.
- `FinishedForm` gains `formId: string`. Every payload that names a form passes
  `{ formId, finishedWaiting }`. `notShownPayload` and `noFormPayload` take none.
- **Tool session** (`src/shared/agent-forms/tool-session.ts`). `AgentFormTools` adds `takesRoundIds` to its
  `Pick`. With `type.takesRoundIds`:
  - the open tool reads `wait` as `waitArgument` does, removes the `wait` key from a copy of the args, and
    calls `session.open(argsWithoutWait, toolUseId, signal, { wait })`. So `wait` never reaches `parse`, the
    saved `args` or the fingerprint;
  - the collect tool passes `round_id` when it is a non-blank string, else null.
  Without it: the open args go through untouched with no options, and collect passes null, as now.
- `afterLoad` (form-service.ts:1855-1872), `withKnownLayouts` (round-type.ts:544-567), `agent-form-preview.ts`
  :77 and `demo-form.ts` :53 pass `options` and `roundId` through unchanged. The preview passes null.
- `chat-wake.ts` `formFinishedUnheard` resolves as "The wake's route" says. `NO_FORM_WAKE.formFinishedUnheard`
  resolves false.
- A collect without a form id that waits waits on the oldest unfinished form only, as now. It does not wake
  on another form's end.
- **`'open'` and `'draft'` on collect.** With `type.takesRoundIds`, a collect that returns an unfinished form
  without waiting (`wait` false, or a `sendsAtOnce` session) returns `'open'`: the agent sent the form to stay
  open, so it is not a deadline's answers so far. `'draft'` stays the outcome of a waiting call or collect whose
  deadline passed. Without `takesRoundIds` (primer, audio picker), a collect with `wait` false returns `'draft'`
  through `presentOpen` with 0 seconds, as now.
- Primer and audio picker: no change in behaviour. They pass no `sendsAtOnce` and set no `takesRoundIds`.
- Contract comments to update: `AgentFormSession.open` (:231-246) gains "A call with `wait` false, or any call
  of a session `sendsAtOnce` names, opens its form beside the open ones and returns at once with outcome
  `open`: it waits on no earlier call and no other form, never hands back, and never counts as waiting on its
  form." `collect` (:252-255) states both orders above. `AgentFormWake` (:187-198) states the new return.

Pinned values (plan.md, verbatim):
- Wake, submit: `The user submitted the form "<heading>" (round_id <id>) in the forms app. Call
  collect_last_round with round_id "<id>" for its answers.` Cancel uses `cancelled` in place of `submitted`.
  In code: `The user ${kind} the ${noun} "${heading}" (round_id ${id}) in the forms app. Call ${collectTool} with round_id "${id}" for its answers.`
- Reviewer variant: `Your ${noun} "${heading}" (round_id ${id}) was answered in the forms app. Call ${collectTool} with round_id "${id}" for its answers.`
- The `Approved in form:` text is what `submitMessageOf` builds now, on the lines after the wake line.
- Task 05 renders `finishedWaiting` as the end of `next`: `<n> more finished forms wait: call
  collect_last_round again.` This task only passes `n`.

GIVEN form A open from a waiting call's draft WHEN the session sends form B with `wait: false` THEN B opens
beside A and the call returns B's `open` payload with B's id at once
GIVEN a session `sendsAtOnce` names WHEN it sends A, then B THEN both open and both calls return at once
GIVEN form A finished and not returned WHEN the session sends B with `wait: false` THEN B opens and A's answers
stay for collect (no `earlier_heading`)
GIVEN B opened at once and a waiting call for C queued behind A WHEN the user submits B THEN the session gets
B's wake with B's round_id
GIVEN B opened at once WHEN the user submits B with an `approves` pick THEN the wake text carries the
`Approved in form:` lines, and once the wake send resolves true, collect of B returns `approval_posted: true`
GIVEN the wake send resolves false THEN collect of B returns `approval_posted: false`
GIVEN B's wake posted its approval and C then finished WHEN collect runs with B's id THEN it returns
`approval_posted: true` (read from the file)
GIVEN A opened before B, and the user finished A, then B WHEN collect runs with no round_id THEN it returns A with
`finishedWaiting` 1, and the next collect returns B with `finishedWaiting` 0
GIVEN A opened before B, and the user finished B, then A WHEN collect runs with no round_id THEN it returns B first
GIVEN auto-answer on in a `sendsAtOnce` session WHEN the session sends A THEN the call returns A's auto-answer
payload with the auto-answered form's round_id at once, and hands back nothing
GIVEN an at-once form B finished and not collected, before or after an app quit, WHEN a waiting call sends C
THEN C opens and B is not handed back
GIVEN A and B open WHEN collect runs with B's id THEN it waits on B (or, in a `sendsAtOnce` session, returns
B's `open` payload at once)
GIVEN a `sendsAtOnce` session with A open and nothing finished WHEN collect runs with `wait` true THEN it
returns A's `open` payload at once
GIVEN B returned earlier WHEN collect runs with B's id THEN it returns B's answers again
GIVEN a form id of another session WHEN collect runs with it THEN it returns the no-form payload

Tests:
- The existing suite passes, except the rows named here. Breaks named per test.
- `test-form-type.ts`: `TestPayload` gains `formId?: string` and `finishedWaiting?: number`, set from the
  context by `payload` and `handedBackPayload`. `TEST_FORM_TYPE` sets `takesRoundIds: true`. Existing
  assertions use `toMatchObject` or name fields; a `toEqual` on a whole payload that now fails gets the new
  fields added, and nothing else.
- form-service.test.ts, new `describe('a send at once')`, one `it.each` table "returns at once and opens beside
  the open forms: $case", rows: `wait false` beside a draft-open form; `sendsAtOnce` true with no options;
  a re-send of its own unfinished form (returns `open`, opens nothing); a re-send of its own finished form
  (returns its answers); another form finished and not returned (opens, no `earlier_heading`, collect then
  returns the finished one); its own form cancelled and finished in the map (returns its `cancelled` answers),
  then sent at once again (opens it again, pre-filled, a new `formId`). Each row asserts the outcome, `formId`,
  the presenter's shown forms and that no timer waits. Breaks: a send at once waits on the queue or swallows a
  hand-back; a cancelled form is lost on a re-send.
- Same block: `'a waiting call never hands back a form opened at once'`, an `it.each` with two rows: B sent at
  once and finished, then a waiting call for C (B in the map); and the same after a new service over the same
  store (B's file finished, unreturned, `at_once` true). Each asserts: C shows, the C call's payload has no
  `earlier_heading`, and a collect then returns B's answers. Breaks: D-c, `earlier_heading` on a form that is
  for collect, and the flag lost at an app quit.
- Same block: `'a waiting re-send of an at-once form leaves it at once'`: B sent at once; a waiting call re-sends
  B; the host cancels that call. Assert: B is still shown and its file is `open`. Breaks: a re-send turns the
  form into one a cancel abandons.
- Same block: `'with auto-answer on, returns the auto-answer at once'`, an `it.each`: `wait: false` with no form
  open (returns `autoAnswer.payload` with `formId` the new auto-answered record's id); `wait: false` re-sending
  its own unfinished open form (returns its `'open'` payload, no timer waits); another form finished and not
  returned (no hand-back). Breaks: an at-once call blocks or is handed back under auto-answer.
- Same block: `'never counts as a caller, so a host cancel of a collect on it leaves it open'`. Breaks: the
  user's half-answered form vanishes.
- Same block: `'leaves a waiting call queued behind another form waiting'`: A open from a waiting call, B sent
  at once, a waiting call for C stays queued until A finishes. Breaks: D-c's queue for waiting calls.
- `describe('the wake')` (:804): the `it.each` table gains rows, each with its expected wake list:
  "opened at once, submitted with a call for another form queued" → B's wake; "opened at once, submitted while
  a collect on it waits" → none. The row "submitted with a call for another form queued" keeps `[]`. The texts
  `SUBMITTED_TEXT`, `CANCELLED_TEXT` become the round_id texts with the test form's id. Breaks: another form's
  call silences a wake, or the wake names no form.
- `describe('the wake')`: new `'carries the approval line and marks it posted once the wake is sent'` and a row
  for a failed send → `approval_posted` false. Uses a test type with `submitMessage`. Breaks: D-b.
- `describe('the wake')`: new `'releases the held calls when the wake send never settles'`: the fake wake's
  `formFinishedUnheard` never resolves; a waiting call for another form is held; advance the fake timers by
  `MESSAGE_QUEUE_TIMEOUT_MS`. Assert: the held call returns; collect of B returns `approval_posted` false; the
  type's `submitMessageSent` was called with `queued` false. Breaks: a lost wake holds every call for good.
- `describe('the wake')`: new `'a wake with no approval message holds nothing'`: B opened at once, the user
  cancels it (`submitMessageOf` null); the fake wake never resolves. Assert: the wake was sent once, and a
  waiting call for C runs without advancing any timer. Breaks: a plain wake delays every call by the timeout.
- `describe('the wake')`: new `'a replay from the store keeps approval_posted'`: B's wake resolves true; C is
  opened at once and finished, replacing `lastFinished`; collect by B's id. Assert: `approval_posted` true, and
  B's file holds `message_posted: true`. Breaks: the agent asks for an approval it already has.
- `describe('collect')` (:426): new `it.each` "with a round id returns $case": an open form (waits), an open
  form in a `sendsAtOnce` session (`open` at once), an open form with `wait` false (`open` at once, not
  `draft`), a finished form, a returned form again, a form left open by an earlier run (reopens it), an `open`
  file held by another live session's map (no form), an `open` file reported unreadable (no form), another
  session's id (no form). Breaks: collect returns the wrong form, or takes a form a live session holds.
- `describe('collect')`: new `'without a round id returns finished forms oldest first, counting the rest'`, an
  `it.each` with two rows: A and B finish in open order (A, then B); and in the reverse (B, then A, so B comes
  first). Each asserts the first collect's form id with `finishedWaiting` 1, then the second's with 0. Breaks:
  forms handed out in open order, the second finished form lost, or the count wrong.
- `describe('collect')`: new `'without a round id puts a store file before a later map form'`: a file left
  finished by an earlier run, then a map form finished later. Assert: the file's form comes first. Breaks: the
  map form jumps ahead of an older finished file.
- `describe('collect')`: new `'with wait false and no takesRoundIds returns draft, as now'` (a test type without
  `takesRoundIds`). Breaks: primer or audio picker get an `open` they cannot word.
- `describe('collect')`: new `'in a sendsAtOnce session returns the open form at once whatever wait says'`.
  Breaks: a manager blocks in collect.
- round-type.test.ts :545 `'sends no approval when no call waits on the round, and its collect says none was
  posted'` becomes `'posts the approval in the wake when no call waits on the round, and its collect says it
  was posted'`: `unheard[0][1]` contains `Approved in form`; `approval_posted` is true. `recordingWake`
  (:399-420) resolves `formFinishedUnheard` true. Breaks: D-b.
- tool-session.test.ts: one `it.each` table "with takesRoundIds $case": `wait: false` stripped and passed as
  `{ wait: false }`; no `wait` passed as `{ wait: true }`; collect `round_id` passed; blank `round_id` passed
  as null. One row without `takesRoundIds`: args untouched, no options, collect gets null. Breaks: `wait`
  reaches the saved args, or primer gets a `wait`.
- chat-wake.test.ts: the `it.each` at :37 and the test at :52 assert the resolved boolean, the fake chat's
  `sendForReview` standing in for both routes: a running turn takes it in (resolves that turn's number) → true;
  an idle session's next turn takes it in (resolves the next turn's number) → true; `sendForReview` resolves
  null → false; it rejects → false, logged; a session chat does not own → false, `sendForReview` not called.
  Each row also asserts `send` was not called. Breaks: a failed or merely queued wake reports the approval
  posted.
- form-store.test.ts and memory-form-store.test.ts: the `newestUnreturnedFinished` tests become
  `unreturnedFinished` rows (oldest first by `finished`, a row where `updated` and `finished` disagree, a file
  with no `finished` sorting by `updated`, excluding ids, owner only); new rows for `ownedForm` (own form, other
  owner's id → null); new rows that `create` with `atOnce` true, `finish` and `markMessagePosted` round-trip
  `at_once`, `finished` and `message_posted` through a file read back, and a file without them reads false,
  null and false. Breaks: collect counts or returns another owner's form; the flags lost at an app quit.

Changelog: A session can send a form that returns at once and stays open beside its other forms. When the user
finishes it, the app wakes the session with the form's round_id, and the wake carries any `Approved in form:`
line.

Done when: `npm run typecheck` passes; the tests above pass; `grep -n "newestUnreturnedFinished" src/` prints
nothing. The live check of a wake into a real session goes to task 09 (Final verification).

Commit: one commit for the group.

## Proof

Commit 694583da · proof: diff read of the at-once, collect-by-id and collect-oldest paths; Produces present ('open' outcome, AgentFormPayloadContext, takesRoundIds, collect roundId, sendsAtOnce); typecheck; full suite 22434 pass, 1 node-files watch flake (passes alone, untouched) · concerns: typecheck forced call-site edits outside Files (round-type.ts payload annotation, round/mcp-wording/primer/picker/preview tests); collectFormById may reopen a file whose fingerprint another open form already holds (duplicate show); auto-answered record sets finished = created; ChatFormWakeTarget drops send, gains sendForReview; chat-wake has 4 rows (running vs idle turn indistinguishable in the fake); seven wait-false collects now expect 'open'
