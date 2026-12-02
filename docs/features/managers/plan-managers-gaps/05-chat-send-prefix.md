# 05 — Chat send prefix and the user-stopped flag

Status: done
Type: Task
Rung: deep · crosses chat's write, queue, return and turn lifecycle, and adds the seam 06 and 07 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/chat/contract.ts`
- modify `src/plugins/chat/main/chat-sessions.ts`
- modify `src/plugins/chat/main/start.ts`
- modify every other literal of `ChatSessionInfo` the compile names (`src/plugins/demo/page/start.ts`,
  `src/plugins/unity-pool/page/start.ts`, test fixtures)
- test `src/plugins/chat/main/chat-sessions.test.ts`

Consumes: nothing from another task. 05 uses no turn number. 01 also edits `chat-sessions.ts`, `contract.ts` and chat
`start.ts`, and 01 starts from this task's committed code in those files.

Produces:
- `export interface SendPrefix { text: string; delivered(): void; returned?(): void }` in
  `src/plugins/chat/contract.ts`
- `addSendPrefix(read: (row: { rowId: string }) => SendPrefix | null): Disposable` on `ChatMainExports` in
  `src/plugins/chat/contract.ts`, the same member on the `createChatSessions` result in
  `src/plugins/chat/main/chat-sessions.ts`, and the export wrapped by `consumer.track` in
  `src/plugins/chat/main/start.ts` (the pattern of `addRowInstructions` and `addSendGate` there)
- `userStopped: boolean` on `ChatSessionInfo` in `src/plugins/chat/contract.ts`

Decisions:
- The design is `docs/features/agent-chat/design.md` § Message lifecycle › Send prefix, and the `userStopped`
  sentence under § Saved sessions. Read both first.
- Readers live in a registration set, as `addRowInstructions` readers do. Disposing the handle removes only that
  registration.
- **Where chat reads the prefix.** Only at the two writes that start a turn: the final `deliverWritten` in
  `writeAtIdle`, and the `deliverWritten` in `writeNextQueued` (a queued message at `idle`, a held row's release, the
  saved queue at start, and the queue path inside `writeAtIdle`). `deliver` itself reads no prefix, because
  `writeRowNow` (send now, `sendIntoTurn`) and `startNew`'s first message also call it. Send gates are asked before
  the prefix is read and see the message without it.
- **The written text.** Ask every reader in registration order with `{ rowId }`. Keep the non-null results. When none
  is left, write the message unchanged. Else join the texts with `\n\n`, and write:
  - for a message whose text `readAgentFrame` reads (a `chat.sendTo` message): the frame line, `\n`, the joined texts,
    `\n\n`, then the frame's body
  - for any other message: the joined texts, `\n\n`, then the message's text
  - when the text after the prefix is empty (a message of images only), the joined texts alone
  Images go through unchanged.
- **Slash text.** A message whose text, trimmed at its start, starts with `/` asks no reader. The owners keep what they
  owe for the next write.
- **delivered and returned.** Call each kept prefix's `delivered()` after `process.send` returns. When the write
  throws, call no `delivered()`. Keep the unprefixed message, and the kept prefixes' `returned` callbacks, with the
  written message's record (`WrittenMessage` in `writtenMessages`, or a field beside it). Every return of that message
  to the box — `returnAllHeld`, `returnDropped` — puts the unprefixed message in the box and calls each `returned()`.
  A drop with no record (one a re-attach's replay finds) returns the message as the harness gives it.
- **Title.** The first-message title candidate comes from the unprefixed text (`firstMessageTitleToSet` and
  `titleCandidates` read the message without the prefix).
- **Errors.** A reader that throws counts as null. A reader, `delivered` or `returned` that throws is logged with
  `send prefix <reader|delivered|returned> threw: <error>` and stops nothing else.
- **Fallback at a turn with no write.** Keep a per-row flag: set at each `deliver`, cleared when the row's shown
  activity goes to `idle`. In `updateActivity`, at a `turnStarted` outside a replay, when the flag is clear and
  `info.compaction` is null and `isOnlyAppCompaction` is false: ask the readers as above, and when any text is kept,
  write the joined texts by the same path `sendIntoTurn` takes. Call each `delivered()` only when it resolves true;
  on false or a rejection call nothing (the texts stay owed). Never fall back to `send`. While this write is
  unsettled, the two turn-starting writes ask no reader for that row.
- **userStopped.** Set it to true in the process's `ended` handler when `isStopRequested` is true (the same place that
  adds `STOPPED_TEXT`). Set it to false in `beginProcess`. A new row and a restored row start with false. It is not
  saved: leave the saved record's shape unchanged.

GIVEN a reader that returns `{ text: 'NOTE' }` for row R WHEN the user sends `hi` to idle row R THEN the agent gets
`NOTE\n\nhi`, `delivered()` runs once, and the row's first-message title is `hi`
GIVEN two readers that return `A` and `B` WHEN a queued message `q` is written at `idle` THEN the agent gets
`A\n\nB\n\nq`
GIVEN a reader with text WHEN a `chat.sendTo` message is sent to idle row R THEN its first line is the frame line and
the text after it is `NOTE\n\n<body>`
GIVEN a reader with text WHEN `/compact` is sent THEN the agent gets `/compact` and `delivered()` does not run
GIVEN a reader with text WHEN a message is sent by `sendIntoTurn` or send now THEN the reader is not asked
GIVEN a prefixed message written WHEN the harness drops it, or the process exits before it is taken in THEN the box
gets the unprefixed message and `returned()` runs once
GIVEN a reader with text and no write since idle WHEN the harness reports a turn running (Claude's own turn) THEN the
text goes by `sendIntoTurn`, and `delivered()` runs only when that resolves true
GIVEN a reader with text WHEN an app compaction raises `turnStarted` THEN the reader is not asked
GIVEN `stopAll` WHEN the row's process exits THEN `chat.session` holds `userStopped: true`; GIVEN that row WHEN its
next process starts THEN `userStopped` is false; GIVEN a crash exit THEN `userStopped` stays false

Tests (in `src/plugins/chat/main/chat-sessions.test.ts`, a new `describe('createChatSessions send prefix')`):
- `sendPrefix_TurnStartingWrites_LeadTheMessage: $given` — one table over the writes: idle send, queued message at
  idle, held row released after a compaction, `chat.sendTo` frame, two readers in order, an image-only message, slash
  text (unchanged, `delivered` not called), send now and `sendIntoTurn` (reader not asked), launch first message
  (reader not asked). Each row asserts the exact text written and the `delivered` call count. Breaks if a write that
  starts a turn skips the readers, a mid-turn write takes a prefix, the frame line moves, or slash text is prefixed.
- `sendPrefix_WriteThrows_NothingDelivered` — the process `send` throws; `delivered` is not called and the reader is
  asked again at the next write. Breaks if `delivered` runs before the write succeeds.
- `sendPrefix_Returned_UnprefixedInTheBoxAndOwedAgain: $path` — rows: harness drop, process exit before the entry
  arrives, clear before the entry arrives. Asserts `chat.returned` holds the unprefixed text and `returned` ran once.
  Breaks if a return keeps the prefix or forgets the owner.
- `sendPrefix_Title_FromTheUnprefixedText` — the row's first-message title is the user's text. Breaks if the title
  reads the written text.
- `sendPrefix_TurnWithNoWrite: $given` — rows: Claude's own turn (sent by `sendIntoTurn`, `delivered` on true only;
  the readers not asked again while it is unsettled), the same turn when `sendIntoTurn` resolves false (no `send`,
  `delivered` not called), an app compaction's `turnStarted` (reader not asked), a turn started by a write (reader
  asked once, at the write). Breaks if the fallback wakes the row by `send`, runs at a compaction, or doubles a text.
- `sendPrefix_ReaderThrows_LoggedAndOthersStillWrite` — one throwing reader, one with text. Breaks if a throw drops
  the message or the other text.
- Add rows to the existing `stopAll` describe (`createChatSessions stopAll`): `userStopped` after `stopAll` then exit
  (true), after the next start (false), after a crash exit (false), on a restored row (false). Breaks if a crash or a
  restore reads as the user's stop.

Done when: `npm run typecheck` passes; the test gate runs the tests above.
Commit: one commit for the group. No CHANGELOG line: the seam alone changes nothing the user sees; 06 and 07 add the
lines.

## Proof

Commit a7bd0ff3 · proof: diff read: Produces present; wave 1 typecheck passed · concerns: demo/unity-pool page literals named by the task do not exist, chat-preview.ts got the field; fallback via sendIntoTurn can make owed text a title candidate on an untitled row; test rows assume fake compact() idles and a stopAll kill emits ended
