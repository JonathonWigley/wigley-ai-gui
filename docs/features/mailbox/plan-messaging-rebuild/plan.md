# Messaging rebuild — plan

Feature: mailbox and board, replacing the chatroom · Implements: none · Ticket: none (intake I31, I8, I9; decision D55)
Target: `main` of wigley-ai-gui and of the `ai` repo · Written: 2026-12-04

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

Every message between the user's agent sessions, and every message the app sends a session for itself, goes through
one new system, the **mailbox**: one addressed send that always arrives, kept on disk, labelled with its sender, with a
delivery policy per kind. The live state of sessions and advisory claims move to a new **board** plugin. The chatroom
plugin, its tools, hook, skill and mode, `chat.sendTo`, and chat's notices are deleted, with no compatibility layer.
Retro and the manager checks read the mailbox's log. The three manager test-tooling follow-ups are fixed first.

## Architecture

- App (`/Users/jonathonwigley/Documents/wigley-ai-gui`, worktree
  `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-messaging-rebuild`, branch `messaging-rebuild`):
  - new plugin `src/plugins/mailbox/` (main and page): model, store, policy, reporting lines, delivery with a
    transport seam, the chat transport, `send_message` and `read_messages`, the stop hold, the Messages side-pane
    section
  - new plugin `src/plugins/board/` (main): board feed, claims, touches, `read_board`, `claim`, `release_claim`, the
    `board.pre` and `board.post` hook handlers
  - `chat`: the envelope replaces the agent frame and notices; `chat.sendTo`, `hold` and `release` go; `turnFinished.noticesOnly`/`noticeTurnReply` become `mailOnly`/`mailTurnReply` and `SendPrefix.noticed` becomes `SendPrefix.mail` (agent-chat design § Turn numbers)
  - `managers`, `forms`, `builds`, `auto-retro`: send and read through the mailbox
  - `agent-plugin/`: the board hook script, hooks.json, the `auri:mailbox` skill and the pinned rules
  - deleted: `src/plugins/chatroom/`, `agent-plugin/skills/chatroom/`, `agent-plugin/scripts/chatroom/` (a stub stays
    at `scripts/chatroom/hook.py` for one release)
- `ai` repo (`/Users/jonathonwigley/Documents/ai`, worktree
  `/Users/jonathonwigley/Documents/.worktrees/ai-messaging-rebuild`, branch `messaging-rebuild`):
  - `wigley-ai-marketplace/plugins/wigley/scripts/retro/`: transcript, digest, manager facts and checks read the
    mailbox
  - the rules, skills and docs that name the chatroom (written ahead)
  - chatroom-era learning candidates retired

**Rollout.** No wave is live on its own: the app ships the whole plan in one install, so the live chatroom keeps
working until that install, and every session's process restarts then with the new tools. The `ai` repo's branch is
pushed after that install, because its rules name tools only the new build has.

## Preconditions

Each was run at plan time (2026-12-04); `wigley:make` re-runs them at preflight.

- App: `messaging-rebuild` is the docs commit (`e0d819722`) and the plan's own commits on `576228532` (auri 1.48.0,
  local `main` = `origin/main`):
  `git -C /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-messaging-rebuild log --oneline 576228532..messaging-rebuild`
  prints only docs and plan commits, and `git -C /Users/jonathonwigley/Documents/wigley-ai-gui rev-parse --short main` and
  `git -C /Users/jonathonwigley/Documents/wigley-ai-gui rev-parse --short origin/main` each print `576228532`.
  A newer `origin/main` is rebased onto at preflight.
- `ai`: `messaging-rebuild` is one docs commit (`1047bc4a9`) on local `main` `1ff71a67d`, which is seven retro commits ahead of
  `origin/main` (retro runs add more during the build; rebase onto local `main` at preflight):
  `git -C /Users/jonathonwigley/Documents/.worktrees/ai-messaging-rebuild log --oneline main..messaging-rebuild` prints one line
- The app worktree links `node_modules`: `test -L /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-messaging-rebuild/node_modules`
- No app plugin is named `mailbox` or `board` yet: `ls /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-messaging-rebuild/src/plugins | grep -xE 'mailbox|board'` prints nothing
- No `auri` MCP tool is named `send_message`, `read_messages`, `read_board`, `claim` or `release_claim`:
  `grep -rnE "_TOOL = '(send_message|read_messages|read_board|claim|release_claim)'" /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-messaging-rebuild/src`
  prints nothing (tool names live in `*_TOOL` constants, as `ROUND_OPEN_TOOL = 'ask_round'`)
- The three test-tooling defects still stand (handoff facts, re-verified): `grep -n 'delivery: null' src/shared/fake-agent-harness.ts`,
  `grep -n 'mintedSessionIds' src/shared/fake-agent-harness.ts`, `grep -n 'let held = emptyHeld' src/plugins/managers/main/drive-actions.ts`

## Docs written ahead

Committed before this plan, on `messaging-rebuild` in each repo (app `e0d819722`, `ai` `1047bc4a9`):

- App: `docs/features/mailbox/design.md`, `docs/features/board/design.md` (the spec); `agent-plugin/skills/mailbox/SKILL.md`
  (new); `agent-plugin/rules/manager.md`, `agent-plugin/rules/worker-of-manager.md`, `agent-plugin/rules/look-critic.md`;
  `agent-plugin/skills/writing-auri-json/SKILL.md`; `docs/features/mailbox/messages-section-mock.html` (09's look reference);
  `agent-plugin/scripts/relay/README.md`; `README.md`, `AGENTS.md`, `DESIGN.md`, `CHANGELOG.md`, `docs/keymap.md`,
  `docs/features/followups.md`; the design docs of `managers`, `agent-chat`, `agent-commands`, `chat-bar`, `layouts`,
  `auto-retro`, `demo`, `activity-bar`, `acp-adapter`, `feature-contributions`, `workflow`. Deleted ahead:
  `docs/features/chatroom/design.md`, `agent-plugin/skills/chatroom/SKILL.md`.
- `ai` repo: `wigley-agents/AGENTS.md`, `wigley-agents/AgentsStandardMapping.md`, `wigley-agents/domains/README.md`,
  `wigley-agents/tools/decision/README.md`, `wigley-agents/tools/doc-trial/README.md`,
  `wigley-agents/tools/doc-trial/platform/claude.md`, `wigley-agents/factories/software-factory-watch/prompt.md`,
  `wigley-agents/factories/manager-practice-watch/prompt.md`, `wigley-ai-marketplace/AGENTS.md`,
  `wigley-ai-marketplace/plugins/wigley/skills/make/SKILL.md`, `.../skills/retro/SKILL.md`, `.../skills/retro/criteria.md`,
  `wigley-ai-marketplace/docs/features/followups.md`, `wigley-harness/docs/direction.md`,
  `wigley-harness/docs/features/followups/acp-server.md`, `.../followups/delegation.md`, `.../followups/manager-facts.md`;
  the `form-turn-cases` plan's tasks 01 and 11 in `wigley-ai-marketplace/docs/features/form-turn-cases/`.

## Mandatory Reads

- `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-messaging-rebuild/AGENTS.md` (whole: plugin framework,
  slots, events, commands, layouts, the README coverage test, the changelog, the boundary scan, self-tests)
- `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-messaging-rebuild/.agents/skills/drive/SKILL.md` (drive
  actions and the final verification)
- `/Users/jonathonwigley/wigley-agents/WigleyRepos.md` (worktrees, commit and push)
- `/Users/jonathonwigley/Documents/.worktrees/ai-messaging-rebuild/wigley-ai-marketplace/AGENTS.md` (tasks 14, 15)
- `docs/features/mailbox/design.md` and `docs/features/board/design.md` (every task)

## Design Overview

```
agent tool send_message ─┐                        ┌─> Transport: chat ──> running turn / idle send / process start
app senders (managers,   ├─> mailbox.send ─> policy (interrupt | next-turn | record)
  forms, builds) ────────┘      │                 └─> no transport: waits for read_messages
                                ├─> reporting lines (agents only) + copies to the manager
                                ├─> stop hold (held rows wait)
                                └─> store: messages/DAY.jsonl, receipts/DAY.jsonl ─> mailbox.receipt event
                                                                                     ├─> Messages side-pane section
                                                                                     ├─> forms (hand-off turn)
                                                                                     └─> messagesOf ─> auto-retro, retro scripts
board: git + sessions + chat + workflow + pool + managers.state ─> read_board · claims ─> board.pre hook warning
       two workers of one manager overlap ─> mailbox.send claim-conflict (board folds repeats)
user's path (unchanged owner: chat): composer, approval forwards, form-submit wake, workflow actions, scoped asks
```

**Decisions** (interview form 1796406855-c25b2fa6 and its notices; the spec cites the research behind each):

- One addressed send replaces `chatroom_post` and `chat.sendTo`; it arrives in a running turn, at idle, or by starting
  a resting process, and survives a restart.
- Two plugins, built new; nothing of the chatroom is the base (D55).
- Every agent- and app-authored message, form hand-offs included, goes through the mailbox; the user's words and
  approvals stay on chat's user path.
- Delivery per kind: `interrupt`, `next-turn` or `record` (spec § Delivery).
- Workers of one manager write to each other directly; the manager gets a copy, which interrupts for a question,
  blocker, decision or a message marked `important`, and otherwise leads its next turn (the user's notes).
- Each session's side pane shows a Messages section in place of Worker chat; no mode or log view replaces the
  Chatroom mode (the user's notes).
- Day files kept `mailbox.keepDays` (30) days (the user left the cleanup to the agent).
- The three test-tooling follow-ups land in wave 1.

**Out of scope:** an ACP transport and mirrors (named seams only); Claude Code's own `SendMessage` for its in-session
teammates; the harness's in-session message judgement.

## File Structure

Shared names, signatures and types used by more than one task. Paths are relative to the app worktree unless marked
`(ai)`.

- `src/plugins/mailbox/contract.ts` (04; imports only `src/contracts`):
  - `type AgentKind = 'question' | 'answer' | 'blocker' | 'handoff' | 'result' | 'decision' | 'progress' | 'note'`, `AGENT_KINDS`
  - `type EventKind = 'worker-stopped' | 'worker-ended' | 'worker-stalled' | 'form-handoff' | 'review-reminder' | 'role-changed' | 'link-changed' | 'build-finished' | 'question-unanswered' | 'claim-conflict'`
  - `type MailKind = AgentKind | EventKind`
  - `interface AgentSender { rowId: string; agentId: string | null; title: string }`; `type Sender = { agent: AgentSender } | { app: string }`
  - `interface LinesState { managers: Readonly<Record<string, unknown>>; workers: Readonly<Record<string, string>> }` (the part of `managers.state` the mailbox reads)
  - `interface MailRef { type: 'file' | 'branch' | 'commit' | 'plan' | 'message'; value: string }`
  - `interface MailMessage { id: number; at: number; from: Sender; to: readonly string[]; toTitles: readonly string[]; copies: readonly string[]; kind: MailKind; subject: string; body: string; refs: readonly MailRef[]; important: boolean; replyTo: number | null; forwardOf: number | null; answerBy: number | null; onNoAnswer: string | null; key: string | null; data: EventData | null }` — `to` row ids; `toTitles` their titles at send time, parallel to `to`; `copies` the manager rows a copy went to; `answerBy` whole minutes after `at`
  - `type EventData`, discriminated by `kind`, exactly:
    - `interface StoppedWorker { rowId: string; title: string; project: string; workflow: string | null; stage: string | null; replyLines: readonly string[]; hookLines: readonly string[] }`
    - `worker-stopped` `{ worker: StoppedWorker; needsManager: boolean; waitingOn: 'open-form' | 'own-work' | null }` (`waitingOn` null exactly when `needsManager`)
    - `worker-ended` `{ worker: StoppedWorker }`
    - `worker-stalled` `{ worker: StoppedWorker; minutes: number; running: number }`
    - `form-handoff` `{ roundId: string; ownerRowId: string; stop: 'before-user' | 'after-user' }` (07)
    - `review-reminder` `{ rounds: readonly { roundId: string; workerRowId: string; heading: string }[] }`
    - `role-changed` `{ role: string | null; isManager: boolean }`
    - `link-changed` `{ managerRowId: string | null; managerTitle: string }`
    - `build-finished` `{ stage: 'failing' | 'ended' | 'set-ended'; backendId: string; gameId: string; setRunId: string | null; builds: readonly { buildId: string; result: 'success' | 'failure' | 'cancelled' | null }[] }` (08; keys `build:<backendId>/<buildId>:<sessionId>:<stage>` and `set:<setRunId>:<sessionId>:ended`)
    - `question-unanswered` `{ questionId: number; onNoAnswer: string | null }` (05)
    - `claim-conflict` `{ rowIds: readonly [string, string]; target: string }` (19)
    (each record also carries `kind`)
  - `type Delivery = 'interrupt' | 'next-turn' | 'record'`
  - `type ReceiptState = 'queued' | 'held' | 'delivered' | 'returned' | 'read' | 'recorded' | 'dropped'`, `FINAL_RECEIPT_STATES` (`delivered`, `read`, `recorded`, `dropped`)
  - `interface Receipt { messageId: number; rowId: string; state: ReceiptState; at: number; turn: number | null; copy: boolean; reason: string | null }`
  - `interface SendRequest` = `Omit<MailMessage, 'id' | 'at' | 'subject' | 'toTitles' | 'copies'>` and `type SendResult = { ok: true; id: number; receipts: Promise<readonly Receipt[]> } | { ok: false; refusal: string }`
  - **Receipts, what a sender learns**: `receipts` resolves once every recipient, copies included, has a receipt in
    `FINAL_RECEIPT_STATES`, with each recipient's first such receipt, in `to` then `copies` order; it never rejects.
    `returned` is never final: chat hands returned mail back (`mailReturned`, 10; a lead batch's `returned()` before
    10) and the mailbox puts it at the front of the row's queue, so the sender waits on, as through `queued` and
    `held`. 07 releases a form hold on any final receipt other than `delivered`.
  - **Keys**: a `key` the same sender used before (an agent by `rowId` and `agentId`, an app by its plugin id)
    returns the first id and stores nothing.
  - `interface RowMail { message: MailMessage; receipts: readonly Receipt[] }`
  - `interface MailView { mail: readonly RowMail[]; held: number | null; replies: Readonly<Record<string, string>> }` —
    `mail` the row's newest 200 (`VIEW_MAIL_MAX`) messages it sent, got or was copied, and for a manager every
    message to or from its workers, oldest first, bodies whole, with all receipts; `held` the stop hold's waiting
    count, null while no hold is up; `replies` message id → the session's reply in a turn mail alone started (09's
    reply keeper, in memory for the app run)
  - `interface OwedMail { message: MailMessage; copy: boolean; forwarded: MailMessage | null }`
  - `type RecipientState = 'in-turn' | 'idle' | 'resting' | 'user-stopped'`, `type TransportOutcome = { taken: true; turn: number } | { taken: false }`, `interface LeadBatch { mail: readonly OwedMail[]; taken(turn: number): void; returned(): void }`
  - `interface Transport { stateOf(rowId: string): RecipientState | null; deliver(rowId: string, batch: readonly OwedMail[], mode: 'into-turn' | 'start-turn'): Promise<TransportOutcome>; addLead(read: (rowId: string) => LeadBatch | null): Disposable; onTurnEnd(listener: (rowId: string, how: 'idle' | 'rested') => void): Disposable }`
  - `interface MailboxMainExports { send(request: SendRequest): Promise<SendResult>; messagesOf(rowId: string, until: number): Promise<readonly RowMail[]>; hold(rowId: string): void; release(rowId: string): Promise<number | null>; heldCount(rowId: string): number | null }`
  - `interface MailboxMainEvents extends EventShape { receipt: Receipt }` (heard as `mailbox.receipt`); no channel
  - `const mailboxMainKey: DependencyKey<MailboxMainExports, 'main', 'mailbox'>`; `const mailboxViewsSlot: KeyedSlotKey<MailView, 'main', 'mailbox'>`, id `mailbox.views`, keyed by row id
- `src/plugins/mailbox/main/` (04): `policy.ts` `deliveryOf(message: MailMessage, copy: boolean): Delivery`;
  `reporting-lines.ts` `refusalOf(from: AgentSender, to: readonly string[], lines: LinesState, titleOf: (rowId: string) => string): string | null`,
  `managerCopiesOf(from: AgentSender, to: readonly string[], lines: LinesState): readonly string[]`;
  `delivered-text.ts` `headerOf(message: MailMessage, copy: boolean, forwarding: boolean): EnvelopeHeader`, `deliveredText(mail: OwedMail): string`;
  `views.ts` `viewMailOf(…): readonly RowMail[]`
- `src/shared/mail-envelope.ts` (04; shared, so chat's main and page read envelopes without importing the mailbox,
  which depends on chat; it imports no mailbox type): `interface EnvelopeHeader { id: number; kind: string; copy: boolean; app: boolean; from: string; to: readonly string[]; time: string; forwarding: boolean }`,
  `envelopeTime(at: Date): string`, `envelopeLine(header: EnvelopeHeader): string`, `parseEnvelopeLine(line: string): EnvelopeHeader | null`,
  `MAIL_END_LINE = '[end of messages]'`, `readEnvelopes(text: string): { before: string; mail: readonly { header: EnvelopeHeader; body: string }[]; after: string }`.
  Lines: `[#<id> <kind> from "<title>" at HH:MM]`, `[#<id> <kind> copy from "<title>" to "<title>", "<title>" at HH:MM]`,
  `[#<id> <kind> from app:<plugin> at HH:MM]`, `[forwarding #<id> <kind> from "<title>" at HH:MM]`; a quoted title
  escapes `\` as `\\` and `"` as `\"`. **Lead-in layout** (chat writes it, 10): the send prefixes' plain texts, then
  their mail texts (`deliveredText` each, joined by a blank line), then `MAIL_END_LINE` on its own line only when
  non-mail message text follows, then that text.
- `src/contracts/agent.ts` (10): `interface MailNote { id: number; from: string; kind: string; subject: string; copy: boolean; event: boolean }`
- `src/plugins/chat/contract.ts` (10): `UserMessage.mail?: readonly MailNote[]` replaces `notice`; events
  `mailTakenIn { sessionId, ids, turn }` and `mailReturned { sessionId, ids }` replace `noticeSent` and
  `noticeTakenIn`; `turnFinished.noticesOnly`/`noticeTurnReply` become `mailOnly`/`mailTurnReply`;
  `SendPrefix.noticed` becomes `SendPrefix.mail`; `hold`, `release`, `oweNotice`, `takeInNotice`,
  `ChatSessionInfo.held` and the `chat.sendTo` command are removed. Chat stops requeuing mail: returned mail goes to
  the mailbox.
- `src/plugins/board/contract.ts` (03): `BoardState`, `BoardClone`, `BoardFile`, `ClaimTarget`, `ClaimHolder`,
  `Claim`, `BoardRow`, `BoardMainExports { rows(project: string | null): readonly BoardRow[] }`, `boardMainKey`,
  `BOARD_HOOK_PRE = 'board.pre'`, `BOARD_HOOK_POST = 'board.post'`, wire request
  `BoardHookRequest { tool: 'edit' | 'write' | 'commit'; paths: readonly string[]; agentId: string | null; cwd: string }`.
  No events, no page part, no `check-layers` entry. The board sends `claim-conflict` itself through
  `mailbox.send` (19), once per worker pair and target while the claim or touch behind it lives.
- `src/plugins/auto-retro/main/request-file.ts` (13): `RequestMessage`, every field always present, `version` stays
  1: `{ id, at (ISO), from (title or app:<plugin>), fromRow, fromAgent, to (titles), toRows, copy, kind, subject, body, important, replyTo, forwardOf, refs, data, receipts: { row, state, at (ISO), turn, copy, reason }[] }`;
  `fromUser` dropped. 14 and 18 read it.
- Registration files: `src/plugins/manifests.ts` 04 then 03; `src/plugins/main.ts` 05 then 03; `src/plugins/page.ts`
  09; 12 removes the chatroom from all three and `scripts/check-layers.mts`.
- `scripts/readme-coverage.test.mts` `TOOL_COUNT`: only 20 (+2, wave 3), 19 (+3, wave 4) and 12 (−5, wave 6) change
  it, in that order, each from the value on its own base; no two run in one wave.
- Boundary: `mailbox` reads `managers.state` as a slot (`reads.main`), never depends on `managers` or `board`;
  `managers`, `forms`, `builds`, `auto-retro` and `board` depend on `mailbox`. `board` reads `managers.state` and
  `unity-pool.snapshot` as slots.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 04 → 05 → 06 → 10 → 09 → 12 → 16 → 17

### Wave 1
- [x] [Fake harness tells the truth about delivery and ids](01-fake-harness-truth.md)
- [x] [managers.seed survives a restart](02-managers-seed-restart.md)
- [x] [Mailbox model, store and policy](04-mailbox-core.md)
- [x] [Board hook in the agent plugin](11-board-hook.md)

### Wave 2
- [x] [Mailbox delivery, chat transport, hold and app events](05-mailbox-delivery.md) — after 04

### Wave 3
- [x] [Board plugin](03-board-plugin.md) — after 04, 05
- [x] [send_message and read_messages, the standing instruction, drive actions and self-test](20-mailbox-tools.md) — after 05, 01
- [x] [Managers send through the mailbox](06-managers-through-mailbox.md) — after 04, 05, 02
- [x] [Form hand-offs through the mailbox](07-forms-through-mailbox.md) — after 04, 05
- [x] [Build results through the mailbox](08-builds-through-mailbox.md) — after 04, 05
- [x] [Auto-retro reads the mailbox](13-auto-retro-mailbox.md) — after 04, 05
- [x] [Retro scripts read the mailbox](14-retro-scripts-mailbox.md) — after 04, 05

### Wave 4
- [x] [Board tools, hook handlers and claim conflicts](19-board-tools-hooks.md) — after 03, 05, 20
- [x] [Managers drop Worker chat](21-managers-drop-worker-chat.md) — after 06
- [x] [Chat draws the envelope; notices, frames and sendTo go](10-chat-envelope.md) — after 05, 06, 07, 08, 01
- [x] [Retro digest shows messages](18-retro-digest-messages.md) — after 13, 14

### Wave 5
- [x] [Messages side-pane section](09-messages-section.md) — after 05, 21, 10

### Wave 6
- [x] [Delete the chatroom](12-delete-chatroom.md) — after 10, 11, 13, 09, 06, 19, 20, 21, 14
- [x] [Retire chatroom-era learning candidates](15-retire-chatroom-candidates.md) — last before 16 and 17, so no retro run of this plan's waves clashes with it on the candidates

### Wave 7
- [x] [Doc re-read](16-doc-re-read.md) — after every task above
- [x] [Final verification](17-final-verification.md) — after 16

## Run log

Review base: e72a83fc4 (was 1733e032a before the fifth 2026-12-05 rebase, onto auri 1.53.0; 301f736c1 before the fourth 2026-12-05 rebase, onto auri 1.52.0; 6ba6c1edb before the third 2026-12-05 rebase, onto auri 1.51.0; c49b792d1 before the second 2026-12-05 rebase, onto auri 1.50.0; 1b1040461 before the first)

### Groups
- 01 · deep · da7dbd5c9 · diff read: Produces present; wave 1 typecheck and lint pass (after cd31f953f, a46d8c079 oxfmt) · concerns: fake sends now confirm (sent then received), so other suites building the fake may change outcome at the gate; a refused host-id move leaves later hostSessionIdSettled calls waiting until close; followups.md auto-retro queue entry names the id collision this fixes
- 02 · hard · 480bc45f8 · diff read: Produces present; wave 1 typecheck and lint pass (after cd31f953f, a46d8c079 oxfmt) · concerns: AGENTS.md managers entry does not name seed-store.ts / seed.json (for 16)
- 04 · deep · 45adc436b · diff read: Produces present; wave 1 typecheck and lint pass (after cd31f953f, a46d8c079 oxfmt); compile fix cd31f953f · concerns: AGENTS.md mailbox entry names main/envelope.ts, but the envelope is src/shared/mail-envelope.ts (for 16); demo coverage may flag mailbox until 05 registers its demo step; 05 must call store.load before nextId
- 11 · standard · f3c00cb14 · diff read: Produces present; wave 1 typecheck and lint pass (after cd31f953f, a46d8c079 oxfmt) · concerns: none
- 05 · deep · d3cd507c9 · diff read: Produces present (createDeliveryQueue, createChatTransport, createMailboxService, startAppEvents, mailboxMainPart, mailbox.traffic, main.ts); typecheck and lint pass after oxfmt 4c82df293 · concerns: lead batch hangs in flight if chat's write throws after reading the prefix (chat-sessions.ts never calls returned); a lead returned() after taken() is ignored (10 replaces the path); into-turn receipts report turn 0 when no turnStarted heard; start.test.ts vi.mocks ./jsonl-mail-store; visibleTo reuses viewMailOf since 04's isInView is private; new no-useless-spread warning chat-transport.ts:154
- 20 · deep · a09250ebb · diff read; wave 3 typecheck and lint pass after d34d3aa65 (fixes) and 86e2e0d49 (oxfmt) · concerns: mailbox start.test fakes lacked contributeTools/addInstructions (fixed d34d3aa65); self-test groups: [] with a 10 s deadline; hold/release are named functions
- 07 · deep · cab395e4c · diff read; wave 3 typecheck and lint pass after d34d3aa65 (fixes) and 86e2e0d49 (oxfmt) · concerns: local answer shadowed the review.test helper (fixed d34d3aa65); a delivered receipt with a null turn releases the hold; forms demo-steps.test.ts lacks fakeMailbox
- 13 · hard · e8d5f96e5 · diff read; wave 3 typecheck and lint pass after d34d3aa65 (fixes) and 86e2e0d49 (oxfmt) · concerns: exports RequestReceipt and types kind as MailKind; receipt order checked: receiptsById appends in log order
- 08 · hard · e3707bfd4 · diff read; wave 3 typecheck and lint pass after d34d3aa65 (fixes) and 86e2e0d49 (oxfmt) · concerns: key is null for a set run with no session; did not reuse fakeMailbox; one test assumes the clock at 0
- 03 · hard · 0774524e3 · diff read; wave 3 typecheck and lint pass after d34d3aa65 (fixes) and 86e2e0d49 (oxfmt) · concerns: touches keyed per root while 19 resolves the root from the hook cwd (wrong root for another clone or worktree; carried to 19); claims cached at refresh; start.test mocks ./claims; some doc comments run past one line
- 06 · deep · 3cf1fcab6 · diff read; wave 3 typecheck and lint pass after d34d3aa65 (fixes) and 86e2e0d49 (oxfmt) · concerns: AGENTS.md ~711 (a running manager gets…) now untrue, left for 16; start-level tests of the process-end forget wiring went with the owed state; a next-turn link or role note may arrive twice if the worker's process restarts before its next turn (task 17 live check); forward-approval.ts still uses chat.sendIntoTurn; page/start.ts header comment wraps mid-sentence
- 14 · deep · 8bd4c15a8 · diff read; py_compile of every changed file; after the rebase onto ai main the retro suite runs 388 OK, 1 skipped · concerns: test_manager_facts_real pins chatroom-era figures and skips until a mailbox messages folder exists (needs re-pinning); task doc claimed chatroom code in sources.py that main never had; mail_msg sets toTitles to row ids; one over-120 line in manager_fakes.sources
- 18 · standard · db22055a7 · diff read; retro suite 388 OK, 1 skipped · concerns: clock-render assertions carried from the old test unconfirmed by the worker (suite passes)
- 21 · standard · 65ec5404d · diff read; wave-4 typecheck and lint clean (e509dede4 fixed the manifest's doubled word) · concerns: a comment in managers page/start.ts wraps oddly
- 19 · hard · 03550827f · diff read; wave-4 typecheck and lint clean (oxfmt in e509dede4) · concerns: an edit in another clone records no touch or uncommitted warning (feed API taking the root proposed as a 03 contract change); multi-line doc comments; no-project claim refusal wording; start.test fakes the mailbox inline
- 10 · deep · 4fac3ce18 · diff read of contracts, mail-turns, sender-name and tools; wave-4 typecheck and lint clean after the layout test's fixtures moved to module scope (in 4fac3ce18) · concerns: chat and mailbox run fails 2: chat-sessions mail_Queued_LeftOutOfTheSaveAndNotPulledBack (saved undefined) and chat-transport 'maps a row with no chat state to null' (stateOf returns idle) — for the test gate; forgetWritten then a replayed no-record drop can fire mailReturned twice; chat-state.test has no canPullBack row; clear()'s contract comment on mail reads garbled; odd comment wraps
- 09 · deep · 546734b23 · diff read of model, reply keeper, manifest, page.ts, dayText; wave-5 typecheck clean, lint clean after oxfmt on 5 files · concerns: mailbox.traffic main step runs for the first time (unproven live); every row change re-runs the model for every built section; app AGENTS.md mailbox entry left for 16; look unsigned until 17
- 12 · hard · ee45f3f74 82d9dd7bd · diff read (removal, registration, keymap, TOOL_COUNT 42, test samples); wave-6 typecheck and lint clean; source grep clean after 82d9dd7bd fixed manager-handoff SKILL.md's two chatroom_board lines · concerns: task doc expected the hook.py stub and relay README to print in grep 1, neither names the chatroom; data-folder ask open as form 1796515891-4b88763e
- 15 · hard · ai 474a407a3 · 13 candidates rejected via reject --tier notice; 7 kept reworded; INDEX.md rebuilt: 0 malformed, none of the 13 under Open or Carded · concerns: the 13 sit under ## Held as rejected until the next retro archive; three kept candidates' drafts quote chatroom-era manager.md wording; two kept candidates name the removed managing-workers skill in home
- 16 · standard · 559b777bb (app) + 2c09b34d5 (ai) · diff read of 13 docs against the code (moveOn command, canPullBack, chat-sessions write shapers, delivered-text.ts, receipt reason); Done-when greps: chatroom left only in history (mailbox design Why/Rejected, CHANGELOG, followups.md:890, messages-section-mock look-target comment), no chatroom_ names, no not-built-yet marks · concerns: relay README has no line for the chatroom hook stub; doc-trial claude.md Plugin hooks list stale against hooks.json (not messaging); manager-facts.md:28 unchecked; manager.md terminal-session no-push claim unchecked; form-turn-cases folder gone so 01/11 had no doc there
- 17 · standard (look fixes), hard (send-back fixes), deep (reply-keeper race, merge) · a9f4a5930 · Looks signed off by the user (round 1796537080-901d09ce) after two send-backs; live checks 25/28 pass, FAIL 22 fixed in b97ec87f3, 8 and 11 need a real session; suite 23,498 pass after merging origin/main; lint clean · concerns: Live checks 8 and 11 not run: they need a real Claude session
### Contract changes
- createMailboxService: returns MailboxService → MailboxCore (MailboxService plus writeReceipt, restore, openDeadlines, owedDays) · why: start.ts wires receipts, restart rebuild, app events and retention through them · consumers: 20 (takes MailboxService, unaffected) · group 05
- 20: MailboxToolsDeps takes mailbox(rowId): Promise<MailboxService>, project and toolCaller; consumers 19, 21
- 07: FakeMailboxSends.answer returns Promise<SendResult>
- 06: ManagersStore load/save take plain ManagersState; managers.notifications slot and chat send-prefix use gone from managers
- 14: transcript.mail_prompt/Mail/mail_text replace peer_message; Sources.rooms → mail + receipts; manager_fakes gains mail_entry, mail_msg, receipt; consumers 18
### Rulings
- ai repo review base f0f098447 (messaging-rebuild rebased onto ai main 814beaadb at preflight; ai main = origin/main) — the plan's ai-side tasks diff against it — none · main agent
- 01: the two named chat-sessions tests are rows in the existing owning tests, not new its — one test per rule — none · worker · group 01
- 02: a read error other than a missing seed.json fails the seed; only bad JSON loads empty — loud failure over seeding beside stale rows — none · worker · group 02
- 04: a manager's copy of a progress message stays record, not next-turn — spec: progress is never delivered and important never makes it deliver — a manager misses workers' progress copies; one line in deliveryByKind · worker · group 04
- 04: contract adds EVENT_KINDS, RECEIPT_STATES, neutralisedBody, managerOf/isManager, test fixtures, manifest scopes {} — additive — none · worker · group 04
- Resume 2026-12-05: app messaging-rebuild rebased onto origin/main e201cec02 (auri 1.49.0, manager-handoff); review base 1b1040461 is now c49b792d1 and wave 1 commits are 932383e25 (01), d3681653f (02), 921effdba+16fb34e9f+09daabc1a (04), 789480d22 (11); typecheck passes on 5cb29c659; ai messaging-rebuild rebased onto origin/main d6ac2e8dc as 0078fc218, dropping its edits to the closed form-turn-cases plan — keeps both branches on main — none · main agent
- manager-handoff's chatroom uses join the existing sweeps: agent-plugin/skills/manager-handoff/SKILL.md and the handoff lines of agent-plugin/rules/manager.md go to 12/16 (chatroom_board -> read_board, chat.sendTo/chatroom posts -> send_message, which starts a resting worker); take-over.ts calls linkNotes.changed, which 06 moves onto link-changed with no interface change; ai wigley-agents/domains/harness/worker-brief.md (chatroom_board/chatroom_post) and doc-trial README/platform claude.md hook lines go to 16; retro manager_checks/sources.py is already 14's — determined renames, no design choice — a missed line fails 12/16's greps · main agent
- 05: one delivery in flight per row by an in-flight field with a coalesced retry, not createSerialQueue — chat reads the lead synchronously inside its write — reviewer may prefer the serial queue · worker · group 05 · group 05
- 05: chat-sessions order — a turn-starting write calls delivered() before turnStarted; the own-turn path emits turnStarted first and calls delivered only when sendIntoTurn resolves true; the adapter reads no lead in-turn and takes each lead with the first turnStarted after the read — either order yields the right turn — a stale turnStarted would mis-number a receipt · worker · group 05 · group 05
- 05: question-unanswered carries key question-unanswered:<id> so a restart never re-sends — app key index — none · worker · group 05 · group 05
- 05: demo stage service emits no mailbox.receipt (memory ids collide with real ids) and its liveRows adds the stage rows — demo isolation — a receipt listener misses demo receipts · worker · group 05 · group 05
- 05: holds for rows not live at start are dropped after restore; every live view republished on a managers.state change; messagesOf includes the row's subagents' sends — none · worker · group 05 · group 05
- 07 adds src/plugins/mailbox/contract.ts to check-layers for forms start.test · group 07
- 03's feed test asks at 0/500/1500, the plan contradicting itself on the timings · group 03
- 06 adds send-event.ts (not in Files) in place of send-into-turn-or-send.ts · group 06
- 06 keeps ended in managers.json; the stop-report repeat key includes needsManager; a failed link or role send is logged, not retried · group 06
- Second rebase onto auri 1.50.0 (follow-up timing rules): manager.md Follow-ups keeps main's timing text with the branch's result-message/worker-stopped wording; CHANGELOG Unreleased sits above 1.50.0. Commits now: 01 4dc084c70, 02 908101969, 04 2d0c9273c+a40df7949+6585e2d23, 11 1cf3114cd, 05 5d7ca6d67+908819cd4, 20 1f0f9bff1, 07 4acd314a0, 13 aa4c6dadb, 08 2f6e02639, 03 6fa3b48da, 06 0b4a15a36, wave-3 fixes 7ec558848 + 48c3315ed
- 14: any send_message clears M27's awaiting rows (the rules-message row passes with total 0); M12 counts block appearances; render.NOTE_CHARS = 32000 (the mailbox body cap) · group 14
- ai rebase onto main (34 commits): M29's new route-to-worker/follow-up credit merged in mailbox terms; delegation tests keep both sides · group 14
- 18: transcript._envelope_line made public as envelope_line so digest and mail_text share one writer; wigley bumped 3.21.0 → 3.22.0 (origin was 3.21.0, not the plan's 3.18.1) · group 18
- 21 removed worker-chat-model.ts, managersNotificationsSlot and ManagerNotification with the Worker chat section · group 21
- 19 contract change: board exports claimAsAgent, resolveClaimTarget and ConflictSender; its deps take files.stat · group 19
- 19: hook-handlers resolve each edited path's root from that path's own clone, so task 03's cached-root concern is met for claims · group 19
- 10 contract change: mail-turns.ts also exports readMail(text) -> {mail, rest} · group 10
- 10 contract change: SendPrefix delivered fires once the agent takes in the led message (not at the write); returned when it leaves untaken or the write throws — exactly one per prefix, fixing 05's lead-batch hang · group 10
- 10: interrupted queued mail returns through mailReturned and is dropped from the box; nothing requeues mail · group 10
- ai branch rebased onto ai main before wave 5: 863b9a4a7 → eda15351a (sweep), 8bd4c15a8 → 4718a97de (14), db22055a7 → 5fa99a119 (18); retro suite 388 OK, 1 skipped
- 09 contract change: the demo step is the page half of 05's mailbox.traffic main step, not a new mailbox.messages step (a page step gets sessions only from a main step of the same id) · group 09
- 09 contract change: messagesModel input drops rowIdOfTitle; the sender's row id comes with the message · group 09
- 09: a sender click runs sessions.selectRow with no target (the command is not declared targets) · group 09
- 12: manager-handoff SKILL.md (added by the auri 1.49.0 rebase) named chatroom_board; pointed at read_board in 82d9dd7bd · group 12
- 15: ledger.py index refused the worktree ledger (registry looks only under ~/wigley-agents/factories); the worker ran it with HOME on a scratch copy of the retro factory.json aimed at the worktree · group 15
- Third rebase (app onto auri 1.51.0 with Manager Card Rows; ai onto main): commit map for proved groups — 01 a5db6bed7, 02 6f0531eaa, 04 912362e46+c0fee8fec+19dcbe3aa, 11 acd97358b, 05 23719f4b0+671b7656b, 20 2cdc223ff, 07 a78f2ee17, 13 cab4c88d5, 08 be63a5135, 03 5c758b244, 06 a03be9195, 21 3c71cbaed, 19 a6e83d1c3, 10 df36bad6c, 09 bdf3f6a5e, 12 e83364248+6070eb372; wave fixes 8a3104b64, 5cbc7d893, 9fd29e824; reconcile fix 1e3b1870e. ai: sweep 3ddb6235d, 14 4bce25ce3, 18 fe1df23bd, 15 d5cff886f
- Rebase ruling: main's one-row manager card has no held count, so the mailbox view's held (any hold, 0 waiting included) turns on the card's Needs you tag, as main's old session.held did; managers.moveOn replaces the removed Move on button in the stop-hold docs
- Rebase ruling: 1e3b1870e also fixes two lint failures main itself carries (card-line.test importing agent-form-fakes across layers; a raw 20px line-height)
- 12 data-folder ask (round 1796515891-4b88763e): user chose leave in place; nothing deleted; Work Harness asked (#6256) to track 'safe to delete after the messaging-rebuild install' as an initiative, per the user's note
- Known failing test carried to the gate: managers/main/start.test.ts restore_ReconcilesEachRowWithItsRole gets one extra link-changed mail (failed before the rebase too)
- Fourth rebase 2026-12-05: app onto origin/main 92bc190bb (auri 1.52.0, task-list-truth) — review base 301f736c1 is now 1733e032a; commits 01 d6dd9d903, 02 d123545d2, 04 23633ded8+f777f9cd3+8f45d8ab1, 11 39e0374e2, 05 d64b20cab+c8beb9c6d, 20 45ed71599, 07 7eb15f941, 13 ff854c74f, 08 516e495b9, 03 0ad788f3c, 06 92533b981, 21 f8bfbd77c, 19 01974448f, 10 00eb79867, 09 82f8aa5bb, 12 839e4e27c+b0b86e8ab, wave fixes 49dba5239/80025f610/c2b27d6f1, reconcile 8d5aba2a4, 16 a1bfdf48e; new reconcile 29d4db18c carries main's board-row fixture change (runStart, turnStartedAt) into board-rows.test.ts and lets agent-form-fakes import the forms and mailbox contracts; workflow design's turn-end reminder names the mailbox and board tools. ai onto origin/main 2f7834bb8: 05d869002 sweep, 18af2f33b (14), 7187d2c27 (18), 680d7fc81 (15), f9137d7f7 (16); a rejected candidate keeps main's added occurrence lines. Typecheck, lint, oxfmt, 8380 vitest (only the 3 known failures) and the retro suite pass — keeps both branches on main — none · main agent
- Fifth rebase (2026-12-05, after the implementation review pinned at c717b1424): app onto origin/main 0d84f0730 (auri 1.53.0), HEAD 04fab5d6b. Main's research work (Research block, per-item settle, send-back, research index in the worker note and link-changed) carried into the mailbox design; four main tests on removed chat notice ids and send-prefix owing dropped; three main tests rewritten onto mailbox records. Group commits: 01 d5dce8282, 02 763e4e2c0, 04 d47f3b06e+178726e46+f7732b10a, 11 49d38c5d7, 05 783cc3f7c+c04abdd55, 20 c562e2499, 07 c526e4823, 13 a4c758c86, 08 8222126f3, 03 f42f33195, 06 6cb492457, 21 e99ec0f75, 19 0750a1b71, 10 a089b3d63, 09 991c785b3, 12 25014b762+65b42dc06, 16 0f0e42921; reconciles 2b3703855, 895dd0e7e, 04fab5d6b. ai rebased onto 07cef6862: sweep 9e667f75c, 14 58e70dbd5, 18 167c69f29, 15 dc5b7d4ce, 16 abc53d994; review fixes c9df2779c, 17a2c720d.
### Review rounds
- Fix pass 1: app 9797e11eb..53c360809 (7 worker fix commits), ai 07cef6862-based c9df2779c, 17a2c720d, 621153af1. Risk High: chat's take-in settles at received, let-go settling, a new chat processStarted event the mailbox drops role/link notes on, board real-path claim matching. Re-review: correctness lane on the fix commits.
- Re-review 1 (app 53c360809, ai 621153af1): NEEDS FIXES, 1 Important (repeat, to form) + Minors. Fix pass 2 one worker commit. Risk Medium: board claim matching takes glob patterns again, chat clears a refused host id at process start. Re-review 2 (last cycle): correctness on the fix pass 2 commits.
- Re-review 2 (app d862a56f6, ai f0a5933c9): all 11 fixed findings closed; NEEDS FIXES on 1 Minor style (lead-applied 1d2b25012) and 1 Minor open (glob pathspec follows claim rules, not git's) + 1 pre-existing (uncommitted-by-others compares a glob literally). Max cycles reached: both to the user's form.
- Last fix pass (8.1), app 46875e8ec..dbfc11eea (6f4455fde page clicks, f002867d8 forms read hold, 9fc0a6c25 link notes, 84f6c251d chat/mailbox turn source, 6062b8360 + 37e867e8b board clones/claims, dbfc11eea R1/R2), ai f0a5933c9..0fca66578 (f569b8fae manager-facts test deleted, 0fca66578 candidates): tier High (delivery, turn reporting and board keying change behaviour); no re-review at 8.1 per make, covered by the 8.2 test gate and 8.3. Typecheck clean, lint 23 warnings unchanged.
### Test gate
- Tier High (shared contracts between chat, mailbox, board and managers; delivery lifecycle and concurrency; repeats fixed). App range e72a83fc4..380c6cebc, ai 2f7834bb8..0fca66578. Picks: whole vitest suite once as the net (71 s, about a minute; the range touches the plugin registry and 20+ plugins) — first run 1 failure, manifests_LabelsAndDescriptions_FilledAndLabelsUnique (board and work-board both labelled Board), fixed in 380c6cebc (board label Session board), re-run manifests.test.ts and board: 188 pass; agent-plugin board hook tests (15 OK) and relay tests (117 OK, 3 skipped) for hook.py and test_hook_client.py; ai retro unittest (387 OK) for digest/manager_checks/tests; ai research tool tests (53 OK) for its changed module. Skipped: none. Pre-existing failures: none. Live: 8.3 (task 17).
