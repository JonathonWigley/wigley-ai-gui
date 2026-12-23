# 08 — The row's past ids and facts

Status: done
Type: Task
Rung: hard · adds the saved fields, the record file and the facts that 09, 10, 12, 13, 15 and 18 consume
Wave: 3 · Depends on: 01, 03, 06
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/chat/main/carried-conversations.ts`
- modify `src/plugins/chat/contract.ts` · `src/plugins/chat/main/open-sessions.ts` · `src/plugins/chat/main/chat-sessions.ts` · `src/plugins/chat/main/start.ts`
- test `src/plugins/chat/main/carried-conversations.test.ts` (create) · `src/plugins/chat/main/open-sessions.test.ts` · `src/plugins/chat/main/chat-sessions.test.ts` · `src/plugins/chat/main/start.test.ts`

Trees: wigley-ai-gui@main

Consumes:
- the `restart` entry kind's fields ← 01
- `SessionInfo.pastSessionIds`, `OwnedSession.setHostSessionId(id, { carried })` ← 03
- `isTurnWorkRunning(session)` ← 06

Produces, in `contract.ts`: `PostedApproval`, `OutgoingMessage.approvals`, `RestartFacts`,
`ChatMainExports.restartFacts`, `ConversationCarried`, `ChatMainEvents.conversationCarried` and
`ChatMainEvents.noteTurnFinished`, word for word as `plan.md` § File Structure has them. `send`, `sendIntoTurn` and
`sendForReview` take an `OutgoingMessage` in place of a `UserMessage`, so 10 can pass `approvals`.

In `carried-conversations.ts`: `CarriedSwap`, `NoteSpan` and `CarriedConversations` as `plan.md` has them, and

```ts
export const CARRIED_CONVERSATIONS_FILE = 'carried-conversations.json';
export function createCarriedConversations(data: Files, log: PluginLog): CarriedConversations & { load(): Promise<void> }
```

`ChatSessionsDeps.carried: CarriedConversations`, for 09, 15, 16 and 18.

In `chat-sessions.ts`: `setCarriedHostId(session: HeldSession, id: string): void`, for 15 and 16.
`HeldSession.isCarriedStart: boolean`, false at open and never saved: 15 sets it before it starts the new process.

In `open-sessions.ts`: `SavedSession.pastHostSessionIds: string[]`, `SavedSession.approvals: PostedApproval[]`, and the
helper `savedFieldOf`, below, that 09 and 15 use for their own fields.

## Decisions

**Saved fields**
- `pastHostSessionIds` and `approvals` join `LaterSavedField`, `parseSavedSessions` and `savedSessionOf`. Both read as `[]`
  when absent.
- A new field that does not parse is dropped with one log line that names the field and the conversation id. It never
  refuses the row or the file. So neither field is checked in `isStoredSession`; `parseSavedSessions` reads each through
  `savedFieldOf(stored, name, isValid, fallback, log)`. The older fields keep their checks and their tests.
- 09 adds the note-turn mark and 15 the swap record the same way. This task adds no empty place for them.

**Past ids**
- Sessions holds the list while the app runs (03). Chat keeps no second copy: `savedSessionOf` and the ownership readers read
  `session.owned.session.info.pastSessionIds ?? []`.
- `openRow` gains `pastHostSessionIds` in its opening and passes it to `sessions.open` as `pastSessionIds`.
  `openRestoredRow` passes the saved list. Every other caller passes `[]`; 18 passes the chain at a resume.
- `setCarriedHostId` calls `setHostSessionId(id, { carried: true })`, sets `session.hostId`, notes the process in
  `processIdsOfHost` when one runs, and does not save: its caller saves the row with its own fields in one write. A throw
  passes to the caller and leaves the row as it was. It emits no `sessionCleared`.
- `adoptHostId` tells the three cases apart: `pendingClear` set is a clear, as today; `isCarriedStart` true goes through
  `setCarriedHostId` and turns the flag off; anything else is today's plain move. In the carried case a throw takes today's
  refusal branch (log, `hostIdRefusal`, waiters rejected), and 15 reads the refusal as a failed start.
- `/clear` empties the list when the fresh process reports its id, inside sessions (03). Until then the row still
  carries the old id, so a quit in between restores the old conversation with its past ids.

**Approvals**
- `HeldSession.approvals: readonly PostedApproval[]`.
- `userMessageOf` keeps `approvals`, so they pass through the queue. `savedMessageOf` keeps them too: a queued approval that
  waits over a quit is still recorded when it goes out. A malformed `approvals` on a saved message is left out, and the
  message stays. `returnToBox` removes them: text the user sends again is typed text.
- `deliver` adds a message's approvals to the row once `process.send` has returned, and saves. Every write passes
  `deliver`, so into-turn writes count too. A write that throws records nothing.
- One is saved once: an approval equal in `roundId`, `action` and `text` to a saved one is not added. The same action from
  two rounds is two approvals. A dropped message that its sender writes again therefore adds nothing.
- `/clear` empties the list at the call, not at the id report, since the first message after a clear is written before the
  report. `pendingClear` gains `approvals`, the list from before the clear, and `savedSessionOf` saves that one while the
  clear is pending, as `reportedSent` does for `sent`. A second clear keeps the first one's.

**`restartFacts(rowId)`** answers null for a row chat does not hold, one with no host id or a clear pending, and an
ephemeral row: such a row is never saved, so the feature never runs on it.

| Field | Source |
|---|---|
| `hostSessionId` | `session.hostId` |
| `harness`, `projectDir` | the row's info slot |
| `profileDir` | `session.processProfileDir`, null before the row's first process |
| `title` | `editableTitle` of the row's titles, `''` with none |
| `role`, `isUnattended`, `approvals` | the held row |
| `model` | the value of the control whose `role` is `CONTROL_ROLES.model`; null with none |
| `hosts` | `carried.chainOf(hostSessionId)`, each `from`, then the present id |
| `busy.turn` | `isTurnWorkRunning`. An open gate wait does not count: the gate asks for these facts |
| `busy.subagents`, `busy.background` | below |
| `busy.pendingPrompt` | `session.pending.size > 0` |

- `hosts` comes from the carried record, not from the past ids, so an id an undone swap left unused is not in it.
- `trackBackground` can count the two apart: subagents arrive as `agentSpawned` and `agentFinished`, commands as
  `taskStarted` and `taskFinished`. `backgroundIds` becomes a `Map` from id to `'subagent' | 'task'`. Its size stays the
  number the page shows. An id seen as both counts once, as the kind seen first.

**The carried record**
- The file is `carried-conversations.json` in chat's data folder: `{ swaps: CarriedSwap[], noteSpans: NoteSpan[] }`.
- `start.ts` makes it beside `createOpenSessions` and awaits `load()` in the same `Promise.all` as the saved rows, so no
  row is restored before it is read.
- A missing file is empty. An unreadable one is logged and never overwritten: the lookups work on what this run adds, and
  writes are skipped with a log line. An item that does not parse is left out and counted in one log line; the rest stand.
- `swapDone` and `noteEnded` change memory at once, write after the earlier write has ended, and always resolve: a failed
  write is logged, since the conversation has already moved.
- `swapDone` replaces an item with the same `to`; `noteEnded` one with the same conversation and `from`. So 16 can finish a
  swap again and add nothing twice.
- `chainOf(id)` follows `to` back to `from` and returns the swaps oldest first; an id met twice ends the walk.
  `isCarriedAway(id)` is true when a swap has it as `from`.
- Nothing is pruned: a closed session reads its history from this file. A swap is about 350 bytes and a note span about 100,
  so 50 swaps a day would add about 8 MB a year (an estimate). Lookups go through maps by `to`, `from` and conversation, so
  the size costs only the write.

**Events**: `conversationCarried` and `noteTurnFinished` are declared and nothing emits them yet. Chat's `emit` passes every
event through; the repo has no list of event names to extend.

## Behaviour

GIVEN a row that carried A to B WHEN the app restarts THEN the row opens on B, and its session's `pastSessionIds` is `[A]`

GIVEN a saved row whose `approvals` is not a list WHEN the file loads THEN the row opens with none, one line is logged, and
every other row and field stands

GIVEN a message with an approval, held in the queue WHEN it goes out, is dropped, and its sender writes it again THEN the row
holds that approval once

GIVEN a row with approvals WHEN `/clear` runs and its first new message carries one THEN the row holds only the new one

GIVEN an undone swap that left the unused id X WHEN `restartFacts` is read THEN `hosts` does not hold X

## Tests

`carried-conversations.test.ts`
- `chainOf_Conversation_OldestFirst`: rows for none, one, three in a chain, two swaps from one old conversation, a cycle
- `load_File_Reads`: rows for missing, valid, one bad item among good ones, not JSON
- `swapDone_AfterUnreadableLoad_LeavesTheFile`
- `swapDone_SameNewId_ReplacesTheItem` and `noteEnded_SameStart_ReplacesTheItem`
- `swapDone_WriteFails_ResolvesAndLogs`
- `isCarriedAway_Conversation_OnlyTheOldOne`

`open-sessions.test.ts`
- rows in the first `it.each` for a file with each new field, and for one without
- `load_NewFieldDoesNotParse_DropsTheFieldAlone`: rows for `pastHostSessionIds`, `approvals`, and a queued message's
  `approvals`
- the file's record fixtures gain the two fields

`chat-sessions.test.ts` (its `record` fixture and `setUp` gain the new fields and `carried`)
- `restore_PastIds_ReachSessions`
- `setCarriedHostId_…` is tested through a start with `isCarriedStart` in 15. Here: `clear_IdReported_SavesNoPastIds` and
  `clear_BeforeTheIdReport_SavesTheOldListAndApprovals`
- `approvals_Written_SavedOnce`: rows for an idle send, a queued send, a write into the turn, the same one twice, the same
  action from two rounds, a write that throws
- `approvals_ReturnedToTheBox_NotKept`
- `restartFacts_Row_ReadsEachField`: one full row, compared whole
- `restartFacts_NoFacts_Null`: rows for unknown, no host id, clear pending, ephemeral
- `restartFacts_Busy_CountsApart`: rows for a turn, one subagent, one task, both, a permission card, an open gate wait
  (`turn` false)

`start.test.ts`
- `start_CarriedRecord_LoadedBeforeTheRestore`

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/chat/main/carried-conversations.test.ts src/plugins/chat/main/open-sessions.test.ts src/plugins/chat/main/chat-sessions.test.ts src/plugins/chat/main/start.test.ts` passes
- `npm run lint` passes, except its changelog line

Commit: one commit for the group

## Proof

Commit d1ee3f906 · proof: typecheck clean; all 2943 tests of src/plugins/chat pass; lint owed at the wave's end · concerns: a saved record met by a row already open (restoreRecord with a holder, takeOverSkipped) hands over neither its approvals nor its past ids, and no rule names it; a resume of a row sessions kept passes [] and so empties its past ids until 18 passes the chain; an item of carried-conversations.json that does not parse is gone at the next write; no test covers that a write waits for the earlier one
