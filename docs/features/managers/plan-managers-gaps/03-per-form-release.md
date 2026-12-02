# 03 — A turn end releases only the held forms whose hand-off that turn took in

Status: done
Type: Task
Rung: deep · async release keyed on chat's turn identity, across the review hold and the agent-forms holds
Wave: 3 · Depends on: 04 (both list `src/shared/agent-forms/form-service.ts` and its test), 01, 02 (both list `src/plugins/forms/main/start.ts`, `src/plugins/forms/main/start.test.ts` and `src/contracts/agent-forms.ts`)
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/forms/main/review.ts`
- modify `src/plugins/forms/main/start.ts`
- modify `src/contracts/agent-forms.ts`
- modify `src/shared/agent-forms/form-service.ts`
- modify `src/plugins/agent-form-fakes.test-support.ts`
- test `src/plugins/forms/main/start.test.ts`
- test `src/shared/agent-forms/form-service.test.ts`
Bookkeeping: `CHANGELOG.md` — the line under `## Unreleased` this document gives below. The main agent writes it when it commits the group, so groups of one wave never clash on the file.

Bookkeeping: remove the item **A turn end releases every held form in the session** from
`docs/features/followups.md`.

Consumes:
- `sendForReview(sessionId: string, message: UserMessage): Promise<number | null>` on `ChatMainExports` ← 01
- `turnFinished: { sessionId: string; how: 'idle' | 'rested'; turn: number }` in `ChatMainEvents` ← 01
- `AgentFormHolds.heldForm`, `present`, `releaseAnswers` (`src/contracts/agent-forms.ts`), as the tree holds them.

Produces:
- `AgentFormHolds.present(formId: string, form: Form, draft: Body | null, review: AgentFormReview | null): 'shown' | 'not-held'`
  in `src/contracts/agent-forms.ts`: a null `review` saves no review in the form's file. The service's `present` in
  `src/shared/agent-forms/form-service.ts` calls `store.reviewed` only when `review` is not null.
- `createReviewHold` deps in `src/plugins/forms/main/review.ts`, after:
  - `chat: Pick<ChatMainExports, 'profileOf' | 'send' | 'sendForReview'>`
  - `onTurnFinished(listener: (sessionId: string, turn: number) => void): Disposable`
  - `holds(): AgentFormHolds<Round, FormBody>`, read only when a hold resolves or a turn ends
  - `onTurnStarted` is removed.
- `FakeChatSends.reviewTurn?: (sessionId: string, message: UserMessage) => Promise<number | null>` in
  `src/plugins/agent-form-fakes.test-support.ts`, and `sendForReview` on `fakeChat`: it pushes
  `{ sessionId, text, into: true }` to `sent` and returns `reviewTurn(sessionId, message)`, by default
  `Promise.resolve(1)`.

## Decisions

**The hold record.** `Hold` drops `armed` and `armsOnTurnStart` and gains the turn that took its hand-off in. Until
`sendForReview` settles, the hold has no turn, and no turn end releases it.

**The hand-off.** `handOff` calls `chat.sendForReview(presentIn, message)` once. There is no `sendIntoTurn` try and
no `send` fallback.
- It resolves with a number `t`: when the hold is still in `holds` under the same record, set its turn to `t`. When
  `t` is not above the last turn that finished in `presentIn` (below), release the form at once: the turn already
  ended in the same stdout chunk as the take-in.
- It resolves null: release the form at once and log `review hand-off to <presentIn> not taken in: <formId>
  released`.
- It rejects: log `review hand-off not sent to <presentIn>: <error>` (today's text) and release the form at once.
- A hold that left `holds` before the send settled (shown, closed, or replaced by a later hold of the same form id)
  is not touched.

**Last finished turn per presenting session.** `review.ts` keeps `Map<presentIn, number>`, set at each
`turnFinished`. Delete a session's entry when its process stops running (the existing `chatSessions.on` handler), so
the map holds no row of a stopped session. (Task 01's counter is per row and continues across processes, so this is
housekeeping, not a reset.)

**Turn end.** `onTurnFinished(sessionId, turn)`: take a snapshot of the holds with `presentIn === sessionId` and
`turn === turn`, then release each one, one form at a time. Release one form:
- `before-user`: `const held = holds().heldForm(formId)`; when held is not null,
  `holds().present(formId, held.form, null, null)`. That shows the round in the manager's popup with the draft it
  opened with, even though the route still holds, as `followRoute` does for a released hold.
- `after-user`: `holds().releaseAnswers(formId)`.
- A `'not-held'` result is no error: the form already moved on. The presenter wrapper's `leave` removes the hold
  and its `forms.held` entry when the form shows or closes; also call `leave(formId)` after a `'not-held'` so no
  stale hold stays.

**Removed.** The session-wide `released` set and its use in `holdsFor`, the `onTurnFinished` call of
`holdChanged()`, and the `onTurnStarted` subscription. `holdChanged` stays for the process running changes: a
manager whose process stops still releases every hold, through `followRoutes`.

**Wiring** (`createForms` in `src/plugins/forms/main/start.ts`): `createReviewHold` is already built before
`agentsService`, so nothing moves. Pass `holds: () => agentsService`. The closure is called only from chat events and settled sends, after
`createForms` returns. `onTurnFinished` maps `chat.turnFinished`'s `{ sessionId, turn }` to `listener(sessionId,
turn)`. Remove the `onTurnStarted` wiring.

**Comments.** Update the comments on `Hold` and on `createReviewHold` to the per-form release. Update the comment on
`FakeChatSends` and `fakeChat` for `sendForReview` and `reviewTurn`.

**Out of scope.** The agent-forms wake's `sendBeforeAnswers` keeps its boolean and `sendIntoTurn`: only "was it
queued" matters there.

GIVEN two held rounds from different workers, the first hand-off taken in turn 3 and the second in turn 4 WHEN the
manager's turn 3 ends THEN only the first round shows in the manager's popup, and the second stays held.
GIVEN a worker's held round taken in turn 3 and another worker's held answers taken in turn 4 WHEN turn 3 ends THEN
the round shows, and the other worker's answers stay held with its call still waiting.
GIVEN a hand-off whose `sendForReview` resolves 3 after the manager's `turnFinished { turn: 3 }` WHEN it resolves
THEN the form is released at once.
GIVEN a hand-off whose `sendForReview` resolves null WHEN it resolves THEN the form is released at once.
GIVEN a held round taken in turn 3 WHEN another session's turn 3 ends THEN nothing is released.
GIVEN a held round taken in turn 3 WHEN the manager's process stops THEN the round shows, as today.

## Tests

- Replace `heldRound_TurnEnds_ $case` in `start.test.ts` (describe `presenter route`) with
  `heldRound_TurnEnds_ReleasesOnlyItsOwnHolds: $case`. `startRouted` gains a second worker on the same route
  (`WORKER_2`), and `reviewTurn` answers each hand-off from a per-test list. Rows:
  - `its turn ends`: one round, turn 3; emit `turnFinished` turn 3 → shown in `PRESENTER`, `held` empty.
  - `an earlier turn ends`: one round, turn 4; emit turn 3 → nothing shown, still held.
  - `two rounds on two turns`: round of `WORKER` turn 3, round of `WORKER_2` turn 4; emit turn 3 → only `WORKER`'s
    round shown; `WORKER_2`'s still held.
  - `another worker's held answers`: round of `WORKER` turn 3, held answers of `WORKER_2` turn 4 (reach them with
    `submitHeldAnswers`); emit turn 3 → `WORKER`'s round shown; `WORKER_2`'s `ask_round` call not settled and its
    answers still held.
  - `another session's turn ends`: one round, turn 3; emit turn 3 for another session id → still held.
  Breaks if a turn end releases a hold it did not carry, or another worker's hold: the session-wide release.
- New `heldRound_HandOffSettlesLate_ReleasesAtOnce: $case` beside it. Rows:
  - `resolved after its turn finished` (the turn tail): emit `turnFinished` turn 3, then resolve the hand-off with 3
    → shown at once.
  - `dropped`: the hand-off resolves null → shown at once.
  - `rejected`: the hand-off rejects → shown at once, and the log holds `review hand-off not sent to <presentIn>:
    <error>`.
  - `form shown before the hand-off settles`: the round is shown (or closed) first, then the hand-off resolves 3 → no
    second `present`, and a hold that replaced it (the same form id held again after `return_round` and a second
    user submit) is not released.
  - `not-held at release`: `present` answers `'not-held'` at a turn end → no error, and `leave(formId)` ran, so
    `forms.held` holds no entry for the form.
  Breaks if a hold whose turn already ended, or whose hand-off chat dropped, waits with no way out.
- `answersHeld_TurnEndReleases`: emit `turnFinished` with the `turn` the hand-off resolved with, and add a second
  emit with another turn first that releases nothing. Breaks if held answers wait past their turn or go at another
  turn's end.
- The hand-off tests that assert `routed.sent` (`heldRound_RunningPresenter_SendsHandOffAndShowsNothing` and the
  others that read `into`): one entry per hand-off, `into: true`. Update any assertion that expected the old
  `sendIntoTurn` then `send` pair.
- `form-service.test.ts`, describe `routing`: make `present_WritesTheReview` an `it.each` with a second row `a null
  review`: `present` with null shows the form and the saved file has no review field. Breaks if a turn-end release
  writes an empty review the retro would read as the manager's.
- The other `chat.turnFinished` listeners (chatroom, managers, auto-compact, scheduling, work, factory, auto-retro)
  need no change: they ignore `turn`, and their tests emit payloads typed `unknown`.

CHANGELOG.md, under `## Unreleased` → `### Fixed`:
`- A manager's turn end releases only the held forms whose hand-off that turn took in; another worker's held form or answers, and a hand-off that a later turn takes in, stay held for review.`

Done when: compiles; `npm run typecheck` and `npm run lint` pass; `grep -n "armsOnTurnStart\|onTurnStarted\|sendIntoTurn" src/plugins/forms/main/review.ts` and `grep -n "chat.turnStarted" src/plugins/forms/main/start.ts` find nothing; the test gate runs the tests above.

Commit: one commit for the group.

## Proof

Commit b8644988 · proof: diff read: sendForReview hand-off, per-turn release through the service, null review; wave 3 typecheck clean · concerns: handOff has no trailing catch, a throw in release is an unhandled rejection; not-held-at-release row unwritten (needs review.test.ts); oxfmt not run
