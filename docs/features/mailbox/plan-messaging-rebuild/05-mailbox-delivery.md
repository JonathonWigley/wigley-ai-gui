# 05 — Mailbox delivery, chat transport, hold and app events

Status: done
Type: Task
Rung: deep · crosses chat's turn lifecycle, async delivery and returns, a restart rebuild from disk, and per-row concurrency
Wave: 2 · Depends on: 04
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/mailbox/main/delivery.ts` · test `src/plugins/mailbox/main/delivery.test.ts`
- create `src/plugins/mailbox/main/chat-transport.ts` · test `src/plugins/mailbox/main/chat-transport.test.ts`
- create `src/plugins/mailbox/main/mailbox-service.ts` · test `src/plugins/mailbox/main/mailbox-service.test.ts`
- create `src/plugins/mailbox/main/app-events.ts` · test `src/plugins/mailbox/main/app-events.test.ts`
- create `src/plugins/mailbox/main/demo-steps.ts`
- create `src/plugins/mailbox/main/start.ts` · test `src/plugins/mailbox/main/start.test.ts`
- modify `src/plugins/main.ts` (add `mailboxMainPart` to `mainParts`)

Not touched here: `src/plugins/mailbox/manifest.ts` and `src/plugins/manifests.ts` (04 wrote and listed the manifest,
settings and `reads` included); `scripts/check-layers.mts` (the folder's rules derive from the manifest; no extra entry);
`README.md` and `CHANGELOG.md` (written ahead, plan § Docs written ahead). The tools, the standing instruction, the drive
actions and the self-test are 20.

Consumes:
- every type, `deliveryOf`, `refusalOf`, `managerCopiesOf`, `deliveredText` (`delivered-text.ts`), `guardRefusal`, `MailStore` with `createJsonlMailStore` and `createMemoryMailStore`, `dayOf`, `daysToDelete`, `owedOf`, `lastReceipts`, `openDeadlines`, `viewMailOf`, `mailboxViewsSlot` ← 04
- chat (`src/plugins/chat/contract.ts`, exists): `profileOf`, `sendIntoTurn`, `sendForReview`, `addSendPrefix` with `SendPrefix.noticed`, `delivered` and `returned`, `restored`, `chatSessionSlot` (`running`, `activity`, `userStopped`), events `turnStarted` and `turnFinished`; `MessageNotice` and `NOTICE_KINDS` in `src/contracts/agent.ts`
- sessions (`src/plugins/sessions/contract.ts`, exists): `sessionsRowsSlot`, `titles`, `label`, `editableTitle`, event `ended`
- `managersStateSlot` in `src/plugins/managers/contract.ts` (read as a slot; `LinesState` is the type the mailbox holds it as)

Produces:
- `createDeliveryQueue(deps: DeliveryQueueDeps): DeliveryQueue & Disposable` in `delivery.ts`, `interface DeliveryQueue { owe(rowId: string, mail: OwedMail): void; hold(rowId: string): void; release(rowId: string): Promise<number | null>; heldCount(rowId: string): number | null; read(rowId: string): readonly OwedMail[]; drop(rowId: string, reason: string): void; kick(): void }`
- `createChatTransport(deps: ChatTransportDeps): Transport & Disposable` in `chat-transport.ts`
- `createMailboxService(deps): MailboxService` in `mailbox-service.ts`, `interface MailboxService { send(request: SendRequest): Promise<SendResult>; byKey(sender: Sender, key: string): number | null; message(id: number): MailMessage | null; visibleTo(rowId: string, id: number): boolean; conversation(id: number): readonly MailMessage[]; read(rowId: string): readonly OwedMail[]; latestFrom(rowId: string, from: { rowId: string; subagents: boolean }, max: number): readonly MailMessage[]; messagesOf(rowId: string, until: number): readonly RowMail[]; view(rowId: string): MailView; titleOf(rowId: string): string; liveRows(): readonly string[] }` — 20's tools call it. `latestFrom` serves `read_messages` `from` (20): the messages `from.rowId` sent `rowId`, recorded ones included, newest first, at most `max`, marking nothing read; with `subagents` true, the messages `rowId`'s own subagents sent it (`from.agent.rowId === rowId`, `agentId` non-null), else the main agent's of `from.rowId` (`agentId` null)
- `startAppEvents(deps): Disposable` in `app-events.ts` (the `question-unanswered` timer; `claim-conflict` is the board's own send, 19)
- `mailboxMainPart: MainPart<typeof mailboxManifest>` in `start.ts` (`MainApi<typeof mailboxManifest, ChannelShape, MailboxMainEvents, …>`: no channel of its own), exporting `MailboxMainExports`, emitting `receipt`, publishing `mailbox.views`
- demo step id `mailbox.traffic` in `demo-steps.ts`

Decisions:
- **Layers of the plugin.** `mailbox-service.ts` is the deep module: send (resolve copies, policy, store, receipts),
  reads, views and the key index, over a `MailStore`. `delivery.ts` owns when (the per-row queue, the hold, batching)
  over the `Transport` seam; `chat-transport.ts` is the one adapter and the only file that names chat. `start.ts` wires
  them. Tests drive `delivery.ts` (`DeliveryQueue`; 04's `Delivery` is the policy's class type) through a fake `Transport` built in the test, and `mailbox-service.ts` over the memory
  store; the chat adapter gets its own small suite over a fake of chat's exports.
- **Send** (`MailboxService.send`), in order: a `key` already used by the same sender (an agent by `rowId` and
  `agentId`, an app sender by its plugin id, so 08's `build:` keys store once after a restart) returns the first id
  with no new message; for an agent sender, `refusalOf` against `managers.state` then
  `guardRefusal`; a `replyTo` or `forwardOf` naming no loaded message is refused (`no message #<id>`); app senders skip
  reporting lines and guards. Then `subject = firstLine(body, 200)`, `toTitles` by `titleOf` at send time, `copies =
  managerCopiesOf(...)` for an agent sender (else `[]`), id from `store.nextId()`, `at` from `clock.now()`, the message
  appended, and per recipient (copies with `copy: true`) one receipt: `recorded` for a `record` delivery, `dropped`
  (reason `closed`) for a row not in `liveRows()`, `held` for a held row, else `queued`, followed by `delivery.owe`. Every
  receipt is appended to the store and emitted as `mailbox.receipt`, in that order, then the touched rows' views are
  republished.
- **What a sender learns** (`SendResult.receipts`, plan.md § File Structure, Receipts): the promise resolves once every
  recipient, copies included, has a receipt in `FINAL_RECEIPT_STATES` (`delivered`, `read`, `recorded`, `dropped`),
  with each recipient's first such receipt, in `to` then `copies` order. `returned` is never final: a message chat
  hands back is owed again at the front of the row's queue (Delivery rules), so the sender waits on through returns,
  as it waits through `queued` and `held`. The promise never rejects; at dispose it stays pending (the app is quitting, and the restart owes the
  mail again).
- **Recipient states** come from `Transport.stateOf`: chat's adapter maps `profileOf(row) === null` to `null` (no
  transport: terminal rows, as `src/plugins/chatroom/main/delivery.ts` skips them), `running === false` with
  `userStopped` to `user-stopped`, `running === false` to `resting`, `activity === 'idle'` to `idle`, and any other
  activity (`working`, `waiting`) to `in-turn`.
- **Delivery rules** (`delivery.ts`), per row, one delivery in flight at a time (a `createSerialQueue` per row); owed
  mail is kept in send order; a batch is every owed item of the row not in flight:
  - held row, or a row with no transport: nothing goes out. `read_messages` (20) takes owed mail through `read`, which
    writes `read` receipts; `read` returns items only for a row with no transport that is not held, and nothing for a
    held row (the stop hold stands) or a row the app delivers to (an item in flight is never read twice).
  - an owed `interrupt` item: `in-turn` → `deliver(row, batch, 'into-turn')`; taken → `delivered` with the turn; not
    taken → `start-turn` at once when the row is idle by then, else it waits for the turn's idle end. `idle` or
    `resting` → `deliver(row, batch, 'start-turn')` (chat starts a resting row's process). `user-stopped` → nothing
    starts it: the batch waits and leads the row's next turn through the lead reader.
  - `next-turn` items wait; they join any batch that goes out for the row, and lead any turn-starting write through
    the lead reader (`Transport.addLead`, registered once). The reader returns null for a held row, a row with
    nothing owed, and a row with a batch in flight.
  - at `onTurnEnd(row, 'idle')`: when an `interrupt` item is owed, the whole batch goes `start-turn`. At `'rested'`
    (the process ended): nothing restarts the row; owed mail waits for the next interrupt send to it or its next turn.
  - a batch not taken (`{ taken: false }`, a lead `returned()`, or a thrown `deliver`, logged) goes back to the front of
    the row's owed mail with one `returned` receipt per item. It is not retried at once (an agent that drops every
    message would loop): it waits for the row's next trigger, a later send to it, its idle turn end, `release`, or
    `kick` at start.
  - `sessions.ended` for a row drops its owed mail (`dropped`, reason `closed`) and ends its hold.
- **Turn numbers.** `into-turn`: the row's latest `turnStarted.turn` the adapter heard. `start-turn`: the turn
  `sendForReview` resolves with; null means not taken. `lead`: the adapter notes the row's latest turn when chat reads
  the prefix; at `delivered()` it takes a later `turnStarted` turn already heard, else waits for the row's next
  `turnStarted`. The worker reads `chat-sessions.ts` for the order of the prefix's `delivered` call and `turnStarted`,
  and records it in the Proof.
- **Chat calls this wave uses**, so task 10 replaces exactly these: `sendIntoTurn` (into-turn), `sendForReview`
  (start-turn, for its turn number and its no-requeue on a drop), `addSendPrefix` with `noticed`, `delivered`,
  `returned` (lead), `MessageNotice` on `UserMessage.notice` and `NoticedText.notice` (chat draws the batch as a notice
  until 10), `profileOf`, `chatSessionSlot`, `restored`, events `turnStarted` and `turnFinished`. Not used:
  `send`, `oweNotice`, `takeInNotice`, `noticeSent`, `noticeTakenIn`, `hold`, `release` — taken-in comes from each
  call's own result. One write carries a whole batch: `text` is each item's `deliveredText` joined by a blank line;
  `notice` is `{ id: 'mailbox:' + ids joined by ',', from: the first item's sender title or app:<plugin> (`several`
  when the batch has two senders), kind: the first item's kind when it is in `NOTICE_KINDS`, `stopped` for
  `worker-stopped`, else `note`, summary: the subjects joined ` · ` and cut by `firstLine(…, 200)` }`.
- **The stop hold.** `hold(row)` adds the row to `holds.json` (written at once) and marks each owed item `held`;
  `heldCount` is the row's owed count while held, else null; `release(row)` removes it, writes `holds.json`, resolves
  with the count that was waiting (null when not held), and delivers: at once (`start-turn`) when the row is idle or
  resting, else from the running turn's idle end. Holds load from `holds.json` at start, so a quit and a process end
  keep them; `sessions.ended` ends one. The managers plugin calls these in 06.
- **Start and restart.** At start: load the store; build the key index and owed mail with `owedOf`; wait for
  `chat.restored()`; write `dropped` (reason `closed`) for owed mail of rows not in `sessions.rows`, and `recorded`
  for a `record` message with no receipt; then `kick()` every row with owed mail, so an `interrupt` owed to a restored
  resting row starts its process. Retention runs once at start, after the rebuild, and every 24 hours by
  `services.timers`, with `owedDays` the `dayOf` of every message owed to a row in `sessions.rows`.
- **Title rule.** `titleOf(row)` is `editableTitle(titles)`, else `sessions.label`, else `session <rowId>` (the rule
  of the chatroom's `roster.ts` `mainName`): the one title every `toTitles`, envelope and 20's recipient resolution
  uses.
- **Store failures in `send`.** A rejected `nextId` or `appendMessage` returns `{ ok: false, refusal: 'not stored:
  <error>' }`, logged, and nothing is delivered; a rejected receipt append is logged and delivery goes on (a message
  with no receipt is owed at the next start).
- **`question-unanswered`** (`app-events.ts`): at start and after every send, the open deadlines (`openDeadlines`)
  are rescheduled on one timer for the earliest `due`, its delay capped at 24 hours (a timer past 2^31−1 ms fires at
  once): a capped timer only reschedules; when one passes, the service sends `{ from: { app: 'mailbox' },
  kind: 'question-unanswered', to: deadline.to, body: 'No answer to #<id> by its deadline. You said you would: <onNoAnswer>' (the second sentence left out when `onNoAnswer` is null), data: { kind, questionId, onNoAnswer } }`.
  Sent events are in the log, so a restart never sends one twice.
- **`claim-conflict`** is not the mailbox's: the board sends it through `send` as `app:board` (19), and the mailbox
  treats it as any app event.
- **Views.** After each receipt or send, `mailbox.views` is republished for the sender, every recipient, and the
  manager of each of those rows, as `{ mail: viewMailOf(…), held: heldCount(row), replies: {} }`; a hold or release
  republishes the row; at start, every row in `sessions.rows`; a closed row's key is deleted at `sessions.ended`. 09
  fills `replies` from its reply keeper in this `start.ts`.
- **Exports.** `send` is `MailboxService.send`; `messagesOf(row, until)` lists every message the row sent, was sent or
  was copied at or before `until`, with all its receipts, oldest first; `hold`, `release`, `heldCount` as above.
- **Demo store swap** (`demo-steps.ts`, pattern: `src/plugins/chatroom/main/demo-steps.ts` with `demo-rooms.ts`, and
  the managers demo that publishes in place of the real state in `src/plugins/managers/main/start.ts`): the step
  `mailbox.traffic` launches two demo sessions (`context.launchSession`), then holds a second `MailboxService` and
  `DeliveryQueue` over `createMemoryMailStore()` and the same chat transport for the stage's length. While held, a send
  whose sender row or any recipient is a stage row goes to the stage's service, and those rows' views come from it;
  nothing of the stage reaches the data folder. The step seeds a `question` from the first session to the second,
  its `answer` with `replyTo`, and a `progress` note, through the stage service with agent senders; `dispose` drops
  the held service and deletes the stage rows' view keys.
- **Lifecycle.** `dispose` stops the timers, disposes the transport's registrations and the delivery, and awaits
  `store.settled()`; a delivery outcome that lands after dispose writes nothing.

GIVEN a manager in a running turn and a worker's `question` to it WHEN the send runs THEN the question goes into the turn and its receipt is `delivered` with that turn's number
GIVEN a worker's `note` to a peer and the manager idle WHEN the copy is owed THEN nothing starts the manager, and the copy leads the manager's next turn-starting write
GIVEN a held manager with two owed messages WHEN `release` runs while it is idle THEN it resolves 2 and one `start-turn` batch carries both in send order
GIVEN mail owed to a resting row on disk WHEN the app starts and chat's restore settles THEN the row's process is started with the batch as its first message
GIVEN a batch the turn drops WHEN `deliver` resolves `{ taken: false }` THEN each item gets `returned` and goes ahead of mail owed since
GIVEN a question between two workers of one manager with `answerBy` 5 and no answer WHEN 5 minutes pass THEN one `question-unanswered` goes to the asker and the manager, and a restart sends none again

Tests (vitest, fake timers for every wait, tables where a rule has cases):
- `delivery.test.ts` — `describe('createDeliveryQueue')` over a fake `Transport` built in the test whose `stateOf` and `deliver` the test sets: one table of state × delivery class → the transport call made (`into-turn`, `start-turn`, none) and the receipts written: `in-turn`/`idle`/`resting`/`user-stopped`/no transport/held × `interrupt`/`next-turn`. Separate `it`s: an into-turn not taken while the row turned idle goes `start-turn`; a returned batch goes to the front; an idle row whose `start-turn` was not taken, with nothing else happening, has the
transport called once; `read` on a held row and on a row with a transport returns nothing; batching in send order across three sends during one in-flight delivery (a deferred promise holds the first); `release` counts and delivers; `onTurnEnd('rested')` starts nothing; `drop` on `sessions.ended`. Break: a next-turn item that starts a turn, a lost returned item, two deliveries in flight for one row.
- `mailbox-service.test.ts` — over `createMemoryMailStore()` and fake clock: the send pipeline in one table (agent refused by a reporting line, by a guard, an unknown `replyTo`, a rejected `appendMessage` returning
`not stored: …` with nothing owed, a `key` retry returning the first id, an app sender to a worker of another manager passing unchecked); a worker-to-peer send writes the message with `copies` and a `queued` copy receipt; a `progress` gets `recorded`; a send to a closed row gets `dropped`; the `receipts` promise table: `delivered` settles it, a `returned` then `delivered` settles it once with the `delivered` receipt, a copy still `queued` keeps it pending; an app sender's repeated `key` returns the first id; `latestFrom` (a row's main agent, own subagents, `max`, nothing marked read); `messagesOf` respects `until`.
- `chat-transport.test.ts` — over a fake of the chat exports listed in Consumes: the `stateOf` mapping table; `into-turn` uses `sendIntoTurn` and reports the latest `turnStarted` turn; `start-turn` uses `sendForReview` and maps null to not taken; the lead reader's `delivered` before and after the `turnStarted` it belongs to reports that turn; the batch notice's id and kind mapping rows (`question`, `worker-stopped`, `answer`).
- `app-events.test.ts` — fake timers: a deadline fires once with the pinned body and `to`; an `answer` before the deadline cancels it; two deadlines fire in due order.
- `start.test.ts` — one test of the restart rebuild through the part over a memory store pre-filled with an owed `interrupt` to a resting row and a `held` row from `holds.json`: after `restored()` settles, the resting row gets one `start-turn` and the held row none. Pattern for starting a main part in a test: `src/plugins/chatroom/main/start.test.ts`.

Done when: `npm run typecheck`, `npm run lint` and the test gate runs the tests above; `npm run selftest -- --plugin demo` passes with `mailbox.traffic` registered.
Live checks, deferred by name to `17-final-verification.md`: interrupt into a running turn; a resting row started by a message; restart keeps owed mail; the stop hold and release; a `next-turn` copy leading the manager's next turn; `question-unanswered` after `answerBy`; (`app-events.test.ts`, not live: an `answerBy` of 50 000 minutes sends
nothing at 24 hours and fires at its `due`); the demo step leaves no files in the mailbox's data folder.
Commit: one commit for the group

## Proof

Commit d3cd507c9 · proof: diff read: Produces present (createDeliveryQueue, createChatTransport, createMailboxService, startAppEvents, mailboxMainPart, mailbox.traffic, main.ts); typecheck and lint pass after oxfmt 4c82df293 · concerns: lead batch hangs in flight if chat's write throws after reading the prefix (chat-sessions.ts never calls returned); a lead returned() after taken() is ignored (10 replaces the path); into-turn receipts report turn 0 when no turnStarted heard; start.test.ts vi.mocks ./jsonl-mail-store; visibleTo reuses viewMailOf since 04's isInView is private; new no-useless-spread warning chat-transport.ts:154
