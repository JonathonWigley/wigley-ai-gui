# 18 — Manager notifications: senders fill the notice, manager rows hide it, managers keeps the list

Status: done
Type: Task
Rung: deep · crosses chatroom delivery, chat's notice events and managers' saved state, with async owed text
Wave: 4 · Depends on: 03, 07, 17, 14 (both list `src/plugins/managers/main/start.ts`)
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/managers/contract.ts`
- create `src/plugins/managers/main/notifications.ts`
- modify `src/plugins/managers/main/managers-store.ts`
- modify `src/plugins/managers/main/start.ts`
- modify `src/plugins/managers/main/stop-reports.ts`
- modify `src/plugins/managers/main/send-into-turn-or-send.ts`
- modify `src/plugins/managers/manifest.ts` (the comment: the notifications slot, and `chat`'s notice events and hiding)
- modify `src/plugins/chatroom/main/delivery.ts`
- modify `src/plugins/chatroom/main/start.ts` (only if the `chat` value it passes needs a wider type)
- modify `src/plugins/forms/main/review.ts` (the hand-off and the answer copy)
- modify `src/plugins/chat/main/start.ts` (the `chat.sendTo` command)
- test `src/plugins/managers/main/notifications.test.ts`
- test `src/plugins/managers/main/managers-store.test.ts`
- test `src/plugins/managers/main/start.test.ts`
- test `src/plugins/managers/main/stop-reports.test.ts`
- test `src/plugins/chatroom/main/delivery.test.ts`
- test `src/plugins/forms/main/review.test.ts`
- test `src/plugins/chat/main/start.test.ts`
Bookkeeping: `CHANGELOG.md` — the line under `## Unreleased` this document gives below. The main agent writes it when it commits the group, so groups of one wave never clash on the file.

Consumes:
- ← 17, in `src/contracts/agent.ts`: `NoticeKind`, `MessageNotice { id; from; kind; summary }`,
  `UserMessage.notice?: MessageNotice`
- ← 17, in `src/plugins/chat/contract.ts`: `NoticedText { notice; text }` and `SendPrefix.noticed?`,
  `addNoticeHiding(read): NoticeHidingHandle`,
  `oweNotice(sessionId, notice)`, `takeInNotice(sessionId, noticeId)`, and the events
  `noticeSent { sessionId; notice }` and `noticeTakenIn { sessionId; noticeId }`
- ← 07: the owed map in `delivery.ts` (`{ text, room, id }` per entry), its prefix reader, and its read drop
- ← 03: `handOff` in `src/plugins/forms/main/review.ts` sends by `chat.sendForReview`

Produces:
- In `src/plugins/managers/contract.ts`:
  - `export interface ManagerNotification { id: string; at: number; from: string; kind: NoticeKind; summary: string;
    takenIn: boolean }`
  - `export const managersNotificationsSlot: KeyedSlotKey<readonly ManagerNotification[], 'main', 'managers'>`, id
    `managers.notifications`, keyed by manager row id, newest first
- In `src/plugins/managers/main/notifications.ts`:
  - `export const MANAGER_NOTIFICATIONS_KEPT = 50`
  - `export function withNotice(list: readonly ManagerNotification[], notice: MessageNotice, at: number):
    ManagerNotification[]` — the notice first, `takenIn: false`, cut to the newest 50
  - `export function withTakenIn(list: readonly ManagerNotification[], noticeId: string): readonly
    ManagerNotification[]` — the newest item with that id and `takenIn` false set true; the same list when none
- `ManagersStore` in `managers-store.ts`:
  - `export type ManagerNotifications = Record<string, readonly ManagerNotification[]>`
  - `load(): Promise<{ state: ManagersState; notifications: ManagerNotifications }>`
  - `save(file: { state: ManagersState; notifications: ManagerNotifications }): Promise<void>`
- `sendIntoTurnOrSend(chat, rowId, text, notSent, notice?: MessageNotice)`: both calls carry the notice
- `StopReportsDeps.now(): number`
- `DeliveryDeps.chat` widens to `Pick<ChatMainExports, 'profileOf' | 'send' | 'sendIntoTurn' | 'addSendPrefix' |
  'oweNotice' | 'takeInNotice'>`

Decisions:
- The design is `docs/features/managers/design.md` § The manager's chat and notifications and § Worker stop reports,
  `docs/features/chatroom/design.md` § Delivery › Notices, and `docs/features/agent-chat/design.md` § Notices. Read
  them first.
- **The seam.** Managers knows notices, not the chatroom: it imports nothing from `src/plugins/chatroom/`. The
  senders (the chatroom, the stop reports, forms and `chat.sendTo`) only fill `notice`; chat frames and reports it;
  managers records it from chat's events.
- **Forms' notices** (`src/plugins/forms/main/review.ts`). Forms names no manager: it fills the notice for every
  presenting session, and only a row that hides notices hides it. `from` is `ownerTitle(sessions, ownerSessionId)`,
  kind `handoff`:
  - the hand-off that `holdAt` writes (`handOff`, a held round and held answers): id
    `form:<formId>:<stop>`, summary `form "<heading>" waits for review` at `before-user` and `the user answered
    "<heading>"` at `after-user`
  - the answer copy (`withAnswerCopy`): id `form:<formId>:copy`, summary `the user answered "<heading>"`
  `<heading>` is the round's `heading`, cut to 200 code points.
- **`chat.sendTo`'s notice** (`src/plugins/chat/main/start.ts`). A run with a caller (an agent's) sends with
  `notice { id: 'sendTo:<callerSessionId>:<clock now>:<n>', from: senderDisplayName(<the caller's title, label,
  id>) (17; the name `senderName` frames, unescaped), kind: 'note',
  summary: <the text's first non-empty line, trimmed, cut to 200 code points> }`, `<n>` a counter chat main keeps for
  the app run, so two sends in one millisecond keep two ids. The frame line stays as now, inside the notice block (17),
  and a row that shows notices unwraps the block, so the "from" tag draws as today. A run with no caller (the user's own) carries no notice. So a worker's `chat.sendTo` to its
  manager is hidden on the manager's row, and a manager's to its worker draws in the worker's chat as now.
- **The chatroom's notice** (`delivery.ts`). One helper, `noticeOf(message: RoomMessage): MessageNotice`:
  - `id`: `chatroom:<message.room>#<message.id>`
  - `from`: `message.from.name`
  - `kind`: `message.kind` when it is `question`, `blocker`, `handoff` or `result`; `note` for every other kind and
    for `message.userWord`
  - `summary`: the body's first line that is not empty after `trim()`, trimmed, cut to 200 code points with
    `cutToCodePoints` (`src/shared/cut-to-code-points.ts`); `''` for an empty body
  Every `chat.send` and `chat.sendIntoTurn` in `delivery.ts` carries `notice: noticeOf(message)`, for every row. Each
  owed entry keeps its notice: when delivery owes an entry, it calls `chat.oweNotice(rowId, notice)`. The prefix
  reader's `SendPrefix` becomes `{ text: '', noticed, delivered, returned }`: `noticed` holds each owed entry's
  `{ notice, text }`, oldest first, and chat frames and joins them (17). The idle turn end's
  `send` of an owed text carries its notice. When a read drops an owed entry (07's read drop), call
  `chat.takeInNotice(rowId, notice.id)`. Every other removal of an entry the main agent has read calls it too: the idle
  turn end's entries whose `isUnread` resolves false. A row's end (`onSessionEnded`) and `dispose` drop entries and
  report nothing: a manager row's end drops its list anyway (Dropping, below).
- **The stop report's notice** (`stop-reports.ts`). `{ id: 'stop:' + workerId + ':' + deps.now() + ':' + n` (`n` a
  counter the stop reports keep, one per report, so two stops in one millisecond keep two ids), `from: workerTitle,
  kind: 'stopped', summary }`, `summary` being `finished its turn` for `how: 'idle'` and `its process ended` for
  `'rested'`, the words `stopReportText` uses. `sendIntoTurnOrSend` passes the one notice to both calls, so a `send`
  after a false `sendIntoTurn` keeps its id. `start.ts` passes `now: () => services.clock.now()` (`Clock` in
  `src/contracts/ambient.ts`). Link notes pass no notice.
- **Hiding.** In `start.ts`, register `chat.addNoticeHiding(({ rowId }) => Object.hasOwn(real.managers, rowId))`
  once, and call its handle's `changed()` in `publish()`. So a tag, an untag, a close and the load each re-ask every
  row. Hiding and recording share one membership test (`real.managers`): a row only the demo state holds shows its
  notices. Dispose the handle in `dispose`.
- **Recording.** In `start.ts`, hear `chat.noticeSent` and `chat.noticeTakenIn`. Run each on the change chain
  (`queued`), so none lands before the load.
  - `noticeSent`: when `real.managers` holds `sessionId`, set its list to `withNotice(list, notice, clock now)`.
  - `noticeTakenIn`: when `real.managers` holds `sessionId`, set its list to `withTakenIn(list, noticeId)`. When the
    list does not change, save nothing.
  - A row only the demo state holds gets nothing.
  - Each change publishes that row's key in `managersNotificationsSlot` and saves the file (below).
- **Dropping.** When an applied outcome leaves a row no longer a manager (an untag, a close), drop its list, delete
  its key from the slot, and save. `keepRows` at the restore drops the lists of rows it drops. The load publishes every
  manager's list that the file holds.
- **Saving.** `managers.json` gains a top-level `notifications` record, manager row id → list, beside `managers` and
  `workers`. `commit` and each notification change call one `saveFile()` that writes `{ state: real, notifications }`
  through `store.save`, with the existing `savesNothing` and the existing log line. In `managers-store.ts`:
  - a file with no `notifications` loads `{}`
  - `notifications` that is not an object of arrays of notification shape (`id`, `from`, `summary` strings, `at` a
    number, `kind` one of the six `NoticeKind` values, `takenIn` a boolean) rejects with the existing
    `managers.json is not a managers state` error, as every other bad shape does
  - a list for a row that is no manager in the file is dropped, as `withValidLinks` drops a stray link
  - a list longer than 50 loads cut to the newest 50
  - the JSON writes `{ managers, workers, notifications }`, two-space indented as now
- **No drawing.** This task draws nothing, and nothing in it depends on a drawing. The slot and its `takenIn` stand
  on their own. Any drawing of the updates list (held: Updates section look awaits the user's answer) is a later
  task that may consume `managersNotificationsSlot` and `ManagerNotification` for a managers section in the manager
  session's own side pane (the session hub). Keep the slot's order newest first.
- Task 07's row mark and wake stand as written: a hidden notice still raises the row's `chatroom <n>` mark and still
  starts a resting manager.

GIVEN a worker's question to its idle manager M WHEN delivery sends it THEN the message carries `notice { id:
'chatroom:<room>#<id>', from: <worker title>, kind: 'question', summary: <first line> }`, M's chat draws no entry for
it, and `managers.notifications` for M holds it with `takenIn: true` once the write returns
GIVEN a manager's post to its resting worker W WHEN it is owed THEN `oweNotice(W, …)` runs, and W's chat draws the text
when it leads W's next message (W hides nothing)
GIVEN a post owed to resting manager M WHEN the post is owed THEN M's list holds it with `takenIn: false`; WHEN the
owed text leads M's next message THEN it turns `takenIn: true`
GIVEN that owed post WHEN M's main agent reads it with `chatroom_read` THEN `takeInNotice` runs and the item turns
`takenIn: true`
GIVEN a worker's stop WHEN its running manager gets the report THEN the notice is `{ kind: 'stopped', from: <worker
title>, summary: 'finished its turn' }` and one item records it, whether it went by `sendIntoTurn` or by `send`
GIVEN 51 notices to M WHEN the 51st is recorded THEN M's list holds the newest 50, newest first
GIVEN M untagged WHEN the change applies THEN M's key leaves `managers.notifications`, M's chat draws notices again,
and the saved file holds no list for M
GIVEN an app restart WHEN `managers.json` holds M's list THEN the slot publishes it after the load
GIVEN a worker's form held for its manager M WHEN forms sends the hand-off THEN it carries `notice { id:
'form:<formId>:before-user', from: <worker title>, kind: 'handoff' }` and M's chat draws no entry for it
GIVEN a worker's `chat.sendTo` to M WHEN it is sent THEN it carries a `note` notice from the worker and M's chat draws
no entry for it; GIVEN the user's own `chat.sendTo` run WHEN it is sent THEN it carries no notice

Tests:
- `notifications.test.ts`, new `withNotice_AndWithTakenIn: $given` — rows: a first notice (one item, not taken in),
  a 51st notice (newest 50 kept, newest first), taken in by id (that item true), an id with no open item (same list
  by identity), two items with one id (the newest open one turns true). Breaks if the cut keeps the oldest, or a
  take-in marks the wrong item.
- `managers-store.test.ts`: add rows to `load_FileStates: $given loads` — no `notifications` (`{}`), a valid list,
  a list for a row that is no manager (dropped), a list of 60 (cut to 50); add rows to `load_FileStates: $given
  rejects` — `notifications` that is no object, an item with an unknown `kind`. Change `save_QueuesWrites` to the new
  `save` argument. Breaks if a file saved before notifications stops loading, or a bad list loads.
- `stop-reports.test.ts`, `finished_SkipsOrSends: $given`: each send row asserts the notice too (id from the fake
  `now`, kind `stopped`, the how's words); the `not joined` row asserts the same notice on both calls. Breaks if the
  retry makes a second id.
- `delivery.test.ts`: add a `notice` column to `linePost_ByState: $case` and the wake cases (the notice each send
  carries, and each `oweNotice` call); new `notice_Fields: $given` — rows: a question (`question`), a progress post
  (`note`), the user's word (`note`, from `you`), a body that opens on blank lines (the first non-empty line), a
  300-character line (cut to 200). In `owed_PrefixLifecycle`, assert the `SendPrefix.noticed` items; in
  `owed_ReadBeforeDelivery_Dropped`, assert `takeInNotice` for each dropped entry; add rows for the idle turn end with
  an entry read in the gap (`takeInNotice`, no `send`) and for a row's end (no call). Breaks if a route sends without
  the notice, an owed text is never announced, or a read leaves its notice open.
- `start.test.ts` (managers main), new `notifications_RecordedForManagerRows: $given` — rows: `chat.noticeSent` to a
  manager (one item, saved), to a worker (nothing), then `chat.noticeTakenIn` (taken in, saved), to a demo manager
  (nothing), the manager untagged (key gone, list not saved), a load with a saved list (published). New
  `noticeHiding_FollowsTheManagers` — the fake chat's hiding reader returns true for a tagged row and false after the
  untag, false for a row only the demo state holds, and `changed()` ran at each publish. Breaks if a worker's notices are recorded, an untag keeps hiding, or a
  notice lands before the load.
- `review.test.ts` (forms main): assert the `notice` on each hand-off and answer copy the existing hand-off and copy
  tests send (ids `form:<formId>:before-user`, `form:<formId>:after-user`, `form:<formId>:copy`; kind `handoff`; the
  summaries above). Breaks if a hand-off reaches a manager's chat unhidden.
- `start.test.ts` (chat main, `describe('chat drive actions')` or wherever `sendTo` is tested now): rows an agent's
  run (a `note` notice from its sender name, the frame inside), a title holding `"` (`from` equal to the title; the
  frame line escapes it once), two agent runs in one millisecond (two ids), and the user's run (no notice). Breaks if a worker's
  nudge shows in the manager's chat, or the user's own send hides.

CHANGELOG (`## Unreleased` › `### Changed`): `A manager session's chat now shows only the user and the manager: the
chatroom posts and wakes, worker stop reports, form hand-offs and worker messages the app sends the manager still
reach its agent but no longer draw in its chat, also after a restart, and the auri:managing-workers skill has the manager report outcomes and what the user owes in its own
words.`

Done when: `npm run typecheck` and `npm run lint` pass; `grep -rn "chatroom" src/plugins/managers/main/notifications.ts`
prints nothing; the test gate runs the tests above.
Commit: one commit for the group. The `auri:managing-workers` skill's § Speaking for your workers is in the docs
commit; this task's CHANGELOG line covers it.

## Proof

Commit 1bc6b3ee · proof: diff read: notifications slot and store, withNotice/withTakenIn, noticeHiding on real managers, senders carry notices; wave 4 typecheck clean · concerns: design.md stop notice id lacks the :<n> counter; design.md implies demo managers hide notices; frameSenderName has no production caller; oxfmt not run
