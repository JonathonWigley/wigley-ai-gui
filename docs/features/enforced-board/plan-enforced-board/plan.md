# Enforced board — plan

Feature: one enforced Initiatives board (managers/D38) · Implements: none · Ticket: none
Target: `main` of wigley-ai-gui (branch `enforced-board`) and `main` of ai (branch `enforced-board`) · Written: 2026-12-14

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

The intake item becomes the card of one board, called **Initiatives**, that the app keeps. The app moves a card's state on worker events,
captures every message the user sends a manager as a hidden card, keeps every card that waits on the user in Needs you
until it is answered, and posts completion notices itself. Work one manager hands another lands as a card in the
owner's domain that waits on the user's now-or-backlog pick (managers/D43). Work put off to a token reset sits on a
reset list the app brings back at the reset (managers/D44). A worker's stop wakes its manager only when the worker went
silent. The worker's step tag and task list tell the truth.

Intake items covered: managers I29, I30, I19, I45, I48.

## Architecture

Systems touched:

- **ai repo** (`/Users/jonathonwigley/Documents/.worktrees/ai-enforced-board`):
  - `wigley-agents/tools/store-git`: local-first writes, with the push in the background
  - `wigley-agents/tools/intake`: the card fields and commands, JSON version 2, one running task at a time
  - `wigley-ai-marketplace/plugins/wigley/auri.json`: step triggers
- **app repo** (`/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-enforced-board`):
  - managers plugin: board writer, card links, card moves, capture, completion notice, reset list, manager Stop gate,
    wake rule, Initiatives section
  - mailbox plugin: the delivery policy for worker stops, and a `reset-list` kind
  - workflow plugin: step inference and the run switch, and the stale-list nudge
  - chat plugin: `start_session` `cards`
  - forms plugin: `ask_round` `cards`
  - agent-plugin rules and hooks

## Preconditions

Each was run at plan time; `wigley:make` re-runs them before the first subagent.

- `git -C /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-enforced-board merge-base --is-ancestor ace2d12c9 HEAD`: the app base is
  `Release auri 1.78.0`, which already holds Retro Builds' `src/plugins/workflow/main/approval-stop.ts`
- `git -C /Users/jonathonwigley/Documents/.worktrees/ai-enforced-board merge-base --is-ancestor 3feb33cb8 HEAD`: the ai base
- `test -x /Users/jonathonwigley/Documents/.worktrees/ai-enforced-board/wigley-agents/tools/intake/intake`
- `grep -n "needsManager = wait === null\|needsManager" src/plugins/managers/main/stop-reports.ts`: the wake rule this plan replaces is in place
- `grep -n "worker-stopped" src/plugins/mailbox/main/policy.ts`: worker-stopped sits in `record`, raised by `needsManager`
- `grep -n "resetsAt" src/plugins/claude-code/main/plan-usage.ts`: the app already knows the plan's reset time
- Before task 07 starts (not run at plan time): the branch is rebased onto the Worker Gaps Batch commits that add the
  workflow export `reviewerAtTurnEnd` (branch `stop-gate-plan-hold`, 9df6888f3; it names a reviewer only when the turn
  end begins a hold), once they are on origin/main:
  `git grep -n reviewerAtTurnEnd origin/main -- src/plugins/workflow/contract.ts` prints a line. That peer's edit to
  `stop-gate.ts` lands first, and 07 builds on it.

## Docs written ahead

Committed in one commit on each branch before the plan: app `b47287fcc`, ai `ccde839a9` (both on branch
`enforced-board`, unpushed).

- app: `agent-plugin/rules/manager.md`, `agent-plugin/rules/worker-of-manager.md`, `docs/features/managers/design.md`,
  `docs/features/mailbox/design.md`, `docs/features/workflow/design.md`, `agent-plugin/skills/mailbox/SKILL.md`,
  `docs/features/worker-stop-gates/design.md`, `docs/features/feature-contributions/design.md` (§ Triggers),
  `agent-plugin/skills/writing-auri-json/SKILL.md`
- ai: `wigley-agents/tools/intake/README.md`, `wigley-agents/tools/store-git/README.md`, `wigley-agents/domains/README.md`

## Mandatory Reads

- `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-enforced-board/AGENTS.md` (architecture rules, boundary
  scan, changelog, self-test and drive)
- `/Users/jonathonwigley/wigley-agents/WigleyRepos.md` and the ai repo's root `AGENTS.md`, for tasks in the ai repo
- `wigley:writing-code`, `wigley:writing-tests`, `wigley:codebase-design`

## Design Overview

### Settled decisions

From form 1797226739-4527360a, answered by the manager on the user's delegation ("manager answers… ask me only if
manager is unsure or there are multiple correct paths"), message 2641:

- **Store (Q1):** the intake ledger stays the one store. Writes are local-first: the tool appends and commits locally,
  returns at once, and pushes in the background, batched.
- **Name (Q2):** the board is **Initiatives** and each card an initiative. `board` and `work-board` keep their names.
- **Close (Q3):** the app moves a card to done on its worker's `result` with pushed commits, uses the result as the
  evidence, and posts the completion notice in the manager's chat. A result that says an install is needed opens a
  linked install card that waits on the user (D42). The manager can reopen.
- **Enforcement (Q4):** the app derives "waits on you". Managers no longer set `waits` by hand. A manager turn can't end
  with an unrouted capture: two Stop-hook nudges, then the capture shows in Needs you, marked unrouted. The gate is a
  free script (D41).
- **Cross-manager (Q5):** a `relay` makes the card in the owner's domain, owned by the owner manager, carrying the
  user's exact words and its origin, in state `offered`, waiting on the user's now-or-backlog pick (D43).
- **Wakes (Q6):** a worker's stop wakes its manager only when the run ended with no terminal action after the worker's
  two nudges, or when its process died mid-work. Every other stop moves the card and rides the manager's next turn.
- **Status (Q7, choice 3):** the app infers the step from facts and an agent's own call still wins. A finished run
  followed by new work starts a new run and list, manager rows included. Starting a task closes the running one. A
  bounded nudge fires when the list itself is stale.

From form 1797279012-f875d031 (the user's own picks):

- **Initiatives section:** a grouped list in today's style: Needs you (with a reason chip per card), In progress (each
  card's worker and step under it), then folded At token reset, Parked and Done today.
- **Worker rows:** unchanged. Which worker holds a card shows only in the Initiatives section.

Open cards that wait on nothing (`new`, `routed`, `in progress`) show under In progress.

### Reconciled rules

Settled by the main session after the drafters reported; every task follows them.

- **Pushed result closes, unpushed waits.** The app closes a card only on a `result` whose commits are all pushed: at
  least one root, none `unknown`, no unpushed commit since the merge base. A result with no roots closes nothing. A
  result with unpushed commits leaves the card in progress; the manager closes it with `intake close --evidence` once
  the push lands.
- **Install detection, one home.** An install is an item of the worker's final result's `You need to:` line (items
  split on `;`) that begins with the word `install` (`install Auri 1.79.0`). `installNeededOf` (task 06) is the only
  reader; there is no `Install needed:` line and no new `send_message` field. Task 06 opens the install card.
- **Relay.** The source card ends in state `moved`, its pointer naming the new card id, as `intake move` leaves it.
  The relaying manager sends the owner a `handoff` naming the new card id.
- **Unrouted.** The route gate gives up by writing `waits {kind: input, text: 'Unrouted: …'}` on the captured card
  through `BoardWriter.apply`; a captured card whose waits is `input` with a text starting `Unrouted`
  (`UNROUTED_PREFIX`) is `unrouted`, and it counts in Needs you.
- **Renumbered ids.** When the background pusher's merge renumbers an id, store-git appends it to a renumber log that
  nothing takes entries from, each with a rising `seq`. `intake show --json` reports a ledger's entries as `renamed`, the
  same list on every show. The app keeps the last `seq` it applied per ledger (`ManagersStore.loadedRenamedSeq()` /
  `saveRenamedSeq()`) and hands each newer entry, one at a time, to the board writer, which hands it to `CardLinks`,
  which rewrites the linked id.
- **wigley-push takes the writer lock** around each step that moves the ai repo's `main`, so it and the background
  pusher never move `main` at once.
- **Worker stop gate.** It nudges every run-ending stop with no terminal action, at most twice; a stop still silent
  after the nudges wakes the manager. A stop while the worker's own subagents or background tasks still run is quiet:
  no nudge, no wake.
- **Missed reset.** A reset that passed while the app was closed is sent at the next start.
- **Completion line** is an app notice in the manager's chat (chat's notice entry) plus `sessions.mark`.
- **The stop hold's reminder** keeps its own Stop hook, `managers.holdReminder`; the route gate does not carry it.

Decided notices (both forms): capture is hidden with no chat lines (form 1796610114-ee59ac17 Q2); D43 relays wait on
the pick; D44 reset list from plan usage; standing-changed is already next-turn; one plan in waves; a worker's start
carries its card ids; a worker's terminal action is a message it already sends (result, blocker, question, a form, a
plan hold); the app writes cards only through the intake tool; the Stop-gate nudges are free scripts; the manager rules
on intake, worker stops and duties are rewritten, and the completion Stop hook goes.

### Flow (after)

```
user message to a manager ──► chat.typedSent (manager row) ──► Capture.typed ──► BoardWriter.capture ──► intake capture → state captured (hidden)
manager routes it ─────────── intake update --route … ──────────► state routed / in progress, visible when open work
manager Stop with captures unrouted ──► managers.routeGate (fresh read, ≤2 nudges) ──► then waits input "Unrouted: …", shown in Needs you as "Unrouted"
held manager Stop whose reply names no hold ──► managers.holdReminder (its own hook)

start_session{cards} ──► CardLinks.link(row, cards) ──► intake link → card.rows += row
worker events ──► cardMovesOf(event, links) ──► BoardWriter.apply(moves):
   first turn              → in progress
   stage-held (plan ready) → waits review       (stage released → waits cleared)
   form with the user      → waits answer        (form answered → waits cleared)
   stage-sent-back         → waits cleared, in progress
   result, all pushed      → completion notice (app notice + mark) in the manager's chat
                              + install card (waits install) when `You need to:` names an install (task 06),
                              then close --evidence <result>
   result, not all pushed  → card stays in progress; the manager closes it once the push lands
   worker closed, no result→ unlink only (card stays open)
ask_round{cards} from a manager → those cards wait on the user while the form is open
show --json renamed[{seq,from,to}] ──► watch: entries above the kept seq, one at a time ──► BoardWriter.renamed ──► CardLinks.rename (linked ids rewritten)

relay: intake relay <from> <id> --to <domain> --words … ──► source card moved (pointer to the new id);
       owner ledger: new card, state offered, origin, waits pick; the relaying manager sends the owner a handoff
pick:  intake pick <ledger> <id> --now|--backlog --words … ──► routed/in progress or parked

park --until reset ──► At token reset fold ──► plan-usage resetsAt passes (or passed while the app was closed) ──► `reset-list` mail to the manager (interrupt)

worker turn ends ──► own subagents or background tasks still running? → quiet: no nudge, no wake (waitingOn own-work)
   else terminal action this run? (result | blocker | question | open form | plan hold)
   yes → worker-stopped, needs nothing → next-turn, card moved
   no  → worker's own stop gate nudges ≤2 → still none → worker-stopped wakes the manager (interrupt)
process died mid-turn → worker-ended wakes the manager; a rest after a terminal action → next-turn

workflow: fileWritten → make · ask_round → interview · wigley:review → review · wigley:wrap-up → close
          (an agent's set_workflow_step wins) · finished stage + new agent work → new run + fresh list (base rows too)
          intake task start Tn → the task already running goes back to pending (note "paused: Tn started")
          stale list at Stop (every task pending after a file write, or none running) → ≤2 nudges
```

### Card model (intake JSON version 2)

States: `captured` (new: hidden; not open work until routed), `new`, `routed`, `in progress`, `offered` (new: a
relayed card waiting on the pick), `parked`, `done`, `dropped`, `moved`. Open = new, routed, in progress, offered.
`captured` is neither open nor closed; `intake show --json` returns it with `open: false` and `captured: true`. A
relay leaves its source card `moved`, pointing at the new card.

New item fields: `rows` (app row ids of linked workers, list), `until` (`"reset"` or null; only on parked), `origin`
(`{ledger, id, words}` on a relayed card, else null; `id` is the qualified source card id `<from>/I<n>`), `closed`
(the `at` of the `close` event that made the card `done`, cleared by `reopen`, else null). `waits.kind` gains `pick` (offered cards) and `install`.

`waits` is written only with `--actor app`, on an open or a `captured` card; a manager's `--waits` is refused (exit 1,
naming the app as its writer), apart from `offered` cards, where the tool sets `pick` itself.

JSON versions: `show --json` and `due --json` are version 2; `ledgers --json` and `task show --json` stay version 1.
`show --json` also carries `renamed: [{"seq": n, "from": "<old id>", "to": "<new id>"}, …]`, the ledger's entries of the
renumber log in `seq` order (`[]` for none), the same list on every show. A `link` or `unlink` that changes nothing exits 0 and prints nothing.

### Out of scope

- Hermes or teammates' agents writing cards (R54.4): no in-repo door is built.
- A full-page kanban: the user picked the grouped list.
- Worker-row changes: the user kept rows as they are.
- `standing-changed` delivery: already next-turn.

## File Structure

Shared names (every part uses these exactly; the owning task's document is the source of each signature):

- Card id: `<ledger>/I<n>` (`managers/I29`), type `CardId = string` in `src/plugins/managers/contract.ts`.
- store-git (ai, task 01), in `wigley-agents/tools/store-git/store_git.py`:
  - `write_and_commit(..., push=None)`: `push` is `"background"` or `"foreground"`; `None` reads `STORE_GIT_PUSH`
    (`PUSH_ENV`), else `"background"`. Tests set `STORE_GIT_PUSH=foreground`.
  - `PUSH_MODES`, `PUSH_ENV = "STORE_GIT_PUSH"`, `PUSHER_LOCK = ".pusher.lock"`, `PUSH_STATUS = ".push-status"`,
    `push_pending(...) -> PushOutcome`, `wait_for_pusher(lock_root, timeout) -> bool`
  - one background pusher per clone at a time: the writing process takes a non-blocking flock on `.pusher.lock` and
    passes the locked descriptor to the child, whose command line ends `--lock-fd <n>`; its fetch and push run
    outside the writer lock, every step that moves `main` under it
  - `RENUMBERED = ".renumbered.jsonl"`, `RENUMBER_KEEP_DAYS = 30` and
    `read_renumbers(lock_root, ledger_path) -> list[dict]`: one ledger's entries of the renumber log,
    `{"seq", "at", "ledger", "from", "to"}` in `seq` order; nothing takes an entry out, and an append trims lines older
    than 30 days (D6)
  - `wigley-push`'s `PushRun.catch_up_main`, `PushRun.fast_forward_main` and `PushRun.pull_origin_main` move the ai
    repo's `main` under `store_git.writer_lock(<clone>/wigley-agents/domains)` (D9)
- intake commands (ai, task 02):
  - `intake capture <ledger> --text <message> --source <ref> [--actor app]` → prints `I<n> add`; state `captured`
  - `intake link <ledger> <id> --row <rowId>`; `intake unlink <ledger> <id> --row <rowId>`; one that changes nothing
    exits 0 and prints nothing
  - `intake relay <from-ledger> <id> --to <domain> --words <text> [--source <ref>]` → prints `<from>/I<n> relay` then
    `<domain>/I<k> add`; the source card ends `moved`, pointing at `<domain>/I<k>`
  - `intake pick <ledger> <id> (--now|--backlog) --words <text> --source <ref>`
  - `intake park <ledger> <id> [--until reset] --why <text>` (`update --state parked` keeps working, without `until`)
  - `intake update <ledger> <id> --waits <kind> <text> --actor app` / `--waits none --actor app`, taken on a
    `captured` card too
  - `intake add <ledger> --request <text> --title <title> --route follow-up --source <card id> --waits install <text> --actor app`:
    the install card (D1)
  - `intake close <ledger> <id> --evidence <text> [--actor app]`
  - `intake show <ledger> --json` and `intake due <ledger> --json` → `version: 2`; `show --json` carries
    `renamed: [{"seq", "from", "to"}]`; `ledgers --json` and `task show --json` stay version 1
  - `intake task start <id>`: the task already in progress goes back to `pending` with the note `paused: <id> started`
- App, `src/plugins/managers/contract.ts` (task 03):
  - `cardIdOf(ledger: string, id: string): CardId`, `cardRefOf(card: CardId): { ledger: string; id: string } | null`
  - `INITIATIVE_WAITS_KINDS = ['answer', 'review', 'input', 'pick', 'install']`; `type CardWaits = InitiativeWaits`
  - `type CardMove = { card: CardId } & ({ kind: 'start' } | { kind: 'waits'; waits: CardWaits | null; clears?: CardWaits['kind'] } | { kind: 'close'; evidence: string } | { kind: 'link'; row: string } | { kind: 'unlink'; row: string } | { kind: 'install'; text: string })`
    (an `install` move's `card` is the source card; the new card opens in its ledger)
  - `interface InitiativeOrigin { ledger: string; id: CardId; words: string }`
  - `Initiative.id` is a `CardId`; `Initiative` gains `state` values `captured`, `offered` and `moved`, and `rows`,
    `until`, `origin`, `closed: number | null`, `unrouted: boolean`
  - `UNROUTED_PREFIX = 'Unrouted'`: `unrouted` is `state === 'captured' && waits?.kind === 'input' && waits.text`
    starting with `UNROUTED_PREFIX`; `needsYou` and `needYouCount` count an unrouted card (read by 05, 08, 10)
- App, managers main:
  - `board-writer.ts` (task 03): `interface BoardWriter { capture(ledger: string, text: string, source: string): Promise<CardId>; apply(moves: readonly CardMove[]): Promise<void>; renamed(renamed: ReadonlyMap<CardId, CardId>): void; }`,
    `createBoardWriter(deps): BoardWriter & Disposable`
  - `initiatives-watch.ts` (task 03): `initiativeOf(snapshot: InitiativesSnapshot, card: CardId): Initiative | null`;
    `InitiativesWatch.refresh(ledgers?: readonly string[]): Promise<InitiativesSnapshot>` (D10);
    `createInitiativesWatch`'s deps gain `renamed(renamed: ReadonlyMap<CardId, CardId>): void` (one renumber per
    call), `renamedSeq: { of(ledger: string): number | null; set(ledger: string, seq: number): void }` (the kept last
    seq) and `ready: Promise<unknown>` (the first list waits for it)
  - `card-links.ts` (task 04): `interface CardLinks { link(row: string, cards: readonly CardId[]): void; cardsOf(row: string): readonly CardId[]; rowsOf(card: CardId): readonly string[]; forget(row: string): void; restore(isOpenRow: (row: string) => boolean): void; rename(renamed: ReadonlyMap<CardId, CardId>): void; }`,
    `createCardLinks(deps): CardLinks`
  - `managers-store.ts`: `ManagersStore.loadedCards()` / `saveCards(cards)` and `loadedRenamedSeq()` / `saveRenamedSeq(seqs)` (task 04);
    `ManagersStore.loadedResets()` /
    `saveResets(resets)` (task 08)
  - `card-moves.ts` (task 04): `type BoardEvent = { kind: 'turnStarted' } | { kind: 'stageHeld' } | { kind: 'stageReleased' } | { kind: 'sentBack' } | { kind: 'formWithUser'; open: boolean } | { kind: 'result'; text: string; pushed: boolean; installNeeded: boolean } | { kind: 'closed' }`,
    `cardMovesOf(event: BoardEvent, cards: readonly CardId[]): CardMove[]` (pure; it makes no install move),
    `isFormWithUser(held: readonly HeldRound[] | undefined, hasOpenForm: boolean): boolean`
  - `capture.ts` (task 05): `createCapture(deps: CaptureDeps): Capture` (`typed(rowId, text, images)` and
    `settled(rowId): Promise<void>`), `captureText(text: string, images: number): string | null`
  - `route-gate.ts` (task 05): `ROUTE_GATE_HOOK = 'managers.routeGate'`, `UNROUTED_WAITS: CardWaits`,
    `createRouteGate(deps: RouteGateDeps): RouteGate`
  - `completion-notice.ts` (task 06): `installNeededOf(text: string): string | null` (D4, the one install reader),
    `completionText(...)`, `createCompletionNotice(deps: CompletionNoticeDeps): CompletionNotice`, with
    `CompletionNotice.result(workerRow: string, result: { text: string; pushed: boolean; managerRow: string | undefined; cards: readonly CardId[] }): Promise<void>`
  - `form-card-waits.ts` (task 06): `createFormCardWaits(deps: FormCardWaitsDeps): FormCardWaits`
  - `stop-gate.ts`: `StopGateEvent` (task 06, was `CompletionCheckEvent`); `sentToManager` exported,
    `terminalActionOf(facts): TerminalAction | null`, `SILENT_STOP_LINE`, `MAIL_DEADLINE_MS` and the gate's
    silent-stop nudge (task 07); `StopGateDeps` gains no member (a plan hold is read through the peer's
    `reviewerAtTurnEnd`)
  - `stop-reports.ts` (task 07): `createStopReports` gains `started(sessionId: string): void`; `StopReportsDeps` gains
    `planHeld(workerId: string, runStartedAt: number | null): boolean`
  - `reset-list.ts` (task 08): `ResetListDeps`, `createResetList(deps: ResetListDeps)`,
    `resetListText(resetAt: number, now: number, cards: readonly Initiative[]): string`; `ResetsRecord` is keyed by
    profile, then by plan row `kind`: `{ ahead: number | null; sent: number | null }`
  - `hold-note.ts` (task 09): `HOLD_REMINDER_HOOK = 'managers.holdReminder'`, `holdReminderText(waiting: number): string`,
    `createHoldReminder(deps): HookHandler`
- App, other plugins:
  - chat (`src/plugins/chat/contract.ts`): `LaunchRequest.cards` and `ChatMainEvents.sessionOpened.cards`, and the
    `start_session` input `cards?: string[]` (task 04); `ChatMainEvents.typedSent: { sessionId: string; text: string; images: number }`
    and `ChatMainExports.notice(sessionId: string, text: string, tone: 'info' | 'error'): void` (task 05)
  - forms (`src/plugins/forms/contract.ts`, task 06): `Round.cards`, `RoundCards`, `formsCardsSlot` (`forms.cards`);
    `ask_round` input `cards?: string[]`
  - mailbox (`src/plugins/mailbox/contract.ts`): `TerminalAction`; `worker-stopped` gains `needsManager` and
    `terminal` and its `waitingOn` loses `'open-form'`; `worker-ended` gains `needsManager` and `terminal` (task 07);
    kind `reset-list` (interrupt), data `{ kind: 'reset-list'; resetAt: number; cards: readonly string[] }` (task 08)
  - workflow (task 11): `TurnFact`, `SessionFlow.stepReportedInTurn` and `.turnFacts`, `TurnWork.didWork`, signals
    `appToolCalled` and `workResumed`, `fileWritten.agentId`, `TriggerDecl`'s `tool` kind; (task 12)
    `STALE_LIST_GATE_HOOK = 'workflow.staleListGate'`, `createStaleListGate`, `StaleListGateDeps`, and
    `ChecklistHookDeps` and `checklistReplyOf` exported
- Stop hook scripts: `agent-plugin/scripts/route-gate/` (task 05), `agent-plugin/scripts/hold-reminder/` (task 09,
  `completion-check/` renamed), `agent-plugin/scripts/stale-list-gate/` (task 12)

Existing files each task modifies are named in its task document. New files:

- `src/plugins/managers/main/board-writer.ts` (+ test): the one place the app runs intake writes, serialised
- `src/plugins/managers/main/card-links.ts` (+ test): worker row ↔ cards
- `src/plugins/managers/main/card-moves.ts` (+ test): the pure event → move fold
- `src/plugins/managers/main/capture.ts` (+ test): user message → hidden card
- `src/plugins/managers/main/completion-notice.ts` (+ test): the app's own completion line and install card;
  replaces `completion-check.ts`'s completion half
- `src/plugins/managers/main/form-card-waits.ts` (+ test): a manager form's cards wait on the user while it is open
- `src/plugins/managers/main/route-gate.ts` (+ test): the manager Stop gate on unrouted captures
- `src/plugins/managers/main/reset-list.ts` (+ test): the D44 reset mail
- `src/plugins/forms/main/round-cards.ts` (+ test): the `forms.cards` slot writer
- `src/plugins/workflow/main/stale-list-gate.ts` (+ test): the stale-list nudge
- `agent-plugin/scripts/route-gate/hook.py`, `agent-plugin/scripts/stale-list-gate/hook.py` (+ tests)

Boundary rules: managers reaches workflow, mailbox, chat, forms only through their contracts; the app reaches the
ledger only through `board-writer.ts` (writes) and `initiatives-watch.ts` (reads).

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 03 → 04 → 05 → 09 → 12 → 13 → 14

Changelog: task 13 writes every `CHANGELOG.md` `## Unreleased` entry; no other task lists `CHANGELOG.md` or writes a
changelog line (D20). `npm run lint` runs `scripts/check-changelog.mts`, which fails a branch that changes app code
against `origin/main` with no entry line, so until 13 an app task's "`npm run lint` passes" means every lint step but
that one: the missing-entry failure alone is expected. Task 13's commit makes the whole `npm run lint` pass.

### Wave 1
- [x] [Background push in store-git](01-store-git-background-push.md)
- [x] [Board writer and card model](03-board-writer.md)
- [x] [Worker stops wake only on silence](07-stop-wakes.md)
- [x] [Step inference and run switch](11-step-inference.md)

### Wave 2
- [x] [Card fields and commands in intake](02-intake-card-commands.md) — after 01
- [x] [Card links and moves](04-card-links-and-moves.md) — after 03
- [x] [Completion notice and form cards](06-completion-notice.md) — after 03, 07
- [x] [Initiatives section](10-initiatives-section.md) — after 03

### Wave 3
- [x] [Capture and the route gate](05-capture-and-route-gate.md) — after 03, 04
- [x] [Token-reset list](08-reset-list.md) — after 03, 04, 07, 10

### Wave 4
- [x] [Wire the board into managers](09-managers-wiring.md) — after 03, 04, 05, 06, 07, 08

### Wave 5
- [x] [Stale-list gate](12-stale-list-gate.md) — after 05, 09, 11

### Wave 6
- [x] [Doc re-read](13-doc-re-read.md) — after every code task
- [ ] [Final verification](14-final-verification.md) — after 13

## Run log

Review base: 6672b94c5
### Groups
- 03 · deep · b976c4378 · diff read: every Produces signature present in contract.ts, board-writer.ts, initiatives-watch.ts; wave 1 typecheck passed · concerns: start.ts (09's file) passes inert watch deps; start.test show scripts moved to version 2; several multi-line comments; first list waits one microtask on ready
- 11 · deep · ec7b393d8 (app), 337f95a0e (ai) · diff read: TurnWork.didWork, fileWritten.agentId, TurnFact, stepReportedInTurn, turnFacts, appToolCalled, workResumed, tool trigger kind present; wave 1 typecheck passed · concerns: a Bash-only toolStarted row built per Decision 7a, not the task table; a level-skill reload resets the fix-cycle counter mid-run (untested); resumeMake's /wigley:make no longer moves the flow; firstClaimStageId duplicates firstStageOf; LAND_SLOT names a slot in the engine; tests outside the file list edited for typecheck
- 01 · deep · 8f26bfe2e (ai) · diff read: PUSH_MODES, PUSH_ENV, PUSHER_LOCK, PUSH_STATUS, RENUMBERED, push_pending, wait_for_pusher, read_renumbers, write_and_commit present; wigley-push takes writer_lock; py_compile passed · concerns: six decision cases rewired through LAND_ORIGIN_BEFORE_THE_LOCK; decision refusal text still says sync; WigleyRepos.md edited outside the file list; test_pusher_coalesces reads the process list (flake risk); Popen ResourceWarning possible
- 04 · deep · 079f1322d · diff read: CardLinks, createCardLinks, BoardEvent, cardMovesOf, isFormWithUser, store loadedCards/saveCards/loadedRenamedSeq/saveRenamedSeq, chat cards present; typecheck at e2e5cc7f6 passed · concerns: CardLinks doc comment seven lines; managers.json descriptions in start.ts and manifest.ts omit the new keys (09, 13); every save now writes cards and renamedSeq
- 05 · deep · e55a1dae9 · diff read: every Produces signature present in chat/contract.ts, chat/main/start.ts, managers/main/capture.ts, managers/main/route-gate.ts, scripts/route-gate/hook.py; npm run typecheck passed in the worktree · concerns: modeOf copied a fourth time and route-gate/hook.py duplicates stop-gate/hook.py bar its id (merging touches 06/07/09/12 files); oxfmt not run; multi-line comments on Capture and RouteGate interfaces; unchecked 2001-char send-with-image test row; AGENTS.md map rows for the new files left to 13; the Stop hook answers nothing until 09 wires it
- 02 · deep · ai 962b96900 · diff read: capture, link, unlink, relay, pick, park, the --actor app rule, install waits, JSON_VERSION 2 with captured and renamed, the task-start pause and every named constant present in intake; intake and sources.py py_compile clean · concerns: README lacks install, bare origin.id and closed (13 owns); test_closed_time hand-writes a link line after close; in-lock recheck test waits a fixed 1 s; nothing in the retro reads a relay event's to; history prints [] as a captured item's route; relayed-to evidence line follows the README not the task; clone_prefix uses store_git.GIT_TIMEOUT_SECONDS; show --json leaves moved items out; test_relay_origin_follows_renumbers relies on 01's fetch-before-push
- 07 · deep · 8dbca7301 · Diff read: every Produces line present in contract.ts, policy.ts, stop-reports.ts and stop-gate.ts; start.ts wires reports.started and planHeld; typecheck passes · concerns: design.md 126-140 (worker-stop-gates) still counts a ticked plan box and only its own manager's hold, words the silent line differently; worker-ended records saved before this change carry no needsManager; multi-line comments (createStopReports, StoppedWorker/EventData, TerminalAction, terminalActionOf, missingOf, closeWindow); no start.test row pins reports.started or planHeld wiring; an open form while own work runs now arms the stall timer; facts and mail deadlines both 2000 ms
- 06 · hard · d1cb60b01 · Diff read: every Produces line present (completion-notice.ts, form-card-waits.ts, StopGateEvent in stop-gate.ts with the completion-check alias, Round.cards, RoundCards, formsCardsSlot, withRoundCards wired in the review hold, ask_round cards schema and golden); typecheck passes · concerns: kinds/registry.ts reserves cards as an args key and mcp-wording/round tests pinned field lists now naming cards (outside the file list); SKILL.md cards bullet placed after the first ask_round bullet since no wait bullet exists; AGENTS.md map rows for the new files left to 13; completion-text label rows tested through result()
- 10 · hard · f22071600 · Diff read; typecheck passes; look signed off by the user in form 1797299377-73d29cfc (choice 1, after one manager send-back) against ref-initiatives-section.png · concerns: demo step's first beat runs before the worker rows exist, so the render needed a reset and step back; docs/features/managers/design.md:432 paraphrases the old Held-messages line (task 13)
- 08 · deep · 17f4ac591 · Diff read: every Produces line present (reset-list kind and EventData, interrupt delivery, usage in reads.main, loadedResets/saveResets/ResetsRecord, createResetList and resetListText); typecheck passes · concerns: multi-line comments in reset-list.ts; manifest header comment left for 13; a failed resets save is logged and the lists still send
- 09 · deep · 4089241b9 · Diff read: hold-note.ts exports HOLD_REMINDER_HOOK, holdReminderText and createHoldReminder; start.ts wires board writer, capture, route gate (ROUTE_GATE_HOOK), completion notice with installNeededOf, form card waits and reset list; completion-check files and hook renamed to hold-reminder with no live references left; typecheck passes · concerns: reset list reads the published initiatives slot, so a reset during a demo finds no cards; form card waits are not seeded at start; multi-line comments; new start.test rows rely on microtask order and are unrun; savedState now compares only managers, workers and ended (store writes extra keys since 04)
- 12 · hard · ec31fbcda · Diff read: checklist-hook.ts exports ChecklistHookDeps and checklistReplyOf; stale-list-gate.ts exports STALE_LIST_GATE_HOOK, StaleListGateDeps, StaleListGate, createStaleListGate, wired in workflow start.ts; hook.py has STALE_LIST_GATE_HOOK, MODES, decide, is_gated, main; hooks.json Stop entry added; typecheck passes · concerns: a forget during an awaited checklist read can write a closed session's count back; README hooks table row wider than its padding; no start.test row pins the gate's wiring; docs/features/workflow/design.md not updated; hooks.json description lacks a space in 'stale,a manager's'
- 13 · standard · 09112f00c · Diff read of every doc; CHANGELOG Unreleased holds the run's entries; npm run lint passes (changelog check included) after the oxfmt commit 09112f00c; ai commit 8d31b293d (intake README); unit tests run at the test gate · concerns: decision and intake refusal texts still say 'sync from origin' though store-git no longer syncs before a write (code gap); the rest of the managers, workflow and mailbox design prose was checked by identifier, not re-read line by line; new oxlint no-useless-spread warnings in capture.ts:82, form-card-waits.ts:88 and managers start.ts
### Contract changes
- LedgerShowRead ok variant: renamed → renamed plus renamedUnread: boolean, entry type exported as LedgerRenumber · why: the pure reader must tell an unreadable renamed from an empty one · consumers: none outside 03 · group 03
- 07: sentToManager returns [] when startedAt is null (was: all mail); new export planHeldSince(flow, runStartedAt) in stop-reports.ts; report key gains waitsOnOwnWork. Consumers: 06 if it reads mail per run.
- 08: the row type inside ResetsRecord is the exported interface RowResets { ahead; sent } (same shape); no other task reads it.
- 12: checklist-hook.ts also exports modeOf, which the stale-list gate reuses rather than copying.
### Rulings
- Review base per repo: app 6672b94c5, ai 27d3ae5d8 (both branches rebased onto origin/main at preflight; app docs commit's worker-stop-gates conflict kept both the new silent-stop line and origin's not-proven line) — origin had moved 8 (app) and 116 (ai) commits — a wrong base widens the review range · main agent
- Task 07 held: its precondition (reviewerAtTurnEnd on origin/main, peer branch stop-gate-plan-hold) is not met at preflight; 01, 03, 11 start without it — 07 builds on a peer seam not yet landed — 07 and its dependents (06, 08, 09, 12) wait · main agent
- LedgerShowRead ok variant also carries renamedUnread and exports LedgerRenumber (contract change, watch-only) · group 03 · group 03
- Unreadable renamed logs once, applies nothing and keeps no seq on a first read · group 03 · group 03
- afterMatch records enteredFrom on a trigger into a finishing or land-slot stage (Decision 10a) · group 11 · group 11
- workResumed fires only for a turn that started on a finishing stage; carrySince is the turn start · group 11 · group 11
- 07 waits for worker-layer and stop-gate-plan-hold to land on origin/main rather than building on the peer tip: that tip predates origin's last 8 commits and rebasing it locally conflicts in the peers' own changelog and docs — the peers resolve their own conflicts when wigley-push lands them — 07, 06, 08, 09, 12 start later · main agent
- push_pending gains lock_fd and the push subcommand --lock-fd for the background child (contract change, internal) · group 01 · group 01
- restore saves whenever the current map held rows before the merge; a restored row goes after current rows · group 04 · group 04
- 05: the route gate's board writes are fire and forget, a failed write logged; a stop whose read outlived a turnFinished or forget passes unchanged; marks and clears go in one apply, marks first; chat's notice export logs and skips the preview row; a card counts as marked only when its waits equals UNROUTED_WAITS · group 05
- 02: link and park take new, routed, in progress and parked items, unlink every state but moved; park and relay trim their text, relay keeping inner newlines; relay takes captured items too, as the README's relay help says · group 02
- Rebased the app's enforced-board onto local main b92995802, which holds stop-gate-plan-hold (reviewerAtTurnEnd, pushed to origin by its peer), and started 07; conflicts merged in worker-of-manager.md (our terminal-action, cards and install bullets with main's final-result wording), worker-stop-gates/design.md (Silent stop keeps main's rule that only a hold the turn's end begins counts), and managers/manifest.ts (task 10's Initiatives text without the send-at-once phrases main removed); typecheck passed after the rebase
- Rebased the ai enforced-board onto origin/main 6db1d77c4 (27 commits); store-git README merged to keep origin's new task-cost caller beside the relay rows and the STORE_GIT_PUSH line; wigley-push merged by a fix subagent (opus-medium): origin's wait-out-busy-main poll runs outside the writer lock, then main_lock re-checks main and moves it, pull_origin_main keeps 01's local rebase onto the fetched origin/main; task-cost leaves push unset, so it pushes in the background like the other ledger tools; all four scripts py_compile clean. New ai commits: 01 4c56d8336, 02 b7413221d
- sentToManager returns none when startedAt is null (no run heard, no message ends one); planHeldSince exported from stop-reports.ts as the one home of the run-began-the-hold rule; report key gains waitsOnOwnWork so an own-work wait ending at a stall mark is not dropped as a repeat; a gate mail-read miss leaves the stop unjudged; a stop-report mail-read miss counts no terminal action · group 07
- two missed resets of one row send only the later one, at start as mid-run; sent is saved before the send · group 08
- the install add runs before the close, per the Decision over the test list's order; the drive real-intake switch reads services.agentEnvironment since services.processes has no environment · group 09
- every non-stale judgement resets the streak, skips included; all pending reads each item's own done and running fields · group 12
- Review range after the rebase: app b92995802..cbcef9eed (the logged base 6672b94c5 was rewritten by the rebase onto main b92995802), ai 6db1d77c4..8d31b293d; 5 correctness lanes by cluster (ai tools, workflow, board core, stops and wiring, page and docs) and 3 plan-and-design lanes by plan part · main agent
- check-runs.ts:330 Promise.all([...record.pending]) → Promise.all(record.pending) came from wave 1's lint autofix (cbed315d7); behaviour is the same (Promise.all iterates the Set at once), kept (review #36)
### Review rounds
- Round 1 at cbcef9eed: 8 lanes, NEEDS FIXES, 60 findings (16 Important, 44 Minor) + 1 pre-existing; report scratchpad review-cbcef9eedb962e89e6cdea6da05ed07a1985326c.md; every recommendation taken per WigleyRepos.md § Review; no lead-applied edits (all fixes through subagents)
- Fix cycle 1: app 8349a001e..5bed31385 (8dfba04eb, d26c6fc69, cf4045300, 5bed31385) plus prose-only 1aad0fda0; ai 8d31b293d..c76d45ab5. Risk High (background push and pusher fork, stop gating and wake rules, run starts, capture timing): re-review, correctness lane only.
- Fix cycle 2: app c9792694e..d4a8fca87, ai b52c8aafd. Risk High (workflow trigger and fold signal contract, resumed-work plan read, stop-report wake): re-review, correctness lane only. Repeats board#1 (link skip on stale read) and wm#1 (restart run start) sent to the user, form 1797310614-7f7b3c1d.
### Test gate
- ed5b23b73 + ai 5d4cfc10b: npm test 25329/25330 (node-files watch_TempFileEvent timing test fails under full load twice, passes alone 73/73; src/main/files untouched by the run); typecheck OK; lint OK (warnings only); agent-plugin pytests 12 suites OK; store-git 38, intake 66, decision 77, research 58, wigley-push 55, retro 410 OK. Typecheck error in chat-sessions.test table fixed in ed5b23b73.

## Hand-off

**Cold read.** Seven cold plan reviewers read every task. About 70 gaps and rulings, each with its outcome:
[cold-read-fixes.md](cold-read-fixes.md) (61 fixed, 1 rejected, 7 pointing at another fix or no gap, 1 settled by the
main session). The most serious, all fixed:
- `Initiative.id` is now a card id (`<ledger>/I<n>`), so 05, 08 and 10 read one form (03).
- A `waits` clear names the kind it clears (`clears`), and form-card waits set only on a card with no waits, so one
  writer never wipes another's wait on the user (03, 04, 06).
- The watch is held by a `ready` dep until `managers.json` loaded and `CardLinks.restore` ran; renumbers cannot be
  lost (03, 04, 09).
- Stop reports read a plan hold begun this turn from the flow (`planHeld` dep), not the gate's `reviewerAtTurnEnd`,
  so a held worker never counts as silent (07).
- `ResetsRecord` is per profile and plan-row kind: every window passing is a reset (08).
- The pusher's lock is taken by the parent before the child starts; `wigley-push` takes no writer lock when
  `domains/` is missing (01).
- A `closed` timestamp on the item feeds Done today, since an unlink bumps `updated` (02, 03, 10).
- Task 14 runs the worktree's own `intake` against a scratch ledger, never the one on PATH.
- Rejected: dropping 05 → 04 (D21 keeps it: both edit `chat/contract.ts`). Task 05's rung became deep.

**Notices not yet sent (Decided):**
- A shell command alone never resumes a finished run (11, Decision 7a): no read-only command list in the app.
- Changelog lines: task 13 writes every entry; each earlier task's lint changelog step fails until 13 (D20).
- A missed token reset is sent at the next start; per-profile, per-window resets are kept in `managers.json` (D16, 08).
- Renumbered card ids reach the app through store-git's `.renumbered.jsonl` seq log, read by cursor (D6).
- Peer seam: task 07 waits on the Worker Gaps Batch commit 9df6888f3 (`reviewerAtTurnEnd`) reaching origin/main
  (§ Preconditions).
- `terminalActionOf` lives in `stop-gate.ts`; the route gate is copied rather than moved (drafters' calls).
- A card linked to several workers closes only on the last open worker's pushed result (04, 09).
- Card ids use the ledger name `intake ledgers` lists; aliases are unsupported (03, start_session's description).
- The 16 readings the editor chose where a reviewer gave none: [cold-read-fixes.md](cold-read-fixes.md) § Picks.
