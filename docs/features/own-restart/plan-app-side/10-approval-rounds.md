# 10 — Approvals carry their round

Status: done
Type: Task
Rung: hard · adds the form type hook `submitApprovals` and widens the wake that every form service calls
Wave: 4 · Depends on: 07, 08
Plan: [plan.md](plan.md)

Files:
- modify `src/contracts/agent-forms.ts` · `src/shared/agent-forms/form-service.ts` · `src/shared/agent-forms/chat-wake.ts`
- modify `src/plugins/forms/main/round-type.ts` · `src/plugins/managers/main/forward-approval.ts`
- test `src/shared/agent-forms/form-service.test.ts` · `src/shared/agent-forms/chat-wake.test.ts` · `src/plugins/forms/main/round-type.test.ts` · `src/plugins/managers/main/forward-approval.test.ts`

Trees: wigley-ai-gui@main

Consumes:
- `PostedApproval`, `OutgoingMessage.approvals`, and chat's `send`, `sendIntoTurn` and `sendForReview` taking an `OutgoingMessage` ← 08
- `approvedActions(rowId, roundId)` in the approval forward ← 07

Produces, in `src/contracts/agent-forms.ts`:

```ts
export interface AgentFormApproval { action: string; text: string }
export interface AgentFormPostedApproval extends AgentFormApproval { roundId: string }
AgentFormType.submitApprovals?(form: Form, body: Body): readonly AgentFormApproval[]
AgentFormWake.formFinishedUnheard(sessionId: string, text: string, approvals?: readonly AgentFormPostedApproval[]): Promise<boolean>
AgentFormWake.sendBeforeAnswers(sessionId: string, text: string, approvals?: readonly AgentFormPostedApproval[]): Promise<boolean>
```

`AgentFormPostedApproval` states chat's `PostedApproval` again, since a contract file and shared code import no plugin.

## Decisions

Chat saves on the row each approval it posts (08), so that a restart can carry it. Today chat gets only text, with no round
and no action. This task hands both over beside the text. No text on the wire changes, in any path.

**The form type.** `createRoundType` in `round-type.ts` gives `submitApprovals`: one item per action of
`approvedActionsOf(kinds(), round, body)`, with `text: approvalLine(action)`. `withProbes` spreads `type`, so it passes through. The
settle-audit line that `withProbes` adds to the message is no approval and is not in the list. The primer and the audio picker
implement no hook, so they send none.

**The service** (`form-service.ts`)
- `endForm` asks for the approvals only when `submitMessageOf` gave a message, with the same form and body. So a cancel, a
  reviewer's finish and a submit nobody is told of give none.
- It adds `roundId: open.record.id` to each.
- A throw goes through `hookOrFallback`: logged under `submitApprovals`, and the list is `[]`. The message still goes.
- Both ways out carry them: `sendBeforeAnswers`, when a call waits, and `formFinishedUnheard` through `wakeForFinishedForm`, when none
  does. A wake with no message passes no third argument.
- A send that is taken in after `MESSAGE_QUEUE_TIMEOUT_MS` is the same send, so nothing is passed twice.
- `requireHookDeps` counts `submitApprovals` among the hooks that need a log.

**The wake** (`chat-wake.ts`). `ChatFormWakeTarget.sendIntoTurn` and `sendForReview` take
`UserMessage & { approvals?: readonly AgentFormPostedApproval[] }`. `createChatFormWake` sets `approvals` on the message only when the list
is given and not empty: the key is absent otherwise. `NO_FORM_WAKE` stays.

**A manager's forward** (`forward-approval.ts`). `sendAsTheUser` takes the approvals as a fourth argument and puts them on the one message
it passes to `sendIntoTurn` and, when no turn takes it in, to `send`.

| Command | Approvals |
|---|---|
| `forwardFormApproval` | one per action: `{ roundId, action, text: approvalLine(action) }`, with the manager's round id |
| `forwardChatApproval` | one: `{ roundId: null, action: typed, text: <the whole line posted> }`, where `typed` is the whole message the user wrote, not the quote |

`ForwardApprovalDeps.chat` already picks chat's `send` and `sendIntoTurn`, so 08's type reaches it.

**Not this task's files.** `src/plugins/managers/main/start.test.ts` is 12's in this wave. Its two forward tests read the row and the text
only, so they hold unedited. `src/plugins/agent-form-fakes.test-support.ts` is 12's too, and needs no edit for this.

## Behaviour

GIVEN a round with an approving choice and a call that waits WHEN the user submits it THEN the message into the turn holds one approval
with the round's id, the action and the line, and its text is as before

GIVEN the same round and no waiting call WHEN the user submits it THEN the wake's message holds the same approval

GIVEN a round where nothing is approved but the settle-audit line is drawn WHEN it is submitted THEN the message has no `approvals` key

GIVEN a manager's form with two approved actions and a resting worker WHEN the manager forwards it THEN `send` gets one message with two
approvals

## Tests

`round-type.test.ts`
- `submitApprovals_Submit_OnePerApprovedAction`: rows for none, one, two on two questions, a form returned to the user, and one through
  `withProbes` with the settle-audit line drawn
- its fake wake records the third argument; the two cases that post `Approved in form:` assert the approval too

`form-service.test.ts`
- `submitApprovals_UserSubmit_ReachTheSend`: rows for a waiting call and for a wake; each asserts the round id
- `submitApprovals_NoMessage_NotAsked`: rows for a cancel, a reviewer's finish, a null `submitMessage`
- `submitApprovals_Throws_LogsAndSendsTheMessage`
- a row for `submitApprovals` with no log in the table of hooks that need one

`chat-wake.test.ts`
- `approvals_Given_OnTheMessage`: rows for both methods
- `approvals_EmptyOrAbsent_NoKey`: rows for both methods

`forward-approval.test.ts`
- `forwardFormApproval_PostsTheApprovedLines` and `forwardChatApproval_PostsTheWholeTypedMessage` assert the approvals on the message
- the padded-quote test asserts that `action` is the whole typed message
- the test where the worker rests asserts that `send` gets the same message as `sendIntoTurn`

Done when:
- `npm run typecheck` passes
- `npm test -- src/shared/agent-forms/form-service.test.ts src/shared/agent-forms/chat-wake.test.ts src/plugins/forms/main/round-type.test.ts src/plugins/managers/main/forward-approval.test.ts src/plugins/managers/main/start.test.ts` passes
- `npm run lint` passes, except its changelog line

Commit: one commit for the group

## Proof

Commit d99e737a1 · proof: 2518 tests of agent-forms, forms, forward-approval, primer and audio-picker and all of managers/main pass; lint owed at the wave's end · concerns: none
