# 04 — Capture form notes as intake cards

Status: not started
Type: Task
Rung: hard · adds a cross-plugin event from forms to managers, which the route gate's wait depends on
Wave: 3 · Depends on: 03 (both edit `src/plugins/forms/main/review.ts`), 05 (both edit `src/plugins/managers/main/start.ts`)
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/forms/contract.ts` · modify `src/plugins/forms/main/review.ts` · modify `src/plugins/forms/main/start.ts` · modify `src/plugins/managers/main/capture.ts` · modify `src/plugins/managers/main/start.ts` · test `src/plugins/forms/main/review.test.ts` · test `src/plugins/managers/main/capture.test.ts`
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
| the five files to modify exist: `src/plugins/forms/contract.ts`, `src/plugins/forms/main/review.ts`, `src/plugins/forms/main/start.ts`, `src/plugins/managers/main/capture.ts`, `src/plugins/managers/main/start.ts` | wigley-ai-gui@mgr-retro-1216 | tree | holds | all present at 8d9c62fa9 |
| `src/plugins/forms/main/review.test.ts` exists and tests `createReviewHold`, chat profiles included | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.test.ts` (`createReviewHold` and `profileOf` used) |
| `src/plugins/managers/main/capture.test.ts` exists, table-driven over `createCapture` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/capture.test.ts` 14–40 (`captureFor` deps, `it.each`) |
| forms main declares no events today, typed `Record<never, never>` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/start.ts` 129–135 (`FormsApi` third type argument) |
| a plugin's own events are typed through `MainApi`'s third type argument and published with `emit` under `<plugin>.<event>`; listeners run before `emit` returns | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/contracts/plugin.ts` 1300–1307 (`Ev`), 398–416 (`QualifiedEvents`, `emit`; "Listeners run before `emit` returns" 410) |
| managers main depends on forms (its manifest) | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/manifest.ts` 100–109 (`dependsOn.main` lists `forms`) |
| managers `start.ts` has a `Heard` set of `QualifiedEvents` to extend with forms | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/start.ts` 160–167 (chat, sessions, mailbox) |
| `createReviewHold` takes one deps object that can gain an `emit` dep, built in forms main `start.ts` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.ts` 535–553; `src/plugins/forms/main/start.ts` 243–264 |
| `hold.presenter().show` hands the listener on to the inner presenter, a site to wrap `finish` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.ts` 900–909 |
| every agent's form passes through `hold.presenter().show`; confirm and preview are not agent forms (task text corrected) | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/start.ts` 283: only the agents' service shows through `hold.presenter`; the confirm service (`confirmForms`, 293–311, `leading(agentsShows.presenter)`) and the preview service (312–325, `presenter.quiet`) bypass it, so a confirm round's notes would publish no event |
| a manager's own form is passed the plain listener today | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.ts` 905–906 (`form.sessionId === form.ownerSessionId` gets `listener`) |
| a worker form held for review passes its submit through the shown listener's `finish`, and the hold and its hand-off mail start synchronously inside that call | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/shared/agent-forms/form-service.ts` 1201–1211 (`finish` → `holdSubmit`), 1319–1337 (`routing.answersHeld`); `src/plugins/forms/main/review.ts` 803–828, 728–744, 624–628 (`mailbox.send` called in `handOff`) |
| `withAnswerCopy` returns early in several cases | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.ts` 839–848 (not submitted, held for review, presenter with no chat profile); it wraps only forms shown outside their owner (905–907) |
| a finish end is `submitted` or `cancelled`, and a draft arrives through `draft`, not `finish` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/contracts/agent-forms.ts` 27, 55–58; `src/shared/agent-forms/form-service.ts` 1188–1212 |
| a headless auto-answer never reaches the presenter | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/shared/agent-forms/form-service.ts` 2058–2068 ("saved answered and returned, and shows nowhere") |
| a returned form's second submit is shown again through the presenter | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/shared/agent-forms/form-service.ts` 2503 (`returnAnswers`), 1268–1287 (`showIn` → `presenter.show`); `src/contracts/agent-forms.ts` 233–240 |
| the form body carries a form note | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/contract.ts` 473–474 (`FormBody.note`) |
| each answerable kind's `result` carries the item's notes, a not-applicable item's included | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/kinds/answer-results.ts` 65–101 (`addNotesAndDontAsk` whatever the status); question `src/plugins/forms/main/kinds/question/question-format.ts` 527, memory review `src/plugins/forms/main/kinds/memory-review/memory-review-format.ts` 231–235, finding `src/plugins/forms/main/kinds/finding/finding-format.ts` 724–750 |
| the submitted body holds only shown items, so no reviewer entry reaches the read (task text corrected) | wigley-ai-gui@mgr-retro-1216 | tree | holds | no `settled_by` reaches that read: the user's body holds only shown items (`src/plugins/forms/main/round.ts` 773–795 `shownBodyOf` drops `settled_by` entries and settled items), `readFormBody` rebuilds entries from fixed fields (`src/plugins/forms/main/round.ts` 308–324; `src/plugins/forms/main/kinds/answer-results.ts` 18–32), and the mark is added only by `settledResult` inside `answersResult` (`src/plugins/forms/main/round.ts` 568–571, 602–635), so the skip rule never fires at the submit |
| task 03's reviewer fills come after the user's submit and do not reach this read (task text corrected) | plan | sibling | holds | `03-release-blank-answers.md` Decisions "Who answered": the list is filled by `release_round` after the user's submit, and the mark is added only to `answersResult` results ("the mark cannot ride on the entry"); nothing of it is in the body the user submits |
| `wholeOf` gives the whole round and its answers, with whole-round numbering, for a returned round | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/round.ts` 508–541 |
| the whole round has a `heading` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/contract.ts` 272–273 (`Round.heading`), 315–316 (`ReturnedRound.whole`) |
| kind nouns are `question`, `finding`, `memory review` (lowercase, to capitalize) | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/kinds/question/question-format.ts` 568, `src/plugins/forms/main/kinds/finding/finding-format.ts` 781, `src/plugins/forms/main/kinds/memory-review/memory-review-format.ts` 277 |
| an item's title can be read for the label | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/round.ts` 1225 (`itemTitleOf`); `src/plugins/forms/main/review.ts` 113–117 builds `<noun> <n> "<title>"` |
| the shown form names the presenting session and the owner by the app's id, which is the managers row id | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/contracts/agent-forms.ts` 61–67 (`sessionId`, `ownerSessionId`); `src/plugins/forms/main/review.ts` 482 (`ownerRowId: hold.ownerSessionId`); `src/plugins/managers/main/start.ts` 1602–1603 (`capture.typed(sessionId, …)`) |
| `capture.typed` captures into `ledgerOf(row)` with a `chat:<host>@<ISO>` source, skipping a non-manager and a row with no ledger | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/capture.ts` 51–78 |
| a capture joins the row's `settled(rowId)` wait synchronously, before `typed` returns | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/capture.ts` 34–48 (`track`), 68–76, 79–84 |
| the route gate awaits `capture.settled(rowId)` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/route-gate.ts` 64–67; `src/plugins/managers/main/start.ts` 1621–1629 |
| `ledgerOf` is the manager's first real domain | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/start.ts` 1596 |
| `typed` skips demo managers through `isManager`; fixture managers capture to their stand-in ledger (task text corrected) | wigley-ai-gui@mgr-retro-1216 | tree | holds | `isManager` is `isRealManager`, `Object.hasOwn(real.managers, rowId)` (`src/plugins/managers/main/start.ts` 349–350, 1595): it leaves out demo managers only (`src/plugins/managers/main/capture.ts` 10–11); a self-test or drive fixture manager is a real manager whose ledger is the fixture's stand-in domain (`src/plugins/managers/main/start.ts` 287–308, `src/plugins/managers/main/selftest-fixture.ts` 15–31), so `typed` captures for it |
| task 03 edits `src/plugins/forms/main/review.ts` | plan | sibling | holds | `03-release-blank-answers.md` Files |
| task 05 edits `src/plugins/managers/main/start.ts` | plan | sibling | holds | `05-result-with-stop.md` Files |

## Proof
