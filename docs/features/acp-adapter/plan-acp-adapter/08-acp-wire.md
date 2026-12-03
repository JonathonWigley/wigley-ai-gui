# 08 — ACP wire: framing, types, client

Status: not started
Type: Task
Rung: hard · adds the wire types, the JSON-RPC peer and the client that tasks 10–14 all consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/acp/manifest.ts` (bare: `export const acpManifest`, the plugin's id `acp`, name and
  description, no settings, entries or main; task 12 fills it)
- modify `src/plugins/manifests.ts` (the `acp` manifest's line in the built-in list; task 12 adds it to
  `realHarnessPluginIds`)
- create `src/plugins/acp/contract.ts`
- create `src/plugins/acp/main/wire/acp-schema.ts`
- create `src/plugins/acp/main/wire/json-rpc.ts`
- create `src/plugins/acp/main/wire/acp-client.ts`
- create `src/plugins/acp/main/acp-controls.ts`
- test `src/plugins/acp/main/wire/json-rpc.test.ts`
- test `src/plugins/acp/main/wire/acp-client.test.ts`
- test `src/plugins/acp/main/acp-controls.test.ts`

Bookkeeping: `CHANGELOG.md` under `## Unreleased` › `### Added`: "The app speaks the Agent Client Protocol (ACP v1,
schema tag `schema-v1.35.0`) to an agent over stdio, with its own framing and no ACP SDK."

Read first: `docs/features/acp-adapter/design.md` § The wire, § Controls; R22 §§ 2–6
(`~/Documents/ai/wigley-agents/research/reports/2026-12-02-acp-wire-schema/report.md`); R23 findings 2, 4, 14, 17;
Auri's `acp.md` (`~/Documents/ai/wigley-harness/docs/reference/acp.md`, on the `ai` repo's `main`) § Wire, § Session.

Consumes (tree): `HarnessProfile`, `SessionControl`, `ControlChoice`, `CONTROL_ROLES`, `UserMessage` from
`src/contracts/agent.ts`; `isJsonObject`, `JsonObject` from `src/shared/json.ts`.

Produces:
- in `src/plugins/acp/contract.ts`:
  - `export type AcpDialectId = 'auri';`
  - `export interface AcpAgentEntry { id: string; label: string; command: string; args: string[]; profileEnv: string;
    profiles: HarnessProfile[]; dialect: AcpDialectId | null }`
  - `export const AURI_ENTRY: AcpAgentEntry` = `{ id: 'auri', label: 'Auri', command: 'auri', args: ['acp'],
    profileEnv: 'AURI_HOME', profiles: [{ name: 'auri', configDir: '~/.auri' }], dialect: 'auri' }`
- in `src/plugins/acp/main/wire/acp-schema.ts`:
  - `export const ACP_SCHEMA_TAG = 'schema-v1.35.0';` and `export const ACP_PROTOCOL_VERSION = 1;`
  - `export const ACP_METHOD` — `{ initialize: 'initialize', authenticate: 'authenticate', logout: 'logout',
    sessionNew: 'session/new', sessionLoad: 'session/load', sessionList: 'session/list', sessionPrompt:
    'session/prompt', sessionCancel: 'session/cancel', sessionSetMode: 'session/set_mode', sessionSetConfigOption:
    'session/set_config_option', sessionUpdate: 'session/update', requestPermission: 'session/request_permission' }
    as const`
  - `export const ACP_ERROR` — `{ authRequired: -32000, resourceNotFound: -32002, invalidRequest: -32600,
    methodNotFound: -32601, invalidParams: -32602, internalError: -32603 } as const`
  - `export const APP_INSTRUCTIONS_META_KEY = 'auri-app/instructions';`
  - `export type Meta = Record<string, unknown>;`
  - the types listed under Decisions › Types, each `export interface` or `export type` with the field names the
    schema uses
- in `src/plugins/acp/main/wire/json-rpc.ts`:
  - `export type JsonRpcId = string | number;`
  - `export interface JsonRpcErrorObject { code: number; message: string; data?: unknown }`
  - `export type JsonRpcMessage = { kind: 'request'; id: JsonRpcId; method: string; params: unknown } | { kind:
    'notification'; method: string; params: unknown } | { kind: 'result'; id: JsonRpcId; result: unknown } | { kind:
    'error'; id: JsonRpcId | null; error: JsonRpcErrorObject };`
  - `export function parseJsonRpcLine(text: string): JsonRpcMessage | null`
  - `export function requestLine(id: string, method: string, params: unknown): string`
  - `export function notificationLine(method: string, params: unknown): string`
  - `export function resultLine(id: JsonRpcId, result: unknown): string`
  - `export function errorLine(id: JsonRpcId, error: JsonRpcErrorObject): string`
  - `export const ACP_REQUEST_ID_PREFIX = 'a';`
  - `export function requestId(n: number): string` and `export function requestNumber(id: unknown): number | null`
  - `export class JsonRpcRequestError extends Error { readonly code: number; readonly data: unknown }`
  - `export interface IncomingRequest { id: JsonRpcId; method: string; params: unknown }`
  - `export interface IncomingNotification { method: string; params: unknown }`
  - `export interface JsonRpcPeerOptions { write(line: string): void; firstRequestNumber: number; onRequest(request:
    IncomingRequest): void; onNotification(notification: IncomingNotification): void }`
  - `export type ReceiveOutcome = 'result' | 'error' | 'unmatched' | 'request' | 'notification' | 'invalid';`
  - `export interface JsonRpcPeer { request(method: string, params: unknown, id?: string): { id: string; response:
    Promise<unknown> }; notify(method: string, params: unknown): void; respond(id: JsonRpcId, result: unknown): void;
    respondError(id: JsonRpcId, error: JsonRpcErrorObject): void; receive(line: string): ReceiveOutcome; close(reason:
    string): void; nextRequestId(): string; reserveRequestId(): string }`
  - `export function createJsonRpcPeer(options: JsonRpcPeerOptions): JsonRpcPeer`
- in `src/plugins/acp/main/wire/acp-client.ts`:
  - `export const ACP_CLIENT_CAPABILITIES: ClientCapabilities`
  - `export function initializeParams(): InitializeParams`
  - `export function sessionNewParams(options: { cwd: string; mcpServers: McpServerStdio[]; systemPrompt: string |
    null; meta: Meta | null }): SessionNewParams`
  - `export function promptParams(sessionId: string, message: UserMessage, options: { instructions: string | null;
    meta: Meta | null }): PromptParams`
  - `export interface AcpClient { initialize(): Promise<InitializeResult>; newSession(params: SessionNewParams):
    Promise<SessionNewResult>; loadSession(params: SessionLoadParams): Promise<SessionLoadResult>;
    listSessions(params: SessionListParams): Promise<SessionListResult>; prompt(params: PromptParams, id?: string): {
    id: string; response: Promise<PromptResult> }; cancel(sessionId: string): void; setMode(sessionId: string, modeId: string):
    Promise<void>; setConfigOption(sessionId: string, configId: string, value: string):
    Promise<SetConfigOptionResult>; authenticate(methodId: string): Promise<void>; logout(): Promise<void>;
    extension(method: string, params: unknown): Promise<unknown> }`
  - `export function createAcpClient(peer: JsonRpcPeer): AcpClient`
  - `export function isRequestPermissionParams(params: unknown): params is RequestPermissionParams`
  - `export function routeAgentRequest(peer: JsonRpcPeer, request: IncomingRequest, onPermission: (id: JsonRpcId,
    params: RequestPermissionParams) => void): void`
  - `export function permissionResult(optionId: string | null): RequestPermissionResult`
  - `export function optionForDecision(options: readonly PermissionOption[], allowed: boolean): string | null`
- in `src/plugins/acp/main/acp-controls.ts`:
  - `export const ACP_MODE_CONTROL_ID = 'mode';`
  - `export function acpControls(modes: SessionModeState | null | undefined, configOptions: readonly
    SessionConfigOption[] | null | undefined): SessionControl[]`

Decisions:
- **No SDK** (design § Rejected). The plugin owns its framing and types. Nothing is installed or run.
- **`AcpAgentEntry.profiles`** uses the tree's `HarnessProfile` type (`{ name, configDir }`), so the profiles setting
  and `AgentHarnessInfo.profiles` share one shape. `contract.ts` imports only `src/contracts/agent.ts`.
- **Types** (`acp-schema.ts`). Each type names only the fields the adapter reads or writes. Every params and result
  type has an optional `_meta?: Meta`. Optional schema fields are optional (`?`) and may also be `null` where R22
  marks them nullable. The types:
  - `Implementation { name: string; title?: string | null; version: string }`
  - `ClientCapabilities { auth?: { terminal?: boolean }; session?: { notices?: object; compaction?: object }; plan?:
    object; subagents?: object; _meta?: Meta }`
  - `InitializeParams { protocolVersion: number; clientCapabilities: ClientCapabilities }`
  - `AgentCapabilities { loadSession?: boolean; promptCapabilities?: { image?: boolean; audio?: boolean;
    embeddedContext?: boolean }; sessionCapabilities?: { list?: object | null; systemPrompt?: object | null; resume?:
    object | null; close?: object | null }; auth?: { logout?: object | null }; _meta?: Meta }`
  - `AuthMethod = { type?: 'agent'; id: string; name: string; description?: string | null } | { type: 'terminal';
    id: string; name: string; description?: string | null; args?: string[]; env?: Record<string, string> }`
  - `InitializeResult { protocolVersion: number; agentCapabilities?: AgentCapabilities; authMethods?: AuthMethod[];
    agentInfo?: Implementation | null; _meta?: Meta }`
  - `McpServerStdio { name: string; command: string; args: string[]; env: { name: string; value: string }[] }`
  - `SystemPrompt { mode: 'append'; content: TextBlock[] }`
  - `SessionNewParams { cwd: string; mcpServers: McpServerStdio[]; systemPrompt?: SystemPrompt; _meta?: Meta }`
  - `SessionNewResult { sessionId: string; modes?: SessionModeState | null; configOptions?: SessionConfigOption[] |
    null; _meta?: Meta }`
  - `SessionLoadParams { sessionId: string; cwd: string; mcpServers: McpServerStdio[]; systemPrompt?: SystemPrompt;
    _meta?: Meta }` and `SessionLoadResult { modes?: SessionModeState | null; configOptions?: SessionConfigOption[] |
    null; _meta?: Meta }`
  - `SessionListParams { cwd?: string; cursor?: string }`, `SessionInfo { sessionId: string; cwd: string; title?:
    string | null; updatedAt?: string | null; _meta?: Meta }`, `SessionListResult { sessions: SessionInfo[];
    nextCursor?: string | null }`
  - `TextBlock { type: 'text'; text: string; _meta?: Meta }`, `ImageBlock { type: 'image'; data: string; mimeType:
    string }`, `ResourceLinkBlock { type: 'resource_link'; uri: string; name: string }`, `ContentBlock = TextBlock |
    ImageBlock | ResourceLinkBlock | { type: string }`
  - `PromptParams { sessionId: string; prompt: ContentBlock[]; _meta?: Meta }`
  - `StopReason = 'end_turn' | 'max_tokens' | 'max_turn_requests' | 'refusal' | 'cancelled'` and `PromptResult {
    stopReason: StopReason; _meta?: Meta }`
  - `SessionMode { id: string; name: string; description?: string | null }`, `SessionModeState { currentModeId:
    string; availableModes: SessionMode[]; _meta?: Meta }`
  - `ConfigSelectOption { value: string; name: string; description?: string | null }`, `ConfigSelectGroup { group:
    string; name: string; options: ConfigSelectOption[] }`, `SessionConfigOption { id: string; name: string;
    description?: string | null; category?: string | null; type: string; currentValue?: unknown; options?:
    (ConfigSelectOption | ConfigSelectGroup)[]; _meta?: Meta }`, `SetConfigOptionResult { configOptions:
    SessionConfigOption[] }`
  - `ContentChunk { content: ContentBlock; messageId?: string | null }`
  - `ToolKind` (the ten values of R22 § 3), `ToolCallStatus = 'pending' | 'in_progress' | 'completed' | 'failed'`,
    `ToolCallLocation { path: string; line?: number | null }`, `ToolCallContent = { type: 'content'; content:
    ContentBlock } | { type: 'diff'; path: string; oldText?: string | null; newText: string } | { type: 'terminal';
    terminalId: string } | { type: 'session'; sessionId: string }`
  - `ToolCallFields { toolCallId: string; title?: string | null; name?: string | null; kind?: ToolKind | null;
    status?: ToolCallStatus | null; content?: ToolCallContent[] | null; locations?: ToolCallLocation[] | null;
    rawInput?: unknown; rawOutput?: unknown; _meta?: Meta }`
  - `PlanEntry { content: string; priority: 'high' | 'medium' | 'low'; status: 'pending' | 'in_progress' |
    'completed' }`, `AvailableCommand { name: string; description: string; input?: { hint: string } | null }`
  - `SessionUpdate`, discriminated by `sessionUpdate`: `user_message_chunk`, `agent_message_chunk` and
    `agent_thought_chunk` (each `ContentChunk`); `tool_call` and `tool_call_update` (each `ToolCallFields`); `plan`
    (`entries: PlanEntry[]`); `plan_update` (`plan: { type: 'items'; planId: string; entries: PlanEntry[] } | { type:
    'markdown'; planId: string; content: string; path?: string | null }`); `plan_removed` (`planId: string`);
    `available_commands_update` (`availableCommands: AvailableCommand[]`); `current_mode_update` (`currentModeId:
    string`); `config_option_update` (`configOptions: SessionConfigOption[]`); `session_info_update` (`title?: string |
    null; updatedAt?: string | null`); `usage_update` (`used: number; size: number; cost?: { amount: number; currency:
    string } | null`); `notice` (`severity: string; title: string; description?: string | null`); `compaction_update`
    (`compactionId: string; status?: 'in_progress' | 'completed' | 'failed' | 'cancelled' | null; summary?: string |
    null; error?: string | null`); `subagent_update` (`sessionId: string; title?: string | null; description?: string
    | null; state?: { state: 'running' | 'idle' | 'requires_action' | 'unknown'; stopReason?: StopReason | null } |
    null`). Each variant also carries `_meta?: Meta`.
  - `SessionUpdateNotification { sessionId: string; update: SessionUpdate; _meta?: Meta }`
  - `PermissionOptionKind = 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always'`, `PermissionOption {
    optionId: string; name: string; kind: PermissionOptionKind }`, `RequestPermissionParams { sessionId: string;
    toolCall: ToolCallFields; options: PermissionOption[]; _meta?: Meta }`, `RequestPermissionResult { outcome: {
    outcome: 'cancelled' } | { outcome: 'selected'; optionId: string }; _meta?: Meta }`
  - No `fs/*`, `terminal/*` or `elicitation/*` type: the client declares none of them.
- **Line format.** Every written line is `JSON.stringify` of an object whose first key is `jsonrpc: '2.0'`, then
  `id` (when it has one), then `method`, then `params` (left out when `undefined`), or `result` / `error`. No line
  holds a line break: `JSON.stringify` escapes every one inside a string.
- **`parseJsonRpcLine`** returns null for text that is not JSON, not a plain object, or has no `jsonrpc: '2.0'`. With a
  string `method`: a string or number `id` makes a request, an absent `id` a notification, any other `id` null.
  Without `method`: a string or number `id` with `result` (any value, `null` included) and no `error` makes a result;
  an `error` object with a number `code` and a string `message` and no `result` makes an error, whose `id` may also
  be `null`; anything else is null. `params` absent reads as `undefined`.
- **Request ids** are `ACP_REQUEST_ID_PREFIX` + a decimal number: `requestId(3)` is `'a3'`. `requestNumber` returns
  the number for a string matching `/^a([1-9]\d*)$/`, else null. A peer numbers its requests from
  `firstRequestNumber`, up by one per request. A new process passes 1; an attach passes one past the highest
  `requestNumber` among the log's `in` lines (task 12). `nextRequestId()` returns the id the next `request` takes and
  takes nothing. `reserveRequestId()` takes the next number and writes nothing; a later `request(method, params, id)`
  (and `client.prompt(params, id)`) writes under that reserved id and takes no number. Task 12 reserves the id of a
  prompt sent before the agent's `session/new` result, so `send` can return the entry id at once.
- **The peer.** `request` writes `requestLine` and returns `{ id, response }`; the response resolves with `result`
  when a result line with that id arrives, and rejects with `JsonRpcRequestError` (the error's `code`, `message` and
  `data`) on an error line with that id. `receive(line)` parses one stdout line and returns its outcome: a result or
  error whose id no pending request holds is `'unmatched'` and settles nothing; an incoming request calls
  `onRequest`, a notification `onNotification`; a line `parseJsonRpcLine` rejects is `'invalid'` and calls nothing.
  Ids match with `===`, so a number `1` never answers `'a1'`. `close(reason)` rejects every pending request with
  `new Error(\`the agent connection closed: ${reason}\`)`; after it, `request` returns a response that rejects the
  same way and writes nothing, and `notify`, `respond` and `respondError` write nothing. A second `close` does
  nothing.
- **Client capabilities.** `ACP_CLIENT_CAPABILITIES` is exactly `{ auth: { terminal: true }, session: { notices: {},
  compaction: {} }, plan: {}, subagents: {} }`. It has no `fs`, no `terminal` and no `elicitation` key: R23 finding
  2 reads an absent capability as unsupported, so the agent keeps file and shell work in its own process and asks
  only through `session/request_permission`. `initializeParams()` returns `{ protocolVersion: 1, clientCapabilities:
  ACP_CLIENT_CAPABILITIES }`. It sends no `clientInfo`: the field is optional, and the app has no version service to
  fill its required `version`.
- **`initialize()`** rejects with `new Error(\`the agent speaks ACP version ${n}; the app speaks 1\`)` when the result's
  `protocolVersion` is not 1 (R23 finding 1: the client closes on a version it lacks; the caller ends the process).
- **Result checks.** Each typed call checks the one field its callers rely on and rejects with `new Error(\`${method}
  answered an unexpected result\`)` when it is wrong: `initialize` a number `protocolVersion`; `session/new` a
  string `sessionId`; `session/list` a `sessions` array; `session/prompt` a string `stopReason`;
  `session/set_config_option` a `configOptions` array. `session/load`, `session/set_mode`, `authenticate` and `logout`
  accept any plain object result, `{}` included; a non-object result, `null` included, rejects the same way (the
  schema gives each of these responses an object). `extension` returns the result unchecked.
- **Params of each call.** `initialize()` writes `initializeParams()`. `newSession`, `loadSession`, `listSessions` and
  `prompt` write the params object they get, as it is: a key the caller leaves out stays absent, so
  `listSessions({})` writes params `{}`. `setMode(s, m)` writes `{ sessionId: s, modeId: m }`.
  `setConfigOption(s, c, v)` writes `{ sessionId: s, configId: c, value: v }`. `authenticate(m)` writes
  `{ methodId: m }`. `logout()` writes params `{}` (R23 finding 4). `extension(method, params)` writes that method and
  those params.
- **`sessionNewParams`** puts `systemPrompt: { mode: 'append', content: [{ type: 'text', text }] }` only when
  `systemPrompt` is not null, and `_meta` only when `meta` is not null. The caller decides whether the agent
  advertised `sessionCapabilities.systemPrompt` (task 12).
- **`promptParams`** builds the prompt blocks in this order: when `instructions` is not null, one text block `{ type:
  'text', text: instructions, _meta: { [APP_INSTRUCTIONS_META_KEY]: true } }`; then one image block per
  `message.images` item (`{ type: 'image', data, mimeType: mediaType }`), in order; then one text block with
  `message.text` when it is not `''`. The marker lets the fold (task 10) leave the instructions out of the user entry.
  `_meta` is set only when `meta` is not null.
- **`cancel(sessionId)`** sends the notification `session/cancel` with `{ sessionId }`.
- **`isRequestPermissionParams(params)`** is true when `params` is a plain object with a string `sessionId`, a plain
  object `toolCall` and an `options` array. It is the one check: `routeAgentRequest` answers by it, and the fold
  (task 10) tracks an open permission by it, so the answer and the tracking always agree.
- **`routeAgentRequest`** calls `onPermission(id, params)` for `session/request_permission` when
  `isRequestPermissionParams(params)` is true; such a request with other params is answered `respondError(id, { code: -32602, message: 'Invalid params' })`. Every other method is answered
  `respondError(id, { code: -32601, message: \`Method not found: ${method}\` })` (R22 § 5: an unknown request gets
  -32601).
- **`permissionResult(optionId)`** is `{ outcome: { outcome: 'selected', optionId } }`, or `{ outcome: { outcome:
  'cancelled' } }` for null. **`optionForDecision`** returns, for `allowed` true, the first option of kind
  `allow_once`, else the first `allow_always`; for false, the first `reject_once`, else the first `reject_always`;
  null when none fits (design § Permissions: allow maps to `allow_once`, deny to `reject_once`).
- **Controls mapping** (`acp-controls.ts`, design § Controls). `acpControls` returns one `SessionControl` per select
  config option, in the agent's order, after one control for the modes:
  - A config option whose `type` is not `'select'` is left out (the client does not declare
    `session.configOptions.boolean`). Its choices are its `options`, groups flattened in order, each `{ value, label:
    name }`. Its `value` is `currentValue` when that is a string, else null. Its role comes from `category`: `model`
    → `CONTROL_ROLES.model`, `thought_level` → `CONTROL_ROLES.effort`, `mode` → `CONTROL_ROLES.permissionMode`; any
    other category, or none, gives no `role` key.
  - The modes become a control `{ id: ACP_MODE_CONTROL_ID, label: 'Mode', choices: availableModes as { value: id,
    label: name }, value: currentModeId, role: CONTROL_ROLES.permissionMode }`, put first. It is left out when
    `modes` is null or undefined, when any select config option has category `mode` (R23 finding 17: a client that
    reads config options ignores `modes`), or when a config option's id is `'mode'`.
  - Auri's `_meta.auri.role: "permissionMode"` on its modes agrees with this rule, so the mapping reads no `_meta`.

GIVEN a peer with `firstRequestNumber: 1` WHEN it sends `initialize`, `session/new` and `session/prompt` before any
line arrives THEN it writes three lines with ids `"a1"`, `"a2"`, `"a3"` in that order, and each response settles only
its own request whatever order the results arrive in.
GIVEN an incoming `session/request_permission` WHEN `routeAgentRequest` gets it THEN `onPermission` gets its id and
params and nothing is written; GIVEN `fs/read_text_file` THEN the peer writes
`{"jsonrpc":"2.0","id":<its id>,"error":{"code":-32601,"message":"Method not found: fs/read_text_file"}}`.

Tests:
- `json-rpc.test.ts`:
  - `parseJsonRpcLine_Lines_ClassifiesEachShape: $label` — `it.each`; rows (text → expected):
    `{"jsonrpc":"2.0","id":"a1","method":"initialize","params":{"x":1}}` → request id `'a1'`;
    `{"jsonrpc":"2.0","id":7,"method":"session/request_permission"}` → request id `7`, params `undefined`;
    `{"jsonrpc":"2.0","method":"session/update","params":{}}` → notification;
    `{"jsonrpc":"2.0","id":null,"method":"x"}` → null; `{"jsonrpc":"2.0","id":"a2","result":null}` → result `null`;
    `{"jsonrpc":"2.0","id":"a2","error":{"code":-32603,"message":"boom","data":{"exitReason":"Failed"}}}` → error;
    `{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"parse"}}` → error id null;
    `{"jsonrpc":"2.0","id":"a2","result":{},"error":{"code":1,"message":"m"}}` → null;
    `{"id":"a1","result":{}}` (no `jsonrpc`) → null; `not json` → null; `[1]` → null;
    `{"jsonrpc":"2.0","id":"a1","error":{"code":"x","message":"m"}}` → null.
  - `lines_Build_OneLineEach: $label` — `it.each`; `requestLine('a1', 'session/cancel', undefined)` is exactly
    `{"jsonrpc":"2.0","id":"a1","method":"session/cancel"}`; `notificationLine('session/cancel', { sessionId: 's' })`
    is `{"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":"s"}}`; `resultLine(4, {})` is
    `{"jsonrpc":"2.0","id":4,"result":{}}`; `errorLine('x', { code: -32601, message: 'm' })` is
    `{"jsonrpc":"2.0","id":"x","error":{"code":-32601,"message":"m"}}`; a params string holding `a\nb` gives a line
    with no line break.
  - `requestNumber_Ids_ReadsOnlyTheAppsOwn: $id → $n` — `'a1'` → 1, `'a42'` → 42, `'a0'` → null, `'a01'` → null,
    `'b1'` → null, `1` → null, `null` → null.
  - `peer_Requests_NumbersFromTheFirstNumber` — `firstRequestNumber: 5`: `nextRequestId()` is `'a5'` twice; two
    requests write ids `'a5'` and `'a6'`; `nextRequestId()` then `'a7'`; `reserveRequestId()` → `'a7'` and writes
    nothing; the next `request` writes `'a8'`; `request(m, p, 'a7')` then writes `'a7'` and a result for `'a7'`
    settles it; `nextRequestId()` then `'a9'`.
  - `peer_Receive_SettlesOnlyItsOwnRequest: $label` — `it.each`, each after requests `a1` and `a2` are pending:
    | label | line | outcome | a1 | a2 |
    |---|---|---|---|---|
    | result for a2 | `{"jsonrpc":"2.0","id":"a2","result":{"ok":true}}` | `'result'` | pending | resolved `{ ok: true }` |
    | error for a1 | `{"jsonrpc":"2.0","id":"a1","error":{"code":-32602,"message":"bad","data":3}}` | `'error'` | rejected `JsonRpcRequestError` code -32602, message `bad`, data 3 | pending |
    | unknown id | `{"jsonrpc":"2.0","id":"a9","result":{}}` | `'unmatched'` | pending | pending |
    | number id 1 | `{"jsonrpc":"2.0","id":1,"result":{}}` | `'unmatched'` | pending | pending |
    | agent request | `{"jsonrpc":"2.0","id":"a1","method":"session/request_permission","params":{}}` | `'request'` (onRequest called once with id `'a1'`) | pending | pending |
    | notification | `{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s"}}` | `'notification'` (onNotification called once) | pending | pending |
    | invalid | `{}` | `'invalid'` (no callback) | pending | pending |
  - `peer_Close_RejectsPendingAndWritesNothingAfter` — two pending requests reject with message `the agent connection
    closed: exited`; a request after close rejects the same way; `request`, `notify`, `respond` and `respondError`
    after close add no written line; a second `close` changes nothing.
- `acp-client.test.ts` (a peer whose `write` records lines; the test answers through `peer.receive`):
  - `initializeParams_Always_DeclaresTheAdaptersCapabilities` — equals `{ protocolVersion: 1, clientCapabilities: {
    auth: { terminal: true }, session: { notices: {}, compaction: {} }, plan: {}, subagents: {} } }`, and holds no
    `fs`, `terminal`, `elicitation` or `clientInfo` key.
  - `client_Calls_WriteTheirMethodAndParams: $method` — `it.each` over every `AcpClient` method; each row asserts the
    written line's `method` and `params` as Decisions › Params of each call gives them: `initialize()` →
    `initializeParams()`; `listSessions({})` → `{}`; `listSessions({ cwd: '/p', cursor: 'c2' })` → that object;
    `setMode('s1', 'auto')` → `{ sessionId: 's1', modeId: 'auto' }`; `setConfigOption('s1', 'model', 'opus')` →
    `{ sessionId: 's1', configId: 'model', value: 'opus' }`; `authenticate('m1')` → `{ methodId: 'm1' }`; `logout()` →
    `{}`; `cancel('s1')` → a notification with no `id`, params `{ sessionId: 's1' }`; `extension('_auri/steer',
    { a: 1 })` → that method and params; `newSession`, `loadSession` and `prompt` → the params object given.
  - `client_Results_ResolveOnTheExpectedShape` — `initialize` answered `{ protocolVersion: 1, agentCapabilities: {
    loadSession: true } }` resolves with that object.
  - `client_Results_RejectsAnUnexpectedShape: $method` — rows: `initialize` answered `{ protocolVersion: 2 }` rejects
    `the agent speaks ACP version 2; the app speaks 1`; `initialize` answered `{}` rejects `initialize answered an
    unexpected result`; `session/new` answered `{}`, `session/list` answered `{ sessions: 3 }`, `session/prompt`
    answered `{}`, `session/set_config_option` answered `{}` each reject `<method> answered an unexpected result`;
    `session/load` answered `{}` resolves; `session/set_mode` answered `null` and `logout` answered `3` each reject
    `<method> answered an unexpected result`.
  - `sessionNewParams_Options_SetsOnlyWhatIsGiven: $label` — no system prompt and no meta → `{ cwd: '/p', mcpServers:
    [] }` exactly; with `systemPrompt: 'Be brief'` → adds `systemPrompt: { mode: 'append', content: [{ type: 'text',
    text: 'Be brief' }] }`; with `meta: { auri: { sessionId: 'u1' } }` → adds `_meta` with that object.
  - `promptParams_Messages_OrdersInstructionsImagesText: $label` — rows: text only `hi` → `[{ type: 'text', text: 'hi'
    }]`; one image `{ mediaType: 'image/png', data: 'AAA' }` and text `look` → the image block, then the text block;
    instructions `Rules` and text `hi` → `[{ type: 'text', text: 'Rules', _meta: { 'auri-app/instructions': true } },
    { type: 'text', text: 'hi' }]`; an empty text with one image → the image block alone; meta `{ auri: { lineId: 'l1'
    } }` → `_meta` set.
  - `routeAgentRequest_Methods_HandsOnlyPermissions: $label` — a well-formed `session/request_permission` (id 9) →
    `onPermission(9, params)`, no line written; one with `options` missing → line `{"jsonrpc":"2.0","id":9,"error":{"code":-32602,"message":"Invalid params"}}`;
    `fs/read_text_file` (id `'x1'`) → `{"jsonrpc":"2.0","id":"x1","error":{"code":-32601,"message":"Method not found: fs/read_text_file"}}`.
  - `isRequestPermissionParams_Params_ChecksTheShape: $label` — `{ sessionId: 's', toolCall: {}, options: [] }` → true;
    `options` missing → false; `sessionId: 3` → false; `toolCall: null` → false; `null` → false; `[]` → false.
  - `optionForDecision_Options_PicksByKind: $label` — options `[reject_always 'ra', allow_always 'aa', reject_once
    'ro', allow_once 'ao']`: allowed → `'ao'`, denied → `'ro'`; options `[allow_always 'aa', reject_always 'ra']`:
    allowed → `'aa'`, denied → `'ra'`; options `[allow_once 'ao']`: denied → null.
  - `permissionResult_OptionId_SelectsOrCancels` — `'ao'` → `{ outcome: { outcome: 'selected', optionId: 'ao' } }`;
    null → `{ outcome: { outcome: 'cancelled' } }`.
- `acp-controls.test.ts`:
  - `acpControls_States_MapsModesAndOptions: $label` — `it.each`; rows:
    | label | modes | configOptions | expected |
    |---|---|---|---|
    | Auri's controls | `{ currentModeId: 'auto', availableModes: [{ id: 'auto', name: 'Auto' }] }` | `[{ id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'opus', options: [{ value: 'opus', name: 'Opus' }] }, { id: 'effort', name: 'Effort', category: 'thought_level', type: 'select', currentValue: 'high', options: [{ value: 'high', name: 'High' }] }]` | `[{ id: 'mode', label: 'Mode', choices: [{ value: 'auto', label: 'Auto' }], value: 'auto', role: 'permissionMode' }, { id: 'model', label: 'Model', choices: [{ value: 'opus', label: 'Opus' }], value: 'opus', role: 'model' }, { id: 'effort', label: 'Effort', choices: [{ value: 'high', label: 'High' }], value: 'high', role: 'effort' }]` |
    | a mode config option hides the modes | the modes above | `[{ id: 'perm', name: 'Permissions', category: 'mode', type: 'select', currentValue: 'ask', options: [{ value: 'ask', name: 'Ask' }, { value: 'yolo', name: 'Yolo' }] }]` | `[{ id: 'perm', label: 'Permissions', choices: [ask, yolo], value: 'ask', role: 'permissionMode' }]` |
    | grouped options flatten | null | `[{ id: 'model', name: 'Model', type: 'select', currentValue: 'b', options: [{ group: 'g1', name: 'G1', options: [{ value: 'a', name: 'A' }] }, { group: 'g2', name: 'G2', options: [{ value: 'b', name: 'B' }] }] }]` | one control, choices `[a, b]`, value `'b'`, no `role` key |
    | a boolean option is left out | null | `[{ id: 'fast', name: 'Fast', type: 'boolean', currentValue: true }]` | `[]` |
    | a custom category has no role | null | `[{ id: 'speed', name: 'Speed', category: '_speed', type: 'select', currentValue: 7, options: [] }]` | `[{ id: 'speed', label: 'Speed', choices: [], value: null }]` |
    | a config option named mode hides the modes | the modes above | `[{ id: 'mode', name: 'Style', category: 'other', type: 'select', currentValue: 'x', options: [{ value: 'x', name: 'X' }] }]` | one control, id `mode`, label `Style`, no `role` key |
    | nothing | undefined | undefined | `[]` |

Done when: `npm run typecheck` passes; `npm run lint` passes (`scripts/check-layers.mts` refuses a folder under
`src/plugins/` with no `manifest.ts`, about line 952, measured at plan time, which is why this task writes the bare
manifest); the test gate runs the three test files above and `npm test` passes.

Deferred to 16: none (the wire meets a live agent in task 16's ACP checks, which tasks 12–14 write).

Commit: one commit for the group.

## Proof
