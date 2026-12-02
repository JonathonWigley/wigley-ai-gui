# 01 — Chat numbers each row's turns and reports the turn that took a review message in

Status: done
Type: Task
Rung: deep · crosses chat's message lifecycle and turn events, async settles keyed on harness entries
Wave: 2 · Depends on: 05 (both list `src/plugins/chat/main/chat-sessions.ts`, `src/plugins/chat/contract.ts` and `src/plugins/chat/main/start.ts`)
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/chat/contract.ts`
- modify `src/plugins/chat/main/chat-sessions.ts`
- modify `src/plugins/chat/main/start.ts`
- test `src/plugins/chat/main/chat-sessions.test.ts`

Consumes: nothing from another task. Task 05 also edits `chat-sessions.ts`, `contract.ts` and `start.ts`, and this task
starts from 05's committed code in those files (the merge order is the plan's, not a data dependency: this task uses
nothing 05 produces).

Produces:
- `turnStarted: { sessionId: string; turn: number }` and `turnFinished: { sessionId: string; how: 'idle' | 'rested'; turn: number }` in `ChatMainEvents`, `src/plugins/chat/contract.ts`.
- `sendForReview(sessionId: string, message: UserMessage): Promise<number | null>` on `ChatMainExports`, `src/plugins/chat/contract.ts`; implemented in `src/plugins/chat/main/chat-sessions.ts` (on the object `createChatSessions` returns, beside `sendIntoTurn`), and exported from `src/plugins/chat/main/start.ts` behind `requireHeld(sessionId)`, as `sendIntoTurn` is.

The File Structure in `plan.md` writes the message type as `ChatMessage`. The tree's type for a sent message is
`UserMessage` (`src/contracts/agent.ts`), which `send` and `sendIntoTurn` take. Use `UserMessage`.

## Decisions

**The turn number.**
- Keep a per-row counter on the row's held state (`HeldSession` in `chat-sessions.ts`). It starts at 0 when chat
  first holds the row in this app run. It is not saved.
- In `updateActivity`, add 1 to the counter at each crossing from `idle` to any other shown activity. Do this for a
  replayed crossing too, although a replayed crossing emits no event. Add 1 before the `turnStarted` emit.
- `turnStarted` carries the new counter value. `turnFinished` carries the counter value at the emit, in
  `updateActivity` (`how: 'idle'`) and in `showRestingIdle` (`how: 'rested'`).
- Every existing listener of `chat.turnStarted` and `chat.turnFinished` stays as it is. It ignores `turn`.
- Update the comment above `ChatMainEvents` that describes `turnStarted` and `turnFinished`: say that `turn` numbers
  the row's turns in this app run, and that a working stretch with no `idle` between harness turns is one turn.

**Why the take-in always falls inside the turn it reports (checked, claude-stream.md § Message lifecycle and the
Claude adapter).** The theory in the exploration report holds, in a stronger form:
- `createTurnTracker` (`src/plugins/claude-code/main/turn-tracker.ts`) reports `working` while a turn is open or any
  written uuid is open. A written message stays open until its terminal lifecycle state. So a message the CLI holds
  at a turn's tail keeps the activity `working` across that turn's `result`, through its own `started`, `init` and
  `result`, until its `completed`. Chat sees no `idle` crossing, so the message's take-in (its `started` frame, which
  `session-fold.ts` turns into the user entry with delivery `sent`) and the end of its own harness turn both fall in
  one chat turn, and that turn's `turnFinished` comes after the take-in.
- Chat's own queue keeps this too: when the harness reports `idle` and a message is queued, chat writes it and
  swallows that `idle` (docs/features/agent-chat/design.md § Pending messages, Sending), so no `turnFinished` fires.
- A message written at idle opens its uuid in the same fold that reports `working`, so `turnStarted` with the new
  number comes before its `started` frame.
- So no "finishing" state is needed, and `sendForReview` never declines into a turn because the turn is ending.
- Two edge cases remain, and the rules below cover them: a harness with no lifecycle (fallback mode, `delivery`
  null, the entry comes at the write), and a `started` line and the turn's `result` read in one stdout chunk, so
  `turnFinished` fires before the promise's `then` runs. The second case is task 03's (it releases a hold at once
  when the resolved turn already finished).

**`sendForReview` routing.** Use the same gate as `sendIntoTurnSettled`:
- When the turn takes messages (`isTurnRunning`, no compaction, no hold up), append the queued row, add it to
  `intoTurnRowIds`, and write it with `writeRowNow(session, row, false)`, as `sendIntoTurn` does. A write that throws
  removes the row as `sendIntoTurn` does and resolves null.
- Otherwise send as `send` does (`sendMessage` → `sendSettled`): queued while the row waits, written at idle,
  starting a resting row's process. Do not throw where `send` would only queue.
- Run the whole call after `afterAttach`, as `send` and `sendIntoTurn` do. An unknown session logs
  `sendForReview for unknown session <id> ignored` and resolves null. `refuseWhileWaiting` behaves as in `send`
  (it throws, and the call rejects).

**When `sendForReview` resolves.** Resolve once per call.
- With the turn number current when the message's user entry arrives with a non-null `delivery` (in `takeIn`), when
  the row's shown activity is not `idle` at that moment.
- With the number of the next turn that starts (the next `turnStarted` of the row), when the entry arrives with a
  null `delivery`, or when the row shows `idle` at the take-in.
- With null when: the agent drops the message (`messageDropped` → `returnDropped`), the process ends before the
  take-in (where `settleEveryIntoTurn` runs today), the row closes, or a queued row of the call leaves the queue
  unsent (returned to the box by `returnUnsent`, or removed by the user or a clear). A process that ends while the
  call waits for "the next turn" also resolves null. So does a write that throws, and an unknown session.
- A first-seen entry with delivery `notReceived` (the process ended or closed before a response started) is not a
  take-in: for `sendForReview`, only `sent` and `received` count as taken in, and a `notReceived` entry resolves
  null. Otherwise the form hold would wait on a turn that does not carry the hand-off. `takeIn`'s own `isConfirmed`
  stays as it is for every other caller.
- **How a call follows its row (pinned).** Keep a `reviewWaiters` map on the row's held state, keyed by the queued
  row's id until chat writes it and by the entry id after. Each key holds the call's one waiter.
  - `writeNextQueued` re-keys the waiter from the row id to the entry id at the write, and so does `writeAtIdle`'s
    direct `deliverWritten` (a resting or unheld row re-enters through `sendAgain` → `sendMessage`, so
    `sendForReview` on that path registers the waiter the same way). `writeRowNow` (the into-turn path) keys it by
    the entry id at once.
  - `takeIn` settles the waiter whose entry id matches.
  - Every site that takes a row out of the queue unsent settles that row's waiter null: `returnAllHeld`,
    `returnUnsent`, the user's pull (`setQueued`, where the user edits the queue), `holdForCompaction`'s
    failed-compact removal, and `drop`. `ended` and the row's close settle every waiter of the row null.
- `messageQueued` does not settle `sendForReview` (it settles only `sendIntoTurn`).
- Keep `sendIntoTurn` exactly as it is. The agent-forms wake (`createChatFormWake`) and the managers stop reports and
  link notes still use it.

**Logs.** A call that resolves null logs `review message to <sessionId> not taken in` once.

GIVEN a row whose turn 1 runs WHEN `sendForReview` writes into it and the entry arrives with delivery `sent` THEN the
call resolves 1, before `turnFinished { turn: 1 }`.
GIVEN a row whose turn 1 runs WHEN `sendForReview` writes into it, the entry arrives with delivery `sent`, and only
then the activity goes `idle` THEN the call resolves 1 and `turnFinished` carries `turn: 1`.
GIVEN an idle row after turn 1 WHEN `sendForReview` sends THEN the write starts turn 2, `turnStarted` carries 2, and
the call resolves 2 at the entry.
GIVEN a row whose turn runs with a compaction WHEN `sendForReview` sends THEN chat queues the row, and the call
resolves with the turn in which chat writes that row and the agent takes it in.
GIVEN an idle row after turn 1 WHEN the entry arrives with delivery null before the activity leaves `idle` THEN the
call resolves 2 at the next `turnStarted`.
GIVEN a pending call WHEN the agent drops the message, the process ends, or its queued row returns to the box THEN
the call resolves null.
GIVEN a pending call WHEN its queued row is removed by the user or a clear, the row closes, the write throws, or the
session is unknown THEN the call resolves null.
GIVEN an entry that first arrives with delivery `notReceived` WHEN the call is pending THEN the call resolves null.
GIVEN two turns in a row WHEN the activity crosses `idle` twice THEN `turnStarted` carries 1 then 2, and each
`turnFinished` carries the number of the turn that ended.

## Tests

- `turnEvents_ActivityCrossesIdle_FireOncePerCrossing ($case)` in `chat-sessions.test.ts` (describe
  `createChatSessions message and turn events`): `startedHeard` and `finishedHeard` gain `turn`, and every existing
  case asserts it. Add a case `two turns` that crosses `idle` twice and expects `turnStarted` with `turn: 1`, then
  `turnFinished` with `turn: 1`, then `turnStarted` with `turn: 2`, then `turnFinished` with `turn: 2`. Breaks if the
  number does not rise once per crossing, or `turnFinished` carries the next turn's number.
- Add a case `rested` to the same test: a turn that ends through `showRestingIdle` emits `turnFinished` with
  `how: 'rested'` and the turn's number. Breaks if the second emit site forgets `turn`.
- Add a case to the replay test that follows (`a replayed turn that ran and ended`, or a new row in that table):
  after a replayed crossing, the first live `turnStarted` carries `turn: 2`. Breaks if a replayed crossing does not
  count.
- New `sendForReview_ResolvesWithTheTurnThatTookItIn: $given`, an `it.each` beside
  `sendIntoTurn_SettlesOnTheAgentsAnswer` (describe `createChatSessions send gate and hold`). Rows, each with the
  resolved value:
  - `the running turn takes it in` → 1
  - `the turn takes it in, then goes idle` → 1, and `turnFinished` after it carries `turn: 1`
  - `an idle row: the write starts the next turn` → 2
  - `a compaction runs: it queues and goes out in that turn` → the turn of the write
  - `its entry has no delivery while the row is idle` → 2, at the next `turnStarted`
  - `the agent drops it` → null
  - `the process ends first` → null
  - `its queued row returns to the box` → null
  - `its queued row is removed by the user` → null
  - `the row closes while it is queued` → null
  - `the process ends while it waits for the next turn` → null
  - `the write throws` → null
  - `an unknown session` → null
  - `its entry arrives as not received` → null
  Each null row also asserts the log line `review message to <id> not taken in`, once.
  Breaks if the call resolves at the write or at `messageQueued` rather than at the take-in, reports the turn before
  the one that took the message in, or never settles on a drop.
- The `sendIntoTurn_*` tests stay unchanged and pass. They pin that `sendIntoTurn` keeps its boolean contract.

Done when: compiles; `npm run typecheck` and `npm run lint` pass; the test gate runs the tests above.

Commit: one commit for the group.

## Proof

Commit 4d0cb829 · proof: diff read: turnCount on turn events, sendForReview behind requireHeld; wave 2 typecheck clean · concerns: agent-chat/design.md For review lacks the notReceived-null and clear cases; harnessLeft re-attach gap (replayed entry may settle a waiter)
