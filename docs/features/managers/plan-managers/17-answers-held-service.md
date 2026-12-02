# 17 — Answers held for review in the shared agent-forms service

Status: done
Type: Task
Rung: deep · it adds a third state to an open form in the shared agent-forms service (shown, held, answers held),
which changes the form's route moves, its end and the saved-form format
Wave: 7 · Depends on: 16
Plan: [plan.md](plan.md)

Pattern: the before-user review hold in `src/shared/agent-forms/form-service.ts`: `findHeld`, `presentHeld`,
`finishHeld`, `holdFor`, `followRoute` and `formListener`. Read them, the `AgentFormHolds` and `AgentFormRouting`
comments in `src/contracts/agent-forms.ts`, and `src/shared/agent-forms/presenter-routing.ts` before you start.

Files:     modify `src/contracts/agent-forms.ts` ·
           modify `src/shared/agent-forms/form-service.ts` · test `src/shared/agent-forms/form-service.test.ts` ·
           modify `src/shared/agent-forms/form-store.ts` · test `src/shared/agent-forms/form-store.test.ts` ·
           modify `src/shared/agent-forms/memory-form-store.ts` · test `src/shared/agent-forms/memory-form-store.test.ts` ·
           modify `src/shared/agent-forms/presenter-routing.ts` · test `src/shared/agent-forms/presenter-routing.test.ts`
Consumes:  ← 16 (`src/contracts/presenter-route.ts`): `PresenterRoute { presentIn: string; reviews: boolean; hooks:
           readonly PresenterHook[] }`
           From the tree (`src/contracts/agent-forms.ts`): `AgentFormRoute { presentIn: string; label: string; hold:
           boolean }`, `HeldAgentForm<Form> { formId: string; ownerSessionId: string; form: Form }`,
           `AgentFormRouting<Form>`, `AgentFormHolds<Form, Body>`, `AgentFormListener<Body>`; in `form-store.ts`:
           `SavedAgentForm`, `AgentFormStore`, `openRecord`, `savedFormFrom`; in `presenter-routing.ts`:
           `presenterRouting<Form>(deps)`
Produces:  in `src/contracts/agent-forms.ts` (21 consumes each):
           - `AgentFormRoute.holdAnswers: boolean`
           - `interface HeldAgentAnswers<Form, Body> extends HeldAgentForm<Form> { body: Body }`
           - `interface AgentFormRouting<Form, Body = unknown>`, which gains
             `answersHeld(answers: HeldAgentAnswers<Form, Body>): void`
           - `AgentFormHolds<Form, Body>` gains
             `heldAnswers(formId: string): HeldAgentAnswers<Form, Body> | null`,
             `releaseAnswers(formId: string): 'released' | 'not-held'` and
             `returnAnswers(formId: string, form: Form, callouts: unknown): 'shown' | 'not-held'`
           - `AgentFormServiceDeps<Form, Body, Payload>.routing?: AgentFormRouting<Form, Body>`
           in `src/shared/agent-forms/presenter-routing.ts` (21 consumes it):
           - `presenterRouting<Form, Body = unknown>(deps: { routes: PresenterRoutes; label(ownerSessionId: string):
             string; hold?(route: PresenterRoute): boolean; held?(form: HeldAgentForm<Form>): void;
             onHoldChanged?(listener: () => void): Disposable; holdAnswers?(route: PresenterRoute): boolean;
             answersHeld?(answers: HeldAgentAnswers<Form, Body>): void }): AgentFormRouting<Form, Body>`
           in `src/shared/agent-forms/form-store.ts`:
           - `interface SentBackAnswers { at: number; body: unknown; callouts: unknown }`
           - `SavedAgentForm.sent_back: SentBackAnswers[]`
           - `AgentFormStore.sentBack(record: SavedAgentForm, body: unknown, callouts: unknown): void`
Decisions:
- **Why** (the user's form flow, Ruling 3517 Q1, rule 10): a form a presenting session reviews (task 06) shows to the
  user. When the route says so, the user's submit no longer ends the form. The answers wait for the presenting
  session's agent. That agent releases them unchanged to the owner's waiting call, or returns the form to the user with
  callouts; the user's next submit waits again. Task 21 builds the forms side (the hand-off, the two tools, the
  callout on the page). This task builds the generic state in the service. The service names no review tool, no
  manager and no worker (plan boundary rule).
- **Where the state lives** (drafter): in the service, as a third state of an open form beside `shownIn` and
  `heldFor`. Reason: the service owns the form's route moves (`followRoute`), its end (`endForm`) and its saved record.
  A presenter wrapper that swallows the submit cannot release correctly on a route change: `followRoute` would close
  and show again a form the wrapper had just finished.
- **The owner's waiting call** (decided earlier): it keeps waiting while the answers are held. No new timeout. Its
  soft deadline works as for any open form: it returns outcome `draft` with the form's latest body (the held answers),
  and the owner re-attaches with `collect_last_round`.
- **Contract comments**: `AgentFormRoute.holdAnswers` — "with it, a user's submit in `presentIn`'s popup waits there
  for review before the form ends". `AgentFormRouting.answersHeld` — "runs once each time a submit is held; the
  form's popup has closed". `heldAnswers` — "the form whose submit waits for review, with the submitted body, while it
  is open and its session live, else null". `releaseAnswers` — "ends the form submitted with the held body, answered
  by the user". `returnAnswers` — "records `callouts` with the held body in the saved form, then shows `form` where its
  route says now, with the held body as its draft".
- **The service** (`form-service.ts`):
  - `OpenForm` gains `answersHeldFor: string | null` (the session the answers wait for; null when none wait) and
    `heldBody: Body | null`. `openForm` sets both to null.
  - `formListener(...).finish(end)`: after the existing `open.end !== null || open.closed` check, when `end.kind ===
    'submitted'`, `open.shownIn !== null`, and `routeOf(session, open.form)` is a route with `holdAnswers` true and
    `presentIn === open.shownIn`: hold the answers, in this order. The order is load-bearing: a routing owner's
    presenter wrapper drops its own record of the form on `close`, so `close` runs before `answersHeld`.
    1. `body = session.type.readBody(open.form, end.body)`; `open.latestBody = body`; `open.heldBody = body`;
       `open.answersHeldFor = route.presentIn`; `open.shownIn = null`.
    2. `session.store.saveBody(open.record, body)`, a rejection dropped (`.catch(() => undefined)`): the release's
       `finish` writes the same body again and logs its own failure.
    3. `session.presenter.close(open.record.id)`. Do not call `closeInWindow`: `closed` stays false.
    4. `session.routing?.answersHeld({ formId: open.record.id, ownerSessionId: session.sessionId, form: open.form,
       body })`.
    Otherwise end the form as today. A cancel never holds.
  - `findAnswersHeld(liveSessions, formId)`, as `findHeld`, matching `answersHeldFor !== null`, `end === null` and
    `!closed`. After a detach nothing is found, as `heldUnlessDetached` does for held forms.
  - `heldAnswers(formId)`: `{ formId, ownerSessionId, form: open.form, body: open.heldBody }`, else null.
  - `releaseAnswers(formId)`: set `answersHeldFor` and `heldBody` to null, then `endForm(session, open, 'submitted',
    body, 'user')` with the held body. The type's submit message and the waiting call's answers follow as for a user
    submit.
  - `returnAnswers(formId, form, callouts)`: `session.store.sentBack(open.record, heldBody, callouts)`; then
    `open.form = form`; `open.latestBody = session.type.readBody(form, heldBody)`; `answersHeldFor` and `heldBody` to
    null; `showIn(session, open, placeOf(session, form, routeOf(session, form)), heldBody)`.
  - `followRoute`: an open form with `answersHeldFor !== null` is released (as `releaseAnswers`) when the route is
    null, its `holdAnswers` is false, or its `presentIn` differs from `answersHeldFor`. Else it stays held. It never
    shows from this state.
  - The owner's session end (`endSession` → `closeOpenForm`) acts as today. The saved record keeps the held answers
    as its body with outcome `open`, so the owner's next connection reopens the form with the user's answers filled in.
- **When the answers are released with no call** (drafter, Decided): the answers are never lost and never wait on a
  presenting session that stopped looking. The route goes or moves: `followRoute` releases them. The routing owner
  turns `holdAnswers` false (21 does so when the presenting process ends, and for the turn end that had the
  hand-off): `followRoute` releases them. The app quits: the saved body holds them (step 2).
- **`presenterRouting`**: `routeOf` adds `holdAnswers: deps.holdAnswers?.(route) ?? false`; the returned routing
  adds `answersHeld: (answers) => deps.answersHeld?.(answers)`. Primer and the audio picker pass neither, so their
  forms never hold answers.
- **The saved record** (`form-store.ts`, `memory-form-store.ts`): `SavedAgentForm.sent_back` lists each return,
  oldest first: `at` (epoch seconds, the store's clock), `body` (the answers the user had submitted), `callouts` (the
  list the reviewing session sent, as given). `savedFormFrom` reads a missing or non-array `sent_back` as `[]` and
  drops an entry that is not an object. `openRecord` writes `[]`. The folder store's `sentBack` pushes the entry,
  stamps `updated`, and saves as `finish` does (a failed write is logged, never thrown). The memory store pushes and
  stamps. The final answers stay in `body`; `answered_by` stays `user`.
- **Changelog and README**: this task adds no line; 21 adds the user-visible lines.

GIVEN a form shown in its route's presentIn under `holdAnswers` WHEN the user submits THEN the waiting call does not return, the presenter's `close` runs, then `answersHeld` gets the body
GIVEN held answers WHEN `releaseAnswers` runs THEN the waiting call returns the body with `answered_by: 'user'`
GIVEN held answers WHEN `returnAnswers(id, form2, [c])` runs THEN `form2` shows with the held body as draft and `sent_back` holds one entry
GIVEN held answers WHEN the route goes, turns `holdAnswers` false, or moves to another presentIn THEN the waiting call returns the body

Tests:
- `form-service.test.ts` — `answersHold_` (`it.each` where the rows share a shape), over the file's fake routing
  (line 915 today) with `holdAnswers` and a recording `answersHeld`. Catches answers lost or sent early.
  - submit under `holdAnswers` true → no payload yet; `answersHeld` got the body; the presenter's `close` ran before
    `answersHeld`; the saved body is the submit's body.
  - submit with `holdAnswers` false, and a cancel under `holdAnswers` true → the call returns at once.
  - `releaseAnswers` → the call returns the body with `answered_by: 'user'`; a second call → `'not-held'`;
    `heldAnswers` → null.
  - `returnAnswers(id, form2, [c])` → `presenter.show` got `form2` with the held body as draft; the record's
    `sent_back` has one entry with that body and `[c]`; the next submit holds again.
  - route change rows: route gone; `holdAnswers` false; `presentIn` changed → each returns the call with the body.
- `form-store.test.ts` — `sentBack_RecordsEachReturn`: two calls → two entries in order, written to disk and read back
  by a fresh load; a file with no `sent_back` reads `[]`. `memory-form-store.test.ts`: the two-calls row.
- `presenter-routing.test.ts` — rows: `holdAnswers` given → its value; not given → `false`; `answersHeld` passed on.
  Catches a primer or audio-picker route that holds answers.

Self-test: none; 21's forms tests and task 12's live check cover the round trip.
Done when: compiles (`npm run typecheck`), `npm run lint` passes, the tests above pass, and the forms, primer and
           audio-picker main tests still pass
Commit:    one commit for the group

## Proof

Commit 00dd2e55 · proof: diff read against Produces; typecheck clean; agent-forms and forms review tests 290 pass · concerns: relay README saved-file fields lack answered_by and sent_back (task 21); owner cancel or end while answers held closes the form with no routing callback, task 21 reads not-held as gone; returned draft keeps the old form's shape if the reviewer changes items; lint:fix at the gate
