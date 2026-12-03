# 13 — Auri's dialect

Status: not started
Type: Task
Rung: deep · the dialect decides when an Auri line counts as taken or dropped, when a turn is busy and which id the row runs under; a fault shows a lost line as sent or reaps a working session
Wave: 4 · Depends on: 12
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/acp/main/auri-dialect.ts`
- modify `src/plugins/acp/main/acp-idle-rules.ts` (`AURI_IDLE_RULE`)
- modify `src/plugins/acp/main/acp-fold.ts` (task 10's file: `Dialect.holdsUserEntries`, `OpenPrompt.isHeld`,
  `AcpFoldState.reportedActivity`, `releaseHeldPrompt`, and the held-prompt rules below)
- modify `src/plugins/acp/main/acp-harness.ts` (the Auri branches of start, send, compact and prepareRun)
- modify `src/plugins/acp/main/start.ts` (an entry whose `dialect` is `'auri'` gets `AURI_SESSION_DIALECT`)
- test `src/plugins/acp/main/auri-dialect.test.ts`
- test `src/plugins/acp/main/acp-fold.test.ts` (the held-prompt and reported-activity cases)
- test `src/plugins/acp/main/acp-harness.test.ts` (the Auri cases)
- test `src/plugins/acp/main/acp-idle-rules.test.ts` (the `AURI_IDLE_RULE` cases; task 12 creates the file)
- modify `src/plugins/chat/page/entry-list.ts` (an assistant entry that is final with empty text draws no row)
- test `src/plugins/chat/page/entry-list.test.ts`

Bookkeeping: `CHANGELOG.md` under `## Unreleased` › `### Added`: "Auri sessions take a line mid-turn, show a queued
line until Auri takes or drops it, replace a retried reply, show background turns as working, and compact on request."

Read first: `docs/features/acp-adapter/design.md` § A process and its session id, § Turns and the session host, § What
the adapter folds, § Permissions, § Controls; Auri's wire, `~/Documents/ai/wigley-harness/docs/reference/acp.md` on the
`ai` repo's `main` (whole, 13.7 KB); task 10's Decisions (the fold this dialect plugs into); task 12's Decisions
(the harness this task branches); task 09's Auri mode (the fake the tests run against in task 14).

Consumes:
- `Dialect`, `AcpFoldState`, `AcpLine`, `DialectCompaction`, `finishMessage(state, messageId, text, at, effects)`,
  `pushAcpNotice(state, text, tone, raw, at, effects)`, `syncAcpActivity(state, effects)`, `createAcpFoldState`,
  `foldAcpLine` ← 10 (`main/acp-fold.ts`, `main/acp-decoder.ts`)
- `AcpSessionDialect { dialect; idleRule; toolUseIdKey; midTurnSend }`, `createAcpHarness(deps: AcpHarnessDeps):
  AgentHarness`, `ACP_IDLE_RULE`, `acpSpawn`, `relayServer`, the Id report rule, `readAcpEntries` ← 12
- `AcpClient.extension(method: string, params: unknown): Promise<unknown>`, `sessionNewParams`, `promptParams`,
  `initializeParams`, `requestLine` ← 08 (`wire/acp-client.ts`, `wire/json-rpc.ts`)
- `InitializeResult`, `Meta`, `ACP_METHOD` ← 08 (`wire/acp-schema.ts`); `acpControls` ← 08 (`main/acp-controls.ts`)
- `ControlsStore.record(harnessId, configDir, controls)` ← 11 (`main/controls-store.ts`); `configDir` is 11's
  `configFolder(profileDir)`
- `AURI_ENTRY` ← 08 (`src/plugins/acp/contract.ts`)
- tree: `AgentStart`, `UserMessage`, `HostedSpawn` contracts as task 12 reads them; `MAIN_AGENT_ID`
  (`src/contracts/agent.ts`)

Produces:
- in `src/plugins/acp/main/auri-dialect.ts`:
  - `export const AURI_METHOD = { activity: '_auri/activity', steer: '_auri/steer', line: '_auri/line',
    messageCompleted: '_auri/message_completed', streamDiscarded: '_auri/stream_discarded', sessionStarted:
    '_auri/session_started', compact: '_auri/compact' } as const;`
  - `export const AURI_TOOL_USE_ID_KEY = 'auri/toolCallId';`
  - `export const AURI_DIALECT: Dialect` (id `'auri'`, `holdsUserEntries: true`)
  - `export const AURI_SESSION_DIALECT: AcpSessionDialect` = `{ dialect: AURI_DIALECT, idleRule: AURI_IDLE_RULE,
    toolUseIdKey: AURI_TOOL_USE_ID_KEY, midTurnSend: true }`
  - `export function auriNewSessionMeta(sessionId: string, permissions: 'default' | 'auto'): Meta` — `{ auri: {
    sessionId } }`, plus `modeId: 'auto'` for `'auto'`
  - `export function auriLineMeta(lineId: string): Meta` — `{ auri: { lineId } }`
  - `export function auriInitializeControls(result: InitializeResult): SessionControl[] | null`
- in `src/plugins/acp/main/acp-idle-rules.ts`: `export const AURI_IDLE_RULE: IdleRule`
- in `src/plugins/acp/main/acp-fold.ts` (added to task 10's surface):
  - `Dialect` gains `readonly holdsUserEntries: boolean`
  - `OpenPrompt` gains `isHeld: boolean`; `AcpFoldState` gains `reportedActivity: ProcessActivity | null` (null at
    `createAcpFoldState`)
  - `export function releaseHeldPrompt(state: AcpFoldState, requestKey: string, at: number, effects: FoldEffect[]):
    boolean`
  - `export function dropHeldPrompt(state: AcpFoldState, requestKey: string, effects: FoldEffect[]): boolean`

Decisions:
- **When the dialect runs** (design § The wire; brief). An entry whose `dialect` is `'auri'` gets
  `AURI_SESSION_DIALECT` in `start.ts`; the fold seed carries `AURI_DIALECT`. It turns on only when the entry says
  `'auri'` AND `initialize` advertises it: `isAdvertised(result)` is true when
  `result.agentCapabilities._meta.auri.extensions` is a number ≥ 1 (acp.md § Wire). Otherwise the fold runs plain and
  logs `agent did not advertise the auri dialect; running plain ACP` (10's rule). Every Auri branch in the harness
  below reads `state.isDialectActive`, except the first writes of a start, which go before `initialize` answers
  (below).
- **Pipelined start** (design: Auri takes the client's id; `initialize`, `session/new` and the first `session/prompt`
  written together; acp.md § Process). A live start of an Auri entry mints `randomUuid()` for a new session, calls
  `session.open(id, [])` at once (the Claude pattern: `sessionId` first, no held emissions), and writes `initialize`
  (`a1`) and `session/new` (`a2`) `{ cwd: projectDir, mcpServers: [relayServer(…)], systemPrompt: instructions or
  null, meta: auriNewSessionMeta(id, request.permissions) }` back to back through the peer, without waiting for the
  `initialize` result. The spawn's `stdin` is `[]`, as on 12's plain path, so the peer numbers every request and the
  next one is `a3`. The instructions go in `systemPrompt`, since `session/new` is written before `initialize` answers
  and Auri advertises `sessionCapabilities.systemPrompt` (acp.md § Session). When the `initialize` result does not
  advertise `systemPrompt`, the first prompt written after that result carries the instructions as 12's text block.
  When the agent turns out not to advertise the dialect, its `session/new` result's id is reported by 12's Id report
  rule, so the row takes the agent's id.
- **Pipelined start ends** (12's rule for a failed handshake). An error answering `initialize` or `session/new`
  (Auri answers `session/new` -32000 when signed out, and -32602 when `cwd` is not its working directory) keeps 10's
  `<method> failed: <message>` notice; the harness then kills the process and ends it `ended({ code: null, error:
  '<label> could not start a session: <message>' })`. `sessionId` was already emitted, so the row ends rather than
  waiting idle on a session the agent never made.
- **Start controls** (12's Start controls). An Auri session sends them after the `session/new` result, as the plain
  path does, never blind with the minted id: each `request.controls` entry that differs from the result's controls
  goes through `setMode` or `setConfigOption`. Auri answers -32602 until its entry 2.5, and 10 logs the refusal.
  `permissions: 'auto'` goes only as `_meta.auri.modeId` in `session/new`, so no `session/set_mode auto` follows.
- **Resume** (design § A process and its session id: resume is offered when the agent advertises `loadSession`). A
  resume of an Auri entry takes 12's resume route, not the pipelined start: `initialize`, then `session/load` when
  the result's `loadSession` is true (Auri's 1.9), else the end `Auri cannot resume a session: it does not offer
  session/load` (Auri 1.8). `open(request.sessionId, …)` comes at once, as in 12.
- **prepareRun** (design: a prepared run writes the first message blind; contract: `stdin` holds what `start` writes,
  then `firstMessage`). An Auri entry resolves the program (11's `resolveAgentProgram`, which rejects on not found),
  and resolves `acpSpawn({ id: request.processId, program, entry, cwd: request.projectDir, env: acpLaunchEnv(agentEnv(…,
  entry, request.profileDir) laid under the `env` argument, entry, request.rowId), idleRule: AURI_IDLE_RULE, stdin:
  [requestLine('a1', initialize), requestLine('a2', session/new as the start writes it with `request.sessionId`),
  requestLine('a3', session/prompt with the first message and `auriLineMeta('a3')`)] })`. The host writes these lines,
  not the peer, so the attach of a prepared run numbers its peer from one past the highest `in` request number in the
  log (12's Wire rule), `a4` here. The instructions go in `systemPrompt` only: the first prompt is written blind, so
  a prepared run relies on Auri advertising `sessionCapabilities.systemPrompt`. A control value not in `controls(request.profileDir)`'s choices for a control that lists
  choices rejects `<label> has no <control label> "<value>"` (the contract's check); with no stored controls nothing
  is checked.
- **Line ids.** Every `session/prompt` an Auri session sends carries `auriLineMeta(<the request's own id>)`, and every
  `_auri/steer` carries `lineId` = its request's id: the line id and the request id are one, so the fold maps
  `_auri/line` back to the request without a table, and the entry id stays `user-<request id>` (10).
- **Held prompts** (design § Turns: "`_auri/line {lineId, state: taken|dropped}` is the one signal. The line is
  `sent` on taken and dropped on dropped. The echoed `user_message_chunk` is ignored"; contract: a user entry arrives
  once the agent takes the message in). `AURI_DIALECT.holdsUserEntries` is true. In 10's `in` `session/prompt` rule,
  while the active dialect holds user entries, the prompt joins `openPrompts` with `isHeld: true` and its other effects
  (the user entry, `userMessage`, `turnStarted`, `skillStarted`) wait; a held prompt does not count as working in
  `syncAcpActivity`. `releaseHeldPrompt(state, key, at, effects)` sets `isHeld` false and runs exactly those effects at
  `at`, delivery `sent`; false for an unknown or not-held key. `dropHeldPrompt(state, key, effects)` removes the
  prompt and emits `messageDropped { entryId, message }` with the prompt's `UserMessage`; a held prompt's response
  (Auri answers a dropped line `cancelled`) then makes nothing, since the prompt is gone, and an `error` response to a
  held prompt drops it the same way and adds a `log` effect `session/prompt refused: <message>`. A plain fold (no
  dialect, or one with `holdsUserEntries` false) is unchanged.
- **`_auri/line`** (`out` notification `{ sessionId, lineId, state }`): `taken` → `releaseHeldPrompt` for the prompt
  keyed by `lineId`, else the held steer (below); `dropped` → `dropHeldPrompt`, else the held steer is dropped. Unknown
  line ids change nothing. Returns true.
- **Echo.** An `out` `user_message_chunk` whose `messageId` names a line this process sent (any `user-<id>` entry the
  fold made, held or released) is skipped (returns true). Any other `user_message_chunk` falls to 10's rules.
- **Steer** (design § Turns › Mid-turn send). `send(message, { now: true })` while the dialect is active writes
  `client.extension('_auri/steer', { sessionId, lineId, text, mode: 'steer' })`, `text` the message's text (an image
  cannot ride a steer: a message with images is sent as a prompt instead, with a `log` line `acp: a line with images
  goes as a prompt, not a steer`). The fold: an `in` `_auri/steer` request records a held steer `{ entryId:
  'user-<id>', message, at }` in the dialect's own map; `taken` emits its user entry (`delivery: 'sent'`) and
  `userMessage`; `dropped` emits `messageDropped`. The `_auri/steer` result `{ delivery: 'queued' }` emits
  `messageQueued(entryId)` (contract: the agent queued it for its running turn's next step); `turnStarted` emits
  nothing (the `taken` follows); an error drops it with a `log` line `_auri/steer refused: <message>`. The fold reads
  that error from the line; the harness catches the `client.extension` rejection and does nothing more with it, so no
  rejection goes unhandled. Without `now`,
  `send` writes a `session/prompt` with its line meta, which Auri queues behind the running turn.
- **Dialect turns and activity** (design: Auri's rule reads every turn from `_auri/activity`, prompted or not).
  `_auri/activity { turnId, activity }` sets `state.reportedActivity` to `activity` when it is `working`, `waiting` or
  `idle`, and returns true. With no prompt open and not held, `working` for a `turnId` the dialect has not seen opens a
  dialect turn (`turnStarted`), and `idle` closes it (`turnEnded`); a turn a prompt opened keeps 10's `turnStarted` and
  `turnEnded`. `syncAcpActivity` uses `reportedActivity` when it is not null, with `waiting` still winning while
  `openPermissions` is not empty, and the interrupt grace's end still forcing `idle` (10). `foldAcpProcessClosed` sets
  it null.
- **Idle rule** (design § Turns and the session host). `AURI_IDLE_RULE` = `{ key: 'params.activity', value: 'idle',
  busyStdoutValues: ['working', 'waiting'], busyStdinValues: [], sideKey: null, messageIdKey: null, messageEnd: null,
  turnEndIdsKey: null, background: null, response: { requestKey: 'method', idKey: 'id', requests:
  [ACP_METHOD.sessionPrompt] } }`: task 01's `ACTIVITY_RULE` plus the response part. The response part is its own part
  of the busy state (01), so an Auri entry whose agent does not advertise the dialect still reads busy while a prompt
  is unanswered, and the host does not count a working process idle.
- **Messages.** `_auri/message_completed { messageId, text }` → `finishMessage(state, messageId, text, at, effects)`.
  `_auri/stream_discarded { messageId }` → the message's entry is sent again with `text: ''` and `streaming: false`, and
  the message leaves `state.messages`, so the retry's chunks start a new entry. The contract has no entry removal, and
  an empty final entry is the nearest a fold can send. Decided: chat's entry list draws no row for an assistant entry
  that is final (`streaming: false`) with empty text, so the discarded stream leaves no empty bubble; a streaming
  entry with no text yet still draws, as now.
- **Tools and agents.** `agentIdOf(meta)` = `meta.auri.agentId` when a non-empty string, else null (10 then uses
  `MAIN_AGENT_ID`). `toolUseIdOf` reads `AURI_TOOL_USE_ID_KEY` (12's rule). The key `auri/toolCallId` is provisional:
  acp.md names no MCP `_meta` key, and Auri ignores `mcpServers` until its MCP stage (acp.md § Not served yet, "MCP
  servers from session/new"). That stage defines the key; until then the constant stays as written and nothing reads
  it from a live Auri.
- **Compaction** (design § What the adapter folds; acp.md § Updates). `compactionOf(meta)` = `{ trigger:
  meta.auri.trigger when 'app', 'manual' or 'harness', else 'harness'; beforeTokens: null; durationMs: meta.auri.
  durationMs when a finite number, else null }` when `meta.auri` is an object, else null. `rowsBefore` and `rowsAfter`
  count rows, not tokens, so they go in no token field; the entry's sizes come from the next `usage_update` (10).
  `compact()` in an active Auri session throws `busyRefusal('compact')` while `state.activity` is not `idle`, else
  sends `client.extension('_auri/compact', { sessionId })`; Auri's `compaction_update` pair gives the contract's
  `compactionStarted` / `compactionEnded`. The fold reads an `error` answering `_auri/compact` as `compactionStarted {
  trigger: 'app' }` then `compactionEnded { trigger: 'app', outcome: 'failed', beforeTokens: null, durationMs: 0 }` and
  a notice `Compaction refused: <message>` (tone `error`), so every returning `compact()` still gets its pair.
  `compact()` returns `void` (`src/contracts/agent.ts` about line 506): it catches the `client.extension` rejection on
  that same error and does nothing more with it, since the fold already made the pair. With the dialect inactive,
  12's plain `compact()` runs.
- **Turn cost.** `turnCostOf(meta)` = `meta.auri.costUsd` when a finite number ≥ 0, else null (design: "From 2.1, cost
  comes from `_meta.auri.costUsd`"; Auri 1.8 sends none, so 10's `usage_update` difference stands until then).
- **`/clear`** (design § A process and its session id; acp.md § Session). Auri takes `/clear` as prompt text: an Auri
  `send` sends it as any other prompt, not 12's plain `session/new`. `_auri/session_started { sessionId,
  previousSessionId }` sets `state.sessionId` to the new id and returns true; 12's Id report rule then reports it, as
  the contract comment task 12 rewrites allows (a second `sessionId` call in one start). The prompt answers
  `end_turn` and 10 ends its turn as any other.
- **Controls** (design § Controls). `auriInitializeControls(result)` = `acpControls(meta.auri.controls.modes,
  meta.auri.controls.configOptions)` from `result.agentCapabilities._meta`, null when absent. On a live `initialize`
  result in an active session the harness calls `controlsStore.record(entry.id, configFolder(profileDir), controls)` with it (design:
  "keeps the last ones per profile, and refreshes them on each start"); the `session/new` result's controls follow
  through 10 and 12 as for any agent. Auri answers `session/set_mode` and `session/set_config_option` with -32602 until
  its entry 2.5; 10 logs the refusal and the control keeps its value. The mode's role comes from `category` and the
  modes list (08), which agrees with `_meta.auri.role: "permissionMode"`.
- **Cancel.** 12's interrupt stands: `session/cancel` drops every queued line, and Auri sends `_auri/line dropped` for
  each, which drops the held prompts above. A requested compaction is not interrupted by cancel (acp.md), so the
  grace's end (10) may show the session idle while Auri still compacts; the `compaction_update` end still arrives.
- **World end with stdin open** (acp.md § Process; design § Turns). After `/quit`, `/exit` or a fault, later requests
  answer -32002: a prompt's -32002 error is a failed turn (10), a held one is dropped (above). The process then exits 0
  or 2, and 12's `exitFailure` ends the session (exit 2 failed).

GIVEN an Auri session WHEN `send('hi')` runs THEN stdin gets a `session/prompt` with `_meta.auri.lineId` equal to its
request id, and no user entry comes until `_auri/line taken` names that id.
GIVEN a turn running WHEN `send('also', { now: true })` runs and Auri answers `{ delivery: 'queued' }` then
`_auri/line dropped` THEN `messageQueued` then `messageDropped` come for the returned id, and no user entry.
GIVEN an Auri session WHEN `_auri/activity working` comes with no prompt open THEN activity reads `working` and
`turnStarted` comes; `_auri/activity idle` brings `turnEnded` and `idle`.
GIVEN a reply streamed under `m1` WHEN `_auri/stream_discarded m1` comes THEN the `m1` entry is sent again empty and
final, and the next chunk under `m2` starts a new entry.
GIVEN `/clear` sent WHEN `_auri/session_started { sessionId: 's-2', previousSessionId: 's-1' }` comes THEN
`sessionId('s-2')` is emitted.
GIVEN the Auri entry and an agent whose `initialize` has no `_meta.auri` WHEN the session runs THEN no `_auri/` line is
sent after `initialize` answers, `midTurnSend` sends go as prompts, and the log holds `agent did not advertise the auri
dialect; running plain ACP`.

Tests:
- `entry-list.test.ts`: `emptyFinalAssistantEntry_DrawsNoRow` (table): final with `''` → no row; streaming with `''`
  → a row; final with text → a row; the same id sent first with text, then again final and empty → the row goes.
- `auri-dialect.test.ts`:
  - `isAdvertised_ByInitialize: $label` — `it.each`: `agentCapabilities._meta: { auri: { extensions: 1 } }` → true;
    `extensions: 2` → true; `extensions: 0` → false; `_meta` absent → false; `_meta.auri: 'x'` → false.
  - `compactionOf_ByMeta: $label` — `it.each`: `{ auri: { trigger: 'manual', rowsBefore: 40, rowsAfter: 4, durationMs:
    5 } }` → `{ trigger: 'manual', beforeTokens: null, durationMs: 5 }`; `{ auri: { trigger: 'bogus' } }` → `{
    trigger: 'harness', beforeTokens: null, durationMs: null }`; `{}` → null; null → null.
  - `agentIdOf_ByMeta` — `{ auri: { agentId: 'main' } }` → `'main'`; `{ auri: { agentId: '' } }` → null; null → null.
  - `turnCostOf_ByMeta` — `{ auri: { costUsd: 0.25 } }` → 0.25; `{ auri: { costUsd: -1 } }` → null; `{}` → null.
  - `auriNewSessionMeta_ByPermissions` — `('u-1', 'default')` → `{ auri: { sessionId: 'u-1' } }`; `('u-1', 'auto')` →
    `{ auri: { sessionId: 'u-1', modeId: 'auto' } }`.
  - `auriInitializeControls_MapsMetaControls` — 08's "Auri's controls" row as `_meta.auri.controls` → that row's three
    controls; no `_meta` → null.
- `acp-fold.test.ts` (seed `{ harnessId: 'auri', dialect: AURI_DIALECT }`, an advertising `initialize` first;
  `inLine` / `outLine` as 10's helpers):
  - `heldPrompt_ByLineState: $label` — `it.each` over the lines after `in` `session/prompt` `a3` text `hi` with lineId
    `a3`:

    | label | out lines | effects asserted |
    |---|---|---|
    | taken | `_auri/line a3 taken`, echo chunk `a3`, reply chunks, result `end_turn` | `user-a3` (delivery `sent` then `received`), `userMessage`, `turnStarted`, one assistant entry, `result-a3`, `turnEnded`; no second user entry |
    | dropped | `_auri/line a3 dropped`, result `cancelled` | `messageDropped { entryId: 'user-a3' }`; no `user-a3`, no `result-a3`, no `turnStarted` |
    | refused | error -32602 for `a3` | `messageDropped`; `log` `session/prompt refused: Invalid params` |
    | queued behind a turn | `_auri/line a2 taken` (an earlier prompt), then `a3` still held | activity `working`; `user-a3` absent |
  - `steer_ByDelivery: $label` — `in` `_auri/steer` `a4` text `also`: result `queued` then `taken` → `messageQueued
    user-a4` then entry `user-a4` `sent`; result `queued` then `dropped` → `messageQueued` then `messageDropped`; error →
    `messageDropped` and the `log` line.
  - `activity_DialectTurn_OpensAndClosesWithoutAPrompt` — `_auri/activity { turnId: 't1', activity: 'working' }` →
    `turnStarted`, activity `working`; `waiting` → `waiting`; `idle` → `turnEnded`, activity `idle`.
  - `activity_PermissionOpen_ReadsWaiting` — reported `working` and a `session/request_permission` open → `waiting`.
  - `streamDiscarded_EmptiesTheEntryAndStartsANewOne` — chunks `Draft` under `m1`, discard `m1`, chunks `Fake reply: hi`
    under `m2` → entry `assistant-m1` last sent with `text: ''`, `streaming: false`; entry `assistant-m2` with `Fake
    reply: hi`.
  - `messageCompleted_ReplacesTheText` — chunks `Fake ` and `rep` under `m1`, completion `Fake reply: hi` → final
    `assistant-m1` text `Fake reply: hi`.
  - `compactError_EmitsAFailedPair` — `in` `_auri/compact` `a5`, error -32602 for `a5` → `compactionStarted { trigger:
    'app' }`, `compactionEnded { outcome: 'failed' }`, notice `Compaction refused: Invalid params`.
  - `sessionStarted_SetsTheSessionId` — `_auri/session_started { sessionId: 's-2', previousSessionId: 's-1' }` →
    `state.sessionId === 's-2'`.
  - `notAdvertised_RunsPlain` — the same `taken` lines after an `initialize` with no `_meta` → the plain fold's
    effects: `user-a3` at the `in` line, the `_auri/line` notification a raw entry.
  - `replay_EqualsLive` — the `taken` row's lines folded live and through `replayAcpLog` give the same entries.
  - `worldEnd_ByPromptState: $label` — `it.each`, -32002 `Unknown session` answering: a held prompt `a4` →
    `messageDropped { entryId: 'user-a4' }` and the `log` line, no result entry; a released prompt `a3` → a failed
    turn (10): notice `Turn failed: Unknown session`, `result-a3` `stopReason: 'failed'`.
  - `steer_TurnStarted_EmitsNothingUntilTaken` — `in` `_auri/steer` `a4`, result `{ delivery: 'turnStarted' }` → no
    effect; then `_auri/line a4 taken` → entry `user-a4` `sent` and `userMessage`.
  - `line_UnknownId_ChangesNothing` — `_auri/line { lineId: 'a9', state: 'taken' }` with nothing held → no effect, no
    raw entry.
  - `heldPromptFunctions_UnknownKey_ReturnFalse: $label` — `releaseHeldPrompt` and `dropHeldPrompt` for an unknown key,
    and for a prompt already released → false, no effects.
  - `userChunk_NotAnEcho_FallsThrough` — outside a prompt, a `user_message_chunk` whose `messageId` names no line the
    process sent → `user-h1` (10's history rule).
- `acp-idle-rules.test.ts` (12's file; the exported rule through `createProcessTable`):
  - `AURI_IDLE_RULE_ByLines_ReadsBusy: $label` — `it.each`: `out` `_auri/activity { activity: 'working' }` → busy;
    then `_auri/activity idle` → idle; `waiting` → busy; `in` `session/prompt` `a3` with no `_auri/activity` → busy
    until `out` result `a3` (the response part, for an agent that does not advertise the dialect).
- `acp-harness.test.ts` (the Auri entry with `AURI_SESSION_DIALECT`, `randomUuid` returning `u-1`):
  - `start_Auri_WritesThePipelinedStartAndReportsTheMintedId` — the spawn's `stdin` is `[]`; before any `out` line the
    pipe holds `initialize` `a1` and `session/new` `a2` with `_meta: { auri: { sessionId: 'u-1' } }` and
    `systemPrompt` holding the instructions; first event `sessionId('u-1')` before any `out` line.
  - `start_Auri_SessionNewRefused_EndsTheProcess: $label` — `it.each`: `session/new` answered -32000 `Authentication
    required` → the notice `session/new failed: Authentication required`, the process killed, `ended({ code: null,
    error: 'Auri could not start a session: Authentication required' })`; answered -32602 `cwd mismatch` → the same
    ending with that message.
  - `start_AutoPermissions_SendsTheModeMeta` — `permissions: 'auto'` → `session/new` `_meta.auri.modeId: 'auto'`, and
    no `session/set_mode`.
  - `start_Auri_ControlsAfterSessionNew` — `controls: { model: 'opus' }` with the reported model `sonnet` → nothing
    written before the `session/new` result; after it, `session/set_config_option { configId: 'model', value: 'opus'
    }`.
  - `start_Auri_NoSystemPromptCapability_SendsTheBlock` — an advertising `initialize` without
    `sessionCapabilities.systemPrompt`, then `send('hi')` → the prompt's first block is the instructions with
    `APP_INSTRUCTIONS_META_KEY`.
  - `resume_Auri_ByLoadSession: $label` — `it.each`: `loadSession` false → `ended` error `Auri cannot resume a
    session: it does not offer session/load`, no `session/load` written; `loadSession` true → `session/load` `a2`
    with `sessionId: 's-1'`, no pipelined `session/new`, `sessionId('s-1')` first.
  - `send_Now_SendsASteerWithTheRequestIdAsLineId` — after an advertising `initialize`, `send({ text: 'also', images: []
    }, { now: true })` returns `user-a3` and writes `_auri/steer` `a3` `{ sessionId: 'u-1', lineId: 'a3', text: 'also',
    mode: 'steer' }`.
  - `send_NotAdvertised_SendsAPromptEvenWithNow` — `initialize` with no `_meta` → `send(…, { now: true })` writes
    `session/prompt` with no `_meta`.
  - `compact_Auri_SendsTheExtensionWhenIdle` — idle → `_auri/compact { sessionId: 'u-1' }`; with a prompt open → throws a
    text starting `BUSY_REFUSAL_START`.
  - `compact_AuriRefuses_ReturnsAndEmitsThePair` — `_auri/compact` answered -32602 → `compact()` returned, no
    unhandled rejection, then `compactionStarted` and `compactionEnded { outcome: 'failed' }` and the notice.
  - `send_NowWithImages_SendsAPrompt` — `send({ text: 'look', images: [<png>] }, { now: true })` → a `session/prompt`
    with line meta, no `_auri/steer`, and the log line `acp: a line with images goes as a prompt, not a steer`.
  - `send_SteerRefused_NoUnhandledRejection` — `_auri/steer` answered -32602 → `messageDropped`, the log line, and no
    unhandled rejection.
  - `prepareRun_Auri_HoldsTheFirstPrompt` — `stdin` is three lines: `initialize`, `session/new` with
    `request.sessionId`, `session/prompt` `a3` with the first message's text and `_meta.auri.lineId: 'a3'`; `env` holds
    `WIGLEY_AGENT_HARNESS: 'auri'` and `idleRule` equals `AURI_IDLE_RULE`.
  - `prepareRun_UnknownControlValue_Rejects` — stored controls with model choice `opus`, `controls: { model: 'haiku' }`
    → rejects `Auri has no Model "haiku"`.
  - `clear_Auri_SendsThePromptAndReportsTheNewId` — `send('/clear')` writes a `session/prompt`; after
    `_auri/session_started { sessionId: 's-2' }`, `sessionId('s-2')` is emitted.

Deferred to 16: after `_auri/stream_discarded`, chat shows one reply and no empty bubble (drive on `fake-auri`,
`fake: retry`); a live Auri session once `auri acp` is on the PATH (steer, `/clear`, compaction,
background activity).

Done when: `npm run typecheck`, `npm run lint` and `npm test` pass; the test gate runs `auri-dialect.test.ts`,
`acp-fold.test.ts`, `acp-harness.test.ts` and `acp-idle-rules.test.ts`.

Commit: one commit for the group: "acp: Auri's dialect — client session id, held lines, steer, activity turns,
discards, completions, compaction and /clear".

## Proof
