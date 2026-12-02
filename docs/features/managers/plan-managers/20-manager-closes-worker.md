# 20 — A manager closes its own worker, and the retro queues

Status: done
Type: Task
Rung: deep · it adds a second exemption to the risky-command gate, read from chat's session state, forms' held slot
and the sessions close guards; a wrong check lets an agent close a working session with no Allow
Wave: 10 · Depends on: 18 (the `addRiskyExemption` seam, and edits of `src/plugins/managers/main/start.ts`,
      `start.test.ts`, `manifest.ts`, the skill and `CHANGELOG.md` that this task also edits), 10 (creates
      `agent-plugin/skills/managing-workers/SKILL.md`)
Plan: [plan.md](plan.md)

Pattern: `src/plugins/managers/main/make-exemption.ts` (task 18): a `RiskyExemption` over plain deps, read from the
real state, wired in `main/start.ts`. Copy its shape. Read it and task 18's document before you start.

Files:     create `src/plugins/managers/main/close-exemption.ts` · test `src/plugins/managers/main/close-exemption.test.ts` ·
           modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/start.test.ts` ·
           modify `src/plugins/managers/manifest.ts` · modify `agent-plugin/skills/managing-workers/SKILL.md` ·
           modify `CHANGELOG.md`
Consumes:  `RiskyRun`, `RiskyExemption`, `agentCommandsMainKey`, `AgentCommandsMainExports.addRiskyExemption` ← 18
           (`src/plugins/agent-commands/contract.ts`); the exemption wiring and the harness's fake agent-commands
           dependency in `main/start.ts` and `main/start.test.ts` ← 18; `ManagersState`, `managersStateSlot`, the
           real state `real` and `titleOf` in `main/start.ts` ← 05, 13; the `managing-workers` skill ← 10
           From the tree: the command `sessions.closeSession` (`src/plugins/sessions/manifest.ts`: `risky: true`,
           `targets: true`, `runsIn: 'page'`); `ChatSessionInfo` (`activity`, `background`, `running`, `compaction`)
           and `chatSessionSlot` (`src/plugins/chat/contract.ts`); `ProcessActivity` (`src/contracts/agent.ts`);
           `HeldRound` and `formsHeldSlot` (`src/plugins/forms/contract.ts`);
           `SessionsMainExports.closeRefusal(sessionId: string): string | null` (`src/plugins/sessions/contract.ts`)
Produces:  in `src/plugins/managers/main/close-exemption.ts`:
           `function closeExemption(deps: CloseExemptionDeps): RiskyExemption` and `interface CloseExemptionDeps`
           (below)
Decisions:
- **Scope** (the user's words, relayed by Harness, message 3653): "managers also need to be able to close workers,
  which should still kick off a retro like normal". Harness's reading, taken: the close acts on the manager's own
  linked worker only, as the clear-and-make exemption does.
- **No new command** (drafter, from the tree). An agent can close a session today: `run_command` `sessions.closeSession`
  with `session: <row id>`. That is the route a user close takes, after the user's Allow:
  1. sessions' page handler (`src/plugins/sessions/page/start.ts`, `closeSession`) asks the row's tabs and popups
     at once (chat's end-session confirm does not open for a targeted run), then invokes main's `closeSession` with
     `atOnce: false`. So no close guard cancels a hold: a guard that refuses keeps the row and the page toasts the
     reason.
  2. Main's `SessionList.closeSession` emits `sessions.closed`.
  3. Chat hears `sessions.closed` and runs `chat.closed(sessionId, 'user')` (`src/plugins/chat/main/start.ts`), which
     fires `chat.sessionClosed` with `reason: 'user'`.
  4. auto-retro (`src/plugins/auto-retro/main/retro-queue.ts`, `afterClose`) queues a retro when the strategy's `on`
     lists `close`, `isUserClose(reason)` is true, the row was `sent` a message, and its first title is not a retro
     command. The wigley plugin's strategy has `on: ["close", "clear"]`.
  5. Managers hears `sessions.closed` and `chat.sessionClosed` (`main/start.ts`, `closed`); `rowClosed` ends the link
     once, logs `worker closed: <title>`, and the row leaves the manager's group.
  So the manager's close is a user close by construction, and the retro queues as for the user's own close. A new
  `managers.closeWorker` command would copy this route: main has no guarded close of an owned row
  (`SessionsMainExports.release` leaves an owned session alone), and the page's `closeSession` export opens chat's
  confirm on a busy row. This task adds only the exemption that skips the Allow. It adds no command, no key, no
  setting and no field on chat's event.
- **Who may close** (drafter): every agent keeps today's route, with the user's Allow. The exemption skips the Allow
  only for the manager's main agent on its own linked worker. A manager's run on any other session, and any other
  agent's run, asks the user as today. No caller is refused: the Allow is the gate today, and the user approves or
  denies each such run.
- **The exemption** (`closeExemption`), from the real state (`state()`, not the merged demo state: a demo row never
  skips the Allow). It returns null unless every condition holds, in this order:
  1. `run.plugin === 'sessions'` and `run.command === 'sessions.closeSession'`.
  2. `run.callerIsMainAgent` (a manager's subagent does not count).
  3. `run.targetSessionId !== null` and `state().workers[run.targetSessionId] === run.callerSessionId`.
  4. `info = chatSessions.get(run.targetSessionId)` exists (chat holds the row: a connected terminal row fires no
     `chat.sessionClosed`, so its close queues no retro, and the Allow asks).
  5. The worker is idle: `info.running === false`, or `info.activity === 'idle' && info.background === 0 &&
     info.compaction === null`. A `working` or `waiting` worker, a worker with a subagent or background task still
     running, and a compaction in progress each fail this condition.
  6. The worker owns no open form: `(held.get(run.targetSessionId)?.length ?? 0) === 0` and
     `sessions.closeRefusal(run.targetSessionId) === null`. (The agent-forms close guard refuses only a shown form; a
     held round is not in it, so the held slot is read too, as task 13's stop report does.)
  The reason, verbatim: `manager "<manager title>" closes its idle worker "<worker title>"`, titles by `title(rowId)`
  (`titleOf`). Agent-commands writes it into its log line and the `run_command` reply (task 18):
  `Ran sessions.closeSession with no Allow: manager "<manager title>" closes its idle worker "<worker title>".`
- **Decided by the user (Harness 3734, choice 1): the recommendation below.** The user's note, verbatim: "but i
  wouldn't expect a manager to be trying to close a busy worker to begin with". So the skill section tells the manager
  to close only a worker that is idle with its work pushed; the Allow on a busy worker is the backstop, not a normal
  route. The question as it was asked: **when does the close ask the user's Allow?** Harness suggested: refuse or ask when the worker has a
  running turn or holds uncommitted or unpushed work; run with no Allow when the worker is idle and its work is
  pushed. What the app can check (from the tree):
  - Running turn, subagents, background tasks, compaction: yes, from `chat.session` (condition 5).
  - Open forms: yes, from `forms.held` and the close guards (condition 6).
  - Git state of the worker's work: not reliably. `ChatSessionInfo` holds `repo`, `branch` and `worktrees` (names
    only), with no changed or unpushed files. `services.git` can read `changedPaths` and `unpushedPaths` for a
    folder, but (a) task 18's `RiskyExemption` is synchronous and a git read is not; (b) the row's `projectDir` is
    the folder the session started in, not always where the worker writes (a pool clone the lease names, a
    worktree); (c) a shared clone holds other sessions' changes. The chatroom board already shows each row's clone
    `uncommitted` and `unpushedPaths`, which the manager reads with `chatroom_board`.
  Recommended: the exemption checks conditions 5 and 6 only. A busy worker or one with an open form gets the user's
  Allow, not a refusal: the user can still approve a close of a stuck worker, and that is the route today. The git
  check goes to the manager: the skill tells it to read the worker's board row and close only when the row lists no
  uncommitted and no unpushed files, else to nudge the worker to commit and push first. The other choices: (a) refuse
  a busy worker instead of asking: change condition 5's failure into a refusal, which needs a refusal answer on task
  18's seam (a contract change); (b) make the app read git: task 18's seam becomes async and the exemption reads
  `services.git` in the worker's `projectDir`, with the limits above.
- **`CloseExemptionDeps`** (exported):
  ```ts
  export interface CloseExemptionDeps {
    state(): ManagersState; // the real state
    chatSessions: KeyedSlotReader<ChatSessionInfo>; // chatSessionSlot
    held: KeyedSlotReader<readonly HeldRound[]>; // formsHeldSlot
    sessions: Pick<SessionsMainExports, 'closeRefusal'>;
    title(rowId: string): string;
  }
  ```
- **Wiring** in `main/start.ts`: one more `addRiskyExemption(closeExemption({ state: () => real, chatSessions, held,
  sessions, title: titleOf }))` call beside task 18's. Reuse the `chatSessions` reader and the `formsHeldSlot` reader
  that `main/start.ts` already opens: hoist the `formsHeldSlot` reader out of the `createStopReports` call into one
  `const held`, and pass it to both. Open no second reader.
- **Manifest** (`managers`): no `dependsOn` or `reads` change (task 18 adds `agent-commands`; `chat`, `sessions` and
  `forms` are already named). Change task 18's comment line to: "It names `agent-commands` for the exemptions that let
  a manager run its worker's stage action, and close its idle worker, with no Allow."
- **What the retro tooling sees** (from the tree; the peer's question "worker session id only, or also the manager
  id"): the same as for the user's own close. `chat.sessionClosed` carries `sessionId`, `hostSessionId`,
  `projectDir`, `profile`, `titles`, `sent`, `headless`, `reason: 'user'`. auto-retro queues `{ hostIds: [<worker
  host id>], profile, title }` and launches the strategy's command with `{sessions}` replaced by the worker's host
  session id: `/wigley:retro auto <worker host id>`. No manager id reaches the event or the queue, and managers drops
  the link in the same close. The manager can still be found: in the worker's transcript each `chat.sendTo` message
  starts `[Message from the agent in session "<manager name>" — not typed by the user]`
  (`src/plugins/chat/agent-frame.ts`), and agent-commands' log line names the caller (`ran with no Allow for
  "<manager name>" on "<worker name>"`). This task adds no field. If the retro needs the manager id, that is a
  change to chat's event and auto-retro's queue item, for the user to ask for.
- **Skill** (`managing-workers/SKILL.md`, task 10's file; add a section "Closing a worker"):
  - Close a finished worker with `run_command` `sessions.closeSession`, `session` the worker's row id. The close is
    the user's own close: it queues the worker's retro, ends the link, and the row leaves your group.
  - Before you close, read the worker's row on `chatroom_board`. Close only when the row lists no uncommitted and no
    unpushed files. Else nudge the worker with `chat.sendTo` to commit and push, and close after its next stop report.
  - A close of your own idle worker with no open form needs no Allow, and the reply names the reason. A worker that
    is working, runs a subagent or background task, compacts, or owns an open form gets the user's Allow first.
  - The reply says that the command ran, not that the row closed. A guard keeps a worker that shows a form; the user
    sees the reason as a toast. Read the board again to confirm the row is gone.
- **Changelog** (Ruling R3: this task adds its own line; task 10 adds none of it): `CHANGELOG.md` `## Unreleased`
  `### Changed`: "A manager closes its own idle worker without the user's Allow; the close queues the worker's retro
  as the user's close does."
- **Docs left to other tasks**: `docs/features/managers/design.md` is task 11's file. Task 11 adds a short section
  "Closing a worker" from this task's committed code. `docs/features/agent-commands/design.md` needs no change: task
  18's "Exemptions" paragraph covers every exemption. README and `AGENTS.md` need no line: no command, tool, setting
  or plugin is added.
- **Boundary**: `close-exemption.ts` is in `src/plugins/managers/`; no other source file changes.

GIVEN manager M with worker W, W idle with no form WHEN M's main agent runs `sessions.closeSession` on W THEN the exemption gives the reason
GIVEN any one condition broken WHEN `closeExemption` answers THEN null
GIVEN the harness started with M and W in the state file WHEN the recorded exemptions are asked for M's close of W THEN one answers the reason; after the harness stops, none answers

Tests:
- `close-exemption.test.ts` — `closeExemption_Conditions` (`it.each`) — catches each condition dropped. State `{
  managers: { 'row-m': { answersForms: false }, 'row-m2': { answersForms: false } }, workers: { 'row-w': 'row-m',
  'row-w2': 'row-m2' } }`; `chat.session` `row-w → { running: true, activity: 'idle', background: 0, compaction: null,
  … }`; no held rounds; `closeRefusal` null; titles `row-m → 'Boss'`, `row-w → 'Docs audit'`. Base run: command
  `sessions.closeSession`, plugin `sessions`, caller `row-m`, main agent, target `row-w`, arg `undefined`. Rows:
  base → `'manager "Boss" closes its idle worker "Docs audit"'`; W resting (`running: false`, `activity: 'idle'`) →
  the same reason; command `sessions.renameSession` → null; plugin `docs` with the same command → null; caller a
  subagent → null; no target → null; caller `row-m2` → null; target `row-w2` → null; caller `row-w` → null; no
  `chat.session` entry for W → null; `activity: 'working'` → null; `activity: 'waiting'` → null; `background: 1` →
  null; a compaction running → null; a held round under W → null; `closeRefusal('row-w')` returns a reason → null.
- `managers/main/start.test.ts` — `closeExemption_Registered`: with a state file holding manager `m` and worker `w`,
  `chat.session` publishing `w` idle, the harness's fake agent-commands dependency (task 18) holds two exemptions; for
  a run of `sessions.closeSession` by `m`'s main agent on `w`, exactly one answers non-null; after the harness stops,
  none answers. Catches the wiring and a demo state read: with the demo step entered, a demo manager on its demo
  worker answers null.
- No new test for the close route itself: `src/plugins/chat/main/start.test.ts` already pins `sessions.closed` →
  `chat.closed(…, 'user')`, auto-retro's queue tests pin the user-close retro, and task 05's tests pin the link's end.

Self-test: none. The exemption changes an agent's tool reply, not a key or the screen. Task 12's live check runs a
manager closing its idle worker and reads that auto-retro queued the worker's retro (`auto-retro` log line).
Done when: compiles (`npm run typecheck`), `npm run lint` passes (boundary and changelog included), the tests above
pass, and `scripts/readme-coverage.test.mts` passes under `npm test` (no tool, setting or plugin is added)
Commit:    one commit for the group

## Proof

Commit d9f40af1 · proof: Diff read: closeExemption checks the six conditions in order with the task's reason; wired beside makeExemption with one hoisted held reader; skill section added. typecheck clean; npm test -- src/plugins/managers/main/ 170 passed. · concerns: The resting-worker row cannot catch a dropped !info.running check (a resting idle row passes the idle clause anyway). The start.test counts only undisposed exemptions, since startPart's restart leaves disposed ones in the fake's array.
