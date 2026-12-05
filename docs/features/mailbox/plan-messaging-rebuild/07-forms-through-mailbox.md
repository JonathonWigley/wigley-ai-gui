# 07 — Form hand-offs through the mailbox

Status: done
Type: Task
Rung: deep · crosses the forms review hold's async lifecycle into the mailbox's receipts, and managers' review reminder reads the turn it writes
Wave: 3 · Depends on: 04, 05
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/forms/main/review.ts`
- modify `src/plugins/forms/main/start.ts`
- modify `src/plugins/forms/manifest.ts`
- modify `src/plugins/agent-form-fakes.test-support.ts`
- modify `scripts/check-layers.mts` — the `src/plugins/agent-form-fakes.test-support.ts` entry's `layers` gain
  `src/plugins/mailbox/contract.ts` (for `fakeMailbox`); no other task of its wave edits this file
- test `src/plugins/forms/main/review.test.ts`
- test `src/plugins/forms/main/start.test.ts`

Consumes:
- `MailboxMainExports.send(request: SendRequest): Promise<SendResult>` and `mailboxMainKey` ← 05 (declared in 04's `src/plugins/mailbox/contract.ts`)
- `SendRequest`, `SendResult`, `Receipt`, `ReceiptState`, `MailRef`, `EventData` ← 04
- `EventData` member for `form-handoff`, exactly `{ kind: 'form-handoff'; roundId: string; ownerRowId: string; stop: 'before-user' | 'after-user' }` ← 04 (this plan's pick of the fields the spec names: "the round id for a hand-off"; 04 declares it)
- `ChatMainExports.profileOf`, `ChatMainExports.send` (tree, unchanged)

Produces:
- `createReviewHold(deps)` in `src/plugins/forms/main/review.ts`: its `deps` lose `randomHex` and `chat.sendForReview`, and gain `mailbox: Pick<MailboxMainExports, 'send'>`; `chat` narrows to `Pick<ChatMainExports, 'profileOf' | 'send'>`
- `fakeMailbox(sends?: FakeMailboxSends)` and `interface FakeMailboxSends` in `src/plugins/agent-form-fakes.test-support.ts`
- `reviewNotice` removed from `src/plugins/forms/main/review.ts`

## What changes

Today `handOff` (`review.ts` ~475-507) sends the hand-off text with `chat.sendForReview(presentIn, message)` and
reads the turn that took it in: a number writes `handedOffTurn` into the round's `formsHeldSlot` entry, `null`
releases the hold (`release(formId, hold)`), a rejection logs and releases. The message carries a chat `notice` built
by `reviewNotice`, whose id needs `randomHex` and `sendCount`.

After this task the hand-off is a mailbox event from `forms`:

- `handOff(formId, hold, text)` calls `deps.mailbox.send` with:
  - `from: { app: 'forms' }`, `to: [hold.presentIn]`, `kind: 'form-handoff'`
  - `body`: the text `handOffText` or `answersHandOffText` wrote, unchanged (the mailbox cuts its first line as the
    subject: `A form from "<owner>" (row <id>) waits for your review: …` or `The user answered the form from …`)
  - `refs: [{ type: 'file', value: <savedPath of the round> }]` (the saved round both hand-off texts point to)
  - `data: { kind: 'form-handoff', roundId: formId, ownerRowId: hold.ownerSessionId, stop: hold.stop }`
  - `important: false`, `replyTo: null`, `forwardOf: null`, `answerBy: null`, `onNoAnswer: null`, `key: null` (a
    hand-off held again after a return or a route move is a new message, so it takes no retry key)
- On the result, while `holds.get(formId) === hold` (the hold is still the same; otherwise do nothing):
  - `{ ok: false, refusal }` → log `review hand-off not sent to <presentIn>: <refusal>` and release
  - `{ ok: true, receipts }` → await `receipts` (the outcome `send` returns per plan.md File Structure, `SendResult`)
    and take the receipt whose `rowId` is `presentIn`:
    - `state: 'delivered'` with a number `turn` → write `handedOffTurn: turn` into the round's `held` entry, as today
    - any other receipt the promise settles with, or none for `presentIn` → log
      `review hand-off to <presentIn> <state>: <formId> released` (`<state>` the receipt's state, `missing` for none)
      and release, as today's `null` turn does
  - `send` or `receipts` rejecting → log `review hand-off not sent to <presentIn>: <error>` and release, as today
- Which receipt states settle the promise is plan.md File Structure's `SendResult` rule, not this task's: a state that
  does not settle it (`queued`, `held` at least) leaves the form held. A manager under the user's stop hold gets the
  hand-off once Move on releases it, and the worker's form waits held meanwhile. That matches what
  `chat.sendForReview` does on a held row today.
- `sendHandOff` inside `holdAt` passes the text to `handOff`; the `UserMessage` and its `notice` go.
- `reviewNotice`, the `notice` helper, `startId`, `sendCount`, `NOTICE_HEADING_MAX`, the `randomHex` dep and the
  `MessageNotice` and `cutToCodePoints` imports are deleted (cutToCodePoints if nothing else in the file uses it).
- `forms.held[].handedOffTurn` keeps its meaning: the turn of `presentIn` that took the hand-off in, null until one
  did. `managers/main/review-reminder.ts` reads it unchanged; its comment in `forms/contract.ts:904-906` stays true.

Stays on chat, unchanged in route:

- The answer copy (`withAnswerCopy`): `chat.send(form.sessionId, { text, images: [], byUser: true })`. It loses its
  `notice` (notices are deleted by 10); its text and `byUser` stay. It carries the user's answers, so it stays on the
  user's path (spec § App senders).
- The form-submit wake, `src/shared/agent-forms/chat-wake.ts`, and its use of `chat.sendForReview` and
  `chat.sendIntoTurn`: not touched.

The `after-user` hand-off (`answersHandOffText`, `The user answered the form from …`) moves to the mailbox with the
other hand-offs, its text unchanged: it is the app's word to the reviewing manager, not the user's (the user's own
answers reach the owner through the answer copy above). The retro check M40 (14) reads it from the `form-handoff`
mail block's body where it read an `app` turn's text, so the first line keeps its wording.

Wiring:

- `src/plugins/forms/main/start.ts` `createForms`: take `mailbox` (from `api.dependency(mailboxMainKey)` in the
  `start` that already reads `chatMainKey` ~464) and pass it to `createReviewHold`; drop `randomHex` from that call
  (~207-224). `createForms` gains a `mailbox` parameter beside `chat`.
- `src/plugins/forms/manifest.ts`: `dependsOn.main` becomes `['sessions', 'chat', 'mailbox']`.

Fakes (`src/plugins/agent-form-fakes.test-support.ts`):

- `fakeMailbox(sends: FakeMailboxSends = {})` returns `fakeDependency(mailboxMainKey, …)` whose `send` pushes each
  request into `sends.sent` and answers through `sends.answer(request)`; the default answer is
  `{ ok: true, id: <1, 2, … in send order>, receipts: Promise.resolve([<a 'delivered' receipt for each of request.to,
  turn 1, copy false, reason null>]) }`. `messagesOf`, `hold`, `release`, `heldCount` throw `not faked`.
- `fakeChat`'s `sendForReview` stays (the wake uses it); its `notices` recording stays until 10 removes `notice`.

Decisions:
- Every app-authored form hand-off is one `form-handoff` mail; the answer copy and the wake stay on chat (spec § App
  senders; the user's interview notes).
- A receipt other than `delivered` releases the hold to the user, as a `null` turn does today (the brief's ruling).
- `key: null`: each hand-off is its own message.
- The answer copy drops its notice now rather than in 10, so 10 does not reopen `review.ts`.

GIVEN a held round whose hand-off's receipt for the manager is `delivered` at turn 3 WHEN it settles THEN the round's
`held` entry reads `handedOffTurn: 3` and nothing shows to the user.
GIVEN a held round whose hand-off's settled receipt is not `delivered` (such as `dropped`), or whose send is refused WHEN it settles THEN
the round shows in the manager's popup with its draft, as a released hold does today, and the log names the state or
refusal.
GIVEN a hold that moved or ended before the receipt WHEN the receipt settles THEN nothing is written or released.

Tests:
- `review.test.ts`, `reviewHoldOf`: the `chat.sendForReview` stub becomes a `mailbox.send` stub; `reviewTurn` becomes
  `handOffReceipt: () => Promise<Receipt | null>` (null answering with no receipt for `presentIn`) and the refusal
  case; `notices` becomes `requests: SendRequest[]`.
- `review.test.ts` new table `handOff_Receipt_SetsTurnOrReleases`: rows `delivered` turn 3 → `handedOffTurn: 3`, no
  release; `dropped` → released, log `review hand-off to row-mgr dropped: f-1 released`; one row per other final
  state `SendResult` (plan.md File Structure) lets the promise settle with → released; no receipt for the presenter →
  released, log names `missing`; refused send → released, log
  `review hand-off not sent to row-mgr: <refusal>`. Breaks if a non-delivered receipt keeps the hold or a refusal
  is swallowed.
- `review.test.ts` new `handOff_Request_IsAFormHandoffFromForms`: one held round's request has `from {app:'forms'}`,
  `to ['row-mgr']`, `kind 'form-handoff'`, the hand-off text as `body`, the saved round in `refs`, and `data`
  `{ kind: 'form-handoff', roundId: 'f-1', ownerRowId: 'row-w', stop: 'before-user' }`; a second row for
  `holdAnswers` with `stop: 'after-user'`. Breaks if data names the wrong row or stop.
- Delete `describe('reviewNotice')`, `hold_AfterAFormsRestart_SendsANewNoticeId` and
  `holdAgain_AfterAReturn_TakesANewNoticeId` (their rule is gone); the existing `release_NotHeld_LeavesTheHold`,
  `release_Throws_LogsAndReleasesTheNextHold` and look-round rows keep their assertions over the new stub.
- `start.test.ts`: every `startMainPart(formsMainPart, …)` adds `fakeMailbox()` to `dependencies`; `startRouted`'s
  `reviewTurns` becomes the receipts its hand-offs settle with, `sent` for hand-offs reads `fakeMailbox`'s requests,
  and the `routed.notices` assertions (`formNotice`, ~1623, ~1876) become assertions on the request's `kind`, `to` and
  `data`. The answer-copy assertions keep reading `fakeChat`'s `sent` and `byUser`.

Done when: `npm run typecheck` and `node scripts/check-layers.mts` pass (the fakes entry's new layer covers its
import of `src/plugins/mailbox/contract.ts`); `grep -n 'sendForReview\|reviewNotice\|randomHex' src/plugins/forms/main/review.ts`
prints nothing; the test gate runs the tests above.
Commit: one commit for the group

Live checks, deferred to [17-final-verification.md](17-final-verification.md):
- expected: a worker's form routed to a running manager reaches the manager as a `form-handoff` mail from
  `app:forms`, the managers review reminder still comes at its turn end, and the form shows to the user after the
  manager passes it
- expected: the user's answers to a routed form reach the manager's chat as the user's message with no notice block
- low-confidence: a hand-off sent while the user's stop holds the manager arrives after Move on and the form stays
  held until then (the hold and the receipt promise meet only live)

## Proof

Commit cab395e4c · proof: diff read; wave 3 typecheck and lint pass after d34d3aa65 (fixes) and 86e2e0d49 (oxfmt) · concerns: local answer shadowed the review.test helper (fixed d34d3aa65); a delivered receipt with a null turn releases the hold; forms demo-steps.test.ts lacks fakeMailbox
