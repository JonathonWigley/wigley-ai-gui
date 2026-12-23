# 16 — A quit during a swap

Status: done
Type: Task
Rung: deep · decides from the host, the disk and a replay which of two conversations stands, with no second delivery
Wave: 6 · Depends on: 15
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/chat/main/conversation-swap.ts` · `src/plugins/chat/main/chat-sessions.ts` · `src/plugins/chat/main/start.ts`
- test `src/plugins/chat/main/conversation-swap.test.ts` · `src/plugins/chat/main/chat-sessions.test.ts` · `src/plugins/chat/main/start.test.ts`

Trees: wigley-ai-gui@main

Consumes:
- `SwapRecord`, `SavedSession.swap`, `isFirstMessage`, `finishSwap`, `undoSwap`, `saveOrThrow` ← 15
- `SavedSession.noteTurn`, `HeldSession.noteTurn`, `createNoteTurn` ← 09, through 15
- `carried.noteEnded`, `carried.noteSpansOf`, `setCarriedHostId` ← 08, through 15

Produces:

```ts
// conversation-swap.ts
export type Recovery =
  | { kind: 'wait' }                                             // the host list is unknown, or a process lives in an older host
  | { kind: 'keepOld'; end: readonly string[] }                  // attach to the old process, still running
  | { kind: 'backToOld'; end: readonly string[] }                // no process stays
  | { kind: 'attachNew'; end: readonly string[] }
  | { kind: 'readNew'; end: readonly string[] };                 // the new process has ended: the transcript decides
export function recoveryOf(record: SwapRecord, rowId: string, hosted: readonly HostedProcessInfo[] | null): Recovery

// chat-sessions.ts
ChatSessionsDeps.endHosted(processId: string): Promise<void>
```

## Decisions

**Where it runs.** `restoreRecord` opens the row as today, then looks at `record.swap` before `takeSavedMessages` and
`attachOrRest`. A row with a record sets `HeldSession.swap` from it, so every busy check of 15 holds and no queued message is
written. It then takes the saved queue, and recovers in place of `attachOrRest`. The saved `processId` is not used: a save
in step 5 can hold the new process beside the old id.

**What `recoveryOf` answers.** It is pure. "Running" is a listed process that runs in the current host.

| The record and the host | Answer |
|---|---|
| no list, or a named or unrecorded process that runs in an older host | `wait` |
| `to` null, the old process runs | `keepOld` |
| `to` null, it does not | `backToOld` |
| `to` set, the new process runs | `attachNew` |
| `to` set, it does not | `readNew` |

- `end` holds every running process whose id starts `<row id>-` and that the record does not name. A process started
  with no conversation id has that prefix. With `to` set it also holds the old process when that still runs.
- With `keepOld` the design ends nothing the record names; an unrecorded one is still ended.

**Ending a process.** `start.ts` builds `endHosted` over the session host: attach by id, close its input, SIGTERM after 15,000
ms, SIGKILL 3,000 ms later, resolve at `closed`. A null attach resolves at once. It goes to the host and not to the harness, since
Claude's attach refuses a null conversation id. All of `end` is awaited before any process starts or a message is written.
A rejection is logged, and the row goes to `wait`: a process that may still run is never passed over.

**What each answer does**

| Answer | Then |
|---|---|
| `keepOld` | set the row back (below), attach to the old process, ask the gates at its idle |
| `backToOld` | set the row back, start it with `resume`, ask the gates |
| `attachNew` | attach. When the replay held an entry that `isFirstMessage` accepts, `finishSwap`. If not, end it and go on as `readNew` |
| `readNew` | read `harness.history` of `to`. With such an entry, `finishSwap` and rest the row. If not, `backToOld` |

- **Set the row back**: `setCarriedHostId(from)` when `to` was set, the record's pins, the message first in the queue, `swap`
  null, all in one awaited `saveOrThrow` before any write to the agent. When it fails, the row stays in `wait` and tries again:
  nothing was delivered yet, so waiting loses nothing.
- **The gates are asked again.** `holdAttached` and a rested row write without a gate today. A recovered row goes through
  `writeFirstQueued` instead: at the end of the attach, or through `restingStartOf`, which calls it. A rested row does not
  write by itself, so recovery makes that call. With no message in the record it starts nothing and the row rests.
- 15's undo sends with no gate, since the gate waits on it. Here no gate waits, so the ready note can start a new swap.
- `attachNew` reads the end of the process after the replay miss too, because a write just before the quit can be in the
  transcript and not in the log.
- `finishSwap` on a replay: chat's events do not fire during one, so it runs after the attach has settled, and
  `conversationCarried` goes out then. When the app quit in step 7 it is the second time, which its listeners accept. `durationMs` is the time from `line.startedAt` to the first message's entry, not
  to the recovery. `afterTokens` comes from the replayed or next `usage`, as in 15.
- An unreadable history in `readNew` counts as no first message, as in 15.
- A quit during a recovery leaves the record as it was, or the row set back. Both read right at the next start.

**Mail.** The record holds ids, not text. The mailbox gives mail it still owes again by itself, after `chat.restored()`.
- Set back: nothing is put in the queue. The mailbox delivers it to the old conversation, through the gate.
- Finished: that second delivery must not happen, whichever of the two comes first. `HeldSession.takenMailIds` holds the
  record's ids for the chat run. At the finish, and at each later `sendForReview` that names one of them, chat emits
  `mailTakenInLate` with the row's turn, takes the row out of the queue, and settles the call null. The mailbox then counts
  those ids as delivered and gives the rest again.

**Waiting.** `wait` is not an undo. The row stays unheld, with `swap` set and its messages queued.
- `needsUnheldCheck` is true for a row whose recovery waits, beside today's `unheldTurn`; `checkUnheldTurns` then calls
  `recoveryOf` for it in place of `runUnheldStep`. So a host that connects late, and the retry timers, both reach it.
- `resumeOnHarness` does the same for a row whose harness was missing. A missing profile shows today's notice and keeps the
  record for the next start.
- A user's stop in `wait` does nothing. Closing the row ends each process the record names, through `endHosted`.

**Order at the app's start.** The plugin host starts every main part in one synchronous loop, and chat restores after its
saved files are read. A gate added in the synchronous part of a plugin's `start` is therefore there before the row's first
write. 17 adds its gates there and awaits its own saved state inside `run`. The same holds for `conversationCarried`:
auto-retro, session-log and scoped-agents subscribe in the synchronous part of `start`, so each hears a recovery's event. A
test pins both from chat's side.
- auto-retro drops a running retro whose row is not back under its id 30 s after the start. A retro row whose recovery waits
  longer on its host loses that retro's record of the run, and nothing else; this is accepted.

**The note-turn mark** (`record.noteTurn`; such a row has no swap record)
- Process running: `restoreRecord` keeps the mark and attaches. During the replay a note turn is created with the mark's
  `from` at the first main-agent user entry whose `at` is `from` or later; from there 09's rules hide everything. After
  the attach, `stop()` it: it interrupts a turn that still runs, once. 09's steps after the turn record the span and
  drop the mark; its `stopped` end drops the note.
- No such entry in the log: the prompt was never written. Drop the mark and save.
- Process gone: `noteEnded` with `to` as now, drop the mark, save. The row was saved with `busy` false, so no lost-turn notice.
- The host list unknown: the mark stays, and the check above takes the row up.
- In all four the queue then goes through `writeFirstQueued`.
- **Earlier note turns** of the same process are in its log too. While a replay runs, `processEvents.entry` leaves out each entry
  whose `at` is inside a span of `carried.noteSpansOf(hostId)`.

## Behaviour

GIVEN any row of the design's table WHEN the app starts THEN the message reaches one conversation once, and one process of the
row runs at most

GIVEN a host that is not connected at the start WHEN it connects THEN the row recovers, and nothing was undone before that

GIVEN mail in the record and the first message in the log WHEN the mailbox gives that mail again THEN nothing is written

GIVEN a message set back and a gate that waits WHEN the row runs THEN the gate is asked before the write

## Tests

`conversation-swap.test.ts`
- `recoveryOf_RecordAndHost_Answer`: every row of its table, and rows for an unrecorded process, one of another row, and one
  that shares only the start of the row's id
- `recover_QuitAt_DeliversOnce`, one case per row of the design's table but the first: after 3 with the old process running;
  after 3 with it gone; after 4; in 5 with an unrecorded process; after 5; after 6 running; after 6 ended with the marker;
  after 6 ended without it. Each asserts the writes to every process, the processes ended, the host id and pins left,
  the record gone from disk, and whether `conversationCarried` went out
- `recover_QuitAfterTheEvent_OneLine`: the record is still saved though the swap was done; one line, one delivered message, the
  record gone
- `recover_FirstMessageInTheTranscriptOnly_Finishes`: running, with nothing in the log
- `recover_MailInTheRecord_NotDoubled`: rows for the mailbox before and after the finish, a batch that mixes taken and new
  mail, and a row set back
- `recover_NoMessage_Rests`
- `recover_QuitAgain_SameEnd`: the second start after a quit in the middle
- `recover_SaveFails_WritesNothing`

`chat-sessions.test.ts`
- `restore_SwapRecord_HostUnknown_Waits`: a send in the wait stays queued; the list then arrives
- `restore_SwapRecord_OlderHost_Waits` and `restore_SwapRecord_HarnessMissing_Waits`
- `restore_NoteTurnMark_InterruptsAndHides`: the design's first row. Cases: running, ended in the log, the prompt never written,
  process gone; the waiting message meets the gate each time
- `attach_EarlierNoteSpan_LeftOutOfTheReplay`

`start.test.ts`
- `endHosted_Process_InputThenSignals`: rows for a clean end, 15 s, 18 s, and a process that is gone
- `restore_AddedAtStart_InTime`: a dependent part adds its gate and its `conversationCarried` listener in `start`; the gate is
  asked before the first write, and the listener hears a recovered swap

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/chat/main/conversation-swap.test.ts src/plugins/chat/main/chat-sessions.test.ts src/plugins/chat/main/start.test.ts` passes
- `npm run lint` passes, except its changelog line

Commit: one commit for the group

## Proof

Commit 86662ccaa · proof: 101 swap, 1,042 chat-sessions and 154 chat start tests pass; typecheck and lint pass; whole run follows on the merged tree · concerns: an unreadable new history counts as not taken, so a taken message can be sent twice (plan accepts); keepOld can write to an old process told to end but still listed; a quit between the set-back save and the write leaves the message queued and visible, sent only with the next send; after 5 rejected attaches the row waits, and it can only be closed; another row holding the old id makes set-back throw each check; mailTakenInLate now also fires for recovered mail and each later delivery, so its contract.ts comment is to correct; history does not filter note spans until 18; the recovering branch of stopSwap is not reached by the stop test; a harness leaving during an ordinary note turn drops the mark; two messages queued on a resting row both lead with the changed-rules note, since the second is written before the first turn begins, as before this branch
