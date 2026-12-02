# 17 — Chat notices: framed in the text, hidden on rows that hide them, reported when taken in

Status: done
Type: Task
Rung: deep · crosses chat's write, queue, send prefix and history read, and adds the seam and events 18 consumes
Wave: 3 · Depends on: 01, 05
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/chat/notice-frame.ts`
- modify `src/plugins/chat/agent-frame.ts` (its name cleaning moves to a helper both frames call)
- modify `src/contracts/agent.ts`
- modify `src/plugins/chat/contract.ts`
- modify `src/plugins/chat/main/chat-sessions.ts`
- modify `src/plugins/chat/main/start.ts`
- modify `src/plugins/chat/main/open-sessions.ts` (the saved queue and returned lists keep `notice`)
- modify `src/plugins/chat/page/entry-list.ts`
- modify `src/plugins/chat/page/chat-commands.ts` (the copy helper reads the shown text)
- modify `src/plugins/chat/page/chat-view.ts`
- modify every other literal of `ChatSessionInfo` the compile names (05 lists them: `src/plugins/demo/page/start.ts`,
  `src/plugins/unity-pool/page/start.ts`, test fixtures)
- test `src/plugins/chat/notice-frame.test.ts`
- test `src/plugins/chat/main/chat-sessions.test.ts`
- test `src/plugins/chat/main/open-sessions.test.ts`
- test `src/plugins/chat/agent-frame.test.ts`
- test `src/plugins/chat/page/entry-list.test.ts`

Consumes:
- `sendForReview(sessionId: string, message: UserMessage): Promise<number | null>` ← 01
- `interface SendPrefix { text: string; delivered(): void; returned?(): void }` and
  `addSendPrefix(read: (row: { rowId: string }) => SendPrefix | null): Disposable` ← 05. 05 and 01 edit
  `chat-sessions.ts` and `contract.ts`, so this task starts from their committed code.

Produces:
- In `src/contracts/agent.ts`, beside `UserMessage`:
  - `export type NoticeKind = 'question' | 'blocker' | 'handoff' | 'result' | 'stopped' | 'note'`
  - `export interface MessageNotice { id: string; from: string; kind: NoticeKind; summary: string }`
  - `UserMessage.notice?: MessageNotice`
- In `src/plugins/chat/notice-frame.ts` (beside `agent-frame.ts`, whose shape it follows):
  - `export function frameNotice(notice: Pick<MessageNotice, 'from' | 'kind'>, text: string): string`
  - `export function readNotices(text: string): { notices: { from: string; kind: NoticeKind }[]; rest: string }`
  - `export function unwrapNotices(text: string): string` — each block replaced by its body
- In `src/plugins/chat/agent-frame.ts`: `export function senderDisplayName(title: string | null, label: string | null,
  sessionId: string): string` — the cleaned, capped, unescaped name (title, else label, else id). `frameSenderName`
  becomes its escaped form, and `frameNotice` escapes `from` the same way.
- In `src/plugins/chat/contract.ts`:
  - `export interface NoticedText { notice: MessageNotice; text: string }` and `SendPrefix.noticed?: readonly
    NoticedText[]`
  - `ChatSessionInfo.hidesNotices: boolean`
  - `export interface NoticeHidingHandle extends Disposable { changed(): void }`
  - on `ChatMainExports`:
    - `addNoticeHiding(read: (row: { rowId: string }) => boolean): NoticeHidingHandle`
    - `oweNotice(sessionId: string, notice: MessageNotice): void`
    - `takeInNotice(sessionId: string, noticeId: string): void`
  - on `ChatMainEvents`: `noticeSent: { sessionId: string; notice: MessageNotice }` and
    `noticeTakenIn: { sessionId: string; noticeId: string }`
- On `EntryList` in `src/plugins/chat/page/entry-list.ts`: `setHidesNotices(hides: boolean): void`

Decisions:
- The design is `docs/features/agent-chat/design.md` § Message lifecycle › Notices. Read it, and § Send prefix, first.
- **The notice frame.** A notice lives in the written text, so a transcript that a history read rebuilds from the
  harness's file still knows it. Pinned lines:
  - open: `[Notice from "<from>": <kind> — sent by the app, not typed by the user]`
  - close: `[End of notice]`
  - `frameNotice(notice, text)` returns the open line, `\n`, `text`, `\n`, the close line. `<from>` is `notice.from`
    cleaned and escaped as `frameSenderName` in `agent-frame.ts` does it (whitespace runs collapsed, 80 code points at
    most, `\` and `"` escaped). Move that cleaning into one helper that both files call: the cleaning alone is
    `senderDisplayName`, and each frame escapes its result.
  - `unwrapNotices(text)` finds blocks as `readNotices` does and puts each block's body in its place, so the text
    reads as the sender wrote it, an agent frame line first included.
  - `readNotices(text)` finds every **block**: a line that is a whole open line (`from` unescaped, `kind` one of the
    six kinds), through the next line that is exactly the close line. It returns each block's `from` and `kind` in
    order, and `rest`: the text with each block removed together with the `\n\n` after it (for a block at the end,
    the `\n\n` before it). An open line with no close line after it is no block. Text with no block returns
    `{ notices: [], rest: text }`.
- **What chat writes.** `deliver` passes `process.send` only `text` and `images`. The `notice` field never reaches the
  harness. The written text, on top of 05's rules:
  - A message with `notice`: `frameNotice(notice, text)` takes the place of the message's text. When the text opens
    with an agent frame line, the frame line stays inside the block, first. Prefix texts go before the block, joined
    by `\n\n` as 05 joins them. 05's "frame line first" rule applies only to a message with no notice.
  - A send prefix: its written part is its `text` when that is not `''`, then each `noticed` item as
    `frameNotice(item.notice, item.text)`, all joined by `\n\n`. A prefix with `text: ''` and no `noticed` items
    counts as null.
  - The fallback write of a turn with no write (05) frames `noticed` items the same way.
  - Send gates see the message as now. The first-message title comes from the unframed, unprefixed text.
- **The seam for hiding.** Chat names no manager. A plugin registers a reader with `addNoticeHiding`, as
  `addPoolProvider` takes a provider and returns a handle with `changed()` (`PoolProviderHandle` in
  `src/plugins/chat/contract.ts`). Chat sets `ChatSessionInfo.hidesNotices` for each held row: true when any reader
  still registered returns true for `{ rowId }`. Chat asks the readers when it builds a row's first `chat.session`
  value, at each registration, at a handle's `changed()` and at its `dispose`. `changed()` after `dispose` does
  nothing. A reader that throws counts as false, logged as `notice hiding reader threw: <error>`. Chat writes
  `chat.session` only for a row whose value changes. `hidesNotices` is not saved: a restored row gets it from the
  readers.
- **The notice id is the sender's.** The sender picks `MessageNotice.id`, unique for the row in the app run, so a
  message sent again (`sendIntoTurn` resolves false, then `send`; owed text sent at an idle turn end) keeps one
  notice. Chat keeps, per held row, a map of notice id → `'sent' | 'takenIn'` for the app run, and drops it with the
  row. The id is bookkeeping only. It is not in the frame.
- **noticeSent.** Emit once per row and notice id, at the first of these:
  - a `send`, `sendIntoTurn` or `sendForReview` call whose message has `notice`, at the call, before any write. An
    unknown session or a call that throws emits nothing.
  - `oweNotice(sessionId, notice)`. An unknown session logs `oweNotice for unknown session <id> ignored`.
  - a send prefix delivered with a `noticed` item not seen before: emit `noticeSent`, then `noticeTakenIn`.
- **noticeTakenIn.** Emit once per row and notice id, after its `noticeSent`, at the first of these:
  - a write that starts a turn and carries the message (`deliverWritten` in `writeAtIdle` and `writeNextQueued`),
    once `process.send` returns. A write that throws emits nothing.
  - a write into a running turn (`sendIntoTurn`, and `sendForReview`'s into-turn write): when the call would resolve
    true, at `messageQueued` or at its entry arriving with a delivery. A false resolve emits nothing.
  - a send prefix's delivery (05): for each `noticed` item, at the point chat calls `delivered()`, the fallback write
    included (only when its `sendIntoTurn` resolves true).
  - `takeInNotice(sessionId, noticeId)`, for an id the row has as `'sent'`. Any other id does nothing.
  A queued message takes in its notice only when chat writes it.
- **Queued and saved messages keep `notice`.** Today `userMessageOf` in `chat-sessions.ts` returns `{ text, images }`
  only, and it feeds `writeNextQueued`, `writeRowNow`, `returnAllHeld` and the saved queue. It keeps `notice` when the
  message has one, so a queued notice is framed when chat writes it. The saved queue and returned lists carry the
  optional `notice`: `isSavedMessage` in `open-sessions.ts` accepts a message with no `notice` or with one of
  `MessageNotice`'s shape (`id`, `from`, `summary` strings, `kind` one of the six kinds), and a message with a
  malformed `notice` restores without it. The page does not draw a pending row whose message has a `notice` while the
  row hides notices.
- **A returned message with a notice never goes to the box.** A return (a drop, a process end, a clear,
  `returnAllHeld`) puts every message that carries a `notice` back at the front of the row's queue, in order, instead
  of in `chat.returned`: it is the app's text, not the user's, and on a manager row the box would show it. Chat writes
  it with the row's next write, as any queued message. Its id keeps its state: a notice already `'takenIn'` emits
  nothing again. A pull-back skips pending rows whose message has a `notice` (the page draws none on a hiding row; on a
  row that shows notices, `<Leader>cp` pulls back the newest message without one).
- **The page.** `entry-list.ts` gets one pure function `shownEntry(entry: ChatEntry, hidesNotices: boolean): ChatEntry
  | null`. On a row that hides notices, a `user` entry whose `readNotices(text).notices` is not empty becomes the same
  entry with `text` set to `rest`, or null when `rest.trim()` is `''` and it has no images. Every other entry comes
  back as it is. A live entry and one a history read rebuilt take the same path, since both hold the written text.
  On a row that shows notices, a `user` entry with blocks becomes the same entry with `text` set to
  `unwrapNotices(text)`: the frame lines are for the agent, so the row reads as it did before notices, and an agent
  frame line that opens a block's body still draws its "from" tag. `transcriptEntries`, `put` and `rebuild` draw what
  it returns, and an entry it maps to null gets no slot, as `isInTranscript` leaves an entry out. `queuedInput` and the
  copy helper in `chat-commands.ts` read the shown text the same way. `setHidesNotices` stores the flag and runs `rebuild` with the last entries
  when the flag changes. `chat-view.ts` calls it where it reads `chat.session` (beside `setWorking`), before the first
  `rebuild`.
- **What else reads drawn entries.** Today `entryInput(entry, next, index)` and `isLatestDeliveryEntry(entry,
  entries)` read the full list. `put` and `rebuild` pass them the list mapped through `shownEntry` with null entries
  removed, and `redrawChangedUserEntries` reads the same list, so `Received` goes on the latest drawn user message,
  not on a hidden notice. `working-turn.ts` keeps reading the whole `chat.entries` list, so
  the turn's dock and finished line count from the notice that started the turn. The reply's steps fold into a run as
  any run does: a run starts at the entry drawn before it.
- **Agent frame reads.** `readAgentFrame` reads a frame line only on a text's first line. It reads the shown text, so
  on a row that shows notices the unwrapped body's frame line gives the "from" tag as today.
- Update the comments on `UserMessage`, `SendPrefix`, `ChatSessionInfo`, `ChatMainEvents` and each new export to these
  rules.

GIVEN a row no reader hides WHEN `send` carries a notice THEN `noticeSent` fires at the call, the agent gets the
framed text, `noticeTakenIn` fires once the write returns, and the entry draws the text with no frame lines
GIVEN a row no reader hides WHEN an agent's `chat.sendTo` message with a notice arrives THEN its entry draws the
sender's "from" tag and the body, as today
GIVEN a reader that hides row M WHEN `send` to idle M carries a notice THEN the page draws no slot for its entry, while
the assistant reply after it and its run draw
GIVEN a hiding row WHEN the user's message goes out with a prefix whose `noticed` holds one item THEN the agent gets the
framed item, a blank line and the user's text, and the entry draws the user's text alone
GIVEN a hiding row and a prefix with `text` and no `noticed` items (a link note) WHEN it leads the user's message THEN
the entry draws the prefix and the text, as 05 writes it
GIVEN M's history read again at the next app start WHEN the entries are rebuilt from the harness's transcript THEN the
notice entries still draw no slot, and the user's message under a noticed prefix draws its text alone
GIVEN `sendIntoTurn` with a notice that resolves false, then `send` with the same notice WHEN the send's write returns
THEN `noticeSent` fired once and `noticeTakenIn` fired once
GIVEN `oweNotice` for row R WHEN chat's prefix reader returns that notice in `noticed` and the write returns THEN
`noticeTakenIn` fires once, after `delivered`
GIVEN `oweNotice` for row R WHEN `takeInNotice` names it THEN `noticeTakenIn` fires once; a second call does nothing
GIVEN a busy hiding row WHEN `send` with a notice queues THEN no pending row draws, and `noticeTakenIn` fires when
chat writes it at idle, framed
GIVEN a queued message with a notice WHEN the app restarts THEN the restored queue keeps the notice and chat frames it
when it writes it
GIVEN a written notice message WHEN the process ends before its entry arrives THEN it goes back to the front of the
queue, not to the box
GIVEN a hiding row whose last user entry is a notice WHEN the list draws THEN the user's previous message shows
`Received`
GIVEN a reader that starts to return true WHEN its handle's `changed()` runs THEN `chat.session` holds
`hidesNotices: true` and the open tab redraws without the notice entries

Tests:
- `notice-frame.test.ts`, new `readNotices_FrameRoundTrip: $given` — rows: one framed text (one notice, rest `''`),
  two blocks then a user's text (two notices, rest the text), a link-note text then a block then a text (rest the
  link note and the text, joined by `\n\n`), a `from` with `"` and `\` (unescaped back), a framed agent-frame message
  (the frame line stays inside the block), an open line with no close line (no notice), an unknown kind (no notice),
  text with no block (as is). Breaks if a rebuilt transcript cannot find a notice, or a user's own text is cut.
- `chat-sessions.test.ts`, new `describe('createChatSessions notices')`:
  - `notices_SentAndTakenIn: $route` — rows: idle `send`, `send` queued then written at idle, `sendIntoTurn` true,
    `sendIntoTurn` false then `send` (one of each event), `sendForReview` into the turn, `oweNotice` then the prefix
    delivered, `oweNotice` then `takeInNotice`, a write that throws (sent, never taken in), a prefix delivered with a
    notice never owed (sent then taken in). Each row asserts the ordered event list. Breaks if an event fires twice
    for one id, before the write, or on a false resolve.
  - `notices_WrittenText: $given` — rows: a message with a notice, a `chat.sendTo` frame message with a notice (frame
    line inside the block), a user message under a prefix with two `noticed` items, a prefix with `text` and
    `noticed` items, the fallback write of a turn with no write carrying a `noticed` item (framed), a queued message
    with a notice written at idle (framed), slash text (no reader asked, as in 05). Asserts the exact text the process got, that the process
    got no `notice` field, and the row's first-message title for the user message. Breaks if the frame or its order
    moves, or the title takes the frame.
  - `noticeHiding_ReadersAndChanged: $given` — rows: no reader (false), one reader true, a reader that throws (false,
    logged), `changed()` flips it, `dispose` clears it, a row opened after the registration, a restored row (from the
    readers). Breaks if `hidesNotices` goes stale after `changed()` or `dispose`.
  - `notices_ReturnedToQueue: $route` — rows: a drop, a process end, a clear, each with one notice message and one
    plain message: the notice message heads the queue, the plain one reaches `chat.returned`; a taken-in id emits no
    second `noticeTakenIn` at the rewrite. Breaks if the app's text lands in the user's box.
- `open-sessions.test.ts`: add rows to the saved-record load test — a queued message with a valid `notice` (kept), with
  a malformed `notice` (restored without it). Breaks if a restart loses a queued notice or a bad file fails the load.
- `agent-frame.test.ts`: `frameSenderName cleans, caps and falls back` gains a `senderDisplayName` column (the same
  name unescaped). Breaks if the notice's `from` is escaped twice.
- `entry-list.test.ts`, new `describe('notices')`:
  - `shownEntry_ByRowAndEntry: $given` — a table over `shownEntry`: no hiding and a plain entry (as is), no hiding and
    a framed entry (the body, no frame lines), no hiding and a framed `chat.sendTo` message (the agent frame line
    first, so the "from" tag draws), hiding and a plain user entry
    (as is), hiding and a framed entry with no images (null), with images (images, empty text), a noticed prefix then
    the user's text (that text), a framed entry as a history read at app start builds it (`delivery: null`, a history
    id; null). Breaks if a plain user message hides, a notice shows on a hiding row, or a rebuilt entry shows.
  - `notices_HiddenEntryReplyStillDraws` — a hiding list with a notice entry, steps and the reply: no slot for the
    notice, a run line for the steps, the reply's slot. Breaks if the reply or its run is dropped with the notice.
  - `notices_RestartRebuild_StaysHidden` — `rebuild` with entries as a restart's history read gives them (framed
    notice entries, a user message under a noticed prefix, replies) on a hiding list: no notice slot, the user's text
    alone. Breaks if a restart brings the notices back into the manager's chat.
  - `notices_SetHidesNoticesRebuilds` — `setHidesNotices(true)` after the entries drew drops the notice's slot;
    `false` draws it again. Breaks if the flag needs a reload to take effect.
  - `notices_ReceivedOnLatestDrawn` — a hiding list whose last user entry is a notice: the user's previous message
    shows `Received`. Breaks if a hidden notice takes the delivery mark.
  - Add a row to the pending rows tests (`describe('pending rows')`): a queued message with `notice` on a hiding list
    draws no pending row. Breaks if a notice shows as pending.

Done when: `npm run typecheck` and `npm run lint` pass; the test gate runs the tests above.
Commit: one commit for the group. No CHANGELOG line: no row hides notices until 18, which adds the line, and a row
that shows notices reads as before.

## Proof

Commit 69f81780 e215f898 · proof: diff read: notice frame, MessageNotice, noticeSent/noticeTakenIn, addNoticeHiding, saved notices; wave 3 typecheck clean after a test-typing fix · concerns: timing-sensitive test rows (notices_ReturnedToQueue, notices_WrittenText, noticeHiding_ReadersAndChanged); a re-attach replay drop goes to the box framed; a clear requeues owed notices into the new conversation; oxfmt not run
