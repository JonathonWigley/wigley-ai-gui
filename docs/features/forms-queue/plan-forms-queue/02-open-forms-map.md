# 02 — Several open forms per session

Status: not started
Type: Task
Rung: deep · changes the concurrency rules of queued calls and the reopen after an app quit in the shared service
Wave: 2 · Depends on: 01 (the tab strip render gets the user's sign-off before the rest is built)
Plan: [plan.md](plan.md)

This task is a refactor that keeps behaviour. The service holds a map of open forms per session in place of
the single slot. Calls that wait keep today's queue. Only three rules change: the reopen after an app quit,
the close on a host id move, and the close at session end. The task also removes `AgentFormOpenOptions.aside`.

Line numbers below are from this tree at f5dc1d89. The `aside` lines are from origin/main fed7432d. Read
them with `git -C <tree> show origin/main:<path>` until the rebase (plan.md Precondition 3) brings them in.
After the rebase, re-read each line before you edit it.

Files:
- modify `src/shared/agent-forms/form-service.ts`
- modify `src/shared/agent-forms/form-store.ts`
- modify `src/contracts/agent-forms.ts`
- modify `src/plugins/forms/main/confirm.ts`
- modify `src/plugins/forms/main/round-type.ts`
- test `src/shared/agent-forms/form-service.test.ts`
- test `src/shared/agent-forms/form-store.test.ts`
- test `src/shared/agent-forms/memory-form-store.test.ts`
- test `src/plugins/forms/main/confirm.test.ts`

Consumes: nothing from another task. `AgentFormStore`, `formQueries` and `isOwnedBy` are in
`src/shared/agent-forms/form-store.ts` now.

Produces:
- In `src/contracts/agent-forms.ts`:
  `export interface AgentFormOpenOptions { wait?: boolean; }` — no reader until task 03.
  `AgentFormSession.open(args: unknown, toolUseId: string | null, signal: AbortSignal, options?: AgentFormOpenOptions): Promise<Payload>`
- In `src/shared/agent-forms/form-store.ts`, on `AgentFormStore` and in `formQueries`:
  `openOwned(owner: AgentFormOwnerRef): SavedAgentForm[]` — this owner's forms whose `outcome` is `open`,
  oldest first by `created`. It replaces `newestOwned`, which has no other reader (form-store.ts:187, 467).
- In `src/shared/agent-forms/form-service.ts`: `SessionContext.openForms: Map<string, OpenForm<Form, Body>>`,
  keyed by the form's id (`record.id`), in the order the forms opened. It replaces `SessionContext.open`
  (form-service.ts:153). This is internal; no other task reads it, but task 03 builds on it.

## Remove `aside` (plan.md Precondition 4, decision D-g)

First run the Precondition 4 grep. When it prints no `aside` hit, add `AgentFormOpenOptions` with `wait` and the
`options?` parameter of `AgentFormSession.open` as Produces gives them, and skip the rest of this section.

Against origin/main fed7432d, remove each item below:

- `src/contracts/agent-forms.ts`: the `aside` member and its comment on `AgentFormOpenOptions`. Keep the
  interface with `wait?: boolean` only, commented: "`wait` false returns the call at once with its form open;
  absent means true. Task 03 reads it." Keep the `options?: AgentFormOpenOptions` parameter of
  `AgentFormSession.open`.
- `src/shared/agent-forms/form-service.ts`:
  - the `aside` field and its comment on `OpenForm`, and `aside: false` in `openForm`.
  - the `!open.aside` condition in `settle`: `settle` sets `session.lastFinished` always, as at f5dc1d89.
  - the `aside` parameter of `unreturnedFinishedPayload`; `handed.handedBack = true` again, and its comment
    loses the aside sentence.
  - the `aside` parameter of `openParsedForm`, `openFormWhenFree`, `openFormQueuedOrNow` and `openFormInTurn`,
    the `if (!aside)` around `session.lastFinished = null` in `openParsedForm`, and `opened.aside = aside`.
  - the `false` arguments that `autoAnswerForm` passes for `aside`.
  - the `options` pass-through in `startSession().open` and the `const aside = …` line.
  - the `options` pass-through in `afterLoad`.
- `src/plugins/forms/main/round-type.ts`: the `options` pass-through in `withKnownLayouts().open`.
- `src/plugins/forms/main/confirm.ts`: `askConfirm` calls `session.open(args, toolUseId, signal)` with no
  options. Its comment loses "as an aside call" and "A round of the agent's it meets finished stays for the
  agent's next collect."
- Tests: delete `describe('an aside call')` in form-service.test.ts (both its tests) and
  `it('askConfirm opens every round as an aside call')` in confirm.test.ts.

Decisions:
- Removing `aside` brings back the f5dc1d89 behaviour for confirm: an Allow that meets a finished agent form
  takes it as a hand-back. D-g accepts this; the confirm service has its own service and memory store, so it
  never meets an agent form.
- The map is keyed by `record.id`. Its insertion order is the open order. "Oldest" below means first in the
  map.
- One open form per fingerprint per session. Every lookup "by fingerprint" returns the one map entry with that
  fingerprint.
- The single `lastFinished` slot stays. `askTurn`, `answersHeld` and the queue functions keep their shape.
- Each rule that reads `session.open` reads the map as the table below says. With zero or one form in the map,
  each rule gives exactly today's result. Only a reopen after an app quit puts several forms in the map in
  this task. Task 03 adds sends that return at once.

| Member (form-service.ts at f5dc1d89) | Now | After |
|---|---|---|
| `SessionContext.open` :153, comment :133, init :1597 | one `OpenForm` or null | `openForms`, an empty `Map` at start. The comment says "the open forms by id, oldest first, and the last finished one". |
| `settle` :415-434 | `session.open = null` | deletes the form's id from the map |
| `openFormPayload` :464 | settles when `session.open === open` | settles when the map holds `open` under its id |
| `abandonForm` :498-506 | closes `session.open` when it is `open` and unfinished | closes `open` alone, when the map holds it and it is unfinished. A new helper `closeForm(session, open)` closes one form: out of the window when not closed, out of the map, waiters woken. |
| `closeOpenForm` :587-599 | closes the one form | rename to `closeOpenForms`: calls `closeForm` for each form in the map |
| `leaveFormsOfPastHost` :601-614, `endSession` :1538-1546 | close the one form | call `closeOpenForms` |
| `takeUnreturnedFinished` :553-585 | the open form when finished, else the store's newest unreturned finished | the oldest form in the map that has an `end`, settled; else the store's newest unreturned finished, as now |
| `openForm` :986 | `session.open = open` | `session.openForms.set(record.id, open)` |
| `isOpenInLiveSession` :1073-1080 | compares each live session's `open` | true when any live session's map has the id |
| `reopenFormLeftOpen` :1086-1110 | reopens the newest owned file when it is `open` | see "Reopen after an app quit" below |
| `openParsedForm` :1185-1213 | re-attaches to `session.open` by fingerprint; replays `lastFinished` only when `open === null`; not-shown draft when `session.open` is unfinished | re-attaches to the map's form with this fingerprint; replays `lastFinished` only when no form in the map has this fingerprint; not-shown draft names the oldest unfinished form in the map |
| `otherUnfinishedForm` :1226-1236 | `session.open` when unfinished and of another fingerprint | the oldest unfinished form in the map whose fingerprint differs. A waiting call for another form waits until no such form is left. |
| `queuedDeadlinePayload` :1279-1290 | open form by fingerprint, else not-shown naming `session.open` | the map's form with this fingerprint, else not-shown naming the oldest unfinished form in the map, or none |
| `openFormWhenFree` :1313-1314 | `resentOpen` from `session.open` | `resentOpen` is the map's form with this fingerprint |
| `collectLastForm` :1436-1440 | presents `session.open` | presents the oldest form in the map; the steps after it run only when the map is empty |
| `autoAnswerForm` :1482-1486 | `resendsUnfinishedOpen` reads `session.open` | reads the map's form with this fingerprint |
| `findOpenForm` :1639-1650, `followRoutes` :1738-1744 | iterate each live session's `open` | iterate each live session's map |

Reopen after an app quit (rule change):
- Now: a collect with nothing else to return reopens the owner's newest saved file, only when that file is
  `open` (form-service.ts:1086-1110, form-store.ts:467-470). A newer finished file hides an older open one.
- After: `reopenFormsLeftOpen(session): OpenForm[]` reads `store.openOwned(session.info)`. It reopens, oldest
  first, each file that this connection did not show (`shownIds`), that is not reported unreadable, that no
  live session holds, and whose fingerprint no form in the map has. When two files share a fingerprint, it
  reopens the newer one and passes over the older one. It returns the forms it reopened. `collectLastForm`
  presents the first of them, with the same `wait` rule as now, and returns `noFormPayload()` when there are
  none.
- A file that no longer parses throws as now (`formFromRecord`). The forms before it stay open in the map.
- Decided: a newer finished file no longer hides an older open one. With several open forms, a newer finished
  form no longer proves that the older one was left on purpose. A form left on purpose (the host cancelled
  its last waiting call) can come back after an app quit. The user can cancel it. No work is lost.

Host id move and session end (rule change):
- Now each closes the one open form. After, each closes every form in the map (`closeOpenForms`). The files
  stay `open` on disk, as now. A detached service closes nothing, as now (form-service.ts:1543).

Comments to update in `src/contracts/agent-forms.ts`:
- :228-229 "the app keeps at most one open form of a type per owning session" → "a session can hold several
  open forms of a type; a call that waits opens its form only once no other form of the session is
  unfinished".
- :252-254 (`collect`): "reopens the session's newest saved form" → "reopens every saved form an earlier
  connection left unanswered, and waits on the oldest".
- :256-257 (`end`): "its open form closes" → "its open forms close".

GIVEN a session with forms A and B left open on disk by an earlier app run WHEN a new connection collects
THEN A and B both show, and the collect waits on A
GIVEN an older open file and a newer submitted and returned file of the session WHEN a new connection collects
THEN the older form shows (this was "reopens nothing" before)
GIVEN two open files with the same fingerprint WHEN a new connection collects THEN only the newer one shows
GIVEN two reopened forms open in a session WHEN the host moves the session to a new id THEN both leave the
window and both files stay `open`
GIVEN two reopened forms open in a session WHEN the session ends THEN both leave the window
GIVEN form A open and a waiting call for form B WHEN A is unfinished THEN B waits as now (every existing
waiting-call test)

Tests:
- The whole existing suite of form-service.test.ts, confirm.test.ts, form-store.test.ts and
  memory-form-store.test.ts passes unchanged, except the rows below. No other existing assertion changes.
- form-service.test.ts `describe('a collect after an app quit')` (:2785):
  - the row `case: 'a newer form of the session was answered'` (:2813) moves out of
    `'reopens nothing when $case'` into a new test `'reopens an older open form a newer answered form left
    behind'`. Breaks: a newer finished file hides a form the user never answered.
  - new test `'reopens every form an earlier run left open, and waits on the oldest'`: two files saved
    `open` (NAMING_ARGS, then PLACEMENT_ARGS with a later `nowMs`); a collect with `wait` true; both show in
    the presenter in that order; the user submits the naming form; the collect returns its answers. Breaks:
    only the newest file reopens.
  - new test `'reopens only the newer of two open files with one fingerprint'`. Breaks: one form shows twice.
- form-service.test.ts `describe('a session moved to a new host id')` (:2350): new test `'closes every
  reopened form, leaving each file open on disk'`. Breaks: a second open form stays in the window under the
  new host id.
- form-service.test.ts `describe('a session that ends')` (:2276): new test `'closes every open form'`.
  Breaks: a second open form stays in the window after the relay disconnects.
- form-store.test.ts (:626) and memory-form-store.test.ts (:159): the `newestOwned` tests become `openOwned`
  tests in one `it.each` table each: rows "the owner's open forms, oldest first", "never another owner's",
  "never a finished one". Breaks: the reopen reads a finished or foreign file.
- The deleted `aside` tests are listed above.

Changelog: After an app quit, a collect reopens every form the session left open, not only the newest one.

Done when: `npm run typecheck` passes; the tests above pass; `grep -n "aside" src/contracts/agent-forms.ts
src/shared/agent-forms/form-service.ts src/plugins/forms/main/confirm.ts src/plugins/forms/main/round-type.ts`
prints only the comment at round-type.ts ("auto-answered ones aside") and the `placeOf` comment in
form-service.ts ("its hold aside"); `grep -n "session\.open[^(F]\|newestOwned(" src/shared/agent-forms/form-service.ts
src/shared/agent-forms/form-store.ts` prints nothing.

Commit: one commit for the group.

## Proof

