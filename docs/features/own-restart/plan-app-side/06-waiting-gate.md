# 06 — A gate that waits

Status: done
Type: Task
Rung: deep · an async wait inside chat's send and restart paths, across process ends, clears and quits
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/chat/main/send-wait.ts`
- modify `src/plugins/chat/contract.ts` · `src/plugins/chat/main/chat-sessions.ts` · `src/plugins/chat/main/start.ts`
- test `src/plugins/chat/main/send-wait.test.ts` (create) · `src/plugins/chat/main/chat-sessions.test.ts` · `src/plugins/chat/main/start.test.ts`

Trees: wigley-ai-gui@main

Consumes: `SessionCompaction.trigger: CompactionTrigger | 'restart'` ← 01

Produces, in `contract.ts`:

```ts
export type WaitOutcome =
  | { action: 'send' } | { action: 'next' } | { action: 'compact'; reason: string } | { action: 'taken' };
export interface WaitVerdict { action: 'wait'; run: () => Promise<WaitOutcome> }
export type SendGateVerdict = { action: 'compact'; reason: string } | WaitVerdict;
export type RestartGate = (row: { rowId: string; hostSessionId: string }) => WaitVerdict | null;
ChatMainExports.addSendGate(gate: SendGate, options?: { first?: true }): Disposable
ChatMainExports.addRestartGate(gate: RestartGate): Disposable
```

In `send-wait.ts`, for 09 and 15:

```ts
export interface SendWait {
  kind: 'message' | 'restart';
  queuedId: string | null;      // null for a restart
  hostSessionId: string;
  processStart: number;
  settled: Promise<WaitOutcome>;
  skip(): void;                 // settles with `send`, whatever `run` does later
}
export function openSendWait(wait: Pick<SendWait, 'kind' | 'queuedId' | 'hostSessionId' | 'processStart'>,
  run: () => Promise<WaitOutcome>, log: PluginLog): SendWait
```

In `chat-sessions.ts`: `HeldSession.sendWait: SendWait | null` (null at open, never saved), and `isTurnWorkRunning(session)`,
which is today's body of `isTurnBusyForRestart`. 08, 09 and 15 call it to ask "is the row working" without the wait
counting as work.

## Decisions

**The wait's mark**
- `sendWait` is the only mark. The waiting row keeps `holdReason: null`, so `isHoldUp` still means "held for a
  compaction". The strand check in `activity`, `releaseHoldWithNoCompaction`, `releaseHeldRow` and `updateActivity`'s
  `ranATurn` therefore need no change and never release a wait.
- Nothing new shows on the page. The row draws as `pending`, the default layout's word for an ordinary queued row, with no
  dock. A wait on the script alone lasts at most 2 s. A longer one is a note turn or a swap, which shows through the
  `compaction` slot (01, 09).
- Chat sets no time limit on `run`. Its caller limits its own script calls.

**Asking the gates**
- `askSendGates` asks gates added with `first` before every other gate, each group in registration order. It stays
  synchronous and still answers null with no process, no host id or a pending clear. A gate that throws still counts as null.
- A `wait` verdict, in `writeAtIdle`: append the row, `followReview` it, save, open the wait, return. In
  `writeFirstQueued`: open the wait on the oldest unsent row. The row is queued and `sendWait` is set before `run` is
  called, all in one tick. `send` and `sendForReview` never await `run`.
- `run` throwing, or its promise rejecting, is logged and counts as `next`: a failed script asks today's gate.

**While a wait is open**
- True with a wait: `waits()`, `writeNextQueued`'s block list and `isTurnBusyForRestart` (now
  `sendWait !== null || isTurnWorkRunning`). So later sends queue in order, and an idle writes nothing.
- `takesMessagesIntoTurn` is false. The agent can start a turn of its own during the wait; mail then queues behind the row.
- `compactRefusal` answers `a send gate waits`, so `auto-compact`'s own `compact` call cannot start beside the script. The
  `compact` outcome below calls `startAppCompaction` and does not pass this check.
- `restart` on a row with a message wait waits, with today's notice.

| Function | With a wait open |
|---|---|
| `interruptNow` | `skip()` and return. It does not interrupt the process or call `returnUnsent` |
| `sendNow` on the waiting row | `skip()` |
| `sendNow` on another row | leave it queued and `skip()`: it goes in its order |
| `sendAllNowSettled` | append the message when there is one, save, `skip()` |
| `pullBack` of the waiting row | today's removal and return to the box, then `skip()` |
| `pullBack` of another row | as today |
| `clear` | set `sendWait` to null, then go on as today: the queue returns to the box, as with a held row |
| `ended`, `restAfterFailedRestart`, `drop` | set `sendWait` to null first, then go on as today |

None of these calls `skipCompaction`, whose interrupt would cut nothing or kill work.

**After the wait** (one function, `sendWaitSettled`)
1. Stop when `isDetached`, when the row is no longer held, or when `session.sendWait` is not this wait. A late outcome of a
   dropped wait does nothing.
2. Set `sendWait` to null. From here the wait blocks nothing.
3. Act on the outcome. When `processStarts` or the host id is not the wait's, when the waiting row has left the queue, or
   when `isTurnWorkRunning` is true, `next` and `compact` act as `send`.

| Outcome | A message | A restart |
|---|---|---|
| `send` | write | restart as today, and ask no compaction gate |
| `next` | ask the gates after the one that waited, in the ask order; a second `wait` opens a new wait; none answers: write | restart as today, today's compaction gates asked |
| `compact` | set the row's `holdReason` and call `startAppCompaction`; when it does not start, clear the reason and write | restart, then compact at its first idle with the verdict's `reason` |
| `taken` | nothing more for this message | end the run, below |

- "Write" is `runPendingRestart`, and when that is false `writeNextQueued`, only when the row runs and the harness is idle.
  With a turn running, the row stays queued and that turn's idle writes it.
- After `taken` the same step runs: the wait blocked the queue until now, so whatever still waits must be let go.

**The restart gate**
- `runRestart` asks the restart gates at its top, before it sets the stage to `starting`. The run keeps the stage `pending`
  while the gate waits, so `isRestartStarting` is false and the gate's `writeNote` and `swapConversation` do not read a
  restart as under way. This covers a restart that waited for an idle too, since `runPendingRestart` calls `runRestart`.
- The gates are asked in registration order; the first verdict wins; a throw is logged and counts as null. They are not
  asked when `session.process` is null: a resting row resumes as today.
- With no verdict, `runRestart` goes on in the same tick, so with no gate registered the path is today's.
- After the wait, `requireRestartable`'s checks run quietly: a row that closed, rested or cleared has already settled the
  call through `forgetRestart`. When the row is busy again, `send`, `next` and `compact` go to `waitToRestart`.
- `RestartRun` gains `compaction: 'ask' | 'never' | { reason: string }`, `ask` at the start. `restartAtIdle` reads it:
  `ask` calls `restartCompacts`, `never` finishes with no compaction, a reason compacts. `startRestartCompaction` takes the
  reason as a parameter in place of the constant.
- `taken` calls `forgetRestart`, which settles the page's `/restart` call. It adds no `Session restarted` notice, emits no
  `sessionRestarted`, and ends no process.

**Calls from inside `run`**
- 09 and 15 let `writeNote` and `swapConversation` through while `sendWait` is set: they check `isTurnWorkRunning`, and
  ignore `sendWait` and the row it names. One plugin adds these gates and makes those calls, so no caller id is passed.

**A quit in a wait**: the row is saved as a plain queued message, mail left out, as today. The next start sends it.

`start.ts` passes `options` through `addSendGate` and adds `addRestartGate`, both with `consumer.track`.

## Behaviour

GIVEN no gate that waits WHEN a message is sent, held, or `/restart` runs THEN every existing send gate and restart test
passes unchanged

GIVEN `auto-compact`'s gate registered before a `first` gate that waits WHEN a message is sent at idle THEN only the
`first` gate is asked, and the message is queued and not written

GIVEN a wait and two later messages WHEN `run` answers `send` THEN the three go out in the order sent, one per turn

GIVEN a wait WHEN the user clicks the waiting message back THEN it returns to the box, and a later `compact` does nothing

GIVEN a wait on a mail sent by `sendForReview` WHEN it is written and taken in THEN the call resolves with that turn's number

GIVEN `/restart` at idle WHEN the gate answers `taken` THEN the call settles, the process is the same one, and no notice or
`sessionRestarted` follows

## Tests

`send-wait.test.ts`
- `openSendWait_Outcome_SettlesOnce`: rows for a resolve, a rejection (`next`, logged), a synchronous throw (`next`,
  logged), a skip before the resolve (`send`), a skip after it (no change)

`chat-sessions.test.ts`, `describe('createChatSessions send gate that waits')`. Drive `run` with
`Promise.withResolvers`; use the file's `setUp`, `started` and `flush`.
- `wait_FirstGate_AskedBeforeEarlierOnes`: registration order reversed; only one gate called
- `wait_Outcome_ActsOnTheMessage`: rows `send` (written), `next` with a later compact gate (held, its reason), `next` with
  none (written), `compact` (held, its reason), `compact` whose `compact()` throws (written), `taken` with the row removed by
  the test's `run` (nothing written)
- `wait_RunRejects_AsksTheLaterGate`
- `wait_LaterSends_QueueInOrder`
- `wait_AgentStartsATurn_CompactBecomesSend`: activity goes to working in the wait; no `compact` call; the row goes at idle
- `wait_IdleArrives_WritesNothing`: a working then idle report in the wait releases nothing
- `wait_UserActs_SkipsIt`: rows for interrupt, `sendNow` on the waiting row, `sendNow` on a later row, `sendAllNow` with a
  message; each asserts the write order and no `interrupt` call on the process
- `wait_PulledBack_ReturnsToTheBoxOnce`: the next queued message goes
- `wait_RowGoes_LateOutcomeDoesNothing`: rows for process end, `/clear`, close, `detachAll`
- `wait_Compact_Refused`: the export returns false
- `wait_ReviewedMail_ResolvesWithItsTurn`
- `wait_RestingRow_AsksOnceItsProcessRuns`

`chat-sessions.test.ts`, in `describe('createChatSessions restart')`
- `restartGate_Outcome_ActsOnTheRestart`: rows `send` (new process, `addRestartCompactGate`'s gate never called), `next`
  (that gate decides), `compact` (new process, then a compaction showing the reason), `taken` (as above)
- `restartGate_WaitedForATurn_AskedAtItsIdle`
- `restartGate_RestingRow_NotAsked`
- `restartGate_RowClosesInTheWait_CallSettles`
- `restartGate_SecondRestartInTheWait_Ignored`

`start.test.ts`
- `addSendGate_FirstOption_ReachesChat` and `addRestartGate_ConsumerStops_GateGone`

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/chat/main/send-wait.test.ts src/plugins/chat/main/chat-sessions.test.ts src/plugins/chat/main/start.test.ts` passes
- `npm run lint` passes, except its changelog line

Commit: one commit for the group

## Proof

Commit dd25d0ebc · proof: typecheck clean; all 2896 tests of src/plugins/chat pass, the chat suite 05 owed included · concerns: a gate run may start while restingStart is still set, so an isTurnWorkRunning check before its first await can read busy (09, 15); taken relies on the plugin having removed the waiting row, else it is written as an ordinary message; the message row for taken settles as send in the test, so only the restart table covers taken; AGENTS.md about 1068-1072, auto-compact/design.md about 90-92 and agent-chat/design.md gate lines are stale (21)
