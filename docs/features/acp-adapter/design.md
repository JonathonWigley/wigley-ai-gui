# ACP adapter: design

Planned in `acp-adapter`, not built yet: the whole design. The plan is `plan-acp-adapter/`, parked until Auri's ACP
server (harness entry 1.8) is built.

**Contents**

- **Intent** — Auri and other ACP agents beside Claude Code, chosen per session.
- **The `acp` plugin** — one plugin, one harness per configured agent.
- **The wire** — the ACP version, the framing, and Auri's extensions as a dialect.
- **A process and its session id** — the spawn, the opening lines, and `/clear`.
- **Turns and the session host** — the idle rule's response part, steering and cancel.
- **What the adapter folds** — session updates into chat entries and agent events.
- **Permissions** — answering `session/request_permission` on the pipe.
- **Controls** — config options by category, and controls before a session.
- **The app's tools in an ACP session** — the `auri` MCP server in `session/new`.
- **Outside a session** — listing, history, sign-in and the one-shot ask.
- **Shared hosted-session parts** — what the Claude adapter and the ACP adapter share.
- **Claude assumptions outside the adapters** — the relay's harness marker and what stays Claude's.
- **Testing** — scripted lines through the fake host, and a fake ACP agent process.
- **Preconditions** — what each part waits on in Auri's ACP server.
- **Rejected**

## Intent

The Agent Client Protocol (ACP) is a JSON-RPC protocol between a client and an agent. The app is the client. Auri
(`~/Documents/ai/wigley-harness`) and Codex, opencode and Gemini CLI are agents that speak ACP. One adapter behind
`AgentHarness` runs any of them as a session beside Claude Code. Every new session picks its agent, so a problem in
one agent never blocks work (`agent-harnesses/design.md` § Profiles and the agent of a session). Auri is the agent
the app is built for, and its own extension messages get it the views a plain ACP agent leaves empty.

## The `acp` plugin

- The built-in plugin `acp` holds the adapter. Its setting `acp.agents` lists the agents, one entry each:
  - `id`: the harness id. Saved sessions and relay hellos carry it.
  - `label`
  - `command` and `args`: the launch, such as `auri` `["acp"]`.
  - `profileEnv`: the environment variable that points the agent at a profile's config folder, such as `AURI_HOME`.
  - `profiles`: `{ name, configDir }`. Each profile name is unique across every harness.
  - `dialect`: the extension namespace the entry speaks (`auri`), or null for plain ACP. Calls outside a session
    (sign-in status, the one-shot ask) read it, since they open no ACP connection.
- Auri is the built-in first entry: id `auri`, label `Auri`. The user adds other agents in the setting, with no
  code.
- The plugin registers one `AgentHarness` per entry through `services.agentHarnesses`. A changed setting refreshes
  each registration. It also adds and removes harnesses as entries come and go, which takes chat's reload path
  (`agent-harnesses/design.md` § A harness reloading).
- `command` is a program name or a path. The plugin resolves it through `ProcessRunner.findProgram`, the same PATH
  and PATHEXT lookup `resolveProgram` runs for the platform's named programs, so a bare `auri` finds the login shell's
  PATH and a `.cmd` starts through `cmd.exe` on Windows. A command not found rejects the start, naming the agent and
  its `acp.agents` entry.
- `acp` is a real harness plugin, so fake runs leave it out (`realHarnessPluginIds`).
- `/clear` aliases are per agent: an agent's aliases show and run only in that agent's sessions. Auri takes `/clear`
  itself. For an agent that has no clear of its own, the adapter makes `/clear` start a new `session/new` in the same
  process.

## The wire

- ACP v1 (`protocolVersion: 1`), pinned to the schema tag `schema-v1.35.0`, which the plugin names in one constant.
  The adapter writes its own JSON-RPC framing and ACP types against that schema and uses no ACP SDK package. The
  harness side does the same. The pinned schema is research R22
  (`wigley-agents/research/reports/2026-12-02-acp-wire-schema/` in the `ai` repo) and the client-side shapes R23
  (`2026-12-02-acp-client-side-wire/`).
- Auri's side of the wire is `wigley-harness/docs/reference/acp.md` in the `ai` repo's `main`: the one
  source for every `_auri/` method and `_meta.auri` field this doc names. One Auri process holds one ACP session, so a
  second `session/new` answers -32602 and Auri's `/clear` goes as prompt text.
- One message per line on stdin and stdout. stderr is the agent's log. The adapter's request ids are strings
  (`"a1"`, `"a2"`, …), which the host's idle rule needs (below).
- `initialize` declares the client capabilities the adapter folds: plans, notices, compaction and subagent updates.
  The adapter declares no `fs` and no `terminal` capability, so the agent keeps file and shell work in its own
  process. It declares `auth.terminal`, so the agent's `authMethods` offer a terminal command (Auri's is
  `{type: "terminal", args: ["auth", "add", "anthropic"]}`), which sign-in names for the user to run (§ Outside a
  session). Elicitation
  stays off: asks arrive only as `session/request_permission`.
- **Dialects.** An entry's `dialect` turns on that namespace's dialect in a session once the agent's `initialize`
  response also advertises it under `_meta` (`_meta.auri.extensions`): extra lines folded, and extra requests sent.
  An entry whose agent advertises nothing runs plain, and the adapter logs the mismatch. Auri's dialect is `_auri/`.
  Every other agent gets plain ACP: a chat with tool calls, permissions and controls, while the views that need
  Auri's events (agents, compaction rows) stay empty. Standard ACP messages are always preferred, and a dialect
  covers only what ACP has no message for.

## A process and its session id

- One agent process per app session, started by the session host with `cwd` set to the project folder. The env
  carries `WIGLEY_SESSION_ROW`, the endpoint folder and `profileEnv` set to the profile's config folder.
- The contract's `events.sessionId` is the first event of every start, and a prepared run writes its first message
  blind into the spawn's stdin. Each agent kind meets both rules this way:
  - **Auri** takes the session id from the client: `session/new` carries `_meta.auri.sessionId`. The adapter mints a uuid, the
    same as for Claude. A live start and a prepared run write `initialize`, `session/new` and the first
    `session/prompt` together.
  - **A plain ACP agent** mints its own id. On a live start, the adapter holds every emission until the
    `session/new` response arrives. It then emits `sessionId` and sends the first message. A row that was started
    under an id takes the agent's id. `prepareRun` rejects: a scheduled run needs an agent that takes the client's
    id, and the rejection names the agent.
- Resume uses `session/load`, which replays history as updates before it answers. It is offered when the agent
  advertises `loadSession`, and the harness reports `resume` from the same capability.
- `AgentStart.instructions` go in `session/new`'s standard `systemPrompt` (append) when the agent advertises the
  `systemPrompt` session capability. Auri does. An agent without it gets them as a text block before the first
  prompt's text.
- `/clear` in Auri swaps the session inside the process: `_auri/session_started {sessionId: new, previousSessionId}`. The
  adapter reports the new id as the session's id, the same way the Claude adapter handles `/clear`.

## Turns and the session host

- The host's `IdleRule` gains a **response part**. A stdin line whose `method` is in a named list opens a message
  under its `id`. A stdout line with no `method` whose `id` names an open message closes it. Lines that carry a
  `method` never close one, because the agent's own requests (`session/request_permission`) have their own id space.
  This change bumps the session-host protocol to 7.
- A plain ACP agent's rule: `session/prompt` opens a turn, and its response closes it.
- Auri's rule reads every turn from `_auri/activity`. `working` opens a turn and `idle` closes it, prompted or not,
  so it also covers a background subagent reporting. The activity sits in the nested `params.activity`, so the
  rule's keys gain dotted paths. `waiting` shows that an ask is pending.
- `interrupt` sends `session/cancel`. The open prompt answers `cancelled` and the process stays. The contract's
  grace applies, and a second interrupt within the grace ends the process.
- Auri's world can end while stdin is open (a `/quit` or `/exit` line, or a fault): pending prompts answer
  `cancelled`, later requests answer -32002, and the process exits 0, or 2 on a fault. The adapter reads the exit as
  the session's end, as for any agent process, and an exit 2 ends it as failed.
- **Mid-turn send.**
  - Auri takes a line sent with `now` through `_auri/steer {lineId, text, mode: steer}`. It answers `queued` (taken
    at the next iteration boundary), or `turnStarted` when no turn was running. A queued line is a plain
    `session/prompt` carrying `_meta.auri.lineId`: Auri holds it in order, and its response waits until its own turn
    ends. The harness reports `midTurnSend: true` for Auri.
  - A plain ACP agent has no steer, so it reports `midTurnSend: false`, and chat queues a line until the turn ends.
- User line delivery: a line is `received` when it is written.
  - Auri: `_auri/line {lineId, state: taken|dropped}` is the one signal. The line is `sent` on taken and dropped on
    dropped. The echoed `user_message_chunk` is ignored.
  - A plain ACP agent: the line is `sent` when its prompt's turn starts, which is when it is written, since chat
    queues lines until the turn ends.

## What the adapter folds

The adapter has its own decoder and fold, beside the Claude ones and sharing their effect types.

| ACP line | Becomes |
|---|---|
| `agent_message_chunk` / `agent_thought_chunk` | One assistant or thinking entry per `messageId`, which is Auri's stream id. Chunks with no `messageId` make one entry per unbroken run: any other session update ends it, and the next such chunk starts a new entry. `_auri/stream_discarded {messageId}` removes it. Auri's `_auri/message_completed {messageId, text}` makes it final with the full text. A plain agent's entry is final when the next `messageId` starts or when the turn ends. |
| `tool_call` / `tool_call_update` | A tool entry keyed by `toolCallId`. The name comes from the standard `name` field, or from `title` when that is absent, and the agent comes from `_meta.auri.agentId`. Kind, status, input and result follow, and `edit` locations become file-written events. |
| `plan` | A plan entry of kind `<harness id>:plan`. The contract has no plan agent event, so none is sent. |
| `available_commands_update` | `commands` |
| `usage_update` | Usage of the main agent: context tokens and window. Cost is added to the turn result. |
| notice, compaction and subagent updates | Notice entries, compaction entries and agent events |
| `compaction_update` | A compaction entry. Auri's `_meta.auri` gives the trigger (app, manual or harness), the rows before and after, and the duration. `AgentProcess.compact()` sends `_auri/compact`. |
| `session/prompt` response | The result entry: stop reason, and the duration the adapter measured. From 2.1, cost comes from `_meta.auri.costUsd`. An error response (-32603 with `exitReason`) ends the turn as failed. |
| other dialect lines | `_auri/activity`, `_auri/stream_discarded`, `_auri/session_started` and `_auri/line` |

A line the fold doesn't know becomes a `raw` entry, so nothing on the wire is silently lost.

## Permissions

- `session/request_permission` arrives on stdout, keyed by `toolCallId`. The adapter mints the permission entry
  with the shared waiting map and answers on stdin with the chosen option. Allow maps to `allow_once`, deny to
  `reject_once`, and a reason goes in `_meta` where the agent reads one.
- A request still open at cancel or at process end is answered `{"outcome":"cancelled"}`. A request that was open
  when the app detached is asked again on attach, from the replayed log, and the first answer wins.
- A permissive launch for `permissions: 'auto'` picks the agent's auto mode. Until Auri's entry 2.3, `auto` is its
  only mode. The adapter sends `session/new._meta.auri.modeId: "auto"` now, and 2.3 honours it.

## Controls

- Model and effort are config options with category `model` and `thought_level`, set through
  `session/set_config_option`. The permission mode is ACP's mode (or a config option with category `mode`). The
  category is the role the app binds its keys by.
- Before a session starts, `controls(profileDir)` returns the controls without a session:
  - Auri reports them in `initialize`'s `_meta.auri.controls`. The mode's role is `_meta.auri.role: "permissionMode"`. The adapter keeps the last ones per profile, and
    refreshes them on each start.
  - A plain ACP agent gets the last controls it reported on that profile, from the adapter's state file. An agent
    never run on a profile shows no controls.
- `startControls` sets the controls in `session/new`'s follow-up `session/set_config_option` calls. An agent that
  refuses one (Auri answers -32602 until its entry 2.5) keeps its reported value, and the adapter logs the refusal. `capControls`
  uses the shared `capPermission` with the agent's mode order.

## The app's tools in an ACP session

- `session/new` and `session/load` pass one stdio MCP server, `auri`: `python3
  <agentPluginDir>/scripts/relay/relay.py`, with an env array that carries the row id, the endpoint folder, the
  forms deadline and `WIGLEY_AGENT_HARNESS` set to the harness id.
- The relay's hello reads `WIGLEY_AGENT_HARNESS` before its Claude and Codex checks, so sessions looks up the right
  adapter. An ACP adapter's `toolUseIdOf` reads the tool call id from the key its dialect names, which is
  `auri/toolCallId` for Auri. That key is provisional: `acp.md` names no MCP `_meta` key yet, and Auri's MCP stage
  (below) defines it.
- **Known gap:** Auri accepts `mcpServers` and ignores them until it loads MCP servers. Until then the app's tools,
  and its hook-based features, do not reach an Auri session: the checklist gate, the chatroom hooks and the question
  redirect.

## Outside a session

- `listSessions`, `history`, `listProjects`, `sessionName` and `lastUsage` use `session/list` and `session/load` in a
  short-lived process when the agent advertises them. Without them, each returns nothing.
- `accountStatus`, `logIn` and `logOut`:
  - Auri runs `auri auth status --json` and the sign-in commands against the profile's folder. The answer
    `{signedIn, method?, providers[{id, usable, credentials}]}` names no account, so the account view shows signed in
    or out and the method (`api_key` or `o_auth`), with no email or plan. `method` names the kind usable at that
    moment and can change between calls when credentials of mixed kinds rotate, so the adapter reads it on each
    `accountStatus` call and keeps no copy.
  - Sign-in: sign-in runs from the start prompt and the account view,
    before any session terminal exists, and `logIn` reports only a link and takes a code. So Auri's sign-in ends
    with an error naming the command to run in any terminal, `AURI_HOME=<profile dir> auri auth add anthropic` (its
    `authMethods` terminal entry), and a plain agent's names its own `authMethods` terminal command. An in-app
    terminal sign-in is a follow-up.
  - A plain ACP agent reports signed in with no account, since signed out would block every start.
- `ask`: Auri runs the one-shot `auri --prompt "<line>" [--system <text> | --system-file <path>] --no-tools` against
  the profile's `AURI_HOME`, the reply read from stdout (`wigley-harness/docs/reference/commands.md` § `--prompt`).
  - The adapter sends every `PromptOutput` piece but `Reply` to stderr on the command line
    (`--PromptOutput:<Piece>=Stderr`, `Retries` and `Notices` included, as `acp.md` § One-shot asks the caller to),
    so stdout carries the reply alone whatever the profile's settings say, and stderr keeps the lines a rejection
    quotes.
  - Exit 0 is the answer; exit 1 (a turn not completed) and 2 (a failure) reject with stderr's last lines.
  - Instructions longer than a command line go through `--system-file`, written to a temp file the adapter removes.
  - Auri reads a command token wherever a `/<name>` starts the line or follows whitespace
    (`commands.md` § How a line reads), so the adapter rejects a prompt holding such a token rather than send it.
  - A plain ACP agent rejects with a reason that names the agent.
- `planUsage`: no rows. It resolves `{ rows: [], extraUsage: null, at }` and never rejects.
- The outside calls that speak ACP run in the project folder when it exists, else in the home folder. The
  `initialize` result is cached per entry and profile folder while the plugin runs, so the capability gates cost one
  agent process per profile; a changed `acp.agents` entry starts a fresh cache.
- `configRoots`, `installedPlugins` and `projectConfigFolder` come from the dialect: Auri's `.auri` and its
  folders. A plain ACP agent declares none.

## Shared hosted-session parts

The Claude adapter and the ACP adapter share these, moved under `src/shared/hosted-agent/` so that neither plugin
imports the other:

- the pending pipe and the pipe forwarder
- the hosted-session shell: emit after detach, the end, kill and detach order, close waiters, and the permission
  waiting map
- the attach skeleton: host attach, then replay, then `sessionId` first, then effects, then live
- the fold effect types and the replay assembler

Each adapter keeps its own decoder, fold, launch, controls, auth and ask. The refusal text that manager controls
match on ("The agent is working") becomes a shared constant.

## Testing

- The adapter's unit tests feed scripted JSON-RPC lines through `createFakeSessionHost`, the same way the Claude
  adapter's tests do. The idle rule's response part is tested in `process-table.test.ts`.
- `scripts/fake-acp-agent.mjs` is a small script of the app's own that speaks the same wire, Auri's dialect
  included, switched by an argument (`--plain` speaks plain ACP). A test runs it through the real session host, and
  the drive harness name `acp-fake` runs a drive session on it, registered as two `acp.agents` entries (`fake-auri`
  and `fake-acp`). No Auri install is needed for any of it.
- A live check on Auri itself runs once `auri acp` is on the PATH (harness entry 1.8 landed).

## Preconditions

- Auri's ACP server (harness entry 1.8) is needed for the Auri entry's live use. The adapter is built against
  `wigley-harness/docs/reference/acp.md` and the fake agent, so its code waits on nothing; the seam, the shared parts,
  the start-prompt choice, the plain ACP path and the fake agent come first.
- Resume and listing wait on 1.9. Usage, cost and context window wait on 2.1. Setting controls waits on 2.5.
  Permission prompts in Auri wait on 2.3. MCP loading is stage 3.

## Claude assumptions outside the adapters

- The relay's hello reads `WIGLEY_AGENT_HARNESS` first, then its Claude and Codex checks. The Claude adapter sets it
  to `claude` too, so every app-started session names its harness the same way.
- The refusal text that manager controls match is the shared constant (above), not the Claude adapter's wording.
- A drive run takes `--harness acp-fake` beside `fake` and `claude`.
- Out of scope, kept as follow-ups: chat's worktree note reads only tool entries named `Bash`, and the worktree name
  matches only `.claude/worktrees/`.

## Rejected

- **The official ACP TypeScript SDK.** It is a third-party package for framing the app writes in a few hundred
  lines, and the harness side already pins a schema by hand.
- **An Auri-only turn-end notification in place of the idle rule's response part.** Any plain ACP agent would read
  as idle mid-turn, and the host would end it at the keep window.
- **One harness id `acp` for every agent.** Labels, profiles and saved sessions are per harness, and every agent
  would share one label.
