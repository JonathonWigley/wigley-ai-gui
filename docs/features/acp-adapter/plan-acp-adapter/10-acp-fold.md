# 10 — ACP decoder and fold

Status: not started
Type: Task
Rung: deep · the fold is what attach replays: its turn, grace, compaction and permission state set the session's activity and what a reattach asks again
Wave: 2 · Depends on: 02, 08
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/acp/main/acp-decoder.ts`
- create `src/plugins/acp/main/acp-fold.ts`
- modify `scripts/check-layers.mts` (the `acp` entry of `PLUGIN_EXTRAS`)
- test `src/plugins/acp/main/acp-decoder.test.ts`
- test `src/plugins/acp/main/acp-fold.test.ts`

Bookkeeping: `CHANGELOG.md` under `## Unreleased` › `### Added`: "An ACP session shows the agent's replies, thoughts,
tool calls, plan, usage, notices, compactions and subagents in chat; a line the app does not know shows as a raw
entry."

Read first: `docs/features/acp-adapter/design.md` § What the adapter folds, § Turns and the session host,
§ Permissions; R22 § 3 and R23 findings 9–16; `src/plugins/claude-code/main/session-fold.ts` header (lines 1–100) and
`foldPipeLine`, `advanceFold`, `foldProcessClosed`, `replayPipeLog` (about lines 1356–1553, measured at plan time),
the pattern this fold follows; task 02's Produces for `src/shared/hosted-agent/pipe-fold.ts`.

Consumes:
- `FoldEffect`, `FoldStep`, `assembleReplay` ← 02 (`src/shared/hosted-agent/pipe-fold.ts`; `FoldEffect` is moved
  unchanged from `session-fold.ts` about line 220, `FoldStep` gains the state as its type parameter; use the exact
  signatures 02's Produces writes, and re-read `plan.md` § File Structure before finishing)
- `parseJsonRpcLine`, `JsonRpcId`, `JsonRpcErrorObject` ← 08 (`wire/json-rpc.ts`)
- `ACP_METHOD`, `APP_INSTRUCTIONS_META_KEY`, `Meta`, `InitializeResult`, `AgentCapabilities`, `AuthMethod`,
  `SessionUpdate`, `SessionUpdateNotification`, `ToolCallFields`, `ToolCallContent`, `ContentBlock`, `PlanEntry`,
  `SessionModeState`, `SessionConfigOption`, `RequestPermissionParams` ← 08 (`wire/acp-schema.ts`)
- `acpControls`, `ACP_MODE_CONTROL_ID` ← 08 (`acp-controls.ts`)
- `isRequestPermissionParams(params: unknown): params is RequestPermissionParams` ← 08 (`wire/acp-client.ts`)
- tree: `PipeLine` (`src/contracts/session-host.ts`); `ChatEntry`, `AgentEvent`, `UsageAgentEvent`,
  `CompactionTrigger`, `ProcessActivity`, `SessionControl`, `AgentCommand`, `MAIN_AGENT_ID`, `HarnessEntryKind`
  (`src/contracts/agent.ts`); `toolSummary`, `TOOL_SUMMARY_LENGTH` (`src/shared/tool-summary.ts`); `isJsonObject`,
  `isSameJson` (`src/shared/json.ts`)

Produces:
- in `src/plugins/acp/main/acp-decoder.ts`:
  - `export type AcpLine = { kind: 'request'; dir: 'in' | 'out'; id: JsonRpcId; method: string; params: unknown;
    message: unknown } | { kind: 'notification'; dir: 'in' | 'out'; method: string; params: unknown; message: unknown
    } | { kind: 'result'; dir: 'in' | 'out'; id: JsonRpcId; answers: string | null; result: unknown; message: unknown }
    | { kind: 'error'; dir: 'in' | 'out'; id: JsonRpcId | null; answers: string | null; error: JsonRpcErrorObject;
    message: unknown } | { kind: 'stderr'; text: string } | { kind: 'unparsed'; dir: 'in' | 'out'; text: string };`
  - `export interface AcpDecoder { decode(line: PipeLine): AcpLine }`
  - `export function createAcpDecoder(): AcpDecoder`
- in `src/plugins/acp/main/acp-fold.ts`:
  - `export const ACP_INTERRUPT_GRACE_MS = 5000;`
  - `export interface DialectCompaction { trigger: CompactionTrigger; beforeTokens: number | null; durationMs: number
    | null }`
  - `export interface Dialect { readonly id: string; isAdvertised(result: InitializeResult): boolean;
    foldDialectLine(state: AcpFoldState, line: AcpLine, at: number, effects: FoldEffect[]): boolean; agentIdOf(meta:
    Meta | null | undefined): string | null; compactionOf(meta: Meta | null | undefined): DialectCompaction | null;
    turnCostOf(meta: Meta | null | undefined): number | null }`
  - `export interface AcpFoldSeed { harnessId: string; dialect: Dialect | null }`
  - `export interface AcpFoldState` with the fields under Decisions › State
  - `export function createAcpFoldState(seed: AcpFoldSeed): AcpFoldState`
  - `export function foldAcpLine(state: AcpFoldState, line: PipeLine): FoldStep<AcpFoldState>`
  - `export function advanceAcpFold(state: AcpFoldState, at: number): FoldStep<AcpFoldState>`
  - `export function nextAcpFoldDeadline(state: AcpFoldState): number | null`
  - `export function foldAcpProcessClosed(state: AcpFoldState, at: number): FoldStep<AcpFoldState>`
  - `export function replayAcpLog(state: AcpFoldState, log: readonly PipeLine[], now: number): FoldEffect[]`
  - `export function historyEntries(lines: readonly PipeLine[], seed: AcpFoldSeed): ChatEntry[]`
  - for task 13's dialect: `export function finishMessage(state: AcpFoldState, messageId: string, text: string |
    null, at: number, effects: FoldEffect[]): void`, `export function pushAcpNotice(state: AcpFoldState, text: string,
    tone: 'info' | 'error', raw: unknown, at: number, effects: FoldEffect[]): void` and `export function
    syncAcpActivity(state: AcpFoldState, effects: FoldEffect[]): void`
- in `scripts/check-layers.mts`, a `PLUGIN_EXTRAS` entry `acp: { main: { layers: ['src/shared/hosted-agent'] } }`.

Decisions:
- **Pure.** As `session-fold.ts` says of Claude's fold: no clock, no random value, no I/O. Every `at` is the line's
  `at` (or the `at` a call passes), so a live fold and a replay of the same log give equal state and equal effects.
  The state is mutable and one process owns it.
- **Decoder.** `decode` turns an `err` line into `{ kind: 'stderr', text }`, and an `in` or `out` line into the
  `parseJsonRpcLine` shape with its `dir`, or `unparsed` when that returns null. `message` is the parsed JSON object,
  kept for `raw`. The decoder remembers each request's method by direction and id (key `JSON.stringify(id)`), so a
  `result` or `error` line names the method it `answers`: an `out` response answers an `in` request (the app's), an
  `in` response answers an `out` request (the agent's). An unknown id answers `null`. The memory entry goes once its
  response is decoded.
- **State.** `AcpFoldState` holds, each documented in the code:
  - `decoder: AcpDecoder`; `harnessId: string`; `dialect: Dialect | null` (the seed's); `isDialectActive: boolean`
  - `sessionId: string | null` — from the `session/new` result, or the `session/load` request's params; task 13 sets
    it on `_auri/session_started`
  - `agentCapabilities: AgentCapabilities | null`, `authMethods: AuthMethod[]` — from the `initialize` result
  - `modes: SessionModeState | null`, `configOptions: SessionConfigOption[] | null`, `controls: SessionControl[]`
  - `commands: AgentCommand[] | null`
  - `openPrompts: Map<string, OpenPrompt>` — by request id key; `OpenPrompt { id: JsonRpcId; at: number; entryId:
    string; delivery: 'sent' | 'received'; isAbandoned: boolean }`
  - `pendingModeSets: Map<string, string>` — `session/set_mode` request key → its `modeId`
  - `messages: Map<string, OpenMessage>` — by message key; `OpenMessage { entry: assistant or thinking ChatEntry;
    first: unknown; last: unknown }`
  - `historyTurn: number` — counts user messages seen outside a prompt
  - `tools: Map<string, ToolEntry>` — by `toolCallId`, with the tool's `kind` and `locations` kept beside the entry
  - `openPermissions: Map<string, { id: JsonRpcId; params: RequestPermissionParams; at: number }>` — the agent's
    `session/request_permission` requests no `in` response has answered; task 12 asks each again after a replay
  - `subagents: Map<string, 'running' | 'finished'>`
  - `compaction: { id: string; trigger: CompactionTrigger; startedAt: number; beforeTokens: number | null } | null`
    and `compactionAwaitingSize: ChatEntry | null` (the done compaction entry whose `afterTokens` waits)
  - `contextTokens: number | null`, `spendUsd: number | null`, `spendAtLastResult: number | null`
  - `noticeCount: number`, `planIds: Set<string>`, `firstAt: Map<string, number>`
  - `keylessCounts: Map<string, number>` — by `<kind>:<turn key>`, how many keyless messages of that kind the turn has
    started (Updates)
  - `lastStderr: string | null` — the last `err` line's text, which task 12's `exitFailure` adds to the exit error
    (as `lastStderr` in Claude's `session-fold.ts`, about line 204)
  - `activity: ProcessActivity`, `graceDeadline: number | null`
- **Entry ids and `at`.** Every entry id below is fixed by its source, so a replay gives the same ids. An entry sent
  again keeps its first `at` (`firstAt`). Ids: user `user-<request id>` (live) or `user-h<n>` (history); assistant
  `assistant-<messageId>`, or for a keyless message `assistant-<turn key>`, then `assistant-<turn key>-2`,
  `assistant-<turn key>-3`, … (Updates); thinking the same with `thinking-`; tool
  `tool-<toolCallId>`; result `result-<request id>`; notice `notice-<n>`; compaction `compaction-<compactionId>`;
  plan `plan` or `plan-<planId>`; raw `raw-<seq>`.
- **`in` lines** (the app's):
  - `session/prompt` request: a user entry `{ kind: 'user', id: 'user-<id>', text, images, delivery: 'sent', raw:
    [message] }`. `text` is the prompt's text blocks joined with `\n`, leaving out every block whose `_meta` holds
    `APP_INSTRUCTIONS_META_KEY`; `images` are its image blocks as `{ mediaType: mimeType, data }`. Effects in order:
    the entry; `userMessage`; `turnStarted` when no prompt that is not abandoned was open; `skillStarted { agentId: main, skill, args }` when
    `text` starts with `/` (skill = the first word without `/`, args = the rest trimmed). The prompt joins
    `openPrompts`.
  - `session/cancel` notification: when a prompt is open and no grace is pending, `graceDeadline = at +
    ACP_INTERRUPT_GRACE_MS`.
  - `session/set_mode` request: remembered in `pendingModeSets`.
  - `session/load` request: `sessionId` from its params.
  - a `result` or `error` answering `session/request_permission`: that request leaves `openPermissions`.
  - every other `in` line: no effect.
- **`out` lines** (the agent's):
  - `result` answering `initialize`: keep `agentCapabilities` and `authMethods`. When the seed has a dialect,
    `isDialectActive = dialect.isAdvertised(result)`; when false, a `log` effect `agent did not advertise the <id>
    dialect; running plain ACP` (design § The wire).
  - `result` answering `session/new`: `sessionId`, `modes`, `configOptions`, then a `controls` effect. `session/load`
    the same but the id; a `session/load` result or error also makes every open message final, since the history it
    replayed has no live stream. `session/set_config_option`: `configOptions` from the result, then `controls`. A
    `session/set_mode` result: `modes.currentModeId` becomes the remembered `modeId`, then `controls`. `controls` is
    `acpControls(modes, configOptions)`; it is emitted only when it differs from `state.controls` (`isSameJson`).
  - `result` or `error` answering `session/prompt`: see Turns.
  - `error` answering `session/set_mode` or `session/set_config_option`: a `log` effect `<method> refused: <message>`
    only, and the control keeps its reported value (design § Controls). `error` answering `initialize`, `session/new`
    or `session/load`: a notice entry, tone `error`, `<method> failed: <message>`.
  - `request` `session/request_permission` whose params pass 08's `isRequestPermissionParams` (the check
    `routeAgentRequest` answers by): it joins `openPermissions`. One that fails it is not tracked (the harness answers
    it -32602). Any other `out` request: no effect (the harness answers it -32601).
  - notification `session/update` with params `{ sessionId, update }` where `update.sessionUpdate` is a string: see
    Updates. Any other notification: a raw entry.
  - `unparsed` and an `out` `result` or `error` that `answers` null: a raw entry.
  - `stderr`: a `log` effect with its text; `lastStderr` takes the text.
- **Dialect order.** For every decoded line, when `isDialectActive`, `dialect.foldDialectLine(state, line, at,
  effects)` runs first; when it returns true, the plain rules above skip the line. The plain fold calls
  `agentIdOf`, `compactionOf` and `turnCostOf` only while `isDialectActive`; with no active dialect, the agent is
  `MAIN_AGENT_ID`, the compaction comes from the plain rule and the turn cost from `usage_update`.
- **Turns.** A prompt's `result` ends it: when its user entry's delivery is still `sent`, it is sent again with
  `notReceived` if `stopReason` is `cancelled`, else left as it is; the turn's open messages are made final; a result
  entry `{ kind: 'result', id: 'result-<id>', stopReason, costUsd, durationMs: at − prompt.at, raw: [message] }`;
  then `turnEnded` when no other prompt that is not abandoned is open. `costUsd` is `dialect.turnCostOf(result._meta)` when that is not
  null, else `spendUsd − spendAtLastResult` (with `spendAtLastResult` null read as 0) when `spendUsd` is not null,
  else null; `spendAtLastResult` then takes `spendUsd`. A prompt's `error` ends it the same way with `stopReason:
  'failed'` and `costUsd: null`, and a notice entry, tone `error`, `Turn failed: <message>`, with ` (<exitReason>)`
  added when `error.data.exitReason` is a string (design: -32603 with `exitReason` is a failed turn). The response
  of an abandoned prompt (below) makes only a `log` effect `late response to <id> after the interrupt grace`, and
  removes that prompt from `openPrompts`. An abandoned prompt never counts as open for `turnStarted`, `turnEnded` or
  the activity, so each turn after a grace has its own `turnStarted` and `turnEnded` pair.
- **Delivery.** A prompt's user entry is `sent` when written (design § Turns: a plain line is sent when its turn
  starts, which is when it is written). The first `agent_message_chunk`, `agent_thought_chunk` or `tool_call` while
  the prompt is open sends the entry again with `received`. `foldAcpProcessClosed` sends every still-`sent` open
  prompt's entry again with `notReceived`.
- **Updates:**
  - `agent_message_chunk` / `agent_thought_chunk`: one entry per message key. The key is `<kind>:<messageId>` when the
    chunk has a string `messageId`. A chunk with no `messageId` is keyless: its key is `<kind>:<turn key>`, the turn
    key being the newest open prompt's request id, else `h<historyTurn>`, with `#<n>` added for the turn's n-th
    keyless message of that kind from the second on (`keylessCounts`), and its entry id is `<kind>-<turn key>` or
    `<kind>-<turn key>-<n>`. Any `session/update` other than these two chunks makes every open keyless message final.
    A keyless message once final is never reopened: a keyless chunk whose kind's latest message in the turn is final
    starts the next one (`assistant-a3-2`). A chunk whose key differs from the open message's of the same agent makes every
    other open message of that agent final (design: final "when the next `messageId` starts"). The entry is `{ kind: 'assistant'
    or 'thinking', agentId, text, streaming: true, raw: [first, last] }` (one item while first and last are the same
    line): a text block appends its `text`; a resource_link block appends its `uri` on its own line; any other block
    appends nothing. Made final: `streaming: false`, sent again. `finishMessage(state, messageId, text, …)` makes the
    message with that id final, replacing its text when `text` is not null (task 13 calls it for
    `_auri/message_completed`).
  - `user_message_chunk`: while a prompt is open it adds nothing (the prompt's own entry stands; Auri echoes the
    line). Outside a prompt (a `session/load` replay): a chunk whose `messageId` differs from the last user chunk's,
    or that follows any other update, starts a new user entry `user-h<n>` (`historyTurn` up by one) with `delivery:
    null`; later chunks of it append their text. A chunk whose block's `_meta` holds `APP_INSTRUCTIONS_META_KEY` adds
    nothing, as for the app's own `session/prompt` line, so an agent that echoes the first prompt's blocks shows no
    instructions.
  - `tool_call`: a tool entry `{ id: 'tool-<toolCallId>', agentId, toolUseId: toolCallId, name, input: rawInput ??
    null, summary, result: null, raw: [message] }` and `toolStarted { agentId, toolUseId, tool: name, summary }`
    (no `appTool`: ACP names no app tool yet). `name` is the `name` field, else `title`, else `'tool'` (design: the
    standard `name`, or `title` when absent). `summary` is `toolSummary(name, input)`, or when that is `''` the
    `title` cut to `TOOL_SUMMARY_LENGTH` the same way (`toolSummary('', { title })` gives it). A `status` of
    `completed` or `failed` on this line also finishes it, as below.
  - `tool_call_update`: merges every field it carries into the kept call (`content` and `locations` replace, R22
    § 3) and sends the entry again with the new line added to `raw`. An unknown `toolCallId` starts an entry as
    `tool_call` does. The first `completed` or `failed` status sets `result: { text, isError: status === 'failed' }`
    and sends `toolFinished { ok: status === 'completed' }`. `text` joins with `\n` each `content` item's text: a
    `content` item's text block gives its text, a `diff` gives `Edited <path>`, others nothing; when that is `''`,
    `rawOutput` gives it (a string as it is, any other non-null value as `JSON.stringify`). When the kept `kind` is
    `edit` and the status is `completed`: one `fileWritten { agentId, path }` per distinct location path, or per
    distinct `diff` path when it has no locations.
  - `plan`: an entry of kind `` `${harnessId}:plan` `` (a `HarnessEntryKind`), id `plan`, `raw: [message]`, sent
    again on each `plan` line. `plan_update`: the same kind, id `plan-<planId>`, `raw: [message]`. `plan_removed` for a
    known id: that entry sent again with the line appended to `raw`; unknown id: nothing (R23 finding 15). No plan
    agent event exists in `src/contracts/agent.ts`, so the fold adds none.
  - `available_commands_update`: `commands` `[{ name, description, argumentHint: input?.hint ?? '', aliases: [] }]`,
    emitted when it differs from the last.
  - `current_mode_update`: `modes.currentModeId` set, then `controls` as above. `config_option_update`:
    `configOptions` replaced, then `controls`.
  - `usage_update`: `contextTokens = used`; `spendUsd = cost.amount` when `cost.currency` is `USD`, else unchanged.
    When `compactionAwaitingSize` is set, that entry goes again with `afterTokens: used` first and is cleared. Then a
    `usage` agent event `{ agentId: MAIN_AGENT_ID, contextTokens: used, contextWindow: size, autocompact: {
    configured: null, reported: null }, cacheExpiresAt: null, spendUsd }`.
  - `notice`: a notice entry, text `title`, with ` — <description>` added when there is one; tone `error` for
    severity `error`, else `info`.
  - `compaction_update` with status `in_progress` (or absent) and no open compaction: open one with trigger
    `compactionOf(_meta)?.trigger ?? 'harness'`, `beforeTokens` from `compactionOf` else `contextTokens`, and emit
    `compactionStarted`. With a final status (`completed`, `failed`, `cancelled`) for the open id: `compactionEnded {
    trigger, outcome: done | failed | interrupted, beforeTokens: done ? beforeTokens : null, durationMs:
    compactionOf(_meta)?.durationMs ?? at − startedAt }`; for `completed` also a compaction entry `{ trigger,
    beforeTokens, afterTokens: null, durationMs }`, kept in `compactionAwaitingSize`. A final status with no open
    compaction emits `compactionStarted` first, at the same `at`, so each end has its start (the contract's pair).
  - `subagent_update`: the subagent's id is its `sessionId`. State `running` for an id not running: `agentSpawned {
    agentId, parentAgentId: MAIN_AGENT_ID, agentType: 'subagent', description: description ?? '', name: title ??
    'subagent', model: null, effort: null }`. State `idle` for a running id: `agentFinished { outcome: stopReason ===
    'cancelled' || stopReason === 'refusal' ? 'failed' : 'done' }`. `requires_action` and `unknown` change nothing.
  - every other `sessionUpdate` (`session_info_update`, `compaction_summary_chunk`, `session_message`, …): a raw entry
    (design: a line the fold does not know becomes `raw`).
- **Activity.** `syncAcpActivity` sets `working` while a prompt that is not abandoned is open or a compaction runs,
  `waiting` when it would be `working` and `openPermissions` is not empty, else `idle`, and emits `activity` only on a
  change. Every fold call ends with it.
- **Interrupt grace.** `advanceAcpFold(state, at)` ends a grace whose deadline `at` reached: when a prompt is still
  open, each open prompt is marked abandoned, its open messages made final, `turnEnded` goes out, a notice `The agent
  did not stop within 5 s; showing the session idle.` (tone `info`), and a `log` effect, all stamped at the deadline.
  `foldAcpLine` runs `advanceAcpFold(state, line.at)` first, as `foldPipeLine` does. `nextAcpFoldDeadline` returns
  `graceDeadline`. The second interrupt that ends the process is task 12's.
- **Process closed.** `foldAcpProcessClosed(state, at)`: every open message final; every still-`sent` user entry
  `notReceived`; an open compaction ends `failed`; `openPrompts` and `openPermissions` cleared; `graceDeadline`
  null; activity synced.
- **Replay.** `replayAcpLog(state, log, now)` folds each line, then `advanceAcpFold(state, now)`, and hands the folded
  effects, the replay's start (`log[0].at`, else `now`), `state.controls`, and `state.activity` to 02's
  `assembleReplay`, which dedupes entries by id and appends controls, commands and activity. It writes nothing. Open
  permission requests are not effects: task 12 reads `state.openPermissions` after the replay and asks each again
  (design § Permissions).
- **History.** `historyEntries(lines, seed)` folds `lines` into a fresh state and returns every entry once, at its
  first place, carrying its last version (the dedupe `replayPipeLog` does about line 1525). Task 11's
  `session/load` reader calls it through task 12's wiring, with the connection's lines from `initialize` on, so the
  `initialize` result sets `isDialectActive` as in a live fold.
- **Raw.** A message entry keeps only its first and last chunk lines; every other entry keeps each line that made or
  changed it, oldest first (contract: an adapter may leave out streaming events the kept events already hold).
- **check-layers.** The entry lets the plugin's main layer import `src/shared/hosted-agent` (02 adds that folder to
  `CORE_LAYERS`). Task 08 writes the bare `src/plugins/acp/manifest.ts`, so check-layers scans this plugin from this
  task on, and this task's `npm run lint` checks `acp-fold.ts`'s imports.

GIVEN a plain fold WHEN it reads `in` `session/prompt` `a3` with text `hi`, `out` two `agent_message_chunk`s with no
`messageId`, then `out` `{"jsonrpc":"2.0","id":"a3","result":{"stopReason":"end_turn"}}` THEN the effects are, in
order: user entry `user-a3` (`sent`), `userMessage`, `turnStarted`, activity `working`, assistant `assistant-a3`
streaming, user `user-a3` `received`, assistant `assistant-a3` with both texts, assistant `assistant-a3` final, result
`result-a3` (`end_turn`, duration from the two lines' `at`), `turnEnded`, activity `idle`.
GIVEN the same lines in a log WHEN `replayAcpLog` runs THEN it emits `user-a3`, `assistant-a3` and `result-a3` once
each in their last versions, then controls and activity `idle`.

Tests (`acp-fold.test.ts` builds lines with helpers `inLine(seq, at, message)`, `outLine(seq, at, message)` and
`update(sessionUpdate, fields)`, and a test dialect `TEST_DIALECT` whose `isAdvertised` reads
`agentCapabilities._meta.test`, whose `foldDialectLine` takes `_test/ping` notifications (emitting a `log` effect
`ping`), and whose readers read `_meta.test.agentId`, `_meta.test.trigger` and `_meta.test.cost`):
- `acp-decoder.test.ts`:
  - `decode_Lines_ClassifiesAndPairs: $label` — rows: `err` text → `stderr`; `out` `x` → `unparsed`; `in` request
    `a1` `session/prompt`, then `out` result `a1` → `answers: 'session/prompt'`; `out` request `7`
    `session/request_permission`, then `in` result `7` → `answers: 'session/request_permission'`; `out` result `a9`
    with no request → `answers: null`; `in` request `a1`, then `out` result with number id `1` → `answers: null`;
    a second `out` result `a1` after the first → `answers: null`.
- `acp-fold.test.ts`:
  - `foldAcpLine_Turn_EmitsInOrder: $label` — `it.each`, each row a line list and the full expected effect list
    (kinds and the fields that differ), from a fresh state with no dialect:
    | label | lines | asserts |
    |---|---|---|
    | a plain reply | the GIVEN above | the GIVEN's list exactly |
    | two messageIds | prompt `a3`; chunk `m1` `Hel`; chunk `m1` `lo`; chunk `m2` `Bye`; result | `assistant-m1` final (text `Hello`) comes before `assistant-m2` starts; `assistant-m2` final before `result-a3` |
    | a thought then a reply | prompt; thought chunk `x` (no id); message chunk `y` (no id); result | `thinking-a3` final before the result, `assistant-a3` text `y` |
    | text, tool, text | prompt `a3`; message chunk `Look` (no id); `tool_call c1`; message chunk `Done` (no id); result | `assistant-a3` text `Look` final at the `tool_call`, before `tool-c1`; `assistant-a3-2` text `Done`, final before `result-a3` |
    | thought, text, thought | prompt `a3`; thought chunk `a` (no id); message chunk `b` (no id); thought chunk `c` (no id); result | `thinking-a3` text `a`, final when `b` starts; `assistant-a3` text `b`, final when `c` starts; `thinking-a3-2` text `c`; no entry sent again after it is final |
    | instructions left out | prompt whose blocks are `[{type:'text',text:'Rules',_meta:{'auri-app/instructions':true}},{type:'text',text:'hi'}]` | user entry text `hi` |
    | an image | prompt with an image block `{mimeType:'image/png',data:'AAA'}` and text `look` | user entry `images: [{ mediaType: 'image/png', data: 'AAA' }]` |
    | a slash line | prompt text `/review now` | `skillStarted { skill: 'review', args: 'now' }` after `userMessage` |
    | a cancelled turn | prompt; result `{stopReason:'cancelled'}` | `user-a3` sent again `notReceived`; result `cancelled` |
    | a failed turn | prompt; error `{code:-32603,message:'boom',data:{exitReason:'Failed'}}` | notice `Turn failed: boom (Failed)` tone `error`; result `stopReason: 'failed'`, `costUsd: null` |
    | usage gives the cost | prompt `a3`; `usage_update {used:900,size:1000,cost:{amount:0.5,currency:'USD'}}`; result; prompt `a5`; usage amount 0.75; result | `usage` event `contextTokens: 900, contextWindow: 1000, spendUsd: 0.5`; `result-a3.costUsd` 0.5; `result-a5.costUsd` 0.25 |
    | a non-USD cost | usage `cost: {amount: 3, currency: 'EUR'}`; result | `spendUsd: null`; `costUsd: null` |
    | two prompts open | prompt `a3`; prompt `a4`; result `a3`; result `a4` | one `turnStarted`, after `a3`'s `userMessage`; one `turnEnded`, after `result-a4` |
    | a thought with a messageId | prompt; thought chunk `t1` `x`; result | entry `thinking-t1` |
    | a resource link | prompt; message chunk with block `{type:'resource_link',uri:'file:///p/a.ts',name:'a.ts'}` after a text chunk `See` | `assistant-a3` text `See\nfile:///p/a.ts` |
    | a load result ends open messages | `in` `session/load a2`; `out` agent chunk (no id); `out` result `a2 {}` | the assistant entry final at the result |
  - `foldAcpLine_Tools_TracksEachCall: $label` — rows: `tool_call {toolCallId:'c1', name:'Bash', title:'Run ls', kind:'execute', status:'in_progress', rawInput:{command:'ls -la\npwd'}}` → entry `tool-c1` name `Bash`, summary `ls -la`, `toolStarted`; then `tool_call_update {toolCallId:'c1', status:'completed', content:[{type:'content',content:{type:'text',text:'a'}}]}` → result `{ text: 'a', isError: false }`, `toolFinished ok: true`; a call with no `name`, title `Read file` → name `Read file`; no `rawInput` and no name → summary is the title; a `failed` update → `isError: true`, `ok: false`; an `edit` call with locations `/p/a.ts` and `/p/a.ts` completed → one `fileWritten /p/a.ts`; an `edit` call with no locations and a diff on `/p/b.ts` → `fileWritten /p/b.ts`; an `edit` call that fails → no `fileWritten`; an update for unknown `c9` → entry `tool-c9`; empty content and `rawOutput: {n:1}` → text `{"n":1}`; a `tool_call` that carries `status: 'completed'` itself → `toolStarted`, then the result and `toolFinished ok: true` from that one line; `completed`, then a `failed` update → `result.isError` stays false and one `toolFinished` only.
  - `foldAcpLine_Updates_MapToEffects: $label` — rows: `plan` → entry kind `fake-acp:plan` id `plan` (seed `harnessId:
    'fake-acp'`); `plan_update` items `p1` then `plan_removed p1` → entry `plan-p1` twice, the second with two raw
    lines; `available_commands_update [{name:'help',description:'Help',input:{hint:'topic'}}]` → `commands [{ name:
    'help', description: 'Help', argumentHint: 'topic', aliases: [] }]`; the same again → no second effect; `notice
    {severity:'error',title:'Disk full',description:'Free space'}` → notice `Disk full — Free space` tone `error`;
    `notice {severity:'warning',title:'Careful'}` → tone `info`; `session_info_update` → raw entry; a `session/update`
    whose `update` has no `sessionUpdate` → raw entry; `out` notification `_x/unknown` → raw entry; `out` `oops` →
    raw entry; `err` `trace` → `log` `trace` and `state.lastStderr` `trace`; `plan_removed` for unknown `p9` → no effect; `out` request
    `fs/read_text_file` → no effect.
  - `foldAcpLine_Controls_FollowTheAgent: $label` — rows: `initialize` request `a1`, result; `session/new` `a2` result
    with the Auri controls of 08's test → `controls` with three controls and `state.sessionId`; `current_mode_update`
    to a listed mode → `controls` with the new value; `in` `session/set_mode a4 {modeId:'auto'}` then result `a4 {}` →
    the mode control's value `auto`; `session/set_config_option` error -32602 → one `log` `session/set_config_option
    refused: <message>` and no `controls`; `session/new` error -32000 `Authentication required` → notice
    `session/new failed: Authentication required` tone `error`; `initialize` error `boom` → notice `initialize failed:
    boom` tone `error`; `session/load` error -32002 `Unknown session` → notice `session/load failed: Unknown session`;
    `config_option_update` with the model option's `currentValue` changed → `controls` with the new value.
  - `foldAcpLine_Compaction_PairsStartAndEnd: $label` — rows: `in_progress` then `completed` (lines 2 000 ms apart,
    `contextTokens` 50 000 from an earlier usage) → `compactionStarted harness`, `compactionEnded done beforeTokens
    50000 durationMs 2000`, entry `compaction-c1` `afterTokens: null`; then `usage_update used 8000` → the entry again
    with `afterTokens: 8000` before the `usage` event; `failed` → `compactionEnded failed`, no entry; `cancelled` →
    `interrupted`; `completed` with no `in_progress` → `compactionStarted` then `compactionEnded` at the same `at`;
    with `TEST_DIALECT` advertised and `_meta.test.trigger: 'app'` → trigger `app`.
  - `foldAcpLine_Subagents_SpawnAndFinish: $label` — `running` → `agentSpawned { agentId: 's1', name: 'Explorer',
    description: 'Looks', agentType: 'subagent' }`; `running` again → nothing; `idle end_turn` → `agentFinished done`;
    `idle cancelled` → `failed`; `running` after finished → `agentSpawned` again; `requires_action` → nothing.
  - `foldAcpLine_Permissions_TrackOpenRequests` — `out` request `7` `session/request_permission` during a turn → activity
    `waiting`, `openPermissions` holds `7`; `in` result `7` → activity `working`, empty; a malformed request → not
    tracked.
  - `foldAcpLine_UserChunks_OnlyOutsideAPrompt: $label` — during a prompt a `user_message_chunk` adds no entry;
    outside a prompt, chunks `u1` `Hi`, `u1` ` there`, an agent chunk, then a chunk with no id → entries `user-h1` text
    `Hi there` delivery null, `assistant-h1`, `user-h2`; outside a prompt, a chunk whose block carries
    `_meta: {'auri-app/instructions': true}` → no entry.
  - `foldAcpLine_Dialect_RunsOnlyWhenAdvertised: $label` — seed with `TEST_DIALECT`: before `initialize`'s result a
    `_test/ping` is a raw entry; after a result advertising `_meta.test` it is the `log` `ping` and no raw entry; a
    result without it → `log` `agent did not advertise the test dialect; running plain ACP` and pings stay raw;
    advertised, a tool call with `_meta.test.agentId: 'sub'` → `agentId: 'sub'`; a prompt result with
    `_meta.test.cost: 0.3` → `costUsd: 0.3`.
  - `advanceAcpFold_Grace_AbandonsTheTurn: $label` — prompt at 1 000, `session/cancel` at 2 000: `nextAcpFoldDeadline`
    7 000; `advanceAcpFold(6 999)` → no effects; `advanceAcpFold(7 000)` → `turnEnded`, notice `The agent did not stop
    within 5 s; showing the session idle.` at 7 000, activity `idle`; a later result for the prompt → only `log`
    `late response to a3 after the interrupt grace`; a result before 7 000 → the normal end and `nextAcpFoldDeadline`
    null; `session/cancel` with no open prompt → `nextAcpFoldDeadline` null; a second `session/cancel` at 3 000 →
    the deadline stays 7 000; after the grace, prompt `a5` at 8 000 → `turnStarted` and activity `working` again, then
    `a3`'s late result → only the `log`, then `a5`'s result → `turnEnded`, activity `idle`.
  - `foldAcpProcessClosed_OpenWork_Ends` — an open prompt with one chunk and an open compaction: assistant final,
    `user-a3` `notReceived`, `compactionEnded failed`, activity `idle`, `openPermissions` empty.
  - `replayAcpLog_Log_MatchesTheLiveFold` — the "a plain reply", "tools" and "compaction" lines folded live (collecting
    effects) and replayed from a fresh state: every entry id appears once in the replay, at its first live place, with
    its last live version; `sessionStarted` first; then controls, commands and activity, as `assembleReplay` orders
    them; the replayed state's `openPermissions` equals the live one's.
  - `historyEntries_LoadReplay_GivesOneEntryEach` — a `session/load` replay (`user_message_chunk` `first`, two agent
    chunks, `usage_update`, `user_message_chunk` `second`, one agent chunk) → `[user-h1 'first', assistant-h1, user-h2
    'second', assistant-h2]`. The input is the replay lines followed by the load's `out` result line, so both
    assistants read `streaming: false` (the last message stays streaming until that result).

Done when: `npm run typecheck` passes; `npm run lint` passes; the test gate runs the two test files above.

Deferred to 16: none (task 16's ACP session checks, written by 12–14, show these entries on screen).

Commit: one commit for the group.

## Proof
