# 04 — Mailbox model, store and policy

Status: done
Type: Batch
Rung: deep · adds the mailbox contract, the `Transport` seam and the store interface that 05, 20, 06–10, 13 and 14 consume, and a new on-disk format with a crash-safe id allocator and one serial write queue
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/mailbox/contract.ts`
- create `src/plugins/mailbox/main/policy.ts` · test `src/plugins/mailbox/main/policy.test.ts`
- create `src/plugins/mailbox/main/reporting-lines.ts` · test `src/plugins/mailbox/main/reporting-lines.test.ts`
- create `src/shared/mail-envelope.ts` · test `src/shared/mail-envelope.test.ts`
- create `src/plugins/mailbox/main/delivered-text.ts` · test `src/plugins/mailbox/main/delivered-text.test.ts`
- create `src/plugins/mailbox/main/guards.ts` · test `src/plugins/mailbox/main/guards.test.ts`
- create `src/plugins/mailbox/main/mail-store.ts` (the store interface and the day-file names)
- create `src/plugins/mailbox/main/jsonl-mail-store.ts` · test `src/plugins/mailbox/main/jsonl-mail-store.test.ts`
- create `src/plugins/mailbox/main/memory-mail-store.ts` · test `src/plugins/mailbox/main/memory-mail-store.test.ts`
- create `src/plugins/mailbox/main/mail-store.test-support.ts` (the contract suite both adapters run)
- create `src/plugins/mailbox/main/retention.ts` · test `src/plugins/mailbox/main/retention.test.ts`
- create `src/plugins/mailbox/main/owed.ts` · test `src/plugins/mailbox/main/owed.test.ts`
- create `src/plugins/mailbox/main/question-deadlines.ts` · test `src/plugins/mailbox/main/question-deadlines.test.ts`
- create `src/plugins/mailbox/main/views.ts` · test `src/plugins/mailbox/main/views.test.ts`
- create `src/plugins/mailbox/manifest.ts` · modify `src/plugins/manifests.ts` (add `mailboxManifest` to `builtInManifests`)

Nothing here starts: 05 adds `main/start.ts` and its line in `src/plugins/main.ts`. The manifest lands here because
`scripts/check-layers.mts` fails on a folder under `src/plugins/` with no `manifest.ts`, or one `manifests.ts` does not
list (`readPluginFolder`, `checkCompositionRoots`), and derives the folder's import rules from the manifest's
`dependsOn` and `reads`. No `PLUGIN_EXTRAS` entry is needed: no mailbox file imports a package, and the contract
imports only `src/contracts`.

Consumes: `firstLine(text, max)` in
`src/shared/first-line.ts` (exists) · `Files` and `readIfPresent` in `src/contracts/files.ts` (exist) ·
`createSerialQueue` in `src/shared/serial-queue.ts` (exists) · `isJsonObject` in `src/shared/json.ts` (exists, main
layer only; the contract imports nothing from `src/shared`)

Produces (in `src/plugins/mailbox/contract.ts` unless named):
- `type AgentKind = 'question' | 'answer' | 'blocker' | 'handoff' | 'result' | 'decision' | 'progress' | 'note'` and `AGENT_KINDS` (the same list as a const array, for the tool's enum)
- `type EventKind = 'worker-stopped' | 'worker-ended' | 'worker-stalled' | 'form-handoff' | 'review-reminder' | 'role-changed' | 'link-changed' | 'build-finished' | 'question-unanswered' | 'claim-conflict'`
- `type MailKind = AgentKind | EventKind`
- `interface LinesState { managers: Readonly<Record<string, unknown>>; workers: Readonly<Record<string, string>> }` — the part of `managers.state` the mailbox reads, declared here so no mailbox file imports `managers` (`ManagersState` is assignable to it)
- `interface AgentSender { rowId: string; agentId: string | null; title: string }`; `type Sender = { agent: AgentSender } | { app: string }`
- `interface MailRef { type: 'file' | 'branch' | 'commit' | 'plan' | 'message'; value: string }`
- `type EventData` — discriminated by `kind`, one record per `EventKind`, exactly as plan.md § File Structure pins them
  (06, 07, 08, 19 and 05 fill them):
  - `interface StoppedWorker { rowId: string; title: string; project: string; workflow: string | null; stage: string | null; replyLines: readonly string[]; hookLines: readonly string[] }`
  - `{ kind: 'worker-stopped'; worker: StoppedWorker; needsManager: boolean; waitingOn: 'open-form' | 'own-work' | null }`
  - `{ kind: 'worker-ended'; worker: StoppedWorker }`
  - `{ kind: 'worker-stalled'; worker: StoppedWorker; minutes: number; running: number }`
  - `{ kind: 'form-handoff'; roundId: string; ownerRowId: string; stop: 'before-user' | 'after-user' }`
  - `{ kind: 'review-reminder'; rounds: readonly { roundId: string; workerRowId: string; heading: string }[] }`
  - `{ kind: 'role-changed'; role: string | null; isManager: boolean }`
  - `{ kind: 'link-changed'; managerRowId: string | null; managerTitle: string }`
  - `{ kind: 'build-finished'; stage: 'failing' | 'ended' | 'set-ended'; backendId: string; gameId: string; setRunId: string | null; builds: readonly { buildId: string; result: 'success' | 'failure' | 'cancelled' | null }[] }` (the result union is `BuildResult` of `src/plugins/builds/contract.ts` written out: `builds` depends on `mailbox`, so this contract cannot import it)
  - `{ kind: 'question-unanswered'; questionId: number; onNoAnswer: string | null }`
  - `{ kind: 'claim-conflict'; rowIds: readonly [string, string]; target: string }`
  A task that needs another field reports it as a contract change.
- `interface MailMessage { id: number; at: number; from: Sender; to: readonly string[]; toTitles: readonly string[]; copies: readonly string[]; kind: MailKind; subject: string; body: string; refs: readonly MailRef[]; important: boolean; replyTo: number | null; forwardOf: number | null; answerBy: number | null; onNoAnswer: string | null; key: string | null; data: EventData | null }`
- `interface SendRequest` — `Omit<MailMessage, 'id' | 'at' | 'subject' | 'toTitles' | 'copies'>`
- `type SendResult = { ok: true; id: number; receipts: Promise<readonly Receipt[]> } | { ok: false; refusal: string }` — `receipts` resolves once every recipient, copies included, has a receipt in `FINAL_RECEIPT_STATES`, with each recipient's first such receipt, in `to` then `copies` order (05 settles it; plan.md § File Structure, Receipts)
- `type Delivery = 'interrupt' | 'next-turn' | 'record'`
- `type ReceiptState = 'queued' | 'held' | 'delivered' | 'returned' | 'read' | 'recorded' | 'dropped'` and `FINAL_RECEIPT_STATES` (`delivered`, `read`, `recorded`, `dropped`)
- `interface Receipt { messageId: number; rowId: string; state: ReceiptState; at: number; turn: number | null; copy: boolean; reason: string | null }`
- `interface RowMail { message: MailMessage; receipts: readonly Receipt[] }`
- `interface OwedMail { message: MailMessage; copy: boolean; forwarded: MailMessage | null }`
- `type RecipientState = 'in-turn' | 'idle' | 'resting' | 'user-stopped'`
- `type TransportOutcome = { taken: true; turn: number } | { taken: false }`
- `interface LeadBatch { mail: readonly OwedMail[]; taken(turn: number): void; returned(): void }`
- `interface Transport { stateOf(rowId: string): RecipientState | null; deliver(rowId: string, batch: readonly OwedMail[], mode: 'into-turn' | 'start-turn'): Promise<TransportOutcome>; addLead(read: (rowId: string) => LeadBatch | null): Disposable; onTurnEnd(listener: (rowId: string, how: 'idle' | 'rested') => void): Disposable }`
- `interface MailView { mail: readonly RowMail[]; held: number | null; replies: Readonly<Record<string, string>> }` — `mail` the row's newest `VIEW_MAIL_MAX` messages, oldest first, bodies whole, each with all its receipts; `held` the stop hold's waiting count, null while no hold is up (05 fills it from the hold); `replies` message id (as a string key) → the session's reply in a turn that mail alone started (09's reply keeper fills it; 05 publishes `{}`)
- `interface MailboxMainExports { send(request: SendRequest): Promise<SendResult>; messagesOf(rowId: string, until: number): Promise<readonly RowMail[]>; hold(rowId: string): void; release(rowId: string): Promise<number | null>; heldCount(rowId: string): number | null }`
- `interface MailboxMainEvents extends EventShape { receipt: Receipt }`
- `const mailboxMainKey: DependencyKey<MailboxMainExports, 'main', 'mailbox'>`; `const mailboxViewsSlot: KeyedSlotKey<MailView, 'main', 'mailbox'>` with id `mailbox.views`
- `policy.ts`: `deliveryOf(message: MailMessage, copy: boolean): Delivery`
- `reporting-lines.ts`: `refusalOf(from: AgentSender, to: readonly string[], lines: LinesState, titleOf: (rowId: string) => string): string | null` and `managerCopiesOf(from: AgentSender, to: readonly string[], lines: LinesState): readonly string[]`
- `src/shared/mail-envelope.ts` (shared, so chat's main and page read envelopes without importing the mailbox, which depends on chat; `src/shared` may import only `src/contracts`, so it takes no mailbox type): `interface EnvelopeHeader { id: number; kind: string; copy: boolean; app: boolean; from: string; to: readonly string[]; time: string; forwarding: boolean }` (`from` an agent's title, or `app:<plugin>` when `app`; `to` the recipients' titles, filled on a copy line only; `time` `HH:MM`), `envelopeTime(at: Date): string`, `envelopeLine(header: EnvelopeHeader): string`, `parseEnvelopeLine(line: string): EnvelopeHeader | null`, `MAIL_END_LINE = '[end of messages]'`, `readEnvelopes(text: string): { before: string; mail: readonly { header: EnvelopeHeader; body: string }[]; after: string }`
- `delivered-text.ts`: `headerOf(message: MailMessage, copy: boolean, forwarding: boolean): EnvelopeHeader` and `deliveredText(mail: OwedMail): string`
- `guards.ts`: `interface GuardLimits { bodyCap: number; sendsPerMinute: number }`, `DUPLICATE_WINDOW_MS = 120_000`, `guardRefusal(request: SendRequest, history: readonly MailMessage[], now: number, limits: GuardLimits): string | null`
- `mail-store.ts`: `interface MailStore { load(): Promise<{ messages: readonly MailMessage[]; receipts: readonly Receipt[]; holds: readonly string[] }>; nextId(): Promise<number>; appendMessage(message: MailMessage): Promise<void>; appendReceipt(receipt: Receipt): Promise<void>; writeHolds(rowIds: readonly string[]): Promise<void>; days(): Promise<{ messages: readonly string[]; receipts: readonly string[] }>; deleteDays(days: { messages: readonly string[]; receipts: readonly string[] }): Promise<void>; settled(): Promise<void> }`, `dayOf(at: number): string` (local `YYYY-MM-DD`), `MESSAGES_FOLDER = 'messages'`, `RECEIPTS_FOLDER = 'receipts'`, `SEQUENCE_FILE = 'sequence.json'`, `HOLDS_FILE = 'holds.json'`
- `jsonl-mail-store.ts`: `createJsonlMailStore(deps: { files: Pick<Files, 'read' | 'write' | 'append' | 'list' | 'deleteFile'>; log: PluginLog }): MailStore`
- `memory-mail-store.ts`: `createMemoryMailStore(): MailStore`
- `retention.ts`: `daysToDelete(input: { messageDays: readonly string[]; receiptDays: readonly string[]; today: string; keepDays: number; owedDays: ReadonlySet<string> }): { messages: readonly string[]; receipts: readonly string[] }`
- `owed.ts`: `owedOf(messages: readonly MailMessage[], receipts: readonly Receipt[]): ReadonlyMap<string, readonly OwedMail[]>` and `lastReceipts(receipts): ReadonlyMap<string, Receipt>` keyed `<messageId>\n<rowId>`
- `question-deadlines.ts`: `interface QuestionDeadline { questionId: number; due: number; to: readonly string[]; onNoAnswer: string | null }`, `openDeadlines(messages: readonly MailMessage[]): readonly QuestionDeadline[]`
- `views.ts`: `viewMailOf(rowId: string, messages: readonly MailMessage[], receipts: readonly Receipt[], lines: LinesState): readonly RowMail[]`, `VIEW_MAIL_MAX = 200` (05 builds each row's `MailView` from it)

Pinned values — the manifest (`definePlugin` from `src/shared/define-plugin.ts`, shaped as
`src/plugins/chatroom/manifest.ts`):
- `id: 'mailbox'`, `label: 'Mailbox'`, `description: 'One addressed send for every message an agent or the app sends a session: kept on disk, labelled with its sender, delivered by kind.'`
- `dependsOn: { main: ['sessions', 'chat'], page: [] }`, `reads: { main: ['managers'], page: [] }` (managers for `managers.state`, read with no start order). The mailbox never reads the board: the board sends `claim-conflict` itself through `send` (19).
- `settings: { bodyCap: 32000, sendsPerMinute: 10, keepDays: 30 }`
- `settingInfo`: `bodyCap` — label `Message length cap`, description `The most characters one message may hold; a longer one is refused and the agent puts the content in a file.`; `sendsPerMinute` — `Messages per minute`, `The most messages one agent may send in a minute; more are refused.`; `keepDays` — `Days kept`, `How many days of messages and receipts stay on disk; a day that still holds a message owed to an open session is kept.`
- `commands: {}`, `themeTokens: {}`; no `demoSkip` (05 registers the demo step). 09 adds the page's commands and scopes.

Decisions:
- Spec terms throughout (`docs/features/mailbox/design.md`); nothing of `src/plugins/chatroom/` is imported or moved (D55). Its files are read for facts only.
- **Fields beyond the spec's message.** `toTitles` (each recipient's title at send time, parallel to `to`) keeps the envelope and the log true after a rename; `copies` (the manager rows a copy went to, from `managerCopiesOf`) makes the copy recipients part of the message line, so a rebuild, a view and `messagesOf` never depend on a receipt file. `answerBy` is whole minutes, as the spec now says; the deadline is `at + answerBy * 60_000`.
- **Policy** (`deliveryOf`), one pure function of the message and the copy flag; the recipient's state is the engine's (05), not policy:
  - a copy: `interrupt` for `question`, `blocker`, `decision`, or any message with `important`; else `next-turn`
  - not a copy: the spec's table — `interrupt` for `question`, `answer`, `blocker`, `handoff`, `result`, `decision`, `worker-stalled`, `worker-ended`, `form-handoff`, `review-reminder`, `build-finished`, `question-unanswered`, `claim-conflict`; `next-turn` for `note`, `role-changed`, `link-changed`; `record` for `progress`; `worker-stopped` is `interrupt` when `data.needsManager`, else `record`
  - `important` raises a `next-turn` kind to `interrupt` on a direct message and on a copy alike; it never makes a `record` kind (`progress`) deliver
- **Reporting lines** (`refusalOf`), from `managers.state` (`workers[row]` is the row's manager; a row in `managers` or with no entry in `workers` has no manager). Rules in order, the first refusal wins, each naming whom to write to:
  - a main agent (`agentId` null) targeting its own row: refused (`write to another session`); a subagent's own row is
    its one allowed target (next rule)
  - a subagent (`agentId` non-null) writes only to its own row: `a subagent writes only to the session that started it: write to "<own title>"`
  - a worker of M writes to M and to rows whose manager is M; a target that is another manager's worker: `"<target>" reports to "<M2>": write to your manager "<M>"`; any other target: `you report to "<M>": write to "<M>" or another of its workers`
  - a row with no manager (a manager included) writes to any row with no manager, and a manager also to its own workers; a target that is another manager's worker: `"<target>" reports to "<M2>": write to "<M2>"`
- **Copies** (`managerCopiesOf`): a main agent that is a worker of M, writing to at least one other worker of M, copies M, unless M is among the targets (it has the original). Subagents never copy. App senders are never checked or copied (05 skips both).
- **Envelope** (`src/shared/mail-envelope.ts`, with `delivered-text.ts` mapping a message to its header). Pinned lines, time `HH:MM` from the `Date`'s local hours and minutes, zero-padded (`envelopeTime`). Every quoted title escapes `\` as `\\` and `"` as `\"`; `parseEnvelopeLine` undoes it:
  - agent: `[#5772 question from "Messaging Rebuild" at 14:02]`
  - copy: `[#5772 question copy from "Form Filter" to "Board Plugin" at 14:02]` (`to` titles joined `", "`, each quoted)
  - app: `[#5772 worker-stopped from app:managers at 14:02]`
  - forward: `[forwarding #5770 blocker from "Form Filter" at 13:40]`
  - forward of an app message: `[forwarding #5771 worker-stopped from app:managers at 13:41]`
  - **Body lines are neutralised.** `deliveredText` prefixes a backslash to any body line (the forwarded original's
    included) that starts `[#`, starts `[forwarding #`, equals `MAIL_END_LINE`, or already starts with a backslash
    followed by one of those; `readEnvelopes` strips exactly that one backslash from each such line of a body. So no
    body text can open a message, end the mail, or read as the user's text (spec § The envelope).
  `deliveredText` is the envelope line, a newline, the body; for a forward, then a blank line, the forwarding line, a newline, the original's body. `readEnvelopes` splits text holding delivered messages (a batch joins them with a blank line) back into headers and bodies: a line `parseEnvelopeLine` reads as a non-forwarding header, at a line start, opens a message; a forwarding line opens nothing and stays inside its forwarder's body (a page reads it with `parseEnvelopeLine`, which sets `forwarding: true`); the text before the first envelope line is `before`; a line equal to `MAIL_END_LINE` ends the last body, and the text after it is `after`; `before` and `after` are `''` when absent.
  **Lead-in layout** (the order chat writes, task 10): the send prefixes' plain texts, then the prefixes' mail texts (each `deliveredText`, joined by a blank line), then `MAIL_END_LINE` on its own line only when non-mail message text follows, then that message text.
- **Guards** (agents only; 05 skips them for app senders), first refusal wins: empty body (`body is empty`); body past `bodyCap` (`body is <n> characters; the cap is <cap>: put the content in a file and send its path in refs`); an `answer` without `replyTo` (`an answer needs replyTo: the id of the message it answers`); `answerBy` or `onNoAnswer` on a kind other than `question`; a body identical to the same agent's (same `rowId` and `agentId`) last message to the same recipient set (order ignored) within `DUPLICATE_WINDOW_MS` (`same as #<id>, sent <n>s ago`); the agent's sends in the trailing 60 seconds at `sendsPerMinute` (`at most <n> messages a minute: send again in <s>s`). A retry with a `key` is settled before the guards, by 05, so it never meets them.
- **Store.** One JSON object per line, `messages/YYYY-MM-DD.jsonl` by the message's `at`, `receipts/YYYY-MM-DD.jsonl` by the receipt's `at`, local dates. Follow the append pattern of `src/plugins/chatroom/main/jsonl-room-store.ts` (a line that fails to parse or validate is skipped and logged by file and 1-based line; the first append after a load or a failed append leads with `\n` in case the last line was cut) and the per-file serial tail of `src/plugins/agents/main/agent-log.ts`; here one serial queue serves every write, so file order is id order. `nextId` reads `sequence.json` (`{ "next": n }`) once, takes `max(next, highest loaded id + 1, 1)`, and writes `next + 1` atomically (`files.write`) before it resolves, so an id is never handed out twice, a gap after a crash being harmless. `holds.json` is a JSON array of row ids, written whole. An unreadable or wrongly shaped `sequence.json` counts as
`next: 1` (the `max` rule then covers it) and is logged `sequence.json unreadable; ids continue from the messages`. An
unreadable or wrongly shaped `holds.json` loads as no holds, is logged `holds.json unreadable; no messages held`, and
is left as it is until the next `writeHolds` (a lost hold is logged, never silent). The memory adapter keeps the same behaviour in maps, with no files, for tests and the demo (05). A record guard validates each line (every field's type, `kind` among the kinds, `data.kind === kind` when `data` is non-null).
- **Owed rebuild** (`owedOf`): each message's recipients are `to` (copy false) and `copies` (copy true); a recipient is owed the message when its last receipt is `queued`, `held` or `returned`, or it has none; owed lists are in id order; `forwarded` is the `forwardOf` message when loaded, else null.
- **Retention** (`daysToDelete`): a messages day is deleted when it is more than `keepDays` before `today` and not in `owedDays` (the days holding a message owed to a live row, which 05 computes from `owedOf` and the live rows); a receipts day is deleted when it is more than `keepDays` before `today` and before the oldest messages day kept, so a kept message keeps its receipts.
- **Question deadlines** (`openDeadlines`): a `question` with `answerBy` is open while no `answer` has `replyTo` equal to its id and no `question-unanswered` event has `data.questionId` equal to it; `due = at + answerBy * 60_000`; `to` is the asker's row (`from.agent.rowId`) followed by the question's `copies` (the manager of two workers). 05 owns the timer.
- **Views** (`viewMailOf`): a row's mail is every message it sent, was sent or was copied, and, for a manager in `lines.managers`, every message to or from a row whose manager it is; the newest `VIEW_MAIL_MAX` of them, returned oldest first, each with all its receipts in log order. Labelling (direction, taken in, unanswered) is the page's (09), read from `from`, `to`, `copies` and the receipts.

GIVEN a worker of M writes a `note` to another worker of M WHEN `managerCopiesOf` and `deliveryOf` run THEN M is copied and the copy is `next-turn`; the same message marked `important` makes the copy `interrupt`
GIVEN messages up to id 41 on disk and `sequence.json` saying 40 WHEN the store loads and hands out an id THEN it is 42 and `sequence.json` then says 43
GIVEN a day 31 days old holding a message owed to a live row WHEN retention runs with `keepDays` 30 THEN that day's messages file is kept, and its receipts file too

Tests (vitest, `it.each` tables, rows built in the test, cap edges from the named constants):
- `policy.test.ts` — `describe('deliveryOf')`: one table, every `MailKind` × copy false, the copy rows for each of `question`, `blocker`, `decision`, `note`, `answer`, `important` rows for `note` (raised) and `progress` (stays `record`), and `worker-stopped` with `needsManager` true and false. Break: a kind moved to the wrong class, the copy rule flipped.
- `reporting-lines.test.ts` — `describe('refusalOf')`: a table over the five rules — subagent to own row (null) and to another row; worker to its manager, to a peer, to another manager's worker, to an unmanaged row; manager to its worker, to another manager, to an unmanaged row, to another manager's worker; unmanaged to unmanaged, to a manager, to a worker; a row to itself. Assert null or the title the refusal names (matched as a substring, not the whole sentence). `describe('managerCopiesOf')`: worker→peer copies M; worker→M and a peer copies none; worker→M only none; subagent none; manager none.
- `src/shared/mail-envelope.test.ts` — `envelopeLine` table: agent, copy, app, a title holding `"` and `\`, each with a time under 10 hours (padding), each read back by `parseEnvelopeLine`; `readEnvelopes` table: a two-message batch with a forward inside the second (ids, kinds, copy flags, bodies), text before the first envelope, an end line with text after, both. Break: an unpadded hour, a copy line without its titles, an unescaped quote, a forward body lost, the user's text after the end line folded into a body.
- `delivered-text.test.ts` — `deliveredText` for a plain message, a copy and a forward; `headerOf` for an agent and an app sender.
- `guards.test.ts` — one table, a valid-request builder with one field varied per row: empty body; `bodyCap` and `bodyCap + 1` characters; `answer` with and without `replyTo`; `answerBy` on a `note`; an identical body to the same recipients in another order at `DUPLICATE_WINDOW_MS - 1` (refused, naming the id) and at `DUPLICATE_WINDOW_MS` (passes); the same body from a subagent of the same row (passes); `sendsPerMinute - 1` earlier sends in the window (passes) and `sendsPerMinute` (refused); the window edge, the oldest
of `sendsPerMinute` earlier sends at 59 999 ms ago (refused) and at 60 000 ms ago (passes).
- `mail-store.test-support.ts` — the contract suite, run by `jsonl-mail-store.test.ts` and `memory-mail-store.test.ts`: append then load returns messages, receipts and holds in order; ids from `nextId` strictly rise across a reload; `days` lists the day files written; `deleteDays` removes only those named. Pattern: `src/plugins/chatroom/main/room-store.test-support.ts`.
- `jsonl-mail-store.test.ts` adds, over `createMemoryFiles` from `src/shared/memory-files.ts`: a cut last line is skipped and logged, and the next append starts on a fresh line; a message at 23:59 and its receipt at 00:01 land in two day files; `sequence.json` behind the files' highest id; an unreadable `sequence.json` and `holds.json` (ids continue, no holds,
both logged, `holds.json` not rewritten by the load). `mail-envelope.test.ts` adds a body holding each of the three
neutralised lines, read back by `readEnvelopes` as one message with its body unchanged, and the app-forward line in the
`envelopeLine` table.
- `retention.test.ts` — table: old and unowed (deleted), old and owed (kept), inside `keepDays` (kept), receipts day older than the oldest kept messages day (deleted) and not older (kept).
- `owed.test.ts` — table over last-receipt states per recipient, copies included, a message with no receipt, and id order across two recipients.
- `question-deadlines.test.ts` — table: no `answerBy` (none), unanswered (due and `to` with the copied manager), answered by an `answer` naming it (none), an `answer` naming another id (still open), already reported by a `question-unanswered` (none).
- `views.test.ts` — one test for a manager row over a small built log (its own send, a worker-to-worker message with its copy, a message between two of its workers, an unrelated message): the full `RowMail` list, oldest first, with its receipts; one row for a worker's view of the same log; the cap at `VIEW_MAIL_MAX` and `VIEW_MAIL_MAX + 1` keeps the newest.

Done when: `npm run typecheck`, `npm run lint` and the test gate runs the tests above. `src/shared/mail-envelope.ts` imports nothing from `src/plugins/`. No file under `src/plugins/mailbox/` imports another plugin's folder (`grep -rn "plugins/" src/plugins/mailbox` lists none): the reporting lines come in as `LinesState`, and 05 reads `managers.state` as a slot.
Commit: one commit for the group

## Proof

Commit 45adc436b · proof: diff read: Produces present; wave 1 typecheck and lint pass (after cd31f953f, a46d8c079 oxfmt); compile fix cd31f953f · concerns: AGENTS.md mailbox entry names main/envelope.ts, but the envelope is src/shared/mail-envelope.ts (for 16); demo coverage may flag mailbox until 05 registers its demo step; 05 must call store.load before nextId
