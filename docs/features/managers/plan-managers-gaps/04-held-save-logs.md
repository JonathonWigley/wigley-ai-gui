# 04 — A failed save of held answers is logged

Status: done
Type: Task
Rung: standard · follows the service's existing hook-failure log (`${session.type.noun} ${hook} failed…` in `src/shared/agent-forms/form-service.ts`); "touches no lifecycle, async or save data" is read as changes none of their ordering or outcome: the save stays fire-and-forget and only its failure is logged
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/shared/agent-forms/form-service.ts`
- test `src/shared/agent-forms/form-service.test.ts`

Consumes: nothing from another task. Uses `errorText` (already imported in `form-service.ts`) and the session's
`log` (`SessionContext.log`, `deps.log ?? (() => {})`).

Produces: nothing another task consumes.

## Decisions

- In `holdSubmit`, replace `.catch(() => undefined)` on `session.store.saveBody(open.record, body)` with a catch
  that calls `session.log` with the line below. The call stays fire-and-forget (`void`): `holdSubmit` runs inside the
  listener's synchronous `finish`, after the page closed the popup, so the failure cannot reach the user's submit.
- Pinned log text: `` `${session.type.noun} held answers not saved: ${errorText(error)}` ``
- Replace the comment above that line ("The release's finish writes the same body again and logs its own failure.")
  with one that says why it logs: answers never released (an app quit, or the session ending, while they are held)
  would otherwise be lost with no trace.
- No CHANGELOG line: the change adds a log line only, and the user sees nothing new. Task 02 and task 03 carry this
  branch's entries.

GIVEN a submit held for review WHEN the store's `saveBody` rejects with `could not save form r: EACCES` THEN the
service logs `form held answers not saved: could not save form r: EACCES`, and the answers stay held.

## Tests

- New `answersHold_SaveFails_LogsTheLoss` in `form-service.test.ts`, describe `routing`, beside
  `answersHold_SubmitUnderHoldAnswers_WaitsForReview`. Build the service with `log: (line) => logLines.push(line)`
  (as the test near the file's `logLines` does), open the form under `ANSWERS_ROUTE`, mock `store.saveBody` to reject
  with `new Error('could not save form r: EACCES')` (as `rejects the caller with a draft's failed write…` does),
  submit, advance timers by 0. Assert `logLines` contains `form held answers not saved: could not save form r:
  EACCES`, and `service.heldAnswers(id)` still returns the answers. The test type's noun is `form`
  (`src/shared/agent-forms/test-form-type.ts`). Breaks if the held answers' save failure is swallowed again.

Done when: compiles; `npm run typecheck` and `npm run lint` pass; `grep -n "catch(() => undefined)" src/shared/agent-forms/form-service.ts` no longer finds the `holdSubmit` line; the test gate runs the test above.

Commit: one commit for the group.

## Proof

Commit aef675f8 · proof: diff read: Produces present; wave 1 typecheck passed · concerns: none
