# 02 — Shared hosted-agent parts

Status: not started
Type: Task
Rung: deep · moves the end, kill, detach and close order and the attach sequence of a live session out of the Claude adapter into generic parts the ACP adapter builds on (lifecycle and async order)
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/shared/hosted-agent/pending-pipe.ts` (moved from `src/plugins/claude-code/main/pending-pipe.ts`, which is deleted)
- test `src/shared/hosted-agent/pending-pipe.test.ts` (moved from `src/plugins/claude-code/main/pending-pipe.test.ts`, which is deleted)
- create `src/shared/hosted-agent/pipe-forwarder.ts`
- create `src/shared/hosted-agent/pipe-fold.ts`
- test `src/shared/hosted-agent/pipe-fold.test.ts`
- create `src/shared/hosted-agent/hosted-session.ts`
- create `src/shared/hosted-agent/attach-hosted.ts`
- create `src/shared/hosted-agent/busy-refusal.ts`
- test `src/shared/hosted-agent/busy-refusal.test.ts`
- modify `src/plugins/claude-code/main/claude-code-harness.ts`
- modify `src/plugins/claude-code/main/session-fold.ts`
- test `src/plugins/claude-code/main/session-fold.test.ts` (type imports only)
- modify `src/plugins/managers/main/manager-controls.ts`
- modify `scripts/check-layers.mts`

Consumes: `HostedProcess`, `HostedProcessEvents`, `HostedExit`, `PipeLine`, `SessionHost` (`src/contracts/session-host.ts`);
`AgentProcess`, `AgentProcessEvents`, `ChatEntry`, `AgentEvent`, `SessionControl`, `ProcessActivity`, `AgentCommand`,
`PlanRowUpdate`, `UserMessage`, `PermissionDecision` (`src/contracts/agent.ts`); `Clock` (`src/contracts/ambient.ts`);
`Disposable` (`src/contracts/disposable.ts`); `callEach` (`src/shared/call-each.ts`); `toolSummary`
(`src/shared/tool-summary.ts`) — all in the tree.

Produces (each export exactly as written; tasks 10, 12 and 13 import them by these names):

- `src/shared/hosted-agent/pending-pipe.ts` — moved unchanged:
  - `export interface PendingPipe { readonly pipe: HostedProcess; attach(real: HostedProcess): void; stoppedBy(): 'SIGTERM' | 'SIGKILL' | 'detach' | null; }`
  - `export function createPendingPipe(id: string): PendingPipe`
- `src/shared/hosted-agent/pipe-forwarder.ts` — `createPipeForwarder` moved from `claude-code-harness.ts` (about line
  847, measured at plan time), its return type named:
  - `export interface PipeForwarder { readonly events: HostedProcessEvents; takeQueuedLines(): PipeLine[]; goLive(target: HostedProcessEvents): void; }`
  - `export function createPipeForwarder(): PipeForwarder`
- `src/shared/hosted-agent/pipe-fold.ts`:
  - `export type ReportedEffect = | { kind: 'entry'; entry: ChatEntry } | { kind: 'agentEvent'; event: AgentEvent } | { kind: 'controls'; controls: SessionControl[] } | { kind: 'activity'; activity: ProcessActivity } | { kind: 'commands'; commands: AgentCommand[] } | { kind: 'planUsage'; update: PlanRowUpdate } | { kind: 'messageQueued'; entryId: string } | { kind: 'messageDropped'; entryId: string; message: UserMessage };`
  - `export type FoldEffect<OwnEffect extends { kind: string } = never> = ReportedEffect | { kind: 'log'; text: string } | OwnEffect;`
  - `export interface FoldStep<State, OwnEffect extends { kind: string } = never> { state: State; effects: FoldEffect<OwnEffect>[]; }`
  - `export function isReportedEffect(effect: { kind: string }): effect is ReportedEffect`
  - `export function reportEffect(events: AgentProcessEvents, effect: ReportedEffect): void`
  - `export function assembleReplay<OwnEffect extends { kind: string }>(folded: readonly FoldEffect<OwnEffect>[], startedAt: number, final: { controls: SessionControl[]; activity: ProcessActivity }): ReportedEffect[]`
- `src/shared/hosted-agent/hosted-session.ts`:
  - `export interface HostedFold<OwnEffect extends { kind: string }> { line(line: PipeLine): readonly FoldEffect<OwnEffect>[]; nextDeadline(): number | null; advance(at: number): readonly FoldEffect<OwnEffect>[]; closed(at: number): readonly FoldEffect<OwnEffect>[]; }`
  - `export interface PermissionAsk { toolName: string; input: unknown; raw: unknown[]; }`
  - `export interface PermissionWaits { ask(request: PermissionAsk, reply: (decision: PermissionDecision) => void): string | null; settle(id: string, decision: PermissionDecision, isShown: boolean): boolean; cancelAll(isShown: boolean): void; }`
  - `export interface HostedSessionParams<OwnEffect extends { kind: string }> { label: string; events: AgentProcessEvents; pipe: HostedProcess; clock: Clock; log(text: string): void; fold: HostedFold<OwnEffect>; runOwnEffect(effect: OwnEffect): void; exitFailure(exit: HostedExit): string; cancelled: PermissionDecision; }`
  - `export interface HostedSession<OwnEffect extends { kind: string }> { readonly lifecycle: Pick<AgentProcess, 'end' | 'kill' | 'detach' | 'answerPermission'>; readonly pipeEvents: HostedProcessEvents; readonly permissions: PermissionWaits; readonly isEndCalled: boolean; readonly hasClosed: boolean; readonly isDetached: boolean; emit(emission: () => void): void; open(sessionId: string, controls: readonly SessionControl[]): void; writeLine(text: string): void; run(effects: readonly FoldEffect<OwnEffect>[]): void; syncGraceTimer(): void; requireRunning(): void; keepUntilClosed(record: Disposable): void; }`
  - `export function createHostedSession<OwnEffect extends { kind: string }>(params: HostedSessionParams<OwnEffect>): HostedSession<OwnEffect>`
- `src/shared/hosted-agent/attach-hosted.ts`:
  - `export interface AttachableSession { readonly pipeEvents: HostedProcessEvents; syncGraceTimer(): void; answerOwed(): void; }`
  - `export interface PreparedAttach<Session extends AttachableSession> { replay(log: readonly PipeLine[]): readonly ReportedEffect[]; createSession(process: HostedProcess): Session; }`
  - `export interface HostedAttach<Session extends AttachableSession> { host: SessionHost; processId: string; sessionId: string; events: AgentProcessEvents; prepare(): Promise<PreparedAttach<Session>>; beforeLive(session: Session): void; afterLive(session: Session): void; givenUp(): void; }`
  - `export function attachHosted<Session extends AttachableSession>(attach: HostedAttach<Session>): Promise<Session | null>`
- `src/shared/hosted-agent/busy-refusal.ts`:
  - `export const BUSY_REFUSAL_START = 'The agent is working';`
  - `export function busyRefusal(what: string): string` — returns `` `${BUSY_REFUSAL_START}; ${what} when the turn ends` ``
- `src/plugins/claude-code/main/session-fold.ts` (Claude's side of the generic types):
  - `export type ClaudeOwnEffect = | { kind: 'requestContextUsage' } | { kind: 'requestAppliedSettings' } | { kind: 'refuseHostRequest'; requestId: string; subtype: string };`
  - `export type ClaudeFoldEffect = FoldEffect<ClaudeOwnEffect>;`
  - `export type ClaudeFoldStep = FoldStep<SessionFoldState, ClaudeOwnEffect>;`
  - `replayPipeLog` keeps its parameters and returns `ReportedEffect[]`.

Decisions:
- **No behaviour change.** Every move keeps the order of emissions, writes, timers and settles it has today; the
  existing claude-code tests are the proof and none of their assertions changes.
- **Effects.** A fold's effects are the shared `ReportedEffect` kinds (reported to `AgentProcessEvents` in an
  emission), `log` (logged at once, never emitted), and the harness's own kinds (`OwnEffect`, run at once by the
  harness). An own kind never reuses a reported kind or `log`. Claude's own kinds are `requestContextUsage`,
  `requestAppliedSettings` and `refuseHostRequest`, unchanged in shape, so `session-fold.ts`'s effects and its tests'
  expected values are the same objects as today. Inside `session-fold.ts` every `FoldEffect` / `FoldStep` use becomes
  `ClaudeFoldEffect` / `ClaudeFoldStep`, a rename the worker makes mechanically; `session-fold.test.ts` imports
  `ClaudeFoldEffect` in place of `FoldEffect`.
- **`reportEffect`** keeps its switch over the eight reported kinds and now takes a `ReportedEffect`; the four
  no-op arms for Claude's own kinds and `log` go, since the caller routes those before it. `isReportedEffect` tests the
  kind against the eight reported kinds.
- **`assembleReplay`** is the tail of `replayPipeLog` (from `const lastEntries` to its return, about lines 1520–1552,
  measured at plan time), unchanged in what it builds: `sessionStarted` at `startedAt` first; then, in fold order,
  every `agentEvent` and `messageDropped`, and each entry id once, at its first place, carrying its last version;
  then `controls` from `final.controls`; then the last `commands` effect, when the fold made one; then `activity` from
  `final.activity`. `planUsage`, `messageQueued`, `log` and own effects are left out. `replayPipeLog` keeps its head
  (saved replies, each line, the grace `now` passed) and returns
  `assembleReplay(folded, startedAt, { controls: reportedControls(state), activity: state.activity })`.
- **`createHostedSession`** is `createClaudeSession`'s shell (about lines 318–807, measured at plan time), with these
  parameters standing in for what was Claude's:
  - the fold: `HostedFold`, over a state the harness keeps (Claude: `foldPipeLine(state, line).effects`,
    `nextFoldDeadline(state)`, `advanceFold(state, at).effects`, and `closed` below). The shell never sees the
    harness's state or decoded line type.
  - the write format: the shell takes formatted lines. `writeLine(text)` folds `{ seq: 0, dir: 'in', at:
    clock.now(), text }`, writes `text` to the pipe, then runs the effects, as `writeMessage` does now. Claude's
    `writeMessage(message)` becomes `writeLine(JSON.stringify(message))`; the ACP adapter's JSON-RPC peer writes
    through `writeLine`.
  - the reply format: each `permissions.ask` carries its own `reply(decision)`, called once with the decision that
    settles the wait. Claude's reply resolves the `permission_prompt` call with `permissionReplyText(decision,
    call.input)`; an ACP reply writes the JSON-RPC response on stdin.
  - `cancelled`: the decision every settle that is no answer uses (Claude: `{ allowed: false, reason:
    CANCELLED_REASON }`).
  - `label` names the process in `requireRunning`'s errors: `` `${label} process has detached` `` and
    `` `${label} process has ended` `` (Claude: `Claude Code`).
  - `log(text)` takes `log` effects and the line `` `answerPermission for ${requestId} ignored: not waiting` ``
    (Claude: `(text) => deps.log('claude', text)`).
  - `exitFailure(exit)` gives the `ended` error of an exit that is neither code 0 nor after `end` or `kill`, used only
    when `exit.error` is null (Claude: `exitError(exit.code, exit.signal, state.lastStderr)`).
  - `runOwnEffect(effect)` runs an own effect synchronously, under the same guard as every effect (nothing runs once
    the process has closed or detached). Claude's runs today's three arms of `runEffect`, the `!isEndCalled &&
    !hasClosed` checks included, reading those flags from the session's getters.
- **The shell keeps**: `emit` (a microtask, dropped once detached); `run(effects)` (returns when closed or detached,
  else syncs the grace timer, then per effect: `log` → `params.log`, a reported kind → `emit(() =>
  reportEffect(...))`, else `runOwnEffect`); the grace timer on `fold.nextDeadline()` and its run of
  `fold.advance(deadline)`; `open(sessionId, controls)` emitting `sessionId`, `sessionStarted` at `clock.now()`, a
  copy of each control, and activity `idle`, in that order (Claude's `open` then writes `CLAUDE_OPENING_REQUESTS`
  itself); `END_GRACE_MS = 3000` and `end`'s endInput → SIGTERM → SIGKILL; `kill`; `detach`'s `callEach` order (pipe
  detach, timers, `cancelAll(false)`, the kept record) with the close waiters resolved in `finally`;
  `answerPermission`; `spawned` → `pid`; `keepUntilClosed` (Claude's `keepRoute`, renamed since the shell does not
  know what the record is); and the `closed` order: `run(fold.closed(clock.now()))`, `cancelAll(true)`,
  `sessionEnded`, `ended`, then mark closed (release the kept record, stop timers, resolve the close waiters in an
  emission).
- **`permissions`**: `ask` returns `null` and calls `reply(cancelled)` at once, emitting nothing, when the session has
  closed or detached; otherwise it mints `permission-<n>` (counted per session), builds the entry (`at:
  clock.now()`, `summary: toolSummary(toolName, input)`, `answer: null`, `raw` as given), emits
  `events.permission({ entry })` and returns the id. `settle` calls `reply` and emits the answered entry when
  `isShown`. Claude's `PermissionTarget.ask` keeps its abort handling around it: an already aborted signal resolves
  cancelled without asking; otherwise the abort listener settles the returned id with `cancelled`, shown, and `reply`
  removes the listener.
- **Claude's fold `closed`** (built in `createClaudeSession`, which keeps `heldByReplay` from the state at creation)
  returns, in order: activity `idle` when the state reads `working` (setting it `idle`), a `messageDropped` for each
  held message the replay left held, then `foldProcessClosed(state, at).effects`; it then clears
  `state.heldMessages` and sets `state.graceDeadline` to null, the two state writes `markClosed` makes today.
- **`createClaudeSession`** stays in `claude-code-harness.ts` and keeps its `ClaudeSession` return shape: it builds
  the hosted session, and adds `send`, `interrupt`, `setControl`, `compact` (to `lifecycle`'s members, making the
  `AgentProcess`), `answerOwed`, `readConfiguredPercent`, `foldSavedReplies` and the `PermissionTarget`. The
  "Interrupted again" notice goes out through the shell's `emit`.
- **`attachHosted`** is `attachClaudeProcess`'s skeleton (about lines 1030–1108, measured at plan time): make a pipe
  forwarder; `host.attach(processId, forwarder.events)`, calling `givenUp` and rethrowing when it rejects, calling
  `givenUp` and resolving null when it resolves null; then, inside one try: `prepare()`; `replay` over the log plus
  the queued lines past the log's last seq; `events.sessionId(sessionId)`; `createSession(attached.process)`; each
  replayed effect through `reportEffect`; `events.pid` when the process has one; `beforeLive`; `goLive`;
  `syncGraceTimer`; `answerOwed`; `afterLive`; resolve the session. A throw in the try detaches the attached process,
  calls `givenUp` and rethrows. Claude passes: `prepare` = create the fold state, load the definitions and saved
  replies together, return `{ replay: (log) => replayPipeLog(state, log, deps.clock.now(), savedReplies),
  createSession }`; `beforeLive` = `keepRoute(record)`; `afterLive` = `readConfiguredPercent()` then
  `settleTarget(session.permissions)`; `givenUp` = `giveUpRoute`. The null `sessionId` check, the route record and
  `ClaudeStart` stay in `attachClaudeProcess`, before the call.
- **Busy refusal**: `setControl`'s refusal becomes `busyRefusal(`change ${control.label}`)` and `compact`'s
  `busyRefusal('compact')`, the same text as today. `manager-controls.ts` drops `WORKING_REFUSAL_START` and imports
  `BUSY_REFUSAL_START`; its comment names the shared refusal rather than the claude-code harness.
- **Layers** (`scripts/check-layers.mts`): `CORE_LAYERS` gains `'src/shared/hosted-agent': { layers: ['src/contracts',
  'src/shared'], packages: [] }` with the comment "What every harness adapter over the session host shares; main-side
  only, no electron or node import." Only plugins that list it may import it: `PLUGIN_EXTRAS`' `'claude-code'` entry
  becomes `{ main: { layers: ['src/shared/hosted-agent'], packages: ['node:'] } }`, and `managers` gains `main: {
  layers: ['src/shared/hosted-agent'] }` beside its `sublayers`. The `acp` plugin's entry is the ACP tasks' to add.
- **Bookkeeping**: no `CHANGELOG.md` line; the move changes nothing a user sees (`AGENTS.md` § README, changelog and
  boundary: one line per user-visible change), and the branch's other tasks add the lines `lint:changelog` reads.
- Comments move with their code; `claude-code-harness.ts`'s remaining comments name the shared modules where they
  described the moved behaviour. `AGENTS.md`'s `hosted-agent/` tree entry is already written.

GIVEN the Claude adapter rewired onto the shared parts WHEN the claude-code tests run THEN every one passes with no
assertion changed. GIVEN a folded effect list with an entry folded twice, a `planUsage`, a `messageQueued`, a `log`
and an own effect WHEN `assembleReplay` runs THEN the result starts with `sessionStarted`, holds the entry once at its
first place with its last version, and leaves the others out. GIVEN a manager tag applied while the agent works WHEN
`pickControl` refuses with `busyRefusal('change Effort')` THEN manager controls read the row as working.

Tests:
- `src/shared/hosted-agent/pending-pipe.test.ts` — moved with its three tests unchanged, its import pointing at
  `./pending-pipe`.
- `src/shared/hosted-agent/pipe-fold.test.ts`, `assembleReplay_FoldedEffects_SessionStartThenEntriesOnceThenControlsCommandsActivity: $label`
  (`it.each`). With notice entries `n(id, text)` = `{ kind: 'notice', id, at: 1, text, tone: 'info', raw: [] }`,
  `started` = `{ kind: 'agentEvent', event: { type: 'sessionStarted', at: 1000 } }`, an agent event `ev` =
  `{ type: 'sessionEnded', at: 5 }`, a dropped message `{ kind: 'messageDropped', entryId: 'user-2', message: { text:
  'b', images: [] } }`, `final` = `{ controls: [], activity: 'working' }` and `startedAt` 1000:

  | label | folded | expected |
  |---|---|---|
  | an entry folded twice, commands twice | entry `n('e1','a')`, agentEvent `ev`, planUsage, entry `n('e2','x')`, commands `[c1]`, entry `n('e1','ab')`, messageQueued `user-1`, the messageDropped, log `'x'`, commands `[c2]`, own `{ kind: 'ownThing' }` | `started`, entry `n('e1','ab')`, agentEvent `ev`, entry `n('e2','x')`, the messageDropped, controls `[]`, commands `[c2]`, activity `working` |
  | no commands | entry `n('e1','a')` | `started`, entry `n('e1','a')`, controls `[]`, activity `working` |

  `c1` and `c2` are two distinct `AgentCommand` values; the planUsage effect's `update` any valid `PlanRowUpdate`.
- `src/shared/hosted-agent/busy-refusal.test.ts`, `busyRefusal_What_JoinsTheStartAndTheTurnEnd: $what` (`it.each`):
  `change Effort` → `The agent is working; change Effort when the turn ends`; `compact` → `The agent is working;
  compact when the turn ends`.
- Unchanged and still green (the proof of the rewiring): every test in
  `src/plugins/claude-code/main/claude-code-harness.test.ts` (start, attach, end, kill, detach, permission and replay
  tests included), `src/plugins/claude-code/main/session-fold.test.ts` (the `replayPipeLog_…` tests cover the
  assembler through Claude's fold), and `src/plugins/managers/main/manager-controls.test.ts`.

Done when: `npm run typecheck` and `npm run lint` pass (`check-layers` accepts the new layer and rejects nothing);
`grep -rn "from './pending-pipe'\|function createPipeForwarder\|function reportEffect" src/plugins/claude-code` finds
nothing (the shared import path itself holds `pending-pipe`);
`grep -n "WORKING_REFUSAL_START" src/plugins/managers/main/manager-controls.ts` finds nothing; the test gate runs
`src/shared/hosted-agent/`, `src/plugins/claude-code/main/` and `src/plugins/managers/main/manager-controls.test.ts`.

Deferred to 16: a Claude session still starts, streams, answers a permission prompt, is detached by a relaunch and
re-attached with its history (expected: the harness tests pin each step; the live run checks the real host's order).

Commit: one commit for the group.

## Proof
