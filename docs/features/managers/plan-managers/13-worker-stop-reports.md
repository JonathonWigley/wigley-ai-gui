# 13 — Worker stop reports

Status: done
Type: Task
Rung: deep · it joins chat's turn events, chat's entries, forms' held slot and the sessions close guards through an
async send into another session's running turn
Wave: 4 · Depends on: 05, 06, 07
Plan: [plan.md](plan.md)

Pattern: the review hold's hand-off send in `src/plugins/forms/main/review.ts` (task 06: `sendIntoTurn`, else `send`,
a rejection logged), and `src/plugins/scheduling/main/start.ts` for `api.events.on('chat.turnFinished', …)`. Read
both before you start.

Files:     create `src/plugins/managers/main/stop-reports.ts` · test `src/plugins/managers/main/stop-reports.test.ts` ·
           modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/start.test.ts` ·
           modify `src/plugins/managers/manifest.ts` · modify `src/plugins/sessions/contract.ts` ·
           modify `src/plugins/sessions/main/session-list.ts` · modify `src/plugins/sessions/main/start.ts` ·
           test `src/plugins/sessions/main/session-list.test.ts`
Consumes:  `ManagersState`, `managersStateSlot`, `managersManifest`, `managersMainPart` and its title rule (decision 9)
           ← 05 (`src/plugins/managers/`); `MANAGER_REVIEW_NOTE` ← 05 (`src/plugins/managers/main/review-note.ts`, its
           own module, so `stop-reports.ts` does not import `main/start.ts`, which imports `createStopReports`)
           `interface HeldRound { roundId: string; presentIn: string }` and
           `formsHeldSlot: KeyedSlotKey<readonly HeldRound[], 'main', 'forms'>` ← 06 (`src/plugins/forms/contract.ts`)
           the `manifest.ts` and `main/start.ts` that 07 left (07 also edits both) ← 07
           From the tree (`src/plugins/chat/contract.ts`): `ChatMainEvents.turnFinished: { sessionId: string; how:
           'idle' | 'rested' }`, `chatEntriesSlot: ListSlotKey<ChatEntry, 'main', 'chat'>`, `chatSessionSlot`
           (`ChatSessionInfo.running`), `ChatMainExports.send(sessionId: string, message: UserMessage): Promise<void>`
           and `ChatMainExports.sendIntoTurn(sessionId: string, message: UserMessage): Promise<boolean>`;
           `ChatEntry` and `MAIN_AGENT_ID` (`src/contracts/agent.ts`); `SessionsMainExports.project(sessionId)`
           (`src/plugins/sessions/contract.ts`); the private `firstRefusal` in `src/plugins/sessions/main/session-list.ts`;
           `errorText` (`src/shared/error-text.ts`); `PluginLog` (`src/contracts/log.ts`)
Produces:  `SessionsMainExports.closeRefusal(sessionId: string): string | null` in `src/plugins/sessions/contract.ts`
           in `src/plugins/managers/main/stop-reports.ts`:
           - `const STOP_REPORT_LINES = 6`
           - `function lastReplyLines(entries: readonly ChatEntry[], count: number): string[]`
           - `function stopReportText(report: { workerTitle: string; workerId: string; project: string; how: 'idle' |
             'rested'; lines: readonly string[] }): string`
           - `function createStopReports(deps: StopReportsDeps): { finished(event: { sessionId: string; how: 'idle' |
             'rested' }): void }`
           the pinned message text below, which task 10's skill section "When a worker stops" reads
Decisions:
- **Scope** (plan decision "Worker stop reports", Ruling R9; a scope addition from "Auri Build Master"): when a
  worker of a running manager stops, its manager gets one chat message, so the manager can nudge the worker or ask
  the user. Every `chat.turnFinished` of a worker reports, a stop after the worker's own form wake included, except
  in the two skip cases below.
- **Turns that ran no agent turn** (drafter, accepted): chat emits `chat.turnFinished` on every crossing to idle
  outside a replay, a compaction-only turn and the end of a hold included (`chat-sessions.ts`: the event carries no
  sign of whether an agent turn ran). So the end of an auto compaction also sends a `finished its turn.` report, with
  the lines of the reply before it. This task accepts it; the event does not tell the cases apart, and the manager
  reads the same lines twice at most.
- **Which state** (drafter): the stop report reads the real state, not `mergedState(real, demo)`. A demo worker
  (task 07's demo step) sends no report, so no demo session gets a message.
- **The rule**, in this order, for each `chat.turnFinished { sessionId, how }`:
  1. `managerId = real.workers[sessionId]`. Undefined: do nothing and log nothing.
  2. The manager is not running (`chatSessions.get(managerId)?.running !== true`: at rest, no process yet, its
     process ended, or a row chat does not hold): log `stop report skipped: <manager title> is not running` and send
     nothing. The worker's own `Turn finished` mark stays, as today: this task does not touch chat's mark.
  3. The worker owns an open form: `(held.get(sessionId)?.length ?? 0) > 0` (a round held for review) or
     `sessions.closeRefusal(sessionId) !== null` (a shown form: after task 03, the agent-forms close guard refuses
     a session while it owns a shown form). Log `stop report skipped: <worker title> owns an open form` and send
     nothing. The form already reaches the manager or the user.
  4. Else send the report: `chat.sendIntoTurn(managerId, message)`; when it resolves false, `chat.send(managerId,
     message)`. `message` is `{ text: stopReportText(…), images: [] }`. Log `stop report: <worker title> → <manager
     title>` before the send. A rejection of either call logs `stop report not sent to <manager title>:
     <errorText(error)>` and is not rethrown. A rejection of `sendIntoTurn` ends the report there: no `send` call
     follows.
- **Titles** (05's decision 9): `<worker title>` and `<manager title>` follow the title rule `main/start.ts` already
  has (`editableTitle(row.titles)`, else the row's `label`, else the row id). `createStopReports` takes it as
  `title(rowId)`.
- **Project** (drafter): `sessions.project(workerId)`, else the worker's row id.
- **`closeRefusal`** (drafter, from the tree: a main-side "this session owns a shown form" reading does not exist; the
  close guards hold it, and only `src/shared/agent-forms/channel-presenter.ts` and sessions itself add a guard): a
  generic sessions member, "asks every close guard and closes nothing". It returns the private `firstRefusal`
  (`main/session-list.ts`), with no log and no side effect. `main/start.ts` maps it as `closeRefusal: (sessionId) =>
  list.closeRefusal(sessionId)`. `SessionList` gets it through its `Omit<SessionsMainExports, …>` (do not add it to the
  `Omit`). The contract comment: "Asks every close guard about `sessionId`, in registration order, and closes
  nothing: the first guard's reason, or null when every guard allows a close. A plugin reads it to learn whether a
  session holds something open, such as a shown form." Sessions code names no manager or worker (plan boundary
  rule).
- **The last reply** (Ruling R9): `lastReplyLines(entries.get(workerId), STOP_REPORT_LINES)`:
  - The reply is the last entry in the list whose `kind` is `'assistant'` and whose `agentId` is `MAIN_AGENT_ID`
    (a subagent's text is not the worker's reply). No such entry: `[]`.
  - Split its `text` on `\n`. Remove trailing white space from each line. Drop each line that is then empty. Keep
    the last `count` lines, in order.
  - Cut each kept line to 200 code points; a cut line ends in `…`, which replaces its 200th code point (the cut rule
    of task 06).
- **The message text**, verbatim (pinned; task 10's skill reads it). Lines joined by `\n`. `<how>` is
  `finished its turn` for `how: 'idle'` and `its process ended` for `how: 'rested'`:

  ```
  Worker "<worker title>" (row <worker id>, project <project>) <how>.
  Its workflow is <workflow id> at stage <stage id>.
  Its last reply ends:
  > <line 1>
  …
  > <line n>
  <MANAGER_REVIEW_NOTE> Then nudge the worker with run_command chat.sendTo, arg { sessionId: "<worker id>", text }, or ask the user with your own form.
  ```

  The workflow line (a scope addition from Harness, message 3429: the manager moves a worker from plan to make, so
  it must see the worker reach its plan-ready stage) reads the worker's `SessionFlow` from `workflowFlowsSlot`
  (`src/plugins/workflow/contract.ts`): `<workflow id>` is its `workflow`, `<stage id>` its `stage`, both as stored.
  With no flow for the worker, the line is left out. With no lines, the reply line is `Its last reply holds no text.`
  and no `> ` line follows. `MANAGER_REVIEW_NOTE`
  is 05's constant, `Load auri:managing-workers first.`, so the last line reads `Load auri:managing-workers first.
  Then nudge the worker with run_command chat.sendTo, arg { sessionId: "<worker id>", text }, or ask the user with
  your own form.` `<worker id>` is the worker's row id, as on the first line; `text` stays as written.
- **The nudge route** (ruling C2, from the tree): `chat.sendTo` (`src/plugins/chat/contract.ts`,
  `chatSendToCommand`, arg `{ sessionId: string; text: string }`, runs in main) is the command an agent runs through
  `run_command` to message another session. Its handler (`src/plugins/chat/main/start.ts`) sends through chat's
  `send`, which starts a resting session's process first (`ChatSessions.send` in `chat-sessions.ts`) and queues
  behind a running turn. So it reaches a worker whose process ended (`how: 'rested'`) as well as a running one. The
  chatroom does not: `src/plugins/chatroom/main/delivery.ts` wakes only a running session, and only for a
  `question`, `blocker` or `handoff` that names it. `chat.sendTo` refuses a session chat does not hold (a connected
  terminal row: `chat.sendTo: no chat session <id>`); the skill (task 10) tells the manager to ask the user then.
- **Wiring** in `main/start.ts`: `api.events.on('chat.turnFinished', (event) => reports.finished(event))`, as
  scheduling hears it. The handler reads the state and sends at once; it does not wait on 05's change chain, since
  it changes no state. A worker whose link is still in the load (before `managers.json` is read) sends nothing.
- **`StopReportsDeps`** (exported from `main/stop-reports.ts`):

  ```ts
  export interface StopReportsDeps {
    state(): ManagersState; // the real state
    chat: Pick<ChatMainExports, 'send' | 'sendIntoTurn'>;
    chatSessions: KeyedSlotReader<ChatSessionInfo>;
    entries: ListSlotReader<ChatEntry>;
    held: KeyedSlotReader<readonly HeldRound[]>;
    flows: KeyedSlotReader<SessionFlow>; // workflowFlowsSlot
    sessions: Pick<SessionsMainExports, 'closeRefusal' | 'project'>;
    title(rowId: string): string;
    log: PluginLog;
  }
  ```

- **Manifest** (AGENTS.md "A slot": a plugin that only reads a slot lists its owner in `reads`): `reads.main` gains
  `'forms'` and `'workflow'` beside what 07 left (`chat` is already in `dependsOn.main`, so `chat.entries` and `chat.session` need no
  entry). Forms never depends on managers (plan boundary rule).
- **Changelog**: this task adds no line; task 10 adds the stop report's line (Ruling R3).

GIVEN a row that is no worker WHEN its turn finishes THEN nothing is sent and nothing is logged
GIVEN worker W of manager M, M not running WHEN W's turn finishes THEN nothing is sent and the log holds `stop report skipped: <M title> is not running`
GIVEN worker W with a round in `forms.held` WHEN W's turn finishes THEN nothing is sent and the log holds `stop report skipped: <W title> owns an open form`
GIVEN worker W whose close is refused by a guard WHEN W's turn finishes THEN nothing is sent
GIVEN worker W of running M, W's last reply has 8 non-empty lines WHEN W's turn finishes (`how: 'idle'`) THEN M gets one message by `sendIntoTurn` whose text is the pinned text with W's last 6 lines and `finished its turn`
GIVEN `sendIntoTurn` resolves false WHEN a report is sent THEN the same text goes by `send`
GIVEN W's process ended (`how: 'rested'`) and W wrote no reply WHEN the event lands THEN the text holds `its process ended.` and `Its last reply holds no text.`
GIVEN W's flow is `{ workflow: 'p:large', stage: 'planReady' }` WHEN a report is sent THEN its second line is `Its workflow is p:large at stage planReady.`; with no flow for W the text has no workflow line
GIVEN `send` rejects WHEN a report is sent THEN the log holds `stop report not sent to <M title>: <reason>` and nothing throws
GIVEN `sendIntoTurn` rejects WHEN a report is sent THEN `send` is not called, the log holds `stop report not sent to <M title>: <reason>`, and nothing throws
GIVEN a guard refusing session S WHEN `closeRefusal(S)` runs THEN it returns the reason and S's row stays

Tests:
- `stop-reports.test.ts`:
  - `lastReplyLines_PicksTheMainReply` (`it.each`) — catches a report that quotes a subagent or the wrong lines.
    Rows: no assistant entry → `[]`; main reply `'a\n\nb  \n'` → `['a', 'b']`; a subagent's assistant entry after
    the main reply → the main reply's lines; 8 non-empty lines `l1`…`l8` with blank lines between → `['l3', 'l4',
    'l5', 'l6', 'l7', 'l8']`; one line of 250 `x` → one line of 199 `x` and `…`.
  - `stopReportText_HowAndLines` (`it.each`) — catches a changed text the skill reads. Rows: `idle` with lines
    `['Done.', 'Tests pass.']`, worker `Docs audit`, row `row-w`, project `wigley-agents` → exactly
    `'Worker "Docs audit" (row row-w, project wigley-agents) finished its turn.\nIts last reply ends:\n> Done.\n> Tests pass.\nLoad auri:managing-workers first. Then nudge the worker with run_command chat.sendTo, arg { sessionId: "row-w", text }, or ask the user with your own form.'`;
    `rested` with no lines → `'Worker "Docs audit" (row row-w, project wigley-agents) its process ended.\nIts last reply holds no text.\nLoad auri:managing-workers first. Then nudge the worker with run_command chat.sendTo, arg { sessionId: "row-w", text }, or ask the user with your own form.'`.
  - `finished_SkipsOrSends` (`it.each`) over fakes of every dep (state `{ managers: { 'row-m': { answersForms:
    false } }, workers: { 'row-w': 'row-m' } }`, titles `row-m → 'Boss'`, `row-w → 'Docs audit'`) — catches a report
    sent while a form waits, or lost to a busy manager. Rows (event → sends, log): `row-x` idle → none, `[]`; `row-w`
    with `row-m` not running → none, `['stop report skipped: Boss is not running']`; held round under `row-w` →
    none, `['stop report skipped: Docs audit owns an open form']`; `closeRefusal('row-w')` non-null → none, the same
    line; running, `sendIntoTurn` true → `[['row-m', <text>, 'into']]`, `['stop report: Docs audit → Boss']`;
    running, `sendIntoTurn` false → `[['row-m', <text>, 'into'], ['row-m', <text>, 'send']]`; `send` rejects with
    `gone` → the line `stop report not sent to Boss: gone` after the `stop report:` line; `sendIntoTurn` rejects with
    `gone` → `[['row-m', <text>, 'into']]` (no `send` call), the line `stop report not sent to Boss: gone` after the
    `stop report:` line.
- `main/start.test.ts` (05's file) — `stopReport_TurnFinishedOfAWorker_SendsItsManager`: a state file with manager
  `m1` and worker `w1`, `chat.session` publishing `m1` running, `chat.entries` holding one main reply `Done.` for
  `w1`; emit `chat.turnFinished { sessionId: 'w1', how: 'idle' }` on the harness bus → the fake chat's
  `sendIntoTurn` got `m1` with a text that starts `Worker "` and holds `> Done.`. Catches the event not wired.
- `session-list.test.ts`, beside `keeps a row a close guard refuses, …` — `closeRefusal_AsksTheGuardsAndClosesNothing`
  (`it.each`): no guard → `null`; a guard allowing and one refusing `'refused'` → `'refused'`; after
  `closeRefusal`, the row is still in the rows and no `closed` was emitted. Catches a query that closes the row.

Self-test: none. The report goes to an agent, not to a key or the screen; task 12's live check covers it.
Done when: compiles (`npm run typecheck`), `npm run lint` passes, the tests above pass
Commit:    one commit for the group

## Proof

Commit 9e9c853a · proof: diff read via report and targeted tests: stop-reports.ts, closeRefusal, turnFinished wiring, reads.main forms+workflow; typecheck clean; managers, session-list and forms main tests pass (851) · concerns: titleOf returns an empty label rather than the row id; cutToCodePoints moved to src/shared (forms import lines changed); test rows m/w not m1/w1
