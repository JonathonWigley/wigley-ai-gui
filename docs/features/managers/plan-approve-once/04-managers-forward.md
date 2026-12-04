# 04 — Managers forward commands

Status: not started
Type: Task
Rung: hard · the two commands join three plugins' exports and own the source check
Wave: 2 · Depends on: 02, 03
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/forward-approval.ts` · test
           `src/plugins/managers/main/forward-approval.test.ts` (create) · modify `src/plugins/managers/manifest.ts` ·
           modify `src/plugins/managers/main/start.ts`
Consumes:  `approvedActions(hostSessionId: string, roundId: string): readonly string[] | null` ← 02 ·
           `userTyped(sessionId: string): readonly string[]` ← 03 · `approvalLine(action: string): string` in
           `src/plugins/forms/contract.ts` (exists)
Produces:  `export interface ForwardApprovalDeps` and
           `export function forwardApproval(deps: ForwardApprovalDeps): { forwardFormApproval(run: ForwardRun<FormSource>): Promise<void>; forwardChatApproval(run: ForwardRun<ChatSource>): Promise<void> }`
           in `src/plugins/managers/main/forward-approval.ts`, with
           `export interface FormSource { worker: string; roundId: string }`,
           `export interface ChatSource { worker: string; quote: string }`,
           `export interface ForwardRun<Arg> { arg: Arg; callerSessionId?: string }`
           commands `managers.forwardFormApproval` and `managers.forwardChatApproval`
Decisions: form question 1, choice 1 · two commands with string-field arg objects, as `chat.sendTo` · the form line is
           `approvalLine` · the chat line forwards the whole typed message · any agent of the manager row may run
           them; the source check is the guard · the run awaits the send and rejects on failure · posted once, no
           store · the real managers state only (`real`), so a demo link never forwards.

## Pinned values

- Manifest entries in `src/plugins/managers/manifest.ts` `commands`, after `moveOn`:
  - `forwardFormApproval: { label: "forward the user's form approval to a worker", group: 'sessions', runsIn: 'main', arg: { worker: 'string', roundId: 'string' } }`
  - `forwardChatApproval: { label: "forward the user's chat approval to a worker", group: 'sessions', runsIn: 'main', arg: { worker: 'string', quote: 'string' } }`
- The chat line: `` `Approved by the user in "${managerTitle}": "${message}"` `` where `message` is the whole typed
  text, and `managerTitle` is `titleOf(managerId)`.
- Refusals, each thrown as `new Error(…)`, with `<cmd>` the command's qualified id:
  - no caller: `<cmd>: run it from a manager's session`
  - caller is not the worker's manager in the real state: `<cmd>: <worker> is not a worker of this manager`
  - the manager row has no host session id in `sessions.rows`: `<cmd>: this manager has no session yet`
  - `approvedActions` gives `null`: `<cmd>: no form <roundId> of this manager`
  - `approvedActions` gives `[]`: `<cmd>: form <roundId> holds no approval the user submitted`
  - blank quote after `trim()`: `<cmd>: no quote`
  - no typed message holds the quote: `<cmd>: no message the user typed in this manager holds that quote`

## The change

`forward-approval.ts` is a pure module. Its deps, injected from `start.ts`:

```ts
export interface ForwardApprovalDeps {
  state(): ManagersState; // the real state: `real`
  hostSessionIdOf(rowId: string): string | null; // rows.get(rowId)?.hostSessionId ?? null
  title(rowId: string): string; // titleOf
  approvedActions: FormsMainExports['approvedActions'];
  userTyped: ChatMainExports['userTyped'];
  chat: Pick<ChatMainExports, 'send' | 'sendIntoTurn'>;
}
```

Each command:

1. Resolve the manager: `callerSessionId`; the check `deps.state().workers[arg.worker] === callerSessionId`.
2. Build the text.
   - Form: `approvedActions(hostSessionIdOf(manager), arg.roundId)`, then `actions.map(approvalLine).join('\n')`.
   - Chat: the newest text in `userTyped(manager)` that contains `arg.quote.trim()` as a substring, case-sensitive.
3. Send `{ text, images: [], byUser: true }`: `await deps.chat.sendIntoTurn(worker, message)`; when it resolves
   `false`, `await deps.chat.send(worker, message)`. A rejection rejects the run.

In `start.ts`, replace `commands: {},` in the returned object with the two handlers, each
`({ arg, callerSessionId }) => forward.forwardFormApproval({ arg, callerSessionId })` and the chat twin, as chat's
`sendTo` handler takes them (`src/plugins/chat/main/start.ts`). Build `forward` once with the deps above.
`api.dependency(formsMainKey)` and `chat` (`api.dependency(chatMainKey)`) already exist in `start.ts`.

## Behaviour

GIVEN manager `m` with worker `w`, and `m`'s form `r` that the user submitted with the action `push main`
WHEN `m` runs `managers.forwardFormApproval { worker: 'w', roundId: 'r' }`
THEN `w` gets `Approved in form: push main` as a `byUser` message, into its running turn when one runs.

GIVEN the user typed `yes, push it to origin` in `m`'s chat
WHEN `m` runs `managers.forwardChatApproval { worker: 'w', quote: 'push it' }`
THEN `w` gets `Approved by the user in "<m's title>": "yes, push it to origin"` as a `byUser` message.

## Tests

`src/plugins/managers/main/forward-approval.test.ts`, fakes for every dep:

- `forwardFormApproval_PostsTheApprovedLines` — two actions post as two `Approved in form:` lines in one message,
  `byUser: true`, by `sendIntoTurn`.
- `forwardChatApproval_PostsTheWholeTypedMessage` — the newest typed text holding the quote posts with the pinned chat
  line.
- `forward_FallsBackToSend` — `sendIntoTurn` resolves `false`, so `send` gets the same message.
- `forward_Refuses` — one table row per pinned refusal, asserting the exact message and that no send ran. Include a
  caller that manages another worker, and a demo-only link (absent from the real state).

Done when: `npm run typecheck` and `npm run lint` pass; the test gate runs the new test file and
`src/plugins/managers/main/start.test.ts`.
Commit:    one commit for the group.

## Proof

