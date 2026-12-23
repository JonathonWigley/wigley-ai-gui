# 15 — The swap and its undo

Status: done
Type: Task
Rung: deep · two processes and one message across awaited saves, process ends, user stops and quits
Wave: 5 · Depends on: 05, 06, 08, 09
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/chat/main/conversation-swap.ts`
- modify `src/plugins/chat/contract.ts` · `src/plugins/chat/main/chat-sessions.ts` · `src/plugins/chat/main/open-sessions.ts` · `src/plugins/chat/main/start.ts`
- test `src/plugins/chat/main/conversation-swap.test.ts` (create) · `src/plugins/chat/main/chat-sessions.test.ts` · `src/plugins/chat/main/open-sessions.test.ts` · `src/plugins/chat/main/start.test.ts`

Trees: wigley-ai-gui@main

Consumes:
- `AgentProcess.end({ termAfterMs })`, and the fake's `failNextStartLate` and `useClaudeTurnOrder` ← 05
- `HeldSession.sendWait`, `isTurnWorkRunning` ← 06
- `HeldSession.isCarriedStart`, `setCarriedHostId`, `savedFieldOf`, `ChatSessionsDeps.carried`, `HeldSession.approvals`,
  the `conversationCarried` type ← 08
- `HeldSession.noteTurn`, and the `restart` trigger that stays up between the note turn and the swap ← 09
- the `restart` entry kind, `withoutCarriedEntry` ← 01, through 08

Produces, in `contract.ts`: `CarriedStart`, `SwapOutcome` and `ChatMainExports.swapConversation`, word for word as
`plan.md` § File Structure has them. For 16:

```ts
// conversation-swap.ts
export interface SwapRecord {
  from: string; to: string | null;                    // conversation ids; `to` is null until the harness reports it
  fromProcessId: string; toProcessId: string | null;
  message: OutgoingMessage | null;                    // as `savedMessageOf` keeps one; null for mail and for `/restart`
  mailIds: readonly number[];                         // empty unless the message is mail
  pins: RowPins;                                      // the row's pins before the new start
  path: string;                                       // the carried text's file
  line: { beforeTokens: number | null; reason: string; startedAt: number };
}
export type SwapStage = 'building' | 'ending' | 'starting' | 'written' | 'done';
export function isFirstMessage(entry: ChatEntry): boolean   // a main-agent user entry whose text starts `[carry-over v1 row `

// open-sessions.ts
SavedSession.swap: SwapRecord | null

// chat-sessions.ts
HeldSession.swap: { stage: SwapStage; record: SwapRecord | null; queuedId: string | null; stopAsked: boolean } | null
saveOrThrow(): Promise<void>
finishSwap(session: HeldSession): void
undoSwap(session: HeldSession, why: string): Promise<void>
```

## Decisions

**What refuses a swap.** `swapConversation` answers `refused` and changes nothing when:
- the row is not held, ephemeral, detached, attaching, waiting on its harness, without a process or host id, or clearing
- `isTurnWorkRunning` is true, or a note turn, another swap, a hold, background work or a permission card is there
- a restart is `starting` or `compacting`
- no `sendWait` is open. So a message pulled back during `decide` leads to no swap
- the waiting message is slash text (`isSlashText`): behind the carried text it would no longer run as a command

An open `sendWait` and the row it names do not make it busy.

**The marked message** is the row `sendWait.queuedId` names; for a `/restart` wait, the oldest unsent row, or none.
- It stays in the in-memory queue until step 6, named by `swap.queuedId`, so Chat still draws it as `sends after restart` and
  its follower keeps its key. `savedSessionOf` leaves it out of `queued` once `record` is set and writes it in the record
  instead. One row write therefore moves it on disk, and an undo has nothing to put back in memory.
- The carried text never enters the queued message: it is joined only at the write. A message that returns to the box holds
  the user's own text.

**A save that reports failure.** `writeSaved` catches a failed write, and does nothing before the restore or after
`detachAll`. `saveOrThrow` writes the same snapshot in the same order of saves, and rejects in all three cases. `writeSaved`
calls it and logs.

**The steps**

| Step | Does | On failure |
|---|---|---|
| 1 | set `swap` (`building`); set the `compaction` slot when 09 did not leave it up | |
| 2 | await `build()` | null or a throw (logged): clear `swap` and the slot, `refused` |
| 3 | set `record` (`ending`), await `saveOrThrow` | clear `swap`: `refused`, and the message goes on as today |
| 4 | await a running `historyRead`, then end the old process | an `end` that rejects is logged and the swap goes on, as a restart does |
| 5 | start the new process (`starting`); on its id, save | undo |
| 6 | write the first message (`written`) | undo |
| 7 | at the agent's own turn start: `finishSwap` | |

- Step 4 waits for the history read because `prependHistory` drops a read whose host id changed: the earlier chat would be
  lost from the row.
- `endForRestart` takes the options of `end` as a parameter: a restart passes none, a swap `{ termAfterMs: 15000 }`. It
  already bumps `processStarts`, so the old process's end is not live and no `sessionEnded` for it goes out.
- The old conversation's last `usage` reaches listeners before the id changes: it comes while `build` runs, or it is dropped
  as not live. None is ever reported under the new id.
- `startProcess` takes `start: 'resume' | 'fresh' | 'carried'` in place of `isResume`. `carried` starts with a null
  conversation id and no resume, and calls `contextReset(session, false)`. It does not use `pendingClear`, whose id report is
  a clear. `fresh` and `resume` are today's two paths.
- `isCarriedStart` is set before `startProcess`. In `adoptHostId`'s carried case the swap sets `record.to` and
  `record.toProcessId` in the same tick as the id, before any save, so no saved file holds one without the other. The swap
  then awaits `saveOrThrow` before step 6.
- A failed step-5 write is an undo, since the disk still names the old conversation. The first message is not written before
  that write lands.
- An id another row holds sets `hostIdRefusal`: the swap reads it as a failed start.
- **Time limit**: 120,000 ms from the end of step 3 to the turn start. When it passes, the start has failed. The caller
  limits `build`.

**The first message**: `writtenMessageOf` gains a lead: the carried text, then one line per approval, then the send prefixes,
then the message, a blank line between parts. `goOnText` takes the message's place only when no message waits.
- An approval line is the `text` of the row's saved approval with the same `roundId` and `action`. One with no match is left
  out and logged: chat never words an approval itself.
- It goes through `deliverStartingTurn`, so each prefix hears `delivered` or `returned`, and a `sendForReview` follower moves
  from the row to the entry and settles on the new turn's number. The row leaves the queue in the same tick.
- `messageSent` goes out once. Its one listener, managers, counts a message of the row's work, which this is.
- The title candidate is the message's own text; `goOnText` is none.
- `processEvents.entry` puts a main-agent user entry through `withoutCarriedEntry`, `raw` left whole, so the page only draws. On
  null it puts no entry. `isFirstMessage` reads the text before the cut.

**`finishSwap`** runs in `agentEvent` at the harness's own `turnStarted`. Chat's `turnStarted` fires at the write, too early:
the process may still refuse the message. In one tick:
1. Add the line before the first message's entry, or last when that entry is not there. Its id is `restart:<to>`,
   `afterTokens` null, `durationMs` from `line.startedAt` to now. When the row has an entry with that id, add nothing.
2. Emit `conversationCarried`.
3. Set the stage to `done`, clear the slot, and resolve the call with `swapped`. `done` counts as busy for nothing, so the
   queue goes on.
4. With `stopAsked`, run `interruptNow`.
5. Await `carried.swapDone`, then set `swap` to null and save: the record goes last, in its own write. Until then
   `savedSessionOf` still writes it, so 16 finishes a quit in between again. `swapDone` then replaces its item, and
   `conversationCarried` goes out a second time, which its listeners accept.

The first `usage` event of the new conversation with a total above 0 completes `afterTokens`: the entry is replaced under its
id and `swapDone` is called again. A process that ends first leaves it null, and the line reads without it.

A failed write of the removal is logged. The next start then finds the marker in the new conversation and finishes again.

**`undoSwap`**
1. When the new process lives, make its end not live, as `endForRestart` does, and await `end()`.
2. Only when the first message was written: read `harness.history` of `to`. An entry that `isFirstMessage` accepts means the
   new conversation took it: call `finishSwap`, then go on in today's `ended` path. An unreadable history counts as not taken.
3. `setCarriedHostId(from)` when the id had moved, `pins` back from the record, `record` to null. One awaited `saveOrThrow`: the
   old id, the pins, no record, and the message in `queued`. A failure is logged and the undo goes on, since every later save
   writes the same row.
4. `startProcess` with `resume`, then write the message with `deliverStartingTurn`. No gate is asked: the gate waits on this
   call. With no message, write nothing.
5. Clear `swap` and the slot, answer `undone`.

When the old conversation does not start either, `swap` is cleared first and today's `ended` path runs: the message returns
to the box, or to the mailbox, and the call answers `undone`, since nothing waits in the queue.

**The old process dies by itself** in `building`, or in `ending` before step 4 ends it. In `ended`, right after the live check, clear
`swap`, its record with it, and the slot, then run today's path: the message returns to the box, or to the mailbox, and the save
writes no record. The swap's check after its await then finds `swap` is not its own and answers `stopped`: no new conversation
starts and no `goOnText` is written.

**Failures caught before today's path**
- In `ended`, right after the live check: a swap in `starting` or `written` calls `undoSwap` and returns. So `running` stays
  true, and no `processEnded`, `sessionEnded`, notice or return to the box follows.
- A throw from `harness.start` or `process.send` is caught by the swap.
- In `written`, a `messageDropped` or `turnBlocked` before the turn start is a failed start, and returns nothing.
- `restAfterFailedRestart` and `ended` clear `sendWait` today; the swap's branches come first, so it stays set until the gate
  answers.
- No `finishRestart` runs: no `Session restarted` notice and no `sessionRestarted`.

**Busy.** `isSwapping(session)` is true for every stage but `done`. It joins `waits`, `writeNextQueued`'s block list,
`isTurnWorkRunning`, `compactRefusal`, and the refusals in `clear` and `restart` (`is restarting`).
`takesMessagesIntoTurn` is false. `activity` before `written` only records the harness's state: no turn event and no
`Turn finished` mark.

| The user | `building` | From `ending` on |
|---|---|---|
| stop (`interruptNow`, the dock's skip key) | answer `stopped`, throw the built text away; the gate then sends to the old conversation | set `stopAsked`; the new turn, or the old conversation's after an undo, is interrupted at its start |
| `sendNow`, `sendAllNow` | queue the message, then as stop | queue it; it goes after the first message |
| `pullBack` of the marked row | remove it, then as stop | refused |
| `pullBack` of another row | as today | as today |

**A row that leaves in the middle.** After every await the swap checks that the row is held, `swap` is its own, and neither
`isDetached` nor `isStopRequested` is set. If not, it starts nothing, writes nothing and answers `stopped`.
- Closed: `drop` clears `swap`. The marked message goes with the row, as a queued one does today; mail settles null.
- Quit, chat's stop or a chat reload: the last save holds the record. 16 finishes or undoes it.
- The harness's plugin leaves: the record stays, and the row waits on its harness. 16 takes it up.

## Behaviour

GIVEN a waiting message WHEN the swap runs THEN the new conversation gets the carried text, the approvals, the prefixes and the
message in one write, and the row's `running` never turns false

GIVEN a start that reports its id and then ends WHEN the undo runs THEN the old conversation gets the message once, and
`pastSessionIds` keeps the unused id

GIVEN a second send during step 5 WHEN the swap ends THEN it goes out after the first message, once

GIVEN the row's file cannot be written at step 3 WHEN the swap runs THEN the old process is not ended

GIVEN a stop during step 4 WHEN the new turn starts THEN it gets one interrupt

## Tests

`conversation-swap.test.ts` has its own set-up over the fake harness, sessions and a saved file whose write can fail. A test
reads the carried text from what the fake harness was sent, since no queued row and no drawn entry holds it.
- `swap_WholeRun_WritesOneFirstMessage`: the parts in order; the list of chat events compared whole; one `end` call with
  `termAfterMs: 15000`; the new start only after that end resolved
- `swap_Saves_OrderedWithTheSteps`: the record before the end, both ids before the write, the record gone after `swapDone`
- `swap_StepFails_Outcome`: a row each for a null build, a throwing build, the step-3 write (`refused`, no process ended); a
  throwing start, a late end, a refused id, the step-5 write, a throwing send, a dropped message, a block, the time limit
  (`undone`, one delivery to the old conversation, old pins, no `processEnded`)
- `swap_EndsAfterTheWrite_ReadsTheTranscript`: rows with the marker (finished, row rests) and without (undone)
- `swap_OldConversationDoesNotStart_MessageInTheBox`
- `swap_SecondSend_GoesAfterTheFirstMessage`
- `swap_Refused_ChangesNothing`: a row for each reason above the fakes can make
- `swap_UserStops_ByStage`: rows for `building` (`stopped`), `ending`, `starting`, and a stop followed by an undo
- `swap_RowLeaves_StartsNothing`: rows for close, `detachAll` and `stopAll`, each in `ending` and `starting`
- `swap_OldProcessDies_StartsNothing`: rows for a death during `build` and during the step-3 save. `stopped`, one start in all, the
  message in the box once, no record in the saved row
- `swap_ReviewedMail_SettlesOnTheNewTurn`; `swap_NoMessage_WritesTheGoOnText`: no title set
- `swap_OldUsage_NeverUnderTheNewId`: a usage during `build` is reported under the old id; one while the process ends is not
  reported
- `swap_AfterTokens_CompletedByTheFirstUsage`: a 0 total changes nothing; one entry
- `swap_ApprovalWithoutText_LeftOut`

`chat-sessions.test.ts`
- `swap_Busy_EachCheckWaits`: rows for `/clear`, `/restart`, `compact`, `sendIntoTurn`, `sendNow`, `pullBack`
- `clearCompaction_RestartTrigger_EmitsNoCompactionEnded`
- `settleLostTurn_RestartEntryLast_NotFinished`: `endsWithReply` stays as it is
- `historyRead_RunningAtTheSwap_StaysInTheRow`

`open-sessions.test.ts`: rows for `swap` in 08's two tests (reads; malformed drops alone, with its log line)

`start.test.ts`: `swapConversation_Export_ReachesChat`

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/chat/main/conversation-swap.test.ts src/plugins/chat/main/chat-sessions.test.ts src/plugins/chat/main/open-sessions.test.ts src/plugins/chat/main/start.test.ts` passes
- `npm run lint` passes, except its changelog line

Commit: one commit for the group

## Proof

Commit 87fd56a29 · proof: 62 swap tests, the other chat tests, the typecheck and lint pass; in the whole run (27,503 tests) only the load-sensitive own-commits test failed · concerns: an end() that never settles hangs an undo; after the harness's plugin leaves mid-swap the row stays busy with its record until 16 lands; an undone new conversation whose sessionStarted went out gets no sessionEnded; usage, planUsage and turnBlocked events of the new process reach listeners even when undone; mailKept can go out before an undo rewrites the same mail; the busy rows of compact and sendIntoTurn are also refused by the open gate wait, so they do not isolate the swap check; noteTurnRefusal checks blocked last, so only the logged reason differs; a turn the old agent both starts and finishes during the build leaves it idle, so the swap goes on and the carried text lacks that turn
