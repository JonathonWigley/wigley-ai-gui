# 02 — Rework end in the agent-forms service

Status: done
Type: Task
Rung: deep · crosses the shared form lifecycle (end, settle, wake, hand-back, replay) and the saved-form file format every form type and retro read
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/contracts/agent-forms.ts`
- modify `src/shared/agent-forms/form-service.ts`
- modify `src/shared/agent-forms/form-store.ts`
- modify `src/shared/agent-forms/memory-form-store.ts`
- modify `src/shared/agent-forms/test-form-type.ts`
- modify `src/shared/page/session-forms.ts`
- modify `src/plugins/forms/page/forms-commands.ts`
- modify `src/plugins/primer/page/primer-commands.ts`
- modify `src/plugins/primer/main/primer.ts`
- modify `src/plugins/audio-picker/page/picker-commands.ts`
- modify `src/plugins/audio-picker/main/picker.ts`
- test `src/shared/agent-forms/form-service.test.ts`
- test `src/shared/agent-forms/form-store.test.ts`
- test `src/shared/agent-forms/memory-form-store.test.ts`

Consumes: nothing from another task.

Produces (all in `src/contracts/agent-forms.ts` unless named):
- `export type AgentFormAnswerEndKind = 'submitted' | 'cancelled';`
- `export type AgentFormEndKind = AgentFormAnswerEndKind | 'rework';`
- `AgentFormPayloadOutcome = AgentFormAnswerEndKind | 'draft' | 'open'` (same values as today)
- `AgentFormEnd<Body>.kind: AgentFormAnswerEndKind` — a page's finish is never a rework
- `AgentFormType.handedBackPayload(form, outcome: AgentFormAnswerEndKind, body, messagePosted, answeredBy, context)`
- on `AgentFormType<Form, Body, Payload>`:
  `reworkPayload?(form: Form, rework: unknown, context: AgentFormPayloadContext): Payload;`
- on `AgentFormHolds<Form, Body>`:
  `sendBack(formId: string, review: AgentFormReview, rework: unknown): 'sent-back' | 'not-held';`
- on `SavedAgentForm` in `src/shared/agent-forms/form-store.ts`: `rework: unknown` (null on every form not sent back),
  and `SavedOutcome` reading `'rework'` through `AgentFormEndKind`
- on `AgentFormStore` in `form-store.ts`: `finish` gains an optional last parameter `rework?: unknown` (default null),
  set on the record in the same write as the finish

Decisions:
- **Two end-kind names.** The plan's `AgentFormEndKind` gains `rework` as asked; the ends a window or a reviewer gives
  with answers keep their own name, `AgentFormAnswerEndKind`, so a page's `finish` and the answer payload hooks cannot
  carry a rework. The page and type files that name the end kind today switch to `AgentFormAnswerEndKind` with no other
  change: `session-forms.ts` (`FormSend.kind`, the `sendStarted` action, `finishActiveForm`), `forms-commands.ts`
  `finishActiveRound`, `primer-commands.ts` `finishActivePrimer`, `picker-commands.ts`'s finish helper, and in
  `primer.ts` and `picker.ts` the `NEXT_BY_OUTCOME` record and the payload functions' `outcome` parameters. The
  primer's and the picker's payloads gain no rework: neither type defines `reworkPayload`.
- **The service stays type-agnostic**: `rework` is opaque. `sendBack` saves it at the file's `rework` and hands it to the
  type's `reworkPayload`, which builds the payload (05 writes the round type's). The service names no round, look or
  verdict.
- **`sendBack(formId, review, rework)`**, beside `finishHeld` in `createAgentFormService`: `heldUnlessDetached(formId)`,
  `'not-held'` when null. A type with no `reworkPayload` throws, before anything changes,
  `` new Error(`The ${type.noun} type has no reworkPayload, so its forms cannot be sent back.`) ``. Then, in this order:
  `store.reviewed(record, review)`, and `endForm(session, open, 'rework',
  open.latestBody, 'reviewer')`; returns `'sent-back'`. The form leaves the window through `endForm`'s
  `closeInWindow`, which clears the forms review hold's `held` entry through its presenter's `close`.
- **The end carries the rework.** `FormFinish` and `FinishedForm` gain `rework: unknown` (null on an answer end);
  `endForm` takes it as an optional last parameter, default null. `settle` copies it; `finishedFromRecord` reads
  `record.rework`.
- **Every payload site routes a rework end to `type.reworkPayload(form, rework, context)`** with the same
  `payloadContext` it builds today, never `payload` or `handedBackPayload`: `finishedPayload`, `openFormPayload`'s
  finished branch, `handedBackFinishedPayload`, `lastFinishedPayload`, `returnedAgainPayload`. The compiler finds each:
  `end.kind` no longer fits the answer hooks' `outcome`.
- **Hand-back of a rework.** `unreturnedFinishedPayload` returns a rework it takes through `reworkPayload` whatever its
  fingerprint, and never sets `handedBack`: a worker that re-sends the same form after a send-back with no call waiting
  (same render paths, same fingerprint) gets the rework once, marked returned, and its next send opens. 05's `next`
  text tells the agent to send again.
- **Replay never treats a rework as answers**: `isSubmittedAnswersOf` already requires `submitted`; it stays.
- **Wake.** A rework end with no call waiting wakes the session through `wakeForFinishedForm` with its own text,
  `formSentBackUnheardText(type, open)` beside `formAnsweredUnheardText`, verbatim:
  - with round ids: `` `Your ${noun} "${heading}" (round_id ${id}) was sent back unanswered by its reviewer. Call ${collectTool} with round_id "${id}" for what to fix.` ``
  - without: `` `Your ${noun} "${heading}" was sent back unanswered by its reviewer. Call ${collectTool} for what to fix.` ``
  `wakeForFinishedForm` picks it when `end.kind === 'rework'`, ahead of the reviewer and user texts. `submitMessageOf`
  sends nothing for a rework (it already requires a user submit).
- **Saved file.** `rework` is a shared field, written after `sent_back` in `SHARED_FIELDS`; `openRecord` sets null; a
  file without the key reads null; any value the key holds reads back as is. `isSavedOutcome` accepts `'rework'`.
  The finished record: `outcome: "rework"`, `answered_by: "reviewer"`, `body` the form's latest body, `finished`
  stamped, `review` the reviewer's, `returned` set when a reply carries the payload (as `settle` and
  `returnFinishedRecord` already do). `finish` sets `record.rework` in the finish's one write, a failed write logged,
  never thrown (`saveOrLog`), in both stores. `retro`'s readers and `record.py` compare `outcome` to `"submitted"`, so a rework file
  reads as not answered there.
- `AgentFormHolds`' comment block names `sendBack`: saves `review` and `rework` in the held form's file, then ends the
  held form `rework` with the body it holds, answered by the reviewer; the waiting call returns the type's
  `reworkPayload`, and a session with no waiting call gets the wake.

GIVEN a held form whose owner's call waits WHEN `sendBack(id, review, rework)` runs THEN it returns `'sent-back'`, the
call resolves with `reworkPayload(form, rework, {formId: id, finishedWaiting: 0})`, and the file holds
`outcome: "rework"`, the review, `rework` and `returned: true`
GIVEN a held form with no call waiting WHEN it is sent back THEN the session gets the sent-back wake text, and a
collect with its round id returns the rework payload and marks it returned
GIVEN a form shown in the window WHEN `sendBack` names it THEN it returns `'not-held'` and changes nothing

Tests (in `form-service.test.ts`, a new `describe('send back', …)` beside `routing`, using `test-form-type.ts`, whose
type gains a `reworkPayload` returning `{ outcome: 'rework', rework, formId }`):
- `sendBack_CallWaiting_ReturnsTheReworkPayload` — the waiting open resolves with the type's rework payload; the
  presenter closed the form; the store record holds outcome `rework`, `answered_by` `reviewer`, the review and the rework.
- `sendBack_NoCallWaiting_WakesWithTheSentBackText` — the wake fake gets the round-id text above verbatim.
- `sendBack_CollectAfterWake_ReturnsReworkThenAgain` — collect by id returns the rework payload and marks it returned;
  a second collect returns it again.
- `sendBack_ResendSameFingerprint_GetsReworkOnceThenOpens` — an open of the same form after an unwaited send-back
  returns the rework payload; the next open shows the form.
- `sendBack_ResendOtherFingerprint_GetsReworkAndNothingOpens` — send back with no call waiting, then open a form with
  another fingerprint (the common case: the worker rendered again, so the paths differ). The open returns the rework
  payload, not `handedBackPayload`; `lastFinished.handedBack` stays false; the presenter shows nothing. The next open
  of that second form shows it.
- `sendBack_ReworkFromSavedFile_ReturnsReworkThenAgain` — a fresh service over a store seeded with one record:
  `outcome: 'rework'`, `rework: { items: ['x'] }`, `returned: false`. Collect by id returns the type's rework payload
  holding that `rework` value and marks the record returned; a second collect returns it again
  (`returnedAgainPayload`). This pins that `finishedFromRecord` reads `record.rework`.
- `sendBack_NotHeld: $case` — table: a shown form, an unknown id, after `detach`; each returns `'not-held'` and writes
  nothing.
- `sendBack_TypeWithoutReworkPayload_Throws` — the exact error text; the form stays held.
- `form-store.test.ts`: a row in the folder store's saved-file round trip for `rework` (written after `sent_back`,
  read back as is; a file without it reads null; outcome `rework` loads).
- `memory-form-store.test.ts`: `finish` with a rework sets the record's `rework`.

Done when: `npm run typecheck` passes; `npm test -- src/shared/agent-forms src/plugins/primer src/plugins/audio-picker
src/shared/page` passes. Live checks: none here; task 09 (Final verification) runs them.

Commit: one commit for the group.

## Proof

Commit 8b4c261a3 · proof: diff read: every Produces present; wave 1 typecheck passed; tests at the gate · concerns: a form reopened fresh after its rework was returned pre-fills from the rework file's body with finished: true — that body is the held draft, not the user's answers; picker-commands.test.ts edited outside the list for the end-kind rename
