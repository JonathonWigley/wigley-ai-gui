# 04 — Capture form notes as intake cards

Status: not started
Type: Task
Rung: hard · adds a cross-plugin event from forms to managers, which the route gate's wait depends on
Wave: 3 · Depends on: 03 (both edit `src/plugins/forms/main/review.ts`), 05 (both edit `src/plugins/managers/main/start.ts`)
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/forms/contract.ts` · modify `src/plugins/forms/main/review.ts` · modify `src/plugins/forms/main/start.ts` · modify `src/plugins/managers/main/capture.ts` · modify `src/plugins/managers/main/start.ts` · test `src/plugins/forms/main/review.test.ts` · test `src/plugins/managers/main/capture.test.ts`
Trees:     wigley-ai-gui@mgr-retro-1216 (worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-mgr-retro-1216`)
Consumes:  none
Produces:  forms event `forms.notesSubmitted` typed in `src/plugins/forms/contract.ts`, payload `{ roundId: string; heading: string; ownerRowId: string; presenterRowId: string | null; notes: Array<{ label: string; text: string }> }`
           `capture.formNotes(managerRowId: string, text: string, roundId: string): void` in `src/plugins/managers/main/capture.ts`
Decisions:
- When: the forms plugin publishes `forms.notesSubmitted` once per user submit of a form that holds any note: the form
  note, or the `notes` of any question, finding or memory review. It fires for a worker's form the user answered
  through its manager (the held path `createReviewHold.answersHeld` and the unheld copy `withAnswerCopy` in
  `review.ts`) and for any other submitted form; `presenterRowId` is the manager row when a manager presented it,
  else null. A form with no note publishes nothing. A returned form's second submit publishes again only for notes
  that changed.
- `notes` lists the form note first as `Form note`, then each item's notes as `<Question|Finding|Memory review> <n>
  "<title>"`, in form order, text kept as written.
- Managers: on the event, pick the manager row: `presenterRowId` when it is a manager, else `ownerRowId` when it is a
  manager, else nothing (no capture). Call `capture.formNotes`, which captures into `ledgerOf(row)` like `typed`
  does, with source `form:<roundId>@<ISO time>`, and joins the same `settled(rowId)` wait the route gate awaits, so the
  manager cannot act before the card exists.
- Capture text, exactly:

  ```
  Notes on the form "<heading>" (round <roundId>):
  <label>: <text>
  ```

  one `<label>: <text>` line per note, in the order above.
- Demo and fixture managers are skipped as `typed` skips them (`isManager`).
GIVEN a worker's form passed to the user WHEN the user submits with a form note and a note on question 2 THEN the manager's ledger gains one captured card whose request holds both lines, with source `form:<roundId>@…`
GIVEN a manager's own form WHEN the user submits with a note on question 1 THEN that manager's ledger gains the captured card
GIVEN a form with no notes WHEN submitted THEN nothing is captured
GIVEN a form from a session with no manager WHEN submitted with notes THEN nothing is captured
Tests:     `review.test.ts`: the event fires with the pinned payload on the held path and the unheld copy, and not
           for a form with no notes. `capture.test.ts`: a row for `formNotes` (text, source, ledger, settle wait; skip
           with no ledger; skip a non-manager).
Done when: compiles; the test gate runs the tests above
Commit:    one commit for the group

## Premises

## Proof
