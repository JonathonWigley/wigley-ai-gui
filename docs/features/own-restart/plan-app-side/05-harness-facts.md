# 05 — What the harness must tell

Status: done
Type: Batch
Rung: hard · adds the harness contract and the fake's members that 09, 14, 15, 16, 17, 19 and 20 consume
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:
- modify `src/contracts/agent.ts`
- modify `src/plugins/claude-code/manifest.ts`
- modify `src/plugins/claude-code/main/stream-decoder.ts` · `src/plugins/claude-code/main/session-usage.ts` · `src/plugins/claude-code/main/compact-window.ts` · `src/plugins/claude-code/main/past-sessions.ts` · `src/plugins/claude-code/main/claude-code-harness.ts` · `src/plugins/claude-code/main/start.ts`
- modify `src/plugins/agents/roster.ts`
- modify `src/shared/fake-agent-harness.ts`
- modify `README.md` · `docs/features/agent-tower/design.md` · `docs/features/usage/design.md`
- test `src/plugins/claude-code/main/stream-decoder.test.ts` · `src/plugins/claude-code/main/session-usage.test.ts` · `src/plugins/claude-code/main/session-fold.test.ts` · `src/plugins/claude-code/main/compact-window.test.ts` · `src/plugins/claude-code/main/past-sessions.test.ts` · `src/plugins/claude-code/main/claude-code-harness.test.ts` · `src/plugins/claude-code/main/start.test.ts`
- test `src/plugins/agents/roster.test.ts` · `src/shared/fake-agent-harness.test.ts`

Trees: wigley-ai-gui@main

Consumes: the `restart` entry kind, for `setHistory` ← 01

Produces, word for word as `plan.md` § File Structure has them:
- in `contracts/agent.ts`: `AgentEvent` `replyEnded`, `UsageAgentEvent.cacheLifetimeSeconds`, `AgentProcess.end(options)`,
  `ModelTierName`, `RestartPlan`, `AgentHarness.restartPlan`, `AgentHarness.transcriptPath`
- in `shared/fake-agent-harness.ts`: `failNextStartLate`, `scriptReply`, `useClaudeTurnOrder`, `setRestartPlan`, `setTranscriptPath`,
  `setHistory`, and `termAfterMs` on the `end` call
- the setting `claude-code.restartSizes`: `{ tiers: Record<ModelTier, number>; unplaced: number }`

## Decisions

**`replyEnded`**
- `decodeStreamEvent` returns today without a word on a `message_delta`. It now pushes `{ type: 'replyEnded' }` when the line's
  `parent_tool_use_id` is no string and `event.delta.stop_reason` is `end_turn`. `tool_use`, null (an interrupt) and every
  other reason push nothing, and so does a subagent's line. The fold stamps `at`, as for every draft.
- It comes before any Stop hook runs, after the reply's last assistant entry. A hook that makes the turn go on gives a second one in
  the same turn, before the one `turnEnded` (`docs/features/agent-chat/claude-stream.md` § A Stop hook that continues the turn).
- A replay gives it again, as it gives every other agent event. The pipe log keeps the stop reason, so nothing changes there.
- `roster.ts` is the only switch over `AgentEvent` that lists every type: add the case beside `turnEnded`. Every other reader
  has a default or an `if`, and stays as it is.

**`cacheLifetimeSeconds`**
- `usageEvent` in `session-usage.ts` writes it from `state.cacheTtlMs`: 3600, 300, or null before a reply wrote the cache. It is always
  written there, so `lastUsage` carries it too. It is optional in the type, so no literal in another plugin breaks.

**`end({ termAfterMs })`**
- SIGTERM goes out `termAfterMs` after stdin closes, `END_GRACE_MS` (3,000) when not given, and SIGKILL `END_GRACE_MS` after that.
  With no option the timing is today's.
- Each of the two signals writes one log line when it is sent: the signal, the row id, the conversation id and the milliseconds since
  the end was asked. There is no line today. A process that exits by itself writes none.
- A second `end` answers the first one's promise, so its option is ignored, a shorter one included.

**`restartSizes` and `restartPlan`**
- The setting stands beside `compactWindows` in the manifest, with `DEFAULT_RESTART_SIZES`: weakest 100,000, weak 150,000, strong
  200,000, strongest 200,000, unplaced 150,000. It has no families of its own: `compactWindows.families` place the model for both.
- `settingInfo` gets the five leaves: `restartSizes.tiers.weakest`, `.weak`, `.strong`, `.strongest` and `restartSizes.unplaced`. Each
  label is `Restart size: <tier> tier` (`Restart size: unplaced model`). Each description says it is the context, in tokens, at which a
  session on such a model restarts as a fresh conversation, that it is read at each check, that it must be under the same tier's
  compact window, and that it acts only with `own-restart.on`.
- README: the five names join `claude-code`'s row in § Settings, and one bullet after `claude-code.compactWindows` gives the defaults and
  the rule of the window.
- `ModelTier` in the manifest becomes an alias of `ModelTierName`, and `MODEL_TIERS` is checked against it, so the names are in one
  place.
- A pure `restartPlanOf(model, source, sizes, windows)` in `compact-window.ts` answers either the plan or the refusal
  `{ tier, size, window }`. `start.ts` reads both settings at each call and passes `restartPlan` in the harness's deps; the harness
  answers `null` for a refusal.
- It refuses when the row's own tier has a size at or above that tier's window, since Claude's compaction would always come first.
  Another tier's bad pair changes nothing for this row. A window that is not a number above 0 sets no limit. A size that is not a
  number above 0 is refused too: 0 would restart every session at each rest.
- One log line for each tier, size and window refused, kept in `start.ts` for as long as the part runs: the check runs at every turn's end.
- `sizes` in the plan holds all five keys, `unplaced` beside the tiers.

**Which model name it gets**
- The caller passes chat's model control value (`RestartFacts.model`, 08). After the start it is what Claude says it applies, turned
  into the choice for it: an alias (`opus`), or the full id (`claude-opus-5-6[1m]`) when no choice stands for it. A session started on
  the default model therefore gives its real model here.
- `familyTierSource` matches a part of the name in any case, so aliases, full ids, dated ids and a `[1m]` suffix are all placed.
- Null, an empty name, the word `default` and a name no rule holds are `unplaced`, and get a plan with that size.

**`transcriptPath`**
- For Claude: the path that `history` reads for the same three arguments. Null when the id is not a Claude session id, or when no file is
  there. A lookup that throws is logged and answers null, so it never rejects.
- `past-sessions.ts` has a private helper of the same name that only joins the path. It stays; the new export beside it,
  `savedTranscriptPath(deps, projectsFolder, sessionId)`, adds the two checks.
- Both new harness members are optional: a harness with neither never restarts this way. Callers test for a plan that is not null,
  never the harness id.

**The fake harness**
- `end(options)` records `{ method: 'end' }`, with `termAfterMs` only when it was given, so today's assertions hold.
- `replyEnded` comes after the final assistant entry and before the `result` entry, in the echo turn and in the tool turn. The self-test
  runs a note turn on an ordinary echo, so it cannot wait for a scripted reply. The other special turns emit none. No suite outside the
  fake's own compares a whole event list of those turns.
- `scriptReply` answers the next send that no special text matches, on any process, once. Its text replaces `fake agent heard: …`. With
  `continuation`: the reply, `replyEnded`, then a second assistant entry with an id of its own; one microtask later `replyEnded`,
  `result` and `turnEnded`. The turn is open all that time, so an `interrupt` made on the second entry ends it as an interrupt does now,
  and the rest does not come.
- `failNextStartLate` lets the next `start` return. In its microtask the process reports its id and `sessionStarted`, then
  `sessionEnded` and `ended({ code: null, error: message })`, with no pid and no controls. A send before that is recorded and
  emits nothing. It touches neither `attach` nor `prepareRun`; `failNextStart` still throws.
- `useClaudeTurnOrder` holds for the whole harness from the call on. Today the user entry, the agent's `turnStarted` and then
  `activity('working')` come in one microtask after `send`. With it, the user entry and `working` come there, and `turnStarted`, the
  entry's `received` state and the rest of the turn one microtask later, as with Claude's `init`.
- `setRestartPlan` sets what `restartPlan` answers for every model, null before. `setTranscriptPath` sets it per id, null before.
- `setHistory` makes `history` answer those entries for the id, still cut by `before`, in place of the "no saved session" error.
  `listSessions` does not change.
- `fakeUsageEvent` carries `cacheLifetimeSeconds: 3600`, which agrees with its expiry one hour on. The cold turn builds on it.

**Docs**: a `replyEnded` row and the lifetime on the `usage` row in agent-tower's § Agent events; the lifetime in usage's § Records, in
`lastUsage` and in the `usage` member.

GIVEN a reply that ends in a tool call WHEN its `message_delta` comes THEN no `replyEnded` goes out
GIVEN a Stop hook that makes the turn go on WHEN the turn ends THEN there were two `replyEnded` and one `turnEnded`
GIVEN `end({ termAfterMs: 15000 })` WHEN 14.9 seconds pass THEN no signal went out; at 15 SIGTERM, at 18 SIGKILL, each logged once
GIVEN a strong size of 300,000 and the window at 300,000 WHEN an Opus row asks twice THEN both answers are null and one line is logged
GIVEN the same settings WHEN a Sonnet row asks THEN it gets its plan
GIVEN a changed size WHEN the next `restartPlan` runs THEN it holds the new size with no restart of the app

Tests:
- `stream-decoder.test.ts`: `messageDelta_StopReason_EndsTheReply`: rows for main `end_turn`, `tool_use`, null, and a subagent's `end_turn`
- `session-usage.test.ts`: rows for one hour, five minutes and unknown. The exact usage events in this file, `session-fold.test.ts`,
  `past-sessions.test.ts` and `claude-code-harness.test.ts` gain the field
- `compact-window.test.ts`: `restartPlanOf_Model_TierAndSizes`: rows for an alias, a full id, `[1m]`, a dated id, `default`, null;
  `restartPlanOf_Refuses`: rows for a size equal to the window, above it, one token under it, a size of 0, a window of 0, another tier's bad pair
- `past-sessions.test.ts`: `savedTranscriptPath_…`: rows for present, missing, a bad id, a folder, a `stat` that throws
- `claude-code-harness.test.ts`: `end_EscalatesToSigtermThenSigkill` becomes a table with and without the option, and checks the two log
  lines; `end_ExitsByItself_LogsNoSignal`; `end_CalledTwice_KeepsTheFirstWait`. Its deps literals gain `restartPlan`
- `start.test.ts`: `restartPlan_ReadsSettingsLive_LogsARefusalOnce`. Its settings literals gain `restartSizes`
- `roster.test.ts`: a `replyEnded` row beside `turnEnded` that keeps the same roster
- `fake-agent-harness.test.ts`: the whole-list rows of echo and tool turns gain `replyEnded`; one test for each new member, and rows for
  the continuation with and without an interrupt

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/claude-code src/plugins/agents src/shared/fake-agent-harness.test.ts src/plugins/chat src/plugins/usage src/plugins/auto-compact src/plugins/manifests.test.ts scripts/readme-coverage.test.mts` passes
- `npm run lint` passes, except its changelog line

Commit: one commit for the group

## Proof

Commit 63b5e17bb · proof: typecheck clean; 1864 tests of claude-code, agents, the fake harness, usage, auto-compact, manifests and the README coverage pass; the chat suite waits for 06 · concerns: FAKE_TURN_TEXTS lists the special texts a second time beside the branches in send; in Claude order a send, end and releaseEnd in one tick can emit ended before turnStarted; the settings text and README name own-restart.on, which 17 adds
