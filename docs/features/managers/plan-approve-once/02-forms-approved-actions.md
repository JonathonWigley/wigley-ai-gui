# 02 — Forms export of approved actions

Status: done
Type: Task
Rung: hard · adds the `approvedActions` export that 04 consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/forms/main/round.ts` · modify `src/plugins/forms/contract.ts` · modify
           `src/plugins/forms/main/start.ts` · test `src/plugins/forms/main/approved-actions.test.ts` (create) · test
           `src/plugins/forms/main/start.test.ts`
Consumes:  none
Produces:  `export function approvedActionsOf(kinds: readonly MainItemKind[], round: Round, body: FormBody): string[]`
           in `src/plugins/forms/main/round.ts`
           `export function approvedActionsOfRecord(kinds: readonly MainItemKind[], record: SavedAgentForm): string[]`
           in `src/plugins/forms/main/round.ts`
           `approvedActions(hostSessionId: string, roundId: string): Promise<readonly string[] | null>;` as the last member of
           `FormsMainExports` in `src/plugins/forms/contract.ts`
Decisions: the line text stays `approvalLine(action)` (design review: one source) · only the user's own submit counts
           (forms already refuses `answer_round` on an `approves` round, and an auto-answered pick never approves) ·
           the export keys on the host session id, because the store saves `session_id` as the host's id
           (`AgentFormOwnerInfo.sessionId`, `src/contracts/agent-forms.ts`). A form made before the manager's last
           `/clear` has an older host id and is not found: the manager forwards before a clear.

## The change

1. In `src/plugins/forms/main/round.ts`, split `approvalMessage(kinds, round, body)`. Move its loop into
   `approvedActionsOf(kinds, round, body)`, which returns the actions in the same order. `approvalMessage` then
   returns `null` for an empty list, else the actions mapped through `approvalLine` and joined with `\n`, as today.
2. In `src/plugins/forms/contract.ts`, add `approvedActions` to `FormsMainExports`. Extend the comment block above the
   interface with one sentence: `approvedActions` gives the actions the user's submit approved in the form `roundId`
   saved for the host session `hostSessionId`, in the form's order; `[]` when the form ended any other way (open,
   cancelled, answered by a reviewer, auto-answered) or approved nothing; `null` when the store holds no such form for
   that session.
3. In `src/plugins/forms/main/round.ts`, add `approvedActionsOfRecord(kinds, record)`, the record filter as a pure
   function:
   - the record counts only when `record.outcome === 'submitted'`, `record.answered_by === 'user'` and
     `record.auto_answered === false`; otherwise return `[]`.
   - read the round from `record.args` and the body from `record.body` the way the round type reads them (its form
     reader, and `readFormBody(kinds, round, raw)`). The round parse runs in a `try`/`catch`: args that do not
     parse give `[]`, not a throw.
   - return `approvedActionsOf(kinds, round, body)`.
4. In `src/plugins/forms/main/start.ts`, add the export beside `sendsAtOnce` in `exports: (consumer) => ({ … })`. It
   is async: it awaits `loaded` (the `store.load()` promise the agents service waits on through `afterLoad`), so a
   form saved before the app started is found the moment the export runs. Then it reads the folder store that
   `agentsService` uses (`store`): the record with `record.id === roundId && record.session_id === hostSessionId`; none
   gives `null`; else `approvedActionsOfRecord(kinds(), record)`.

## Behaviour

GIVEN a saved form of host session `h1`, submitted by the user, with the tagged choice picked
WHEN `approvedActions('h1', <its id>)` runs
THEN it returns that choice's action.

## Tests

`src/plugins/forms/main/approved-actions.test.ts` (new). One test, `approvedActionsOfRecord_ReadsTheUserSubmit`, a
table of `SavedAgentForm` records run through `approvedActionsOfRecord`. The two `null` rows (other session, no such
id) belong to the export's lookup in `start.ts`: add one test `approvedActions_FindsTheFormByHostAndId` to
`src/plugins/forms/main/start.test.ts`, which builds the main start (`startMainPart(formsMainPart, …)`), seeding a
saved record in the folder the store reads before start.

| case | record | result |
|---|---|---|
| user submit with the tagged pick | `submitted`, `user`, not auto | `['<the action>']` |
| user submit with an untagged pick | `submitted`, `user`, not auto | `[]` |
| reviewer's answers | `submitted`, `reviewer` | `[]` |
| auto-answered | `submitted`, `user`, auto | `[]` |
| cancelled | `cancelled`, `user` | `[]` |
| unreadable args | `submitted`, `user`, not auto, args the parser rejects | `[]` |

`approvedActions_FindsTheFormByHostAndId` cases: the seeded form by its host id and id gives its action; the same id
under host `h2` gives `null`; an unknown id gives `null`.

The existing rows for `approvalMessage` (find them with `grep -rn "approvalMessage" src/plugins/forms --include='*.test.ts'`)
must still pass unchanged.

Done when: `npm run typecheck` passes; the test gate runs the new test file, `src/plugins/forms/main/start.test.ts`
and the forms tests that name `approvalMessage`.
Commit:    one commit for the group.

## Proof

Commit 2907a2118 · proof: diff read: approvedActionsOf, approvedActionsOfRecord, FormsMainExports.approvedActions present; wave typecheck passed · concerns: no direct approvalMessage tests exist; start.test seeds a literal JSON saved form
