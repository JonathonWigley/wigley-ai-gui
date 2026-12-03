# 04 — Hold without the turn-end release

Status: done
Type: Task
Rung: deep · changes the lifecycle of an async hold that races the hand-off send, and widens a shared slot type another task consumes
Wave: 2 · Depends on: 01 (the tab strip render gets the user's sign-off before the rest is built)
Plan: [plan.md](plan.md)

A held worker form stays held until the manager reviews it, or until the manager's process stops. The end of
the turn that took the hand-off in no longer releases it. The hold records that turn in `forms.held`, so task
07 can remind the manager.

Line numbers are from this tree at f5dc1d89. Re-read each line before you edit it.

Files:
- modify `src/plugins/forms/main/review.ts`
- modify `src/plugins/forms/main/start.ts` (only the `onTurnFinished` wiring at 192-195 goes)
- modify `src/plugins/forms/contract.ts`
- test `src/plugins/forms/main/start.test.ts` (the hold's lifecycle tests live here; `review.test.ts` tests only
  the text builders and does not change)
- test, literals only: `src/plugins/managers/page/start.test.ts` (282, 555),
  `src/plugins/managers/main/start.test.ts` (1695, 1706), `src/plugins/managers/main/stop-reports.test.ts` (234),
  `src/plugins/managers/main/owns-open-form.test.ts` (7), `src/plugins/managers/main/close-exemption.test.ts`
  (116). Each builds a `HeldRound` literal that must gain the new fields to compile.

Consumes: nothing from another task.

Produces:
- In `src/plugins/forms/contract.ts`, `HeldRound` (845-849) after this task:
  ```ts
  export interface HeldRound {
    roundId: string;
    presentIn: string;
    stop: ReviewStop;          // as now
    heading: string;           // the held form's heading
    handedOffTurn: number | null;
  }
  ```
  `handedOffTurn` is the turn of `presentIn` that took the hand-off in. It is null until `chat.sendForReview`
  resolves with a turn, and it stays null when the send fails or resolves null (the hold is released then).
  `heading` is `form.form.heading` of the held form. Task 07 reads both fields.

Decisions:
- `handedOffTurn` is the name from plan.md. `heading` is an addition this task makes: the reminder text task 07
  pins names each form's heading, and the managers plugin must not read the forms plugin's saved files.
- `Hold.turn` (review.ts:224-229) goes. The slot entry's `handedOffTurn` is the one record of the turn.
- `holdAt` (review.ts:362-412) writes `{ roundId, presentIn, stop, heading: form.form.heading, handedOffTurn: null }`
  into `deps.held` (now 375-380).
- `handOff` (review.ts:328-356):
  - Now: on a resolved turn it sets `hold.turn = turn`, then releases at once when
    `turn <= (lastFinishedTurn.get(presentIn) ?? 0)`.
  - After: on a resolved turn it rewrites the owner's slot entry for this `roundId` with `handedOffTurn: turn`.
    It does not release. The `hasTurnEnded` check goes.
  - The null branch (log `review hand-off to ${presentIn} not taken in: ${formId} released`, then release) stays.
  - The rejection branch (log `review hand-off not sent to …`, then release) stays.
  - When the hold left before the send settled, the resolve writes nothing.
- The review hold no longer listens to turn ends. Remove all of these:
  - the `onTurnFinished` dep of `createReviewHold` (review.ts:254-257) and its subscription (review.ts:482-490,
    which sets `lastFinishedTurn` and releases each hold whose turn ended).
  - `lastFinishedTurn` (review.ts:270-272, with its comment) and its delete in the `chatSessions.on` listener
    (review.ts:477-479, the `if (!isNowRunning)` block).
  - the `onTurnFinished` entry in the `createReviewHold` call in `src/plugins/forms/main/start.ts` (192-195,
    `api.events.on('chat.turnFinished', …)`).
  No other code in the forms plugin reads `chat.turnFinished`. The forms manifest has no entry for it
  (`reads: { main: [], page: [] }`, manifest.ts:19), so the manifest does not change.
- The rest of the `chatSessions.on` listener (review.ts:467-481: the `running` map and `holdChanged()`) does not
  change. The process-stop release does not change.
- Rewrite the doc comment at review.ts:231-245 to the after-state: a hold ends on a review tool, on the
  process stop of `presentIn`, or on a failed or untaken hand-off. Remove the turn-end release sentence. The
  last sentence ("`holds` is read only when a hand-off settles or a turn ends") becomes "`holds` is read only
  when a hand-off settles".
- The `Hold` doc comment (review.ts:220-222, "the turn of that session that took its hand-off in") loses that
  part with `Hold.turn`.
- Do not edit `AGENTS.md`. Lines 437-439 ("each hold records the turn that took its hand-off in, and that
  turn's end releases that one form") go stale. Task 08 rewrites them.

GIVEN a worker form held for a running manager, WHEN the hand-off resolves with turn 3, THEN `forms.held` holds
the entry with `handedOffTurn: 3` and the form stays held.
GIVEN that hold, WHEN the manager's turn 3 finishes, THEN the form stays held and is not shown to the user.
GIVEN a hand-off that resolves with turn 3 after turn 3 already finished, THEN the form stays held with
`handedOffTurn: 3`.
GIVEN a held form, WHEN the manager's process stops, THEN the form shows in the presenter, as now.
GIVEN a hand-off that resolves null or rejects, THEN the hold is released, as now.

Tests (all in `src/plugins/forms/main/start.test.ts`):
- `answersHeld_TurnEndReleases` (1612) becomes `answersHeld_TurnEnd_StaysHeld`. It ends the turn with `endTurn`
  and expects the answers still held. Break caught: the turn-end release comes back for an after-user hold.
- `heldRound_TurnEnds_ReleasesOnlyItsOwnHolds` (it.each, 2091-2168) becomes
  `heldRound_TurnEnds_StaysHeld`. Each row now expects every hold to stay, the matching-turn row included.
  Break caught: any turn end, own or other, releases a hold.
- `heldRound_HandOffSettlesLate_ReleasesAtOnce` (it.each, 2173-2244): change the row
  'resolved after its turn finished' to expect the round still held with `handedOffTurn: 3`. Rename that row
  so it says the hold stays. The rows 'dropped', 'rejected' and 'form shown before…' keep their expectations.
  Break caught: a late resolve after the turn ends releases the hold.
- `heldRound_RunningPresenter_SendsHandOffAndShowsNothing` (1236): the expected entry at 1245 becomes
  `{ roundId, presentIn: PRESENTER, stop: 'before-user', heading: <the fixture's heading>, handedOffTurn: 1 }`.
  Add an assert before the send settles that the entry has `handedOffTurn: null`. Break caught: the turn is not
  written, or is written before the send resolves.
- `heldRound_PresenterStops_ShowsInPresenter` (1260) does not change. It pins the process-stop release.
- The other `HeldRound` literals in forms `start.test.ts` (1487, 2309) and the managers test files listed in
  Files gain `heading` and `handedOffTurn`. Use `handedOffTurn: null` unless the test needs a turn.

Done when:
- `npm run typecheck` passes.
- The forms and managers test files listed in Files pass.
- No code in `src/plugins/forms/main/review.ts` or the forms `start.ts` subscribes to `chat.turnFinished`, and
  `lastFinishedTurn` no longer exists.

Changelog: A worker form held for a manager's review now stays held until the manager reviews it or the
manager's process stops; the end of the manager's turn no longer shows it to the user.

Commit: one commit for the group

## Proof

Commit c18249c3 · proof: diff read; HeldRound matches Produces; stale hand-off guard (isStillHeld) keeps a replaced hold's entry; wave typecheck and full suite as task 02 · concerns: review.test.ts edited outside Files (its harness passed onTurnFinished; forced by the task); late-settle test renamed KeepsTurnOrReleases; AGENTS.md 437-439 stale, left for task 08
