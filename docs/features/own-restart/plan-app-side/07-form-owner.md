# 07 — Who owns a form

Status: done
Type: Task
Rung: deep · changes the saved form's format and who gets a form back, across the form service, forms and managers
Wave: 2 · Depends on: 03
Plan: [plan.md](plan.md)

Files:
- create `src/shared/agent-forms/form-owner.ts`
- modify `src/contracts/agent-forms.ts` · `src/shared/agent-forms/form-store.ts` · `src/shared/agent-forms/memory-form-store.ts` · `src/shared/agent-forms/form-service.ts`
- modify `src/plugins/forms/contract.ts` · `src/plugins/forms/main/start.ts` · `src/plugins/forms/main/probes.ts` · `src/plugins/forms/main/round-type.ts`
- modify `src/plugins/managers/main/forward-approval.ts` · `src/plugins/managers/main/start.ts`
- modify `agent-plugin/scripts/relay/README.md` · `docs/features/forms-probes/design.md`
- test `src/shared/agent-forms/form-owner.test.ts` (create) · `src/shared/agent-forms/form-store.test.ts` · `src/shared/agent-forms/memory-form-store.test.ts` · `src/shared/agent-forms/form-service.test.ts`
- test `src/plugins/forms/main/probes.test.ts` · `src/plugins/forms/main/round-type.test.ts` · `src/plugins/forms/main/approved-actions.test.ts` · `src/plugins/forms/main/start.test.ts`
- test `src/plugins/managers/main/forward-approval.test.ts` · `src/plugins/managers/main/start.test.ts`

Trees: wigley-ai-gui@main

Consumes: `SessionInfo.pastSessionIds` ← 03

Produces:

```ts
// src/shared/agent-forms/form-owner.ts
export function ownsForm(owner: FormOwner, form: { session_id: string | null; row_id?: string | null }, claims: PastIdClaims): boolean
export interface FormOwner { rowId: string | null; sessionId: string | null; pastSessionIds?: readonly string[] }
export interface PastIdClaims { isHeldBy(rowId: string, hostSessionId: string): boolean }

// src/plugins/forms/contract.ts
FormsMainExports.approvedActions(rowId: string, roundId: string): Promise<readonly string[] | null>
FormsMainExports.formsOf(rowId: string): Promise<readonly RowForm[]>
export interface RowForm { roundId: string; heading: string; state: 'open' | 'held' | 'finished'; questions: readonly string[] }

// src/contracts/agent-forms.ts
AgentFormOwnerInfo.pastSessionIds?: readonly string[]
AgentFormOpenQuery.ownedForms(ownerId: string): readonly { formId: string; isHeld: boolean }[] | null
AgentFormOpenContext.owns(file: Readonly<Record<string, unknown>>): boolean      // and the same on AgentFormSubmitContext

// src/shared/agent-forms/form-store.ts
SavedAgentForm.row_id: string | null
```

## Decisions

**The rule.** `ownsForm` is true when both hold:
1. `form.session_id` is not null, and is the owner's `sessionId` or one of its `pastSessionIds`
2. `form.row_id` is null or absent, or is the owner's own `rowId`, or `claims.isHeldBy(form.row_id, form.session_id)` is false

A null `row_id` thus goes by rule 1 alone. `isHeldBy(rowId, hostSessionId)` is true when the open row `rowId` holds that id
now or in its past ids.

**Where the claims come from.** The form service builds one `PastIdClaims` over its own `liveSessions`: the live session whose
`sessionId` is the row, its `info.sessionId` and its `info.pastSessionIds`. Sessions needs no new export. An ended session is
out of the set, so a closed row claims nothing.

**Trap: two fields named `rowId`.** `SessionInfo` has its own `rowId`, from the relay's hello, null for an owned session.
`SessionContext.sessionId` is the app's row id, and `SessionContext.info.sessionId` the host's. The service builds each owner as
`{ ...session.info, rowId: session.sessionId }`, at each use, since `info` changes in place. It never passes `session.info` where an
owner is asked for.

**The store**
- `AgentFormOwnerRef` becomes `FormOwner & Pick<AgentFormOwnerInfo, 'projectDir'>`.
- `isOwnedBy` keeps its rule for an owner with a null `sessionId`: a form with a null id in the same project folder. Any other
  owner goes to `ownsForm`.
- `newestOwnedFor`, `unreturnedFinished`, `ownedForm` and `openOwned` take `claims: PastIdClaims` as their last parameter. The memory
  store shares these queries. `newestFor` stays: a pre-fill comes from any owner.
- `row_id` follows `session_id` in `SHARED_FIELDS`. It is read with `stringOrNull`, and `openRecord` sets it from `owner.rowId`.
  No file is rewritten for the feature. An older file reads as null and is written as null at its next ordinary save.
- The primer and the audio picker use this store and service, so they follow with no edit.

**The service** (`form-service.ts`)
- `leaveFormsOfPastHost`: when `info.pastSessionIds` holds `formsHostId`, it sets `formsHostId` to the present id and stops there:
  the open forms, the held ones and `lastFinished` stay. Any other changed id does what it does today.
- `endForm`: `madeUnderCurrentHost` is also true when `info.pastSessionIds` holds `formsHostId`. So a submit right after a carry,
  before the new conversation's first forms call, still wakes the row.
- The check that a queued call's host id has not changed stays: a call of the old conversation is refused.
- `hasOpenForm` goes by row already and stays.
- `ownedForms(ownerId)`: null when no live session has that id. Else every saved form the row owns, in any state, with `isHeld` true
  when the live session holds it with `heldFor` or `heldSubmit` set. It gives ids and no records, since a contract file
  imports nothing from `src/shared/`.

**The exports** (`forms/main/start.ts`)
- Both wait for `ready` (the store loaded and chat restored), not for `loaded` alone: before the restore no row is live.
- `approvedActions(rowId, roundId)`: the form's id must be among `agents.ownedForms(rowId)`. Then `approvedActionsOfRecord` reads the
  record from `store.all()`. A form the row does not own, an unknown one and a row that is not live give null.
- `formsOf(rowId)`: agents' rounds only, oldest first by `created`; a row that is not live gives `[]`. Confirm, sample, primer and
  picker forms are not in it.

| `state` | The saved form |
|---|---|
| `held` | `isHeld` |
| `open` | outcome `open` and not held, one on disk that no session has opened again included |
| `finished` | any other outcome, not returned |

- A returned form and an auto-answered one are left out.
- `heading` is `roundType.savedHeading(args)`, or `''` when that is null. `questions` is `itemTitleOf` of every item, findings and memory reviews
  included, walked as `approvedActionsOf` walks them: the kinds in their order, then each kind's items. Args that no
  longer parse give `[]`; the form is still listed.

**Probes.** `AgentFormOpenContext` and `AgentFormSubmitContext` gain `owns(file)`, for a file as `context.saved` gives it. The service
answers with `ownsForm`, and false for every file when the host session id is null.
- `isEngaged`, `isSettleAuditDue`, `drawSettleAuditLine` and `drawProbes` (`probes.ts`) and `isResentSubmitted` (`round-type.ts`) take
  `owns` in place of `sessionId`. `savedRoundOf` works it out once per file.
- `isResentCopy` counts a file as a copy when the two files hold the same non-null `session_id`, or when `owns` is true for both.
  An equal `row_id` is not used: `/clear` keeps the row, and its later forms are no copies. Another row's re-send across
  its own restart counts twice toward the daily cap; that is accepted.

**Managers.** `forwardFormApproval` passes `managerId` to `approvedActions`. `ForwardApprovalDeps.hostSessionIdOf` goes, and with it the
error `this manager has no session yet`: such a manager now gets `no form <id> of this manager`. In `main/start.ts` only the
`forwardApproval({ … })` call changes. The other `hostSessionIdOf` there serves `drive-actions.ts` and stays.

**What keeps reading a host id.** The relay hello's `session_id` (`relay-server.ts`, `sessions/contract.ts`) is no saved form.
`reviewed_by` and the reviewer's call trail in `forms/main/review-tools.ts` record who reviewed. Leave them.

**Docs**, each as a present fact, in this commit
- `agent-plugin/scripts/relay/README.md`:
  - the `row_id` paragraph: drop `(planned in own-restart, not built yet)`. It is the app's id for the session the form was made
    in, and reads null or is absent only in a file saved before the field existed. Today's text says null for a session with no
    row, which is untrue: the app gives every session an id
  - the field list that names `session_id` gains `row_id`
  - `After a restart`: "of this session" means the conversations the app row has held since its last `/clear`; a session whose row
    never restarted itself has one, the hello's
  - the engagement sentence: engagement, the settle audit and the re-send check go by the same ids
- `docs/features/forms-probes/design.md` § Live engagement: the sentence "The app groups forms by the host's session id" says the same.
- `forms/contract.ts`: the comment on `FormsMainExports` names the row in place of the host session. No new comment.

## Behaviour

GIVEN a form open in conversation A WHEN the row carries to B and the agent calls a forms tool THEN the form is still open in the
window and its submit reaches B

GIVEN a form open in A WHEN the row is cleared to B THEN the next forms call closes it, as today

GIVEN a form row 1 made in A, row 1 carried to B, and A opened again in row 2 WHEN each row collects THEN row 1 gets the form and row 2
does not; a form row 2 makes in A goes to row 2 alone

GIVEN a carry to X that was undone back to A WHEN a form was made in between under X THEN the row still owns it

GIVEN a manager whose form was approved in A WHEN it forwards that approval from B THEN the worker gets the approval line

## Tests

`form-owner.test.ts`
- `ownsForm_Table`: rows for the present id, a past id, an unknown id, a null `session_id`, a null `row_id`, an absent `row_id`, the own
  `row_id`, another row that holds the id, another row that no longer does, no `pastSessionIds`

`form-store.test.ts` and `memory-form-store.test.ts` (each owner fixture gains `rowId`, each query call a claims fake)
- `ownerQueries_PastId_FindTheForm`: one row per query
- `ownerQueries_AnotherRowHoldsTheId_SkipTheForm`: one row per query
- `newestFor_AnyOwner_StillFinds`
- the test that pins the file's keys gains `row_id` after `session_id`; `load_FileWithoutRowId_ReadsNull`

`form-service.test.ts`, in `describe('a session moved to a new host id')`; its cases for a move without past ids stay as they are
- `carried_OpenForm_StaysAndItsAnswerReturns`: rows for submitted before and after the first call of the new conversation
- `carried_SubmitBeforeTheFirstCall_WakesTheRow`
- `carried_FinishedUnreturned_CollectReturnsIt` and `carried_HeldSubmit_ReleaseWakesTheRow`
- `carriedBack_FormMadeInBetween_IsKept`
- `create_SavesTheRowId`: `row_id` is the session's app id though `info` holds another `rowId`
- `ownedForms_Row_ListsStates`: rows for open, held, held submit, finished, another row's, a row not live (null)

`probes.test.ts` and `round-type.test.ts` (each `sessionId` input becomes an `owns`; a null-session row becomes an `owns` that is false)
- rows for a file under a past id in the tables of `isEngaged`, `isSettleAuditDue` and `drawSettleAuditLine`
- `drawProbes_CopyAcrossARestart_CountsOnce`, and a row where a cleared row's two files both count
- `openFields_ResendOfAFormSubmittedInAPastConversation_DropsTheRepeat`

forms `start.test.ts`
- `approvedActions_FindsTheFormByHostAndId` becomes `approvedActions_FindsTheRowsForm`: rows for the row's form, one of its past id, another
  row's, an unknown form, a row not live
- `formsOf_Row_ListsItsRounds`: held, open on disk, finished; the returned and the auto-answered one left out; titles in order
- `formsOf_ArgsDoNotParse_ListsWithNoQuestions`

`approved-actions.test.ts`: its record gains `row_id`. managers `forward-approval.test.ts`: the fakes key by manager row, and the
"no session yet" row goes. managers `start.test.ts`: the fake `approvedActions` answers for row `m` in place of `host-m`.

Done when:
- `npm run typecheck` passes
- `npm test -- src/shared/agent-forms src/plugins/forms/main src/plugins/managers/main/forward-approval.test.ts src/plugins/managers/main/start.test.ts src/plugins/primer src/plugins/audio-picker` passes
- `grep -n "session_id === \|sessionId === round" src/shared/agent-forms/form-store.ts src/plugins/forms/main/start.ts src/plugins/forms/main/round-type.ts` finds only the null check of the folder rule
- `npm run lint` passes, except its changelog line

Commit: one commit for the group

## Proof

Commit 6b52b7ea1 · proof: typecheck clean; 4927 tests of agent-forms, forms, managers, primer and audio-picker pass; the host-id grep finds only the folder rule · concerns: no service test covers owns on the submit context or its false answer for a null host id; no test covers a form its reviewer finished that is not yet returned reading isHeld false; the forms start tests rely on the folder watch plus one flush
