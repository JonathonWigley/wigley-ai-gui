# 02 — Forms export of approved actions

Status: not started
Type: Task
Rung: hard · adds the `approvedActions` export that 04 consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/forms/main/round.ts` · modify `src/plugins/forms/contract.ts` · modify
           `src/plugins/forms/main/start.ts` · test `src/plugins/forms/main/approved-actions.test.ts` (create)
Consumes:  none
Produces:  `export function approvedActionsOf(kinds: readonly MainItemKind[], round: Round, body: FormBody): string[]`
           in `src/plugins/forms/main/round.ts`
           `approvedActions(hostSessionId: string, roundId: string): readonly string[] | null;` as the last member of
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
3. In `src/plugins/forms/main/start.ts`, add the export beside `sendsAtOnce` in `exports: (consumer) => ({ … })`. It
   reads the folder store that `agentsService` uses (`store`):
   - find the record with `record.id === roundId && record.session_id === hostSessionId`; none gives `null`.
   - the record counts only when `record.outcome === 'submitted'`, `record.answered_by === 'user'` and
     `record.auto_answered === false`; otherwise return `[]`.
   - read the round from `record.args` and the body from `record.body` the way the agents service's round type reads
     them (`roundType` in the same file: its form reader, and `readBody` → `readFormBody(kinds(), round, raw)`). A
     record whose args or body do not read gives `[]`.
   - return `approvedActionsOf(kinds(), round, body)`.

## Behaviour

GIVEN a saved form of host session `h1`, submitted by the user, with the tagged choice picked
WHEN `approvedActions('h1', <its id>)` runs
THEN it returns that choice's action.

## Tests

`src/plugins/forms/main/approved-actions.test.ts` (new). One test, `approvedActions_ReadsTheUserSubmit`, with a table
of cases. Build the export through the forms main start with a folder store in a temp folder, as the nearest existing
forms main test does; find it with `grep -ln "createFolderFormStore" src/plugins/forms/main/*.test.ts`. When none
builds the main start, test `approvedActionsOf` and the record filter as one exported function instead, and say so
in the Proof.

| case | record | result |
|---|---|---|
| user submit with the tagged pick | `submitted`, `user`, not auto | `['<the action>']` |
| user submit with an untagged pick | `submitted`, `user`, not auto | `[]` |
| reviewer's answers | `submitted`, `reviewer` | `[]` |
| auto-answered | `submitted`, `user`, auto | `[]` |
| cancelled | `cancelled`, `user` | `[]` |
| other session's form | `session_id` `h2` | `null` |
| no such id | — | `null` |

The existing rows for `approvalMessage` (find them with `grep -rn "approvalMessage" src/plugins/forms --include='*.test.ts'`)
must still pass unchanged.

Done when: `npm run typecheck` passes; the test gate runs the new test file and the forms tests that name
`approvalMessage`.
Commit:    one commit for the group.

## Proof

