# Own restart, the app's side — plan

Feature: own-restart · Implements: none · Ticket: none
Target: main · Written: 2026-12-23

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A long Claude session restarts as a fresh conversation in the same row. It loses no form, message, task or claim, no
message goes out twice, and Chat shows one dim line for it. The feature ships with `own-restart.on` off, and with it off
every path is today's.

## Architecture

Chat gains the mechanics: a gate that can wait for a script, a hidden note turn, and the swap with its undo and its
recovery. A new plugin, `own-restart`, collects facts, asks the `carry-over` command, and drives chat through two
exports. Sessions learns that a conversation id can change on the same work. The form service finds a row's forms by its
past ids. Every other plugin only listens. The design is `../design.md`; this plan does not repeat it.

Systems touched: chat, sessions, the shared form service, forms, managers, mailbox, workflow, claude-code, auto-compact,
auto-retro, session-log, agents, scoped-agents, usage, the process and file seams.

## Preconditions

Each is re-run by `wigley:make` before the first group.

- wigley-ai-gui's plan base is `eeb78f308d49567de74e513c6319da3f8ddb5145` (auri 1.131.2): `git merge-base HEAD origin/main`.
  When `origin/main` has moved, rebase first and pipe the changed files through `plan.py waves --check --changed -`.
- The sign-in work is in the base (`contextReset` carries `isNewConversation`):
  `grep -n "isNewConversation" src/plugins/chat/contract.ts` prints a line.
- The unheld-turn check is in the base: `grep -n "checkUnheldTurns" src/plugins/chat/main/chat-sessions.ts` prints a line.
- No `own-restart` plugin exists yet: `ls src/plugins/own-restart` fails.
- The four calls' contract is readable. The copy on the ai repo's `main` is an older draft until the scripts land. When
  `ls /Users/jonathonwigley/Documents/ai/wigley-agents/tools/carry-over/limits.json` prints the file, read the `README.md` beside it;
  until then read `/Users/jonathonwigley/Documents/.worktrees/ai-own-restart/wigley-agents/tools/carry-over/README.md`.
- No other session lands on the app repo while this run lands: the board (`read_board`).

## Docs written ahead

The commits from `a2d6369b7` on that touch the files below (hashes change at a rebase; every subject names own restart):

- `docs/features/own-restart/design.md` and `look/`
- `AGENTS.md`: the `own-restart/` entry, the `wait` verdict, the carried-id rule
- `agent-plugin/scripts/relay/README.md`: `row_id`
- `docs/features/agent-chat/claude-stream.md` § A Stop hook that continues the turn

## Mandatory Reads

- `docs/features/own-restart/design.md`, whole
- `AGENTS.md`: § Intent, § README, changelog and boundary, § Running and testing, and the § Architecture bullets on the
  plugin the task touches
- `docs/features/agent-chat/design.md` for tasks 06, 08, 09, 15, 16 and 18, the sections on the queue, restart and restore
- `docs/features/auto-compact/design.md` for tasks 04, 06, 09 and 17
- `wigley:writing-code` and `wigley:writing-tests`

## Design Overview

```
message / rest / checkAt / /restart
        │
        ▼
own-restart ── facts ──► carry-over decide ── none ──► today's path
        │                                 └─ compact ► chat.compact, or the held send
        │ note
        ▼
chat.writeNote ──► hidden note turn ──► carry-over note ──► note ready (saved)
        │                                                    waits for the next plain message
        ▼
chat.swapConversation
   build ─► save swap record ─► end old process ─► start new, id carried ─► save ─► first message
        │                                                                    │
        │ a start that fails: undo, message goes to the old conversation     ▼
        ▼                                                     turn starts: conversationCarried, the line
```

**Decisions**

- The settled design is `../design.md`, from Software Factory's forms and its six rulings; no task opens it again.
- The user's pick, 2026-12-23: a session that restarted has one resume entry, opened where it ended with all its earlier
  chat above.
- Settled in the plan:
  - `CompactionTrigger` in `contracts/agent.ts` stays as it is. Only chat's `SessionCompaction.trigger` gains `'restart'`,
    since no harness ever reports one.
  - The entry kind, its look and its channel come first and alone, so the look is signed off before other work builds on it.
  - Chat's event types for the feature are declared with the row's past ids (08), so the listeners (12, 13) build beside the
    note turn.
  - A held message counts as the wait's own. `writeNote` and `swapConversation` called from inside a gate's `run` are not
    refused for it.
- **Look sign-off.** When 01 is committed, the main agent renders the closed and the open line in a drive run at
  2292x1329 points, 2x, checks them against `../look/mock-closed.png` and `../look/mock-open.png`, and sends a form with
  `look: { sign_off }`. Tasks that touch none of 01's look files go on meanwhile; 18 waits for the answer.

**Out of scope**

- The `carry-over` scripts, `tools/handoff`, the retro's `HOST_ID_FIELDS`: Custom Compaction builds them.
- Turning the switch on: Software Factory's word.
- Codex sessions, subagents, a fork in place of a fresh start.
- The escalation monitor's own state, outside the app.

## File Structure

Paths are under `src/` unless they start with another root folder. A new contract line gets no comment: the repo's rule
allows only a sentence with a link to an external issue, so contract facts live in `../design.md`.

**New files**

| File | Task | Why |
|---|---|---|
| `shared/carried-text.ts` | 01 | the one rule that cuts the carried text from a shown text |
| `shared/latest-usage.ts` | 04 | the usage fold two plugins use |
| `shared/agent-forms/form-owner.ts` | 07 | the one ownership rule |
| `plugins/chat/main/carried-conversations.ts` | 08 | the lasting record of swaps and note turns, by conversation |
| `plugins/chat/main/send-wait.ts` | 06 | the state of one waiting gate, away from `chat-sessions.ts` |
| `plugins/chat/main/note-turn.ts` | 09 | the note turn's state machine |
| `plugins/chat/main/conversation-swap.ts` | 15 | the swap's steps, record and undo; 16 adds recovery |
| `plugins/chat/main/chain-history.ts` | 18 | one history from the conversations a row went through |
| `plugins/own-restart/manifest.ts`, `main/carry-over.ts`, `main/facts.ts`, `main/note-state.ts` | 14 | the client of the four calls, the facts as pure functions, the saved note state |
| `plugins/managers/main/carried-prefix.ts` | 12 | the decisions and reminders a carried manager's first message leads with |
| `plugins/own-restart/main/start.ts` | 17 | the wiring; the plugin has no page part, so `plugins/page.ts` gets no entry; 19 wraps its process runner |
| `plugins/own-restart/main/row-runs.ts` | 17 | one run per row: the triggers, the gates' answers, the timer, the failure count |
| `plugins/own-restart/main/start-tokens.ts` | 17 | a conversation's context size at its start, saved so an app start keeps it |
| `plugins/auto-compact/contract.ts` | 17 | publishes the cold-send threshold, since a plugin reads only its own settings |
| `plugins/own-restart/main/stand-in.ts`, `main/selftest-script.ts`, `main/drive-actions.ts` | 19 | the stand-in `carry-over`, the self-test steps, the drive action `own-restart.prepare`; 19 also puts `demoSkip` in the manifest |
| `plugins/chat/main/own-restart-forms.test.ts` | 20 | fifteen of the sixteen form cases over the real stores; case 4 is 07's `carried_FinishedUnreturned_CollectReturnsIt` |

`chat-sessions.ts` is 277 KB: a task adds state and calls to it, and puts logic in the new module. An implementer reads it
by the functions its task names, never whole.

**Shared names and signatures**

```ts
// contracts/agent.ts — 01
ChatEntry |= { kind: 'restart'; id: string; at: number; beforeTokens: number | null; afterTokens: number | null;
               reason: string; durationMs: number; path: string; raw: unknown[] }

// shared/carried-text.ts — 01
export function withoutCarriedText(text: string): string               // called in main only: the page draws what main sends
export function withoutCarriedEntry(entry: ChatEntry): ChatEntry | null // null: no text and no image is left
export function carriedTextBody(text: string): string                  // the saved text without its two marker lines

// plugins/chat/contract.ts — 01
SessionCompaction.trigger: CompactionTrigger | 'restart'
channel call restartText(sessionId: string, entryId: string): Promise<string | null>   // null: the file is gone

// contracts/processes.ts, contracts/files.ts, contracts/platform.ts — 02
ProcessRunOptions.input?: string
Files.writePrivate(path: string, text: string): Promise<void>          // mode 0600
ProgramName |= 'carry-over'
FakeRun.input: string | undefined                                      // shared/fake-processes.ts

// plugins/sessions/contract.ts — 03
SessionInfo.pastSessionIds?: readonly string[]                         // oldest first; absent reads as []
OwnedSession.setHostSessionId(hostSessionId: string, options?: { carried?: true }): void
interface HostSessionChangedEvent extends AgentSession { carried?: true }
SessionsMainEvents.hostSessionChanged: HostSessionChangedEvent
SessionsMainExports.addStopPass(isPassed: (rowId: string) => boolean): Disposable

// shared/latest-usage.ts — 04
export type LatestUsage; export function withAgentEvent(latest, hostSessionId, event): LatestUsage   // moved unchanged

// contracts/agent.ts — 05
AgentEvent |= { type: 'replyEnded'; at: number }                       // the main agent's message_delta with end_turn
UsageAgentEvent.cacheLifetimeSeconds?: number | null                   // absent reads as null
AgentProcess.end(options?: { termAfterMs?: number }): Promise<void>
AgentHarness.restartPlan?(model: string | null): RestartPlan | null    // null: the row never restarts this way
export interface RestartPlan { tier: ModelTierName | 'unplaced'; sizes: Readonly<Record<ModelTierName | 'unplaced', number>> }
export type ModelTierName = 'weakest' | 'weak' | 'strong' | 'strongest'
AgentHarness.transcriptPath?(sessionId: string, projectDir: string, profileDir: string | null): Promise<string | null>

// shared/fake-agent-harness.ts — 05
failNextStartLate(message: string): void                               // starts, reports its id, then ends with the error
scriptReply(reply: { text: string; continuation?: string }): void      // continuation: a Stop hook's further reply in the same turn
useClaudeTurnOrder(): void                                             // turnStarted comes after the write
setRestartPlan(plan: RestartPlan | null): void
setTranscriptPath(sessionId: string, path: string | null): void
setHistory(sessionId: string, entries: readonly ChatEntry[]): void
FakeAgentCall |= { method: 'end'; termAfterMs?: number }               // the key is present only when given

// plugins/chat/contract.ts — 06
export type WaitOutcome = { action: 'send' } | { action: 'next' } | { action: 'compact'; reason: string } | { action: 'taken' }
export interface WaitVerdict { action: 'wait'; run: () => Promise<WaitOutcome> }
export type SendGateVerdict = { action: 'compact'; reason: string } | WaitVerdict
export type RestartGate = (row: { rowId: string; hostSessionId: string }) => WaitVerdict | null
ChatMainExports.addRestartGate(gate: RestartGate): Disposable
addSendGate(gate: SendGate, options?: { first?: true }): Disposable    // first: asked before every other gate

// plugins/forms/contract.ts, shared/agent-forms/form-owner.ts — 07
export function ownsForm(owner: FormOwner, form: { session_id: string | null; row_id?: string | null }, claims: PastIdClaims): boolean
export interface FormOwner { rowId: string | null; sessionId: string | null; pastSessionIds?: readonly string[] }
export interface PastIdClaims { isHeldBy(rowId: string, hostSessionId: string): boolean }   // that open row holds it, current or past
FormsMainExports.approvedActions(rowId: string, roundId: string): Promise<readonly string[] | null>
FormsMainExports.formsOf(rowId: string): Promise<readonly RowForm[]>
export interface RowForm { roundId: string; heading: string; state: 'open' | 'held' | 'finished'; questions: readonly string[] }   // questions: item titles, in form order

// contracts/agent-forms.ts — 07
AgentFormOwnerInfo.pastSessionIds?: readonly string[]
AgentFormOpenQuery.ownedForms(ownerId: string): readonly { formId: string; isHeld: boolean }[] | null
// 10 adds AgentFormApproval, AgentFormPostedApproval and AgentFormType.submitApprovals?; its document has their shapes

// plugins/chat/contract.ts — 08
export interface PostedApproval { roundId: string | null; action: string; text: string }
OutgoingMessage.approvals?: readonly PostedApproval[]
ChatMainExports.send, sendIntoTurn, sendForReview take an OutgoingMessage in place of a UserMessage
ChatMainExports.restartFacts(rowId: string): RestartFacts | null
export interface RestartFacts { hostSessionId: string; harness: string; profileDir: string | null; projectDir: string;
  title: string; role: string | null; model: string | null; isUnattended: boolean; hosts: readonly string[];
  approvals: readonly PostedApproval[]; busy: { turn: boolean; subagents: number; background: number; pendingPrompt: boolean } }
export interface ConversationCarried { sessionId: string; fromHostSessionId: string; toHostSessionId: string;
  projectDir: string; profile: string; titles: SessionTitles; sent: boolean; at: number; ephemeral?: true }
ChatMainEvents.conversationCarried: ConversationCarried
ChatMainEvents.noteTurnFinished: { sessionId: string }

// plugins/chat/main/carried-conversations.ts — 08
export interface CarriedSwap { from: string; to: string; at: number; line: { beforeTokens: number | null;
  afterTokens: number | null; reason: string; durationMs: number; path: string } }
export interface NoteSpan { hostSessionId: string; from: number; to: number }
export interface CarriedConversations { swapDone(swap: CarriedSwap): Promise<void>; noteEnded(span: NoteSpan): Promise<void>;
  chainOf(hostSessionId: string): readonly CarriedSwap[]; noteSpansOf(hostSessionId: string): readonly NoteSpan[];
  isCarriedAway(hostSessionId: string): boolean }
CarriedConversations.endOf(hostSessionId: string): string              // 18 adds it: where the chain ended, or the id itself
export function createCarriedConversations(data: Files, log: PluginLog): CarriedConversations & { load(): Promise<void> }

// plugins/chat/contract.ts — 09
export type NoteOutcome = 'saved' | 'failed' | 'stopped' | 'busy'
ChatMainExports.writeNote(rowId: string, note: { prompt: string; save: (text: string) => Promise<boolean> }): Promise<NoteOutcome>
SavedSession.noteTurn: { from: number } | null                         // main/open-sessions.ts; 16 reads it

// plugins/mailbox/contract.ts — 12
MailboxMainExports.dropOwed(rowId: string, kind: string): void

// plugins/own-restart/main — 14
export interface CarryOver { decide(facts: DecideFacts): Promise<Verdict | null>; notePrompt(role: CarryRole): Promise<string | null>;
  checkNote(live: LiveFacts, note: string): Promise<boolean>; build(live: LiveFacts): Promise<BuiltText | null>; isMissing(): boolean }
export interface NoteState { hostSessionId: string; isReady: boolean; reason: string; failures: number }
export function decideFacts(input: DecideInput): DecideFacts           // main/facts.ts; 14's document lists each input's fields
export function liveFacts(input: LiveInput): LiveFacts
export function carryRoleOf(rowId: string, managers: ManagersState): CarryRole
export function createCarryOver(deps: CarryOverDeps): CarryOver        // main/carry-over.ts
export function loadNoteStates(data: Files, log: PluginLog): Promise<NoteStates>   // main/note-state.ts: of, save, drop

// plugins/board/contract.ts — 14 moves it from board/main/claim-targets.ts, unchanged
export function claimTargetText(target: ClaimTarget): string

// plugins/auto-compact/contract.ts — 17
export const autoCompactMinTokensSlot                                  // main value slot 'auto-compact.minTokens', a number

// plugins/chat/contract.ts — 15
export interface CarriedStart { text: string; path: string; approvals: readonly { roundId: string | null; action: string }[] }
export type SwapOutcome = 'swapped' | 'undone' | 'refused' | 'stopped'
ChatMainExports.swapConversation(rowId: string, swap: { build: () => Promise<CarriedStart | null>; reason: string;
  beforeTokens: number | null; goOnText: string }): Promise<SwapOutcome>
```

- `swapConversation`: `swapped` and `undone` both mean the waiting message is delivered, so a gate answers `taken`.
  `refused` (no build, busy, or no such row) and `stopped` leave it waiting, so a gate answers `send`.
- `swapConversation` answers `refused` when no message waits and no `/restart` wait is open, and when the waiting message is
  slash text.
- `writeNote`'s caller stores its note state before `save` resolves true: chat asks the gates again right after.
- A changed id that is neither carried nor a clear empties the past ids, as a clear does.
- `goOnText` is written after the carried text only when no message waits.
- `RestartFacts.hosts` ends on the present id and leaves out an id that never held a conversation.

**Boundary rules**

- `own-restart` depends on chat, sessions, forms, workflow, board and claude-code's harness methods through chat's harness
  registry, and reads managers' slots and auto-compact's. No plugin depends on `own-restart`.
- auto-compact's threshold at 0, or not published, turns the cold-send restart off: the facts then send
  `Number.MAX_SAFE_INTEGER` as `coldSendTokens`, since a 0 would let every cold send restart.
- No restart rule in TypeScript: a size, a lead time or an order of rules lives in `carry-over`.
- No app file names a path into the user's folders; `carry-over` is a program name.
- `README.md` is edited by 05 (its setting) and 14 (the plugin and its `on` setting, since the layer check needs the
  manifest registered and the README test then needs both lines); 17 corrects 14's lines only where they became untrue.
- `agent-plugin/scripts/relay/README.md` is edited by 07: what `row_id` holds, the hand-back after a restart and engagement
  go by the row's ids, not the host's one id. `scripts/check-layers.mts` is edited by 20 alone, for its test file's entry.
- `CHANGELOG.md`: 01 adds the feature's first line under `## Unreleased`, since `npm run lint` fails on any app change
  with no entry, and 17 completes the entry. No other task edits it. Until 01 is committed, `lint:changelog` fails for
  02, 03 and 04, and that failure is no fault of theirs.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 06 → 08 → 09 → 15 → 16 → 20 → 21

### Wave 1
- [x] [The restart line in Chat](01-restart-line.md)
- [x] [Input, a private file and the program name](02-process-seams.md)
- [x] [A carried conversation id in sessions](03-carried-id.md)
- [x] [The shared usage fold](04-usage-fold.md)

### Wave 2
- [x] [What the harness must tell](05-harness-facts.md) — after 01
- [x] [A gate that waits](06-waiting-gate.md) — after 01
- [x] [Who owns a form](07-form-owner.md) — after 03
- [x] [Workflow keeps its run](11-workflow-keeps-run.md) — after 03

### Wave 3
- [x] [The row's past ids and facts](08-row-past-ids.md) — after 01, 03, 06

### Wave 4
- [x] [The note turn](09-note-turn.md) — after 03, 05, 06, 08
- [x] [Approvals carry their round](10-approval-rounds.md) — after 07, 08
- [x] [A manager's first turn](12-manager-first-turn.md) — after 03, 08
- [x] [What each listener does once](13-carried-listeners.md) — after 04, 08
- [x] [The carry-over client](14-carry-over-client.md) — after 02, 05, 07, 08

### Wave 5
- [x] [The swap and its undo](15-swap.md) — after 05, 06, 08, 09

### Wave 6
- [x] [A quit during a swap](16-quit-recovery.md) — after 15
- [x] [The own-restart plugin](17-own-restart-plugin.md) — after 02, 04, 05, 06, 07, 08, 09, 14, 15

### Wave 7
- [x] [History and the resume list](18-history-and-resume.md) — after 01, 08, 16
- [x] [Self-test and demo](19-selftest-and-demo.md) — after 17
- [x] [The sixteen form cases](20-form-cases.md) — after 07, 10, 12, 15, 16

### Wave 8
- [x] [Doc re-read](21-doc-re-read.md) — after 18, 19, 20
- [x] [Final verification](22-final-verification.md)

## Run log

Review base: 7590432d8a89e3e81bbe37ba079742ed673ff49e

### Groups
- 02 · hard · 2dbb93e11 · typecheck clean; tests of src/main/processes, files, system-stats, screen-capture pass · concerns: comment lines extended in memory-files.ts, fake-processes.ts and scoped-files.ts run longer than their neighbours; the closed-stdin test waits 200 ms and is unseen on Windows; input through a Windows .cmd shim is untested
- 03 · hard · f99db9596 · typecheck clean; 1089 tests of src/plugins/sessions pass; relay (121, 3 skipped) and checklist (7) Python tests pass · concerns: AGENTS.md describes addToolPreload and has no line on addStopPass; one comment line above OwnedSession in contract.ts runs past its neighbours; no test covers a kept row adopted under a new host id with no list given
- 04 · standard · e6d955a67 · typecheck clean; tests of src/shared and src/plugins/auto-compact pass · concerns: auto-compact/page/demo-steps.ts lists send-gate.ts and start.ts for auto-compact.compact, not src/shared/latest-usage.ts
- 01 · hard · bfa5a33f5 · typecheck clean; 2965 tests of chat, carried text, titles and transcripts pass; no page file names carried-text · concerns: the case "clearing a restart trigger emits no compactionEnded" has code and no test: 15 owns the test; the log line of an ended restart still says compaction ended; a real carried text needs hard breaks or blank lines between its parts to draw as the mock does; some comment lines in layout.d.ts run past their neighbours
- 11 · hard · 772b1161c · diff read against the document: every Produces present; the tree typechecks with it in · concerns: docs/features/workflow/design.md does not describe the carried change (Signals table, run-switch table, flows.json): 21 owns it; an undo empties reloadsDue even when an earlier swap still owed reloads; the headless row asserts the note on the first result, not that it shows once
- 05 · hard · 63b5e17bb · typecheck clean; 1864 tests of claude-code, agents, the fake harness, usage, auto-compact, manifests and the README coverage pass; the chat suite waits for 06 · concerns: FAKE_TURN_TEXTS lists the special texts a second time beside the branches in send; in Claude order a send, end and releaseEnd in one tick can emit ended before turnStarted; the settings text and README name own-restart.on, which 17 adds
- 07 · deep, tests on hard · 6b52b7ea1 · typecheck clean; 4927 tests of agent-forms, forms, managers, primer and audio-picker pass; the host-id grep finds only the folder rule · concerns: no service test covers owns on the submit context or its false answer for a null host id; no test covers a form its reviewer finished that is not yet returned reading isHeld false; the forms start tests rely on the folder watch plus one flush
- 06 · deep · dd25d0ebc · typecheck clean; all 2896 tests of src/plugins/chat pass, the chat suite 05 owed included · concerns: a gate run may start while restingStart is still set, so an isTurnWorkRunning check before its first await can read busy (09, 15); taken relies on the plugin having removed the waiting row, else it is written as an ordinary message; the message row for taken settles as send in the test, so only the restart table covers taken; AGENTS.md about 1068-1072, auto-compact/design.md about 90-92 and agent-chat/design.md gate lines are stale (21)
- 08 · hard · d1ee3f906 · typecheck clean; all 2943 tests of src/plugins/chat pass; lint owed at the wave's end · concerns: a saved record met by a row already open (restoreRecord with a holder, takeOverSkipped) hands over neither its approvals nor its past ids, and no rule names it; a resume of a row sessions kept passes [] and so empties its past ids until 18 passes the chain; an item of carried-conversations.json that does not parse is gone at the next write; no test covers that a write waits for the earlier one
- 13 · standard · a5f734f6f 7ef623ce3 95e2737c1 49805f886 ec42c09c3 c63d41511 · 342 tests of auto-retro, session-log and agents and 253 of scoped-agents, auto-compact and usage pass; typecheck and lint owed at the wave's end · concerns: a retro row restarted while processEnded fires before its host id moves is recorded in endedRows, read as harmless; an undone swap resumes the old host id with a process whose spend starts at zero, so it overwrites that host's kept spend, as a plain restart does; feature docs lack the carried event (21)
- 14 · hard · eb41c8bc1 · 577 tests of own-restart, board, manifests and readme coverage pass; typecheck and lint owed at the wave's end · concerns: README's list of needed programs has no carry-over line; AGENTS.md still marks own-restart/ as planned (21); a live folder that cannot be removed adds a second log line to a failed call, and no test covers a failed removal
- 12 · hard · 9b85e1106 · all 2045 tests of managers/main and mailbox/main pass; typecheck clean for its files; lint owed at the wave's end · concerns: a carried change heard before managers.json has loaded marks nothing, which should only be an undo at app start (16 confirms); a marked manager whose ledgers are not listed yet has no node, so the mark goes and its decisions are not sent; a review-reminder dropped at the carry leaves its items marked as reminded, so a /clear before the first message loses them
- 10 · hard · d99e737a1 · 2518 tests of agent-forms, forms, forward-approval, primer and audio-picker and all of managers/main pass; lint owed at the wave's end · concerns: none
- 09 · deep · 129ebb650 · 3,014 chat tests and the typecheck pass; the whole test run made before the last test file was finished failed only in that file and in one load-sensitive checks test that passes alone · concerns: noteTurnFinished goes out before the queue's gates are asked, so a listener's synchronous mail can go first; no deadline without addCompactionDeadline; an interrupt that brings no idle leaves the row in its note turn until the process ends; work Claude starts itself while save or noteEnded runs is swallowed; a harness that leaves and returns replays the note turn into Chat with the mark gone (16, 18); a failed save of the mark is only logged and the prompt still goes out
- 15 · deep: context bound → deep, tests on hard · 87fd56a29 · 62 swap tests, the other chat tests, the typecheck and lint pass; in the whole run (27,503 tests) only the load-sensitive own-commits test failed · concerns: an end() that never settles hangs an undo; after the harness's plugin leaves mid-swap the row stays busy with its record until 16 lands; an undone new conversation whose sessionStarted went out gets no sessionEnded; usage, planUsage and turnBlocked events of the new process reach listeners even when undone; mailKept can go out before an undo rewrites the same mail; the busy rows of compact and sendIntoTurn are also refused by the open gate wait, so they do not isolate the swap check; noteTurnRefusal checks blocked last, so only the logged reason differs; a turn the old agent both starts and finishes during the build leaves it idle, so the swap goes on and the carried text lacks that turn
- 16 · deep: context and call bounds → deep over 3 agents, tests on hard and standard · 86662ccaa · 101 swap, 1,042 chat-sessions and 154 chat start tests pass; typecheck and lint pass; whole run follows on the merged tree · concerns: an unreadable new history counts as not taken, so a taken message can be sent twice (plan accepts); keepOld can write to an old process told to end but still listed; a quit between the set-back save and the write leaves the message queued and visible, sent only with the next send; after 5 rejected attaches the row waits, and it can only be closed; another row holding the old id makes set-back throw each check; mailTakenInLate now also fires for recovered mail and each later delivery, so its contract.ts comment is to correct; history does not filter note spans until 18; the recovering branch of stopSwap is not reached by the stop test; a harness leaving during an ordinary note turn drops the mark; two messages queued on a resting row both lead with the changed-rules note, since the second is written before the first turn begins, as before this branch
- 17 · deep: context and gap bounds → deep, tests on hard · 8ce3511ef · own-restart tests pass, 189 of them again after the contract amend (431014c6a); typecheck and lint pass · concerns: start-tokens repeats the load and write shape of note-state; NoteStates.drop writes even with no state; a turn started and finished during build is not seen; auto-compact turned off leaves its last threshold in the slot until restart; ephemeral rows can get a start-tokens entry; latest keeps closed conversations' usage; an undone after gone answers taken; flush in start.test.ts is a real setTimeout(0)
- 20 · deep · d7006efd8 · 22 of 22 tests pass alone on the merged tree; typecheck, lint and the whole run follow once 18 is in · concerns: no app defect found; form probe settings are off in this file; primer and picker wakes are counted by the collect tool's name; three planned test names have their variable part moved to the end, since vitest reads it as one key; chat-view.test.ts and chat-sessions.test.ts hold older names of the shape that prints undefined
- 18 · hard · d7137c793 · chain-history 16, carried-conversations 21, chat-sessions 1,069, chat start 155 and conversation-swap 102 tests pass, each file alone; typecheck passes; the whole run follows · concerns: agent-chat/design.md, Taken in late, still says mailTakenInLate fires once and names no recovered mail (goes to 21); an unread-history notice made in the very millisecond a note span ends is left out; adopting a carried-away run with no open row opens the old half, as the plan says
- 21 · standard: call bound twice → standard · 5edb0bb4b 2c6315515 · both greps print nothing; lint passes; readme-coverage passes 292; both diffs read · concerns: claude-stream.md needed no edit; mailbox, workflow, scoped-agents and managers design docs changed though the task did not list them; that /clear in a gate wait drops the wait was read from code, not run
- 19 · standard: call bound → standard · 0df3e605a 3d427201a · both filtered self-tests exit 0 (own-restart after its expected line was corrected, demo); whole npm test 28,026 pass; typecheck and lint pass · concerns: the stand-in copies CARRIED_TEXT_END_LINE; self-test waits poll every 20 ms; an undone swap also logs compaction ended, so the entries-read line and the result check tell the two apart
- 22 · main agent · ce0324e3d · fake harness and real Claude (tool 2451591c9, wigley 5.6.1): by size and by /restart, open form answered, manager with a worker form held, app restart and hard kill mid-swap, resume list, switch off; re-run after the fixes: Sonnet kept, go-on as an app note, pane kept after an app start, before size after a hard kill (79k to 37k). Dropped: none · concerns: a plain /restart under the size limit still loses a typed model, as on main
### Contract changes
- NoteTurn: as planned → also isStopped: boolean · why: a stop during save or noteEnded comes after ended resolved · consumers: none · group 09
- ChatSessions: as planned → also writeNote with the exported NoteRequest · why: start.ts exports it from there · consumers: 15, through ChatMainExports.writeNote, which is as planned · group 09
- isTurnWorkRunning: one check → split; the private isProcessWorking holds the turn, a compaction (not a restart slot), the note turn and a message not taken in, and isTurnWorkRunning adds an attach and a resting start · why: a gate's run begins before restingStart clears · consumers: 15 · group 09
- HeldSession.swap: SwapRecord | null → the saved record plus in-memory fields (call, first, isUndoing, oldEnd, the held-back end and sessionEnded) · why: the running swap needs state that is never saved · consumers: 16 · group 15
- CarriedPrefixDeps: isManager, nodesOf, blockOf, isEmpty, reviews → without nodesOf, blockOf, isEmpty; decisionsText and decision-pins.ts gone · why: main 1.136.0 puts a manager's pinned and open decisions in the system prompt every fresh conversation reads, so task 12's decisions half has nothing left to send · consumers: managers start.ts · group merge 34511727a
### Rulings
- Contract docs at ai own-restart 2bcfc0aa2 checked against tasks 08, 13, 14, 15, 17, 19 and design.md: the carried line keeps event, sessionId, oldHostSessionId, newHostSessionId, at, with projectDir, profile, titles, sent as additions; live approvals hold roundId and action; only 19 changed (build exits 1 for a bad live JSON) — manager amend 12550 — nothing · main agent
- A kept row adopted under a new host id with no past list gets [], by the table - the given list is what wins over the table - an owner that adopts under a new id without its list loses the past ids · group 03
- The no-change table holds an extra interrupted row and the new table is named withAgentEvent_Change_FoldsUsage - it covers a kind the old switch named - nothing · group 04
- Task 07 stopped at the monitor soft bound for repeats before any edit; the same agent is resumed on deep - the count was sed -n reads of different ranges of form-service.ts, which the monitor takes as one target, not thrash - nothing · main agent
- The restart layout builder has no update - the kit row cannot change its summary and a put-again entry is redrawn - a restart entry put twice loses its open state · group 01
- Carried text draws with live fences off - it can quote user text - an html block in it shows as code · group 01
- A missing or failed text is asked for again at each opening - the file may become readable - one read per opening · group 01
- The opened box uses the 8px/12px spacing tokens and 14px prose, where the mock has 10px/12px and 13px - tokens over mock pixels - a small CSS change if the look is sent back · group 01
- A claim that switches the run or workflow also empties reloadsDue - dues belong to the run - nothing owed from the old run reads as a reload in the new one · group 11
- An own claim of a due skill that is no reload uses up its due entry - a second load acts as today - a later plain reload of that skill acts as a claim · group 11
- A carried event with a null host id folds as carried and leaves the store alone - there is no id to save under - nothing · group 11
- 05 and 07 stopped on the monitor bounds for size, with no premise false: 05 split into the harness (same agent) and the fake harness (new agent), 07 source kept as written and its tests split over two new agents on hard - one context cannot hold the files - two agents may word fixtures differently · main agent
- The restart line keeps the mock small filled triangle, turning down when open, in place of the app chevron - the manager sent the look back on that - the line alone draws its own marker · main agent
- The window limits a restart size only when it is finite and above 0; start.ts tells a plan from a refusal by its sizes key - one function gives both answers - low · group 05
- Each end signal logs its line just before it is sent - low · group 05
- A second scriptReply before the first is used replaces it - as scriptAttach does - a test that scripts two ahead gets the last · group 05
- A cold or context text leaves a scripted reply waiting - both are special texts - low · group 05
- A scripted reply with a continuation emits nothing more once its turn is closed, an interrupt on the first replyEnded included - a test wanting the second entry then does not get it · group 05
- useClaudeTurnOrder also holds back later sends and calls while an opening is pending - otherwise their events could come before turnStarted - they land a microtask later in this mode only · group 05
- After failNextStartLate, calls before the failure are recorded and emit nothing - same rule as for a send - low · group 05
- ownedForms uses the same rule as owns, so a row with no host id owns nothing there - it matches the manager decision - formsOf leaves out the folder-rule forms of such a row · group 07
- isHeld also requires that the form has no end - a reviewer-finished form keeps heldFor until returned - it shows as finished a little early · group 07
- holdsHostId and stringOrNull are exported - the service needs both rules - two extra exports · group 07
- memory-form-store.ts has no edit - it takes the queries from form-store.ts - none · group 07
- docs/features/managers/design.md and the approvedActions line of AGENTS.md were edited though off the Files line - the change made both untrue - two doc edits to revert · group 07
- form-owner.test-support.ts holds the claims fakes and the owner query table for both stores - one more test file · group 07
- toolSessionsFake().connect takes optional session info - a row with past ids could not be connected otherwise - one optional parameter · group 07
- drawProbes_CopyAcrossARestart and openFields_ResendOfAPastConversation are rows of the tables that own the rules - a grep for the names finds nothing · group 07
- restDetached and detachAll also drop the wait - a rested or detached row would keep a wait that blocks its queue - a late outcome after a detach is ignored · group 06
- dropSendWait also calls skip - a runRestart awaiting the wait then ends instead of hanging - nothing · group 06
- openSendWait calls run one microtask after the wait is set - the row must be queued and sendWait set first - callers must not expect run to have started when send returns · group 06
- A restart whose row is busy when its wait ends waits again and its restart gates are asked again at that idle - the row changed since the gate answered - one extra script run · group 06
- The write after a wait also stays put while a stop is requested, the process is not running or an interrupt hold is set, through letQueueGo shared with compactionEnded - the same conditions - a row waits for the next idle · group 06
- next skips the set of gates already asked for that message, not an index - a gate added in the wait cannot shift the place - a gate added mid-wait with first is asked late, once · group 06
- 08 is split from the start: the record file and its tests, the chat source with the open-sessions tests, then the chat-sessions and start tests by a fresh agent - 05 and 07 showed one context cannot hold such a group - fixtures may be worded differently · main agent
- isCarriedStart goes off at the first id report that would move the row, a refused one included - an undo must not leave a flag that makes a later plain move carried - 15 reads the refusal, not the flag · group 08
- A pending clear wins over isCarriedStart in adoptHostId - the document lists it first - low · group 08
- setCarriedHostId notes the process only while session.process is set - processId still names an ended process - low · group 08
- A carried-conversations.json whose swaps or noteSpans is missing or no list counts as unreadable - it is not the record's shape - such a file is never written until repaired · group 08
- openRow takes approvals in its opening - a restore must hand the saved list over - none · group 08
- savedFieldOf's parameter types stay private to open-sessions.ts - 09 and 15 add fields inside parseSavedSessions - export them if called from elsewhere · group 08
- 10, 12, 13 and 14 started before 08's tests ran - its contract was read and typechecked, and they share no file with those tests - a fault found by the tests could have moved a contract; none was · main agent
- 13 is split over two agents, listeners 1 to 3 and 4 to 6; 09 is split into its source and its tests - one context each - fixtures may be worded differently · main agent
- auto-retro reuses the clear and compaction rules through afterCarried - same outcome - none · group 13
- session-log carried takes its fields by name - several strings of one type - none · group 13
- scoped-agents: a record found by the old host id also takes the event's row id - chat restored the conversation on that row - one field to keep as it was · group 13
- usage: a host's spend is recorded only from a usage the store takes - same rule as the shown usage - an older event's spend that comes late is missed · group 13
- An unreadable note-state.json is logged once at load and later saves are silent - the document asks for the log at load only - differs from carried-conversations.ts, which logs each skipped write · group 14
- number and tokens must be finite - JSON can hold 1e999 - none · group 14
- A wrong approval is named as approvals - one check covers the list - a log line is less exact · group 14
- Each save writes the states as they stood at that call - writes then have a real order - none · group 14
- A dropOwed before the mailbox restored waits in a list of its own, run right after restore() - untilLoaded runs before the stored mail is owed again - none · group 12
- TakenIn's items carry wasReminded and unmarkReminded takes back only those where it is false - an item reminded before the read must stay so - none · group 12
- The dropped receipt's reason is superseded - the document names none - one constant · group 12
- The mark's close is in forgetClosedRow, not the closed handler - the sibling branch card-model-app edits closed - none · group 12
- A form with no approvals passes [] and its wake drops the key - one call shape - none · group 10
- ChatFormWakeMessage is exported - the tests and the service name it - none · group 10
- The settle-audit case is tested in two halves - each side owns its half - none · group 10
- writeNote does not refuse on restingStart - a gate's run opened by a resting start's first write begins before it clears - a note could start while a resting start settles · group 09
- noteTurn is null at once when the process goes, before noteEnded is recorded - a new process's events would be swallowed - the mark leaves disk slightly before the span is kept · group 09
- clear also ends the turn as a process end - the old process's end is not live after a clear - writeNote would never resolve · group 09
- A user's stop or the deadline interrupts even during a compaction Claude started - a hung compaction must end - it cuts that compaction short · group 09
- A stop before the prompt is written calls the prompt off - nothing is running yet - none · group 09
- The note's deadline outlives a compaction inside the turn - the turn is what hangs - none · group 09
- After the turn the queue respects a user's interruptHold, as after a restart - same rule for both - none · group 09
- noteTurnFinished goes out only while the row is held; noteEnded is recorded even when the prompt never went out - one path - an empty span · group 09
- The restart line's look is approved as rendered, the answer to the sign-off form — 18 waits for nothing more on it — none · main agent
- Chat's stopAll during a swap ends the swap: building clears and answers stopped; ending and starting rest the row on the old id with the message returned, starting nothing; written first reads the new conversation's history (carried marker present: finishSwap and rest, else rest on the old id with the message returned) — stopAll is a user's stop in a living app, and task 16 runs only at a relaunch, so keeping the record would leave the row busy; app quit and a chat reload still keep the record — if wrong, a stopped restart rests on the old conversation instead of resuming at the next launch · main agent
- A swap that fails before the old process is ended answers refused, or stopped when the user asked to stop — nothing was lost, so there is nothing to undo — a caller shows the wrong reason · group 15
- The line's startedAt is the restart slot's start when one is up, else now — the slot is when the restart began for the user — a slightly wrong duration · group 15
- Approval lines join as one part by single newlines — they read as one list — layout only · group 15
- An undo after the write sends messageSent and turnStarted again for the old conversation — the message really is sent again — a listener counts it twice · group 15
- One bad field drops the whole saved swap, and its validators sit in open-sessions.ts beside the other saved-row validators — a half-read record could deliver a message twice — a damaged record loses the restart · group 15
- CARRIED_TEXT_MARKER_START is exported from src/shared/carried-text.ts and joins task 15's files — a second copy of the marker could drift — none · main agent
- Agreed with Manager Noise Fixes (same manager): it retires the decisions-pinned event and puts those records in the launch blocks; whoever lands second removes the decisions half of managers' carried-prefix.ts, its dropOwed call and its test rows; the review reminder half stays — the swap's fresh start already gets the launch blocks — if both keep it, a restarted manager reads its decisions twice · main agent
- A turn the old agent starts by itself during a swap's build or save gives the swap up as refused, checked right before the old process is ended — ending it then would kill running work — if wrong, a restart waits for a later chance · main agent
- A stopAll that finds the first message taken in answers swapped and rests the row on the new conversation with the stopped notice — the swap did happen — a caller reads swapped for a stopped row · group 15
- sendNow and sendAllNow from ending on only queue and set no stop — the user-stop table says queue it — none · group 15
- The new process's sessionEnded is held back while the swap runs and dropped after an undo that goes on — listeners close the row's log and roster on it — an unused conversation has a sessionStarted and no sessionEnded · group 15
- An undo that finds the message taken in forgets a waiting /restart with no notice — the new conversation already loaded the rules — one missing notice in a rare case · group 15
- A message pulled back before the swap is refused as no gate waits - the pull back closes the wait - only the logged reason differs · group 15
- card-model-app is on main (auri 1.134.0, bb23fd302) and the landing slot is free: main is merged in once wave 6 is committed. build-spike-workflows renames SAMPLE_SMALL, SAMPLE_MEDIUM and SAMPLE_LARGE to SAMPLE_BUILD and SAMPLE_SPIKE; whoever lands second takes the rename · main agent
- carry-over contract at ai own-restart 2e2b65e85 (manager amend 13623, 13639): LiveFacts drops title, manager, cards, directories and a worker row; RestartFacts.title goes with them; hosts already leaves out an undone conversation; memory reaches carry-over through the login shell PATH the app sets; one undo test each in auto-retro, mailbox and scoped-agents, managers already has one; tasks 08, 13, 14 and 17 as amended — the tool ignores the dropped keys, so a miss costs nothing — main agent
- merge of main 1.136.0 (511f4e1b7, note 13656) comes after wave 6: remove the decisions half of managers carried-prefix.ts with its rows and doc lines, since changed instructions reach a session only through the changed-pins note; a pinned reader may also return UnreadPins; a commit that changes AGENTS.md or agent-plugin rules or skills names its Rule: and its Case: or No-case:, or wigley-push refuses — main agent
- keepOld attaches, then sets the row back — the attach proves the old process is there — a failed save writes nothing · group 16
- a failed set-back save keeps the record with no new id — the next start decides again — one more recovery pass · group 16
- closing a row that waits on a note-turn mark also ends its process — nothing else would — none · group 16
- after stopAll a recovery rests the row and starts nothing — the app is stopping — the message stays queued · group 16
- a turn during the row's own open swap followed by refused drops the note — it is out of date — one more note turn · group 17
- a verdict's checkAt sets the timer for a gate too — one clock — none · group 17
- notePrompt takes the role from the facts just sent — they are the newest — none · group 17
- an overtaken run whose notePrompt is null counts no failure — the tool did not fail — none · group 17
- a second reset keeps the first excluded id — the usage of that id is what is stale — none · group 17
- recovery's set-back keeps due when the record or the live row has it — an attached old process is not resumed, so a pinsMoved between the attach and the set-back was lost — one extra changed-rules note at worst · group merge 34511727a
- the settle row uses answer_round for every item — pass_round refuses to settle all of them — its settle field is not covered across a swap · group 20
- the pass row also releases after the submit — the answers stay held until then — one step more than planned · group 20
- case 10 aborts the old connection as the new process starts — the old one has ended and the new id is not yet recorded — an abort at another moment is not covered · group 20
- a swap recovery finishes from the transcript is recorded before the history is read — else that read sees no chain — a quit in between leaves it recorded early and the next start repeats the event · group 18
- a restart line already shown keeps its values, in the history's place — the after-size can arrive during the read — only that line's figures · group 18
- restartText_AfterRestore_ReadsTheFile is in start.test.ts — restartText is handled in start.ts — no cost · group 18
- mailbox, workflow and scoped-agents design docs are brought up to date here — the feature made lines in them untrue — costs nothing if wrong · group 21
- the harness is taken by FAKE_HARNESS_ID and STAND_IN_NOTE_PROMPT is exported — the script needs both — costs nothing if wrong · group 19
- review finding 7 (manager, round 1798060441-046a2a00): auto-compact is asked for a session the restart rules cannot act on because it is busy or a scheduled run; every other `none` stays final — keeps what sessions do today — correct the design line that says `none` is always final; test that a busy session compacts and a typed /restart below the size does not · main agent
- review finding 8 (manager, same round): the restart code stays where it is; the backend redesign takes the move as a requirement (auri-engine/I340, held by the manager) — nothing misbehaves today — the plan and design docs say where the code is today · main agent
- the re-review tags three findings as repeats; settled without a form — each fix reaches the cause or a path the first fix missed, inside chat, and the design of the restart code already went to the backend redesign — cost if wrong: one more patch in code that redesign replaces · main agent
### Fixes in place
- src/plugins/sessions/main/consumer-view.ts, comment above sessionsMainView - its list left out tool preloads - added with the stop pass · group 03
- src/plugins/workflow/main/flow-store.ts, header comment - it said a row id is fresh on each launch - now says a restored row may open under a new one · group 11
- src/shared/fake-agent-harness.ts, emitVisualTurn - an interrupt in the same tick as the send left the hold timer to start afterwards - the hold starts only while the turn is open · group 05
- src/plugins/claude-code/manifest.ts, compactWindows.families description - it said a change applies only to later sessions - names both uses · group 05
- src/plugins/forms/contract.ts, RowForm - it sat between the exports comment and its type - moved above the comment · group 07
- src/shared/agent-forms/form-service.test.ts, the two live-session cases - the ownership rule answered first - each starts from a file with no row id · group 07
- src/plugins/chat/contract.ts and main/chat-sessions.ts, comments on the gates, compact, interrupt, sendNow, sendAllNow, restartAtIdle and runRestart - untrue with a gate that waits - reworded · group 06
- src/shared/agent-forms form-service.ts log dep - its comment named some of the hooks - it lists them all · group 10
- src/plugins/mailbox/main/chat-transport.ts comment and three carried tests' empty titles - one failed the typecheck - fixed in 44daaeef2; typecheck, lint, 27358 tests, relay and checklist Python pass with 10, 12, 13, 14 in · main agent
- src/plugins/chat/contract.ts and main/chat-sessions.ts — comments on compact, interrupt, sendNow, sendAllNow, sendIntoTurn, agentEvent, send, pullBack and the queue helpers were untrue once a note turn exists — reworded · group 09
- src/plugins/chat/main/chat-sessions.ts skipSendWait — an interrupt at the swap's turn start would only skip the gate's old wait — it ignores a wait opened under an earlier process · group 15
- src/plugins/chat/main/chat-sessions.ts restDetached — isCarriedStart stayed set after the harness left — reset there · group 15
- own-restart facts.test.ts and start.test.ts — main's Initiative gained six fields — fixtures build on initiativeOf · group merge 34511727a
### Review depth
- 01 · depth Full · changes a shared contract · cites: ChatEntry gains the kind 'restart' (called by the main agent from the diffs it read, no reader started)
- 02 · depth Full · changes a shared contract · cites: contracts/processes.ts and contracts/files.ts gain input and a private file (main agent)
- 03 · depth Full · changes a shared contract · cites: hostSessionChanged gains carried (main agent)
- 04 · depth Standard · 10 hunks, one fold moved to src/shared · cites: src/shared/latest-usage.ts (main agent)
- 05 · depth Full · code rule · cites: src/contracts/agent.ts restartPlan
- 06 · depth Full · code rule, rung deep · cites: the wait verdict
- 07 · depth Full · code rule · cites: src/shared/agent-forms/form-owner.ts
- 08 · depth Full · changes saved data · cites: open-sessions.ts pastHostSessionIds (main agent)
- 09 · depth Full · code rule · cites: note-turn.ts
- 10 · depth Full · changes a shared contract · cites: the form type hook in contracts/agent-forms.ts (main agent)
- 11 · depth Full · changes saved data · cites: flow-store.ts reloadsDue (main agent)
- 12 · depth Standard · hard rung, inside managers and mailbox · cites: carried-prefix.ts (main agent)
- 13 · depth Standard · one listener in each of six plugins · cites: retro-queue.ts (main agent)
- 14 · depth Full · code rule · cites: carry-over.ts
- 15 · depth Full · code rule · cites: conversation-swap.ts
- 16 · depth Full · code rule · cites: the recovery table
- 17 · depth Full · code rule · cites: row-runs.ts
- 18 · depth Standard · hard rung, inside chat · cites: chain-history.ts (main agent)
- 19 · depth Full · code rule · cites: stand-in.ts
- 20 · depth Full · code rule, rung deep · cites: own-restart-forms.test.ts
- 21 · depth Full · the doc re-read · cites: docs/features/own-restart/design.md
### Review rounds
- implementation review, 8 lanes · f34e1ac93 · NEEDS FIXES: 0 critical, 8 important, 21 minor, 1 pre-existing; no group escalated; 26 fixed, 2 left (a run saved before the change owes no reload; a reminder in flight named twice), 2 to the user (a final none with background work; where the swap code sits)
- fix cycle 1, in progress · findings from f34e1ac93 · fixed: 1, 2 (2ec74f58b); 6, 18 for started rows, 20, 21, 22 (116c16f7e); 13, 14, 16, 23 (31409b2c6); 24-29 and the line of 17 (eb70a1b42) · running: 3, 9, 11, 12, then 7 with its doc lines · next in chat-sessions.ts: 4, 5, 10, 19, 30 and an attach event for 18 · left: 15, 17 · 8 to the backend redesign
- fix cycle 1, all committed · 9c5d33dfc..263f97713 · tier High: message delivery, conversation identity and saved state in chat and own restart, reached by every session · 26 of 30 findings fixed (4, 5, 10, 19, 30 and the rest of 18 in 263f97713), 15 and 17 left, 7 and 8 settled by the manager · gets a correctness re-review
- re-review 1, correctness, 2 lanes · 263f97713 · NEEDS FIXES: 0 critical, 1 important, 3 minor, none pre-existing; all 4 being fixed (fix cycle 2, the last): a recovered note turn ends at its own replayed turn end; send-now retries a given-up attach; the attached event waits for a recovery to end; the fake harness reads one turn kind
- fix cycle 2, committed · dd251101c · tier High: the same recovery and send paths, reached at every app start · all 4 re-review findings fixed · filtered tests 6,496 passed, typecheck, lint and check step clean · gets one correctness re-review lane · known limit left: when the process is gone at the return there is no replay, so a turn that ran after the note turn stays hidden from history
- re-review 2, correctness, 1 lane · dd251101c · NEEDS FIXES: 0 critical, 0 important, 1 minor, determined: a note turn refused while the app was away blocked the row on its return
- last fix pass · e15b3ed05 · tier Low: one replayed event, two test rows · no re-review, both cycles used
- close pass · febfba296 · 1 · the reader stopped at its budget: carry-over, start-tokens, note-state and stand-in tests not listed for missing rows
- live fixes · Medium: the swap start and end order of one plugin seam, behind a setting that is off, each rule held by a test and shown live · main agent diff read, no re-review · 3c1fcd031, 8d3673b61, 305b774ac, 6c503d195
### Test gate
- High: message delivery, conversation identity and saved state, reached by every session · the whole npm test, since every session's path changed · 8ade8530d · skipped: none · known: own-commits.test.ts can fail under heavy load, passed here · passed: 28,082 tests in 1,105 files with no type errors, typecheck, lint, check step, relay 121 (3 skipped), checklist 7
- after the live fixes, 6c503d195 with main 1.138.2: npm test 28,185 of 28,185 in 1,106 files; typecheck, lint pass; Python relay 121 (3 skipped), checklist 7; self-test own-restart, chat, forms, managers, demo, workflow exit 0

## Hand-off

The plan waits for the manager's review, and no build has started. The user is reviewing how running work fits the backend
split, so whether this builds now or folds into the split is open.

**The cold read** ran once, two readers over all 22 tasks: one gap, closed.
- Task 15: the old process dying by itself during `building`, or in `ending` before the swap ends it, went on to start a new
  conversation nobody asked for while the message sat in the box. Now `ended` clears the swap first, the message returns
  once, and the swap answers `stopped`. Test: `swap_OldProcessDies_StartsNothing`.

**Found beside it**
- The spec's row "Hook state, adoption of a scheduled task" had no task. 18 now makes `adopt` follow a carried id to its row.
  The hooks' own state files (`look-checks`, and `recall`, which is off) start empty for the new conversation, which has read
  none of what they record. One effect: a form showing an image made before the restart is denied once as stale, and
  passes when sent again.
- `origin/main` moved to auri 1.131.2 and the docs commits are rebased onto it. Its new commit record in `checks` is keyed by
  row and forgets only at a clear or a close, so a swap keeps it. No task changed for it.

**Departures from the spec**
- A process that dies in a note turn sends the waiting message to the box and mail to the mailbox, as a compaction does today.
- Slash text is never carried over a restart. A slash message at the front of the queue can waste one note turn.
- An undone swap counts as one failed note, so a process that never starts ends in a compaction.
- The spec's form case 10, a relay call still waiting in the old process, cannot occur in a row chat owns. 20 tests the old
  relay's abort and end in its place.
- The mock's `▸` turns to `▾` when the line is open, as every opening row in the app turns its marker. The look sign-off form
  says so.

**Accepted limits**
- *Repeats.* A quit right after the carried event repeats a retro or log line. A waiting mail batch that already holds a
  manager's decisions gives them twice. A claimed skill may load once more after a swap.
- *Lost.* Auto-retro's 30 s limit may drop a retro that is running. `checkAt` timers are not restored at an app start.
- *Waiting.* `chat.compact` is refused while a gate waits. `/clear` in a wait returns the queue to the box. Every waiting row
  reads `sends after restart`, with no skip key.
- *Forms.* A manager with no session gets `no form <id> of this manager`. A row's re-send across its own restart counts twice
  toward the daily probe cap.
- *Scope.* A scheduled run someone attends can restart. A row with no manager is sent as role `none`. Usage's spend is
  the sum of the row's conversations.

**Not settled by reading; 22 or the task's own run shows it**
- Stop hooks of type `prompt` or with `continue: false`; whether an interrupt lands before a continuation's first tool call
- the order of the transcript write and `init`; how long Claude lets `SessionEnd` hooks run
- whether a resume resets `spendUsd` per process

**Checks run on the plan:** the preconditions and `plan.py waves --check`. No app code is written, so no app test, typecheck,
lint or self-test ran.
