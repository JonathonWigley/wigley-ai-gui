# 09 — The note turn

Status: done
Type: Task
Rung: deep · a hidden turn guarded in every process event, across interrupts, compactions, process ends and quits
Wave: 4 · Depends on: 03, 05, 06, 08
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/chat/main/note-turn.ts`
- modify `src/plugins/chat/contract.ts` · `src/plugins/chat/main/chat-sessions.ts` · `src/plugins/chat/main/open-sessions.ts` · `src/plugins/chat/main/start.ts`
- test `src/plugins/chat/main/note-turn.test.ts` (create) · `src/plugins/chat/main/chat-sessions.test.ts` · `src/plugins/chat/main/open-sessions.test.ts` · `src/plugins/chat/main/start.test.ts`

Trees: wigley-ai-gui@main

Consumes:
- `SessionsMainExports.addStopPass(isPassed)` ← 03
- `AgentEvent` `replyEnded`, and the fake harness that sends it ← 05
- `HeldSession.sendWait`, `SendWait.skip`, `isTurnWorkRunning` ← 06
- `ChatSessionsDeps.carried.noteEnded`, `savedFieldOf`, the `noteTurnFinished` event type ← 08
- the `restart` trigger and the page's words for it ← 01, through 06

Produces:

```ts
// contract.ts
export type NoteOutcome = 'saved' | 'failed' | 'stopped' | 'busy';
ChatMainExports.writeNote(rowId: string, note: { prompt: string; save: (text: string) => Promise<boolean> }): Promise<NoteOutcome>

// open-sessions.ts
SavedSession.noteTurn: { from: number } | null      // the mark 16 reads

// chat-sessions.ts
HeldSession.noteTurn: NoteTurn | null
ChatSessions.isInNoteTurn(rowId: string): boolean

// note-turn.ts
export type NoteTurnEnd = { kind: 'text'; text: string } | { kind: 'failed'; why: string } | { kind: 'stopped' };
export interface NoteTurn {
  readonly from: number;
  readonly ended: Promise<NoteTurnEnd>;
  entry(entry: ChatEntry): void;
  event(event: AgentEvent): void;
  activity(activity: ProcessActivity): void;
  fail(why: string): void;       // a denied card, a dropped prompt, the deadline
  stop(): void;                  // the user's stop
  processEnded(): void;
}
export function createNoteTurn(deps: { from: number; now(): number; interrupt(): void }): NoteTurn
```

## Decisions

**The state machine** (`note-turn.ts`; it knows no session, queue or slot)
- It keeps the text of each main-agent `assistant` entry by entry id, so a streamed update replaces the earlier one. At
  `replyEnded` it joins them with a blank line: that is the note. Entries after that point never change it. Blank text fails.
- A main-agent `toolStarted` before `replyEnded` fails the note and interrupts.
- After `replyEnded`, a new `assistant`, `thinking` or `tool` entry, or a `toolStarted`, means a Stop hook made the turn go
  on: interrupt, and keep the text.
- `turnBlocked`, or an idle before `replyEnded`, fails the note.
- The first end reached stands, with one exception: `stop()` turns any end into `stopped`.
- `ended` resolves at the first `idle` after the process was seen not idle, or at `processEnded`. A failed or stopped
  turn waits for that idle too, so no message is written into a turn that still runs.
- **One interrupt.** An interrupt goes out only when none went out in the last 5,000 ms (`INTERRUPT_GRACE_MS` in
  claude-code's `session-fold.ts`): a second one inside it kills the process. A user's stop inside that window only changes the end.

**`writeNote`, before the turn**
- It answers `busy` and does nothing when the row is not held, ephemeral, detached, attaching, without a process or host id,
  clearing, never sent to, blocked, stopping, or already in a note turn; when `isTurnWorkRunning` is true; when background
  work or a permission card is there; when a hold is up; or when a restart is `starting` or `compacting`.
- An open `sendWait` and the row it names do not make it busy (06).
- Order: set `noteTurn` and the `compaction` slot (`trigger: 'restart'`, `reason: null`), arm the deadline, then await one
  save of the row with its mark, then check the row, its process start and `noteTurn` again, then write the prompt. The mark
  is on disk before the prompt is written, so no quit leaves an unmarked note turn.
- The prompt goes out through `process.send`, never `deliver`: no send prefix, `messageSent`, title candidate,
  `writtenMessages` entry, `wroteSinceIdle` or approval. A throw is `failed`.

**While `noteTurn` is set**, `waits()`, `writeNextQueued`'s block list and `isTurnWorkRunning` are true, and
`takesMessagesIntoTurn` is false. They read the field itself, since a compaction can clear the slot in the middle.

| In `processEvents` | In a note turn |
|---|---|
| `activity` | feed the note turn and return before `isQueueHeldAt`. `harnessActivity` stays `idle`, so `updateActivity` never runs: no `turnStarted`, `turnFinished` or mark, and `turnCount`, `activeTime` and `lastFinishedEntryId` stay as they are |
| `entry` | feed it and return. Nothing is put in Chat, taken in or titled. A `compaction` entry is put as usual |
| `agentEvent` | emit only `usage` and `sessionEnded`, and the compaction events below. `noteToolStarted` and `trackBackground` still run |
| `agentEvent` `turnBlocked` | tell `loginRetries` as today (`refused` for a sign-in, else `forget`), and nothing else: no block, notice or returned mail. The message that waits meets the refusal itself |
| `agentEvent` `turnEnded` | nothing: no `setBlocked`, no `loginRetries.turnEnded`, no branch read |
| `permission` | deny at once, draw no card, `fail` |
| `messageDropped` | `fail`. The prompt returns nowhere |
| `planUsage` | as today: it reports the account's limits, not the turn |
| `controls`, `pid`, `commands`, `sessionId`, `messageKept` | as today |
| `ended` | `processEnded()` first, then today's path whole: the row rests, a waiting message returns to the box and mail to the mailbox, as when a process dies in a compaction |

**A compaction Claude starts itself** ends the note as failed. `compactionStarted` and `compactionEnded` go out, and
`compactionStarted`, `contextReset` and `compactionEnded` run as today, so its trigger takes the slot. The note turn is not
interrupted during it. When it has ended and the turn still runs, interrupt once. The queue stays blocked by `noteTurn`.

**The deadline** is the compaction's (`armCompactionDeadline`, length from `addCompactionDeadline`). When it passes in a note
turn it calls `fail` and not `skipCompaction`. `compactionStarted` does not arm a second one.

**The user's stop**: `interruptNow` checks `noteTurn` first, before the wait and before `returnUnsent`. It calls `stop()` and
returns: no `turnInterrupted`, no `interruptHold`, nothing to the box. The gate then answers `send` and the waiting
message goes to the old conversation. These do the same: `sendNow`; `sendAllNow`, after it queues its message; and `pullBack`
of the waiting row, after its removal. `clear` calls `stop()` and goes on, `drop` calls `stop()` and `processEnded()`.

**After the turn**
1. On text, call `save(text)`. The row stays held while it runs: `noteTurn` is still set, and the deadline is cleared.
   `true` is `saved`; `false`, or a rejection (logged), is `failed`. A stop during `save` makes it `stopped`.
2. Await `carried.noteEnded({ hostSessionId, from, to })`, whatever the outcome: `from` is the clock before the prompt, `to`
   the clock at the idle. 18 leaves those entries out of history. `NoteSpan` names the conversation the turn ran in.
3. Set `noteTurn` to null, drop the mark and save the row.
4. Clear the slot, unless a `sendWait` is open: then it stays, so `Restarting…` does not blink before the swap.
   `sendWaitSettled` clears a slot whose trigger is `restart` in its step 2, before it looks at whether the row works. And
   `isTurnWorkRunning` stops counting a slot with that trigger, since `noteTurn` itself says a note turn runs: without this,
   15's `swapConversation` in the same wait would find the row busy.
5. Resolve `writeNote`, and emit `noteTurnFinished` after it.
6. With no `sendWait` open and the row idle: `runPendingRestart`, else `writeFirstQueued`, which asks the gates. So a message
   that came in a note turn at rest meets the ready note. The caller must store its note state before `save` resolves true.

After `detachAll`, none of these steps runs: the mark stays saved, `writeNote` resolves `stopped`, and 16 handles the row.

**Stop hooks**: `start.ts` registers `sessions.addStopPass((rowId) => chat.isInNoteTurn(rowId))` and disposes it with the plugin.

**The mark** is read through `savedFieldOf`: absent or malformed reads as null.

**Known limit**: a tool may already run when `toolStarted` arrives. The prompt asks for none.

## Behaviour

GIVEN an idle row WHEN a note turn runs to its end THEN of chat's events only `agentEvent` `usage`, `planUsage` and
`noteTurnFinished` go out, Chat's entries are the same, and `turnCount` and `activeTime` are unchanged

GIVEN a Stop hook of the user's that makes the turn go on WHEN new text arrives after `replyEnded` THEN the process gets one
interrupt, and `save` gets the first text alone

GIVEN a message that waits at the gate WHEN the user stops the note turn THEN `writeNote` answers `stopped`, the message is
written to the old conversation, and the box stays empty

GIVEN an interrupt sent for a hook WHEN the user stops 1 s later THEN no second interrupt goes out

GIVEN Claude starts a compaction in the note turn WHEN it ends THEN its two events went out, the note failed, and no queued
message was written before the turn's idle

## Tests

`note-turn.test.ts`
- `noteTurn_Reply_EndsWithItsText`: rows for one entry, a streamed entry, two text blocks, a thinking entry first, a
  subagent's text ignored, blank text (failed)
- `noteTurn_Fails_WithOneInterrupt`: rows for a tool before the end, a compaction that ends mid-turn, `fail`
- `noteTurn_Fails_WithNoInterrupt`: rows for `turnBlocked`, idle with no `replyEnded`, the process's end
- `noteTurn_GoesOnAfterReplyEnded_InterruptsOnceAndKeepsTheText`: rows for an assistant, thinking and tool entry, and `toolStarted`
- `noteTurn_StopAfterAnInterrupt_RespectsTheGrace`: rows for 1 s (one interrupt) and 6 s (two)
- `noteTurn_IdleBeforeWork_DoesNotEnd`

`chat-sessions.test.ts`, `describe('createChatSessions note turn')`
- `writeNote_WholeTurn_EmitsOnlyUsageAndItsEnd`: compares the full emitted list, the entries, `turnCount` through the next
  turn's number, and `activeTime`
- `writeNote_Prompt_AsksNoPrefix`: a registered prefix reader is not called
- `writeNote_Busy_StartsNothing`: a row for each reason above that the fake can make
- `writeNote_InsideAGatesWait_Runs`: for a message and for `/restart`; after each outcome the wait's `send` writes or
  restarts, and the slot is null
- `writeNote_Save_DecidesTheOutcome`: rows true, false, rejects; a send during `save` stays queued
- `writeNote_MessageArrivesAtRest_AsksTheGatesAtItsEnd`
- `writeNote_UserActs_StopsAndSendsToTheOldConversation`: rows interrupt, `sendNow`, `sendAllNow`
- `writeNote_PulledBack_StopsAndWritesNothing`
- `writeNote_Clear_Stopped`
- `writeNote_SignInRefusal_ReachesTheLoginRetries`: no block and no notice; `loginWorked` frees the row after its next refusal
- `writeNote_PermissionCard_DeniedAndUndrawn`
- `writeNote_DeadlinePasses_Fails`
- `writeNote_OwnCompaction_GoesOutAndFailsTheNote`
- `writeNote_ProcessDies_FailsAndRestsTheRow`: `sessionEnded` and `processEnded` go out; the waiting message is in the box
- `writeNote_Mark_SavedBeforeThePromptAndGoneAfter`
- `writeNote_Ended_RecordsTheSpan`
- `writeNote_Quit_KeepsTheMark`

`open-sessions.test.ts`: rows for `noteTurn` in 08's two tests (reads; malformed drops alone)

`start.test.ts`: `stopPass_RowInANoteTurn_True`, false before and after

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/chat/main/note-turn.test.ts src/plugins/chat/main/chat-sessions.test.ts src/plugins/chat/main/open-sessions.test.ts src/plugins/chat/main/start.test.ts` passes
- `npm run lint` passes, except its changelog line

Commit: one commit for the group

## Proof

Commit 129ebb650 · proof: 3,014 chat tests and the typecheck pass; the whole test run made before the last test file was finished failed only in that file and in one load-sensitive checks test that passes alone · concerns: noteTurnFinished goes out before the queue's gates are asked, so a listener's synchronous mail can go first; no deadline without addCompactionDeadline; an interrupt that brings no idle leaves the row in its note turn until the process ends; work Claude starts itself while save or noteEnded runs is swallowed; a harness that leaves and returns replays the note turn into Chat with the mark gone (16, 18); a failed save of the mark is only logged and the prompt still goes out
