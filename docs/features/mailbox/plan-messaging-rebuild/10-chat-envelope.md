# 10 — Chat draws the envelope; notices, frames, the delivery hold and sendTo go

Status: done
Type: Task
Rung: deep · crosses chat main's write lifecycle, its turn numbering and its saved queue, async across the mailbox transport
Wave: 4 · Depends on: 05, 06 (its grep expects no notice or hold user left in managers), 07 (its grep expects none left in forms), 08 (its grep expects none left in builds), 01 (both edit `src/plugins/chat/main/chat-sessions.ts`)
Plan: [plan.md](plan.md)

Chat stops knowing notices, agent frames and the delivery hold. A message the mailbox delivers is a `UserMessage`
whose text the mailbox already wrote as envelope lines and bodies, with `mail` naming each message; chat writes the
text as is, reports per message that a turn took it in or that it came back, and its page draws each message as one
collapsed mail row. Everything else on chat's user path stays: `send`, `sendIntoTurn`, `sendForReview`, send prefixes,
`addChatOnly`, `userTyped`, `byUser`, `userStopped`.

**Reading.** `src/plugins/chat/main/chat-sessions.ts` is about 230k characters: never read it whole. Grep it for
`notice`, `Notice`, `noticed`, `hold`, `held`, `isDeliveryHeld`, `deliveryHeld`, `HeldMessage`, `readAgentFrame`,
`frameNotice`, `readNotices`, `unwrapNotices`, `owe`, `takeIn`, `release` and read those regions (about 30 of them;
`interruptHold`, the send gate's held row (`holdReason`, `isHeldRow`, `isHoldUp`) and the harness's own `HeldMessage`
in `src/plugins/claude-code/main/session-fold.ts` are other things and stay). Read `src/plugins/chat/contract.ts`
(72k) by region the same way. Every other file below is read whole.

**Precondition, before any edit.** Run
`grep -rnE "MessageNotice|NoticeKind|NOTICE_KINDS|oweNotice|takeInNotice|noticeSent|noticeTakenIn|chat\.(hold|release)\(|chatSessions\.get\([^)]*\)\?\.held|chatSendToCommand|'chat\.sendTo'" src --include='*.ts' | grep -vE '^src/plugins/(chat|chatroom|agent-commands)/|^src/contracts/agent\.ts|^src/plugins/mailbox/main/chat-transport|^src/plugins/agent-form-fakes\.test-support\.ts'`
from the app worktree. It prints nothing once 06, 07 and 08 are in. A hit is a notice, hold or sendTo user one of
them left: stop and report it to the main agent rather than fixing it here. (`src/plugins/chatroom/` keeps its notice
calls until 12 deletes it; its `main/delivery.ts` is changed here only as far as the compile needs: see Decisions.)

Files:
- modify `src/contracts/agent.ts` — MessageNotice, NoticeKind, NOTICE_KINDS go; MailNote and the mail field of UserMessage come
- modify `src/plugins/chat/contract.ts`
- modify `src/plugins/chat/manifest.ts` — the `sendTo` command goes
- modify `src/plugins/chat/main/start.ts`
- modify `src/plugins/chat/main/chat-sessions.ts`
- modify `src/plugins/chat/main/open-sessions.ts`
- create `src/plugins/chat/main/sender-name.ts` — senderDisplayName and escapedSenderName, moved out of the deleted agent frame module
- create `src/plugins/chat/mail-turns.ts` — from the deleted notice turns module
- delete `src/plugins/chat/agent-frame.ts`, `src/plugins/chat/notice-frame.ts`, `src/plugins/chat/notice-turns.ts`
- delete `src/plugins/chat/agent-frame.test.ts`, `src/plugins/chat/notice-frame.test.ts`, `src/plugins/chat/notice-turns.test.ts`
- modify `src/plugins/chat/page/entry-list.ts`
- modify `src/plugins/chat/page/chat-commands.ts`
- modify `src/plugins/chat/page/chat-state.ts` — `canPullBack`
- modify `src/plugins/chat/layouts/layout.d.ts` — UserInput, QueuedMessageInput, new MailRowInput
- modify `src/plugins/chat/layouts/default/layout.js` and `src/plugins/chat/layouts/default/layout.css`
- modify `src/plugins/agent-commands/main/tools.ts`
- modify `src/plugins/mailbox/main/chat-transport.ts`
- modify `src/plugins/agent-form-fakes.test-support.ts` — its notices record goes (07 leaves it for this task)
- modify `src/plugins/chatroom/main/delivery.ts` and `src/plugins/chatroom/main/delivery.test.ts` — only what the compile needs (Decisions)
- test `src/plugins/chat/mail-turns.test.ts` (create) · `src/plugins/chat/main/sender-name.test.ts` (create) ·
  `src/plugins/chat/main/chat-sessions.test.ts` · `src/plugins/chat/main/open-sessions.test.ts` ·
  `src/plugins/chat/main/start.test.ts` · `src/plugins/chat/contract.test.ts` · `src/plugins/chat/page/entry-list.test.ts` ·
  `src/plugins/chat/page/chat-commands.test.ts` · `src/plugins/chat/page/chat-state.test.ts` ·
  `src/plugins/chat/layouts/default/layout.test.ts` · `src/plugins/agent-commands/main/tools.test.ts` ·
  `src/plugins/mailbox/main/chat-transport.test.ts`

Consumes:
- `readEnvelopes(text: string): { before: string; mail: readonly { header: EnvelopeHeader; body: string }[]; after: string }`,
  `MAIL_END_LINE = '[end of messages]'` and `interface EnvelopeHeader { id: number; kind: string; copy: boolean; app: boolean; from: string; to: readonly string[]; time: string; forwarding: boolean }`
  ← 04, in `src/shared/mail-envelope.ts`; `deliveredText(mail: OwedMail): string` ← 04, in
  `src/plugins/mailbox/main/delivered-text.ts` (plan.md File Structure)
- `Transport`, `TransportOutcome`, `MailMessage` ← 04 (`src/plugins/mailbox/contract.ts`)
- `createChatTransport(deps: ChatTransportDeps): Transport & Disposable` and its test ← 05, written on
  `sendIntoTurn` (into-turn), `sendForReview` (start-turn), `addSendPrefix` with `noticed`, `delivered` and
  `returned` (lead), and `UserMessage.notice` / `NoticedText.notice` built from the batch (05 § Chat calls this wave uses)
- `ChatMainExports.send`, `sendIntoTurn`, `addSendPrefix`, `addChatOnly`, `turnStarted`/`turnFinished` events (the
  tree holds them)

Produces:
- in `src/contracts/agent.ts`:
  `export interface MailNote { id: number; from: string; kind: string; subject: string; copy: boolean; event: boolean }`
  and `UserMessage.mail?: readonly MailNote[]` in place of `notice?: MessageNotice`
- in `src/plugins/chat/contract.ts`, `ChatMainEvents`:
  `mailTakenIn: { sessionId: string; ids: readonly number[]; turn: number }`,
  `mailReturned: { sessionId: string; ids: readonly number[] }`;
  `turnFinished` carries `mailOnly: boolean` and `mailTurnReply: string | null` in place of `noticesOnly` and
  `noticeTurnReply`
- in `src/plugins/chat/contract.ts`: `SendPrefix.mail?: readonly MailNote[]` in place of `noticed`; `NoticedText`,
  `HeldMessage`, `ChatSessionInfo.held`, `ChatMainExports.hold`, `release`, `oweNotice`, `takeInNotice` and
  `chatSendToCommand` removed
- in `src/plugins/chat/mail-turns.ts`: `mailTurnEntryIds(entries: readonly ChatEntry[]): ReadonlySet<string>`,
  `tookInMailOnly(entries: readonly ChatEntry[], sinceId: string | null): boolean`,
  `mailTurnReply(entries: readonly ChatEntry[], sinceId: string | null): string | null`
- in `src/plugins/chat/main/sender-name.ts`:
  `senderDisplayName(title: string | null, label: string | null, sessionId: string): string`,
  `escapedSenderName(name: string): string`
- in `src/plugins/chat/layouts/layout.d.ts`:
  `export interface MailRowInput { id: number; from: string; to: string | null; kind: string; subject: string; body: string; copy: boolean; event: boolean }`;
  `UserInput.mail: readonly MailRowInput[]` and `QueuedMessageInput.mail: readonly MailRowInput[]` in place of their
  `from`

Decisions:
- **Names.** The two events name their row `sessionId`, as every `ChatMainEvents` member does (plan.md File
  Structure). `MailNote` sits beside `UserMessage` in `src/contracts/agent.ts`, where `UserMessage` lives, not in
  chat's contract.
- **Where the envelope reader lives.** A plugin's page may import only its own files, `src/shared`, `src/contracts`
  and its dependencies' contracts (`scripts/layer-rules.mts` `folderEntries`), and chat does not depend on mailbox, so
  chat's page could not import an envelope module under `src/plugins/mailbox/`. The envelope's line format is one
  wire format with a writer (mailbox) and a reader (chat main and page), so 04 puts both in
  `src/shared/mail-envelope.ts` (test `src/shared/mail-envelope.test.ts`); this task only reads it.
- **Mail and other text in one message.** A send prefix's mail can lead a message that is not mail (the user's
  typed message, an approval forward, a workflow action), and an envelope's body runs to the next envelope line, so
  without a mark the page would fold that text into the last mail body and hide the user's own words in a collapsed
  row (or drop them on a chat-only row). Chat writes the message as: the prefixes' plain texts, then the prefixes'
  mail texts, then, only when a non-mail message text follows, the line `[end of messages]` on its own, then the
  message text. 04 writes `MAIL_END_LINE` and the `{ before, mail, after }` return of `readEnvelopes`: the text
  before the first envelope line, the messages, and the text after an end line (a body stops at it). `rest` below
  means `before` and `after` joined by a blank line, each trimmed, '' when both are blank.
- **An app sender** is a header with `app` true; a copy's recipient is `header.to[0]`.
- **Chat writes mail text as is.** `writtenMessageOf` writes a message's `text` and `images`, led by the send prefix
  texts in the order Mail and other text in one message gives, and never its `mail` (the harness never sees it); the
  notice block (`frameNotice`) and the agent frame (`frameAgentMessage`, `withSendPrefix`'s frame head) go. A send
  prefix's written part is its `text` (the mailbox wrote the envelope lines into it); `sendPrefixTextOf` loses the
  `noticed` loop.
- **When `mailTakenIn` fires.** Once per message and row, carrying every id of the message's `mail` (a send prefix's
  `mail` ids join the ids of the message it led), when the agent took it in: a turn-starting write returned, a write
  into a running turn was confirmed by the agent, or a send prefix holding it was delivered. `turn` is the turn that
  took it in, by the rule `sendForReview` resolves with today (the running turn's number when its entry arrives with
  a delivery, else the next turn to start), so 07's forms review reads the same number it read from `sendForReview`.
  It replaces `noticeSent` and `noticeTakenIn` at every place they fire today (`reportNoticeSent`,
  `reportNoticeTakenIn`, `takeInRowNotice`, `deliverPrefixes`); there is no "sent" event, since the mailbox writes its
  own `queued` receipt.
- **When `mailReturned` fires.** Once per message chat accepted (queued, written, or led by a prefix) that then left
  chat untaken: the agent dropped it, its process ended or the row cleared or closed with it written or queued, an
  interrupt returned it, a queued review would resolve null, or a prefix's `returned()` ran. A message carrying `mail`
  goes neither back to the box nor back into chat's queue (today `returnMessages` requeues notice messages first):
  chat drops it after the event, and the mailbox puts it at the front of its own queue (mailbox design § The transport
  seam). A message `sendIntoTurn` resolved false for, or a `send` that rejected, fires nothing: the caller has its
  answer. A dropped message chat holds no record of (`droppedForBox`) reads its ids from its envelope lines with
  `readEnvelopes`, fires `mailReturned` for them, and puts only `rest` in the box (nothing when `rest` is blank).
- **Mail is not saved with the row.** The mailbox owes undelivered mail again at app start from its own logs, so a
  saved copy in chat's queue would deliver it twice. The saved record's queued and returned lists leave out every
  message carrying `mail`; `open-sessions.ts`'s reader drops a saved message carrying `mail` or an old `notice` field,
  logging how many it dropped, and ignores an old record's `deliveryHeld` field (it no longer validates it or reads
  it). The old hold's state is not carried into the mailbox: on the first start of this build no row is held.
- **The delivery hold goes whole.** `hold`, `release`, `isDeliveryHeld`, `isHeldBack`, `waitsOnDeliveryHold`,
  `heldMessageOf`, `publishHeld`, `HELD_SUMMARY_MAX`, the `deliveryHeld` saved field, `ChatSessionInfo.held`,
  `HeldMessage`, the "No send prefix leads a message to the held row" rule and the `byUser` exemption from the hold.
  `byUser` stays for `userTyped` and every other reader. The stop hold is the mailbox's (05, 06).
- **Mail rows are not pulled back.** `canPullBack` is `message.mail === undefined`; the main side's pull-back refusal
  (today `hasNotice(pulled)`) and `returnUnsent`'s filter read `mail` the same way.
- **Chat-only rows.** `mail-turns.ts` is `notice-turns.ts` with "a message holding notice blocks and nothing else"
  replaced by "a user entry whose text holds one or more envelopes, a blank `rest` and no image" (`readEnvelopes`).
  `turnFinished` reports `mailOnly` and `mailTurnReply` where it reported `noticesOnly` and `noticeTurnReply`;
  `isHiddenNoticeTurn` becomes `isHiddenMailTurn` with the same rule. Managers reads neither field: 06 deleted its
  only reader (`keepNoticeTurnReply` in `src/plugins/managers/main/start.ts`), so this task leaves managers alone.
- **Sender names.** `ChatMainExports.senderName` stays (agent-commands names sessions in its confirm rounds by it);
  its helpers `senderDisplayName` and `escapedSenderName` move to `src/plugins/chat/main/sender-name.ts`, and its
  comment says what it names now: a session in a quoted line another plugin writes. `unescapedSenderName`,
  `readAgentFrame` and `frameAgentMessage` go with no replacement.
- **First-message titles.** `firstMessageTitleOf` titles a message whose text opens with an envelope from the first
  envelope's body (`readEnvelopes`), and any other message from its text, where it read past the frame line before.
- **`chat.sendTo` goes.** The manifest entry, the `commands.sendTo` handler, `SEND_TO_SUMMARY_MAX`,
  `callerSendCount`, `chatSendToCommand`, the `firstLine` import when nothing else uses it, and the file-top comment's
  clause about it. In `agent-commands/main/tools.ts`, `RUN_COMMAND_DESCRIPTION` loses its sentence "To message another
  session, run chat.sendTo with arg { sessionId, text }." and gains, in its place, "To message another session, call
  the send_message tool." `namedSessions` returns only the run's `session` (its sendTo branch and comment go) and the
  `chatSendToCommand` import goes.
- **The chatroom compiles until 12.** `src/plugins/chatroom/main/delivery.ts` imports `MessageNotice` and
  `NoticeKind`, builds notices (`noticeOf`), calls `oweNotice` and `takeInNotice`, and passes `notice` and `noticed`.
  Those uses are removed so the tree compiles; its wakes then go out as plain messages until 12 deletes the plugin.
  Nothing else in `src/plugins/chatroom/` changes, and the notice cases of `src/plugins/chatroom/main/delivery.test.ts`
  are deleted, not rewritten.
- **The page draws a mail row.** `entryInput` gives a user entry `mail` (one `MailRowInput` per envelope, in order)
  and `text` = `rest`; `queuedInput` does the same from the queued message's text. `shownEntry` on a chat-only row
  drops the envelopes and keeps `rest` (null when `rest` is blank and there is no image); on any other row the entry
  is as is and the layout draws the rows. `messageBody` (the text a copy takes) keeps the envelope lines, so a copied
  message still names its ids. `chat-commands.ts` `putBack` takes `message.text` as is (mail never returns to the
  box).
- **The mail row's look** (default layout). `drawFromTag` goes; `drawMailRow(parent, mail, kit)` draws each
  `MailRowInput` with `kit.collapsibleRow`, so a click or Enter on the focused entry opens the body (`kit.markdown`)
  under it and it starts collapsed. Its head: a neutral Tag `from <from>` (an app event: `from app:<plugin>`; a copy:
  `copy from <from> to <to>`), then the kind as a plain word, then the subject, one line, ellipsized. Its title
  attribute: `#<id> · sent by the agent in session "<from>", not typed by the user`, or `#<id> · sent by the app
  (<plugin>)` for an app event. An app event's row takes a `chat-mail-row--event` class that dims it with
  `color: var(--wg-fg-tertiary)`, the colour the layout's dividers and pending label already use; an agent's row draws at full strength. Mail rows draw above `rest`, which draws as
  the user turn's markdown as today. `isUserTurnChanged` compares `mail` by value. Look target: the default layout's
  own `chat-user-from` Tag and the step rows it already draws with `kit.collapsibleRow`
  (`src/plugins/chat/layouts/default/layout.js` ~670, ~765). The render the user signs off is the first live check in
  17 (deciding.md: a new look is approved on its first render).
- **The transport switches its message shape, not its calls.** 05 takes each outcome from its call's own result
  (`sendIntoTurn`'s boolean, `sendForReview`'s turn or null, the prefix's `delivered`/`returned`) and that stays: this
  task only replaces the batch's one `notice` (05's `mailbox:<ids>` id, mapped kind and joined summary) with `mail`,
  one `MailNote` per batch item in order: `id`, `from` the sender title or `app:<plugin>`, `kind` the item's kind
  unmapped, `subject`, `copy` as 05's `deliveredText` reads it, `event` true for an app sender. The `into-turn` write
  is `sendIntoTurn(rowId, { text, images: [], mail })`, `start-turn` is `sendForReview(rowId, { text, images: [],
  mail })`, and the lead reader returns `{ text, mail, delivered, returned }` in place of `{ text: '', noticed }`;
  `text` stays the items' `deliveredText` joined by a blank line. The notice-kind mapping and the `several` sender go.
  The transport does not hear `mailTakenIn` or `mailReturned`; they are for other listeners (the spec's "chat reports
  back, per message").
- **Docs and changelog** were written ahead (agent-chat, layouts, managers design docs, `CHANGELOG.md`); this task adds
  no changelog line unless a user-visible change here has none. Code comments that name notices, frames, the hold
  or `sendTo` are rewritten in the same change (`ChatMainEvents` comment, `addSendPrefix`, `send`, `sendIntoTurn`,
  `sendForReview`, `addChatOnly`, `ChatSessionInfo.chatOnly`, `SendPrefix`, `UserMessage`, the layout's `UserInput`
  comment).

GIVEN a row running a turn WHEN the transport writes two messages into it with `sendIntoTurn` THEN once the agent
confirms, `mailTakenIn` fires once with both ids and that turn's number
GIVEN an idle row WHEN the transport `send`s a message with `mail` THEN the harness receives exactly its text, and
`mailTakenIn` fires with the turn the write started
GIVEN a queued message with `mail` WHEN the user interrupts and the message comes back untaken THEN `mailReturned`
fires with its ids, and the message is in neither the box nor chat's queue
GIVEN a send prefix with `mail` WHEN the message it led is delivered THEN `mailTakenIn` fires with the prefix's ids
joined to the message's; WHEN that message returns THEN the prefix's `returned` runs and `mailReturned` fires
GIVEN a row whose queue holds a mail message and a plain one WHEN chat saves THEN the record keeps only the plain one;
GIVEN a saved record with `deliveryHeld: true` and a queued message with `notice` WHEN chat reads it THEN the row
opens unheld with that message dropped
GIVEN a chat-only row WHEN a turn takes in mail alone THEN `turnFinished` has `mailOnly` true and the page draws
nothing of that turn; GIVEN any other row THEN the entry draws one mail row per envelope
GIVEN an agent's `run_command` of `chat.sendTo` WHEN it runs THEN it fails as an unknown command

Tests:
- `src/plugins/chat/mail-turns.test.ts` — `notice-turns.test.ts`'s cases carried over with envelope text in place
  of notice blocks: which entries a mail-only turn hides (an error notice kept), `tookInMailOnly` over mixed and
  mail-only turns, `mailTurnReply` the main agent's last text or null. Breaks: a message with envelopes and typed text
  counted as mail-only; an agent-started turn counted.
- `src/plugins/chat/main/sender-name.test.ts` — `agent-frame.test.ts`'s `senderDisplayName` and `escapedSenderName`
  rows, moved as they are; its frame rows are deleted.
- `src/plugins/chat/main/chat-sessions.test.ts` — the notice tests become one `it.each` table over the ways a mail
  message is taken in (into a running turn, a turn-starting send, a send prefix), each row asserting the
  `mailTakenIn` ids and `turn`; one table over the ways one leaves untaken (interrupt, process end, clear, drop, prefix
  returned, a dropped message with no record), each row asserting `mailReturned` ids and that box and queue hold no
  mail; one test that the harness receives the message text unchanged and no `mail`; the save row (mail left out).
  Every hold and release test (`chat.hold`, `chat.release`, `held` summaries, `deliveryHeld` records; at plan time
  ~7785-7850, ~9018, ~10509, ~14039) is deleted. The chat-only turn-end test's notice rows become mail rows.
- `src/plugins/chat/main/open-sessions.test.ts` — the `deliveryHeld` rows are deleted; a row added to the reader's
  table: a saved message carrying `mail` or `notice` is dropped and the rest of the queue kept.
- `src/plugins/chat/main/start.test.ts` — the `chat.sendTo` tests and the `held` helper (~714) are deleted; the
  exports test no longer lists `hold`, `release`, `oweNotice`, `takeInNotice`.
- `src/plugins/chat/page/entry-list.test.ts` — the notice and frame rows of the `shownEntry` and entry-input tests
  become rows of one table: envelope-only and mixed text, on a chat-only and an ordinary row, asserting the shown
  text and the `mail` rows; the queued input row asserts `mail` from the queued text.
- `src/plugins/chat/page/chat-commands.test.ts` — the `putBack` frame rows are deleted.
- `src/plugins/chat/page/chat-state.test.ts` — the `canPullBack` row with a notice becomes one with `mail`.
- `src/plugins/chat/layouts/default/layout.test.ts` — a user turn with an event mail row and an agent's: one row
  each, collapsed, the event's carrying `chat-mail-row--event`, the body drawn only once opened; the `from` Tag test
  is replaced by it.
- `src/plugins/agent-commands/main/tools.test.ts` — the three `chat.sendTo` rows (~190, ~206, ~310) and the
  `chat.sendTo` entry of `COMMANDS` are deleted.
- `src/plugins/mailbox/main/chat-transport.test.ts` — 05's cases kept; its notice id and kind mapping rows become one
  table row per batch shape asserting the written `mail` notes (an agent's item, a copy, an app event, two items in
  order) and that no `notice` is written.
- `src/plugins/chat/main/chat-sessions.test.ts` also gains one row: a send prefix with mail leading a typed message
  writes the plain prefix texts, the mail text, `[end of messages]` and the typed text, in that order; a prefix with
  mail leading a mail message writes no end line.
- `src/plugins/chat/contract.test.ts` — any case naming a removed member is deleted.

Deferred to 17 (live): the mail row look and the user's sign-off; a chat-only manager row drawing nothing of a
mail-only turn; a message delivered into a running turn showing `delivered` with that turn's number; an app restart
with mail queued in chat neither losing nor doubling it; a queued mail row in the dock drawing as a mail row that
cannot be pulled back.

Done when: `npm run typecheck`, `npm run lint` (layers, boundary, changelog) and the tests above pass;
`grep -rnE "MessageNotice|NoticeKind|NOTICE_KINDS|NoticedText|noticed\b|oweNotice|takeInNotice|noticeSent|noticeTakenIn|noticesOnly|noticeTurnReply|deliveryHeld|isDeliveryHeld|HeldMessage|frameAgentMessage|readAgentFrame|frameNotice|readNotices|unwrapNotices|notice-frame|notice-turns|agent-frame|SEND_TO_SUMMARY_MAX|chatSendToCommand|chat\.sendTo" src scripts --include='*.ts' --include='*.mts' --include='*.js'`
prints only `src/plugins/claude-code/main/session-fold.ts`'s own `HeldMessage` lines and, under
`src/plugins/chatroom/`, lines 12 deletes.
Commit:    one commit for the group

## Proof

Commit 4fac3ce18 · proof: diff read of contracts, mail-turns, sender-name and tools; wave-4 typecheck and lint clean after the layout test's fixtures moved to module scope (in 4fac3ce18) · concerns: chat and mailbox run fails 2: chat-sessions mail_Queued_LeftOutOfTheSaveAndNotPulledBack (saved undefined) and chat-transport 'maps a row with no chat state to null' (stateOf returns idle) — for the test gate; forgetWritten then a replayed no-record drop can fire mailReturned twice; chat-state.test has no canPullBack row; clear()'s contract comment on mail reads garbled; odd comment wraps
