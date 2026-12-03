# 09 — Fake ACP agent

Status: not started
Type: Task
Rung: deep · a new wire peer with a timed turn queue, a cancel that races the running turn and a held compaction, permission waits, a stdin end that drains stdout, and a persisted store, which tasks 12 and 14 run as the agent (concurrency and lifecycle)
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `scripts/fake-acp-agent.mjs`
- test `scripts/fake-acp-agent.test.mts`

Bookkeeping: `CHANGELOG.md` under `## Unreleased` › `### Added`: "`scripts/fake-acp-agent.mjs`, the app's own fake ACP
agent for tests and drive runs: plain ACP with `--plain`, else Auri's dialect."

Read first: `docs/features/acp-adapter/design.md` § Testing, § A process and its session id, § Turns and the session
host; Auri's `acp.md` (`~/Documents/ai/wigley-harness/docs/reference/acp.md`, on the `ai` repo's `main`) whole; R22 §§ 2–6;
`src/shared/fake-agent-harness.ts` about lines 70–130 (measured at plan time), the `fake:` commands this script
mirrors.

Consumes: nothing from another task. The script imports only Node's built-in modules (`node:readline`, `node:fs`,
`node:crypto`, `node:path`). It does not import `src/`: it is a stand-in for an agent the app does not build, so it
speaks the wire from `acp.md` and R22 directly, and a shared type would let the fake and the adapter agree on a
mistake.

Produces (the script's command line and wire; tasks 12 and 14 run it as `process.execPath` with
`[<repo>/scripts/fake-acp-agent.mjs, ...args]`):
- `node scripts/fake-acp-agent.mjs` speaks ACP v1 with Auri's dialect; `--plain` speaks plain ACP; `--store <file>`
  keeps sessions in `<file>` and advertises `session/load` and `session/list`. The flags combine in any order.
- The prompt texts in the Commands table below, matched on the prompt's text trimmed of whitespace at both ends.

Decisions:
- **Framing.** One JSON-RPC 2.0 message per stdout line, `JSON.stringify` and `\n`; stdout carries nothing else (no
  `console.log`). Diagnostics go to stderr, one line each, prefixed `fake-acp-agent: `. stdin is read line by line
  with `node:readline`; an empty line is skipped; a line that is not JSON is answered `{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}`.
- **Arrival order.** Every line is handled in arrival order and at once, except a prompt's turn: turns run one at a
  time from a queue, each step `STEP_MS = 5` ms after the one before (`setTimeout`), so a `session/cancel` or a
  permission answer that arrives mid-turn is read while the turn runs. `initialize`, `session/new` and the first
  `session/prompt` written together, before any reply is read, work: `session/new` is handled when its line is read,
  which is before the prompt's turn takes its first step.
- **Requests before `initialize`** other than `initialize` answer -32600 `Invalid request: initialize first`. An
  unknown request method answers -32601 `Method not found: <method>`. An unknown notification, and a response whose
  id the agent never sent, are ignored.
- **stdin end.** On stdin's `close`: a running turn answers its prompt `{"stopReason":"cancelled"}`, every queued
  prompt answers the same, and the process exits 0 once stdout has drained (`process.stdout.write('', () =>
  process.exit(0))`). Before any `session/new` it exits 0 at once (acp.md § Process).
- **The world ends with stdin open (Auri mode only).** A prompt whose text is `/quit` or `/exit` runs as a turn in
  its queue place: `_auri/line taken`, `user_message_chunk` with the command text, `_auri/activity working`, the
  response `{stopReason: 'end_turn'}`, `_auri/activity idle`. Then every prompt still queued gets `_auri/line
  dropped` and answers `cancelled`, every later `session/prompt`, `_auri/steer` and `_auri/compact` answers -32002
  `Session ended` with `data: { sessionId }`, and the process exits 0 once stdout has drained. The fake has no
  fault, so it never exits 2. Plain mode treats `/quit` and `/exit` as any other text.
- **Agent request ids** are numbers counting from 1 (`session/request_permission` only), so a test sees the client
  keep the agent's id space apart from its own `a<n>` ids.
- **initialize** answers `{ protocolVersion: 1, agentInfo, agentCapabilities, authMethods }` whatever version the
  client asks for (acp.md § Wire). Per mode:

  | Field | Auri (default) | `--plain` |
  |---|---|---|
  | `agentInfo` | `{ name: 'fake-auri', title: 'Fake Auri', version: '1.0.0' }` | `{ name: 'fake-acp', title: 'Fake ACP agent', version: '1.0.0' }` |
  | `loadSession` | true with `--store`, else false | the same |
  | `promptCapabilities` | `{ image: false, audio: false, embeddedContext: false }` | `{ image: true, audio: false, embeddedContext: false }` |
  | `sessionCapabilities` | `{ systemPrompt: {} }`, plus `list: {}` with `--store` | `{}`, plus `list: {}` with `--store` |
  | `agentCapabilities._meta` | `{ auri: { extensions: 1, controls: { modes, configOptions } } }` (Auri's below; acp.md § Session puts both under `agentCapabilities._meta.auri`, and tasks 11 and 13 read them there) | none |
  | `authMethods` | `[{ type: 'terminal', id: 'auri-auth-add-anthropic', name: 'Sign in', args: ['auth', 'add', 'anthropic'] }]` when the client's `clientCapabilities.auth.terminal` is true, else `[{ id: 'auri-auth-add-anthropic', name: 'Sign in', description: 'Run auri auth add anthropic' }]` | `[{ id: 'fake-login', name: 'Fake login', description: 'Signs in to the fake agent' }]` |

- **Controls.** Auri: `modes = { currentModeId: 'auto', availableModes: [{ id: 'auto', name: 'Auto' }], _meta: { auri:
  { role: 'permissionMode' } } }`; `configOptions = [{ id: 'model', name: 'Model', category: 'model', type: 'select',
  currentValue: 'fake-model', options: [{ value: 'fake-model', name: 'Fake model' }] }, { id: 'effort', name:
  'Effort', category: 'thought_level', type: 'select', currentValue: 'medium', options: [{ value: 'medium', name:
  'Medium' }] }]`. Plain: `modes = { currentModeId: 'default', availableModes: [{ id: 'default', name: 'Ask first' },
  { id: 'auto', name: 'Auto' }] }`; `configOptions` = model with options `fake-small` (`Fake small`) and `fake-large`
  (`Fake large`), current `fake-small`, and effort (`thought_level`) with options `low` (`Low`) and `high` (`High`),
  current `low`. Auri answers `session/set_mode` and `session/set_config_option` with -32602 `Changing controls is
  not served yet` (acp.md § Controls). Plain answers `session/set_mode {modeId}` with `{}` for a listed mode and
  `session/set_config_option {configId, value}` with `{ configOptions }` (the full list, that value now current) for
  a listed option and value; anything else -32602.
- **session/new.** `cwd` must be an absolute path, else -32602. Auri mode also checks, per acp.md § Session:
  `fs.realpathSync(cwd)` equals `fs.realpathSync(process.cwd())`, else -32602; `systemPrompt.mode` other than
  `append` gets -32602; `_meta.auri.modeId`, when given, must be `auto`, else -32602; a second `session/new` gets
  -32602 `One process holds one session`. The session id is `_meta.auri.sessionId` when Auri mode gets one, else
  `fake-` + `crypto.randomUUID()`; plain mode always mints its own and accepts any number of `session/new` calls, each
  making the new session the active one (the adapter's `/clear` for a plain agent). The response is `{ sessionId,
  modes, configOptions }`. Right after it, one `available_commands_update` goes out: `availableCommands: [{ name:
  'help', description: 'Shows help', input: null }, { name: 'compact', description: 'Compacts the session', input:
  null }]`. Every later notification names the active session's id.
- **session/prompt** for a session id that is not the active one answers -32002 `Unknown session` with `data: {
  sessionId }`. In Auri mode the prompt's text is its text blocks joined with `\n`, a resource_link adding its `uri`
  (acp.md § A turn). In plain mode the prompt's text is its last text block's text only: a plain agent has no
  `systemPrompt`, so the adapter puts its instructions in a text block before the user's text (08's
  `promptParams`), and the fake must still match the user's command after it. The fake does not read the
  instructions marker. Every use below of "the prompt's text" (the command match, the reply, the store's title and
  recorded chunk) is this text. In Auri mode
  the line id is `_meta.auri.lineId`, else `line-<n>`; an empty joined text, or a `lineId` already pending (queued or
  running), answers -32602.
- **Turn frame (Auri mode only).** A turn opens with `_auri/line {sessionId, lineId, state: 'taken'}`, then right
  after it `user_message_chunk {content: {type: 'text', text}, messageId: lineId}`, then `_auri/activity {sessionId,
  turnId, activity: 'working', detail: ''}`, and closes with the prompt's response, then `_auri/activity {sessionId,
  turnId, activity: 'idle', detail: ''}`. `turnId` is `turn-<n>`, one counter per process, the same on every
  activity of one turn. While a permission request waits, `_auri/activity` reads `waiting`, then `working` once
  answered. A `user_message_chunk` echo goes out only right after a `_auri/line taken`; a dropped line's text is
  never sent. A tool call still open when its turn ends (cancelled) gets `tool_call_update {toolCallId, status:
  'failed'}` before the response and the idle activity. Plain mode sends none of the `_auri/` lines.
- **Reply.** Every turn that the table does not end otherwise sends the reply `Fake reply: <text>` as two
  `agent_message_chunk`s, `Fake reply: ` then `<text>`. Auri mode gives both chunks `messageId: m<n>` (one counter per
  process) and then sends `_auri/message_completed {sessionId, messageId, text: 'Fake reply: <text>'}`; plain mode
  sends no `messageId`, so the adapter's per-turn grouping is what a plain test exercises. Then `usage_update {used:
  1200, size: 200000, cost: {amount, currency: 'USD'}}`, then the response `{stopReason: 'end_turn'}`. `amount` is
  `n / 100` (so 3 Replies give `0.03`, not `0.030000000000000002`), where `n` is the number of Replies this process
  has sent, this one included: a turn that sends no Reply (`/clear`, `fake: fail`, `fake: hold`, a cancelled turn) does
  not count, and a steered `turnStarted` turn that sends a Reply counts.
- **Commands** (`<k>` counts per process; "reply" is the Reply above; `[A]` lines go out in Auri mode only):

  | Text | Updates between the turn frame's open and the response |
  |---|---|
  | any other text | reply |
  | `fake: thought` | `agent_thought_chunk` `Thinking it over.` (`[A]` `messageId: t<k>`), then reply |
  | `fake: tool` | `tool_call {toolCallId: 'call-<k>', name: 'Bash', title: 'Run echo hi', kind: 'execute', status: 'in_progress', rawInput: {command: 'echo hi'}}` (`[A]` `_meta: {auri: {agentId: 'main'}}`), `tool_call_update {toolCallId, status: 'completed', content: [{type: 'content', content: {type: 'text', text: 'hi'}}]}`, reply |
  | `fake: edit` | `tool_call {toolCallId: 'call-<k>', name: 'Write', title: 'Write fake-edit.txt', kind: 'edit', status: 'in_progress', locations: [{path: <cwd>/fake-edit.txt}], rawInput: {file_path: <same path>, content: 'fake'}}`, `tool_call_update {toolCallId, status: 'completed', content: [{type: 'diff', path: <same path>, oldText: null, newText: 'fake'}]}`, reply. It writes no file. |
  | `fake: permission` | `tool_call {toolCallId: 'call-<k>', name: 'Bash', title: 'Run rm -rf build', kind: 'execute', status: 'pending', rawInput: {command: 'rm -rf build'}}`; the request `session/request_permission {sessionId, toolCall: {toolCallId, name: 'Bash', title: 'Run rm -rf build', kind: 'execute', rawInput}, options: [{optionId: 'allow', name: 'Allow', kind: 'allow_once'}, {optionId: 'reject', name: 'Reject', kind: 'reject_once'}]}`; then on `selected allow`: `tool_call_update {status: 'completed', content: text 'removed'}` and the reply; on `selected reject`: `tool_call_update {status: 'failed', content: text 'refused'}` and the reply; on `cancelled` or a `session/cancel`: `tool_call_update {status: 'failed'}` and the response `{stopReason: 'cancelled'}` |
  | `fake: hold` | nothing; the turn stays open until `session/cancel` or stdin's end, then the response `{stopReason: 'cancelled'}` |
  | `fake: fail` | no updates; the response is the error `{code: -32603, message: 'Fake turn failed', data: {exitReason: 'Failed'}}` |
  | `fake: compact` | `compaction_update {compactionId: 'c<k>', status: 'in_progress'}` (`[A]` `_meta: {auri: {trigger: 'harness'}}`), `compaction_update {compactionId, status: 'completed'}` (`[A]` `_meta: {auri: {trigger: 'harness', rowsBefore: 40, rowsAfter: 4, durationMs: 5}}`), reply |
  | `fake: plan` | `plan {entries: [{content: 'Read the code', priority: 'high', status: 'completed'}, {content: 'Write the fix', priority: 'medium', status: 'in_progress'}]}`, reply |
  | `fake: agents` | `subagent_update {sessionId: 'sub-<k>', title: 'Explorer', description: 'Looks around', state: {state: 'running'}}`, `subagent_update {sessionId: 'sub-<k>', title: 'Explorer', description: 'Looks around', state: {state: 'idle', stopReason: 'end_turn'}}`, reply |
  | `fake: notice` | `notice {severity: 'warning', title: 'Fake warning', description: 'Something to know'}`, reply |
  | `fake: retry` | `[A]` `agent_message_chunk` `Draft` under `messageId: m<n>`, `_auri/stream_discarded {sessionId, messageId: m<n>}`, then the reply under `m<n+1>`. Plain mode treats it as any other text. |
  | `fake: end` | the process exits 0 at once, answering nothing (a CLI that ends on its own) |
  | `/clear` | `[A]` `_auri/session_started {sessionId: <new fake- id>, previousSessionId: <old>}`, then the response `{stopReason: 'end_turn'}` (no reply); every later line names the new id. Plain mode treats it as any other text. |

- **Auri queueing and steering** (acp.md § A turn). A prompt that arrives while a turn runs waits in the queue; its
  response comes after its own turn. `_auri/steer {sessionId, lineId?, text, mode?}`: a missing `mode` means
  `steer`, `redirect` is treated as `steer`, and a missing `lineId` is minted as `line-<n>`; empty `text`, a `mode`
  other than `steer` or `redirect`, or a `lineId` already pending answers -32602. While a turn runs it answers
  `{delivery: 'queued'}`, then at once sends `_auri/line {lineId, state: 'taken'}` and `user_message_chunk` with that
  text; the running turn goes on as it was. With no turn running it answers `{delivery: 'turnStarted'}` and runs
  `text` as a turn in the queue, whose frame and updates match a prompt's, with no prompt response.
  `session/cancel {sessionId}` for the active session ends the running turn (its prompt answers `cancelled`) and
  drops every queued prompt: each answers `cancelled` and, in Auri mode, gets `_auri/line {lineId, state:
  'dropped'}` first. A `session/cancel` naming another session id is ignored. `_auri/compact {sessionId}` answers
  `{}` when no turn runs, then sends the two `compaction_update`s of `fake: compact` with `trigger: 'app'`, `STEP_MS`
  apart; while a turn runs it answers -32602. The requested compaction holds the queue: a `session/cancel` while it
  runs does not stop it (it still ends `completed`), and a prompt sent while it runs waits and starts after the
  `completed` update. Plain mode answers every `_auri/` request -32601 and ignores every `_auri/` notification.
- **Store (`--store <file>`)**, kept because task 14's drive harness lists and resumes sessions on the fake and it
  costs about forty lines. The file holds `{ sessions: [{ sessionId, cwd, title, updatedAt, updates }] }`; a missing
  file reads as no sessions. `updates` holds, in order, every `session/update` `update` object the session sent,
  with each prompt recorded as a `user_message_chunk` of its text. `title` is the first prompt's text cut to 40
  characters. Before each write the script makes the file's folder (`fs.mkdirSync(path.dirname(file), { recursive:
  true })`), since task 14 points `--store` into a fresh run home where `.fake-acp/` does not exist yet. The file is
  written with `fs.writeFileSync` after every response to `session/new`, `session/load` and `session/prompt`. `session/list {cwd?}` answers `{ sessions: [{ sessionId, cwd, title, updatedAt }] }`, those
  whose `cwd` equals the given one when given, newest `updatedAt` first, with no `nextCursor`. `session/load
  {sessionId, cwd}` answers -32002 `Unknown session` with `data: { sessionId }` for an id not stored; else it sends
  each stored update as a `session/update`, then answers `{ modes, configOptions }`, and that session is the active
  one. Without `--store`, `session/load` and `session/list` answer -32601 (an un-advertised method, R22 § 6).
- **authenticate {methodId}** answers `{}` for a listed method id, else -32602. `logout` answers -32601 (neither mode
  advertises `auth.logout`).

GIVEN `node scripts/fake-acp-agent.mjs --plain` WHEN `initialize`, `session/new` and `session/prompt` with text
`hello` are written before any reply is read THEN stdout holds, in order, the `a1` result, the `a2` result with a
`fake-` id, `available_commands_update`, two `agent_message_chunk`s, `usage_update` and the `a3` result `{stopReason:
'end_turn'}`, and nothing else.
GIVEN Auri mode and a held turn WHEN `session/cancel` is written THEN the prompt answers `cancelled`, then
`_auri/activity idle` follows, and the process keeps running.

Tests (`scripts/fake-acp-agent.test.mts`; a helper spawns `process.execPath` with the script's path and the row's
args in a fresh `fs.mkdtempSync` folder as `cwd`, writes lines, and collects stdout lines, each parsed; every test
ends stdin and awaits exit; each line the helper reads is asserted to parse as JSON with `jsonrpc: '2.0'`):
- `fakeAcpAgent_PipelinedStart_AnswersInOrder: $mode` — rows `plain` (`--plain`) and `auri` (no flag, `session/new`
  carries `_meta: {auri: {sessionId: 'u-1'}}`); the three requests written at once; asserts the order of tags
  (`r:<id>` for a result, `u:<sessionUpdate>`, `x:<method without _auri/>`):
  plain `r:a1, r:a2, u:available_commands_update, u:agent_message_chunk, u:agent_message_chunk, u:usage_update, r:a3`;
  auri `r:a1, r:a2, u:available_commands_update, x:line, u:user_message_chunk, x:activity, u:agent_message_chunk,
  u:agent_message_chunk, x:message_completed, u:usage_update, r:a3, x:activity`; the auri `a2` result's `sessionId` is
  `u-1`, the plain one matches `/^fake-/`, and both `a3` results are `{stopReason: 'end_turn'}`.
- `fakeAcpAgent_Commands_EmitTheirUpdates: $mode $text` — `it.each` over both modes × the table's texts but `fake:
  hold`, `fake: permission`, `fake: end` and `/clear`; each row asserts the tag list between the turn frame's open
  and the response, as the Commands table writes it (Auri rows include the `[A]` lines; plain rows of `fake: retry`
  read as any other text), and the response (`r:end_turn`, or for `fake: fail` the error code -32603 with `data:
  {exitReason: 'Failed'}`).
- `fakeAcpAgent_Permission_AnswerDecidesTheTool: $answer` — plain mode; rows `selected allow` → last tool update
  `completed`, response `end_turn`; `selected reject` → `failed`, `end_turn`; `cancelled` → `failed`, `cancelled`.
  The request's id is the number `1`.
- `fakeAcpAgent_Cancel_StopsTheTurnAndDropsTheQueue` — Auri mode: prompts `fake: hold` (a3) and `hi` (a4), then
  `session/cancel`: a3 answers `cancelled`; `_auri/line {lineId of a4, state: 'dropped'}` comes before a4's
  `cancelled`, and no `user_message_chunk` ever carries `hi`; a later prompt `again` runs to `end_turn`. A
  `session/cancel` naming session `other` during a second `fake: hold` changes nothing: no line follows within 50 ms.
- `fakeAcpAgent_PermissionCancel_FailsTheOpenToolBeforeIdle` — Auri mode, `fake: permission`, then `session/cancel`:
  the tags after the request read `u:tool_call_update` (status `failed`), `r:<prompt id>` (`cancelled`),
  `x:activity` (`idle`).
- `fakeAcpAgent_Activity_CarriesOneTurnIdPerTurn` — Auri mode, prompts `one` and `two`: every `_auri/activity` of the
  first turn has `turnId: 'turn-1'`, every one of the second `turnId: 'turn-2'`.
- `fakeAcpAgent_Quit_EndsTheWorldWithStdinOpen: $command` — Auri mode, rows `/quit` and `/exit`: after `session/new`,
  the prompts a3 = the command and a4 = `queued` are written in one write. a3 answers `end_turn` after `_auri/line
  taken` and a `user_message_chunk` with the command text; a4 gets `_auri/line dropped` and answers `cancelled`; the
  process exits 0 while the test still holds stdin open. The -32002 answer to a later request is not tested: the
  process exits as soon as its pending responses are out, so a later line races the exit.
- `fakeAcpAgent_StdinEnd_AnswersAndExitsZero` — a held turn, then stdin ends: the prompt answers `cancelled` and the
  exit code is 0; a second run that ends stdin right after `initialize` exits 0 with one stdout line.
- `fakeAcpAgent_AuriRefusals_AnswerTheirCodes: $label` — Auri mode rows: a second `session/new` → -32602; `session/new`
  with `cwd` another folder → -32602; `_meta.auri.modeId: 'default'` → -32602; `session/set_config_option` → -32602;
  `_auri/compact` during `fake: hold` → -32602; `session/prompt` naming session `nope` → -32002 with `data: {sessionId:
  'nope'}`; `session/prompt` with text `   ` → -32602; `session/prompt` with `_meta.auri.lineId: 'L1'` while a
  `fake: hold` prompt with that line id runs → -32602; `_auri/steer` with text `` → -32602; `_auri/steer` with mode
  `shout` → -32602; `_auri/steer` with `lineId: 'L1'` while `L1` runs → -32602; `session/new` before `initialize` →
  -32600; `foo/bar` → -32601; `session/set_mode` → -32602; `session/new` with `cwd` `rel/path` → -32602; `session/new`
  with `systemPrompt.mode: 'override'` → -32602; `authenticate` with `methodId: 'auri-auth-add-anthropic'` → `{}`;
  `authenticate` with another id → -32602; `logout` → -32601; the line `not json` → the -32700 error with `id: null`;
  an empty line → no answer (the next request's answer is the next stdout line).
- `fakeAcpAgent_PlainRequests_AnswerTheirCodes: $label` — plain mode rows: `session/set_mode {modeId: 'auto'}` → `{}`;
  `session/set_mode {modeId: 'nope'}` → -32602; `session/set_config_option {configId: 'model', value: 'fake-large'}`
  → `{ configOptions }` whose model option reads `currentValue: 'fake-large'`; `session/set_config_option` with value
  `nope` → -32602; `authenticate {methodId: 'fake-login'}` → `{}`; `authenticate` with another id → -32602; `logout`
  → -32601; `_auri/steer` → -32601; a second `session/new` → a new `fake-` id, and a later `session/prompt` naming the
  first id → -32002 `Unknown session`; `session/new` with `cwd` `rel/path` → -32602.
- `fakeAcpAgent_PlainInstructions_MatchesTheLastTextBlock` — plain mode, a first prompt whose blocks are a text block
  `Rules` (with `_meta: {'auri-app/instructions': true}`) and a text block `fake: tool`: the `fake: tool` updates go
  out, and the reply reads `Fake reply: fake: tool`.
- `fakeAcpAgent_End_ExitsAnsweringNothing: $mode` — both modes, prompt `fake: end`: the process exits 0 with stdin
  still open, and no stdout line answers the prompt's id.
- `fakeAcpAgent_Flags_CombineInAnyOrder: $args` — rows `['--plain', '--store', <file>]` and `['--store', <file>,
  '--plain']`: `initialize` reads `agentInfo.name: 'fake-acp'` and `loadSession: true`.
- `fakeAcpAgent_Steer_QueuedOrTurnStarted: $label` — rows "steer during a turn" (`fake: hold` runs; `{sessionId,
  lineId: 'S1', text: 'more', mode: 'steer'}` → `{delivery: 'queued'}`, then `_auri/line {lineId: 'S1', state:
  'taken'}` and `user_message_chunk` `more`), "no mode or line id during a turn" (`{sessionId, text: 'more'}` →
  `queued`, the taken line's id matches `/^line-/`), "redirect during a turn" (mode `redirect` → `queued`), "no turn"
  (`{sessionId, text: 'more'}` → `{delivery: 'turnStarted'}`, then a turn frame and the reply `Fake reply: more`).
- `fakeAcpAgent_RequestedCompaction_OutlastsCancel` — Auri mode, idle session: `_auri/compact`, then at once
  `session/cancel` and a prompt `after`: `{}` answers the compact; the second `compaction_update` reads `completed`
  with `trigger: 'app'`; the `after` turn's `_auri/line taken` comes after it, and `after` answers `end_turn`.
- `fakeAcpAgent_Clear_ReportsTheNewSession` — Auri mode, `/clear`: `_auri/session_started` carries `previousSessionId`
  = the first id and a new `sessionId`; the prompt answers `end_turn`; the next prompt's updates name the new id.
- `fakeAcpAgent_Plain_SendsNoExtension` — plain mode runs `fake: tool`, `fake: compact` and `fake: retry`; no stdout
  line has a `method` starting `_auri/`, and no object anywhere in any line has a key `auri` (a deep walk).
- `fakeAcpAgent_Store_ListsAndLoadsAfterRestart` — plain mode with `--store <tmp>/store.json`: a session with prompts
  `first` and `second`, stdin ended; a second process with the same store: `session/list` returns that session with
  title `first`; `session/load` replays `user_message_chunk first`, the two reply chunks and `usage_update` for
  `first`, then those for `second`, then answers `{modes, configOptions}`; `session/load` of `nope` answers -32002.
- `fakeAcpAgent_Store_MakesAMissingFolder` — `--store <tmp>/a/b/store.json` with `<tmp>/a` absent: `session/new`
  answers, and the file exists afterwards with that session.

Done when: `npm run lint` passes (the boundary scan reads `scripts/`, so the script names no user's path). The test
gate runs `scripts/fake-acp-agent.test.mts`.

Deferred to 16: none (14's drive harness runs this script; 16 collects that check).

Commit: one commit for the group.

## Proof
