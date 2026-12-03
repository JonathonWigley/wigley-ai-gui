# 05 — Review tools: send_back_round, the guard, answer_round refusal

Status: done
Type: Task
Rung: deep · an async store read between the check and the act on a held form (the hold can end, be released or move during the await), and a save file that another process (record.py) reads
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
- modify `src/plugins/managers/main/review-reminder.ts`
- modify `src/plugins/managers/main/hooks.ts`
- test `src/plugins/managers/main/review-reminder.test.ts`
- test `src/plugins/managers/main/hooks.test.ts`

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
ignored). A malformed list or entry refuses with the tool's args text. The checks run in this order. Each check runs
over every entry in list order (check 6 over every look question in question order) before the next check starts, so
`[{index: 5, …}, {index: 2 (no look), …}]` gives refusal 1. Each refusal verbatim, `<n>` the entry's index, `<title>`
the question's title, `<id>` the round id:
1. an index the round's questions lack: `` `looks names question ${n}, but the round has ${countOf(count, 'question')}.` ``
2. a question with no look: `` `looks names question ${n}, which is not a look sign-off: send looks entries only for questions with a look field.` ``
3. a second entry for one index: `` `looks names question ${n} twice.` ``
4. a fail with an empty checklist: `` `looks entry for question ${n} is a fail with no checklist: list each defect the critic found.` ``
5. a blank `regions` (empty after the leading `REGIONS:` is removed and the rest trimmed): `` `looks entry for question ${n} has no regions: send the critic's REGIONS line.` ``
6. a look question with no entry: `` `looks has no entry for question ${n} "${title}", a look sign-off: send one entry per look question with the critic's verdict.` ``

Two look questions in one round never share a title: 01's `parseRound` refuses that at `ask_round`. A worker that
retitles a look question between rounds starts its send-back count again at 0. This is a known limit of the step-1
key (worker row and title), accepted for step 2.

**Send-back counts** are `verdicts.sendBacksOf(worker_row, title)` for each failing look; 03 caps each count at
`MAX_SEND_BACKS`. A read that rejects refuses the call: `` `The look verdicts file could not be read: ${errorText(error)}. Call ${tool} again.` ``

**`pass_round`** gains optional `looks` (absent means `[]`). After `reach`, when the round holds a look question or
`looks` is non-empty, the checks above run; then a fail whose look has fewer than `MAX_SEND_BACKS` send-backs refuses
(the first by index): `` `Question ${n} "${title}" failed the look critic with ${used} of ${MAX_SEND_BACKS} send-backs used: call ${ROUND_SEND_BACK_TOOL} with round_id ${id} so the asking agent fixes it before the user sees it.` ``
On accept, the shown round is `reviewedRound(…)` with each look question's `rationale` followed by `\n\n` and its
verdict line, set on the shown round's item directly (no re-parse), so the saved `args` keep the worker's text:
- pass: `` `**Look critic:** pass — ${regions}` ``
- fail: `` `**Look critic:** fail after ${MAX_SEND_BACKS} send-backs — ${regions}` `` then one `` `\n- ${line}` `` per
  checklist line
where `regions` is the entry's `regions` with a leading `REGIONS:` removed and the rest trimmed, and each run of
whitespace that holds a line break then replaced by one space (the store keeps `regions` as sent). When `items` also
changes that question's `rationale`, the verdict line goes after the changed rationale. Then `present`, then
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
Then the rework: `items` every fail entry by index, each `{ index, title, checklist, references }`, `references` the
paths of the question's `images(item, homeDir)` whose `isReference` is true, in order; `note` the trimmed note, null
when blank or absent; `send_backs` `{ used, of: MAX_SEND_BACKS }`, `used` the highest of
`Math.min(count + 1, MAX_SEND_BACKS)` over the failing looks.

**A mixed form** — one failing look at the cap, another failing look below it — goes back whole. Its `items` hold both
fail entries, so the worker gets the spent look's checklist too, and its final fail verdict still reaches the user on
a later pass. Each failing look gets an `action: 'send_back'` store line, the spent one too: an `action: 'pass'`
line would tell record.py's report that the user saw a form the user never saw. 03's cap keeps the spent look's
count at 2, so `used` reads 2 of 2, and on the next round `pass_round` accepts that look's fail. The review is `reviewOf(caller, { roundId, items: [], note }, null)`. `service.sendBack(id, review, rework)`;
`'not-held'` refuses with `notHeldText`. Then append one line per entry: `action: 'send_back'` for a fail,
`'pass'` for a pass. The result, verbatim:
`` `Round ${id} went back to "${title}" unanswered with ${countOf(failing, 'look')} to fix; the user saw nothing. Send-backs used: ${used} of ${MAX_SEND_BACKS}. Its next form comes back to you for review.` ``
with the same not-saved sentence appended when the append rejects. The store write follows the end, so a round that
ended during the awaits leaves no line for a send-back that never happened.

**`answer_round`** refuses a round holding a look question, after `reach` and before every other check:
`` `Round ${id} holds a look sign-off (question ${n} "${title}"), which only the user may answer: run the look critic, then call ${ROUND_PASS_TOOL} or ${ROUND_SEND_BACK_TOOL} with its verdict in looks.` ``
naming the first look question.

**The managers plugin's texts** name `send_back_round`, since a look form never takes `answer_round`:
- `reviewReminderText` (`review-reminder.ts`) becomes, verbatim:
  `` `Worker forms wait for your review: ${list}. Review each with pass_round, send_back_round or answer_round (before the user) or release_round or return_round (after the user); a form holding a look sign-off takes pass_round or send_back_round with the look critic's verdict, never answer_round. This reminder comes once per form.` ``
- Both Answers forms switch lines (`hooks.ts`, `before-user`) gain the same last sentence, verbatim:
  ` A form holding a look sign-off is never answered with answer_round: run the look critic, then call pass_round or send_back_round with its verdict in looks.`
  The hook does not know whether the round holds a look, so the sentence is on every before-user hand-off.
- No other wave-2 task touches these four files.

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
  the exact text, `isError`, that the round stays held and that the store file is unchanged. Rows include: each of
  the six `looks` checks; a two-defect row (`[{index: 5}, {index: 2 (no look)}]` → refusal 1); for `send_back_round`,
  "round holds no look sign-off", "no fail entry" and "every failing look at the cap"; for both tools, a files double
  whose store `read` rejects → the "could not be read" text.
- `start.test.ts`, `sendBackRound_FailLeft_ReturnsReworkToTheWorker` — the worker's result JSON holds outcome `rework`,
  the `rework` object exactly, `next` exactly; nothing shows in the presenter; the store line's keys and values exactly.
- `start.test.ts`, `passRound_SendBacksSpent_ShowsTheFailVerdictUnderTheRationale` — store seeded with two `send_back`
  fail lines; the shown round's look rationale equals the worker's rationale, `\n\n`, the fail line and checklist; the
  saved `args` keep the worker's rationale.
- `start.test.ts`, `passRound_LookPass_AddsThePassLineAndStoresIt` — the pass line with `REGIONS:` stripped; one `pass`
  store line with `regions` as sent.
- `start.test.ts`, `sendBackRound_MixedForm_GoesBackWholeAtTwoOfTwo` — two look questions: A with two `send_back`
  fail lines seeded, B with none; both fail. The worker's `rework.items` holds both entries, `send_backs` is
  `{ used: 2, of: 2 }`, the store gains two `send_back` lines (A's and B's). Then a new round of the same two looks
  with A failing and B passing: `pass_round` accepts it.
- `start.test.ts`, `reviewTools_AppendRejects_AddsTheNotSavedSentence: $tool` — a files double whose store `append`
  rejects: `pass_round`'s result is today's text plus the not-saved sentence and the form shows; `send_back_round`'s
  result is its text plus the not-saved sentence and the worker's call still returns `rework`.
- `start.test.ts`, `passRound_ItemsAndLooks_VerdictFollowsTheChangedRationale` — `items` changes the look question's
  `rationale` and `recommend`, and `looks` passes it: the shown rationale is the changed rationale, `\n\n`, then the
  pass line.
- `start.test.ts`, the review contribution's expected `names`, `offline` and `turnRoles` (the row near line 331) gain
  `send_back_round`.
- `review-reminder.test.ts`: the two expected `text` values (near lines 94 and 102) become the new reminder text.
- `hooks.test.ts`: `SWITCH_OFF` and `SWITCH_ON` gain the new last sentence.
- `mcp-wording.test.ts`, a `PAYLOAD_ROWS` row `a rework` — `reworkResult` through `roundPayload` with a context: the
  JSON exactly, key order `outcome, round_id, summary, next, answers, findings, notices, rework`.
- `round-type.test.ts`, in `describe('roundType')`: `reworkPayload_PassesTheReworkThrough`.
- `tool-definitions.test.ts`: the review tool names list gains `send_back_round` last.
- `forms-tools.golden.txt` regenerated with `npm test -- src/plugins/forms/main/mcp-wording.test.ts -u`; its diff holds
  the `looks` schemas, the two description additions and the new tool only.

Done when: `npm run typecheck` passes; `npm test -- src/plugins/forms src/plugins/managers/main/review-reminder.test.ts
src/plugins/managers/main/hooks.test.ts` passes. Live checks: none here; task 09 (Final
verification) runs them.

Commit: one commit for the group.

## Proof

Commit 2213e8880, 9d543966a, e5f25f7d8 (compile fixes) · proof: diff read: every Produces present; wave 2 typecheck passed after two compile fixes (apostrophe in a single-quoted test string; answer_round passed roundId to the narrowed reviewOf); tests at the gate · concerns: resending a look form with the same fingerprint after a rework pre-fills from the held draft; two interleaved send-backs of one worker and look can read the same count; an empty rationale gets a leading blank pair before the verdict line; one start.test advances the clock 2.5 s for a non-zero at
