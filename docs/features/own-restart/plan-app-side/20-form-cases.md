# 20 — The sixteen form cases

Status: done
Type: Task
Rung: deep · crosses plugins through async lifecycle
Wave: 7 · Depends on: 07, 10, 12, 15, 16
Plan: [plan.md](plan.md)

Files:
- modify `scripts/check-layers.mts`
- test `src/plugins/chat/main/own-restart-forms.test.ts` (create)

Trees: wigley-ai-gui@main

Consumes:
- `ownsForm` behind every form query, `FormsMainExports.approvedActions(rowId, roundId)` and `formsOf(rowId)`,
  `forwardApproval` without `hostSessionIdOf` ← 07
- `submitApprovals`: a submit's wake carries its approvals ← 10
- the `dropOwed` member of `fakeMailbox` in `src/plugins/agent-form-fakes.test-support.ts` ← 12
- `ChatMainExports.swapConversation`, `CarriedStart`, `SwapOutcome` ← 15
- the settled `chat-sessions.ts` after quit recovery ← 16
- `addSendGate(gate, { first: true })` and `WaitVerdict` ← 06, through 15; `failNextStartLate`, `useClaudeTurnOrder` ← 05,
  through 15; `SessionInfo.pastSessionIds` ← 03, through 07

Produces: nothing another task uses.

## Decisions

**What this file is for.** It proves that a form outlives a swap when the real sessions, chat and forms parts run together over
the real saved files. The rules themselves are pinned in 07 and 15. No app code changes here. A case that fails is a defect in
the task that owns the file at fault: the implementer reports the case and that file, and does not edit it. 18 has
`chat-sessions.ts` in this wave, so a fix there is made after 18 has committed.

**The set-up**, local to the test file:
- `startMainPart(formsMainPart, …)` with `parts: [sessionsMainPart, chatMainPart]`. The tested part is `formsMainPart` with its
  `start` wrapped, so the test keeps the `sessions` and `chat` exports that forms was given. The page's `finish` and `draft` go
  through `harness.invoke`.
- `dependencies: [fakeMailbox({ sent })]`. The harness allows it here: `requireFakesListed` reads the tested part's
  `dependsOn.main`, and forms lists `mailbox`.
- One `createFakeAgentHarness` with `FAKE_MICROTASK_TIMERS` and `useClaudeTurnOrder()`, given through `harnessRegistryOf`. Its info
  is set in `coreAgentHarnessesSlot` of a `createSlotStore` passed as `state`. `sessionHost`, `git` and `alerts` are given too, since
  the harness's own throw on use. `startChatOnHarness` in chat's `start.test.ts` and the services in forms' `start.test.ts` show
  the shapes; neither file exports them.
- Rows are opened with `chat.launch`. A conversation's tools are called through `sessions.connect` with that conversation's id, as
  its relay does. After a swap the test connects again with the new id.
- A manager is a second row. A test route from `sessions.addPresenterRoute` with `reviews: true` shows the worker's forms in it.
  A held form's questions carry `research`. The managers part does not run.

**The restart.** The test adds one gate with `{ first: true }`. It is off until a case arms it for a row. Armed, it answers
the next waiting message with `wait`; its `run` calls `swapConversation` and maps the outcome as `plan.md` says. `build` gives
a short text that starts `[carry-over v1 row `, a made-up path and no approvals.
- Every case asserts the recorded outcome, `swapped` or in case 13 `undone`, and the row's present host id. So no case passes
  because no restart happened.
- Unless a row below says otherwise, the swap is started by a plain message `go on` and has ended before the next step.

**A wake is counted in the fake harness.** The test reads the `send` calls of every process record. "One wake" means that one
`send` across all processes of all rows holds the form's round id, in the process named by the case.

**The cases.** "The answers" is the submitted body, compared whole in the tool's result.

| Case | Set-up | The restart | Asserted |
|---|---|---|---|
| 1 | open form | then submit | one wake, in the new process; `collect_last_round` with the id gives the answers |
| 2 | open form, gate armed | the submit's wake is the waiting message | one wake, in the first message, after the carried text; collect gives the answers |
| 3 | open form | submit after the old process has ended and before the new id | the wake goes out once, after the first message; collect gives the answers |
| 5 | worker's form held by the manager | the worker swaps | the held slot still lists it; then one row each for pass and submit, settle, send back: one wake in the worker's new process |
| 6 | the same | the manager swaps | `formsOf(worker)` says `held`; from the manager's new conversation, one row each for pass, settle, send back: none is refused, and the worker gets the result |
| 7 | manager's own open form | the manager swaps | `formsOf(manager)` lists it as `open` with its question titles |
| 8 | manager's form with an approval, submitted and collected | the manager swaps | `forwardFormApproval` sends the worker the approval line |
| 9 | open form with a saved draft | the row swaps | the page's `openForms` and the saved file both hold the draft |
| 10 | open form; the old connection's `ask_round` signal is aborted at the swap | then submit | no `formClosed` before the submit; one wake in the new process; collect gives the answers |
| 11 | form submitted and collected | the row swaps | collect with the id gives the answers again |
| 12 | open primer; open audio picker | then submit | one wake in the new process; the type's own collect tool gives the submitted body |
| 13 | open form | `failNextStartLate` | outcome `undone`; form open; after a submit, one wake in the resumed old conversation, whose collect gives the answers |
| 14 | user's answers held by the manager | the manager swaps | held during the swap and after it; then one row each for release (the worker gets one wake and the answers) and return (the page shows only the called-out items) |
| 15 | the same | the worker swaps | the same two rows; after a return the user submits again; the wake is in the worker's new process and collect with the id gives every answer, the first submit's too |
| 16 | open form, swapped | then the old id is opened in a second row | the second row's collect finds no form; after a submit, the one wake is in the row that swapped, and none in the second |

- Case 3 needs an exact moment. The test wraps the fake harness's `start`: when armed, it submits the form after the inner
  `start` returned and before the microtask that reports the id. At that point the row still has its old id.
- Case 10: in a row that chat owns, `ask_round` and `collect_last_round` answer at once and never wait. What is left of
  the case is the old relay's abort and its `end()`, which must not close the form.
- Case 16 opens the second row with `sessions.open`, which accepts a past id of another row. Chat's own resume is not used:
  18 decides what it does with a past id.
- In 5, 6, 14 and 15 `running` in `chatSessionSlot` stays true for the manager. A presenter that stops releases its holds, so
  the test also asserts that no hold was released during the swap.
- Case 8 calls `forwardApproval` from managers' `main/forward-approval.ts` over the real forms and chat exports, with a
  `state()` that links the two rows.

**Case 12 has a second set-up.** The tested part is `primerMainPart`, then `audioPickerMainPart`, each with
`parts: [sessionsMainPart, chatMainPart, formsMainPart]`. Neither lists `mailbox`, so `fakeMailbox` in `dependencies` would throw
there. It is left out: the harness then stubs the plugin and forms gets `undefined` for it, which is safe because case 12 holds
nothing for review. The calls use `SAMPLE_PRIMER_ARGS`, and `samplePickerArgs` over the sounds the picker part writes in its own
data folder. The exports are captured by wrapping the tested part, as above; `sessions` and `chat` are in both lists.

**Named elsewhere, not repeated:**
- case 4, a finished form nobody collected: `carried_FinishedUnreturned_CollectReturnsIt` in `form-service.test.ts` (07)
- case 14's first message naming the held form: `carriedPrefix_RemindedFormAndStage_NamesBothAndNoReminderFollows` in managers'
  `start.test.ts` (12)
- which row owns a form, as a table: `ownsForm_Table` (07). A form made before an undo: `carriedBack_FormMadeInBetween_IsKept` (07)
- a quit in the middle of a swap: 16's tests

**The layer entry.** `PLUGIN_EXTRAS.chat.sublayers` gains the key `src/plugins/chat/main/own-restart-forms.test.ts` with
`packages: []`. A layer matches exactly, so each one is listed: `src/contracts`, `src/shared`, `src/shared/paths`,
`src/plugins/agent-form-fakes.test-support.ts`, `src/plugins/mailbox/contract.ts`, and both `contract.ts` and `main` of `chat`, `forms`,
`sessions`, `primer`, `audio-picker` and `managers`. An entry the finished test does not import is left out. No other rule
changes: chat's own code still may not import forms.

## Behaviour

GIVEN an open form WHEN its row restarts and the user submits THEN the new conversation gets one wake and can collect the answers

GIVEN a submit whose wake starts the restart WHEN the new conversation starts THEN the wake is in its first message, once

GIVEN a submit while the row has no new id yet WHEN the id arrives THEN the wake is not lost and not sent twice

GIVEN answers held by a manager WHEN the manager or the worker restarts THEN they stay held until the manager releases or returns
them

GIVEN a new process that fails to start WHEN the user submits THEN the old conversation gets the wake

GIVEN an old conversation open in another row WHEN the user submits THEN only the row that restarted hears of it

## Tests

`own-restart-forms.test.ts`, each asserting its rows of the table above:
- `swap_OpenForm_SubmitReachesTheNewConversation_$name`: cases 1, 2, 3, 10
- `swap_SubmittedForm_StillCollectsById`: case 11
- `swap_DraftedForm_KeepsTheDraft`: case 9
- `swap_WorkerOfAHeldForm_$verdict_ReachesItsNewConversation`: case 5, rows pass, settle, send back
- `swap_ManagerOfAHeldForm_$verdict_IsAccepted`: case 6, the same rows
- `swap_ManagersOwnForm_IsListed`: case 7
- `swap_ManagersApproval_StillForwards`: case 8
- `swap_HeldAnswers_$who_$verdict`: cases 14 and 15, rows manager and worker, each with release and return
- `swap_$type_SubmitReachesTheNewConversation`: case 12, rows primer and audio picker
- `swapUndone_OpenForm_SubmitReachesTheOldConversation`: case 13
- `swap_OldConversationInAnotherRow_OwnsNothing`: case 16

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/chat/main/own-restart-forms.test.ts` passes, with a test or row for each case but 4
- `npm run lint` passes, except its changelog line

Commit: one commit for the group

## Proof

Commit d7006efd8 · proof: 22 of 22 tests pass alone on the merged tree; typecheck, lint and the whole run follow once 18 is in · concerns: no app defect found; form probe settings are off in this file; primer and picker wakes are counted by the collect tool's name; three planned test names have their variable part moved to the end, since vitest reads it as one key; chat-view.test.ts and chat-sessions.test.ts hold older names of the shape that prints undefined
