# Managers gaps — plan

Feature: managers · Implements: none · Ticket: none
Target: main · Written: 2026-12-02

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

Close the gaps a pass found in the managers feature that shipped in auri 1.24.0:

1. An Allow prompt for a risky command no longer replaces an open form or loses its answers.
2. A turn end releases only the held forms whose hand-off that turn carried.
3. A manager's open asks show as initiatives in the manager session's own side pane (the session hub), read from
   the `intake` command's ledger.
4. Managers get workflow tags: a built-in Manager flow on the manager row, and each worker's size and stage on its
   two-line entry, which drops its project.
5. Chatroom messages cannot be missed: a row mark, a wake for a resting manager, and one queue for a resting session.
6. A note owed to a resting or idle worker leads the first message of its next turn.
7. Attaching a connected (terminal) row to a manager can be checked: a `managers.seed` drive action and a self-test
   group.

Added in the interview (the user's asks, relayed by Harness):

8. A manager's chat shows only the user and the manager. Chatroom deliveries, stop reports, form hand-offs and
   agents' messages still reach the manager agent, as **notices** that draw nothing in its chat.
9. The managers plugin keeps each manager's notifications and whether the manager has taken each in, behind a seam
   named for a manager's notifications rather than for the chatroom. The hub's Worker chat section draws them as a running
   conversation, folded shut by default with the count not taken in (task 21, signed off 2026-12-02).
10. The `auri:managing-workers` skill says the manager speaks for its workers as extensions of itself (written ahead).
11. A manager's card in the sessions side bar is high level: title, the Manager flow chip, Needs you and context.
    The `Answers forms` tag moves to the hub header.

Folded in: the held answers' save logs its failure instead of swallowing it.

## Architecture

Systems touched:
- chat main: turn identity, a send-prefix seam, the user-stopped flag, and notices (framed in the text, hidden on
  rows that hide them).
- chat page: hiding notice blocks, and header tags in the session hub.
- forms main and page: a confirm service, per-form release, and popup order.
- the agent-forms service: the save log.
- managers main and page: link notes, the Manager flow signal, initiatives, notifications, the hub sections, the
  card and the drive seed.
- chatroom main and page: the queue, the wake and the row mark.
- workflow: the Manager flow, and the chip on slim rows.
- sessions: row parts on slim rows, and brief rows for a section's top rows.
- usage: the context line's brief form.
- agent-plugin: the `auri:managing-workers` and `auri:chatroom` skills (written ahead).

## Preconditions

- Target tip `8fbb1152`: `git log --oneline -1 origin/main`. Exploration ran at `6159400d`. Commits since then that
  touch this plan's areas: `form-service.ts`, `form-store.ts`, `review-tools.ts`, `managers/main/start.ts` and
  `chatroom/main/start.ts` (saved form review, `workerClosed`, `messagesOf`). `73913a53..8fbb1152` changed skills and
  versions only, no source. Each task names symbols rather than line numbers.
- `intake` runs: `intake ledgers --json` prints `{"version":1,…}` (the contract task 12 reads, built by the Intake
  Command plan). Final verification step 14 writes a ledger with it under a scratch `DECISION_DOMAINS_ROOT` outside
  any git work tree, so `store-git` neither commits nor pushes (`~/wigley-agents/tools/store-git/store_git.py`: it
  commits only "in a git work tree").
- The Checklist Fix plan edits workflow's checklist path. Task 09 holds the agreed hand-over of
  `MainWorkflow.tracksChecklist` (room #347). Whichever plan lands second rebases the shared workflow files.

## Docs written ahead

`9012aaa9` on branch `managers-gaps` (worktree `~/Documents/.worktrees/wigley-ai-gui-managers-gaps`). Docs in it
that name code not built yet describe this plan's result. Task 15 re-reads them against the code.

## Mandatory Reads

- `AGENTS.md` (repo root), whole: plugin layers, every action is a command, layouts, demo steps, README and
  changelog, boundary, the self-test and drive rules.
- `docs/features/managers/design.md`
- For chat tasks: `docs/features/agent-chat/design.md` § Message lifecycle and § Send gates.
- For chatroom tasks: `docs/features/chatroom/design.md` § Delivery.
- For workflow tasks: `docs/features/workflow/design.md`.
- For the confirm task: `docs/features/permission-review/design.md`.

## Design Overview

**Forms (01–04).** Chat numbers each row's turns, and `sendForReview` reports which turn took a review message in.
Forms then releases at a turn end only the held forms whose hand-off that turn took in (03). The Allow prompt opens
on a confirm service of its own, so it leads the popup and leaves an open form and its typed answers alone (02).

**Owed text (05–07).** One chat seam, `addSendPrefix`, owes text to a row's next turn-starting write:
- 06 moves link notes onto it.
- 07 moves the chatroom's held deliveries onto it, and wakes a resting manager on a worker's ask or `result`, unless
  the user stopped it (`userStopped`).
- 08 marks a row with `chatroom N` while asks addressed to it wait unread.

**Notices (17–18).** A message may carry a `MessageNotice`:
- Chat frames it in the written text (`notice-frame.ts`), so it survives a history rebuild.
- Chat hides the block on rows that a plugin says hide notices, and reports `noticeSent` and `noticeTakenIn`.
- The senders fill the notice and know nothing of managers: chatroom delivery, stop reports, forms hand-offs and
  answer copies, and an agent's `chat.sendTo`.
- Managers hides notices on manager rows and keeps `managers.notifications`, each with `takenIn`.

**The Manager flow (09, 11).** Workflow gains a base overlay under a session's claimed run: `SessionFlow.base`, set
only by `setBase`. Managers sets each tagged manager's base:
- stage Managing, Reviewing while it holds a form, or Waiting on you;
- `open` = its open initiatives.

The chip reads `Mg Managing · N open`, with a claimed run's tag smaller beside it.

**Initiatives (12, 13).** Managers main runs `intake ledgers --json` and `intake show --json`, watches the ledger
files and never writes. It publishes `managers.initiatives` per manager row, matched by `manager_session` to the row's
title. The managers page adds the hub section `managers.initiatives`: each open initiative is a small-caps label with
its owner worker's entry under it, then `not started` where no worker owns it, then Parked and Done folds.

**The side bar (10, 20).** A worker's entry keeps two lines, drops its project and gains its workflow chip
(`slimBuild`). A manager's card draws brief, through the section's `briefTopRows`: chevron, title, the chip, Needs
you and context, nothing else. `Answers forms` moves to the hub header through chat's `setHeaderTag`.

**Worker chat (21).** The hub's Worker chat section draws `managers.notifications` as a chat, oldest at the top and
newest at the bottom, with a `not taken in` divider and a `seen by manager` mark, folded shut by default (a new
`ChatSidePart.startsCollapsed`) with the count not taken in. Inbound only: the manager's own messages come with the
mailbox plan (D36). The user signed off the look on 2026-12-02.

**Checks (14).** `managers.seed` sets up a manager with owned and connected workers for drive runs, and the managers
self-test gains a connected-row attach group.


Out of scope (follow-ups stay as written in `docs/features/followups.md`): sender marking on chat lines, a manager's
forms as a queue, the forms popup taking focus, and the managers control panel. The workflow gate's manager
exemption (`~/wigley-agents/tools/workflow-gate`) is Harness's to route.

## File Structure

Names that more than one part uses:

- **Chat turn identity (01 → 03).**
  - `turnStarted {sessionId, turn: number}` and `turnFinished {sessionId, how, turn: number}`: a per-row turn
    number, raised by one at each `turnStarted`.
  - `sendForReview(sessionId: string, message: UserMessage): Promise<number | null>` on `ChatMainExports`. It writes
    into the running turn when one takes messages, and otherwise sends as `send` does. It resolves with the `turn`
    that took the message in, or null when the message was dropped or the process ended.
- **Chat send prefix (05 → 06, 07).**
  - `addSendPrefix(read: (row: { rowId: string }) => SendPrefix | null): Disposable` on `ChatMainExports`.
  - `interface SendPrefix { text: string; delivered(): void; returned?(): void }` in `src/plugins/chat/contract.ts`.
  - Read at each write that starts a turn. The text goes after an agent frame line and never on slash text.
- **Chat user-stopped flag (05 → 07).** `ChatSessionInfo.userStopped: boolean`: true when the user stopped the row's
  process in this app run, and false for a row restored at app start and not started since.
- **Chatroom unread asks (08 → 07).** On `RoomService`: `unreadAsks(room)`, `isUnread(reader, room, id)` and
  `onRead(listener: (reader, rooms) => void)`. Also `RowAsks {rowId, count}`, `RoomView.rowAsks`,
  `chatroomActivity(count)` and `CHATROOM_ACTIVITY_RANK = 28`.
- **Forms leads (02 → 03).** `leads?: true` on `PresentedAgentForm`, `PresentedRound` and `SessionForm`, plus
  `owner(sessionId)` on `contributeFormsTools`. `AgentFormHolds.present` takes `review: … | null`. `fakeChat` in
  `src/plugins/agent-form-fakes.test-support.ts` gains `sendForReview` and `reviewTurn`.
- **Workflow base (09 → 10, 11, 20).** `FlowBase { workflow, stage, open }`, `SessionFlow.base`, `setBase`, the
  `MANAGER_WORKFLOW*` names, the `{base.open}` chip token (reads `base.open`), `ChipInput.nested` and
  `ChipInput.slim`. A base draws no side pane.
- **Sessions slim parts (10).** `SessionPart.slimBuild` and the kit's `slimParts`.
- **Notices (17 → 18).** `NoticeKind`, `MessageNotice` and `UserMessage.notice` in `src/contracts/agent.ts`.
  `frameNotice` and `readNotices` in `src/plugins/chat/notice-frame.ts`. In `src/plugins/chat/contract.ts`:
  `NoticedText`, `SendPrefix.noticed`, `ChatSessionInfo.hidesNotices`, `NoticeHidingHandle`, `addNoticeHiding`,
  `oweNotice`, `takeInNotice`, and the events `noticeSent` and `noticeTakenIn`.
- **Manager notifications (18 → 21).** `ManagerNotification {id, at, from, kind, summary, takenIn}` and
  `managersNotificationsSlot` (`managers.notifications`, keyed by manager row id, newest first, 50 kept) in
  `src/plugins/managers/contract.ts`.
- **Hub header tags (20).** `ChatPageExports.setHeaderTag(sessionId, sourceId, tag: RowTag | null)` and
  `SessionFactsInput.tags`.
- **Initiatives (12 → 11, 13; 18 → 21).** The intake tool's state is the one source: the app runs `intake ledgers --json` and
  `intake show <ledger> --json` and never writes. Its contract is
  `docs/features/managers/design.md` § Initiatives.
  - `interface Initiative { id: string; text: string; state: 'new' | 'routed' | 'in progress' | 'done' | 'parked' |
    'dropped'; owner: string | null; updated: string }` and `isOpenInitiative` in `src/plugins/managers/contract.ts`.
  - `managersInitiativesSlot`, `readLedgers`, `readLedgerShow`, `createInitiativesWatch`, `initiativesByRow`,
    `managerBase` (`open` = the open count), `ManagersChannel.invoke.waiting`, and the hub's `initiativesModel`,
    `InitiativeEntry`, `createHubSections`, `managers.toggleHubFold` and sessions' `drawSlimParts` (13).
  - The hub's Worker chat section (21): `workerChatModel`, `clockText`, `managers.showAllWorkerChat`,
    `ChatSidePart.startsCollapsed`, over 18's `managersNotificationsSlot`.
  - The manager card (20): `SessionPart.briefBuild`, `SidebarSection.briefTopRows`, `SessionRowInput.brief`.
  - `intake` is added to `PlatformPrograms`.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 05 → 06 → 14 → 18 → 11 → 13 → 20 → 21 → 15 → 16 (05 → 01 → 17 → 18 is as long). 05 goes before 01:
they share the chat files, and 05 uses no turn number, so this order saves a wave. From 06 on, the chain is the managers
plugin's shared files (`managers/main/start.ts`, `manifest.ts`, `page/start.ts` and its layouts), which no two
groups may edit in one wave.

### Wave 1
- [x] [Confirm's own slot](02-confirm-own-slot.md)
- [x] [Held save logs](04-held-save-logs.md)
- [x] [Chat send prefix](05-chat-send-prefix.md)
- [x] [Chatroom row mark](08-chatroom-row-mark.md)
- [x] [Manager flow](09-manager-flow.md)
- [x] [Initiatives reader](12-initiatives-reader.md)

### Wave 2
- [x] [Chat turn identity](01-chat-turn-identity.md) — after 05
- [x] [Link notes on the prefix](06-link-notes-on-prefix.md) — after 05
- [x] [Chatroom queue and wake](07-chatroom-queue-and-wake.md) — after 05, 08
- [x] [Worker chip on slim rows](10-worker-chip-on-slim-rows.md) — after 09

### Wave 3
- [x] [Per-form release](03-per-form-release.md) — after 01, 02, 04
- [x] [managers.seed and connected attach](14-managers-seed-and-connected-attach.md) — after 06
- [x] [Chat notices](17-chat-notices.md) — after 01, 05

### Wave 4
- [x] [Manager notifications](18-manager-notifications.md) — after 03, 07, 14, 17

### Wave 5
- [x] [Managers enter the Manager flow](11-managers-enter-manager-flow.md) — after 09, 12, 14, 18

### Wave 6
- [x] [Manager hub sections: Initiatives](13-manager-hub-sections.md) — after 10, 11, 12

### Wave 7
- [x] [Manager card, high level](20-manager-card-high-level.md) — after 10, 11, 13, 14

### Wave 8
- [x] [Manager hub: Worker chat](21-manager-hub-updates.md) — after 13, 18, 20

### Wave 9
- [x] [Doc re-read](15-doc-re-read.md) — after every task above
- [ ] [Final verification](16-final-verification.md) — after 15

## Run log

Review base: e5bc5c7c6078fa83ca2491e262092eaf1f7093a8

### Groups
- 08 · deep · a2b1fc63 · diff read: Produces present; wave 1 typecheck passed · concerns: roomView_RowAsksClearOnRead may hit a delivery send; onRead test asserts the log empty
- 04 · standard · aef675f8 · diff read: Produces present; wave 1 typecheck passed · concerns: none
- 02 · deep · 93e4ef70 · diff read: Produces present; wave 1 typecheck passed · concerns: agent-commands/design.md risky-commands prose stale (over caller's tabs, saved with rounds); channel-presenter firstFormShownIn row mark follows main show order, not popup order; BesideAnOpenForm may hang if the deadline timer is not on the harness; presented-round.test.ts and round-draft.test.ts edited outside Files
- 05 · deep · a7bd0ff3 · diff read: Produces present; wave 1 typecheck passed · concerns: demo/unity-pool page literals named by the task do not exist, chat-preview.ts got the field; fallback via sendIntoTurn can make owed text a title candidate on an untitled row; test rows assume fake compact() idles and a stopAll kill emits ended
- 12 · deep · b0f213a7 · diff read: Produces present; wave 1 typecheck passed · concerns: oxfmt not run; managers/manifest.ts comment and README prerequisites do not name intake; start.test lines() filters intake lines
- 09 · deep · 0524124e · diff read: Produces present; wave 1 typecheck passed · concerns: DESIGN.md lacks the nested chip; base-only strip draws an all-pending stepper (look); nested badge uses the base workflow's draw options; addDemoHalf extracted in sample-demo-steps.ts outside Files
- 06 · deep · df85749c · diff read: send-prefix link notes, forget on clear; wave 2 typecheck clean · concerns: manifest header comment stale (fixed in 10); delivered() deletes entry outright (async into-turn race window); generation maps unbounded per app run
- 07 · deep · 527f443b · diff read: owed map via addSendPrefix, isUnread/onRead, startResting, drive post/read; wave 2 typecheck clean · concerns: AGENTS.md chatroom entry names only the seed drive action; startResting owes on a rejected send after the row ended; start.test chat fake needed addSendPrefix
- 01 · deep · 4d0cb829 · diff read: turnCount on turn events, sendForReview behind requireHeld; wave 2 typecheck clean · concerns: agent-chat/design.md For review lacks the notReceived-null and clear cases; harnessLeft re-attach gap (replayed entry may settle a waiter)
- 10 · hard · 0f27ec8c · diff read: SessionPart.slimBuild, kit.slimParts, workflow slim chip, worker line without project, demo samples; wave 2 typecheck clean · concerns: demo reads worker ids from managers.state in the beat's show and may race main's reply; empty slimParts holder in custom layouts; AGENTS.md managers/sessions entries unchecked for slimParts and the workflow dependency
- 03 · deep · b8644988 · diff read: sendForReview hand-off, per-turn release through the service, null review; wave 3 typecheck clean · concerns: handOff has no trailing catch, a throw in release is an unhandled rejection; not-held-at-release row unwritten (needs review.test.ts); oxfmt not run
- 14 · deep · 8388ea52 · diff read: addDriveActions seed and setRules, lifted page handlers, hostSessionIdOf, sessions.ended drops links; wave 3 typecheck clean · concerns: design.md The link ends lacks sessions.ended; AGENTS.md drive-actions entry lacks setRules; sessions.ended on any other owned end() path would drop links; pending host-id wait leaves a rows listener after stop; self-test group 3 keys unrun
- 17 · deep (compile fix on the same rung) · 69f81780 e215f898 · diff read: notice frame, MessageNotice, noticeSent/noticeTakenIn, addNoticeHiding, saved notices; wave 3 typecheck clean after a test-typing fix · concerns: timing-sensitive test rows (notices_ReturnedToQueue, notices_WrittenText, noticeHiding_ReadersAndChanged); a re-attach replay drop goes to the box framed; a clear requeues owed notices into the new conversation; oxfmt not run
- 18 · deep · 1bc6b3ee · diff read: notifications slot and store, withNotice/withTakenIn, noticeHiding on real managers, senders carry notices; wave 4 typecheck clean · concerns: design.md stop notice id lacks the :<n> counter; design.md implies demo managers hide notices; frameSenderName has no production caller; oxfmt not run
- 11 · deep · 2f718785 · diff read: managerBase, setBases on load/commit/demo/initiatives/rows/held/waiting, bases off at untag and stop, page waiting reports; wave 5 typecheck clean · concerns: a main-only restart loses the waiting set until the page's next activity change; no log line for a stage change or a waiting report; topActivity exported from manager-foot.ts outside Files; oxfmt not run
- 13 · deep · f4c916f6 · diff read: initiativesModel, drawSlimParts, initiatives layout part with HubKit/InitiativesKit, createHubSections, toggleHubFold; wave 6 typecheck clean · concerns: AGENTS.md managers entry lacks toggleHubFold; oxfmt not run (long template lines in hub-sections); drawSlimParts not tracked per consumer
- 20 · hard · 6337882e · diff read: Produces present (briefBuild, briefTopRows, brief, setHeaderTag, SessionFactsInput.tags); grep managerFoot|managers.foot in src prints nothing; npm run typecheck passes · concerns: self-test hub step uses l (listShow) since chat.toggleSideParts would hide the default-shown hub; chat never forgets a closed session's header tags; .session-row--brief CSS not checked against DESIGN.md; two new sessions-parts test assumptions unrun; design.md ~123 names a Manager tag in the hub header
- 21 · hard · f5dc1d89 · diff read: Produces present (startsCollapsed, WORKER_CHAT_SHOWN, clockText, workerChatModel, workerChat layout part with WorkerChatMessage/Input/Kit, managers.showAllWorkerChat); npm run typecheck passes · concerns: accent summary styled from managers layout.css with a selector on chat's side-part frame (crosses owners; clean fix is a tone option on setSummary); clockText duplicates chatroom clockTime and work-inbox month list; 10px/10.5px sizes mapped to text-11 tokens; mock.md section is a text mock written from the Decisions; long lines may fail oxfmt
- 15 · standard · f28619b5 · every listed doc read against HEAD; three lines fixed (managers design.md size-run tag, managing-workers Becoming a manager, AGENTS.md managers.setRules); Worker chat names already in place · concerns: AGENTS.md managers entry does not name toggleHubFold or showAllWorkerChat (design.md does)
### Contract changes
- 08: WAKING_KINDS exported from chatroom contract.ts (07 switches delivery.ts to it)
- 09: ChipInput.nested.status typed StageStatus | null, not string (consumers 10, 20); WorkflowPageDemoDeps = SampleDemoDeps
- 12: LedgerShowRead ok carries skipped: string[]; extra exports IntakeLedger, IntakeUnread, InitiativesSnapshot, LedgerInitiatives, writeInitiatives
- 02: ConfirmRequest docs and FormsMainExports.confirm now on a confirm service of its own (behaviour as planned)
- 10: the managers page reaches workflow through dependsOn.page, not reads.page, since showSample is an export
- 17: NoticeKind derived from an exported NOTICE_KINDS const; extra exports escapedSenderName and unescapedSenderName; chat-sessions deliver's trailing parameter is now texts: readonly string[]
- 18: ManagersFile named type; reviewNotice exported from forms review.ts; FakeChatSends.notices recorder; firstLine moved to src/shared/first-line.ts
- createHubSections: { initiatives, changed, dispose } → also toggleFold(sessionId, id: HubFoldId) and exports HubFoldId · why: fold state lives with the section · consumers: 21 · group 13
- InitiativeWorkerInput.tone: ActivityTone → DotStatus from the layout host kit (same six values) · why: layouts/ may import only the layout host · consumers: none · group 13
- drawSlimParts: also a shared drawSlimParts(parent, sessionId, rowParts, log) in sessions-parts.ts · consumers: 21 · group 13
- 20: slimParts throw text reads 'slimParts on a row that is neither slim nor brief'; managers layout drops managerFoot and ManagerFootInput (planned); row-tags.ts moves to src/shared/page/session-tags.ts
- 21: clockText(at: number): string (no now); WorkerChatMessage.kind is string, not NoticeKind (layouts import only the layout host); HubSections gains showAllWorkerChat(sessionId), its deps gain notificationsOf and now, demo deps gain showNotifications
### Rulings
- 08: unreadAsks excludes the user's thread word · group 08
- 02: onEnd fires only for the id's live tool session · group 02
- 02: onEnd listeners fire at contribution dispose, so an open Allow closes at quit · group 02
- 05: deliver takes a trailing written param; turn-starting writes go through deliverStartingTurn · group 05
- 05: the into-turn fallback runs after the turnStarted emit, so 01's listener sees the turn first · group 05
- 12: no stat; a change at a root entry that is no ledger folder reruns ledgers · group 12
- 12: a failed ledgers rerun blanks every ledger until the minute rescan · group 12
- 12: two ledgers naming one manager: the first in ledgers order wins · group 12
- 09: base applied in openFlow from the bases map; a saved flow opens with base null · group 09
- 09: running tag draws beside the base tag when the claimed run draws no stage · group 09
- 06: noteGenerations raised only by a change giving that worker a note and by forget · group 06
- 06: sessionCleared calls forget directly, not via the queued chain · group 06
- 07: returned() owes texts ahead of those owed since (oldest first) · group 07
- 07: a result to a user-stopped resting manager is owed, not a start · group 07
- 07: drive post/read need a known row with a project room, join first · group 07
- 01: an idle-path direct write that throws rejects; other failures settle null · group 01
- 01: the user's pull is pullBack (task said setQueued) · group 01
- 01: a clear settles every review call null; waiters re-key row id to entry id at the write · group 01
- 10: the slim chip keeps onRowLabel as the full chip computes it · group 10
- 10: the demo workers show sample Checklist flows, read from the managers.state slot · group 10
- 03: the settles-late fourth row moves the form on by pass_round and a user submit (task said return_round) · group 03
- 03: heldForm null at release counts as not-held and leaves the hold · group 03
- 14: every made folder joins the close set as it is made; the set resets only after every close succeeds · group 14
- 14: worker counts are whole numbers 0 to 8 · group 14
- 17: interrupt leaves notice rows queued and pull-back refuses them · group 17
- 17: a queued notice restored after a restart emits no noticeTakenIn in the new run · group 17
- 17: sent-now queued rows take in their notice at the confirmed entry · group 17
- 18: firstLine moved to src/shared/first-line.ts for chatroom delivery, room-service and chat sendTo · group 18
- 18: a notification's at is read when chat.noticeSent arrives · group 18
- 21: user sign-off (Harness #400): the section is Worker chat, drawn as a chat (oldest top, newest bottom), folded shut by default with the not-taken-in count, inbound only; the manager's outbound messages come with the mailbox plan (D36). Task 21 rewritten: workerChatModel, clockText (no age timer), ChatSidePart.startsCollapsed with an expanded-sections list, mock.md section
- 11: a demo manager's base has no initiatives, and a waiting report for a demo row is ignored · group 11
- 11: real managers' open counts come from initiativesByRow over the real state, not the slot · group 11
- 13: initiative workers ordered by sessions.rows order, not the side bar's recency order · group 13 · group 13
- 13: toggleHubFold with no target acts on sessions.active (focused pane) · group 13 · group 13
- 13: input carries both folds; the default layout drops a zero-count fold · group 13 · group 13
- 13: changed() redraws a frame only when its input JSON or layout changed · group 13 · group 13
- The session tag store moves to src/shared/page/session-tags.ts (check-layers bars chat importing a sessions page module); topActivity gets its own module top-activity.ts · group 20
- Self-test hub step presses l (sessions.listShow) in place of <Leader>bh, which toggles the already-shown hub off · group 20
- clockText(at) takes no now; the day line uses a private dayText(at, now) · group 21
- Edited beyond Files: AGENTS.md managers page entry, chat-bar design.md hub diagram and orders, layouts design.md managers row (stale foot and project field) · group 21
### Review rounds
- Cycle 1 fix range f5bd739f..5fb48ce1 (0d15ac8f, eea69ca7, 55ab2eb7, 5fb48ce1): High: changes chat send/queue/interrupt and attach replay behaviour, chatroom delivery and the managers activity source; re-review correctness ×2 against the four fix commits.
- Cycle 2 fix range 68fcaf83..79f0dce6 (8044b683 docs, 1294c444, 122a57e0, 79f0dce6; picks: Step back on the 5 repeats R2-1..R2-4, R2-6): High: repeats in chat's let-go, interrupt hold and turn counting; re-review correctness against the three code fix commits.
- Cycle 2 re-review (pinned 4f675356): no Critical/Important; 4 determined doc Minors applied in c37bee40 (None tier, prose only); Verdict closed: PASS after fixes.
### Test gate
- Head 92f77a4f. vitest full: 22326 pass, 1 fail src/main/files/node-files.test.ts (outside the range, passes alone: flaky under load). npm run lint: pass (2 no-thenable warnings in chatroom delivery.test.ts) after 3e7168d1 (layer list, raw-length, oxfmt). selftest --plugin managers forms chatroom workflow demo: pass after 92f77a4f (managers connected-session group script bug, from 8388ea52); forms cancelled-preview fails only after a mid-run page reload, predates the range (reproduced at e5bc5c7c).
