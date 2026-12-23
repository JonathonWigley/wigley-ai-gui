# 17 — The own-restart plugin

Status: done
Type: Task
Rung: deep · one run per row across async script calls and two chat calls, with timers, clears, stops, quits and app starts
Wave: 6 · Depends on: 02, 04, 05, 06, 07, 08, 09, 14, 15
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/own-restart/main/start.ts` · `src/plugins/own-restart/main/row-runs.ts` · `src/plugins/own-restart/main/start-tokens.ts` · `src/plugins/auto-compact/contract.ts`
- modify `src/plugins/own-restart/manifest.ts` · `src/plugins/main.ts` · `src/plugins/auto-compact/main/start.ts` · `docs/features/auto-compact/design.md` · `CHANGELOG.md`
- test `src/plugins/own-restart/main/start.test.ts` (create) · `src/plugins/own-restart/main/row-runs.test.ts` (create) · `src/plugins/own-restart/main/start-tokens.test.ts` (create) · `src/plugins/auto-compact/main/start.test.ts`

Trees: wigley-ai-gui@main

Consumes:
- `Files.writePrivate`, `ProcessRunOptions.input`, through `createCarryOver` ← 02
- `LatestUsage`, `withAgentEvent` in `src/shared/latest-usage.ts` ← 04
- `AgentHarness.restartPlan` and `transcriptPath` ← 05
- `addSendGate(gate, { first: true })`, `addRestartGate`, `WaitVerdict`, `WaitOutcome` ← 06
- `FormsMainExports.formsOf` ← 07
- `restartFacts`, the `ConversationCarried` type ← 08
- `writeNote`, `NoteOutcome` ← 09
- `createCarryOver`, `CarryOver`, `Verdict`, `decideFacts` with `DecideInput`, `liveFacts` with `LiveInput`, `carryRoleOf`,
  `loadNoteStates`, `NoteStates`, `ownRestartManifest` ← 14
- `swapConversation`, `CarriedStart`, `SwapOutcome`, and the emitted `conversationCarried` ← 15

Produces:

```ts
// src/plugins/auto-compact/contract.ts
export const autoCompactMinTokensSlot: SlotKey<number, 'main', 'auto-compact'>   // id 'auto-compact.minTokens', kind 'value'

// src/plugins/own-restart/main/start.ts
export const ownRestartMainPart: MainPart<typeof ownRestartManifest>

// main/row-runs.ts: the rules below, over injected deps
export interface RowRuns {
  rest(rowId: string): void;
  sendGate(input: SendGateInput): WaitVerdict | null;
  restartGate(row: { rowId: string; hostSessionId: string }): WaitVerdict | null;
  turnStarted(rowId: string): void;
  turnLost(rowId: string): void;
  compacted(rowId: string): void;
  processEnded(rowId: string): void;
  gone(rowId: string): void;                                  // closed or cleared
  carried(rowId: string, toHostSessionId: string): void;
  stop(): void;
}
export function createRowRuns(deps: RowRunsDeps): RowRuns

// main/start-tokens.ts, saved as start-tokens.json: row id → { hostSessionId, tokens }
export interface StartTokens { of(rowId: string, hostSessionId: string): number | null;
  save(rowId: string, hostSessionId: string, tokens: number): void; drop(rowId: string): void }
export function loadStartTokens(data: Files, log: PluginLog): Promise<StartTokens>
```

`RowRunsDeps` takes the `CarryOver`, chat's `writeNote`, `swapConversation` and `compact`, the promise of the `NoteStates`, the
clock, the timers, the log, a function that says whether a row is covered, and functions that gather one row's `DecideInput`
and `LiveInput`. `start.ts` makes the `CarryOver` over one `processes` value, which 19 wraps.

## Decisions

**The order in `start`.** Both gates and every event listener are added in the synchronous part of `start`, before any await. Chat
restores its rows only after all main parts have started, so a recovered message meets the gate, and a recovered swap's
`conversationCarried` is heard. `loadNoteStates` and `loadStartTokens` begin there too, and nothing in `start` awaits them: a
gate's `run`, a rest and each handler that changes them await the load, in the order they came.

**Which rows**
- A row is covered when `api.settings().on` is true, `carryOver.isMissing()` is false, `chat.restartFacts(rowId)` is not null, and
  `restartPlan(facts.model)` of the row's harness is there and not null. All are read at each trigger. No code tests a harness id.
- For any other row both gates answer null, and a rest and a timer do nothing. So with the switch off no script runs and no
  message waits. The usage fold and the drop of a note still run, so a switch turned on later reads true facts.
- A run that began before the switch went off goes on to its end.

**The facts** are gathered again for each script call.
- Usage: `withAgentEvent` folds `chat.agentEvent`, replays included, as auto-compact does.
- `coldSendTokens`: the value of `autoCompactMinTokensSlot`. 0 or no value sends `Number.MAX_SAFE_INTEGER`.
- `startTokens`: the `contextTokens` of the main agent's first `usage` above 0 in a conversation whose start this app saw:
  after `chat.contextReset` with `isNewConversation: true`, or under `toHostSessionId` of a `conversationCarried`. A usage under the
  id the row had before the reset is not it. After a recovery the event can come later than that first usage, so the plugin
  keeps the first one it heard per conversation id, and reads it when the event comes. A resumed row's first usage is its
  whole context: with no start seen, `startTokens` is null. The value is saved, since else an app start would lose it.
- `managersStateSlot` with no value reads as `EMPTY_MANAGERS_STATE`; keyed slots with no value read as empty.
- A gather that throws is logged and counts as that script's failure.

**The triggers**

| Trigger | What starts it |
|---|---|
| rest | `chat.turnFinished` with `how: 'idle'`, then `timers.set(run, 0)`: workflow folds the turn's end a microtask after chat's idle |
| the timer | the last verdict's `checkAt`; it runs a rest |
| send | the gate added with `{ first: true }` |
| `/restart` | the gate of `addRestartGate` |

- At rest, a row whose `chatQueuedSlot` holds a message is left alone: that message starts the next turn. The slot is read
  before `decide` and again after it.
- One timer per row, at least 1,000 ms ahead, so a `checkAt` that is past cannot loop. Each verdict, `turnStarted`, a gate's run,
  `processEnded` and `gone` clear it. An app start sets none: the next turn or send asks.
- For a covered row both gates answer `wait` at once and do the rest inside `run`.

**One run per row**
- A gate's run takes the place of a rest's. A rest is ignored while a gate's run is open. After each await, a run that is no
  longer the row's newest stops: it starts no note, no swap and no compaction, and a gate answers `send`.
- Chat asks no gate while a rest's note turn runs. It asks right after `writeNote` resolves, maybe before the rest's run has gone
  on. So a gate's `run` first awaits the settling of that note (its count or its drop), and a run settles its own note even
  when it is no longer the newest.
- `turnStarted`, `processEnded` and `gone` also end the newest run, but not while its `writeNote` or `swapConversation` is
  open: chat settles those, and a swap itself ends a process and starts a turn. So a message the user pushed through during
  `decide` gets no note turn after it.

**The gate's run**
1. A note is ready for this conversation. A message that starts with `/` after leading blanks answers `next`: no swap is
   tried, and today's path takes it. A plain message, and `/restart`, go to step 4 with the reason saved with the note,
   and ask no `decide`.
2. `decide`, with `text` `slash` or `plain` on a send and null on `/restart`.

   | Verdict | Answer |
   |---|---|
   | null (the script failed) | `next`: auto-compact's gate decides |
   | `none` | `send`: final, no other gate is asked |
   | `compact` | the failure count goes to 0; `{ action: 'compact', reason }` |
   | `note` | step 3; for a slash message `next`, with no note turn, since a slash message is never swapped |
3. The note, below. Any outcome but `saved` answers `send`.
4. `swapConversation(rowId, { build, reason, beforeTokens, goOnText })`. `build` gathers the live facts, asks
   `carryOver.build`, and passes on its `text`, `path` and `approvals`. `beforeTokens` is the usage's context, or null.

   | Outcome | The note | Answer |
   |---|---|---|
   | `swapped` | dropped, count 0 | `taken` |
   | `undone` | dropped, one failure counted | `taken` |
   | `refused`, and `build` answered null | dropped, one failure counted | `send` |
   | `refused` for another reason | kept; the turn that follows drops it | `send` |
   | `stopped` | dropped, no failure counted | `send` |

- An undo counts as a failure, so a new process that never starts ends in a compaction, and not in a note and a failed swap at
  each rest.
- A `/restart` with a slash message at the front of the queue is left to chat, which answers `refused` before it calls `build`:
  the restart gate does not see the queue's text.
- A swap's `reason` is the verdict's own: the line shows the sizes. A compaction's gets the size, as auto-compact's do:
  `<reason> · <formatTokens(contextTokens)>`.
- `goOnText` is one constant: `Go on with the work from where the text above ends.`

**A rest's run**: null does nothing. `none` sets the timer when there is a `checkAt`. `note` writes the note and stops there: no
swap at rest. `compact` calls `chat.compact(rowId, reason)`: true sets the count to 0, false changes nothing and the next rest
asks again.

**The note**
- `notePrompt(carryRoleOf(rowId, managers))`; null counts one failure and starts no turn.
- `writeNote(rowId, { prompt, save })`. `save` gathers the live facts and asks `checkNote`. On true it stores
  `{ hostSessionId, isReady: true, reason, failures }` with `NoteStates.save` before it answers true, since chat asks the gates
  again right after.

| Outcome | What follows |
|---|---|
| `saved` | the note is ready |
| `failed` | dropped, one failure counted |
| `stopped` | dropped, one that `save` had stored included; no failure counted |
| `busy` | nothing changes; the next trigger asks again |

**What drops a ready note**: `turnStarted` in the old conversation (a slash command's and a compaction's turn too), `turnLost`,
a live `chat.agentEvent` of type `compactionEnded` with outcome `done`, `sessionCleared`, `sessionClosed`, `conversationCarried`. A `turnStarted` while the row's own
`swapConversation` is open drops nothing: the outcome settles the note. `conversationCarried` can come twice, so it drops only a
state that is not of `toHostSessionId`. A dropped note keeps its failure count, saved with `isReady` false; with a count of 0
the state is removed.

**The failure count** goes to 0 at a `compact` verdict that was acted on, a finished compaction, a swap and a clear.

**A stop or a quit.** The part's `dispose` calls `stop()` first. The host stops this part before chat, so chat's `stopped` for an
open note or swap comes after it. From `stop()` on nothing is counted, dropped, stored or started: a ready note stays on disk
through a quit in the middle of a swap, as the design's recovery table needs. A script that ran is killed by the host. A
gate's `run` answers `next`, `save` false and `build` null.

**auto-compact**: `start.ts` publishes `autoCompactMinTokensSlot` from its setting at start and sets it in `onSettingsChanged`.
Its gates do not change. Its design doc's `minTokens` rule gains one sentence: the value is published for own-restart, where
0 turns the restart at a cold send off.

**The lists**
- `ownRestartMainPart` follows `autoCompactMainPart` in `src/plugins/main.ts`. `manifest.ts` adds `auto-compact` to `reads.main`.
- There is no page part and no entry in `src/plugins/page.ts`: the plugin draws nothing, and 19 gives it a `demoSkip`.
- `CHANGELOG.md`: 01's line under `## Unreleased` is completed, not doubled. It names the `own-restart.on` setting, off by default,
  and says that the restart needs the `carry-over` program.

**Known limit**: a turn that ran while the app was closed, and that chat only replays without a `turnLost`, does not drop a ready
note. `build` reads the transcript, so the script has that turn's messages.

## Behaviour

GIVEN a covered row at rest WHEN `decide` answers `note` and the note is saved THEN no swap runs, and the next plain message
swaps with no `decide`

GIVEN a ready note WHEN a slash message is sent THEN the later gates are asked, no swap is tried, and its turn drops the note

GIVEN `decide` running for a rest WHEN a message is sent THEN at most one note turn starts, and it is the gate's

GIVEN failed notes WHEN `decide` answers `compact` at a send THEN the message is held behind the compaction, and the next facts
hold `noteFailures` 0

GIVEN a saved ready note WHEN the app starts and a recovered message meets the gate before the file is read THEN it waits for the
file, then swaps

GIVEN no `carry-over` on the machine WHEN messages are sent THEN the first goes on to auto-compact's gate, and later ones meet a
null from this gate

## Tests

All use a fake `CarryOver` and a fake chat export that records its calls; a held script is a promise the test resolves.

`row-runs.test.ts`
- `gates_UncoveredRow_Null`: and no `CarryOver` call
- `sendGate_Verdict_Answers`: rows for null, `none`, `compact`, `note` with each `NoteOutcome`, `note` for a slash message
- `restartGate_Verdict_Answers`: the same but the slash row; `text` is null
- `swap_Outcome_SettlesTheNote`: a row per line of the swap table: answer, readiness, count
- `readyNote_Message_SwapsOrPasses`: rows for plain, slash, slash after blanks, `/restart`; `decide` is never called, and
  `swapConversation` not for slash
- `rest_Verdict_Acts`: rows for `none` with and without `checkAt`, `note`, `compact` taken and refused, null
- `rest_QueuedMessage_NothingStarts`: rows for queued before `decide` and during it
- `timer_CheckAt_AsksOnce`: rows for a later time, a past time (1,000 ms), and one cleared by a turn, a send, a clear, a process's end
- `run_Overtaken_StartsNothing`: rows for a send during a rest's `decide` and its `notePrompt`, a turn during a gate's `decide`, a
  rest during a gate's run
- `gate_RightAfterAFailedRestNote_ReadsTheCount`: the gate is asked in the tick `writeNote` resolves
- `save_StoresBeforeItAnswers`: a refused note stores nothing
- `note_Dropped`: a row for each event above, a turn start inside the swap, and a second `carried` for the same id
- `failures_Count`: a row for each thing that adds one, that adds none, and that sets it to 0
- `stop_WhileRunning_ChangesNothing`: rows for `decide`, `notePrompt`, `checkNote`, `build`, and an open swap that then answers
  `stopped`: the ready note is still saved

`start.test.ts`, on `startMainPart`
- `start_GatesAndListeners_AddedBeforeAnyAwait`: checked in the tick `start` was called
- `start_SavedNote_FirstMessageWaitsForTheFile`
- `gather_DecideFacts_FromItsSources`: one row compared whole; the workflow step is the one folded after the idle
- `covered_Row`: rows for the switch off, a missing program, no facts, no `restartPlan` member, a null plan
- `coldSendTokens_Slot_Reads`: rows for 150000, 0, none
- `startTokens_FirstUsage_Kept`: rows for a new conversation, a zero first, a resumed row (null), a swap, a usage before its
  `conversationCarried`, a late usage of the old conversation after a clear
- `switch_ReadLive`: turned on with no app restart, the next trigger asks

`start-tokens.test.ts`: `load_File_Reads`: a saved value, another conversation (null), a missing file, one bad item, not JSON

`src/plugins/auto-compact/main/start.test.ts`: `minTokensSlot_FollowsTheSetting`

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/own-restart src/plugins/auto-compact` passes
- `npm run lint` passes, its changelog line included

Commit: one commit for the group

## Proof

Commit 8ce3511ef · proof: own-restart tests pass, 189 of them again after the contract amend (431014c6a); typecheck and lint pass · concerns: start-tokens repeats the load and write shape of note-state; NoteStates.drop writes even with no state; a turn started and finished during build is not seen; auto-compact turned off leaves its last threshold in the slot until restart; ephemeral rows can get a start-tokens entry; latest keeps closed conversations' usage; an undone after gone answers taken; flush in start.test.ts is a real setTimeout(0)
