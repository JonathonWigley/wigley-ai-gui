# 05 — Tool surface: research field, schemas, wording

Status: done
Type: Batch
Rung: hard · the research field is parsed and fingerprinted in the question kind, which every round re-send matches on
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/forms/main/kinds/question/question-format.ts`
- modify `src/plugins/forms/main/tool-definitions.ts`
- modify `src/plugins/forms/main/mcp-wording.ts`
- modify `src/plugins/forms/main/forms-tools.golden.txt`
- test `src/plugins/forms/main/kinds/question/question-format.test.ts`
- test `src/plugins/forms/main/mcp-wording.test.ts`
- test `src/plugins/forms/main/tool-definitions.test.ts`

Bookkeeping: `CHANGELOG.md` — one line under `## Unreleased` › `### Added`: `ask_round` questions take a `research`
field, which a reviewing manager reads.
Consumes:  `QuestionResearch`, `Question.research`, `RoundReworkItem`, `AnswerResult.settled_by` / `override` ← 01
Produces:
- `questionKind.parse` reads `research`; `questionKind.describe()` lists it; `fingerprintContent` joins it when sent
- `reviewToolDefinitions()`: `pass_round` items take `settle`; `send_back_round` takes optional `looks` and `items`
- `NEXT_ON_REWORK` kept for a look rework; a new `NEXT_ON_FORM_REWORK` for a rework with no look entry; a new
  `NEXT_ON_MIXED_REWORK` after `NEXT_ON_REWORK` for a rework with both
- `roundPayload` adds `SETTLED_NEXT` to `next` when a result carries `settled_by`
Decisions:
- **`research` parse** (question-format.ts), set only when sent, as `kind` is: `RESEARCH_FIELD = 'research'` joins
  `QUESTION_KNOWN_FIELDS`. Refusals (`RoundError` at the item), each naming the fix:
  - not an object, or a key other than `findings`, `searches`, `forked`, or one of the three missing:
    `research takes exactly findings, searches and forked.`
  - `findings` or `searches` not a list of non-blank strings: `research.<field> must be a list of non-blank strings.`
  - `forked` blank: through `requireText(raw.forked, 'research.forked', at)`.
  - `findings` and `searches` both empty: `research.searches needs at least one search when research.findings is empty.`
  Ids are free strings; nothing checks they exist.
- **Fingerprint**: `research: { findings, searches, forked }` joins `fingerprintContent` only when sent, so a question
  without it hashes as before and `reviewedItem` re-parses it.
- **Schema description** (`RESEARCH_DESCRIPTION`):
  `Optional, but required on every question except a look sign-off and a question with an approves choice when a reviewer reads the form first. The evidence behind a question the settle test left open: findings, the finding and decision ids it rests on (may be empty); searches, the searches you ran, at least one when findings is empty; forked, one line on why it stays open. The user never sees it. The auri:forms skill § Questions.`
  Schema: object, `additionalProperties: false`, required `findings`, `searches`, `forked`; arrays of strings; forked
  a string.
- **pass_round schema** (`reviewItemsSchema`): `settle` — object, `additionalProperties: false`, required `choice` and
  `cite`; `choice` integer minimum 0 (`The 1-based number of your pick; 0 on a finding whose action has no choices.`),
  `action` string enum `FINDING_ACTIONS` (`Required on a finding, refused on a question.`), `cite` string (`The cite
  line of the source the settle rests on: a current finding, a user decision or a line of the user's intent.`).
  `PASS_ROUND_DESCRIPTION` adds, after the items sentence: `Or settle an item in the user's place with settle, alone on its entry: your pick and the cite line of the source it rests on, by the settle test in the auri:forms skill. The settled item leaves the user's form and shows on it as a Decided notice; the asking agent's call gets it answered with your pick, marked settled_by. A look item and an item with a choice that approves an action are refused, and so is a call that would settle every question and finding: answer that form with answer_round.`
- **send_back_round schema**: `required: ['round_id']`; `looks` is `LOOKS_SCHEMA` without `minItems` (required on a
  form with a look item); `items` — array of `{ kind, index, note }`, all required, `note` a string (`What to research,
  settle or re-ask for this item.`), never a look item; `note` description: `What the asking agent should research,
  settle or re-ask; required when no look fails.` `SEND_BACK_ROUND_DESCRIPTION` covers both kinds: a look send-back
  (a fail verdict, its checklist and references, at most `MAX_SEND_BACKS` per look title) and a form send-back (no
  fail: the note is required, at most `MAX_SEND_BACKS` per asking session and form heading; past them pass the form
  with `pass_round`); the asking call returns outcome `rework`; the user sees nothing.
- **`SEND_BACK_ARGS_TEXT`** stays in review-tools.ts (task 07 changes it).
- **Rework wording** (mcp-wording.ts): `reasonNextOf` reads the rework. `RoundReason`'s `rework` is typed `unknown`,
  so read the items through a guard: `items` an array, an entry an object, `checklist` and `note` present when they
  are an array and a string. Three cases:
  - Only entries with `checklist`: today's `NEXT_ON_REWORK`, unchanged.
  - No entry with `checklist` (also no items):
    `NEXT_ON_FORM_REWORK = 'Research and settle what the rework note and each item\'s note name, by the settle test in the auri:forms skill: send each item it settles as a Decided notice. Then send the form again with ask_round. If this came back from ask_round for a form you had just sent, that form was not opened: send it again too.'`
  - Entries with `checklist` and entries with `note`: `NEXT_ON_REWORK`, a space, then
    `NEXT_ON_MIXED_REWORK = 'For each item with a note, research and settle what it names by the settle test in the auri:forms skill, then send the form again.'`
  `summaryOf` for `rework` stays.
- **Settle sentence**: when any result of `answers` or `findings` carries `settled_by`, the next text ends with
  `SETTLED_NEXT`:
  `Each answer marked settled_by "reviewer" is your reviewer's settle, its source in notes: for the rest of this session, settle that kind of question yourself the same way and send it as a Decided notice. An override on it is the user's comment, which overrides the settle.`
  It applies to every reason whose results hold a `settled_by` (`finished`, `stillOpen`, `handedBack`,
  `autoAnswered`). It is the last part of the reason's next text: `nextOf(reason, result, finishedWaiting)` joins
  `reasonNextOf(reason)`, then `SETTLED_NEXT` when a result carries `settled_by`, then `moreFinishedOf`, each part
  that is not empty joined with one space. So `n more finished forms wait` stays last. A payload with no `settled_by`
  is unchanged.
GIVEN a question with `research: { findings: [], searches: [], forked: "x" }` WHEN ask_round parses it THEN it refuses
with `Question 1: research.searches needs at least one search when research.findings is empty.`
GIVEN a question with a valid `research` WHEN the round is fingerprinted THEN the hash differs from the same question
without it, and a question without it hashes as before.
GIVEN a rework whose items have no checklist WHEN the payload is built THEN `next` is `NEXT_ON_FORM_REWORK`.
GIVEN a rework with a look entry and a note entry WHEN the payload is built THEN `next` is `NEXT_ON_REWORK`, a space,
then `NEXT_ON_MIXED_REWORK`.
Tests:
- question-format.test.ts: a `research` row in `'reads each optional field as sent, and leaves it off when not sent: $case'`;
  one row per refusal in the `'refuses $field with $case, naming it'` table.
- round.test.ts is not touched here; the fingerprint row goes in question-format.test.ts beside the parse table
  (`fingerprintContent joins research only when sent`).
- mcp-wording.test.ts `PAYLOAD_ROWS`: add `'a form rework'` (items with `kind` and `note`, the form next),
  `'a mixed rework'` (a look entry with `checklist` and an entry with `note`: `NEXT_ON_REWORK` then
  `NEXT_ON_MIXED_REWORK`), `'answers with a settle'` (a hand-built `RoundResult`, reason `finished`, with
  `finishedWaiting` 1, whose answer carries `settled_by` and `override`: `next` is `SETTLED_NEXT` then the
  `1 more finished form waits` sentence) and `'a draft with a settle'` (reason `stillOpen`: `NEXT_ON_DRAFT` then
  `SETTLED_NEXT`). The `'a rework'` row keeps today's next.
- mcp-wording.test.ts `ERROR_ROWS`: add `'a research with an unknown key'`.
- `forms-tools.golden.txt`: regenerate through `'publishes the round tools as today'` and read the diff: only the
  research, settle and send_back_round parts change.
- tool-definitions.test.ts: a row that `send_back_round` requires only `round_id`.
Done when: compiles; the test gate runs the tests above.
Commit:    one commit for the group

## Proof

Commit 4c6dc8a9c · proof: diff read: research parse/describe/fingerprint, pass_round settle, send_back_round looks/note/items, rework next lines present; wave 2 tsc clean; golden hand-edited, proved at the test gate · concerns: forms-tools.golden.txt hand-edited, unproven until its test runs; SEND_BACK_ROUND_DESCRIPTION uses look-verdicts MAX_SEND_BACKS for the form cap too
