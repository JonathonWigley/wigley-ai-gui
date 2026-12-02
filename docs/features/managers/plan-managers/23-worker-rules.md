# 23 — A worker carries its manager's rules at every process start

Status: done
Type: Task
Rung: deep · a new per-row seam inside chat's process start, a launch race, a saved field and an MCP tool in managers
Wave: 8 · Depends on: 05, 13, 18 (the managers `main/start.ts` and the state they left)
Plan: [plan.md](plan.md)
Files:     modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/chat-sessions.ts` ·
           test `src/plugins/chat/main/chat-sessions.test.ts` · modify `src/plugins/chat/main/start.ts` ·
           modify `src/plugins/managers/contract.ts` · modify `src/plugins/managers/main/managers-state.ts` ·
           test `src/plugins/managers/main/managers-state.test.ts` · modify `src/plugins/managers/main/managers-store.ts` ·
           test `src/plugins/managers/main/managers-store.test.ts` · create `src/plugins/managers/main/worker-note.ts` ·
           test `src/plugins/managers/main/worker-note.test.ts` · create `src/plugins/managers/main/link-notes.ts` ·
           test `src/plugins/managers/main/link-notes.test.ts` · create `src/plugins/managers/main/rules-tool.ts` ·
           test `src/plugins/managers/main/rules-tool.test.ts` · modify `src/plugins/managers/main/start.ts` ·
           test `src/plugins/managers/main/start.test.ts` · modify `src/plugins/managers/manifest.ts` ·
           modify `README.md` · modify `scripts/readme-coverage.test.mts` · modify `docs/features/chat/design.md`
Bookkeeping: `CHANGELOG.md` `## Unreleased` `### Added`: "A worker carries a note naming its manager, and the rules
           its manager set with `set_worker_rules`, at every process start: launch, resume, `/clear` and Clear & make."
Consumes:  ← 05: `ManagersState`, `managersStateSlot`, the change queue, `commit` and `applied` in managers
           `main/start.ts`, `titleOf`, `launched` in `managers-state.ts`, `createManagersStore` in `managers-store.ts`
           ← 13: the `sendIntoTurn`-then-`send` pattern in `managers/main/stop-reports.ts` (around lines 106–117)
           ← 18: managers `main/start.ts` as 18 left it (the exemption registration)
           From the tree: `ChatMainExports.addInstructions` and `onInstructionsChanged` (`chat/contract.ts` around line
           840); `instructionRegistrations`, `instructionsOf`, `currentInstructions`, `prepareLaunch` and
           `HeldSession.pendingOpened: { origin; startedBy: string | null } | null` in `chat/main/chat-sessions.ts`
           (around lines 551, 1110, 2547, 3812, 5016); chat's exports in `chat/main/start.ts` (around line 747);
           `SessionsMainExports.contributeTools(tools, start, options?)` (`sessions/contract.ts` around line 309), with
           `src/plugins/primer/main/start.ts` and `src/plugins/live-view/main/start.ts` as examples of a plugin's own
           tool; `ChatSessionInfo.running` (`chatSessionSlot`)
Produces:  in `src/plugins/chat/contract.ts`, on `ChatMainExports`:
           ```ts
           // Asked at each of a row's process starts — a launch, a resume or relaunch, a `/clear` and a Clear & make
           // included — for text that row carries to its harness, after the global `addInstructions` texts and before
           // the row's own. `startedBy` is the launching row during a launch's first start, else null. A reader that
           // throws is logged and counts as null. A running process keeps what it started with. Disposing it leaves
           // later starts without it.
           addRowInstructions(
             read: (row: { rowId: string; startedBy: string | null }) => string | null,
           ): Disposable;
           ```
           in `src/plugins/managers/contract.ts`: `ManagersState.managers` values become
           `{ answersForms: boolean; workerRules: string }` (`''` for none)
           in `src/plugins/managers/main/worker-note.ts`:
           `function workerNote(manager: { title: string; rowId: string; rules: string }): string` and
           `function releaseLine(managerTitle: string): string`
           in `src/plugins/managers/main/link-notes.ts`:
           `function createLinkNotes(deps: LinkNotesDeps): { changed(before: ManagersState, after: ManagersState): void }`
           in `src/plugins/managers/main/rules-tool.ts`: the `set_worker_rules` tool definition and its session start
           in `src/plugins/managers/main/managers-state.ts`:
           `function setWorkerRules(state: ManagersState, managerId: string, rules: string): ManagersOutcome`

## Why

The user, verbatim (Harness 3739): "after a clear and make, your instructions to worker agents to route info through
you isn't currently being picked up". The trace (scratchpad report `worker-delivery.md`) found:

- A worker's rules ride only in its manager's first message. A clear, a Clear & make or a compaction loses them.
- Chat has global instructions (`addInstructions`, every session) and a row's own `instructions` (set once at launch,
  no setter). Neither can follow a link made or dropped later.
- Both are read at every process start (`startProcess` → `currentInstructions`) and reach Claude as
  `--append-system-prompt` (`claude-code/main/claude-launch.ts` around line 180).
- Launch race: a launched worker's first process starts before chat emits `sessionOpened`, which is when managers
  makes the link (`managers/main/start.ts` around line 312). During that start, `session.pendingOpened.startedBy`
  holds the launching row.

## Decisions

- **The rules' source** (the user's answer, Harness 3779, Q2 choice 1): a fixed note from the app, plus text each
  manager sets for its own workers with a new tool `set_worker_rules`. The worker carries both at every process start.
- **Chat's seam** (`addRowInstructions`, the Produces comment is the contract):
  - `chat-sessions.ts`: a `rowInstructionReaders` set beside `instructionRegistrations`.
    `instructionsOf(row: { rowId: string; startedBy: string | null }, own, headless)` returns the global texts, then
    each reader's non-null text in registration order, then `own`, then the headless note.
  - `currentInstructions(session)` passes `{ rowId: session.sessionId, startedBy: session.pendingOpened?.startedBy ??
    null }`. `prepareLaunch` passes `{ rowId, startedBy: null }` for the row it prepares.
  - A reader that throws: log `row instructions failed: <errorText(error)>`, count as null.
  - Registration and disposal call the same listeners as `addInstructions` (`onInstructionsChanged`), so a prepared run
    prepares again.
  - `chat/main/start.ts` exports `addRowInstructions: (read) => consumer.track(chat.addRowInstructions(read))`.
  - Chat names no manager or worker.
- **The fixed note** (`workerNote`), lines joined by `\n`; `<title>` and `<id>` are the manager's:
  ```
  You are a worker of the manager session "<title>" (row <id>). These rules hold through clears and compaction:
  - Your forms go to "<title>" first. It may answer them, pass them to the user, or send them back.
  - Send your questions, blockers and results to "<title>" with chatroom_post, to: ["<title>"]. Address no other manager.
  - A post or message from "<title>" arrives in your chat, also mid-turn. Act on it as your manager's instruction.
  - Your subagents post only to you. Say so in every subagent prompt.
  - Load auri:managing-workers and read its section "Working for a manager" before your first post.
  ```
  When `rules` is not empty, two more lines follow: `Rules from "<title>":` and the rules text as the manager set it.
  `releaseLine(title)` is `You no longer report to "<title>"; its rules no longer apply.`
- **The reader** in managers `main/start.ts`, registered once at start, its handle disposed in `dispose`:
  - The manager id is `published.workers[rowId]` when the row is a worker. Else, when `startedBy` is a manager and the
    row is not a manager, it is `startedBy`: the same rule as `launched` in `managers-state.ts`, for the launch race.
    Else null.
  - Reads `published` (the merged state): a demo worker shows the note in a demo, and the note grants nothing.
  - Returns `workerNote({ title: titleOf(managerId), rowId: managerId, rules: <the manager's workerRules> })`.
- **A change reaches a running worker once** (`createLinkNotes`), called from `applied()` with the real state before
  and after the commit. For each worker row whose process runs (`chatSessions.get(id)?.running === true`):
  - a new link (no manager before, or another one) → the note of the new manager;
  - a dropped link → `releaseLine` of the old manager's title, read before the change;
  - the same manager, whose `workerRules` changed → the new note.
  Each goes by `sendIntoTurn`, else `send`, as `stop-reports.ts` sends. A failure is logged. A resting worker gets no
  message: its next start reads the reader. The launch link sends nothing: that process started with the note through
  `startedBy`.
  `LinkNotesDeps`: `chat: Pick<ChatMainExports, 'send' | 'sendIntoTurn'>`, `running(rowId): boolean`,
  `title(rowId): string`, `log: PluginLog`.
- **`set_worker_rules`** (managers' own MCP tool, contributed with `sessions.contributeTools`):
  - Input: `{ rules: string }`. An empty string clears the rules.
  - Description: "Sets the rules every worker of this manager session carries at each process start, after the app's
    own worker note. Replaces the rules set before; an empty string clears them. Only a manager session's main agent
    may call it. Up to 6000 characters."
  - Refusals (tool error, text): the caller's row is not a manager → `set_worker_rules is for a manager session: this
    session is not one.`; a subagent's call (chat's `toolCaller` is not `MAIN_AGENT_ID`) → `set_worker_rules is for the
    manager's main agent, not a subagent.`; over 6000 code points → `rules are <n> characters; the most is 6000.`
  - Success: commit `setWorkerRules` through the change queue, then reply `Set the rules for <n> workers.` (the count of
    linked workers now).
  - `setWorkerRules` returns `same` when the text is unchanged, `refused('not-a-manager')` for a row that is not a
    manager.
- **Saved file:** `managers.json` saves `workerRules` per manager. A file written before the field reads `''`.
  `withValidLinks` keeps the field. Untag drops it with the manager.
- **Manifest:** managers `dependsOn.main` keeps `chat` (already listed). Update the manifest comment: it names chat
  also for the row instructions it adds.
- **Compaction** (Decided): no hook. The note is part of the system prompt, which a compaction keeps. The chatroom's
  standing note relies on the same property. Task 12's live check looks for the note after a `/compact`.
- **Docs:**
  - `docs/features/chat/design.md`: one paragraph beside `addInstructions`: the row reader, its order, `startedBy`.
  - `README.md`: one row for `set_worker_rules` in the tools table, beside the other managers rows; and
    `scripts/readme-coverage.test.mts` `TOOL_COUNT` up by one.
  - Task 10 writes the skill text: the section "Working for a manager", and the manager's use of `set_worker_rules`.
    `docs/features/managers/design.md` is task 11's file: do not edit it.

Tests:

- `chat-sessions.test.ts`: the reader is asked at an open, a relaunch and a `/clear` start, and its text sits after the
  global texts and before the row's own; `startedBy` is the launcher on the launch's first start and null on the next;
  a reader that throws is logged and the start goes on. Catches the note missing after a clear.
- `worker-note.test.ts`: with and without rules. Catches a lost rules block.
- `managers-state.test.ts`: `setWorkerRules` sets, clears, `same` for equal text, refused for a non-manager.
- `managers-store.test.ts`: a file with no `workerRules` reads `''`; the field round-trips.
- `link-notes.test.ts`, one table: attach a running worker → note; detach a running worker → release line; move a
  running worker to another manager → the new note; a manager's rules changed → the note to each running worker;
  a resting worker → nothing; the launch link → nothing. Catches a message to a resting worker, or none on a change.
- `rules-tool.test.ts`: the three refusals and the success reply.
- managers `start.test.ts`: the reader returns the note for a linked worker, for a row whose `startedBy` is a manager
  before the link lands, and null for a manager and an unlinked row.

Self-test: none new. Task 12's live check covers a Clear & make of a worker keeping the note.
Done when: compiles (`npm run typecheck`), the tests above pass, `npm test -- src/plugins/chat/ src/plugins/managers/
           scripts/readme-coverage.test.mts` passes.
Commit:    one commit for the group

## Proof

Commit adc0223f · proof: Diff read; npm run typecheck clean; npm test -- src/plugins/chat/ src/plugins/managers/ src/plugins/chatroom/ scripts/readme-coverage.test.mts: 88 files, 3190 passed. · concerns: A worker closed while resting keeps its queued release line (one map entry per closed worker); link-notes copies stop-reports' sendIntoTurn-else-send pattern (one helper later); formatter not run (lint:fix at the gate); resume keeps the first system prompt, so task 12 checks a resumed worker gets the note at its turn start.
