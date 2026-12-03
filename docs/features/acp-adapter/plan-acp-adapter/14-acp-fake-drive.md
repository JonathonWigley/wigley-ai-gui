# 14 — The acp-fake drive harness and the end-to-end test

Status: not started
Type: Task
Rung: hard · a new end-to-end harness over the real session host and child processes, with no existing test of that shape to follow, and a changed `withoutRealHarnessPlugins` signature that `main.ts` consumes
Wave: 5 · Depends on: 09, 12, 13
Plan: [plan.md](plan.md)

Files:
- modify `src/main/run-mode.ts` (`DriveHarnessName`, about line 5; the error text, about line 51)
- modify `src/main/main.ts` (`driveAgents`, about line 429; the `withoutRealHarnessPlugins` call, about line 833; the
  three `fakeRunPluginSettings` calls, about lines 1079, 1086 and 1431; `agentEnvironment`, about line 1349)
- modify `src/main/selftest-config.ts` (`fakeRunPluginSettings`, about line 218)
- modify `src/plugins/manifests.ts` (`withoutRealHarnessPlugins`, about line 130)
- modify `src/plugins/acp/contract.ts` (the fake entries)
- modify `scripts/drive-args.mts` (`DriveHarness`, line 5; `HARNESSES`, line 50; the usage line, line 217; the
  harness error, line 380; the `start` result, about line 238)
- modify `scripts/check-layers.mts` (`'src/main/main.ts'` layers, about line 668; the `acp` `PLUGIN_EXTRAS` entry
  task 10 added)
- modify `.agents/skills/drive/SKILL.md` (the `chat.start` profile text, about line 36; the harness values, about
  line 94; the `--harness claude` paragraph, about line 180)
- create `src/plugins/acp/main/acp-fake-agent.test.ts`
- create `src/plugins/acp/contract.test.ts` (`fakeAcpEntries`)
- test `src/main/run-mode.test.ts`, `src/main/selftest-config.test.ts`, `src/plugins/manifests.test.ts`,
  `scripts/drive-args.test.mts`

Bookkeeping: `CHANGELOG.md` under `## Unreleased` › `### Added`: "`npm run drive -- start --harness acp-fake` runs a
drive session on the app's fake ACP agent, as `fake-auri` (Auri's dialect) and `fake-acp` (plain ACP)."

Read first: `docs/features/acp-adapter/design.md` § Testing; `.agents/skills/drive/SKILL.md` (whole); `AGENTS.md`
§ Self-test and § Drive; `src/main/run-mode.ts`; `src/main/selftest-config.ts` `isFakeHarnessRun` and
`fakeRunPluginSettings` (about lines 200–232); `src/main/main.ts` `fakeAgents` and `driveAgents` (about lines
417–433); `src/session-host/session-host.ts` (56 lines, the host's real wiring the test copies); task 09's flags and
commands table; task 12's and 13's GIVEN lines.

Consumes:
- `scripts/fake-acp-agent.mjs` run as `process.execPath` with `[<repo>/scripts/fake-acp-agent.mjs, ...args]`, flags
  `--plain` and `--store <file>`, commands `fake: permission`, `fake: hold`, `fake: tool` ← 09
- `AcpAgentEntry` ← 08 (`src/plugins/acp/contract.ts`); the manifest export ← 08 (written here as `acpManifest`, the
  name 08's bare manifest gives it)
- `createAcpHarness(deps: AcpHarnessDeps): AgentHarness`, `AcpHarnessDeps`, `readAcpEntries` ← 12
  (`main/acp-harness.ts`, `main/acp-entries.ts`); `realHarnessPluginIds` holding `acpManifest.id` ← 12
- `AURI_SESSION_DIALECT` ← 13 (`main/auri-dialect.ts`)
- `loadControlsStore` ← 11 (`main/controls-store.ts`)
- tree: `startSessionHost(deps: SessionHostDeps): Promise<void>` (`src/session-host/host-server.ts`, about line 537);
  `createHostChildren(deps: HostChildrenDeps): HostChildren` (`src/session-host/host-children.ts`, about line 83);
  `createSessionHostClient(deps: SessionHostClientDeps): SessionHostClient`
  (`src/main/session-host/session-host-client.ts`, about line 474); `hostNodeProcesses()`
  (`src/main/processes/node-processes.test-support.ts`); `RunEnvironment`, `DriveHarnessName`
  (`src/main/run-mode.ts`); `overrideSettings` (`src/shared/plugin-manifests.ts`, about line 1086); `FAKE_HARNESS_ID`
  (`src/shared/fake-agent-harness.ts`)

Produces:
- in `src/main/run-mode.ts`: `export type DriveHarnessName = 'fake' | 'claude' | 'acp-fake';`
- in `src/plugins/acp/contract.ts`:
  - `export const FAKE_AURI_HARNESS_ID = 'fake-auri';`
  - `export const FAKE_ACP_HARNESS_ID = 'fake-acp';`
  - `export const FAKE_ACP_PROFILE_ENV = 'FAKE_ACP_HOME';`
  - `export const FAKE_ACP_AGENT_SCRIPT = 'scripts/fake-acp-agent.mjs';`
  - `export function fakeAcpEntries(run: { execPath: string; appDir: string; homeDir: string; join(...parts: string[]):
    string }): AcpAgentEntry[]`
- in `src/main/selftest-config.ts`: `export function fakeRunPluginSettings(pluginSettings: Record<string, object>,
  environment: RunEnvironment, acpFakeSettings: Record<string, object>): Record<string, object>`
- in `src/plugins/manifests.ts`: `export function withoutRealHarnessPlugins(manifests: readonly PluginManifest[],
  mainParts: readonly MainPart[], kept: readonly string[] | null): { manifests: readonly PluginManifest[]; mainParts:
  readonly MainPart[] }` and `export const acpPluginId: string = acpManifest.id;`
- in `scripts/drive-args.mts`: `type DriveHarness = 'fake' | 'claude' | 'acp-fake'`.

Decisions:
- **The run** (design § Testing: "the drive harness name `acp-fake` runs a drive session on it, registered as two
  `acp.agents` entries"). `WIGLEY_DRIVE_HARNESS=acp-fake` is a drive run whose agents are the `acp` plugin's, set to
  the two fake entries. `runEnvironmentOf`'s error becomes `WIGLEY_DRIVE_HARNESS is "<x>"; set it to fake, claude or
  acp-fake`. `isFakeHarnessRun` stays false for it: the run keeps the `acp` plugin and its own settings (below), and
  only `driveAgents` adds the fake agent harness (Agents and home).
- **Plugins.** `withoutRealHarnessPlugins` takes `kept`: null returns both lists unchanged (a real run); a list drops
  every id in `realHarnessPluginIds` but the ones it names. main.ts passes null for a live run and a drive on `claude`,
  `[]` for the self-test and a drive on `fake`, and `[acpManifest.id]` for a drive on `acp-fake`, so Claude Code is left
  out and the `acp` plugin runs. main.ts reads `acpManifest.id` through `src/plugins/manifests.ts`, which exports it as
  `acpPluginId`.
- **Entries** (`fakeAcpEntries`). Both run `command: execPath` with `args: [join(appDir, FAKE_ACP_AGENT_SCRIPT),
  '--store', join(homeDir, '.fake-acp', '<id>-sessions.json')]`, `profileEnv: FAKE_ACP_PROFILE_ENV`:
  - `fake-auri`: label `Fake Auri`, profiles `[{ name: 'fake-auri', configDir: '~/.fake-auri' }]`, dialect `'auri'`.
  - `fake-acp`: label `Fake ACP agent`, args with `--plain` added last, profiles `[{ name: 'fake-acp', configDir:
    '~/.fake-acp' }]`, dialect null.
  The store file lives in the run's home, which a drive run makes fresh, so each run starts with no saved sessions.
  `execPath` is an absolute path, which 07's `findProgram` takes as it is. The entries live in the plugin's
  `contract.ts` so no knowledge of the ACP entries lives outside the plugin; main.ts imports that file alone.
- **Settings.** `fakeRunPluginSettings` gains `acpFakeSettings`, which main.ts builds once:
  `{ chat: { defaultHarness: FAKE_AURI_HARNESS_ID }, acp: { agents: fakeAcpEntries(…) } }`. A drive on `acp-fake`
  whose settings hold `chat` gets `overrideSettings(pluginSettings, acpFakeSettings)`; the self-test and a drive on
  `fake` keep today's `chat.defaultHarness: FAKE_HARNESS_ID`; every other run is unchanged. The three call sites pass
  it. The user's own `acp.agents` never reaches an `acp-fake` run.
- **Node, not Electron.** In a dev start `process.execPath` is the Electron binary, and the session host drops
  `ELECTRON_RUN_AS_NODE` from what its children inherit (`src/session-host/inherited-env.ts`). For a drive on
  `acp-fake`, main.ts adds `ELECTRON_RUN_AS_NODE: '1'` to `services.agentEnvironment`, which 11's `agentEnv` and 12's
  launch env carry, so the fake agent runs under Node. Only the `acp` plugin and `claude-code` read
  `services.agentEnvironment`, and `claude-code` is left out of this run.
- **Agents and home.** `driveAgents('acp-fake', homeDir)` = `fakeAgents(homeDir)` (`main.ts` about line 417): the
  app's fake agent harness (label `Fake`, clear alias `reset`, its own controls) registers beside the two fake ACP
  entries, and the agents' `~` is the run's home, so `~/.fake-auri` never touches the user's real folders. The fake
  harness stands in for Claude Code, which this run leaves out: tasks 03, 04 and 06 need a second, non-ACP harness
  beside the ACP entries in one drive run (task 16's rows), and the fake harness spawns nothing.
- **Packaged.** `scripts/` is not in a packaged build, so `parseDriveArgs` rejects `start --packaged --harness
  acp-fake` with `--harness acp-fake runs from a dev start; drop --packaged`.
- **check-layers.** `'src/main/main.ts'` gains `'src/plugins/acp/contract.ts'`. The `acp` `PLUGIN_EXTRAS` entry gains
  a sublayer for `src/plugins/acp/main/acp-fake-agent.test.ts` (the labels `selftest-fixture.test.ts` entry is the
  pattern): layers `src/contracts`, `src/shared`, `src/shared/hosted-agent`, `src/plugins/acp/contract.ts`,
  `src/plugins/acp/main`, `src/session-host`, `src/main/session-host`, `src/main/processes`,
  `src/main/processes/node-processes.test-support.ts`; packages `node:`.
- **The end-to-end test** (design § Testing: "A test runs it through the real session host"). One file,
  `describe.each` over the two entries, each from `fakeAcpEntries({ execPath: process.execPath, appDir: <repo root>,
  homeDir: <a temp folder>, join: path.join })`, with `AURI_SESSION_DIALECT` for `fake-auri` and null for `fake-acp`:
  - The host runs in the test process: `startSessionHost` with `createHostChildren` over `node:child_process`
    `spawn`, wired as `src/session-host/session-host.ts` wires them, a temp `folder`, a fresh `channel`, the real clock
    and timers, and a `ptySpawn` that throws (no terminal is used). The harness's `host` is
    `createSessionHostClient({ folder, channel, hostScript: '<unused>', execPath: process.execPath, processes: {
    startDetached: <rejects "the test's host is already running"> }, … })`: the client finds the running host and
    starts none.
  - `processes` is `hostNodeProcesses()`; `env` is `process.env`'s defined values plus `WIGLEY_AI_GUI_ENDPOINT_DIR` set
    to the temp folder; `agentPluginDir` is the repo's `agent-plugin`; the controls store is loaded over a temp data
    folder.
  - The client's deps are `SessionHostClientDeps` in full (`session-host-client.ts` about line 54): `folder`,
    `channel`, `hostScript: '<unused>'`, `execPath: process.execPath`, `processes: { startDetached }` as above,
    `clock`, `timers` and `log` (the real clock and timers, a log that records lines).
  - Each step waits on events with a 10 s limit. The host stops only through its exit rule (`host-server.ts` about
    lines 534–589: no processes, no terminals, an empty queue and no clients). The test passes `startSessionHost` an
    `exit(code)` that records the code and resolves a promise. `afterEach` ends every process the test started,
    closes the client, then awaits that `exit` call with a 10 s limit and expects code 0.
  - This test spawns Node on the repo's own script; no package is installed or downloaded.
- **Drive skill** is an agent doc: its edits follow `wigley:writing-for-agents`. The drive skill says:
  `--harness acp-fake` starts chat on `fake-auri` (the Profile step also lists `fake-acp` and the fake harness
  `Fake`); `chat.start` uses the first
  profile of the run's default harness, which is `fake-auri` under `acp-fake`; `WIGLEY_DRIVE_HARNESS` takes `fake`,
  `claude` or `acp-fake`; `--packaged` is refused with `acp-fake`.

GIVEN `npm run drive -- start --harness acp-fake` WHEN the app starts THEN the Profile step lists `Fake`, `Fake Auri`
and `Fake ACP agent`, each under its own heading, Claude Code is not offered, and `chat.start` opens a `fake-auri`
session.
GIVEN either fake entry WHEN the test sends `hello` through the real session host THEN the session shows the user
entry, the reply `Fake reply: hello` and a result entry.
GIVEN either fake entry WHEN the test detaches mid-permission and attaches again THEN the replay shows the turn so far
and the permission is asked again.

Tests:
- `run-mode.test.ts`: `runEnvironmentOf_DriveHarness: $value` — `it.each`: `acp-fake` → `{ mode: 'drive', harness:
  'acp-fake', … }`; `real` → throws `WIGLEY_DRIVE_HARNESS is "real"; set it to fake, claude or acp-fake`.
- `drive-args.test.mts`: `['start', '--harness', 'acp-fake']` → `harness: 'acp-fake'`, `namesFlags: true`; `['start',
  '--harness', 'real']` → throws a text naming `fake`, `claude` and `acp-fake` (the test at line 123 gains the
  third); `['start', '--packaged', '--harness', 'acp-fake']` → throws `--harness acp-fake runs from a dev start; drop
  --packaged`.
- `selftest-config.test.ts`: the `fakeRunPluginSettings_ByRun_SetsDefaultHarnessOnlyOnFakeRuns` table (about line 659)
  gains a row `drive on acp-fake` → `chat.defaultHarness: 'fake-auri'` and `acp.agents` equal to the passed
  settings'; its existing rows pass `acpFakeSettings` and assert it is not applied.
- `manifests.test.ts` `withoutRealHarnessPlugins_given $given` — `it.each`: `kept: null` → every id; `kept: []` →
  every id but `claude-code` and `acp`; `kept: ['acp']` → every id but `claude-code`.
- `contract.test.ts`: `fakeAcpEntries_ByRun_BuildsBothEntries` — `{ execPath: '/n/node', appDir: '/app', homeDir:
  '/h', join: path.posix.join }` → two entries, ids `fake-auri` then `fake-acp`; labels `Fake Auri` and `Fake ACP
  agent`; `command: '/n/node'` for both; `fake-auri` args `['/app/scripts/fake-acp-agent.mjs', '--store',
  '/h/.fake-acp/fake-auri-sessions.json']`; `fake-acp` args the same with its own store file and `--plain` last;
  `profileEnv: 'FAKE_ACP_HOME'`; profiles `[{ name: 'fake-auri', configDir: '~/.fake-auri' }]` and `[{ name:
  'fake-acp', configDir: '~/.fake-acp' }]`; dialect `'auri'` and null.
- `ELECTRON_RUN_AS_NODE` and `driveAgents('acp-fake', …)` live in `main.ts`, which no unit test loads: task 16's drive
  rows prove them (the fake agent starts only under Node, and the Profile step lists `Fake`).
- `acp-fake-agent.test.ts`, `describe.each` over `fake-auri` and `fake-acp`:
  - `start_ReportsTheSessionIdFirst` — the first event is `sessionId`: `fake-auri` → the minted uuid the test's
    `randomUuid` returns (`u-1`); `fake-acp` → an id matching `/^fake-/` (09 mints `fake-` ids).
  - `send_Hello_ShowsTheReplyAndAResult` — `send({ text: 'hello', images: [] })` → a user entry `hello` with delivery
    reaching `received`, an assistant entry `Fake reply: hello` with `streaming: false`, a result entry with
    `stopReason: 'end_turn'`, then activity `idle`.
  - `permission_Allow_CompletesTheTool` — `send('fake: permission')` → one `permission` event; `answerPermission(id, {
    allowed: true, reason: null })` → the tool entry's `result.isError` false and the turn's result `end_turn`.
  - `interrupt_DuringHold_CancelsAndKeepsTheProcess` — `send('fake: hold')`, then `interrupt()` → the result entry
    `stopReason: 'cancelled'`, no `ended`; a later `send('hello')` gets its reply.
  - `attach_MidPermission_ReplaysAndAsksAgain` — `send('fake: permission')`, wait for `permission`, `detach()`, then
    `attach` with the same `processId` and `sessionId` → `sessionId` first, the user entry `fake: permission` in the
    replay, then a `permission` event again; allowing it ends the turn `end_turn`.
  - `end_ClosesWithCodeZero` — `end()` → `ended({ code: 0, error: null })`.

Deferred to 16:
- A drive run with `--harness acp-fake`: the Profile step lists `Fake` and both fake ACP agents, and no Claude Code.
- A drive run on `fake-auri`: a chat turn, a permission card answered, an interrupt during `fake: hold`, `/clear`, and
  `fake: retry` showing one reply.
- A drive run on `fake-acp`: a chat turn, a permission card, an interrupt, and a line typed during a turn waiting
  until the turn ends.
- Screenshots of the `fake-auri` chat with a tool call, a compaction row (`fake: compact`) and a subagent
  (`fake: agents`), checked by eye.

Done when: `npm run typecheck`, `npm run lint` and `npm test` pass; the test gate runs the four changed test files,
`contract.test.ts` and `acp-fake-agent.test.ts`; `npm run drive -- start --harness acp-fake` starts and `quit` ends it (task 16 drives it).

Commit: one commit for the group: "drive: the acp-fake harness, with fake-auri and fake-acp entries, and an
end-to-end test of both through the real session host".

## Proof
