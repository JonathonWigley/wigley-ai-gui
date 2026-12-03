# 01 — Idle rule: dotted keys and the response part

Status: not started
Type: Task
Rung: deep · the host's busy state drives the keep window, the drain and `skipWhileBusy`, and a wrong read ends or keeps a live agent process
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/contracts/session-host.ts`
- modify `src/contracts/session-host-protocol.ts`
- modify `src/session-host/process-table.ts`
- modify `src/plugins/claude-code/main/claude-launch.ts` (one field on `CLAUDE_IDLE_RULE`)
- modify `src/shared/fake-agent-harness.ts` (one field on `FAKE_IDLE_RULE`)
- test `src/session-host/process-table.test.ts`
- test `src/session-host/session-host-test-doubles.ts`
- test `src/session-host/claude-idle-rule-copy.test-support.ts`
- test `src/shared/fake-session-host.test.ts`
- test `src/main/session-host/session-host-client.test.ts`

Bookkeeping: `CHANGELOG.md` under `## Unreleased` › `### Changed`: "The session host speaks protocol 7: after the
update, sessions already running stay with the older host until each turns idle, and new sessions start under the new
host."

Consumes: `IdleRule`, `HostedSpawn`, `SESSION_HOST_PROTOCOL`, `createProcessTable` and `ProcessTable.isBusy` (tree)

Produces:
- in `src/contracts/session-host.ts`, a new required member of `IdleRule`:
  `response: { requestKey: string; idKey: string; requests: readonly string[] } | null;`
- in `src/contracts/session-host-protocol.ts`: `export const SESSION_HOST_PROTOCOL = 7;`
- every `IdleRule` key read as a dotted path (behaviour, no new export)

Decisions:
- **Dotted keys.** Every key the rule names is split on `.` and read from the line's root one object at a time: `key`,
  `sideKey`, `messageIdKey`, `turnEndIdsKey`, `messageEnd.idKey`, `messageEnd.stateKey`, `background.listKey`, each
  key of `background.match`, `response.requestKey` and `response.idKey`. `background.kindKey` is read the same way
  with each item of the list as its root. A plain key is the one-segment case, so every Claude read is unchanged. One
  private helper in `process-table.ts`, `valueAtKey(root: unknown, key: string): unknown`, does every read: it steps
  only into plain objects (`isRecord`, so not arrays and not null) and returns `undefined` when a segment is missing
  or its parent is not a plain object. A top-level key that itself holds a `.` cannot be named; no rule needs one.
  Values (`value`, the value lists, `messageEnd.value`, `match` values) are compared as now.
- **The response part is its own part of the busy state**: `TurnState` gains `openRequests: Set<string>`, and
  `isTurnStateBusy` is true while it is non-empty, beside the main turn, the open messages and the background count.
  It is not folded into `openMessages`, because a turn-end line clears `openMessages` before any message-end line has
  been printed (`closeTurnEndMessages`), and a turn end must never close an unanswered request.
- **Opening** (`readStdinLine`): a stdin line whose value at `requestKey` is one of `requests` adds its value at `idKey`
  to `openRequests` when that value is a string; a number, null or missing id opens nothing. This reads beside the
  existing `busyStdinValues` check, not inside it.
- **Closing** (`readStdoutLine`): a stdout line whose value at `requestKey` is `undefined` and whose value at `idKey` is
  a string in `openRequests` removes it, whether the line carries `result` or `error`. A stdout line carrying the
  `requestKey` (`method`) closes nothing, whatever its id. Ids compare as strings with `===`: a numeric `1` does not
  close `"1"`. A stdin line never closes one (the client's own answers to the agent's requests are stdin lines).
- `requireIdleRule` also requires `response` to be `null` or a plain object with a string `requestKey`, a string
  `idKey` and a string array `requests`; a missing `response` (an older app's rule) fails, as a missing `sideKey` does.
  No new check on the keys' segments: an empty segment simply never matches.
- The Claude rule (`CLAUDE_IDLE_RULE` in `claude-launch.ts`, about line 34, measured at plan time), its copy, the
  fake harness's `FAKE_IDLE_RULE` (`fake-agent-harness.ts` about line 253) and every test literal that types as
  `IdleRule` set `response: null`. The deliberately partial rule in `src/session-host/host-server.test.ts` (about line
  932) stays as it is: it tests a malformed rule.
- The `IdleRule` doc comment in `session-host.ts` drops "Every key is a top-level key of a JSON line" and says each key
  is a dotted path read from the root one object at a time, and documents `response` the way
  `docs/features/session-host/design.md` § The host words it. The protocol comment in `session-host-protocol.ts`
  gains "7 added the idle rule's dotted keys and its response part."
- No change to the host's message shapes: the spawn carries the rule as now, and the bump alone keeps an older host
  from reading a rule it does not know (§ Protocol, already written).

GIVEN a rule with `response: { requestKey: 'method', idKey: 'id', requests: ['session/prompt'] }` WHEN the app writes
`{"jsonrpc":"2.0","id":"a1","method":"session/prompt","params":{}}` THEN the process reads busy until a stdout line
`{"jsonrpc":"2.0","id":"a1","result":{"stopReason":"end_turn"}}` (or an `error` with that id) arrives, and an agent
request `{"jsonrpc":"2.0","id":"a1","method":"session/request_permission","params":{}}` in between leaves it busy.
GIVEN a rule whose `key` is `params.activity`, `value` `idle` and `busyStdoutValues` `['working', 'waiting']` WHEN
`{"jsonrpc":"2.0","method":"_auri/activity","params":{"activity":"working"}}` arrives THEN the process reads busy, and
the same line with `"activity":"idle"` turns it idle.
GIVEN an open request WHEN the app drains the host THEN the process ends only once the response arrives.

Tests (all in `src/session-host/process-table.test.ts`; the file defines two rules beside its line constants:
`ACP_RULE` = `{ key: 'method', value: '', busyStdoutValues: [], busyStdinValues: [], sideKey: null, messageIdKey:
null, messageEnd: null, turnEndIdsKey: null, background: null, response: { requestKey: 'method', idKey: 'id',
requests: ['session/prompt'] } }` and `ACTIVITY_RULE` = the same with `key: 'params.activity'`, `value: 'idle'`,
`busyStdoutValues: ['working', 'waiting']`, `response: null`):
- `responsePart_LineSequences_BusyWhileARequestIsUnanswered: $label → busy $busy` — `it.each`, shaped as the existing
  `turnState_LineSequences_…` test (spawn with `ACP_RULE`, play the steps, assert `table.isBusy('a')` equals `busy`,
  advance to `HOUR_MS`, assert `stdin.writableEnded` equals `!busy`). With `prompt(id)` =
  `{"jsonrpc":"2.0","id":<id>,"method":"session/prompt","params":{}}`:

  | label | steps | busy |
  |---|---|---|
  | a prompt, unanswered | in `prompt("a1")` | true |
  | a prompt and its result | in `prompt("a1")`; out `{"jsonrpc":"2.0","id":"a1","result":{"stopReason":"end_turn"}}` | false |
  | a prompt and its error | in `prompt("a1")`; out `{"jsonrpc":"2.0","id":"a1","error":{"code":-32603,"message":"x"}}` | false |
  | an agent request reusing the prompt's id | in `prompt("a1")`; out `{"jsonrpc":"2.0","id":"a1","method":"session/request_permission","params":{}}` | true |
  | a notification mid-turn | in `prompt("a1")`; out `{"jsonrpc":"2.0","method":"session/update","params":{}}` | true |
  | another id's response | in `prompt("a1")`; out `{"jsonrpc":"2.0","id":"a2","result":{}}` | true |
  | a request not in the list | in `{"jsonrpc":"2.0","id":"a1","method":"initialize","params":{}}` | false |
  | a prompt with a number id | in `prompt(1)` | false |
  | a number id answering a string id | in `prompt("1")`; out `{"jsonrpc":"2.0","id":1,"result":{}}` | true |
  | two prompts, one answered | in `prompt("a1")`; in `prompt("a2")`; out result for `"a1"` | true |
  | two prompts, both answered | in `prompt("a1")`; in `prompt("a2")`; out results for `"a1"` and `"a2"` | false |
  | the client's answer on stdin | in `prompt("a1")`; in `{"jsonrpc":"2.0","id":"a1","result":{}}` | true |

- `dottedKeys_ActivityRule_ReadsTheNestedValue: $label → busy $busy` — `it.each`, same shape, spawned with
  `ACTIVITY_RULE`; `activity(value)` = `{"jsonrpc":"2.0","method":"_auri/activity","params":{"activity":<value>}}`:

  | label | steps (all out) | busy |
  |---|---|---|
  | working | `activity("working")` | true |
  | waiting | `activity("waiting")` | true |
  | working, then idle | `activity("working")`, `activity("idle")` | false |
  | params not an object | `{"method":"_auri/activity","params":"working"}` | false |
  | the dotted name as one top-level key | `{"params.activity":"working"}` | false |
  | the last segment at the top level | `{"activity":"working"}` | false |

- `dottedKeys_EveryKeyNested_ReadsAsTheFlatRule: $label → busy $busy` — `it.each`, spawned with `NESTED_CLAUDE_RULE`,
  defined in the test as `CLAUDE_IDLE_RULE_COPY` with every key the Decisions list prefixed `m.` (`key: 'm.type'`,
  `sideKey: 'm.parent_tool_use_id'`, `messageIdKey: 'm.uuid'`, `messageEnd.idKey: 'm.command_uuid'`,
  `messageEnd.stateKey: 'm.state'`, `turnEndIdsKey: 'm.user_message_uuids'`, `background.match: { 'm.type': 'system',
  'm.subtype': 'background_tasks_changed' }`, `background.listKey: 'm.tasks'`; `kindKey` stays `task_type`, read from
  each item), and every step's line wrapped as `{"m": <line>}`. Rows, each with the busy value the flat
  `turnState_LineSequences_…` row of the same label asserts: "a background subagent at work after its turn ended"
  (true), "that message, at its own lifecycle end" (false), "a message written during a turn, past the result of that
  turn" (true), "a subagent stream_event" (false). A fifth row spawns `ACP_RULE` with `requestKey: 'm.method'`,
  `idKey: 'm.id'`: in `{"m": prompt("a1")}`, out `{"m":{"jsonrpc":"2.0","id":"a1","result":{}}}` → false.
- `drain_OpenRequest_EndsOnlyAtItsResponse` — spawn with `ACP_RULE`, write `prompt("a1")`, `table.drain()`: stdin not
  ended; then out the result for `"a1"`: stdin ended.
- `turnState_OpenRequest_TurnEndKeepsItBusy` (table), on `ACP_RULE` with `value: 'turn_end'` and `busyStdinValues:
  ['steer']`: "a prompt open, then a `turn_end` line" → busy; "a stdin line in both `busyStdinValues` and `requests`
  (a `steer` request), then its turn end" → busy until its response arrives.
- Rows added to `spawn_Throws_ClosesWithTheMessageAndKeepsNoEntry` (error `process a has no well-formed idle rule`
  for each): "the idle rule has no response part, as an older one" (`{ ...IDLE_RULE, response: undefined as never }`),
  "the response part has no requests" (`response: { requestKey: 'method', idKey: 'id' } as never`), "a response
  request is not a string" (`response: { requestKey: 'method', idKey: 'id', requests: [1] } as never`), "the
  `idKey` is not a string" (`response: { requestKey: 'method', idKey: 1, requests: [] } as never`), "the response
  part is not an object" (`response: 'x' as never`).
- Unchanged and still green: `scripts/claude-idle-rule-copies.test.mts` (both copies gain `response: null`), every
  existing `idleRule_…`, `turnState_…`, `keepWindow_…` and `drain_…` row (the plain-key case).

Done when: `npm run typecheck` and `npm run lint` pass; the test gate runs `src/session-host/process-table.test.ts`,
`scripts/claude-idle-rule-copies.test.mts`, `src/session-host/host-server.test.ts`,
`src/main/session-host/session-host-client.test.ts`, `src/shared/fake-session-host.test.ts` and
`src/shared/fake-agent-harness.test.ts`.

Deferred to 16: none (the host's busy reading is pinned by the tests above; the live ACP turn is 16's check on the
plain and Auri paths, written there by its own tasks).

Commit: one commit for the group.

## Proof
