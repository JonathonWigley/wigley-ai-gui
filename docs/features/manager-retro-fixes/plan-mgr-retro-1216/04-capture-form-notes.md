# 04 — Capture form notes as intake cards

Status: done
Type: Task
Rung: hard · adds a cross-plugin event from forms to managers, which the route gate's wait depends on
Wave: 3 · Depends on: 03 (both edit `src/plugins/forms/main/review.ts`), 05 (both edit `src/plugins/managers/main/start.ts`)
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/forms/contract.ts` · modify `src/plugins/forms/main/review.ts` · modify `src/plugins/forms/main/start.ts` · modify `src/plugins/managers/main/capture.ts` · modify `src/plugins/managers/main/start.ts` · modify `src/plugins/forms/main/round.ts` · test `src/plugins/forms/main/round.test.ts` · test `src/plugins/forms/main/review.test.ts` · test `src/plugins/managers/main/capture.test.ts`
Trees:     wigley-ai-gui@mgr-retro-1216 (worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-mgr-retro-1216`)
Consumes:  none
Produces:  `FormsMainEvents` in `src/plugins/forms/contract.ts` with `notesSubmitted: { roundId: string; heading: string; ownerRowId: string; presenterRowId: string; notes: Array<{ label: string; text: string }> }` (published as `forms.notesSubmitted`)
           `capture.formNotes(managerRowId: string, text: string, roundId: string): void` in `src/plugins/managers/main/capture.ts`
Decisions:
- Events plumbing: forms main declares no events today (`src/plugins/forms/main/start.ts` types them
  `Record<never, never>`). Add `FormsMainEvents`, type forms main's events with it, and give `createReviewHold` an
  `emit` dep. Managers already depends on forms (its manifest); add `QualifiedEvents<'forms', FormsMainEvents>` to the
  events managers `start.ts` hears.
- One emit site: wrap the listener's `finish` in `hold.presenter().show` in `review.ts`, which every agent's form passes
  through (the agents' service, forms `start.ts`; the app's own confirm and preview services are not agent forms and
  publish nothing): a manager's own form (passed the plain listener today), a worker's form held for review
  (`answersHeld`), and the unheld copy (`withAnswerCopy`, which returns early in several cases, so it is not the site).
- A reviewer-filled item comes back to the user as the user left it (main agent ruling, Run log): every view built from
  the saved body for the user — `shownBodyOf` in `round.ts`, and so a re-sent form's prefill — shows a task 03
  reviewer-filled item with no pick and only the user's own note (the manager's cite removed), its Don't-ask press
  kept, as `shownBodyOf` already hides a reviewer-settled item's pick. The worker's payload and the saved body keep
  the fill and cite unchanged. Recover the user's own note however the saved body allows (for example, keep it on the
  `reviewer_filled` entry, or strip the trailing cite line) and record the choice under Rulings. This replaces task
  03's ruling that `shownBodyOf` keeps filled entries visible, so a user submit never carries a manager's cite as
  the user's note.
- When: on a user submit only. No event on cancel, a draft, a headless auto-answer, or a form with no note.
- Which notes: from the body the user submitted (the shown items), read through each kind's `result`, before any
  reviewer release. That body holds only the items the user was shown (`shownBodyOf` drops reviewer-settled ones, and
  task 03's fills come later), so it holds only the user's own notes. A returned form's second submit publishes the notes of
  its shown items. Notes on a not-applicable item count.
- `notes` lists the form note first as `Form note`, then each item's notes as `<Question|Finding|Memory review> <n>
  "<title>"`, in form order, numbered in the whole round (`wholeOf`), the kind noun capitalized, text kept as written.
- `heading` is the whole round's heading. `presenterRowId` is the row of the session that showed the form (the
  owner's own row for a form a manager shows itself).
- Timing: emit synchronously inside `finish`, before the hand-off mail is sent, and the managers handler calls
  `capture.formNotes` without an await, so the `settled(rowId)` wait the route gate awaits is registered before the
  manager can wake.
- Managers: on the event, pick the manager row: `presenterRowId` when it is a manager, else `ownerRowId` when it is a
  manager, else nothing (no capture). `capture.formNotes` captures into `ledgerOf(row)` like `typed` does, with source
  `form:<roundId>@<ISO time>`, and joins the same `settled(rowId)` wait. Demo managers are skipped as `typed`
  skips them (`isManager`); a self-test or drive fixture manager captures into its stand-in ledger, as `typed` does.
- Capture text, exactly:

  ```
  Notes on the form "<heading>" (round <roundId>):
  <label>: <text>
  ```

  one `<label>: <text>` line per note, in the order above.
GIVEN a worker's form passed to the user WHEN the user submits with a form note and a note on question 2 THEN the manager's ledger gains one captured card whose request holds both lines, with source `form:<roundId>@…`
GIVEN a manager's own form WHEN the user submits with a note on question 1 THEN that manager's ledger gains the captured card
GIVEN a form with no notes WHEN submitted THEN nothing is captured
GIVEN a form from a session with no manager WHEN submitted with notes THEN nothing is captured
Tests:     `review.test.ts`: one table test of the event: fires with the pinned payload for a manager's own form, a held
           worker form and an unheld worker form whose presenter has no chat profile; labels and order; a returned
           form's second submit; a round with a reviewer-settled item (absent from the event); no event with no notes, on cancel, on a draft.
           `capture.test.ts`: a table for `formNotes` and the pick: presenter manager wins; owner manager when the
           presenter is not one; neither is a manager → nothing; exact text and source; the settle wait joined;
           skipped with no ledger and for a demo manager.
Done when: compiles; the test gate runs the tests above
Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| the five files to modify exist: `src/plugins/forms/contract.ts`, `src/plugins/forms/main/review.ts`, `src/plugins/forms/main/start.ts`, `src/plugins/managers/main/capture.ts`, `src/plugins/managers/main/start.ts` | wigley-ai-gui@mgr-retro-1216 | tree | holds | all present at 9a07a4a08 |
| `src/plugins/forms/main/review.test.ts` exists and tests `createReviewHold`, chat profiles included | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.test.ts` (`createReviewHold` and `profileOf` used; its `reviewHoldOf` service stub gained `releaseAnswersWith` at 1019 in task 03) |
| `src/plugins/managers/main/capture.test.ts` exists, table-driven over `createCapture` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/capture.test.ts` 14–40 (`captureFor` deps, `it.each`); unchanged since 34e0d9952 |
| forms main declares no events today, typed `Record<never, never>` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/start.ts` 129–135 (`FormsApi` third type argument, 132); unchanged since 34e0d9952 |
| a plugin's own events are typed through `MainApi`'s third type argument and published with `emit` under `<plugin>.<event>`; listeners run before `emit` returns | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/contracts/plugin.ts` 1300–1307 (`Ev`), 398–416 (`QualifiedEvents`, `emit`; "Listeners run before `emit` returns" 410); unchanged since 34e0d9952 |
| managers main depends on forms (its manifest) | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/manifest.ts` 100–109 (`dependsOn.main` lists `forms`); unchanged since 34e0d9952 |
| the events managers `start.ts` hears are a `QualifiedEvents` intersection to extend with forms | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/start.ts` 161–168 (`ManagersApi` fourth type argument: chat, sessions, mailbox); task 05 left it as it was |
| task 05's changes to managers `start.ts` leave the capture, `chat.typedSent` and route-gate wiring this task joins as they were | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/start.ts` 05 adds only the `createResultHold` import 139, `resultHold.linksChanged()` 1152, `resultHold`/`resultsHeld` 1751–1761, `stopped` 1777, their disposal 2123–2124; `createCapture` 1596–1603, `chat.typedSent` 1604–1606, `createRouteGate` 1622–1629 unchanged |
| `createReviewHold` takes one deps object that can gain an `emit` dep, built in forms main `start.ts` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.ts` 537–555; `src/plugins/forms/main/start.ts` 243–264 |
| `hold.presenter().show` hands the listener on to the inner presenter, a site to wrap `finish` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.ts` 902–911 |
| every agent's form passes through `hold.presenter().show`; confirm and preview are not agent forms (task text corrected) | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/start.ts` 283: only the agents' service shows through `hold.presenter`; the confirm service (`confirmForms`, 293–311, `leading(agentsShows.presenter)`) and the preview service (312–325, `presenter.quiet`) bypass it |
| a manager's own form is passed the plain listener today | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.ts` 907–908 (`form.sessionId === form.ownerSessionId` gets `listener`) |
| a worker form held for review passes its submit through the shown listener's `finish`, and the hold and its hand-off mail start synchronously inside that call | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/shared/agent-forms/form-service.ts` 1201–1211 (`finish` → `holdSubmit`), 1319–1338 (`routing.answersHeld`); `src/plugins/forms/main/review.ts` 805–830 (`answersHeld` → `sendHandOff`), 730–750 (`handOff`), 626–630, 494–499 (`mailbox.send`) |
| task 03's `releaseAnswersWith` (and `releaseAnswers`) end the held form without passing through the presenter listener's `finish`, so the wrap never sees a reviewer-filled body | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/shared/agent-forms/form-service.ts` 2496–2515 → `releaseSubmit` 1341–1347 → `endForm`; the listener's `finish` (1201) runs only from the page; `src/plugins/forms/main/review-tools.ts` 1639 is the release call |
| `withAnswerCopy` returns early in several cases | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.ts` 841–850 (not submitted, held for review, presenter with no chat profile); it wraps only forms shown outside their owner (907–909) |
| a finish end is `submitted` or `cancelled`, and a draft arrives through `draft`, not `finish` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/contracts/agent-forms.ts` 27, 55–58; `src/shared/agent-forms/form-service.ts` 1188–1212 |
| a headless auto-answer never reaches the presenter | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/shared/agent-forms/form-service.ts` 2059–2068 ("saved answered and returned, and shows nowhere") |
| a returned form's second submit is shown again through the presenter | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/shared/agent-forms/form-service.ts` 2516–2522 (`returnAnswers`), 1268–1287 (`showIn` → `presenter.show`); `src/contracts/agent-forms.ts` 241–248 |
| the form body carries a form note | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/contract.ts` 473–474 (`FormBody.note`); unchanged since 34e0d9952 |
| each answerable kind's `result` carries the item's notes, a not-applicable item's included | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/kinds/answer-results.ts` 65–85 (`answerResult`), 95–108 (`addNotesAndDontAsk` whatever the status); question `src/plugins/forms/main/kinds/question/question-format.ts` 527, memory review `src/plugins/forms/main/kinds/memory-review/memory-review-format.ts` 231–235, finding `src/plugins/forms/main/kinds/finding/finding-format.ts` 724–750 |
| the submitted body holds only shown items, with no reviewer-settled entry and no `reviewer_filled` list at the user's submit | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/round.ts` 861–899 (`shownBodyOf` drops `settled_by` entries, settled items, and the `REVIEWER_FILLED_BODY_KEY` list 873–876); `readFormBody` 312–330 keeps the list only when the body holds one; the `settled_by` marks are added only inside `answersResult` 670–715 (`settledResult` 631–638, fills 691–711) |
| the body the user submits holds only the user's own notes, so no manager-filled note is captured as a user note | wigley-ai-gui@mgr-retro-1216 | tree | holds once this task's `round.ts` edit lands (main agent ruling) | a new form re-sent with the fingerprint of a round task 03 released with fills is pre-filled from that save: `src/shared/agent-forms/form-service.ts` 1447–1464 (`openNewForm` → `prefillDraft`), 312–330; `src/plugins/forms/main/round-type.ts` 60–81 keeps each entry through `withoutDontAsk` (`src/plugins/forms/main/kinds/answer-results.ts` 51–53, notes kept); the saved filled entry's notes are the user's note plus the manager's cite (`src/plugins/forms/main/review-tools.ts` 730–763, `notesWithCite` `src/plugins/forms/main/kinds/answer-results.ts` 89–91), and `shownBodyOf` keeps that entry while dropping the `reviewer_filled` list (`src/plugins/forms/main/round.ts` 873–876; plan.md Rulings "shownBodyOf keeps filled entries visible as picks with the cite in notes"), so a user submit of that draft carries the manager's cite as an item note with nothing left to tell it apart |
| task 03's reviewer fills come after the user's submit and do not reach this read (task text corrected) | plan | sibling | holds | `03-release-blank-answers.md` Decisions "Who answered" 34–37: the list is filled by `release_round` after the user's submit, and the mark is added only to `answersResult` results; built as `filledBody` in `src/plugins/forms/main/review-tools.ts` 730–763 |
| `wholeOf` gives the whole round and its answers, with whole-round numbering, for a returned round | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/round.ts` 568–605 (now also maps a `reviewer_filled` list to whole indexes, 594–600, only when the body holds one) |
| the whole round has a `heading` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/contract.ts` 272–273 (`Round.heading`), 315–316 (`ReturnedRound.whole`) |
| kind nouns are `question`, `finding`, `memory review` (lowercase, to capitalize) | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/kinds/question/question-format.ts` 568, `src/plugins/forms/main/kinds/finding/finding-format.ts` 781, `src/plugins/forms/main/kinds/memory-review/memory-review-format.ts` 277 |
| an item's title can be read for the label | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/round.ts` 1316 (`itemTitleOf`); `src/plugins/forms/main/review.ts` 113–117 builds `<noun> <n> "<title>"` |
| the shown form names the presenting session and the owner by the app's id, which is the managers row id | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/contracts/agent-forms.ts` 61–67 (`sessionId`, `ownerSessionId`); `src/plugins/forms/main/review.ts` 484 (`ownerRowId: hold.ownerSessionId`); `src/plugins/managers/main/start.ts` 1604–1606 (`capture.typed(sessionId, …)`) |
| `capture.typed` captures into `ledgerOf(row)` with a `chat:<host>@<ISO>` source, skipping a non-manager and a row with no ledger | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/capture.ts` 51–78 |
| a capture joins the row's `settled(rowId)` wait synchronously, before `typed` returns | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/capture.ts` 34–48 (`track`), 68–76, 79–84 |
| the route gate awaits `capture.settled(rowId)` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/route-gate.ts` 64–67; `src/plugins/managers/main/start.ts` 1622–1629 |
| `ledgerOf` is the manager's first real domain | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/start.ts` 1598 |
| `typed` skips demo managers through `isManager`; fixture managers capture to their stand-in ledger (task text corrected) | wigley-ai-gui@mgr-retro-1216 | tree | holds | `isManager` is `isRealManager`, `Object.hasOwn(real.managers, rowId)` (`src/plugins/managers/main/start.ts` 350–351, 1597): it leaves out demo managers only (`src/plugins/managers/main/capture.ts` 10–11); a self-test or drive fixture manager is a real manager whose ledger is the fixture's stand-in domain (`src/plugins/managers/main/start.ts` 287–309, `src/plugins/managers/main/selftest-fixture.ts` 15–31) |
| task 03 edits `src/plugins/forms/main/review.ts` | plan | sibling | holds | `03-release-blank-answers.md` Files; landed in 687d35ee6 (hand-off wording only, `src/plugins/forms/main/review.ts` 423–426) |
| task 05 edits `src/plugins/managers/main/start.ts` | plan | sibling | holds | `05-result-with-stop.md` Files; landed in 9af901309 |

## Proof

Commit afeb6e86c · proof: diff read: notesSubmitted in forms contract, capture.formNotes in capture.ts, shownBodyOf reviewer-filled restore; wave compile passed · concerns: manager.md 225-226 still says planned (task 06); captureInto reorders typed checks (slash/blank before isManager); review.test before-hand-off proof relies on synchronous mailbox.send in finish; asTheUserLeftIt drops only the last line, so a multi-line cite leaks into the note
