# ACP adapter — plan

Feature: ACP adapter · Implements: none · Ticket: none
Target: main (wigley-ai-gui) · Written: 2026-12-02

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

> **Parked (2026-12-02, D41).** The build waits until Auri's ACP server (harness entry 1.8,
> `~/Documents/ai/wigley-harness`) is built. Before `wigley:make` starts: `command -v auri` finds the program, and
> `auri acp` answers an `initialize` request with `protocolVersion: 1` (the last Preconditions row). The plan was
> written on `fed7432d`; at pick-up, run the Preconditions below, re-read `acp.md` on the `ai` repo's `main` against
> tasks 08–14 for changes since f3d513835, and run
> `git diff --name-only fed7432d..origin/main | python3 <feature skill>/../../scripts/plan/plan.py waves <this folder> --check --changed -`
> to find tasks whose files moved.

## Goal

A session runs on Auri (`~/Documents/ai/wigley-harness`) or on any agent that speaks the Agent Client Protocol, beside
Claude Code, and every new session picks its agent in the start prompt. One `acp` plugin holds one adapter behind
`AgentHarness`, one harness per configured agent, with Auri built in and its `_auri/` extensions folded as a dialect.

## Architecture

Systems touched:

- **Session host** (`src/session-host/`, `src/contracts/session-host*.ts`): the idle rule gains dotted-path keys and a
  response part; protocol 6 → 7.
- **Shared hosted-agent parts** (new `src/shared/hosted-agent/`): moved out of `src/plugins/claude-code/main/`, which is
  rewired onto them.
- **Chat** (`src/plugins/chat/page/`): the Profile step grouped by agent, the pin per agent, per-agent clear aliases.
- **Scheduling** (`src/plugins/scheduling/main/start.ts`): controls from the task profile's own harness.
- **Processes** (`src/contracts/processes.ts`, `src/main/processes/`): `findProgram` for an arbitrary command.
- **Relay** (`agent-plugin/scripts/relay/`): the `WIGLEY_AGENT_HARNESS` marker.
- **ACP plugin** (new `src/plugins/acp/`): wire, decoder and fold, outside-session calls, the harness, Auri's dialect.
- **Fake ACP agent** (new `scripts/fake-acp-agent.mjs`) and the drive harness `acp-fake` (`src/main/run-mode.ts`,
  `src/main/main.ts`).

## Preconditions

Each claim was checked at plan time on the worktree at `fed7432d` (main); `wigley:make` re-runs each command before
the first subagent starts.

| Claim | Command | Expect |
|---|---|---|
| Host protocol is 6 | `grep -n "SESSION_HOST_PROTOCOL = " src/contracts/session-host-protocol.ts` | `= 6;` |
| Only claude-code is a real harness plugin | `grep -n "realHarnessPluginIds: " src/plugins/manifests.ts` | `[claudeCodeManifest.id]` |
| Drive harness names | `grep -n "DriveHarnessName =" src/main/run-mode.ts` | `'fake' \| 'claude'` |
| Managers match the refusal prefix | `grep -n "WORKING_REFUSAL_START" src/plugins/managers/main/manager-controls.ts` | `'The agent is working'` |
| Scheduling reads the first harness's controls | `grep -n "controlsHarness" src/plugins/scheduling/main/start.ts` | four lines (measured at plan time) |
| Relay hello reads only `CLAUDECODE` | `grep -n 'harness = "claude" if' agent-plugin/scripts/relay/relay.py` | one hit |
| No ACP SDK in the app | `grep -c agentclientprotocol package.json` | `0` |
| Nothing at the new paths | `ls src/shared/hosted-agent src/plugins/acp scripts/fake-acp-agent.mjs` | all missing |
| Auri's wire reference exists | `git -C ~/Documents/ai show main:wigley-harness/docs/reference/acp.md \| head -1` (on `main` since f3d513835) | a heading |
| Auri's ACP server is built (entry 1.8) | `command -v auri && printf '%s\n' '{"jsonrpc":"2.0","id":"a1","method":"initialize","params":{"protocolVersion":1,"clientCapabilities":{}}}' \| auri acp \| head -1` | a path, then a response with `"protocolVersion":1` |

Counts and line numbers in task documents were measured at plan time: re-verify before editing.

**Auri's ACP server (harness entry 1.8)** is the precondition that holds the build (the note at the top). The code
is written against `wigley-harness/docs/reference/acp.md` (the `ai` repo's `main`, since f3d513835) and the fake
agent, and the server is what task 16's live check on Auri runs against.

**Third-party code**: nothing is installed, downloaded or run. No ACP SDK. The fake agent is the app's own script.

## Docs written ahead

Commits `6637ce2a` and the dialect commit after it on branch `acp-adapter`:

- `docs/features/acp-adapter/design.md` (new): the whole adapter design. Every task reads its own sections.
- `docs/features/agent-harnesses/design.md` § Profiles and the agent of a session, § Joining, § One-shot asks,
  § Rejected.
- `docs/features/session-host/design.md` § The host (dotted keys, response part), § Protocol.
- `docs/features/agent-chat/design.md` § Flow, § Agent harness seam.
- `AGENTS.md`: Intent's harness line, the `acp/` and `src/shared/hosted-agent/` tree entries, An agent harness.
- `docs/features/followups.md`: the new "Chat's worktree note reads only Claude's `Bash` tool".

## Mandatory Reads

- `AGENTS.md` (the repo root), through its last line.
- `DESIGN.md` for task 03 (the Profile step's rows and headings).
- `docs/features/acp-adapter/design.md` for every task.
- `agent-plugin/scripts/relay/README.md` for task 05.
- `~/Documents/ai/wigley-harness/docs/reference/acp.md` (the `ai` repo's `main`) for tasks 08–14.
- Research R22 and R23 (`~/Documents/ai/wigley-agents/research/reports/2026-12-02-acp-wire-schema/report.md`,
  `…/2026-12-02-acp-client-side-wire/report.md`) for tasks 08–12.
- No `CLAUDE*.md` and no `.claude/rules/` exist in the repo (checked: `ls CLAUDE*.md .claude/rules` finds none).

## Design Overview

```
 start prompt ── Profile step: every listed harness's profiles, one pickerHeading per harness
      │          (pin: the pinned profile is its harness's only row; cursor: last used, else defaultHarness's first)
      ▼
 chat.start {harness: profile.harnessId} ── registry ──► claude-code adapter ──┐
                                                    └──► acp adapter (per acp.agents entry: auri, …) ──┤
                                                                                                       ▼
      src/shared/hosted-agent/: pending pipe · pipe forwarder · hosted-session shell (permission map) ·
                                attach skeleton · fold effects + replay assembler · busy-refusal text
                                                                                                       ▼
 session host: HostedSpawn {idleRule: claude rule | ACP plain rule (response part) | Auri rule (params.activity)}
      │  stdin: initialize → session/new {cwd, mcpServers:[auri relay], systemPrompt, _meta.auri.sessionId} → session/prompt
      ▼
 agent process (auri acp / any ACP agent) ── stdout: responses, session/update, session/request_permission, _auri/*
      │
      ▼
 acp decoder → acp fold (+ Auri dialect) → FoldEffects → chat entries, agent events, controls, activity
```

**Out of scope** (follow-ups, unchanged): agent settings through an adapter, plugin management, reloading plugins, the
`auri` CLI for app tools, Codex's `CLAUDECODE=1` inheritance, Codex last-loaded times in the docs index, the worktree
note's `Bash`-only read (new follow-up), the separate manager-or-worker start choice (Work Harness queues it; task 03
leaves the attach point named in `agent-harnesses/design.md`).

**Decisions** (user, 2026-12-02 form): Q1 agents grouped in the Profile step, no new step; Q2 the pin applies within
its agent, the other agents still shown, the cursor on the pinned profile. Every Decided notice of round 1 stands
(`design.md` holds each). Settled at plan time:

- An `acp.agents` entry names its `dialect` (`auri` or null), confirmed by `initialize`'s `_meta.auri.extensions`.
- `ProcessRunner.findProgram(command)` resolves an entry's command (task 07), so no `auri` key joins `PlatformPrograms`.
- The clear-alias follow-up "dropped alias does not return" is fixed with per-agent aliases (task 04), since it
  rewrites the same registration.
- Scheduling's first-harness controls follow-up is fixed (task 06): a second harness makes it wrong.
- **Sign-in — provisional, the user's answer pending** (asked through Work Harness on 2026-12-02; apply the answer
  at pick-up). Choice 1, built here: an ACP agent's `logIn` ends with an error naming the command to run in any
  terminal (`AURI_HOME=<dir> auri auth add anthropic`, or a plain agent's `authMethods` terminal command), with no
  contract change; the in-app terminal sign-in is a follow-up. Choice 2 (a `LogInEvents` member that opens a
  terminal with the command typed, re-reading `auth status` when it closes) would change `src/contracts/agent.ts`,
  task 11's `logIn`, chat's `src/plugins/chat/main/accounts.ts` and the start prompt's sign-in step (a new task
  after 03 and 11), and the fake harness. Choice 3 (the adapter runs `auri auth add anthropic` and maps it onto
  `link` and `sendCode`) waits on Auri pinning a machine-readable sign-in output, then changes task 11's `logIn`,
  task 09's fake and task 13 only.

## File Structure

New:

- `src/shared/hosted-agent/` (02) — moved from `src/plugins/claude-code/main/`, so neither harness plugin imports the
  other. Names other tasks use, pinned (task 02's Produces holds the same signatures; tasks 10, 12 and 13 consume
  them by these names):
  - `pending-pipe.ts`, moved unchanged:
    - `export interface PendingPipe { readonly pipe: HostedProcess; attach(real: HostedProcess): void; stoppedBy(): 'SIGTERM' | 'SIGKILL' | 'detach' | null; }`
    - `export function createPendingPipe(id: string): PendingPipe`
  - `pipe-forwarder.ts`, moved from `claude-code-harness.ts`:
    - `export interface PipeForwarder { readonly events: HostedProcessEvents; takeQueuedLines(): PipeLine[]; goLive(target: HostedProcessEvents): void; }`
    - `export function createPipeForwarder(): PipeForwarder`
  - `pipe-fold.ts`, the effect types and the replay assembler (the tail of Claude's `replayPipeLog`); a harness's own
    effect kinds are its `OwnEffect`:
    - `export type ReportedEffect = | { kind: 'entry'; entry: ChatEntry } | { kind: 'agentEvent'; event: AgentEvent } | { kind: 'controls'; controls: SessionControl[] } | { kind: 'activity'; activity: ProcessActivity } | { kind: 'commands'; commands: AgentCommand[] } | { kind: 'planUsage'; update: PlanRowUpdate } | { kind: 'messageQueued'; entryId: string } | { kind: 'messageDropped'; entryId: string; message: UserMessage };`
    - `export type FoldEffect<OwnEffect extends { kind: string } = never> = ReportedEffect | { kind: 'log'; text: string } | OwnEffect;`
    - `export interface FoldStep<State, OwnEffect extends { kind: string } = never> { state: State; effects: FoldEffect<OwnEffect>[]; }`
    - `export function isReportedEffect(effect: { kind: string }): effect is ReportedEffect`
    - `export function reportEffect(events: AgentProcessEvents, effect: ReportedEffect): void`
    - `export function assembleReplay<OwnEffect extends { kind: string }>(folded: readonly FoldEffect<OwnEffect>[], startedAt: number, final: { controls: SessionControl[]; activity: ProcessActivity }): ReportedEffect[]`
  - `hosted-session.ts`, the shell of `createClaudeSession` with the permission waiting map; the fold, the write
    format (formatted lines through `writeLine`) and the reply format (each ask's `reply`) are its parameters:
    - `export interface HostedFold<OwnEffect extends { kind: string }> { line(line: PipeLine): readonly FoldEffect<OwnEffect>[]; nextDeadline(): number | null; advance(at: number): readonly FoldEffect<OwnEffect>[]; closed(at: number): readonly FoldEffect<OwnEffect>[]; }`
    - `export interface PermissionAsk { toolName: string; input: unknown; raw: unknown[]; }`
    - `export interface PermissionWaits { ask(request: PermissionAsk, reply: (decision: PermissionDecision) => void): string | null; settle(id: string, decision: PermissionDecision, isShown: boolean): boolean; cancelAll(isShown: boolean): void; }`
    - `export interface HostedSessionParams<OwnEffect extends { kind: string }> { label: string; events: AgentProcessEvents; pipe: HostedProcess; clock: Clock; log(text: string): void; fold: HostedFold<OwnEffect>; runOwnEffect(effect: OwnEffect): void; exitFailure(exit: HostedExit): string; cancelled: PermissionDecision; }`
    - `export interface HostedSession<OwnEffect extends { kind: string }> { readonly lifecycle: Pick<AgentProcess, 'end' | 'kill' | 'detach' | 'answerPermission'>; readonly pipeEvents: HostedProcessEvents; readonly permissions: PermissionWaits; readonly isEndCalled: boolean; readonly hasClosed: boolean; readonly isDetached: boolean; emit(emission: () => void): void; open(sessionId: string, controls: readonly SessionControl[]): void; writeLine(text: string): void; run(effects: readonly FoldEffect<OwnEffect>[]): void; syncGraceTimer(): void; requireRunning(): void; keepUntilClosed(record: Disposable): void; }`
    - `export function createHostedSession<OwnEffect extends { kind: string }>(params: HostedSessionParams<OwnEffect>): HostedSession<OwnEffect>`
  - `attach-hosted.ts`, the attach skeleton (host attach, replay, `sessionId` first, effects, pid, live, answer owed):
    - `export interface AttachableSession { readonly pipeEvents: HostedProcessEvents; syncGraceTimer(): void; answerOwed(): void; }`
    - `export interface PreparedAttach<Session extends AttachableSession> { replay(log: readonly PipeLine[]): readonly ReportedEffect[]; createSession(process: HostedProcess): Session; }`
    - `export interface HostedAttach<Session extends AttachableSession> { host: SessionHost; processId: string; sessionId: string; events: AgentProcessEvents; prepare(): Promise<PreparedAttach<Session>>; beforeLive(session: Session): void; afterLive(session: Session): void; givenUp(): void; }`
    - `export function attachHosted<Session extends AttachableSession>(attach: HostedAttach<Session>): Promise<Session | null>`
  - `busy-refusal.ts`:
    - `export const BUSY_REFUSAL_START = 'The agent is working';`
    - `export function busyRefusal(what: string): string`
- `src/plugins/acp/` (08, 10, 11, 12, 13):
  - `manifest.ts` (08 bare, 12 fills it): `export const acpManifest`, id `acp`, label `ACP agents`, setting
    `agents: AcpAgentEntry[]`.
  - `main/acp-controls.ts` (08): `acpControls(modes, configOptions): SessionControl[]`.
  - `main/agent-runs.ts` (11): the short-lived agent runs outside a session.
  - `contract.ts` (08): `AcpAgentEntry { id, label, command, args, profileEnv, profiles: {name, configDir}[], dialect:
    'auri' | null }` and `AURI_ENTRY` (id `auri`, label `Auri`, command `auri`, args `['acp']`, profileEnv
    `AURI_HOME`, profiles `[{ name: 'auri', configDir: '~/.auri' }]`, dialect `auri`).
  - `main/wire/` (08): `acp-schema.ts` (`ACP_SCHEMA_TAG = 'schema-v1.35.0'`, `ACP_PROTOCOL_VERSION = 1`, the request,
    response and update types the adapter uses), `json-rpc.ts` (line framing, string ids `a1`, `a2`, …, a peer that
    sends requests and notifications, answers incoming requests and matches responses), `acp-client.ts`
    (`initialize`, `session/new`, `session/load`, `session/list`, `session/prompt`, `session/cancel`,
    `session/set_mode`, `session/set_config_option` as typed calls over the peer).
  - `main/acp-decoder.ts` and `main/acp-fold.ts` (10): one decoded line per stdout or stdin line; the fold over
    `FoldEffect`, with a `Dialect` seam (`foldDialectLine`) that task 13 fills.
  - `main/acp-outside.ts` and `main/controls-store.ts` (11): listing, history, account, sign-in, ask, plan usage,
    config roots; the per-profile last-reported controls in plugin data.
  - `main/acp-harness.ts` (`createAcpHarness(deps: AcpHarnessDeps): AgentHarness`, `AcpSessionDialect`),
    `main/acp-launch.ts` (`acpSpawn`, `acpLaunchEnv`, `relayServer`), `main/acp-idle-rules.ts` (`ACP_IDLE_RULE`),
    `main/acp-entries.ts` (`readAcpEntries`), `main/start.ts` (`acpMainPart`) (12).
  - `main/auri-dialect.ts` (13): `AURI_DIALECT`, `AURI_SESSION_DIALECT`, `AURI_IDLE_RULE`, `AURI_METHOD`,
    `AURI_TOOL_USE_ID_KEY = 'auri/toolCallId'`; 13 also adds held-prompt members to 10's `acp-fold.ts`.
  - `main/acp-fake-agent.test.ts` (14): the end-to-end test through the real session host.
- `scripts/fake-acp-agent.mjs` (09): the app's own fake agent, `--plain` or Auri's dialect.

Modified (owner task): `src/contracts/session-host.ts`, `session-host-protocol.ts`, `src/session-host/process-table.ts`
(01, with one field on `CLAUDE_IDLE_RULE` in `claude-code/main/claude-launch.ts` and `FAKE_IDLE_RULE` in
`src/shared/fake-agent-harness.ts`); `src/plugins/claude-code/main/*` except `claude-launch.ts`, `scripts/check-layers.mts`
(02, then 10 adds the `acp` plugin's extras), `src/plugins/managers/main/manager-controls.ts` (02);
`src/plugins/chat/page/start-prompt*.ts`, `chat/manifest.ts` setting text (03); `chat/page/clear-commands.ts`,
`chat/page/slash-commands.ts` (04); `agent-plugin/scripts/relay/relay.py` and README,
`claude-code/main/claude-launch.ts` and `claude-code-harness.ts` (05, after 01 and 02); `scheduling/main/start.ts` (06); `src/contracts/processes.ts`,
`src/main/processes/`, the fake runners (07); `src/plugins/manifests.ts` (08 lists the bare manifest, 12 its `realHarnessPluginIds`, 14
`withoutRealHarnessPlugins`), `main.ts`, `README.md`, `AGENTS.md`, the `sessionId` comment in `src/contracts/agent.ts`
(12); `selftest-config.ts`, `src/plugins/acp/contract.ts` (fake entries), `scripts/drive-args.mts`,
`scripts/check-layers.mts`, `.agents/skills/drive/SKILL.md` (14);
`src/main/run-mode.ts`, `src/main/main.ts` (14).

Boundary rules: `src/plugins/acp/` imports only `src/contracts`, `src/shared` and contracts of plugins in its
manifest; no plugin imports another harness plugin; `src/shared/hosted-agent/` gets a `CORE_LAYERS` entry in
`scripts/check-layers.mts` (02) as main-side only, no electron import. Every task with an app-code change adds its
`CHANGELOG.md` line under `## Unreleased` (Bookkeeping).

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the task document in
> the same change. The run is done when every box is ticked.

Critical path: 02 → 10 → 12 → 13 → 14 → 15 → 16

### Wave 1
- [ ] [Idle rule: dotted keys and the response part](01-idle-rule-response.md)
- [ ] [Shared hosted-agent parts](02-shared-hosted-agent.md)
- [ ] [Agents in the Profile step](03-profile-step-agents.md)
- [ ] [Per-agent clear aliases](04-clear-aliases-per-agent.md)
- [ ] [Scheduling controls by the task's harness](06-scheduling-controls.md)
- [ ] [findProgram for an agent's command](07-find-program.md)
- [ ] [ACP wire: framing, types, client](08-acp-wire.md)
- [ ] [Fake ACP agent](09-fake-acp-agent.md)

### Wave 2
- [ ] [Relay harness marker](05-relay-harness-marker.md) — after 01, 02
- [ ] [ACP decoder and fold](10-acp-fold.md) — after 02, 08
- [ ] [Outside a session, and the controls store](11-acp-outside.md) — after 07, 08

### Wave 3
- [ ] [ACP plugin and harness, plain path](12-acp-harness.md) — after 01, 02, 05, 07, 08, 10, 11

### Wave 4
- [ ] [Auri's dialect](13-auri-dialect.md) — after 12

### Wave 5
- [ ] [The acp-fake drive harness and the end-to-end test](14-acp-fake-drive.md) — after 09, 12, 13

### Wave 6
- [ ] [Doc re-read](15-doc-re-read.md) — after 01–14

### Wave 7
- [ ] [Final verification](16-final-verification.md) — after 01–15

## Run log

Review base: <sha, written by wigley:make at preflight>

### Groups
### Contract changes
### Rulings
### Review rounds
### Test gate
