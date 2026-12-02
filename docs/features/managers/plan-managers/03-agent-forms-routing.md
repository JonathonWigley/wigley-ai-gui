# 03 — Agent-forms routing and owning session

Status: done
Type: Task
Rung: deep · changes the shared form lifecycle (holds, moves between sessions, an agent finish) and the saved-form format
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/contracts/agent-forms.ts` · modify `src/shared/agent-forms/form-service.ts` ·
           modify `src/shared/agent-forms/channel-presenter.ts` · modify `src/shared/agent-forms/form-store.ts` ·
           modify `src/shared/agent-forms/memory-form-store.ts` · modify `src/shared/agent-forms/test-form-type.ts` ·
           modify `src/plugins/primer/page/primer-events.ts` · modify `src/plugins/audio-picker/page/start.ts` ·
           modify `src/plugins/primer/page/test-primers.ts` · modify `src/plugins/audio-picker/page/test-pickers.ts` ·
           test `src/shared/agent-forms/form-service.test.ts` · test `src/shared/agent-forms/channel-presenter.test.ts` ·
           test `src/shared/agent-forms/form-store.test.ts` · test `src/plugins/forms/main/confirm.test.ts` ·
           test `src/plugins/forms/page/start.test.ts`
Bookkeeping: add this task's own line to `CHANGELOG.md` (Decisions, the changelog bullet)
Consumes:  nothing from another task. It builds on `createAgentFormService` (`src/shared/agent-forms/form-service.ts`),
           `AgentFormPresenter` and `PresentedAgentForm` (`src/contracts/agent-forms.ts`) and
           `createAgentFormChannelPresenter` (`src/shared/agent-forms/channel-presenter.ts`).
Produces:  in `src/contracts/agent-forms.ts`:
           - `PresentedAgentForm<Form, Body>.ownerSessionId: string` (`sessionId` stays, now "the session whose popup shows the form")
           - `PresentedAgentForm<Form, Body>.ownerLabel: string` — `formLabel(projectDir, heading)` of the owner and
             the shown form, also when `label` is a route's label
           - `interface AgentFormRoute { presentIn: string; label: string; hold: boolean }`
           - `interface AgentFormRouting<Form> { routeOf(ownerSessionId: string, form: Form): AgentFormRoute | null;
             onChanged(listener: () => void): Disposable; held(form: HeldAgentForm<Form>): void }`
           - `interface HeldAgentForm<Form> { formId: string; ownerSessionId: string; form: Form }`
           - `type AgentFormAnsweredBy = 'user' | 'reviewer'`
           - `AgentFormType.payload(form, outcome, body, messagePosted, answeredBy: AgentFormAnsweredBy)` and
             `AgentFormType.handedBackPayload(form, outcome, body, messagePosted, answeredBy: AgentFormAnsweredBy)`
           - `interface AgentFormHolds<Form, Body> { heldForm(formId: string): HeldAgentForm<Form> | null;
             present(formId: string, form: Form, draft: Body | null): 'shown' | 'not-held';
             finishHeld(formId: string, body: Body): 'finished' | 'not-held' }`
           in `src/shared/agent-forms/form-service.ts`:
           - `AgentFormServiceDeps<Form, Body, Payload>.routing?: AgentFormRouting<Form>`
           - `createAgentFormService(deps): AgentFormService<Payload> & AgentFormHolds<Form, Body>`
           in `src/shared/agent-forms/form-store.ts`:
           - `SavedAgentForm.answered_by: AgentFormAnsweredBy`
           - `AgentFormStore.finish(record, outcome, body, answeredBy?: AgentFormAnsweredBy): void` (default `'user'`)
           and these rules 06 builds on:
           - `formId` is the page's round id and the saved form's file name `<formId>.json` in the store's folder.
           - A held form calls no `presenter.show`. Its move to shown calls `presenter.show`. Its end calls
             `presenter.close(formId)` once, as a shown form's does; that includes a held form that never showed.
           - `routing.held` runs once when a form becomes held, and once more each time a route change moves a
             held form to a new `presentIn` while the new route still says `hold: true`.
Decisions:
- Names: the generics are `Form` and `Body`, as the repo names them. The shapes are plan.md's File Structure, word
  for word (plan decision).
- `AgentFormHolds` (plan decision, Ruling R4): the service's type `AgentFormService<Payload>` has no `Form` or
  `Body`, and `afterLoad` and forms' `withKnownLayouts` wrap it. So `heldForm`, `present` and `finishHeld` go in
  their own interface, and only `createAgentFormService` returns them. Leave `AgentFormService`, `afterLoad` and
  `withKnownLayouts` as they are; task 06 calls the three members on the unwrapped result.
- Every rule keeps keying on the owner: the session context whose `open` the form is. One open form per owner, the
  deadline, the draft payload, re-attach by fingerprint, hand-back, auto-answer, the wake and the `submitMessage`
  (`Approved in form:` lines) into the owner's turn do not change (plan decision).
- `showForm` with `routing` present asks `routing.routeOf(ownerSessionId, form)`:
  - `null`, or no `routing` dep: show as today. `sessionId` and `ownerSessionId` are both the owner's id, and `label`
    is `formLabel(projectDir, heading)`.
  - `hold: false`: show with `sessionId: route.presentIn`, `ownerSessionId` the owner's id, `label: route.label`.
  - `hold: true`: call no `presenter.show`. Mark the open form held. Call `routing.held({ formId, ownerSessionId,
    form })` once, and only once `session.open` holds the form, so a `held` handler that calls `heldForm(formId)`
    finds it (drafter, from `openParsedForm` setting `session.open` after `openNewForm` returns).
  - The same rule applies to the form a collect reopens (`reopenFormLeftOpen`).
  - Every `presenter.show` sets `ownerLabel` to `formLabel(projectDir, heading)` of the owner's project and the form
    it shows, whatever the route (drafter, from Ruling C6: the close guard's texts name the form by its own heading).
- A held form's end calls `presenter.close(formId)` once, as a shown form's does (`closeInWindow` keeps calling it).
  A held form's move to shown calls `presenter.show`. So a routing owner can track its held forms from `held`,
  `show` and `close` alone (drafter: plan.md gives the routing no "no longer held" callback).
- A re-send of a held form by its owner re-attaches by fingerprint and stays held: no second `held` call and no
  `show`. A deadline returns the draft and the form stays held.
- `heldForm(formId)`: the open form with this id in a live session, when it is held, not ended and not closed, as
  `{ formId, ownerSessionId, form }`; else `null`.
- `present(formId, form, draft)`:
  - Returns `'not-held'` and does nothing when `heldForm(formId)` is `null`, or the service has detached.
  - Else it asks `routing.routeOf(owner, form)` again. It shows in `route.presentIn` with `route.label`, also when
    the route says `hold: true`. With a `null` route it shows in the owner with `formLabel(...)`.
  - The open form's form becomes the given `form` (the reviewer's edited copy; the caller keeps the item structure).
    `type.readBody`, `type.payload`, `type.submitMessage` and the saved last-finished form use it from now on.
    The saved record keeps the owner's `args` and fingerprint, so the owner's re-send still re-attaches.
  - The shown `draft` is the given `draft`, or, when it is `null`, the draft the form opened with (its pre-fill, or
    `null`). The open form's `latestBody` becomes `type.readBody(form, shownDraft ?? {})`. `present` writes no
    file: the first page draft saves it.
  - Returns `'shown'`. The form is no longer held.
- `finishHeld(formId, body)`:
  - Returns `'not-held'` and does nothing when `heldForm(formId)` is `null`, or the service has detached.
  - Else it ends the form as the user's submit does (`endForm` with kind `'submitted'` and
    `type.readBody(form, body)`), with a new `endedBy` value `'reviewer'`. Returns `'finished'`.
  - No submit message is sent: `submitMessageOf` stays true only for `'user'`.
  - The store writes the file with `answered_by: 'reviewer'` (`store.finish(record, 'submitted', body, 'reviewer')`).
    Every other finish writes `answered_by: 'user'`.
  - Every payload that carries these answers passes `answeredBy: 'reviewer'`: the waiting call's, a collect's, a
    replay's and a hand-back's. A form a later app run finds unreturned on disk reads `answeredBy` from
    `answered_by`; a file with no such field (written before this change) reads `'user'`. Every other payload
    passes `'user'`, drafts included.
  - So the fact travels with the finish: `FormFinish` gains `answeredBy: AgentFormAnsweredBy`, which `endForm` sets
    (`'reviewer'` for `endedBy: 'reviewer'`, else `'user'`). `FinishedForm` gains `answeredBy`: `settle` copies it
    from the end, `takeUnreturnedFinished` reads it from `record.answered_by`, and the auto-answer's
    `lastFinished` sets `'user'`. `openFormPayload`, `finishedPayload` and `handedBackFinishedPayload` pass it as
    the fifth argument. `isUserSubmitted` does not change: a re-send of a form the reviewer finished gets those
    answers again, marked `'reviewer'`.
  - One field for "who answered" (plan decision, Ruling R2): the saved field is `answered_by`, the type is
    `AgentFormAnsweredBy`, and forms' round payload (task 06) writes `answered_by: 'reviewer'` from the
    `answeredBy` parameter. No other name for this fact exists.
  - With no call waiting, the owner is woken as for the user's finish, with this text:
    `Your ${noun} "${heading}" was answered in the forms app. Call ${collectTool} for its answers.`
    (drafter: without it a worker whose call returned a draft never learns the answers).
- `endedBy` becomes `'user' | 'sessionClose' | 'reviewer'`. The closing session's cancel still wakes nothing.
- Route change: `createAgentFormService` calls `routing.onChanged(listener)` once and keeps the Disposable. Nothing
  disposes it: the routing's owner drops its listeners at its own stop. After a detach the listener does nothing.
  On each change, for each live, not-ended session whose open form has no end and is not closed:
  - held, new route `null`: show in the owner with `formLabel(...)`.
  - held, new route `hold: false`: show in `route.presentIn` with `route.label`.
  - held for X, new route `hold: true` with `presentIn` X: stay held. No second `held` call.
  - held for X, new route `hold: true` with `presentIn` Y not equal to X: stay held, and call `routing.held({ formId,
    ownerSessionId, form })` once more, so the routing's owner tells the new presenting session (drafter, from the
    06 cold read: without it the slot keeps X and Y never hears of the round). The open form keeps the `presentIn`
    it is held for (for example `heldFor: string | null`) to tell X from Y.
  - shown in X, new place (`route?.presentIn ?? owner id`) equal to X: do nothing.
  - shown in X, new place Y not equal to X: `presenter.close(formId)`, then `presenter.show` in Y with the new
    label (`route.label`, or `formLabel(...)` for `null`). The shown form is the open form's current form, and the
    shown draft is its `latestBody`. A shown form never goes back to held, even when the new route says `hold: true`.
  - Each `show` gets a fresh `formListener(session, open)`; the form's waiters and callers stay as they are.
  - Edits the user typed and the page has not saved yet move with the form (Ruling C5). Main does not wait for
    them: `latestBody` holds what the page saved last. The page keeps the unsaved edits of a form main closes and
    shows again under the same `formId`, and saves them into the moved form (task 04, `src/shared/page/session-forms.ts`).
    So the moved form opens with the user's latest edits once 04 lands; until then it opens at the last saved draft.
  - A presenting session's close (Ruling C4): the close guard keys on the owner, so the presenting session may
    close while a form it shows is open or sending. The routing's owner ends the route at that close (task 05), so
    the route change moves the form to its owner's popup (new place: the owner's id). A finish the page already
    sent reaches the moved form, since main finds it by `formId`.
- Channel presenter (`createAgentFormChannelPresenter`):
  - `mark` targets `form.sessionId` (the popup's session). Its text is
    `markText(sessions.label(form.ownerSessionId) ?? form.label)`, so a reviewer's row reads "Form from <owner>"
    (drafter: `markText` already words it "… from <label>").
  - `release` stays on `entry.form.sessionId`, and `close(formId)` calls it only when no other open form the
    presenter holds has that `sessionId`. Today the close guard covers the form that releases, since a session
    owns its popup's one form. After this task a presenting session owns none of the forms its popup shows, so
    `refusal` of that session is null and a release while a second form shows would close a connected row
    (`sessions.release`, `src/plugins/sessions/main/session-list.ts`). Count the open forms by `form.sessionId`
    beside `openFormsOf` (drafter, from the 03 cold read).
  - The close guard's `refusal(sessionId)` and `cancelHold(sessionId)` act only on open forms whose
    `ownerSessionId` is `sessionId`. Their texts name `form.ownerLabel` in place of `form.label`, so a routed
    form's refusal reads `Finish or cancel <project> · <heading>'s form first`, never `Form from <owner>` (Ruling
    C6): `refusalFor` and the `closing the session cancels ${…}` log line. For an unrouted form the two labels are
    the same, so today's texts do not change.
  - `mayStop` does not change.
- Primer and the audio picker build their services with no `routing` in this task. Only the `ownerSessionId` field
  reaches them. Two page files build a `PresentedAgentForm` from page state: `presentedOf`
  (`src/plugins/primer/page/primer-events.ts`) and `activePicker` (`src/plugins/audio-picker/page/start.ts`). Set
  `ownerSessionId` to the state's `sessionId` there; task 04 changes it to the state's own `ownerSessionId`. Set
  `ownerLabel` to the state's `label` there: no page reader reads it, and the page keeps no owner label.
- Every other `PresentedAgentForm` literal in tests (`FORM` and `formLabelled` in `channel-presenter.test.ts`, the form
  at `confirm.test.ts:268`, `openForm` and `threeQuestionForm` in `src/plugins/forms/page/start.test.ts`,
  `presentedPrimer`, `presentedPicker`, and any other that typecheck names) gets `ownerSessionId` equal to its
  `sessionId` and `ownerLabel` equal to its `label`.
- Comments: `PresentedAgentForm.sessionId` says "The app's id for the session whose popup shows the form",
  `ownerSessionId` says "The app's id for the session that opened the form; every rule of the form keys on it", and
  `ownerLabel` says "`project · heading` as the owner's own popup labels the form; the close guard's texts name it".
  `AgentFormSession`'s first line says the app keeps at most one open form of a type per owning session.
- `TEST_FORM_TYPE.payload` adds `answeredBy: 'reviewer'` to its payload when `answeredBy` is `'reviewer'`, and
  nothing when it is `'user'` (`TestPayload.answeredBy?: 'reviewer'`). `handedBackPayload` does the same.
- Changelog (Ruling C12): this task adds its own line to `CHANGELOG.md` under `## Unreleased` › `### Added`, so
  `npm run lint`'s changelog check passes without task 01. The main agent makes this edit at the group's commit
  (`Bookkeeping:`); the worker leaves `CHANGELOG.md` alone. Add the `### Added` heading when it is not there yet; a
  wave-mate's line may already sit under it. The line, verbatim:
  ``- Saved agent forms record who answered them in `answered_by`: `user`, or `reviewer` for a form another session answered.``

GIVEN no `routing` dep WHEN a form opens THEN it shows with `sessionId` and `ownerSessionId` both `'app-1'`
GIVEN a route `{ presentIn: 'app-m', label: 'Form from worker', hold: false }` WHEN a form opens THEN it shows in `'app-m'` with that label, owned by `'app-1'`
GIVEN a route with `hold: true` WHEN a form opens THEN nothing shows and `held` gets `{ formId, ownerSessionId: 'app-1', form }` once
GIVEN a held form WHEN its owner sends it again THEN the call re-attaches, nothing shows and `held` is not called again
GIVEN a held form WHEN the deadline passes THEN the call returns a draft and `heldForm` still returns the form
GIVEN a held form WHEN the owner asks another form THEN that call waits until the held form ends
GIVEN a held form WHEN the host cancels its only call THEN `presenter.close(formId)` runs and `heldForm` returns null
GIVEN a held form WHEN `present` runs with an edited form and a draft THEN it shows in the route's session with that form and draft, and the user's submit returns the payload of the edited form to the owner's call
GIVEN a type with a `submitMessage` WHEN the user submits a presented form THEN the message goes to the owner's id
GIVEN an unknown id, a shown form or an already presented form WHEN `present` or `finishHeld` runs THEN it returns `'not-held'` and shows or ends nothing
GIVEN a held form and a waiting call WHEN `finishHeld` runs THEN the call returns the body marked `answeredBy: 'reviewer'`, the file reads `answered_by: 'reviewer'`, no submit message is sent, and `presenter.close(formId)` runs
GIVEN a held form whose call returned a draft WHEN `finishHeld` runs THEN the owner is woken with the reviewer text and a collect returns the answers marked `answeredBy: 'reviewer'`
GIVEN a held or shown form WHEN the route changes THEN it moves as the route-change table says
GIVEN a held form WHEN the route moves its hold to another session THEN `held` is called once more
GIVEN a form the reviewer finished WHEN a re-send, a hand-back or a later app run returns its answers THEN the payload says `answeredBy: 'reviewer'`
GIVEN a held route WHEN a collect reopens a form an earlier connection left open THEN nothing shows and `held` is called once
GIVEN a form shown in `'app-m'` owned by `'app-1'` WHEN the channel presenter shows it THEN `mark` targets `'app-m'` with the owner's label, `refusal('app-1')` refuses with the owner's label, `refusal('app-m')` allows, and `cancelHold('app-m')` cancels nothing
GIVEN two forms shown in `'app-m'` WHEN the first closes THEN `'app-m'` is not released; WHEN the second closes THEN it is

Tests:
- In `form-service.test.ts`, a new `describe('routing', …)` after `describe('the wake', …)`. Give `newService` an
  optional `routing` (and, for the submit-message row, a `type` and `wake`). The fake routing holds a current route,
  records `held` calls, and has `change(route)` that sets the route and calls every `onChanged` listener. Owner id
  `'app-1'`, `SESSION` info (`projectDir: '/work/wigley'`), `NAMING_ARGS` and `PLACEMENT_ARGS` as the file has them.
  Constants: `SHOWN_ROUTE = { presentIn: 'app-m', label: 'Form from worker', hold: false }`,
  `HELD_ROUTE = { presentIn: 'app-m', label: 'Form from worker', hold: true }`,
  `REVIEWED = { heading: 'Naming decisions, reviewed', items: ['module_a or module_b'] }`.
  - `it.each` `shows a form where its route says: $case` — catches a form shown in the wrong session or held when it
    should show. Rows: no routing dep → shown `[{ sessionId: 'app-1', ownerSessionId: 'app-1', label:
    'wigley · Naming decisions' }]`, held `[]`; route `null` → the same; `SHOWN_ROUTE` → shown `[{ sessionId: 'app-m',
    ownerSessionId: 'app-1', label: 'Form from worker' }]`, held `[]`; `HELD_ROUTE` → shown `[]`, held
    `[{ formId: <id>, ownerSessionId: 'app-1', form: parse(NAMING_ARGS) }]`. Assert `presenter.shown` mapped to those
    three fields.
  - `it.each` `a held form keeps its owner's rules: $case` — catches a held form that drops the owner's queue, deadline
    or cancel. Rows: re-send (two opens of `NAMING_ARGS`: `presenter.shown` empty, one `held` call); deadline
    (`expireDeadline()`: outcome `'draft'`, `heldForm(id)` not null); another form (`PLACEMENT_ARGS` call unsettled
    until `finishHeld(namingId, body('done'))`, then a second `held` call names the placement form); host cancel
    (abort the only call: `presenter.closed` is `[namingId]`, `heldForm(namingId)` is `null`).
  - `present shows the held form with the reviewer's form and draft, and the owner's call gets its answers` — catches
    a payload built from the owner's own form. `present(id, REVIEWED, body('manager pick'))` returns `'shown'`;
    `presenter.latest()` is `{ formId: id, sessionId: 'app-m', ownerSessionId: 'app-1', label: 'Form from worker',
    form: REVIEWED, draft: body('manager pick') }`; `presenter.submit(id, body('user pick'))`; the open call returns
    `{ outcome: 'submitted', heading: 'Naming decisions, reviewed', note: 'user pick' }`; `heldForm(id)` is `null`.
  - `present with no draft shows the draft the form opened with` — `present(id, REVIEWED, null)`: shown `draft` is
    `null` when nothing was saved earlier.
  - `the submit message of a presented form goes into its owner's turn` — type `{ ...TEST_FORM_TYPE, submitMessage:
    (_form, b) => \`Approved in form: ${b.note}\` }`, a wake whose `sendBeforeAnswers` records `[sessionId, text]` and
    resolves `true`; after `present` and `presenter.submit(id, body('ship it'))` the record is
    `[['app-1', 'Approved in form: ship it']]`. After `finishHeld` instead, it is `[]`.
  - `it.each` `present and finishHeld refuse a form that is not held: $case` — rows: unknown id `'nope'`; a form shown
    by `SHOWN_ROUTE`; a held form after one `present`. Each returns `'not-held'`; `presenter.shown` and
    `presenter.closed` do not change.
  - `finishHeld returns the agent's answers to the waiting call, marked as the agent's` — catches an agent finish
    read as the user's. Call returns `{ outcome: 'submitted', heading: 'Naming decisions', note: 'done', answeredBy:
    'reviewer' }`; `(await savedFile(id)).answered_by` is `'reviewer'`; `presenter.closed` is `[id]`.
  - `finishHeld after the call returned a draft wakes the owner and a collect returns the agent's answers` — `wakes`
    is `[['app-1', 'Your form "Naming decisions" was answered in the forms app. Call collect_last_form for its
    answers.']]`; `collect(false, live())` returns the payload with `answeredBy: 'reviewer'`.
  - `it.each` `every later return of the reviewer's answers keeps the mark: $case` — catches a replay, a hand-back
    or a restart that reads the reviewer's answers as the user's (each is its own path: `lastFinishedPayload`,
    `handedBackFinishedPayload`, `takeUnreturnedFinished`). Rows, each after `finishHeld(id, body('done'))`:
    replay — a second `open(NAMING_ARGS)` returns `{ outcome: 'submitted', heading: 'Naming decisions', note:
    'done', answeredBy: 'reviewer' }`; hand-back — the call returned a draft first, then `open(PLACEMENT_ARGS)`
    returns the payload with `note: 'done'`, `earlier_heading: 'Naming decisions'` and `answeredBy: 'reviewer'`.
    Two more rows use no hold: `saveEarlier` (give it a last parameter `answeredBy: AgentFormAnsweredBy = 'user'`,
    passed to `store.finish`) saves a submitted `NAMING_ARGS` form with `answeredBy` `'reviewer'`, and a fresh
    session's `collect(false, live())` returns `answeredBy: 'reviewer'`; the same with `'user'` returns a payload
    with no `answeredBy` key.
  - `a collect reopens a form left open into a hold` — catches the collect path showing a routed form. With
    `HELD_ROUTE`, `saveEarlier(NAMING_ARGS, 'open', HALF_BODY)`, then a fresh session's `collect(false, live())`:
    `presenter.shown` is `[]`, `held` was called once with that record's id as `formId`, and the payload is
    `outcome: 'draft'`.
  - `it.each` `moves an open form when its route changes: $case` — catches a form left in a closed route or shown
    twice. Each row opens `NAMING_ARGS` under a first route, then `change(next)`, and asserts the new `presenter.shown`
    entries (`sessionId`, `ownerSessionId`, `label`), the new `presenter.closed` ids and the `held` count. Rows:
    held → `null`: shown `[app-1, app-1, 'wigley · Naming decisions']`, closed `[]`, held 1;
    held → `SHOWN_ROUTE`: shown `[app-m, app-1, 'Form from worker']`, closed `[]`, held 1;
    held → `HELD_ROUTE` again: shown `[]`, closed `[]`, held 1;
    held → `{ ...HELD_ROUTE, presentIn: 'app-n' }`: shown `[]`, closed `[]`, held 2, the second call naming the
    same `formId`;
    shown in `app-m` → `null`: closed `[id]`, shown `[app-1, app-1, 'wigley · Naming decisions']`;
    shown in `app-m` → `{ presentIn: 'app-n', label: 'Form from w2', hold: true }`: closed `[id]`, shown
    `[app-n, app-1, 'Form from w2']`;
    shown in `app-m` → `SHOWN_ROUTE` again: shown `[]`, closed `[]`;
    presented with `REVIEWED` and draft `body('manager pick')` → `null`: closed `[id]`, shown in `app-1` with `form:
    REVIEWED` and `draft: body('manager pick')`;
    a finished form → `null`: nothing; after `detach()` → `null`: nothing.
- In `channel-presenter.test.ts`, one test `a form shown in another session marks that session and is guarded by its
  owner` — catches the close guard or the cancel landing on the popup's session, or a refusal that names the
  route's label. Show `{ ...FORM, sessionId: 'app-m', ownerSessionId: 'app-1', label: 'Form from gamma 2' }`
  (`ownerLabel` stays `FORM`'s `'wigley-ai-gui · Pick a theme'`) with labels `app-1 → 'gamma 2'`: `calls` start
  `['mark app-m', …]`, the mark text is `'Round from gamma 2'`, `refusal('app-1')` is `"Finish or cancel
  wigley-ai-gui · Pick a theme's round first"`, `refusal('app-m')` is `null`, `cancelHolds('app-m')` cancels nothing
  and `cancelHolds('app-1')` cancels it once, and its close logs `release app-m`.
- In `channel-presenter.test.ts`, one test `releases a presenting session only once its last form closes` — catches
  a connected row closed while a second form still shows in it. Show two forms in `'app-m'` (form ids `f1` and `f2`,
  owners `'app-1'` and `'app-2'`). Close `f1`: `calls` holds no `release app-m`. Close `f2`: `calls` ends on
  `release app-m`, once.
- In `form-store.test.ts`: add `answered_by: 'user'` to the expected file of `writes the saved-form fields retro
  reads`, and one test `finish by the reviewer writes answered_by and reads it back` — `finish(record, 'submitted',
  withNote('done'), 'reviewer')`; the file and a reload read `answered_by: 'reviewer'`; a file with no
  `answered_by` reads back as `'user'`.
Self-test: none. No plugin routes forms in this task, so the app shows no new behaviour; tasks 05 and 06 wire it.
Approach: keep the held and shown state on the service's `OpenForm`, for example `shownIn: string | null` (null while
held), `heldFor: string | null` (null while shown) and the draft it opened with. `heldForm`, `present` and
`finishHeld` find the form by id through `liveSessions`.
Done when: compiles (`npm run typecheck`), `npm run lint` passes (this task's own changelog line satisfies the
changelog check), the tests above pass
Commit:    one commit for the group

## Proof

Commit 9ff4cc52 · proof: diff read: every Produces item present (PresentedAgentForm owner fields, AgentFormRoute/Routing/HeldAgentForm, AgentFormHolds, answeredBy, answered_by); wave 1 typecheck passes · concerns: eight caller test files outside Files gained 'user' and owner fields; formatting needs lint:fix; it.each rows with expects in closures; a moved form re-shows at its last saved draft until 04
