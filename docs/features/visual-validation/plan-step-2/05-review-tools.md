# 05 — Review tools: send_back_round, the guard, answer_round refusal

Status: not started
Type: Task
Rung: hard · many interacting parts (a new tool, two guarded tools, the round type's rework payload, the store wiring), on settled seams from 01, 02 and 03
Wave: 2 · Depends on: 01, 02, 03
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/forms/main/review-tools.ts`
- modify `src/plugins/forms/main/mcp-wording.ts`
- modify `src/plugins/forms/main/tool-definitions.ts`
- modify `src/plugins/forms/main/round.ts`
- modify `src/plugins/forms/main/round-type.ts`
- modify `src/plugins/forms/contract.ts`
- modify `src/plugins/forms/main/start.ts`
- modify `src/plugins/forms/main/forms-tools.golden.txt`
- test `src/plugins/forms/main/start.test.ts`
- test `src/plugins/forms/main/mcp-wording.test.ts`
- test `src/plugins/forms/main/tool-definitions.test.ts`
- test `src/plugins/forms/main/round-type.test.ts`

Consumes:
- `lookOf(kind: MainItemKind, item: unknown): QuestionLook | null` ← 01
- `images?(item: Item, homeDir: string | null): readonly MarkdownImage[]` on `MainItemKind` ← 01
- `export const LOOK_VERDICTS_FILE = '.agents/wigley-forms/look-verdicts.jsonl';` ← 01
- `sendBack(formId: string, review: AgentFormReview, rework: unknown): 'sent-back' | 'not-held';` on `AgentFormHolds` ← 02
- `reworkPayload?(form: Form, rework: unknown, context: AgentFormPayloadContext): Payload;` on `AgentFormType` ← 02
- `createLookVerdicts(deps: { files: Pick<Files, 'read' | 'append'>; path: string }): LookVerdicts`,
  `LookVerdictLine`, `MAX_SEND_BACKS` ← 03

Produces:
- `export const ROUND_SEND_BACK_TOOL = 'send_back_round';` in `src/plugins/forms/main/mcp-wording.ts`
- `'rework'` in forms' `Outcome` union, and `rework?: RoundRework` on `AnswersPayload`, in `src/plugins/forms/contract.ts`
- `export interface RoundRework { items: { index: number; title: string; checklist: string[]; references: string[] }[]; note: string | null; send_backs: { used: number; of: number }; }`
  in `src/plugins/forms/contract.ts`
- `export function reworkResult(kinds: readonly MainItemKind[], rework: unknown): RoundResult` in
  `src/plugins/forms/main/round.ts`, with `RoundReason` gaining `{ kind: 'rework'; rework: unknown }`
- `reworkPayload` on `createRoundType`'s type in `round-type.ts`
- `createReviewTools` deps gain `verdicts: LookVerdicts`, `homeDir: string`, `clock: Clock` in `review-tools.ts`
- `createForms` returns `lookVerdicts: LookVerdicts` in `src/plugins/forms/main/start.ts` (06 hands its `sendBacksOf`
  to the review hold there)

Decisions:

**Look questions.** A round's look questions are its items of the built-in question kind for which `lookOf` is not
null; a look is named by its 1-based index among the round's questions and by its `title`. `worker_row` is the held
form's `ownerSessionId`, `worker` is `ownerTitle(sessions, ownerSessionId)`, `round` the round id, `at`
`clock.now() / 1000`.

**The `looks` argument** (both tools): a list of `{ index, verdict, regions, checklist }`. `index` an integer ≥ 1,
`verdict` `'pass'` or `'fail'`, `regions` a string, `checklist` a list of strings, optional on a pass (read as `[]`,
ignored). A malformed list or entry refuses with the tool's args text. Checked in this order, each refusal verbatim,
`<n>` the entry's index, `<title>` the question's title, `<id>` the round id:
1. an index the round's questions lack: `` `looks names question ${n}, but the round has ${countOf(count, 'question')}.` ``
2. a question with no look: `` `looks names question ${n}, which is not a look sign-off: send looks entries only for questions with a look field.` ``
3. a second entry for one index: `` `looks names question ${n} twice.` ``
4. a fail with an empty checklist: `` `looks entry for question ${n} is a fail with no checklist: list each defect the critic found.` ``
5. a look question with no entry: `` `looks has no entry for question ${n} "${title}", a look sign-off: send one entry per look question with the critic's verdict.` ``

**Send-back counts** are `verdicts.sendBacksOf(worker_row, title)` for each failing look. A read that rejects refuses
the call: `` `The look verdicts file could not be read: ${errorText(error)}. Call ${tool} again.` ``

**`pass_round`** gains optional `looks` (absent means `[]`). After `reach`, when the round holds a look question or
`looks` is non-empty, the checks above run; then a fail whose look has fewer than `MAX_SEND_BACKS` send-backs refuses
(the first by index): `` `Question ${n} "${title}" failed the look critic with ${used} of ${MAX_SEND_BACKS} send-backs used: call ${ROUND_SEND_BACK_TOOL} with round_id ${id} so the asking agent fixes it before the user sees it.` ``
On accept, the shown round is `reviewedRound(…)` with each look question's `rationale` followed by `\n\n` and its
verdict line, set on the shown round's item directly (no re-parse), so the saved `args` keep the worker's text:
- pass: `` `**Look critic:** pass — ${regions}` ``
- fail: `` `**Look critic:** fail after ${MAX_SEND_BACKS} send-backs — ${regions}` `` then one `` `\n- ${line}` `` per
  checklist line
where `regions` is the entry's `regions` with a leading `REGIONS:` removed and the rest trimmed. Then `present`, then
append one store line per entry, every one `action: 'pass'`, `regions` as sent. The result text stays today's; when
the append rejects it gains
`` ` The look verdicts were not saved (${errorText(error)}), so they do not count toward the send-back cap.` ``
`PASS_ARGS_TEXT` becomes
`` `${ROUND_PASS_TOOL} takes round_id (string), and optional items (list), note (string) and looks (list of {index, verdict, regions, checklist}).` ``

**`send_back_round(round_id, looks, note?)`**, in `review-tools.ts` beside `passRound`, run through `reach` like
`pass_round`. Args text `SEND_BACK_ARGS_TEXT`:
`` `${ROUND_SEND_BACK_TOOL} takes round_id (string), looks (a list of {index, verdict, regions, checklist}, one per look question) and optional note (string).` ``
In order: a round with no look question refuses
`` `Round ${id} holds no look sign-off, so there is nothing to send back: call ${ROUND_PASS_TOOL}, or ${ROUND_ANSWER_TOOL} when you are sure of every item.` ``;
the `looks` checks above; no fail entry refuses
`` `${ROUND_SEND_BACK_TOOL} needs at least one fail verdict in looks; for a round whose looks all pass, call ${ROUND_PASS_TOOL}.` ``;
every failing look already at `MAX_SEND_BACKS` refuses
`` `Every failing look in round ${id} has used its ${MAX_SEND_BACKS} send-backs: call ${ROUND_PASS_TOOL} with the fail verdicts, and the user judges the look with the critic's checklist.` ``
Then the rework: `items` the fail entries by index, each `{ index, title, checklist, references }`, `references` the
paths of the question's `images(item, homeDir)` whose `isReference` is true, in order; `note` the trimmed note, null
when blank or absent; `send_backs` `{ used, of: MAX_SEND_BACKS }`, `used` the highest of each failing look's count
plus one. The review is `reviewOf(caller, { roundId, items: [], note }, null)`. `service.sendBack(id, review, rework)`;
`'not-held'` refuses with `notHeldText`. Then append one line per entry: `action: 'send_back'` for a fail,
`'pass'` for a pass. The result, verbatim:
`` `Round ${id} went back to "${title}" unanswered with ${countOf(failing, 'look')} to fix; the user saw nothing. Send-backs used: ${used} of ${MAX_SEND_BACKS}. Its next form comes back to you for review.` ``
with the same not-saved sentence appended when the append rejects. The store write follows the end, so a round that
ended during the awaits leaves no line for a send-back that never happened.

**`answer_round`** refuses a round holding a look question, after `reach` and before every other check:
`` `Round ${id} holds a look sign-off (question ${n} "${title}"), which only the user may answer: run the look critic, then call ${ROUND_PASS_TOOL} or ${ROUND_SEND_BACK_TOOL} with its verdict in looks.` ``
naming the first look question.

**The round type's rework payload.** `reworkPayload: (_round, rework, context) => roundPayload(kinds(), reworkResult(kinds(), rework), context)`.
`reworkResult`: outcome `'rework'`, reason `{ kind: 'rework', rework }`, every kind's results `[]`, note `''`,
answeredBy `'user'` (so no `answered_by` key). In `mcp-wording.ts`, `summaryOf` for `rework`:
`The reviewer sent this form back unanswered; the user saw none of it.`; `reasonNextOf` for `rework` is
`NEXT_ON_REWORK`, verbatim:
`` `Fix each item in rework against its checklist and reference images, render it again, then send the form again with ${ROUND_OPEN_TOOL}. If this came back from ${ROUND_OPEN_TOOL} for a form you had just sent, that form was not opened: send it again too.` ``
`roundPayload` writes `rework` (the value as given, typed `RoundRework` — `send_back_round` is its one writer and the
file returns what it wrote) last, after the kinds' result lists, only for reason `rework`.

**Tool definitions** (`tool-definitions.ts`). One `LOOKS_SCHEMA`:
`{ type: 'array', items: { type: 'object', additionalProperties: false, required: ['index', 'verdict', 'regions'], properties: { index: { type: 'integer', minimum: 1, description: "The look question's 1-based number among the form's questions." }, verdict: { type: 'string', enum: ['pass', 'fail'], description: "The look critic's verdict." }, regions: { type: 'string', description: "The critic's REGIONS line, as it wrote it." }, checklist: { type: 'array', items: { type: 'string' }, description: 'Each defect the critic found, one per entry; required on a fail.' } } }, description: "The look critic's verdict for each question with a look field, one entry each." }`.
`pass_round` gains `looks: LOOKS_SCHEMA`, and `PASS_ROUND_DESCRIPTION` gains, at its end:
`` ` A form holding a question with a look field needs looks, one entry per look question with the look critic's verdict. A fail is refused while that look has send-backs left: send the form back with ${ROUND_SEND_BACK_TOOL} instead. Once a look has used its ${MAX_SEND_BACKS} send-backs, a fail passes, and the critic's verdict and checklist show under the item's rationale for the user to judge.` ``
`ANSWER_ROUND_DESCRIPTION` gains, at its end:
`` ` A form holding a question with a look field is refused too: run the look critic, then call ${ROUND_PASS_TOOL} or ${ROUND_SEND_BACK_TOOL}.` ``
`send_back_round` is listed last in `reviewToolDefinitions()`, schema
`{ type: 'object', additionalProperties: false, required: ['round_id', 'looks'], properties: { round_id: REVIEW_ROUND_ID_SCHEMA, looks: { ...LOOKS_SCHEMA, minItems: 1 }, note: { type: 'string', description: 'A note for the asking agent, returned with the rework: what to change beyond the checklists.' } } }`,
description `SEND_BACK_ROUND_DESCRIPTION` verbatim:
`` `Send a form held for your review back to the asking agent unanswered, when the look critic failed one of its looks; the user sees nothing. In looks, send one entry per question with a look field with the critic's verdict, at least one a fail with its checklist. The asking agent's call returns outcome 'rework' with each failing look's checklist, its reference image paths and your note; it renders again and sends a new form, which comes back to you for review. A look is sent back at most ${MAX_SEND_BACKS} times per asking session; once a failing look's send-backs are spent, pass the form with ${ROUND_PASS_TOOL} and its fail verdict, and the user judges the look.` ``

**Wiring** (`start.ts`): `createForms` builds `createLookVerdicts({ files: services.files, path:
services.paths.join(services.homeDir, LOOK_VERDICTS_FILE) })` beside the store and returns it as `lookVerdicts`;
`createReviewTools` gets it with `homeDir: services.homeDir` and `clock: services.clock`. The review contribution adds
`[ROUND_SEND_BACK_TOOL]: REVIEW_OFFLINE` to `offline` and `[ROUND_SEND_BACK_TOOL]: 'reports'` to `turnRoles` (the
user answers nothing, as with `answer_round`); `mainAgentOnly: true` covers it with the rest. `call` routes it.

GIVEN a held round with one look question, no send-backs used, WHEN `pass_round` sends a fail THEN it is refused with
the send_back_round text and the round stays held
GIVEN the same round WHEN `send_back_round` sends that fail with checklist `['Title clipped']` THEN the worker's waiting
`ask_round` returns `outcome: 'rework'` with `rework.items[0]` holding the title, the checklist and the Reference path,
`send_backs: { used: 1, of: 2 }`, the user's popup shows nothing, and the store holds one `send_back` line
GIVEN two `send_back` fail lines for that worker row and look WHEN `pass_round` sends a fail THEN the round shows with
the fail verdict line and checklist under the question's rationale, and the store gains a `pass` line
GIVEN a held round with a look question WHEN `answer_round` answers every item THEN it is refused with the look text

Tests:
- `start.test.ts`, in `describe('presenter route')`, a new table `lookRound_Refusals: $case` over a routed worker's look
  round (images on disk not needed): each refusal above for `pass_round`, `send_back_round` and `answer_round`, asserting
  the exact text, `isError`, that the round stays held and that the store file is unchanged.
- `start.test.ts`, `sendBackRound_FailLeft_ReturnsReworkToTheWorker` — the worker's result JSON holds outcome `rework`,
  the `rework` object exactly, `next` exactly; nothing shows in the presenter; the store line's keys and values exactly.
- `start.test.ts`, `passRound_SendBacksSpent_ShowsTheFailVerdictUnderTheRationale` — store seeded with two `send_back`
  fail lines; the shown round's look rationale equals the worker's rationale, `\n\n`, the fail line and checklist; the
  saved `args` keep the worker's rationale.
- `start.test.ts`, `passRound_LookPass_AddsThePassLineAndStoresIt` — the pass line with `REGIONS:` stripped; one `pass`
  store line with `regions` as sent.
- `start.test.ts`, the review contribution's expected `names`, `offline` and `turnRoles` (the row near line 331) gain
  `send_back_round`.
- `mcp-wording.test.ts`, a `PAYLOAD_ROWS` row `a rework` — `reworkResult` through `roundPayload` with a context: the
  JSON exactly, key order `outcome, round_id, summary, next, answers, findings, notices, rework`.
- `round-type.test.ts`, in `describe('roundType')`: `reworkPayload_PassesTheReworkThrough`.
- `tool-definitions.test.ts`: the review tool names list gains `send_back_round` last.
- `forms-tools.golden.txt` regenerated with `npm test -- src/plugins/forms/main/mcp-wording.test.ts -u`; its diff holds
  the `looks` schemas, the two description additions and the new tool only.

Done when: `npm run typecheck` passes; `npm test -- src/plugins/forms` passes. Live checks: none here; task 09 (Final
verification) runs them.

Commit: one commit for the group.

## Proof

