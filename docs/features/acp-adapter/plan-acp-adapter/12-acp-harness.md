# 12 — ACP plugin and harness, plain path

Status: not started
Type: Task
Rung: deep · the harness owns start, attach, interrupt, permissions and the process end of every ACP session, and a fault here loses a user's line or leaves a permission unanswered
Wave: 3 · Depends on: 01, 02, 05, 07, 08, 10, 11
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/acp/manifest.ts` (task 08 writes it bare; this task adds the `agents` setting, its text and the
  main part's needs)
- create `src/plugins/acp/main/start.ts`
- create `src/plugins/acp/main/acp-entries.ts`
- create `src/plugins/acp/main/acp-launch.ts`
- create `src/plugins/acp/main/acp-idle-rules.ts`
- create `src/plugins/acp/main/acp-harness.ts`
- modify `src/plugins/manifests.ts` (`realHarnessPluginIds`, about line 126, measured at plan time)
- modify `src/plugins/main.ts` (`acpMainPart` in `mainParts`, after `claudeCodeMainPart`, about line 59)
- modify `src/contracts/agent.ts` (the `AgentProcessEvents.sessionId` comment only, about line 440)
- modify `README.md` (§ Settings table row and bullet, about lines 178 and 222; § Built-in plugins row, about line
  245; § Requirements, about line 59)
- modify `AGENTS.md` (the "Any agent harness and model" bullet, about line 75: the adapter is no longer "planned, not
  built yet")
- test `src/plugins/acp/main/acp-entries.test.ts`
- test `src/plugins/acp/main/acp-launch.test.ts`
- test `src/plugins/acp/main/acp-idle-rules.test.ts`
- test `src/plugins/acp/main/acp-harness.test.ts`
- test `src/plugins/acp/main/start.test.ts`
- test `src/plugins/manifests.test.ts` (the `withoutRealHarnessPlugins` fake-run row, about line 99)

Bookkeeping: `CHANGELOG.md` under `## Unreleased` › `### Added`: "Sessions can run on any agent that speaks the
Agent Client Protocol (ACP): the new `acp.agents` setting lists them, with Auri built in; each entry shows as its own
agent in the Profile step."

Read first: `docs/features/acp-adapter/design.md` § The `acp` plugin, § A process and its session id, § Turns and the
session host, § Permissions, § Controls, § The app's tools in an ACP session; `src/plugins/claude-code/main/start.ts`
(whole file) and `claude-code-harness.ts` `startClaudeProcess` (about line 885), `prepareClaudeRun` (about line 965),
the attach (about line 1026) and `createClaudeCodeHarness` (about line 1453), the pattern this harness follows; task
02's Produces; task 10's Decisions › Interrupt grace and › Replay; task 11's Decisions › Program and environment and
› Controls store.

Consumes:
- `AcpAgentEntry`, `AURI_ENTRY`, `AcpDialectId` ← 08 (`src/plugins/acp/contract.ts`)
- the bare manifest ← 08 (`src/plugins/acp/manifest.ts`; this task uses its export by the name 08 gives it, written
  here as `acpManifest`, the `<id>Manifest` pattern of `claudeCodeManifest`)
- `createJsonRpcPeer(options: JsonRpcPeerOptions): JsonRpcPeer`, `JsonRpcPeer` (with `reserveRequestId(): string` and
  `request(method, params, id?)`), `IncomingRequest`, `requestNumber(id: unknown): number | null` ← 08
  (`wire/json-rpc.ts`)
- `createAcpClient(peer: JsonRpcPeer): AcpClient`, `AcpClient` (with `prompt(params, id?)`), `routeAgentRequest(peer,
  request, onPermission)`,
  `permissionResult(optionId: string | null): RequestPermissionResult`, `optionForDecision(options, allowed): string
  | null`, `initializeParams()`, `sessionNewParams({ cwd, mcpServers, systemPrompt, meta })`, `promptParams(sessionId,
  message, { instructions, meta })` ← 08 (`wire/acp-client.ts`)
- `ACP_METHOD`, `InitializeResult`, `McpServerStdio`, `RequestPermissionParams`, `Meta` ← 08 (`wire/acp-schema.ts`)
- `ACP_MODE_CONTROL_ID`, `acpControls(modes, configOptions): SessionControl[]` ← 08 (`main/acp-controls.ts`)
- `createAcpFoldState(seed: AcpFoldSeed): AcpFoldState`, `foldAcpLine(state, line): FoldStep<AcpFoldState>`,
  `advanceAcpFold(state, at)`, `nextAcpFoldDeadline(state)`, `foldAcpProcessClosed(state, at)`, `replayAcpLog(state,
  log, now): FoldEffect[]`, `historyEntries(lines, seed): ChatEntry[]`, `pushAcpNotice(state, text, tone, raw, at,
  effects)`, `Dialect`, `AcpFoldSeed`, `AcpFoldState` (with `lastStderr`), `ACP_INTERRUPT_GRACE_MS` ← 10
  (`main/acp-fold.ts`)
- `createAcpOutside(deps: AcpOutsideDeps): AcpOutside`, `AcpOutsideDeps` ← 11 (`main/acp-outside.ts`)
- `resolveAgentProgram(processes, entry): Promise<ProgramCandidate>`, `agentEnv(deps, entry, profileDir):
  Record<string, string>`, `AgentRunDeps` ← 11 (`main/agent-runs.ts`)
- `loadControlsStore(deps): Promise<ControlsStore>`, `ControlsStore` ← 11 (`main/controls-store.ts`)
- `createPendingPipe`, `createPipeForwarder`, `createHostedSession`, `HostedSession`, `HostedFold`, `PermissionAsk`,
  `attachHosted`, `AttachableSession`, `PreparedAttach`, `isReportedEffect`, `busyRefusal` ← 02
  (`src/shared/hosted-agent/`)
- `IdleRule.response: { requestKey: string; idKey: string; requests: readonly string[] } | null` ← 01
  (`src/contracts/session-host.ts`)
- `AGENT_HARNESS_ENV = 'WIGLEY_AGENT_HARNESS'` ← 05 (`src/shared/session-env.ts`)
- `ProcessRunner.findProgram(command: string): Promise<ProgramCandidate | null>` and
  `FakeProcesses.scriptFoundProgram(command, candidate)` ← 07 (reached through 11's `resolveAgentProgram`; the fake for
  tests)
- tree: `AgentHarness`, `AgentStart`, `AgentProcess`, `AgentProcessEvents`, `PermissionDecision`, `HarnessProfile`
  (`src/contracts/agent.ts`); `HostedSpawn`, `IdleRule`, `PipeLine` (`src/contracts/session-host.ts`);
  `SESSION_ROW_ENV`, `SESSION_IDENTITY_ENV` (`src/shared/session-env.ts`); `APP_ENDPOINT_ENV`
  (`src/shared/app-endpoint-dir.ts`); `agentPluginDir` (`src/shared/agent-plugin.ts`); `capPermission`,
  `PermissionRule` (`src/shared/permission-cap.ts`); `ConfigProblem` (`src/contracts/settings.ts`);
  `services.configProblems.set` (`src/contracts/plugin.ts`, about line 1263); `createFakeSessionHost`
  (`src/shared/fake-session-host.ts`); `FakeProcesses` (`src/shared/fake-processes.ts`); `fakeTimers`
  (`src/shared/fake-timers.test-support.ts`); `createProcessTable` (`src/session-host/process-table.ts`, about line
  392) and the pattern `src/session-host/claude-idle-rule-copy.test-support.ts` (the idle-rule test);
  `AgentHarnessInfo.profiles` and its comment (`src/contracts/agent.ts`, about line 572)

Produces:
- in `src/plugins/acp/manifest.ts`: setting `agents: AcpAgentEntry[]`, default `[AURI_ENTRY]`.
- in `src/plugins/acp/main/acp-entries.ts`:
  - `export interface AcpEntriesRead { entries: AcpAgentEntry[]; problems: string[] }`
  - `export function readAcpEntries(value: unknown): AcpEntriesRead`
- in `src/plugins/acp/main/acp-idle-rules.ts`:
  - `export const ACP_IDLE_RULE: IdleRule`
- in `src/plugins/acp/main/acp-launch.ts`:
  - `export const RELAY_SERVER_NAME = 'auri';`
  - `export const FORMS_DEADLINE_ENV = 'WIGLEY_FORMS_DEADLINE_SECONDS';`
  - `export const FORMS_DEADLINE_SECONDS = '300';`
  - `export function relayServer(agentPluginDir: string, paths: Paths, env: { rowId: string; endpointDir: string;
    harnessId: string }): McpServerStdio`
  - `export function acpLaunchEnv(base: Record<string, string>, entry: AcpAgentEntry, rowId: string): Record<string,
    string>`
  - `export function acpSpawn(spawn: { id: string; program: ProgramCandidate; entry: AcpAgentEntry; cwd: string; env:
    Record<string, string>; idleRule: IdleRule; stdin: readonly string[] }): HostedSpawn`
- in `src/plugins/acp/main/acp-harness.ts`:
  - `export interface AcpHarnessDeps { entry: AcpAgentEntry; dialect: AcpSessionDialect | null; env: Readonly<Record<string,
    string>>; log: Log; host: SessionHost; processes: Pick<ProcessRunner, 'spawn' | 'findProgram'>; files: Files;
    homeDir: string; paths: Paths; agentPluginDir: string; clock: Clock; timers: Timers; randomUuid: RandomUuid;
    tempFolders: readonly string[]; controlsStore: ControlsStore; infoChanged(): void }`
  - `export interface AcpSessionDialect { readonly dialect: Dialect; readonly idleRule: IdleRule; readonly
    toolUseIdKey: string; readonly midTurnSend: boolean }` — what task 13 passes for an entry whose `dialect` is
    `'auri'`; this task passes `null` for every entry. Task 13 adds the Auri branches inside `acp-harness.ts` itself
    (start, send, compact, prepareRun), each taken when `deps.dialect` is not null and `state.isDialectActive` is true
    where the step comes after `initialize`
  - `export const ACP_PERMISSION_CANCELLED: PermissionDecision` (`{ allowed: false, reason: 'cancelled' }`)
  - `export function createAcpHarness(deps: AcpHarnessDeps): AgentHarness`
- in `src/plugins/acp/main/start.ts`: `export const acpMainPart: MainPart<typeof acpManifest>`.
- in `src/plugins/manifests.ts`: `realHarnessPluginIds` = `[claudeCodeManifest.id, acpManifest.id]`.

Decisions:
- **Setting** (design § The `acp` plugin). `acp.agents` defaults to `[AURI_ENTRY]`: Auri is built in as the default
  value, which the user may edit, as `claude-code.profiles` defaults to `DEFAULT_PROFILES`. `settingInfo.agents`:
  "The agents a session can run on, beside Claude Code: each an id, a label, the command and its args, the variable
  that points it at a profile's folder (`profileEnv`), its profiles, and `dialect` (`auri` or null)." `dependsOn` is
  `{ main: [], page: [] }`; the manifest gains `main` as `claude-code`'s has it.
- **Entry check** (`readAcpEntries`). An entry is kept when: an object; `id` a non-empty string no earlier kept entry
  holds and not `claude` or `fake`; `label` and `command` non-empty strings; `args` an array of strings; `profileEnv`
  a non-empty string; `profiles` an array of `{ name: string, configDir: string }` with non-empty values; `dialect`
  `'auri'` or `null`. Every other entry is left out with one problem `acp.agents[<index>]: <what is wrong>` (the first
  failed rule, in the order above: `not an object`, `id must be a non-empty string`, `id "<id>" is used twice`, `id
  "<id>" is taken by another harness`, `label must be a non-empty string`, `command must be a non-empty string`, `args
  must be a list of strings`, `profileEnv must be a non-empty string`, `profiles must be a list of { name, configDir
  }`, `dialect must be "auri" or null`). A value that is not an array reads as no entries, one problem
  `acp.agents must be a list`. `start.ts` logs each problem and serves them with `services.configProblems.set`, each
  `{ file: 'config.json', message: <problem> }`; an empty list clears them. `profiles: []` is kept: the entry
  registers and lists no profile. Profile names are not checked here: the registry's slot entry leaves out a name
  an earlier registered harness holds, and the later of a name one harness lists twice (the `AgentHarnessInfo`
  comment, `src/contracts/agent.ts` about line 572), which keeps design.md's "unique across every harness".
- **Registration** (design: one harness per entry, a changed setting refreshes each). `start.ts` reads the entries,
  then for each calls `createAcpHarness` and `services.agentHarnesses.register`. On `api.onSettingsChanged`: an id
  still present whose entry is `isSameJson` gets `refresh()`; a changed entry is disposed and registered again with a
  new harness; a gone id is disposed; a new id is registered. Registration order follows the setting. A `register`
  that throws (a live id) is logged `acp: <id> is already registered by another harness` and the entry is skipped.
  The part's dispose disposes every registration, in reverse order. `controlsStore` is loaded once at part start with
  `loadControlsStore({ data: api.data, log: api.log })`, before the first registration. After each new registration
  (at part start, and for an entry a settings change adds or registers again), `start.ts` calls that harness's
  outside `probeControls(profile.configDir)` once per profile and does not await it: each call never rejects (11),
  so the part's start and a settings change never wait on an agent. A `refresh()` probes nothing. `infoChanged` is
  the registration's `refresh`.
- **Plugin lists.** `src/plugins/main.ts` puts `acpMainPart` right after `claudeCodeMainPart`, under the same comment
  (a harness registers before chat and usage start). `realHarnessPluginIds` gains `acpManifest.id`, so a fake run
  (self-test, drive on `fake`) leaves the plugin out; `manifests.test.ts`'s fake-run row then expects `claude-code`
  and `acp` both gone.
- **Info.** `label` = `entry.label`; `clearAliases` `[]` (design: Auri takes `/clear` itself; the app's `/clear`
  applies to every harness, task 04); `projectConfigFolder` from 11's outside; `profiles` = `entry.profiles`;
  capabilities: `interrupt: true`; `midTurnSend` = `dialect?.midTurnSend ?? false`; `resume` and `images` start
  false and become the last `initialize` result's `agentCapabilities.loadSession === true` and
  `promptCapabilities.image === true` that any start of this harness saw in this app run, calling `infoChanged()` when
  either changes (design: the harness reports `resume` from the `loadSession` capability; the harness has no
  `initialize` before its first start, and nothing in plan.md keeps capabilities across runs).
- **Outside a session.** `controls`, `configRoots`, `installedPlugins`, `listSessions`, `history`, `lastUsage`,
  `sessionName`, `configFolder`, `accountStatus`, `logIn`, `logOut`, `listProjects`, `planUsage` and `ask` are 11's
  `createAcpOutside` members, unchanged. Its deps: this harness's `processes`, `env` as `agentEnvironment`,
  `homeDir`, `paths`, `clock`, `entry`, `files`, `tempFolders`, `randomUuid`, `log`, `controlsStore`, and
  `historyEntries: (lines) => historyEntries(lines, seed)` with `seed = { harnessId: entry.id, dialect:
  deps.dialect?.dialect ?? null }`. 11's interim `logIn` stands; this task builds no terminal route.
- **toolUseIdOf.** Reads `meta[dialect.toolUseIdKey]` when it is a string; null for a plain entry (design: the key
  comes from the dialect).
- **startControls and capControls.** `startControls()` = the controls store's list for `entry.id` and 11's
  `configFolder(null)` (the entry's first profile's folder, expanded), each `value` set to null; `[]` when none is stored. `capControls(controls, cap)` =
  `capPermission(controls, cap, { controlId: ACP_MODE_CONTROL_ID, order, launchDefault })` where `order` is the stored
  mode control's choices in the agent's listed order, read as least to most permissive, and `launchDefault` is that
  control's stored value, else its first choice; with no stored mode control, `controls` is returned as a copy. ACP
  modes carry no rank, so the agent's own listing order is the one order there is; Auri lists `auto` only.
- **Launch** (design § A process and its session id, § The app's tools). `acpLaunchEnv(base, entry, rowId)` = `base`
  (11's `agentEnv(…, entry, profileDir)`, which sets or deletes `entry.profileEnv`) with `SESSION_ROW_ENV` = `rowId`
  and `AGENT_HARNESS_ENV` = `entry.id`. `acpSpawn` gives `{ id, command: program.command, args: [...program.args,
  ...entry.args], cwd, env, inheritEnv: true, unsetEnv: SESSION_IDENTITY_ENV, stdin, idleRule, droppedOutKeys: [] }`:
  the agent inherits the app's environment less a parent session's identity, as Claude's launch does, and nothing is
  dropped from the log, since the replay needs every line. `relayServer` = `{ name: 'auri', command: 'python3', args:
  [paths.join(agentPluginDir, 'scripts', 'relay', 'relay.py')], env: [{ name: SESSION_ROW_ENV, value: rowId }, {
  name: APP_ENDPOINT_ENV, value: endpointDir }, { name: FORMS_DEADLINE_ENV, value: '300' }, { name:
  AGENT_HARNESS_ENV, value: harnessId }] }`; `endpointDir` is `env[APP_ENDPOINT_ENV]`, and with none set the server
  is left out (`mcpServers: []`) and the start logs `acp: no app endpoint; the app's tools are off in this session`.
  The 300 s deadline is the value `agent-plugin/.claude-plugin/plugin.json` gives Claude.
- **Program.** Every start runs `resolveAgentProgram(processes, entry)` (11), which rejects with
  `agentNotFoundMessage(entry)`; `start` ends the process `ended({ code: null, error: <that message> })` (in a later
  microtask, the Claude pattern), and `prepareRun` rejects with it.
- **Idle rule** (design § Turns and the session host). `ACP_IDLE_RULE` = `{ key: 'method', value: '',
  busyStdoutValues: [], busyStdinValues: [], sideKey: null, messageIdKey: null, messageEnd: null, turnEndIdsKey: null,
  background: null, response: { requestKey: 'method', idKey: 'id', requests: [ACP_METHOD.sessionPrompt] } }`, task
  01's `ACP_RULE`: a `session/prompt` opens a turn and its response closes it. A dialect passes its own rule.
- **Session shell.** One `HostedSession` per process (02), with `label` = `entry.label`, `exitFailure(exit)` =
  `<label> exited with code <code>` (or `signal <signal>`), plus `: <state.lastStderr>` when it is not null (10 keeps
  the last `err` line's text; `HostedExit` has no stderr field), and
  `cancelled: ACP_PERMISSION_CANCELLED`. The fold is a `HostedFold` over 10: `line` = `foldAcpLine(state,
  line).effects`, `advance` = `advanceAcpFold`, `nextDeadline` = `nextAcpFoldDeadline`, `closed` =
  `foldAcpProcessClosed`; the fold has no own effect, so `runOwnEffect` is never called. Exit code 2 is the agent's
  fault exit (design § Turns: "an exit 2 ends it as failed"); `exitFailure` already reads every exit other than code 0
  as failed, so an exit 2 ends with the error above and no own branch.
- **Wire.** A `createJsonRpcPeer({ write: session.writeLine, firstRequestNumber, onRequest, onNotification })` and
  `createAcpClient(peer)` per process. Each live `out` line goes to the fold through the session's pipe events and also
  to `peer.receive(text)`; a `receive` outcome of `unmatched` or `invalid` is left to the fold, which makes it a raw
  entry. `onRequest` runs `routeAgentRequest(peer, request, onPermission)`. `onNotification` does nothing: the fold
  reads every notification from the line. `firstRequestNumber` is 1 on a start, and one past the highest
  `requestNumber` among the log's `in` lines on an attach (08).
- **Live start, plain agent** (design: a plain agent mints its own id; every emission held until the `session/new`
  response). The spawn's `stdin` is `[]`, as in Claude's live start (`claude-code-harness.ts` about line 935): right
  after the spawn, `client.initialize()` writes `initialize` (`a1`) through the pending pipe, so the peer numbers
  every request the process gets. On the `initialize` result: the capabilities feed Info, then `session/new` (`a2`)
  goes out with `cwd: projectDir`, `mcpServers: [relayServer(…)]`, `systemPrompt: instructions` when
  `agentCapabilities.sessionCapabilities.systemPrompt` is non-null and `instructions` is non-empty, else null, and
  `meta: null`; or, for `request.resume`, `session/load` when `loadSession` is true, its params `{ ...sessionNewParams({
  cwd, mcpServers, systemPrompt, meta: null }), sessionId }` with `systemPrompt` by the same rule. On
  the `session/new` result: `session.open(result.sessionId, state.controls)`, then the effects held since the spawn run
  in order, then the start's controls (below). Effects folded before `open` are held in a list, not run, so
  `sessionId` is the first event. An `initialize` or `session/new` error kills the process before any `open`, with
  the agent's id unknown: the process ends `ended({ code, error: '<label> could not start a session: <message>' })`
  with no `sessionId`, the same as a start that never spawned. A resume whose agent lacks `loadSession` ends the same
  way with `<label> cannot resume a session: it does not offer session/load`. A resume calls `open(request.sessionId,
  …)` at once, since the id is known.
- **Instructions without `systemPrompt`** (design: "a text block before the first prompt's text"): when the agent
  does not advertise `sessionCapabilities.systemPrompt`, the first `session/prompt` of each session passes
  `instructions` to `promptParams`, which marks the block with `APP_INSTRUCTIONS_META_KEY` (08) so the fold leaves it
  out of the user entry (10). Later prompts of that session pass null. A session starts at the start's `session/new`
  and at each in-process `/clear`'s `session/new` (below), so the fresh session after a `/clear` gets the block
  again. A `session/load` does not start one: the loaded history already holds the block its first prompt carried.
- **Start controls.** After `open`, for each `request.controls` entry whose value differs from `state.controls`':
  `ACP_MODE_CONTROL_ID` through `client.setMode`, any other id through `client.setConfigOption`. A refusal is only
  logged (the fold's `<method> refused: <message>`; design § Controls). `request.permissions === 'auto'` on a plain
  agent sends `setMode(sessionId, 'auto')` when the reported modes list an `auto` mode, and logs `acp: <label> has no
  auto mode; the session starts in <current mode>` otherwise; a mode named in `request.controls` wins over it. Each
  `controls` effect a running process reports is also `controlsStore.record(entry.id, configFolder(profileDir), controls)` (11's `configFolder`).
- **send.** `requireRunning()`. The returned id is `user-<peer.nextRequestId()>`, the id the fold gives the prompt's
  user entry (10), read before the request is made. The prompt is `promptParams(state.sessionId, message, {
  instructions: <first prompt only, see above>, meta: null })` through `client.prompt`; its response is read by the
  fold. A plain agent ignores `options.now` (chat never passes it, `midTurnSend` false). A `send` before the plain
  agent's `session/new` result is held: the call takes `peer.reserveRequestId()` (08) and returns `user-<that id>`.
  Once the `session/new` result is handled and the start controls are written (below), each held prompt goes out in
  call order through `client.prompt(params, <its reserved id>)`. The ids then reach the wire out of numeric order
  (a held prompt `a2` after `session/new` `a3`); the agent and the fold match by id, so neither reads the order.
- **In-process `/clear`** (design § The `acp` plugin: "for an agent that has no clear of its own, the adapter makes
  `/clear` start a new `session/new` in the same process"). A plain agent's `send` whose text, trimmed, is exactly
  `/clear` and whose message holds no image writes no prompt: it sends `session/new` as the start did (no
  instructions in a text block; `systemPrompt` as the start); the fold sets `state.sessionId` from the result (10).
  **Id report rule:** after every line the harness folds once the session is open, when `state.sessionId` is not null
  and differs from the id last reported, the harness emits `events.sessionId(state.sessionId)` through `session.emit`
  and remembers it; task 13's `_auri/session_started` reaches the row the same way. The returned id still names an entry: a `user-<request id>` entry
  is not made for it, so `send` emits `messageDropped(id, message)` after it returns. Chat's own `/clear` restarts the
  process before any text reaches `send` (agent-chat design § Clear), so this path runs only for a `/clear` that
  reaches the adapter by another route (a scheduled or manager-sent line). This is a second `sessionId` call in
  one start, which the contract comment forbids ("Each `start` calls it once"); chat's handler (`chat-sessions.ts`,
  about line 1811) already adopts every call, and the design reports the new id as the session's id (design § A
  process and its session id). Decided: this task rewrites the comment in `src/contracts/agent.ts`: "Each `start`
  calls it once, before every other event …; a harness whose agent moves the conversation to a new id inside the
  process (an ACP `/clear`) calls it again with the new id, and the caller adopts it."
- **interrupt** (design § Turns: `session/cancel`; a second interrupt within the grace ends the process).
  `requireRunning()`. When `state.graceDeadline` is not null, `session.lifecycle.kill()`. Else `client.cancel(state.
  sessionId)` (the fold starts the grace from the `in` line, 10), `session.syncGraceTimer()`, and
  `session.permissions.cancelAll(true)`: each open permission is answered `{ outcome: 'cancelled' }` (design: a request
  still open at cancel is answered cancelled). With no prompt open, the cancel still goes (it stops subagents, per the
  contract) and no grace starts. Before the plain agent's `session/new` result (`state.sessionId` null), `interrupt`
  writes nothing: it drops every held send, each with `messageDropped(id, message)`, and the start goes on.
- **Permissions** (design § Permissions). `onPermission(id, params)` calls `session.permissions.ask({ toolName:
  params.toolCall.name ?? params.toolCall.title ?? 'tool', input: params.toolCall.rawInput ?? null, raw: [<the line's
  message>] }, reply)`. `reply(decision)` writes `peer.respond(id, permissionResult(…))`: `decision ===
  ACP_PERMISSION_CANCELLED` (identity) gives `permissionResult(null)`; else `optionForDecision(params.options,
  decision.allowed)`, and null from it (no fitting option) answers `permissionResult(null)` with a log line `acp:
  <label> offered no <allow|reject> option for <toolCallId>`. A `decision.reason` goes nowhere: ACP v1 names no `_meta`
  key for it, and design § Permissions sends it only "where the agent reads one". The process end cancels every wait
  through 02's shell.
- **compact.** A plain agent has no compaction request. `compact()` throws `busyRefusal('compact')` while
  `state.activity` is not `idle` (the contract), else emits `agentEvent` `compactionStarted { trigger: 'app' }` then
  `compactionEnded { trigger: 'app', outcome: 'failed', beforeTokens: null, durationMs: 0 }` and a notice entry `<label>
  cannot compact a session` (tone `info`), made with 10's `pushAcpNotice` so its id `notice-<n>` comes from the
  fold's count, through `session.emit`, so every
  returning `compact()` is followed by the pair. A dialect replaces this (13).
- **setControl.** `requireRunning()`; throws for an id or value `state.controls` does not declare (the contract);
  else `setMode` or `setConfigOption` as in Start controls.
- **end, kill, detach, answerPermission** are the session's `lifecycle` members (02).
- **Attach** (design § Permissions: an open request is asked again on attach, from the log). `attachHosted` with
  `prepare()` creating the fold state, `replay(log)` = `replayAcpLog(state, log, clock.now())` filtered by
  `isReportedEffect`, `createSession(process)` building the shell, peer (firstRequestNumber as in Wire) and client over
  `process`. `beforeLive` reports `events.sessionId(state.sessionId)` once more when the replay's `state.sessionId` is
  not null and differs from `request.sessionId` (a `/clear` or a plain agent's own id while detached; allowed by the
  contract comment this task rewrites under In-process `/clear`). `afterLive` asks each `state.openPermissions` entry again through
  `onPermission(id, params)`, in its `at` order; the first answer wins (an answer for a request the agent already
  settled is answered and ignored by the agent). The capabilities in the replayed `initialize` result feed Info.
  When the replay leaves `state.sessionId` null (a plain process detached between its spawn and the `session/new`
  result), nobody can finish its start: the attach kills the process and ends it `ended({ code: null, error:
  '<label> lost its start while the app was away' })`, with no `sessionId`.
- **prepareRun** (design: "`prepareRun` rejects: a scheduled run needs an agent that takes the client's id"). For an
  entry with no dialect it rejects `<label> cannot run scheduled tasks: it picks its own session id, and a scheduled
  run needs an agent that takes the app's` without looking up the program. Task 13 adds the Auri path.

GIVEN `acp.agents` holds the Auri entry and an entry `{ id: 'gem', label: 'Gemini', command: 'gemini', args:
['--acp'], profileEnv: 'GEMINI_HOME', profiles: [{ name: 'gem', configDir: '~/.gemini' }], dialect: null }` WHEN the
part starts THEN `services.agentHarnesses.list()` names `auri` then `gem`, each with its label and profiles.
GIVEN the `gem` harness and a fake agent that answers `initialize` then `session/new` with `sessionId: 's-9'` WHEN
`start` runs THEN `sessionId('s-9')` is the first event and no event comes before the `session/new` result.
GIVEN that session with a prompt open WHEN the agent asks `session/request_permission` and the user allows THEN stdin
gets `{ outcome: { outcome: 'selected', optionId: <the allow_once option> } }` for the request's id.
GIVEN a running turn WHEN `interrupt()` runs twice within 5 s and the agent never answers THEN the first writes
`session/cancel` and the second kills the process.
GIVEN a process detached with a permission open WHEN `attach` runs THEN the permission is raised again after the
replay.

Tests:
- `acp-entries.test.ts`:
  - `readAcpEntries_ByValue_KeepsValidEntriesAndNamesEachProblem: $label` — `it.each`, cases (`gem` as above):

    | label | value | entries (ids) | problems |
    |---|---|---|---|
    | the default | `[AURI_ENTRY]` | `['auri']` | `[]` |
    | two valid | `[AURI_ENTRY, gem]` | `['auri', 'gem']` | `[]` |
    | not a list | `{}` | `[]` | `['acp.agents must be a list']` |
    | a string entry | `['x']` | `[]` | `['acp.agents[0]: not an object']` |
    | empty id | `[{ ...gem, id: '' }]` | `[]` | `['acp.agents[0]: id must be a non-empty string']` |
    | repeated id | `[gem, gem]` | `['gem']` | `['acp.agents[1]: id "gem" is used twice']` |
    | claude's id | `[{ ...gem, id: 'claude' }]` | `[]` | `['acp.agents[0]: id "claude" is taken by another harness']` |
    | args not strings | `[{ ...gem, args: [1] }]` | `[]` | `['acp.agents[0]: args must be a list of strings']` |
    | bad profile | `[{ ...gem, profiles: [{ name: 'gem' }] }]` | `[]` | `['acp.agents[0]: profiles must be a list of { name, configDir }']` |
    | unknown dialect | `[{ ...gem, dialect: 'zed' }]` | `[]` | `['acp.agents[0]: dialect must be "auri" or null']` |
    | dialect missing | `[{ ...gem, dialect: undefined }]` | `[]` | `['acp.agents[0]: dialect must be "auri" or null']` |
    | the fake's id | `[{ ...gem, id: 'fake' }]` | `[]` | `['acp.agents[0]: id "fake" is taken by another harness']` |
    | empty label | `[{ ...gem, label: '' }]` | `[]` | `['acp.agents[0]: label must be a non-empty string']` |
    | command not a string | `[{ ...gem, command: 3 }]` | `[]` | `['acp.agents[0]: command must be a non-empty string']` |
    | empty profileEnv | `[{ ...gem, profileEnv: '' }]` | `[]` | `['acp.agents[0]: profileEnv must be a non-empty string']` |
    | no profiles | `[{ ...gem, profiles: [] }]` | `['gem']` | `[]` |
    | two failures | `[{ ...gem, label: '', command: '' }]` | `[]` | `['acp.agents[0]: label must be a non-empty string']` (the first rule only) |
- `acp-idle-rules.test.ts` (the pattern of `src/session-host/claude-idle-rule-copy.test-support.ts`: the exported
  rule through `createProcessTable`, never a copy):
  - `ACP_IDLE_RULE_ByLines_ReadsBusy: $label` — `it.each`: `in` `session/prompt` `a3` → busy; then `out` result `a3`
    → idle; `out` `session/request_permission` id `a3` (a `method`) after the prompt → still busy; `out` result `a9`
    for no open prompt → idle stays idle; `in` `session/cancel` alone → idle.
- `acp-launch.test.ts`:
  - `acpLaunchEnv_SetsRowAndHarnessOverTheBase` — base `{ PATH: '/bin', GEMINI_HOME: '/h/.gemini' }`, row `r-1` →
    `{ PATH: '/bin', GEMINI_HOME: '/h/.gemini', WIGLEY_SESSION_ROW: 'r-1', WIGLEY_AGENT_HARNESS: 'gem' }`.
  - `acpSpawn_JoinsProgramAndEntryArgs` — program `{ command: '/usr/bin/gemini', args: ['--x'] }`, `gem` → `command
    '/usr/bin/gemini'`, `args ['--x', '--acp']`, `inheritEnv: true`, `unsetEnv` equal to `SESSION_IDENTITY_ENV`,
    `droppedOutKeys: []`, `idleRule` the one passed.
  - `relayServer_NamesTheRelayAndItsEnv` — plugin dir `/app/agent-plugin`, row `r-1`, endpoint `/e`, harness `gem` →
    `{ name: 'auri', command: 'python3', args: ['/app/agent-plugin/scripts/relay/relay.py'], env: [{ name:
    'WIGLEY_SESSION_ROW', value: 'r-1' }, { name: 'WIGLEY_AI_GUI_ENDPOINT_DIR', value: '/e' }, { name:
    'WIGLEY_FORMS_DEADLINE_SECONDS', value: '300' }, { name: 'WIGLEY_AGENT_HARNESS', value: 'gem' }] }`.
- `acp-harness.test.ts` (the `gem` entry; `createFakeSessionHost(clock)`; `FakeProcesses` with
  `scriptFoundProgram('gemini', { command: '/usr/bin/gemini', args: [] })`; `fakeTimers()`; lines written with
  `host.output(id, 'out', json)`; a recorder of `AgentProcessEvents` in call order):
  - `start_PlainAgent_HoldsEveryEventUntilSessionNewAnswers` — the spawn's `stdin` is `[]`; the pipe gets
    `initialize` `a1` at once; after `initialize`'s result, `session/new` `a2`, events empty; after
    `{"jsonrpc":"2.0","id":"a2","result":{"sessionId":"s-9"}}`, the first event is `sessionId('s-9')`.
  - `start_HandshakeError_EndsBeforeAnySessionId: $label` — `it.each`: `initialize` answered error -32603 `boom` →
    process killed, `ended({ code: null, error: 'Gemini could not start a session: boom' })`, no `sessionId`;
    `session/new` answered -32000 `Authentication required` → `ended` error `Gemini could not start a session:
    Authentication required`, no `sessionId`.
  - `start_ResumeWithLoadSession_LoadsAndOpensAtOnce` — `resume: true`, `sessionId: 's-1'`, `loadSession: true`,
    `systemPrompt: {}` advertised → `sessionId('s-1')` before the `initialize` result; then `session/load` `a2` with
    `{ cwd, mcpServers, systemPrompt, sessionId: 's-1' }`; the replayed updates show as history entries.
  - `start_Controls_SetAfterOpen: $label` — `it.each`, the `session/new` result reporting the mode `ask` (modes `ask`,
    `plan`, `auto`) and a model option `m1` (choices `m1`, `m2`): `controls: { model: 'm2' }` →
    `session/set_config_option` `{ configId: 'model', value: 'm2' }` after `sessionId`; `controls: {
    [ACP_MODE_CONTROL_ID]: 'auto' }` → `session/set_mode { modeId: 'auto' }`; `permissions: 'auto'` → `session/set_mode
    auto`; `permissions: 'auto'` and the mode `plan` in `controls` → `session/set_mode plan` only; `permissions:
    'auto'` with modes `ask` and `plan` only → no `set_mode`, one log line `acp: Gemini has no auto mode; the session
    starts in ask`; `controls: { model: 'm1' }` (the reported value) → nothing written; `set_config_option` answered
    -32602 → one log line, the session runs.
  - `start_Capabilities_FeedInfo` — an `initialize` result with `loadSession: true` and `promptCapabilities.image:
    true` → `info.capabilities.resume` and `images` true and `infoChanged` called once; a later start with the same
    result → no second call.
  - `send_BeforeSessionNew_ReturnsTheIdThePromptCarries` — `send('hi')` before `initialize` answers returns
    `user-a2`; `session/new` goes as `a3`; after its result, the prompt goes with id `a2` and the fold's user entry is
    `user-a2`; with a start control requested, the `set_config_option` line comes before the prompt.
  - `interrupt_BeforeSessionNew_DropsHeldSends` — `send('hi')` before the `session/new` result, then `interrupt()` →
    no `session/cancel` written, `messageDropped('user-a2', …)`; after the `session/new` result no prompt is written.
  - `send_ClearWithoutSystemPrompt_SendsTheInstructionsAgain` — no `systemPrompt` advertised; `send('/clear')`, then
    the result `s-10`, then `send('hi')` → that prompt's first block is the instructions with
    `APP_INSTRUCTIONS_META_KEY`.
  - `start_ByInitialize_PlacesInstructions: $label` — `it.each`: `systemPrompt: {}` advertised → `session/new` carries
    `systemPrompt` with the instructions `"be brief"` and the first prompt has one text block; not advertised →
    `session/new` has no `systemPrompt` and the first prompt's first block is `"be brief"` with
    `APP_INSTRUCTIONS_META_KEY` in its `_meta`, the second prompt has none.
  - `start_CommandNotFound_EndsNamingTheEntry` — no scripted program → `ended({ code: null, error:
    agentNotFoundMessage(gem) })`, no `sessionId`, no spawn.
  - `start_ResumeWithoutLoadSession_EndsWithTheReason` — `resume: true`, `sessionId: 's-1'`, `loadSession` false →
    `ended` error `Gemini cannot resume a session: it does not offer session/load`.
  - `send_ReturnsTheIdOfThePromptsUserEntry` — after start, `send({ text: 'hi', images: [] })` returns `user-a3`, and
    the fold's user entry has id `user-a3`.
  - `send_Clear_SendsSessionNewAndReportsTheNewId` — `send('/clear')` writes `session/new` (`a3`), no
    `session/prompt`; after its result `s-10`, `sessionId('s-10')` is emitted and `messageDropped('user-a3', …)` came.
  - `interrupt_ByGrace_CancelsThenKills: $label` — `it.each`: one interrupt → stdin `session/cancel` with
    `sessionId: 's-9'`, process running; a second within 4999 ms → the process killed; a second at 5000 ms after the
    first (grace ended by the fold) → another `session/cancel`, not a kill.
  - `permission_ByDecision_AnswersOnThePipe: $label` — `it.each` with options `[{ optionId: 'y', kind: 'allow_once'
    }, { optionId: 'n', kind: 'reject_once' }]`, request id `1`: allow → `{"jsonrpc":"2.0","id":1,"result":
    {"outcome":{"outcome":"selected","optionId":"y"}}}`; deny → `optionId: "n"`; `interrupt()` while open →
    `{"outcome":{"outcome":"cancelled"}}`; process closed while open → the permission's answered entry before
    `ended`.
  - `attach_OpenPermissionInLog_AsksItAgainAfterReplay` — `host.addRunning` with a log holding `initialize`,
    `session/new` (`s-9`), a prompt `a3` and an `out` `session/request_permission` id `1` with no answer → events
    `sessionId('s-9')` first, then the replay, then `permission` for that request; allowing writes the answer for id
    `1`; a later `send` returns `user-a4`.
  - `compact_PlainAgent_EmitsAFailedPair` — idle → `compactionStarted` then `compactionEnded { outcome: 'failed' }`
    and the notice `Gemini cannot compact a session`; while a prompt is open → throws a text starting
    `BUSY_REFUSAL_START`.
  - `attach_BeforeSessionNew_EndsTheProcess` — `host.addRunning` with a log holding only `initialize` and its result →
    the process killed, `ended({ code: null, error: 'Gemini lost its start while the app was away' })`, no
    `sessionId`.
  - `setControl_Undeclared_Throws: $label` — `it.each`: an id the session's controls do not declare → throws; a value
    the control does not list → throws; a declared mode value → `session/set_mode` written.
  - `startAndCapControls_ByStore: $label` — `it.each`: no stored controls → `startControls()` `[]` and `capControls`
    returns a copy; stored mode control (choices `ask`, `auto`, value `ask`) and a model → `startControls()` both with
    `value: null`; `capControls` with cap `ask` keeps a mode of `auto` at `ask`.
  - `toolUseIdOf_PlainEntry_IsNull` — `toolUseIdOf({ 'auri/toolCallId': 'x' })` → null for `gem`.
  - `prepareRun_PlainAgent_RejectsNamingTheAgent` — rejects `Gemini cannot run scheduled tasks: it picks its own
    session id, and a scheduled run needs an agent that takes the app's`.
  - `exit_Code2_EndsFailed` — the process closes with code 2 and stderr `boom` → `ended({ code: 2, error: 'Gemini
    exited with code 2: boom' })`.
- `start.test.ts` (a fake `MainApi` with a recording `agentHarnesses` registry and `configProblems`; `FakeProcesses`
  with no scripted program, so each probe logs and ends):
  - `start_Entries_RegistersEachInSettingOrder` — the GIVEN below: `auri` then `gem`, each with its label and
    profiles; the controls store loaded before the first `register`; `probeControls` called once per profile and not
    awaited (the part's start resolves before a probe ends).
  - `settingsChanged_ByEntry_RefreshesReregistersOrDisposes: $label` — `it.each`: the same entry → `refresh()`, no new
    registration, no probe; a changed `label` → the old registration disposed, a new one registered and probed; an
    entry gone → disposed; a new id → registered and probed.
  - `register_Throws_LogsAndSkipsTheEntry` — a registry whose `register` throws for `gem` → log `acp: gem is already
    registered by another harness`, `auri` still registered.
  - `configProblems_ByValue_SetsAndClears` — a bad entry → `configProblems.set` with one `{ file: 'config.json',
    message }`; a fixed setting → `set([])`.
  - `dispose_DisposesInReverseOrder` — `gem`'s registration disposed before `auri`'s.
- `manifests.test.ts` `withoutRealHarnessPlugins_given a fake run` expects every id but `claude-code` and `acp`.
- `scripts/readme-coverage.test.mts` (unchanged) passes with the README rows.

Deferred to 16: none of its own; the drive and live checks of ACP sessions are task 14's and task 16's.

Done when: `npm run typecheck`, `npm run lint` (check-layers now finds `src/plugins/acp/manifest.ts` with a `main`) and
`npm test` pass; the test gate runs the five `acp` test files, `manifests.test.ts` and `readme-coverage.test.mts`.

Commit: one commit for the group: "acp: the plugin's agents setting and one harness per entry on the plain ACP path".

## Proof
