# 11 — Outside a session, and the controls store

Status: not started
Type: Task
Rung: deep · short-lived agent processes with kill timers that race their close, each call with its own capability gate and failure text, plus a persisted store with ordered writes (lifecycle and save data)
Wave: 2 · Depends on: 07, 08
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/acp/main/agent-runs.ts`
- create `src/plugins/acp/main/acp-outside.ts`
- create `src/plugins/acp/main/controls-store.ts`
- test `src/plugins/acp/main/agent-runs.test.ts`
- test `src/plugins/acp/main/acp-outside.test.ts`
- test `src/plugins/acp/main/controls-store.test.ts`

Bookkeeping: `CHANGELOG.md` under `## Unreleased` › `### Added`: "ACP agents answer outside a session: saved
sessions and their history, sign-in status, and Auri's one-shot ask."

Read first: `docs/features/acp-adapter/design.md` § The `acp` plugin, § Controls, § Outside a session; Auri's
`acp.md` (`~/Documents/ai/wigley-harness/docs/reference/acp.md`) § Outside a session and § Process;
`~/Documents/ai/wigley-harness/docs/reference/commands.md` § `--prompt` (the `PromptOutput` pieces and exit codes);
`src/contracts/agent.ts` `AgentHarness` (about lines 612–700, measured at plan time), `AccountStatus`, `LogInEvents`,
`LogInProcess`, `PastSession`, `ProjectFolder`, `HarnessConfigRoots`, `AgentAsk`; `src/contracts/processes.ts`
`spawn` and `SpawnOptions`; `src/plugins/claude-code/main/claude-ask.ts` (the temp-folder ask this task mirrors).

Consumes:
- `findProgram(command: string): Promise<ProgramCandidate | null>` on `ProcessRunner` in `src/contracts/processes.ts`
  ← 07
- `scriptFoundProgram(command: string, candidate: ProgramCandidate | null): void` on `FakeProcesses` in
  `src/shared/fake-processes.ts` ← 07 (tests)
- `AcpAgentEntry`, `AURI_ENTRY` ← 08 (`src/plugins/acp/contract.ts`)
- `createJsonRpcPeer`, `JsonRpcPeer`, `JsonRpcRequestError`, `IncomingRequest` ← 08 (`wire/json-rpc.ts`)
- `createAcpClient`, `AcpClient`, `routeAgentRequest`, `permissionResult` ← 08 (`wire/acp-client.ts`)
- `InitializeResult`, `AuthMethod`, `SessionInfo`, `SessionModeState`, `SessionConfigOption`, `Meta`, `ACP_ERROR`
  ← 08 (`wire/acp-schema.ts`)
- `acpControls` ← 08 (`acp-controls.ts`)
- tree: `AgentHarness`, `AccountStatus`, `LogInEvents`, `LogInProcess`, `PastSession`, `ProjectFolder`,
  `HarnessConfigRoots`, `InstalledPlugin`, `AgentAsk`, `ChatEntry`, `UsageAgentEvent`, `MAIN_AGENT_ID`,
  `SessionControl` (`src/contracts/agent.ts`); `PipeLine` (`src/contracts/session-host.ts`); `ProcessRunner`,
  `SpawnExit` (`src/contracts/processes.ts`); `ProgramCandidate` (`src/contracts/platform.ts`); `Files`
  (`src/contracts/files.ts`); `Paths` (`samePath`, `join`, `expandTilde`); `Clock`, `RandomUuid`
  (`src/contracts/ambient.ts`); `Log`, `PluginLog`; `isSameJson`, `isJsonObject` (`src/shared/json.ts`);
  `lastNonEmptyLine` (`src/shared/error-text.ts`); `FakeProcesses`, `FakeSpawn` (`src/shared/fake-processes.ts`).
- 10's `historyEntries` is not imported: 10 runs in the same wave. `AcpOutsideDeps.historyEntries` takes it, and 12
  passes `(lines) => historyEntries(lines, seed)`.

Produces:
- in `src/plugins/acp/main/agent-runs.ts`:
  - `export const OUTSIDE_TIMEOUT_MS = 15_000;`
  - `export const KILL_GRACE_MS = 2_000;`
  - `export interface AgentRunDeps { processes: Pick<ProcessRunner, 'spawn' | 'findProgram'>; agentEnvironment:
    Readonly<Record<string, string>>; homeDir: string; paths: Paths; clock: Clock }`
  - `export function agentNotFoundMessage(entry: AcpAgentEntry): string`
  - `export async function resolveAgentProgram(processes: Pick<ProcessRunner, 'findProgram'>, entry: AcpAgentEntry):
    Promise<ProgramCandidate>`
  - `export function agentEnv(deps: Pick<AgentRunDeps, 'agentEnvironment' | 'homeDir' | 'paths'>, entry:
    AcpAgentEntry, profileDir: string | null): Record<string, string>`
  - `export interface CommandRun { code: number | null; stdout: string; stderr: string }`
  - `export function runAgentCommand(deps: AgentRunDeps, entry: AcpAgentEntry, profileDir: string | null, args:
    readonly string[], options: { cwd: string; signal: AbortSignal | null; timeoutMs: number | null }):
    Promise<CommandRun>`
  - `export interface AcpConnection { client: AcpClient; initialized: InitializeResult; lines: readonly PipeLine[] }`
  - `export function withAcpConnection<T>(deps: AgentRunDeps, entry: AcpAgentEntry, profileDir: string | null, cwd:
    string, signal: AbortSignal | null, use: (connection: AcpConnection) => Promise<T>): Promise<T>`
- in `src/plugins/acp/main/controls-store.ts`:
  - `export const CONTROLS_FILE = 'controls.json';`
  - `export interface ControlsStore { controls(harnessId: string, configDir: string): SessionControl[];
    record(harnessId: string, configDir: string, controls: readonly SessionControl[]): void; flushed():
    Promise<void> }` — `configDir` is the profile's expanded config folder, `configFolder(profileDir)`
  - `export function loadControlsStore(deps: { data: Pick<Files, 'read' | 'write' | 'stat'>; log: PluginLog }):
    Promise<ControlsStore>`
- in `src/plugins/acp/main/acp-outside.ts`:
  - `export interface AcpOutsideDeps extends AgentRunDeps { entry: AcpAgentEntry; files: Pick<Files, 'makeFolder' |
    'write' | 'removeFolder' | 'stat'>; tempFolders: readonly string[]; randomUuid: RandomUuid; log: Log; controlsStore:
    ControlsStore; historyEntries(lines: readonly PipeLine[]): ChatEntry[] }`
  - `export type AcpOutside = Pick<AgentHarness, 'controls' | 'configRoots' | 'installedPlugins' | 'listSessions' |
    'history' | 'lastUsage' | 'sessionName' | 'configFolder' | 'accountStatus' | 'logIn' | 'logOut' | 'listProjects'
    | 'planUsage' | 'ask'> & { readonly projectConfigFolder: string; probeControls(profileDir: string | null):
    Promise<void> }`
  - `export function createAcpOutside(deps: AcpOutsideDeps): AcpOutside`
  - `export const ASK_FOLDER_PREFIX = 'auri-ask-';`, `export const ASK_INSTRUCTIONS_FILE_NAME = 'instructions.md';`,
    `export const ASK_SYSTEM_ARG_LIMIT = 8_000;`

Decisions:
- **Program and environment** (design § The `acp` plugin). `resolveAgentProgram` calls `findProgram(entry.command)`
  and rejects `<label>'s command "<command>" was not found on PATH (acp.agents entry "<id>")`
  (`agentNotFoundMessage`) on null. `agentEnv` copies `agentEnvironment`, then sets `entry.profileEnv` to
  `paths.expandTilde(profileDir, homeDir)` when `profileDir` is non-null, and deletes `entry.profileEnv` when it is
  null, so null runs on the agent's own default folder whatever the app's environment sets (the
  `configFolder` contract). Every run in this task spawns the found program, its leading args, then the run's own
  args; `entry.args` belong to the session launch (task 12) and are used here only by `withAcpConnection`.
- **`runAgentCommand`** spawns through `processes.spawn` with `agentEnv`, gathers stdout and stderr, ends stdin at
  once, and resolves `{ code, stdout, stderr }` on `closed` (`code` null when a signal ended it). A start error rejects
  `Could not run <label>: <startError.message>`. `timeoutMs` non-null: past it the process is killed (`SIGTERM`) and
  the run rejects `<label> did not finish within <timeoutMs / 1000> s`. `signal` aborted (at the call or later):
  killed (`SIGTERM`) and rejects `the ask was stopped`; a signal already aborted spawns nothing.
- **`withAcpConnection`** (every outside call that speaks ACP) spawns `entry.command`'s found program with its leading
  args and `entry.args`, in `cwd`, under `agentEnv`. One `createJsonRpcPeer({ write, firstRequestNumber: 1,
  onRequest, onNotification })` speaks over it: `write` sends the line plus `\n` and records it in `lines` as
  `{ seq, dir: 'in', at: clock.now(), text }`. stdout chunks are joined into lines: the text after the last `\n` of a
  chunk is carried to the next chunk, and a carried tail is taken as a last line when the process closes. Each line
  has a trailing `\r` dropped; an empty line is skipped; every other line is recorded as `dir: 'out'` and passed to
  `peer.receive`. `seq` counts from 1 over both. An agent request goes to `routeAgentRequest`, and a permission
  request is answered `permissionResult(null)` (cancelled): nobody is there to answer it.
  - **Order.** It calls `client.initialize()`, then `use`. The `OUTSIDE_TIMEOUT_MS` timer runs from the spawn until
    `use` settles, and is cleared then. Past it the call rejects `<label> did not answer within 15 s`, and the process
    gets `kill('SIGTERM')` at once.
  - **Stop.** `signal` aborted (at the call or later) rejects `the connection was stopped` and the process gets
    `kill('SIGTERM')` at once; a signal already aborted at the call spawns nothing. Only `logIn` passes a
    signal; every other call passes null.
  - **Early close.** A `closed` before `use` settles closes the peer with `<label> exited (<code or signal>): <last
    non-empty stderr line>` (just `<label> exited (<code or signal>)` with no stderr), which rejects every pending
    request with that text.
  - **Tail.** Every way out runs the same tail: `use` resolving, `initialize` rejecting (a version other than 1, an
    error answer, a malformed result), `use` rejecting, the timeout, the stop and the early close. The tail closes the
    peer, ends stdin, waits for `closed` up to `KILL_GRACE_MS`, then sends `kill('SIGKILL')`, and clears every timer.
    The result of `use` is returned, or the first rejection passed on, once the tail has ended.
- **Capability gates** (design: "Without them, each returns nothing"). `list` = `initialized.agentCapabilities
  ?.sessionCapabilities?.list` non-null; `load` = `initialized.agentCapabilities?.loadSession === true`; `logout` =
  `initialized.agentCapabilities?.auth?.logout` non-null.
- **The `initialize` cache** (design § Outside a session). `createAcpOutside` keeps one cached `initialize` result per
  config folder (`configFolder(profileDir)`, so `null`, `~/.auri` and `/home/u/.auri` share one) for the life of the
  outside, which lives as long as its harness registration. A miss runs `withAcpConnection(…, homeDir, null, (c) =>
  c.initialized)` once: the cache holds the in-flight promise, so calls that miss at the same time share that one
  spawn. A rejection is not cached: the entry is removed, and the next call spawns again. A changed `acp.agents`
  entry clears the cache, since task 12 disposes the old harness and registers a new one with a new outside; an
  unchanged entry's `refresh()` keeps it. The gated calls (`listSessions`, `listProjects`, `sessionName`, `history`,
  `lastUsage`, `logOut`) and `probeControls` read their gate from the cache first: a closed gate answers as below
  with no further spawn, and an open gate runs its own `withAcpConnection` for the work. A failed cache spawn fails
  the call the same way its own run would (logged `[]` for the listing calls, a rejection for the others).
- **Working folder** of the gated runs. `listSessions`, `sessionName`, `history` and `lastUsage` run in `projectDir`
  when `files.stat(projectDir)` finds it, else in `homeDir` (a process cannot start in a missing folder). Every other
  outside run, the cache spawn included, runs in `homeDir`, as stated with each call.
- **`listSessions(projectDir, profileDir)`**: without `list`, `[]`. Else pages `session/list { cwd: projectDir,
  cursor }` while `nextCursor` is a non-empty string, at most 50 pages; keeps the sessions whose `cwd`
  `paths.samePath`s `projectDir`, the first of a repeated `sessionId` only, each as `{ sessionId, title:
  titleOf(info.title), modified }`, `modified` = `Date.parse(updatedAt)` when that is a finite number, else 0;
  sorted newest `modified` first (stable). `titleOf` collapses each whitespace run to one space, trims, keeps a title
  of up to 80 characters as it is, cuts a longer one to its first 79 characters and `…` (the `PastSession`
  contract), and gives `Untitled session` for null, missing or empty. Any failure (program not found, a run
  error, a timeout, an error response) is logged as `log('acp', '<label>: listing sessions failed: <message>')` and
  answers `[]`: a list call that rejects would flood chat's project list for an agent not installed.
- **`listProjects(profileDir)`**: without `list`, `[]`. Else pages `session/list {}` (no `cwd`) the same way, groups
  sessions by `cwd` (paths that `samePath` each other are one group, under the first spelling seen), each group's
  `modified` its newest session's, newest first. The connection runs in `homeDir`. Failure: logged, `[]`.
- **`sessionName(sessionId, projectDir, profileDir)`**: without `list`, null. Else lists as `listSessions` does
  (without the title fallback, and not cut: the name is the agent's whole title, whitespace collapsed) and answers
  the matching session's title, or null when it has none; no matching session rejects `<label> has no saved session
  <sessionId> in <projectDir>`. The listing here does not swallow a failure: a program not found, a run error, a
  timeout or an error response rejects with its own message, so the user reads the real cause.
- **`history(sessionId, projectDir, profileDir, before)`**: `before` non-null answers `[]` without a run. Chat passes
  `before` only on attach, and a hosted ACP process's own log already holds the `session/load` replay that the
  attach replays, so every entry before it is already shown. Without `load`, `[]`. Else `session/load { sessionId,
  cwd: projectDir, mcpServers: [] }`, then `historyEntries(lines)` over every recorded line of the connection, from
  the `initialize` request through the `session/load` response: the `initialize` result turns on the entry's
  dialect in the fold (task 10 § History). A `-32002` error rejects `<label> has no saved session <sessionId> in
  <projectDir>`; any other failure rejects with its message.
- **`lastUsage(sessionId, projectDir, profileDir)`**: without `load`, null. Else the same `session/load`, then a scan of
  the recorded `out` lines: the last `session/update` whose `update.sessionUpdate` is `usage_update`, after the last
  `compaction_update` with `status: 'completed'` (the whole log when there is none). Found:
  `{ type: 'usage', agentId: MAIN_AGENT_ID, at: <that line's at>, contextTokens: used, contextWindow: null,
  autocompact: { configured: null, reported: null }, cacheExpiresAt: null, spendUsd: null }` (the contract keeps the
  window, limits and spend null). None: null. Failures reject as `history`'s do.
- **`configFolder(profileDir)`**: `profileDir` expanded (`paths.expandTilde`) when non-null; else the entry's first
  profile's `configDir` expanded; else `homeDir`. Auri's null is `~/.auri`, its built-in profile's folder.
  `configRoots(profileDir)` = `{ configDir: configFolder(profileDir), pluginCacheDirs: [], installedPluginsFile: null
  }`. `installedPlugins` resolves `[]`. `projectConfigFolder` is `.auri` for dialect `auri`, `''` for a plain entry
  (design: a plain ACP agent declares none).
- **`accountStatus(profileDir)`**, Auri: `runAgentCommand(['auth', 'status', '--json'], { cwd: homeDir, signal:
  null, timeoutMs: OUTSIDE_TIMEOUT_MS })` on every call, nothing cached (`method` can change between calls). Exit 0
  with a JSON object whose `signedIn` is a boolean answers `{ signedIn, account }`, `account` = `API key` for
  `method: 'api_key'`, `OAuth` for `o_auth`, null for anything else or when signed out. A rejection from
  `resolveAgentProgram` or `runAgentCommand` (not found, a start error, a timeout) passes on unchanged: it already
  names the agent. Another exit code, or stdout that is not such an object, rejects `Auri auth status failed: <last
  non-empty stderr line, else "exit <code>">`. Plain: `{ signedIn: true, account:
  null }` with no run (design: a plain ACP agent reports no account; signed out would block every start).
- **`logIn(profileDir, events)`** (plan.md § Decisions, Sign-in): `AgentHarness.logIn` gets only `LogInEvents`
  (`link`, `ended`), so the sign-in names the command for the user to run in any terminal. This task ships: Auri ends at once (a later microtask) with `{ status: null, error: 'Sign
  in from a terminal: <command line>' }`, the command line being `auri auth add anthropic`, prefixed `AURI_HOME=<dir>
  ` when `profileDir` is non-null. Plain: `withAcpConnection` in `homeDir`, then the first `authMethods` entry: a
  `terminal` method ends `{ status: null, error: 'Sign in from a terminal: <command> <args joined by spaces>' }`; an
  agent method (no `type`, or `agent`) calls `authenticate(id)` and ends `{ status: { signedIn: true, account: null
  }, error: null }`, or `{ status: null, error: <message> }` on a rejection; no methods ends `{ status: null, error:
  '<label> offers no sign-in' }`. The plain route holds an `AbortController` and passes its `signal` to
  `withAcpConnection`; `cancel` aborts it, which kills the run (`SIGTERM`), and ends `{ status: null, error: 'Sign-in
  cancelled' }`; `cancel` after `ended` does nothing. `sendCode` does nothing. `ended` fires once.
- **`logOut(profileDir)`**: Auri rejects `Auri has no sign-out: remove the credential with auri auth remove <id>`.
  Plain: the `logout` gate from the cache; open → `withAcpConnection` in `homeDir` calls `client.logout()`; closed →
  rejects `<label> offers no sign-out`.
- **`planUsage(profileDir)`** resolves `{ rows: [], extraUsage: null, at: clock.now() }` with no run, for every entry,
  and never rejects (design: no plan rows).
- **`ask(request)`**, Auri (design § Outside a session):
  - Line breaks (`\r\n`, `\n`, `\r`) in the prompt become one space each: `--prompt` takes one line, and a `.cmd`
    launch on Windows cannot pass a line break.
  - Auri reads a command token wherever `/` starts the line or follows whitespace, and runs it when the word after
    it is a command name, built-in or from the profile's `Commands` config (`commands.md` § How a line reads). A
    command name is letters, digits, `-` and `_`, starting with a letter or digit, matched ignoring case. The adapter
    cannot know the profile's config commands, so the folded prompt rejects when any whitespace-separated token
    matches `/^\/[A-Za-z0-9][A-Za-z0-9_-]*$/`: `An ask cannot hold "<token>": Auri would run it as a command`, naming
    the first such token. A path such as `/etc/hosts` is no such token, since `/` is not a name character.
  - No temp folder rejects `no temp folder to run the ask in`. The run's folder is
    `<tempFolders[0]>/auri-ask-<randomUuid()>`, made first and removed once the process has closed; a failed removal
    is logged and changes nothing.
  - Args: `--prompt <prompt>`, then the instructions: none when empty; `--system <instructions>` when they hold no
    line break and are at most `ASK_SYSTEM_ARG_LIMIT` characters; else `--system-file <folder>/instructions.md`,
    written first. Then `--no-tools`, then `--PromptOutput:<Piece>=Stderr` for `Banner`, `User`, `Tools`,
    `Retries`, `Persistence`, `Notices`, `Usage` and `Status`, in that order, then `--PromptOutput:Reply=Stdout`.
  - `runAgentCommand` in that folder, `signal: request.signal`, `timeoutMs: null` (the signal is the only limit, as
    Claude's ask). Exit 0 answers stdout with one trailing `\n` or `\r\n` removed. Any other exit rejects `Auri's ask
    failed (exit <code>): <the last 3 non-empty stderr lines joined by " / ">`, or `Auri's ask failed (exit <code>)`
    when stderr is empty.
  - Plain: rejects `<label> has no one-shot ask outside a session` without a run.
- **`controls(profileDir)`** answers `controlsStore.controls(entry.id, configFolder(profileDir))`: [] when the agent
  never reported any on that profile's folder (design § Controls).
- **`probeControls(profileDir)`**, Auri only (plain resolves at once): reads the cached `initialize` result (filling
  it on a miss), reads `initialized.agentCapabilities?._meta?.auri?.controls` (`{ modes, configOptions }`, acp.md
  § Session), maps it with `acpControls`, and records a non-empty result with `controlsStore.record(entry.id,
  configFolder(profileDir), …)`. Never rejects: a failure is logged `<label>: reading controls failed: <message>`.
  Task 12 calls it once per profile of each new registration, without awaiting it. Each start of a session refreshes
  the stored controls another way: task 12 records the controls a running process reports, and task 13 records an
  Auri session's live `initialize` controls.
- **Controls store** (`controls-store.ts`, in the plugin's data folder, `controls.json`): `{ version: 1, harnesses: {
  [harnessId]: { [configDir]: SessionControl[] } } }`. The key is the expanded config folder, not the profile
  setting as written: `null`, `~/.auri` and `/home/u/.auri` are one folder for Auri, so they share one list. `loadControlsStore` reads the file once: `stat` null →
  empty, no log; unparsable JSON, another `version`, or a non-object `harnesses` → empty, logged `controls.json is
  unreadable; starting empty`. A control is kept only when `id` and `label` are strings, `choices` is an array of `{
  value: string, label: string }`, `value` is a string or null and `role` is absent or a string; any other control is
  dropped silently. `controls` returns a copy. `record` with controls `isSameJson` to what is held changes nothing;
  else it replaces the profile's list and queues one write of the whole file (`JSON.stringify(file, null, 2)`). Writes
  run one at a time in call order; a failed write is logged `writing controls.json failed: <message>` and the next
  `record` writes again. `flushed()` resolves once every queued write has ended.

GIVEN the Auri entry and a profile whose agent lists two sessions in `/p` and one in `/q` WHEN `listSessions('/p',
'/home/u/.auri-work')` runs THEN the fake agent was spawned with `AURI_HOME=/home/u/.auri-work`, and the answer is the
two `/p` sessions, newest first.
GIVEN Auri's `auth status --json` prints `{"signedIn":true,"method":"o_auth","providers":[]}` WHEN `accountStatus`
runs twice and the second run prints `"method":"api_key"` THEN the answers are `OAuth`, then `API key`.
GIVEN an ask whose instructions hold a line break WHEN `ask` runs THEN the instructions go through `--system-file`, the
reply is stdout, and the ask's folder is removed after the process closes.

Tests (doubles: `FakeProcesses` with `scriptFoundProgram`; a test helper `answerAcp(spawn, answers)` reads each line the
`FakeSpawn` was written, and for a request whose method is in `answers` writes the scripted `result` or `error` line to
`spawn.stdout`, with any scripted notifications before it, for every spawn of the run, the `initialize` cache spawn
included; an in-memory `Files` double whose `stat` finds `/p` unless a row says otherwise; `vi.useFakeTimers()` for
the time limits; `Paths` from the
tree's POSIX paths; `clock.now()` scripted to count up by 10 from 1000):
- `agent-runs.test.ts`:
  - `resolveAgentProgram_Found_ReturnsTheCandidate` — scripted `auri` → `{ command: '/opt/auri', args: [] }`
    answers that; scripted null rejects `Auri's command "auri" was not found on PATH (acp.agents entry "auri")`.
  - `agentEnv_Profiles_SetsOrClearsTheProfileVariable: $label` — base `{ PATH: '/bin', AURI_HOME: '/x' }`, home
    `/home/u`: profile `~/.auri-work` → `AURI_HOME: '/home/u/.auri-work'`, `PATH` kept; profile null → no `AURI_HOME`
    key, `PATH` kept.
  - `runAgentCommand_Outcomes_ResolveOrReject: $label` — rows: exit 0 with stdout `a` and stderr `b` → `{ code: 0,
    stdout: 'a', stderr: 'b' }`; exit 3 → resolves `code: 3`; a start error `spawn ENOENT` → rejects `Could not run
    Auri: spawn ENOENT`; timeout 1000 passed → `kills` `['SIGTERM']`, rejects `Auri did not finish within 1 s`;
    signal aborted mid-run → `kills` `['SIGTERM']`, rejects `the ask was stopped`; signal aborted before the call →
    no spawn, rejects `the ask was stopped`. Each row also asserts `isInputEnded` true after the spawn.
  - `withAcpConnection_Lines_RecordsBothDirections` — `initialize` answered, `use` sends `session/list` answered with
    a notification first: `lines` holds, in order, `in` initialize, `out` its result, `in` session/list, `out` the
    notification, `out` its result, `seq` 1–5, each `at` from the clock; the args are the found program's then
    `['acp']`.
  - `withAcpConnection_Ending_ClosesTheProcess: $label` — rows: `use` resolves and the process closes within 2000
    ms → stdin ended, no kill; the process stays open past 2000 ms → `kills` `['SIGKILL']`; no answer to `initialize`
    for 15 000 ms → `kills` `['SIGTERM']`, rejects `Auri did not answer within 15 s`; the process closes with code 2
    and stderr `boom\n` before answering → rejects `Auri exited (2): boom`; a `session/request_permission` request
    `7` from the agent → the line `{"jsonrpc":"2.0","id":7,"result":{"outcome":{"outcome":"cancelled"}}}` written;
    `initialize` answered `{ protocolVersion: 2 }` → rejects `the agent speaks ACP version 2; the app speaks 1`, `use`
    never called, stdin ended; `use` rejecting `nope` → rejects `nope` after stdin ended; `use` resolving at 14 500
    ms and the process closing at 15 500 ms → resolves (the timer was cleared when `use` settled); the signal aborted
    before `initialize` is answered → `kills` `['SIGTERM']`, rejects `the connection was stopped`; a signal aborted
    before the call → no spawn, rejects `the connection was stopped`.
  - `withAcpConnection_Stdout_JoinsChunksIntoLines: $label` — rows: the `initialize` result line split across two
    `stdout` calls → one `out` line, `initialize` resolves; two lines in one chunk → two `out` lines; a last line with
    no `\n` before `closed` → recorded as a line; a line ending `\r\n` → recorded without the `\r`.
- `acp-outside.test.ts` (Auri rows use `AURI_ENTRY`; plain rows an entry `{ id: 'fake-acp', label: 'Fake ACP',
  command: 'fake-acp', args: [], profileEnv: 'FAKE_HOME', profiles: [], dialect: null }`):
  - `listSessions_Answers_FiltersSortsAndTitles: $label` — rows: no `sessionCapabilities.list` → `[]`, only
    `initialize` written; two pages (`nextCursor: 'c2'` then none) with sessions in `/p` (`updatedAt`
    `2026-01-02T00:00:00Z`, title `  Fix\n the   bug `), `/p/` (`2026-01-03T00:00:00Z`, title null), `/q` → two
    sessions, newest first, titles `Untitled session` and `Fix the bug`, `modified` `Date.parse` of each; a repeated
    `sessionId` on page two → kept once; `updatedAt` `soon` → `modified` 0; a title of 80 `x` → 80 `x`; a title of
    100 `x` → 79 `x` and `…`; the second request's params `{ cwd: '/p', cursor: 'c2' }`; the program not found → `[]`
    and one log line `Auri: listing sessions failed: Auri's command "auri" was not found on PATH (acp.agents entry
    "auri")`; `session/list` answered error -32603 `boom` → `[]` and one log line `Auri: listing sessions failed:
    boom`; no answer for 15 000 ms → `[]` and one log line `Auri: listing sessions failed: Auri did not answer within
    15 s`.
  - `listProjects_Sessions_GroupsByFolder` — sessions in `/p` (modified 1 and 3), `/p/` (2) and `/q` (5) → `[{
    projectDir: '/q', modified: 5 }, { projectDir: '/p', modified: 3 }]`; the request carries no `cwd`; the program
    not found → `[]` and one log line.
  - `sessionName_Lookups_AnswerTheTitle: $label` — listed with title `Name` → `Name`; listed with no title → null;
    not listed → rejects `Auri has no saved session s9 in /p`; no list capability → null; listed with a title of 100
    `x` → all 100 `x`; the program not found → rejects `Auri's command "auri" was not found on PATH (acp.agents entry
    "auri")`.
  - `history_Load_FoldsTheReplayedLines` — `loadSession: true`; `session/load` answered after two `session/update`
    notifications; the `historyEntries` double receives exactly the `initialize` request and result lines, the load
    request line, the two notifications and the load's result line (`dir`s `in, out, in, out, out, out`) and its
    answer is returned; the load's params are `{ sessionId: 's1', cwd:
    '/p', mcpServers: [] }`.
  - `history_Gates_AnswerWithoutLoading: $label` — `before: 5` → `[]`, no spawn; `loadSession` false → `[]`, only
    `initialize` written; load answered `-32002` → rejects `Auri has no saved session s1 in /p`; `initialize`
    answered error -32603 `boom` → rejects `boom`.
  - `lastUsage_Replays_PicksTheLastUsageAfterCompaction: $label` — rows: usage 100, usage 200 → `contextTokens: 200`,
    `at` of that line, every other field as Decisions; usage 900, `compaction_update completed`, usage 300 → 300;
    usage 900, `compaction_update completed` → null; `compaction_update in_progress`, usage 400 → 400; no
    `loadSession` → null; load answered `-32002` → rejects `Auri has no saved session s1 in /p`.
  - `accountStatus_Auri_ReadsEachCall: $label` — stdout `{"signedIn":true,"method":"o_auth","providers":[]}` →
    `{ signedIn: true, account: 'OAuth' }`; `api_key` → `API key`; `{"signedIn":false,"providers":[]}` → `{ signedIn:
    false, account: null }`; `method: 'other'` signed in → `account: null`; exit 1 with stderr `no home\n` → rejects
    `Auri auth status failed: no home`; stdout `nope` exit 0 → rejects `Auri auth status failed: exit 0`; the program
    not found → rejects `Auri's command "auri" was not found on PATH (acp.agents entry "auri")`, unwrapped. Two calls in
    a row make two spawns, each args `['auth', 'status', '--json']`, env `AURI_HOME` the profile.
  - `accountStatus_Plain_IsSignedInWithNoAccount` — `{ signedIn: true, account: null }`, no spawn.
  - `logIn_Routes_EndOnce: $label` — Auri, profile null → `ended` once, `{ status: null, error: 'Sign in from a
    terminal: auri auth add anthropic' }`, no spawn; Auri, profile `/home/u/.auri-work` → the error's command reads
    `AURI_HOME=/home/u/.auri-work auri auth add anthropic`; plain with an agent method `fake-login` answered `{}` →
    `authenticate` params `{ methodId: 'fake-login' }`, ended `{ status: { signedIn: true, account: null }, error:
    null }`; plain with a terminal method `{ type: 'terminal', id: 't', name: 'Sign in', args: ['login'] }` → error
    `Sign in from a terminal: fake-acp login`; plain with no methods → `Fake ACP offers no sign-in`; plain, `cancel()`
    before `initialize` is answered → `kills` holds `SIGTERM`, ended `{ status: null, error: 'Sign-in cancelled' }`
    and no second `ended` once the process closes.
  - `logOut_Routes_SignOutOrReject: $label` — Auri rejects `Auri has no sign-out: remove the credential with auri
    auth remove <id>`; plain with `auth: { logout: {} }` → a `logout` request written, resolves; plain with
    `auth: { logout: {} }` and `logout` answered error -32603 `boom` → rejects `boom`; plain without → rejects `Fake
    ACP offers no sign-out`, after the cache spawn only.
  - `planUsage_Always_ResolvesNoRows` — Auri and plain → `{ rows: [], extraUsage: null, at: <clock.now()> }`, no
    spawn.
  - `initializeCache_ByCalls_SpawnsOncePerFolder: $label` — `it.each`: two `listSessions` calls without the list
    capability → one spawn, only `initialize` written; two `history` calls started together on an empty cache, with
    `loadSession: true` → one `initialize`-only spawn shared by both, then one load spawn each (three spawns); Auri
    `listSessions` on `null` then on `~/.auri` → one cache spawn; then on `~/.auri-work` → a second cache spawn; the
    cache spawn's `initialize` answered error -32603 `boom` → that call answers as its failure rule says, and the next
    call spawns again; a new `createAcpOutside` for the same entry → its first call spawns (a fresh cache).
  - `gatedRuns_ByProjectDir_PickTheWorkingFolder: $label` — `it.each`: `listSessions('/p', …)` with `stat('/p')`
    found → the list spawn's `cwd` is `/p`; not found → `/home/u`; `history` the same; the cache spawn's `cwd` is
    `/home/u` in both.
  - `ask_Args_RouteInstructionsAndOutput: $label` — `randomUuid` `u1`, temp folder `/tmp`; rows: instructions `Be
    brief` → args after the found program `['--prompt', 'hi', '--system', 'Be brief', '--no-tools',
    '--PromptOutput:Banner=Stderr', '--PromptOutput:User=Stderr', '--PromptOutput:Tools=Stderr',
    '--PromptOutput:Retries=Stderr', '--PromptOutput:Persistence=Stderr', '--PromptOutput:Notices=Stderr',
    '--PromptOutput:Usage=Stderr', '--PromptOutput:Status=Stderr', '--PromptOutput:Reply=Stdout']`, cwd
    `/tmp/auri-ask-u1`; instructions `a\nb` → `--system-file /tmp/auri-ask-u1/instructions.md`, that file written
    `a\nb`; 8000 characters on one line → `--system`; 8001 characters on one line → `--system-file`; empty
    instructions → no `--system` arg; prompt `one\ntwo` → `--prompt 'one two'`; prompt `see /etc/hosts` → runs, the
    prompt as given.
  - `ask_Outcomes_ReplyOrReject: $label` — exit 0, stdout `Done\n` → `Done`; stdout `a\n\n` → `a\n`; exit 1, stderr
    `x\n\ny\nz\nw\n` → rejects `Auri's ask failed (exit 1): y / z / w`; exit 2, no stderr → `Auri's ask failed (exit
    2)`; prompt ` /status` → rejects `An ask cannot hold "/status": Auri would run it as a command`, no spawn; prompt
    `fix this /quit` → rejects naming `/quit`, no spawn; prompt `a\n/clear` → rejects naming `/clear`, no spawn; a
    failed `removeFolder` after exit 0 → resolves the reply and logs one line; signal
    aborted mid-run → rejects `the ask was stopped`, the folder removed after `close`; no temp folders → rejects `no
    temp folder to run the ask in`; plain entry → rejects `Fake ACP has no one-shot ask outside a session`, no spawn.
    Every row that made the folder removes it.
  - `configFolder_Profiles_ResolveTheFolder: $label` — Auri, null → `/home/u/.auri`; Auri, `~/.auri-work` →
    `/home/u/.auri-work`; plain, null, no profiles → `/home/u`. `configRoots(null)` for Auri → `{ configDir:
    '/home/u/.auri', pluginCacheDirs: [], installedPluginsFile: null }`; `projectConfigFolder` `.auri` and `''`.
  - `probeControls_Auri_RecordsTheInitializeControls` — `initialize` answered with `agentCapabilities._meta.auri
    .controls` holding the fake's Auri modes and config options (09's Controls decision) → the store holds, for `auri`
    and the profile's expanded folder, the three controls `acpControls` maps them to, and `controls(profileDir)`
    answers them; the same controls under the result's top-level `_meta` instead → nothing recorded; probed under
    `~/.auri` → `controls(null)` answers them (one folder); a run that fails → one log line, the store unchanged;
    plain → no spawn.
- `controls-store.test.ts` (an in-memory `Files` double holding the data folder):
  - `loadControlsStore_Files_ReadsOrStartsEmpty: $label` — no file → empty, no log; `{` → empty, one log line;
    `version: 2` → empty, logged; a file with one valid and one invalid control (`choices: 'x'`) → the valid one only,
    no log.
  - `record_Changes_WriteOnlyWhatChanged: $label` — a first record → one write, the file `{ version: 1, harnesses: {
    auri: { '/h/.auri': [<the control>] } } }`; the same controls again → no write; two
    records in a row → two writes in call order, the file after `flushed()` holds the second; a failed write →
    logged, the next record writes.
  - `controls_Unknown_AnswersEmpty` — an unknown harness or profile → `[]`; the returned list is a copy (pushing to
    it changes nothing held).

Done when: `npm run typecheck` passes; `npm run lint` passes; the test gate runs the three test files above.

Deferred to 16:
- Auri's live `auri auth status --json` and one live ask through `auri --prompt` on the user's machine, once `auri`
  is on the PATH.
- An Auri sign-in from the start prompt's sign-in step shows the command line `AURI_HOME=<dir> auri auth add
  anthropic` in its error, and the account reads signed in after the user runs it.

Commit: one commit for the group.

## Proof
