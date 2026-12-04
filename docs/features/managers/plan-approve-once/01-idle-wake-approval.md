# 01 — Idle wake marks the approval posted

Status: not started
Type: Task
Rung: deep · crosses async timing between the wake send, its timer and the held calls
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/shared/agent-forms/form-service.ts` · test `src/shared/agent-forms/form-service.test.ts`
Bookkeeping: remove the item "An at-once wake to an idle session can report `approval_posted: false`" from
           `docs/features/followups.md`
Consumes:  none
Produces:  no new export. `wakeForFinishedForm` in `src/shared/agent-forms/form-service.ts` changes behaviour.
Decisions: form `1796349892-9eb8ddb7` question 2, choice 1: the wake's wait covers a turn that starts at idle, and the
           approval counts as posted · the held calls still return at `MESSAGE_QUEUE_TIMEOUT_MS` (3000), so a
           running turn that calls `collect_last_round` never waits on its own turn's end · Decided notice "A worker's
           form passed by its manager needs no route change, only a test".

## The change

Today `wakeForFinishedForm` races the wake send against `MESSAGE_QUEUE_TIMEOUT_MS` through `sendAheadOfAnswers`. When
the timer wins, the result is `false`, and the real result of `session.wake.formFinishedUnheard` is lost. At idle the
wake starts a turn: a resting row starts its process first, so the send often settles after 3 seconds, with `true`.

After the change:

- The held calls are released at the first of: the wake send settles, or `MESSAGE_QUEUE_TIMEOUT_MS` passes. This is as
  today.
- When the timer passes first, the code still waits for the wake send. When that send settles `true` later, it sets
  `end.messagePosted = true`, calls `session.store.markMessagePosted(open.record)`, and calls
  `saveSubmitMessageFields(session, open, end.body, true)`.
- When the timer passes first, the timeout calls `saveSubmitMessageFields(session, open, end.body, false)` as today. A
  later `true` calls it a second time with `true`. A later `false` does nothing more.
- A collect that returns after the late `true` carries `messagePosted: true`. The order holds at idle: the wake send
  resolves when its turn starts (`chat.sendForReview` resolves with the turn that took the message in), and the agent's
  `collect_last_round` comes later in that turn.
- The `endForm` path with a waiting call (`sendBeforeAnswers`) stays as it is: `chat.sendIntoTurn` never writes a
  message late, so its `false` is final.

Keep `sendAheadOfAnswers` for the `endForm` path. Give the wake path its own small helper, or give
`sendAheadOfAnswers` a second callback for the late result. Pick the one with less code.

## Behaviour

GIVEN a form sent at once whose submit carries an approval line, and a wake send that settles `true` after
`MESSAGE_QUEUE_TIMEOUT_MS`
WHEN a collect runs after the send settles
THEN the collect returns `messagePosted: true`, and the saved file holds `message_posted: true` and `sent_queued: true`.

GIVEN the same form and a wake send that never settles
WHEN `MESSAGE_QUEUE_TIMEOUT_MS` passes
THEN the held collect returns `messagePosted: false`, as today.

GIVEN a worker's form held for review, which the reviewer presents to the user, and a call of the worker that waits on
it
WHEN the user submits with a choice tagged `approves`
THEN the service calls `wake.sendBeforeAnswers` with the worker's app session id and the `Approved in form:` line, and
the call returns `messagePosted: true` when that send resolves `true`.

## Tests

In `src/shared/agent-forms/form-service.test.ts`, `describe('the wake', …)`:

- New row `marks the approval posted when the wake settles after the queue timeout`: `wakeHeard` returns a promise that
  resolves `true` after `MESSAGE_QUEUE_TIMEOUT_MS + 1000`. Advance the timers past it, then collect. Assert
  `messagePosted: true`, the file's `message_posted: true` and `sent_queued: true`, and `sent` equal to `[false, true]`.
- The row `releases the held calls when the wake send never settles` stays unchanged and passes.

In the same file, beside the row `present shows the held form with the reviewer's form and no reviewer draft, and the
owner's call gets its answers`:

- New row `a presented form's approval posts into the owner's turn`: use `approvalType()`, hold the form for review,
  present it, submit with the approving pick. Assert that `sendBeforeAnswers` got the owner's app session id (the
  session's `sessionId`, as `'app-1'` in the wake rows) and the line `Settle up` that `approvalType()` makes, and that
  the call returns `messagePosted: true`. Read the existing review rows for how a test holds and presents a form.

Done when: `npm run typecheck` passes; the test gate runs `src/shared/agent-forms/form-service.test.ts`.
Commit:    one commit for the group.

## Proof

