# 08 — Chatroom row mark for unread asks

Status: done
Type: Task
Rung: hard · adds room-service reads and an event that 07 consumes, and a field to the `chatroom.rooms` view
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/chatroom/contract.ts`
- modify `src/plugins/chatroom/main/room-service.ts`
- modify `src/plugins/chatroom/main/room-views.ts`
- modify `src/plugins/chatroom/main/start.ts`
- modify `src/plugins/chatroom/page/chatroom-state.ts`
- test `src/plugins/chatroom/main/room-service.test.ts`
- test `src/plugins/chatroom/main/start.test.ts`
- test `src/plugins/chatroom/page/chatroom-state.test.ts`
Bookkeeping: `CHANGELOG.md` — the line under `## Unreleased` this document gives below. The main agent writes it when it commits the group, so groups of one wave never clash on the file.

Bookkeeping: remove the follow-up "A row mark for a waiting chatroom message" from `docs/features/followups.md`.

Consumes: `sessions.setActivity` through the chatroom page's `setActivities` (in the tree); `RowActivity` from
`src/plugins/sessions/contract.ts`.

Produces:
- `export interface RowAsks { readonly rowId: string; readonly count: number }` in `src/plugins/chatroom/contract.ts`
- `RoomView.rowAsks: readonly RowAsks[]` in `src/plugins/chatroom/contract.ts`
- on `RoomService` in `src/plugins/chatroom/main/room-service.ts`:
  - `unreadAsks(room: string): Promise<RowAsks[]>`
  - `isUnread(reader: Participant, room: string, id: number): Promise<boolean>`
  - `onRead(listener: (reader: Participant, rooms: readonly string[]) => void): Disposable`
- `RoomViewInput.rowAsks: readonly RowAsks[]` in `src/plugins/chatroom/main/room-views.ts`
- `export const CHATROOM_ACTIVITY_RANK = 28` and `export function chatroomActivity(count: number): RowActivity` in
  `src/plugins/chatroom/page/chatroom-state.ts`

Decisions:
- The design is `docs/features/chatroom/design.md` § The user in the room (the `chatroom <n>` mark).
- **`unreadAsks(room)`.** One item per session main agent (a participant of kind `agent` with `agentId` null) that a
  `question`, `blocker` or `handoff` in `room` names in `to`. `count` is the number of those posts that
  `unreadAddressed(that participant, room)` would return: above the agent's cursor in `room`, not from the agent
  itself, in the reader's view. Leave out items whose count is 0. Order by `rowId`. It moves no cursor. Use the same
  `readerView` and `addressedOf` helpers `unreadAddressed` uses, so the two cannot drift.
- **`isUnread(reader, room, id)`.** True when `id` is above `reader`'s agent cursor in `room` (no cursor counts as 0).
  It reads no message. 07 uses it to drop owed posts.
- **`onRead`.** Fires after an unread read (`read` with `query.kind === 'unread'`) that moved the reader's cursor in at
  least one room, once per read, with the reader and the names of the rooms whose cursor moved. A thread or id read
  fires nothing. A listener that throws is logged as `read listener threw: <error>` and stops no read. Disposing the
  handle removes the listener.
- **The view.** `writeRoomView` in `src/plugins/chatroom/main/start.ts` reads `source.unreadAsks(roomName)` beside the
  other reads (a demo room's service answers for its room) and passes it to `buildRoomView`, which copies it to
  `rowAsks`. Each room's view holds the counts of its own messages: a post to a row in another project's room counts
  in that room's view, and the page sums.
- **Rewrite on read.** `start.ts` hears `room.onRead` and calls `rewriteRoom` for each room it names. A new post
  already rewrites its room through `room.onMessage`.
- **The page mark.** `rowActivities(rooms, rowIds)` returns, per row: `ASKS_YOU_ACTIVITY` when `userAsks` holds a
  post from the row (as now); else `chatroomActivity(n)` when `n`, the sum of the row's `count` over every room's
  `rowAsks`, is above 0; else null. One source id holds one activity, so `asks you` (35) shows when both apply.
- **Pinned values.** `chatroomActivity(n)` returns `{ word: 'chatroom ' + n, tone: 'warning', rank: 28, emphasis:
  'raised' }`, `n` as a decimal number (`chatroom 3`). Its comment names the ranks it sits between: over `working`
  (20) and `at manager` (25), under `error` (30) and `asks you` (35).
- Every row gets the mark, a manager's or not. A row with no profile (a terminal row) gets it too.

GIVEN a worker's question addressed to manager row M in room A WHEN the view of A is written THEN its `rowAsks` holds
`{ rowId: 'M', count: 1 }`
GIVEN that question WHEN M's main agent calls `chatroom_read` THEN the view of A is written again with no item for M
GIVEN 2 unread asks to M in room A and 1 in room B, and no `userAsks` from M WHEN `rowActivities` runs THEN M's
activity is `{ word: 'chatroom 3', tone: 'warning', rank: 28, emphasis: 'raised' }`
GIVEN M also asks the user a question WHEN `rowActivities` runs THEN M's activity is `asks you`

Tests:
- `room-service.test.ts`, new `unreadAsks_CountsUnreadAsksPerMainAgent: $given`: rows a question, a blocker and a
  handoff to M (3), a note, an answer and a result to M (no item), the same posts after M's unread read (no item),
  a post from M to itself left out, two agents addressed in one post (one item each), a question in another room (not
  counted in this room). Breaks if a non-waking kind counts, a read does not clear, or the count spans rooms.
- `room-service.test.ts`, new `onRead_FiresOnlyWhenACursorMoved: $given`: rows an unread read over new posts (fires
  once, with the room), a second unread read (no fire), a thread read (no fire), an id read (no fire), an unread read
  that moves cursors in two rooms (fires once, both rooms), a throwing listener (logged; the read still returns).
  Breaks if a read with nothing new rewrites views, or a cross-room read misses a room.
- `room-service.test.ts`, new `isUnread_AgainstTheAgentCursor: $given`: rows no cursor (true), id above the cursor
  (true), id at the cursor (false), another reader's cursor moved (true). Breaks if the check reads another reader's
  cursor or is off by one at the cursor.
- `start.test.ts` (chatroom main), new `roomView_RowAsksClearOnRead`: a worker's question to its manager shows in the
  room's view, and the manager's `chatroom_read` call writes the view again without it. Breaks if the read does not
  rewrite the view.
- `chatroom-state.test.ts`, add rows to `rowActivities_$name`: unread asks in one room (`chatroom 2`), counts summed
  over two rooms (`chatroom 3`), asks you and unread asks together (`asks you`), no asks (null). Breaks if the page
  shows one room's count, or the mark beats `asks you`.

CHANGELOG (`## Unreleased` › `### Added`): `A session row shows "chatroom <n>" while its agent has unread chatroom
questions, blockers or handoffs addressed to it, and clears once the agent reads them.`

Done when: `npm run typecheck` passes; the test gate runs the tests above.
Commit: one commit for the group.

## Proof

Commit a2b1fc63 · proof: diff read: Produces present; wave 1 typecheck passed · concerns: roomView_RowAsksClearOnRead may hit a delivery send; onRead test asserts the log empty
