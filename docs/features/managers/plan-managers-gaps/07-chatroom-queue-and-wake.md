# 07 — Chatroom owed text and the wake of a resting manager

Status: done
Type: Task
Rung: deep · crosses chatroom delivery and chat's write and turn lifecycle, with async unread checks against owed state
Wave: 2 · Depends on: 05, 08
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/chatroom/main/delivery.ts`
- modify `src/plugins/chatroom/main/start.ts`
- test `src/plugins/chatroom/main/delivery.test.ts`
- test `src/plugins/chatroom/main/start.test.ts` (the two drive actions)
Bookkeeping: `CHANGELOG.md` — the line under `## Unreleased` this document gives below. The main agent writes it when it commits the group, so groups of one wave never clash on the file.

Bookkeeping: remove two follow-ups from `docs/features/followups.md`: "Wake a resting manager on its worker's ask" and
"A line post read before delivery arrives once more". Narrow a third, "Chatroom: wake a restored session that has not
started", instead of removing it: this task wakes only a resting manager on a reporter's post, so the entry's open
scope becomes a restored row that is not a manager (a restored worker or plain session is never woken), and a restored
manager for the user's word or a heads-up. Reword its text to that scope and keep its "chat must expose never started
since the app opened apart from stopped by the user" note.

Consumes:
- `addSendPrefix(read: (row: { rowId: string }) => SendPrefix | null): Disposable` on `ChatMainExports` ← 05
- `interface SendPrefix { text: string; delivered(): void; returned?(): void }` ← 05
- `ChatSessionInfo.userStopped: boolean` ← 05
- `RoomService.isUnread(reader: Participant, room: string, id: number): Promise<boolean>` ← 08
- `RoomService.onRead(listener: (reader: Participant, rooms: readonly string[]) => void): Disposable` ← 08

Produces: `DeliveryDeps` in `src/plugins/chatroom/main/delivery.ts` becomes:
- `room: Pick<RoomService, 'onMessage' | 'unreadAddressed' | 'isUnread' | 'onRead'>`
- `chat: Pick<ChatMainExports, 'profileOf' | 'send' | 'sendIntoTurn' | 'addSendPrefix'>`
- `chatState(rowId): Pick<ChatSessionInfo, 'activity' | 'running' | 'userStopped'> | undefined`
- `onTurnStarted` goes; `reportingLines`, `onTurnFinished`, `onSessionEnded` and `log` stay.
`startDelivery(deps): Disposable` and `deliveredText` keep their signatures.

Decisions:
- The design is `docs/features/chatroom/design.md` § Delivery: the idle wake, posts along a reporting line, Owed text
  and Waking a resting manager. Read it first.
- **Owed state.** Replace `pending` and `PendingWake` with an owed map: row id → `<room>#<id>` → `{ text, room, id }`,
  in the order owed. Drop `tracksUnread` and the `line` flag from held state: `isUnread` checks every owed text the
  same way, an empty-`to` post in the row's thread included. `sendPendingIntoTurn` and its turn-start listener go.
- **Routing in `heard`, per row with a wake**, in this order:
  1. the row is idle with its process running: `send` the wake's text (as now)
  2. a line post and the row's process runs (`working` or `waiting`): `deliverIntoTurn` as now; one the turn does not
     take goes by `send` when the row is idle by then, else is owed
  3. the post wakes a resting manager (below) and the row's `userStopped` is false: `send` the post's
     `deliveredText`. `send` starts the process, and chat puts any other owed text first. When that `send` rejects (a
     missing profile, an attach refusal, a closed row), log it as the idle `send` does and owe the post's entry in the
     owed map, so it leads the manager's next message: a post to a resting manager must not be lost.
  4. otherwise: owe the wake's text
- **Waking a resting manager.** The post is from a main agent whose row reports to this row
  (`lines.reportsTo(senderRow) === rowId`), it addresses this row's main agent, its kind is `question`, `blocker`,
  `handoff` or `result`, and this row's process does not run (`running` false). A `result` is a wake only in this
  case: `wakeFor` returns `{ text: deliveredText(message, ownRoom), line: true }` for it while the row rests, and null
  while it runs (the stop report covers a running manager). A resting worker is never woken: a manager's post to it
  is owed.
- **The reader.** `startDelivery` registers one reader through `chat.addSendPrefix`. For a row with owed texts it
  returns `{ text, delivered, returned }`: `text` joins the owed texts with `\n\n`, oldest first. `delivered` removes
  exactly those entries. `returned` puts back each of them that is not owed now, then runs the same `isUnread` drop as the read listener
  below, since `delivered` removed the entries and a later `onRead` could not drop them: an entry the agent already
  read while the message was out does not return. A row with nothing owed gets null. The reader is synchronous and does
  no unread check: reads keep the owed map current (next).
- **Reads drop owed text.** On `room.onRead(reader, rooms)`, when `reader` is a row's main agent (`agentId` null) with
  owed texts in those rooms, drop each entry for which `isUnread(reader, entry.room, entry.id)` resolves false.
- **Idle turn end.** On `turnFinished` with `how: 'idle'`, take every owed entry of the row out of the map, and `send`
  each text whose `isUnread(main agent, room, id)` resolves true, oldest first. A turn's end with queued messages
  fires no `turnFinished`, because chat writes the next queued message (with the owed text first) and swallows the
  `idle`.
- 07 shares wave 3 with 17, so `oweNotice`, `takeInNotice` and `SendPrefix.noticed` do not exist yet: use none of
  them. 18 adds them to this file.
- `onSessionEnded` drops the row's owed entries. `dispose` clears the map and disposes the prefix registration and the
  `onRead` listener.
- **Drive actions for live checks.** Beside `api.drive?.add('seed', …)` in `src/plugins/chatroom/main/start.ts`, add
  two, so a drive run can play sessions talking through the room (the fake harness calls no app tool):
  - `post`, args `{ from: string; to?: string[]; kind: string; body: string; thread?: string }`: posts through the
    room service as the main agent of row `from` (its session title, `agentId` null), as `chatroom_post` does for
    that row, so delivery, the row mark and the wake run as for a real post. Rejects with the room service's refusal.
    Returns `{ room, id }`.
  - `read`, args `{ row: string }`: reads as that row's main agent, as `chatroom_read` does (the cursor moves and
    `onRead` fires). Returns the messages' ids.
  A test row each in `start.test.ts`: the post lands as the row's agent; the read moves the cursor.
- **Wiring.** `src/plugins/chatroom/main/start.ts` drops `onTurnStarted` from the `startDelivery` call. `chat` and
  `chatState` pass as now: `chatSlot.get(rowId)` already holds `userStopped` once 05 is in.
- Leave `withAnswerCopy` in `src/plugins/forms/main/review.ts` and every forms file untouched: the forms answer copy
  keeps its own wake.
- Update the doc comment above `startDelivery`, the comment above `DeliveryDeps` (which says `onTurnStarted` hears
  chat's `turnStarted`) and the comment on the pending type (which says `tracksUnread` is false), to the rules above,
  and drop the resting-row sentence that says no wake starts a resting process. The Done-when grep then prints
  nothing.

GIVEN a manager's note to its resting worker WHEN it is posted THEN nothing is sent, and the worker's prefix reader
returns the `deliveredText`
GIVEN that owed note WHEN the worker's main agent calls an unread `chatroom_read` THEN the reader returns null and the
next idle turn end sends nothing
GIVEN a worker's question to its resting manager, `userStopped` false WHEN it is posted THEN `send` to the manager
carries the `deliveredText`
GIVEN a worker's question to its resting manager, `userStopped` true WHEN it is posted THEN nothing is sent and the
manager's reader returns the text
GIVEN a worker's result to its manager WHEN the manager rests THEN `send` carries it; WHEN the manager runs, idle or
working THEN nothing is sent and nothing is owed
GIVEN a worker's question to its resting manager WHEN the manager's `send` rejects THEN the post is owed, and the
manager's reader returns its text.
GIVEN an owed text delivered, then read by the agent WHEN the message returns to the box (`returned()`) THEN the
reader returns null.
GIVEN two owed texts WHEN the reader is asked THEN it returns them oldest first joined by a blank line; after
`delivered()` it returns null; after `returned()` it returns them again
GIVEN a busy row owed a wake WHEN its turn ends idle THEN `send` carries each owed text still unread

Tests (in `src/plugins/chatroom/main/delivery.test.ts`):
- Replace the turn-start fake (`turnsStarted`) with a chat fake whose `addSendPrefix` keeps the reader, and add
  `userStopped` to the chat state rows.
- `linePost_ByState: $case`: add an `owed` column (the reader's text after `then`). Change `working, the turn does not
  take it` to owe the post. Replace `resting, then its turn starts` and `resting, empty to in its thread, then its turn
  starts` with `resting worker` and `resting worker, empty to in its thread` (no send, owed). Add `resting manager,
  the worker's question` (send to `rM` now), `resting manager the user stopped, the worker's question` (owed, no
  send), `resting manager, the worker's result` (send), `idle manager, the worker's result` and `working manager, the
  worker's result` (nothing sent, nothing owed). Breaks if a resting worker is woken, a stopped manager is woken, a
  result reaches a running manager, or a held post is lost.
- `wake_BusyThenIdle`: change `keeps a resting row its wake until an idle turn end after it runs again` to `owes a
  resting row its wake, which leads its next message`: the reader returns the wake text, and after `delivered()` the
  idle end sends nothing. Keep the other cases; `sends a busy row its wake once, at its idle turn end` and `sends
  nothing for a message read before the turn ends` now run through the owed map. Breaks if the idle end sends a text
  the next message already carried.
- Replace `linePost_ReadWhilePending: sends nothing at the turn start or the idle end` with
  `owed_ReadBeforeDelivery_Dropped: $given`: rows an addressed post and an empty-`to` post in the row's thread; after
  the row's unread read, the reader returns null and the idle end sends nothing. Breaks if a read post arrives once
  more (the closed follow-up).
- New `linePost_RestingManagerSendRejects_Owed`: a worker's question, the manager's `send` rejects; the reader
  returns the text. Breaks if the one wake that starts a process loses the post when the start fails.
- New `owed_DeliveredReadReturned_Dropped`: deliver, then the agent reads (`isUnread` resolves false), then
  `returned()`, then asked → null. Breaks if a returned text the agent already read arrives again.
- New `owed_PrefixLifecycle: $given`: rows two owed texts (joined oldest first), `delivered` then asked (null),
  `returned` then asked (both again), the session ended (null), disposed (the registration's `dispose` ran). Breaks if
  a delivered text repeats, a returned text is lost, or the reader outlives the session.

CHANGELOG:
- `## Unreleased` › `### Changed`: `A worker's chatroom question, blocker, handoff or result now starts its resting
  manager, unless the user stopped it; a chatroom post or wake held for a busy or resting session now opens that
  session's next message.`
- `## Unreleased` › `### Fixed`: `A chatroom post a session read before it was delivered no longer arrives once more.`

Done when: `npm run typecheck` passes; `grep -n 'onTurnStarted\|sendPendingIntoTurn\|tracksUnread' src/plugins/chatroom/main/delivery.ts`
prints nothing; the test gate runs the tests above.
Commit: one commit for the group.

## Proof

Commit 527f443b · proof: diff read: owed map via addSendPrefix, isUnread/onRead, startResting, drive post/read; wave 2 typecheck clean · concerns: AGENTS.md chatroom entry names only the seed drive action; startResting owes on a rejected send after the row ended; start.test chat fake needed addSendPrefix
