# 13 — Auto-retro reads the mailbox

Status: done
Type: Task
Rung: deep · changes the request file's message shape, a data format the `ai` repo's retro digest (14, 18) reads, and carries a low-confidence live check
Wave: 3 · Depends on: 04, 05
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/auto-retro/main/request-file.ts`
- modify `src/plugins/auto-retro/main/start.ts`
- modify `src/plugins/auto-retro/manifest.ts`
- test `src/plugins/auto-retro/main/request-file.test.ts`
- test `src/plugins/auto-retro/main/start.test.ts`

Consumes:
- `MailboxMainExports.messagesOf(rowId: string, until: number): Promise<readonly RowMail[]>` and `mailboxMainKey` ← 05
  (declared in 04's `src/plugins/mailbox/contract.ts`)
- `RowMail` ← 04, read as `{ message: MailMessage; receipts: readonly Receipt[] }`: every message the row sent or was
  sent (a manager's copies included) at or before `until`, oldest first, each with every receipt written for it
- `MailMessage`, `Sender`, `MailRef`, `Receipt`, `ReceiptState`, `EventData` ← 04
- `editableTitle`, `sessionsRowsSlot` (tree, `src/plugins/sessions/contract.ts`)

Produces:
- `interface RequestMessage` in `src/plugins/auto-retro/main/request-file.ts`, the request file's per-message shape
  below (the `ai` repo's `digest.py` reads it; 14)
- `retroRequest(item: RetroItem, mail: readonly RowMail[]): RetroRequest` and
  `createRequestFiles(...).write(item: RetroItem, mail: readonly RowMail[]): Promise<boolean>` in the same file;
  `createRequestFiles(data, log)` keeps its signature

## What changes

Today auto-retro reads `chatroom.messagesOf(item.rowId, Date.parse(item.until))` (`start.ts` ~476-488, failure logs
`chatroom messages not read`) and writes each `RoomMessage` into the request file as
`{ at, from, fromUser, to, kind, body }` (`request-file.ts` `requestMessage`). The manifest depends on `chatroom`.

After this task:

- `start.ts`: `const mailbox = api.dependency(mailboxMainKey)` in place of `chatroom` (~175); `requestMessages`
  returns `readonly RowMail[]` from `mailbox.messagesOf(item.rowId, Date.parse(item.until))`; its failure log reads
  `retro request of <hosts>: mailbox messages not read: <error>`; its comment names the mailbox's rule (what the row
  sent or was sent, copies included). The `RoomMessage` and `chatroomMainKey` imports go. Recipient titles come from
  `message.toTitles` (send-time titles, always present), so a closed worker's retro still names its correspondents.
- `manifest.ts`: `dependsOn.main` becomes `['chat', 'sessions', 'contributions', 'mailbox']`; the comment's
  "`chatroom` for a row's messages" becomes "`mailbox` for a row's messages".
- `request-file.ts`: the `RoomMessage` import goes; `RequestMessage` becomes the shape below, mapped from each
  `RowMail` in the order `messagesOf` returns; `RequestSession.messages` keeps its name and holds the same list for
  each host id, as today. `RetroRequest.version` stays `1`.

The request file's message (`RequestMessage`), every field always present:

| Field | Value |
|---|---|
| `id` | `message.id` |
| `at` | `message.at` as ISO 8601 UTC |
| `from` | an agent sender's `title` (its title at send time); an app sender's `app:<plugin>` |
| `fromRow` | an agent sender's `rowId`; null for an app sender |
| `fromAgent` | an agent sender's `agentId` (a subagent); null otherwise |
| `to` | `message.toTitles`, in order |
| `toRows` | `message.to` |
| `copy` | true when the item's row is neither the sender nor in `to` and has a receipt with `copy: true`: it got the message as its manager's copy |
| `kind` | `message.kind` |
| `subject` | `message.subject` |
| `body` | `message.body` |
| `important` | `message.important` |
| `replyTo` | `message.replyTo` |
| `forwardOf` | `message.forwardOf` |
| `refs` | `message.refs` as `{ type, value }` |
| `data` | `message.data` (null for an agent message) |
| `receipts` | each receipt, in log order, as `{ row, state, at, turn, copy, reason }`, `row` its `rowId`, `at` ISO 8601 UTC |

`fromUser` is dropped: a mailbox message is never the user's word (spec § The envelope). The fields the current
digest reads — `at`, `from`, `to`, `kind`, `body` — keep their types and meaning, and the version stays 1, so the
`ai` repo's `digest.py` reads the file before and after 14 lands (the `ai` branch is pushed after the app install).

Decisions:
- The request carries the envelope and the receipts whole, so retro can join a message to the turn that took it in
  and to its replies without reading text (spec § Why, R31.9).
- Version 1 kept, fields only added or dropped where no reader depends on them (`fromUser` reads as false when
  absent in `digest.py:338`).
- Recipient titles are the message's `toTitles`, written at send time (the spec's title rule, as 09 draws them);
  the row ids ride beside them.

GIVEN a worker row that sent a `question` to its manager and got an `answer` WHEN its close queues a retro THEN its
request's `messages` hold both, oldest first, the question's `from` the worker's title, `to` the manager's title,
`toRows` the manager's row id, and each message's receipts with ISO times.
GIVEN a manager row that got a copy of a message between two of its workers WHEN its request is written THEN that
message's `copy` is true.
GIVEN `messagesOf` rejecting WHEN the request is written THEN the run launches with `messages: []` and the log names
`mailbox messages not read`.

Tests:
- `request-file.test.ts`: the `participant`/`message` builders become a `mail(id, fields)` builder of `RowMail`; the
  existing `retroRequest` table keeps its rows (close, clear, asked, manager compaction) with mail fixtures and gains
  rows: an agent message from the row with a subagent id (`fromAgent` set), an app event to the row (`from`
  `app:builds`, `fromRow` null, `data` carried), a copy to a manager row (`copy` true), a recipient the side bar no
  longer holds (`to` still its send-time title), receipts mapped to ISO with `turn` and `reason`. Each row asserts the
  whole `RetroRequest`. Breaks if `copy` is read from the wrong row, a title falls back wrongly, or a receipt time is
  left as epoch ms.
- `start.test.ts`: `fakeDependency(chatroomMainKey, …)` becomes `fakeDependency(mailboxMainKey, …)` with
  `messagesOf` recording into `messageReads` (~294); `answerMessages` answers `RowMail[]`; the case
  `requestFile_MessagesRejected_LaunchesWithNoMessages` (~1934) expects `mailbox messages not read: store closed`;
  the fixtures at ~231 build `RowMail`.

Done when: `npm run typecheck` passes; `grep -rn chatroom src/plugins/auto-retro` prints nothing; the test gate runs
the tests above.
Commit: one commit for the group

Live check, deferred to [17-final-verification.md](17-final-verification.md):
- low-confidence: closing a session that sent and got mail queues a retro whose request file (`auto-retro` plugin data
  `requests/<host id>.json`) holds those messages with envelope fields and receipts, and the `ai` repo's `digest.py`
  (after 14) prints them in its messages section; the two repos meet only there

## Proof

Commit e8d5f96e5 · proof: diff read; wave 3 typecheck and lint pass after d34d3aa65 (fixes) and 86e2e0d49 (oxfmt) · concerns: exports RequestReceipt and types kind as MailKind; receipt order checked: receiptsById appends in log order
