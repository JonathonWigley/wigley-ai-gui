# 05 — Forms tools: wait, round_id, outcome open, sendsAtOnce

Status: done
Type: Task
Rung: hard · a new export another task consumes, the tool contract the agent reads, and payload shapes across many outcomes
Wave: 4 · Depends on: 03, 04 (03: the service's open, collect and payload builder; 04: shares `src/plugins/forms/contract.ts`)
Plan: [plan.md](plan.md)

This task puts task 03's service behaviour on the forms tools. `ask_round` takes `wait`. `collect_last_round`
takes `round_id`. The payload gains the outcome `open` and a `round_id`. The tool text says how a send that
returns at once works. The forms plugin exports `sendsAtOnce`, so another plugin can make a session send at once.

Line numbers are from this tree at f5dc1d89. Tasks 03 and 04 land first and move some lines. Re-read each line
before you edit it.

Files:
- modify `src/plugins/forms/contract.ts`
- modify `src/plugins/forms/main/tool-definitions.ts`
- modify `src/plugins/forms/main/forms-tools.golden.txt`
- modify `src/plugins/forms/main/mcp-wording.ts`
- modify `src/plugins/forms/main/round.ts`
- modify `src/plugins/forms/main/round-type.ts`
- modify `src/plugins/forms/main/start.ts`
- modify `src/plugins/forms/main/preview/preview-round.ts`
- modify `src/plugins/forms/main/kinds/registry.ts`
- test `src/plugins/forms/main/tool-definitions.test.ts`
- test `src/plugins/forms/main/mcp-wording.test.ts`
- test `src/plugins/forms/main/round.test.ts`
- test `src/plugins/forms/main/start.test.ts`
- test `src/plugins/forms/main/round-type.test.ts`
- test `src/plugins/forms/main/kinds/registry.test.ts`
- test `src/plugins/forms/main/preview/preview-round.test.ts` and `src/plugins/forms/main/preview/layout-preview.test.ts`, only if they pin the
  removed sample text

Consumes:
- ← 03: `AgentFormSession.open(args, toolUseId, signal, options?: AgentFormOpenOptions)` reads `wait`.
- ← 03: `AgentFormSession.collect(wait: boolean, roundId: string | null, signal: AbortSignal)`.
- ← 03: `AgentFormPayloadOutcome = AgentFormEndKind | 'draft' | 'open'` and
  `AgentFormPayloadContext { formId: string; finishedWaiting: number }` in `src/contracts/agent-forms.ts`.
- ← 03: `AgentFormType.payload(form, outcome: AgentFormPayloadOutcome, body, messagePosted, answeredBy, context: AgentFormPayloadContext)`,
  `AgentFormType.handedBackPayload(form, outcome: AgentFormEndKind, body, messagePosted, answeredBy, context)` and
  `AgentFormAutoAnswer.payload(form, body, context)`. `notShownPayload` and `noFormPayload` take no context.
- ← 03: `AgentFormType.takesRoundIds?: true`. With it set, the tool session strips `wait` from the open tool's
  arguments, passes it as `options.wait`, and reads `round_id` from the collect tool's arguments. Without it, it
  does neither.
- ← 03: `AgentFormServiceDeps.sendsAtOnce?: (sessionId: string) => boolean`.
- ← 04: `src/plugins/forms/contract.ts` already carries the new `HeldRound` fields. This task edits the same file.

Produces (all in `src/plugins/forms/contract.ts` unless named):
- `Outcome` (438-443) gains `'open'`.
- `AnswersPayload` (480-494) gains `round_id?: string`.
- `FormsMainExports` (804-818) gains
  `sendsAtOnce(rule: (sessionId: string) => boolean): Disposable;` with a doc comment: the forms service treats
  a session as sending at once when any registered rule returns true; the consumer's stop removes its rules.
  Task 07 calls it.
- In `round.ts`: `RoundReason` (43-49) gains `{ kind: 'open'; heading: string }`, and a new
  `openResult(kinds: readonly MainItemKind[], round: Round): RoundResult` sits beside `noRoundResult` (370).
  `RoundOutcome` (40) does not change (Decisions, outcome `open`).

Decisions:
- Set `takesRoundIds: true` on the forms round type in `round-type.ts`. Without it, the new schema fields have no
  effect. Primer and audio types do not set it. Confirm and preview share the forms round type (`confirmForms`
  passes `type: roundType`, start.ts:235; `previewRoundType(roundType)`, start.ts:254, spreads it), so they carry
  the flag. Nothing reads it for them: they have no tool session, and they use `NO_FORM_WAKE`. Do not split the
  type. This task adds no test for that; the `confirm` row of `sendsAtOnce_RuleNamesSession_OpenReturnsAtOnce`
  covers the behaviour.
- Render `context.formId` as `round_id`. Render `context.finishedWaiting > 0` as the pinned "more finished"
  sentence with `<n>` = `finishedWaiting`.
- `round_id` placement: `roundPayload` (mcp-wording.ts:186-208) writes keys in order. Put `round_id` right after
  `outcome`.
- `round_id` is set on these payloads: submitted, cancelled, draft, open, auto_answered and the hand-back (the earlier form's id, beside `earlier_heading`). It is not set on the not-shown
  and no-round payloads: they name no saved form.
- Outcome `open`: the result is built like `noRoundResult` (round.ts:370-378). `openResult(kinds, round)` returns
  `{ outcome: 'open', reason: { kind: 'open', heading: round.heading }, results: <each kind id → []>, note: '',
  answeredBy: 'user' }`, whatever the form's draft holds. The forms type's `payload` (round-type.ts:103-107)
  calls `openResult` when the outcome is `open`, and `answersResult` for every other outcome. `answersResult` and
  `REASON_OF_OUTCOME` (round.ts:63-68) do not take `open`: its reason carries the heading, and a constant
  table cannot. So `RoundOutcome` does not gain `'open'`. `roundPayload` then writes the result keys as empty
  lists (`answers: [], findings: [], notices: []`, and `[]` at each registered kind's key), and no `note`.
  `AnswersPayload` keeps its three required arrays. `summaryOf` (mcp-wording.ts:125-145) and `nextOf`
  (147-177) give the pinned texts below.
- "More finished" sentence: when `finishedWaiting` is 1 or more, `nextOf` adds the pinned sentence. Join only the
  non-empty parts of `next` with one space: when the outcome's own `next` is `''` (outcome `finished`, the only
  case with `finishedWaiting` ≥ 1 today), `next` is the sentence alone, with no leading space. When the count is
  0, nothing is added.
- Wire keys: `RESERVED_KEYS` (`src/plugins/forms/main/kinds/registry.ts:23-27`) guards the round's own keys
  from a registered kind. Add `round_id` to `resultKey` and to `argsKey` (collect and the review tools take it
  by that name), and `wait` to `argsKey`. Without this, a kind with `resultKey: 'round_id'` overwrites the id
  in `roundPayload`, and a kind with `argsKey: 'wait'` never sees its list, since the tool session strips
  `wait`.
- `NEXT_ON_DRAFT` (mcp-wording.ts:27-29):
  - Now: `The user has not submitted yet. Call collect_last_round to keep waiting. Do not re-ask these questions and do not open a second form.`
  - After: `The user has not submitted yet. Call collect_last_round with this round_id to keep waiting. Do not re-ask these questions.`
- `askRoundDescription()` (tool-definitions.ts:33-111). Rewrite these parts to the after-state; keep the rest:
  - "…in the wigley-ai-gui app and wait for the answers": say the call waits by default, and returns at once
    with outcome `open` and a `round_id` when `wait` is false or the app makes the session send at once.
  - The approves text ("posts Approved in form… into the session's running turn"): a waiting call posts it into
    the running turn, as now; with no waiting call, the wake carries it.
  - "While the user is still answering another form of this session, an ask_round for a different form waits…":
    keep it for waiting calls. Add that a send that returns at once opens beside the open forms and never comes
    back as a hand-back.
  - "A new form never closes an unfinished one": keep.
  - Add: when the user submits or cancels a form sent at once, the app wakes the session with a message that
    names the `round_id`; the agent then calls `collect_last_round` with that `round_id`.
- `COLLECT_LAST_ROUND_DESCRIPTION` (tool-definitions.ts:120-128): add `round_id`. With it, collect returns that
  form. Without it, collect returns the oldest finished form not yet returned, and `next` says how many more
  wait; with none finished, it re-attaches to the oldest open form. In a session that sends at once, collect
  never waits.
- Schemas: the `ask_round` schema (238-262, `additionalProperties: false`) gains
  `wait: { type: 'boolean', description: … }`. The `collect_last_round` schema (263-280) gains
  `round_id: { type: 'string', description: … }`. Neither is required. Regenerate `forms-tools.golden.txt`
  with the test's snapshot update, then read the diff.
- `withKnownLayouts` (round-type.ts:543-567): task 03 adds the `options` and `roundId` pass-through. Do not
  redo it. Task 03 also reverses round-type.test.ts:545 ('sends no approval when no call waits'); do not redo it.
- `round_id` reaches the payloads in `round-type.ts`: the type's `payload` (103-107), `handedBackPayload`
  (103-122) and `autoAnsweredPayload` (126-136) pass `context.formId` and `context.finishedWaiting` into
  `roundPayload`. `noFormPayload` and `notShownPayload` stay without `round_id`.
- `sendsAtOnce` in forms `start.ts`:
  - Keep a `Set` of entries `{ rule: (sessionId: string) => boolean }` in the plugin's start: one new entry
    object per call. A function registered twice is two registrations, and each `Disposable` deletes only its
    own entry.
  - `createAgentFormService` for `agentsService` (213-233) gets
    `sendsAtOnce: (sessionId) => [...entries].some((entry) => entry.rule(sessionId))`.
  - A rule that throws is not caught. The throw propagates and the agent's call fails, so the bug shows at once.
  - `confirmForms` (234-252), `previewService` (253-266), the primer and the audio picker get no `sendsAtOnce`.
  - The export, in `exports` (556-597), follows `registerKind`:
    `sendsAtOnce: (rule) => consumer.track(<a Disposable that deletes its entry from the set>)`, after it adds the
    entry.
- `preview-round.ts` (113-125): the sample question's context says "Each session keeps at most one open form. A
  form waiting behind it opens only once the open one finishes…". That is false after this plan. Replace it
  with a sentence that is true after the plan, for example that several forms of one session show as tabs in
  one popup. If a preview test pins the old text, update that row.

Pinned values (plan.md, verbatim):
- Outcome `open` summary: `The form "<heading>" is open in the user's popup.`
- Outcome `open` next: `Carry on with work no answer can change. When the user submits or cancels, the app wakes this session with the round_id; then call collect_last_round with that round_id.`
- More finished: `next` ends with `<n> more finished forms wait: call collect_last_round again.` (`<n>` ≥ 1)

GIVEN `ask_round` with `wait: false`, THEN the result is `{ outcome: "open", round_id, summary, next }` with the
pinned texts and the result keys as empty lists, and the saved `args` hold no `wait`.
GIVEN a form with a saved half-answered draft, WHEN its payload is built with outcome `open`, THEN the result
keys are empty lists.
GIVEN a registered kind with `resultKey` `round_id`, or `argsKey` `wait` or `round_id`, THEN the registry
refuses it.
GIVEN a session a registered rule names, WHEN the agent calls `ask_round` without `wait`, THEN the result is
outcome `open`.
GIVEN two rules, WHEN one is disposed, THEN only the other decides.
GIVEN the confirm, preview, primer or audio service, THEN no rule changes its behaviour.
GIVEN `collect_last_round` with `round_id`, THEN the payload is that form's, and carries that `round_id`.
GIVEN two finished forms, WHEN collect runs without `round_id`, THEN the first payload's `next` is
`1 more finished forms wait: call collect_last_round again.` with no leading space.

Tests:
- `mcp-wording.test.ts` 'publishes the round tools as today' (golden file): the updated golden shows `wait` and
  `round_id` and the new descriptions. Break caught: a tool schema or description drifts.
- `mcp-wording.test.ts` `PAYLOAD_ROWS` (687+, read by 'returns $name as today', 913): add rows `open`,
  `submitted with round_id`, `draft with round_id`, `hand-back with round_id`, `more finished (n = 1)` and
  `more finished (n = 2)`. Update the existing rows' expected JSON for `round_id` and the new `NEXT_ON_DRAFT`.
  - The `open` row's expected JSON, for heading `H` and form id `f1`: `{ outcome: 'open', round_id: 'f1',
    summary: 'The form "H" is open in the user\'s popup.', next: <the pinned open next>, answers: [], findings:
    [], notices: [] }`.
  - The `more finished (n = 1)` row is a finished form with `finishedWaiting: 1`; its `next` is exactly
    `1 more finished forms wait: call collect_last_round again.` The existing `submitted` rows
    (`finishedWaiting: 0`) pin that nothing is added at 0; say so in the new rows' comment.
  Break caught: a payload loses `round_id`, puts it in the wrong place, says the wrong `next`, or starts `next`
  with a space.
- `round.test.ts`, `round results` (2165): add a row `open` built by `openResult`, asserting the reason
  `{ kind: 'open', heading: 'H' }` and empty results. Break caught: the `open` outcome gets the wrong reason.
- `round-type.test.ts`, `describe('roundType')` (232): add a test that `roundType.payload(round, 'open', body,
  …)` with a body that answers one question returns `answers: []`. Break caught: a saved partial draft leaks
  into a result that claims no answers.
- `registry.test.ts`, `refuses $case, registering nothing` (26-42): add rows `resultKey round_id`,
  `argsKey round_id` and `argsKey wait`. Break caught: a kind takes a wire key the round owns.
- `tool-definitions.test.ts` `formsTools ask_round schema`: add rows that `wait` and `round_id` are optional and
  typed. Break caught: a required flag or a wrong type.
- `start.test.ts`, new test `sendsAtOnce_RuleNamesSession_OpenReturnsAtOnce`, rows: rule true → `open`; rule
  false → waits; rule disposed → waits; two rules, the true one disposed → waits; two rules, the false one
  disposed → `open`; the same function registered twice, one registration disposed → `open`; the consumer
  stopped → waits; `confirm` with a true rule → still waits. Break caught: the rule does not reach the agents
  service, leaks into confirm, a disposal removes another registration, or the rule outlives its consumer.

Done when:
- `npm run typecheck` passes.
- The test files in Files pass, and the golden file diff shows only the planned changes.
- Runtime checks (a real `ask_round` with `wait: false`, the wake, collect by `round_id`) are in task 09.

Changelog: Agents can send a form without waiting (`wait: false`); the call returns at once with outcome `open`
and a `round_id`, and `collect_last_round` takes a `round_id` to collect one form.

Commit: one commit for the group

## Proof

Commit 9b64abd1 · proof: diff read (golden diff: two descriptions and the wait and round_id schemas only; sendsAtOnce export present); typecheck; worker's forms main 740 pass and full suite 22454 pass with the known watch flake · concerns: roundPayload takes a required context param; ask_round.wait has default true; same-questions at-once sends with different headings share one form (fingerprint ignores heading, today's behaviour); RESERVED_KEYS.resultKey does not reserve answered_by (pre-existing)
