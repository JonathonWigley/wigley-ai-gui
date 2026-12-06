# 02 — Forms main kind memory_review

Status: done
Type: Task
Rung: hard · adds the `memory_review` wire, the shared `MemoryReview` types and the choice table that 05 consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

All paths are in `/Users/jonathonwigley/Documents/wigley-ai-gui`.

Files:
- create `src/plugins/forms/memory-review.ts`
- create `src/plugins/forms/main/kinds/memory-review/memory-review-format.ts`
- test `src/plugins/forms/main/kinds/memory-review/memory-review-format.test.ts`
- create `src/plugins/forms/main/kinds/research-field.ts`
- modify `src/plugins/forms/main/kinds/question/question-format.ts`
- modify `src/plugins/forms/main/kinds/fields.ts`
- modify `src/plugins/forms/main/kinds/formats.ts`
- modify `src/plugins/forms/main/round.ts`
- modify `src/plugins/forms/main/research-required.ts`
- modify `src/plugins/forms/main/review.ts`
- modify `src/plugins/forms/main/tool-definitions.ts`
- modify `src/plugins/forms/main/forms-tools.golden.txt`
- modify `src/plugins/forms/main/review-tools.ts`
- modify `src/plugins/forms/main/mcp-wording.ts` (the comment above `roundPayload` only)
- modify `src/plugins/forms/contract.ts` (`AnswersPayload` only)
- test `src/plugins/forms/main/start.test.ts`
- test `src/plugins/forms/main/kinds/registry.test.ts`
- test `src/plugins/forms/main/round.test.ts`
- test `src/plugins/forms/main/research-required.test.ts`
- test `src/plugins/forms/main/review.test.ts`
- test `src/plugins/forms/main/tool-definitions.test.ts`
- test `src/plugins/forms/main/mcp-wording.test.ts`
- test `src/plugins/forms/main/round-type.test.ts`
- test `src/plugins/forms/main/confirm.test.ts`
- test `src/plugins/forms/main/preview/layout-preview.test.ts`

Consumes: nothing from another task. The kind wire in plan.md § File Structure is the spec.

Produces:
- In `src/plugins/forms/memory-review.ts` (forms root, beside `item-kinds.ts`, so main and page both import it):
  - `export const MEMORY_REVIEW_KIND_SPEC: ItemKindSpec` = `{ id: 'memory_review', argsKey: 'memory_reviews', bodyKey: 'memory_review_answers', resultKey: 'memory_reviews', fingerprintJoinsWhenEmpty: false, answerable: true }`
  - `export type MemoryReviewVerdict = 'keep' | 'discard' | 'replace'`
  - `export interface MemoryReviewEvidence { lead: string; text: string }`
  - `export interface MemoryReview { title: string; summary: string; intro: string; rule: string; evidence: MemoryReviewEvidence[]; if_discarded: string; record: string; replacement: string | null; sources: string | null; recommend: number; rationale: string; research?: QuestionResearch; layout: string | null }`
  - `export interface MemoryReviewChoice { label: string; line: string; verdict: MemoryReviewVerdict }`
  - `export const MEMORY_REVIEW_CHOICES: readonly MemoryReviewChoice[]` (the three rows in Pinned values, in that order)
  - `export function memoryReviewChoices(item: Pick<MemoryReview, 'replacement'>): readonly MemoryReviewChoice[]` — the first two rows when `replacement` is null, all three otherwise
- In `src/plugins/forms/main/kinds/memory-review/memory-review-format.ts`:
  - `export interface MemoryReviewResult extends AnswerResult { record: string; verdict?: MemoryReviewVerdict }`
  - `export const memoryReviewKind: MainItemKind<MemoryReview, AnswerEntry, MemoryReviewResult>`
- In `src/plugins/forms/main/kinds/research-field.ts`: `export const RESEARCH_FIELD = 'research'`, `export function parseResearch(raw: unknown, at: RoundItemPath): QuestionResearch`, `export function researchSchema(description: string): Record<string, unknown>`.
- In `src/plugins/forms/main/kinds/fields.ts`: `export function eitherList(names: readonly string[]): string` (moved from `round.ts`).
- In `src/plugins/forms/main/research-required.ts`: `export function itemsMissingResearch(kinds: readonly MainItemKind[], round: Round): { noun: string; index: number; title: string }[]` (replaces `questionsMissingResearch`).
- `BUILT_IN_KINDS` in `src/plugins/forms/main/kinds/formats.ts` = `[noticeKind, findingKind, memoryReviewKind, questionKind]`.

Decisions:
- Route (a): the id `memory_review` stays outside `BuiltInItemKind`, and `MEMORY_REVIEW_KIND_SPEC` stays outside `BUILT_IN_KIND_SPECS` (plan D-e). `contract.ts`, `item-kinds.ts` and `layout.d.ts` do not change.
- The spec, the item types and the choice table go in the forms-root file `memory-review.ts`. Reason: the page kind (05) needs the same spec, item shape and choice lines, and page code does not import from `main/` (the `item-kinds.ts` precedent).
- Registration order puts `memoryReviewKind` between `findingKind` and `questionKind`. This order follows the rail (findings 10, memory reviews 15, questions 20). Effects: the `ask_round` schema lists `notices, findings, memory_reviews, questions`; a payload reads `answers, memory_reviews, findings, notices`; the empty-round error reads `needs at least one notice, finding, memory review or question.`
- Every round payload now holds `memory_reviews: []` when the round has none (`roundPayload` writes every registered kind's `resultKey`). This is expected. Update each existing expected payload and expected error text; do not filter the key out.
- Entry and answer: the kind reuses `AnswerEntry` and the shared helpers in `main/kinds/answer-results.ts` (`readAnswerEntry`, `recommendedAnswerEntry`, `withoutDontAsk`, `answerResult`). Pattern: `main/kinds/question/question-format.ts`.
- `research`: move `parseResearch`, `parseResearchList`, `RESEARCH_FIELD` and `RESEARCH_FIELDS` from `question-format.ts` into `research-field.ts`, unchanged in behaviour. `researchSchema(description)` returns the research object schema that `question-format.ts` writes today, with the given description. Both kinds use them. The question's `RESEARCH_DESCRIPTION` text does not change.
- `fingerprintContent` writes `title, summary, intro, rule, evidence ([{lead, text}]), if_discarded, record, recommend, rationale`, then `replacement` and `sources` only when not null, then `research` only when sent. `parse(fingerprintContent(item) + layout)` gives an equal item. `reviewedRound` (`round.ts:1052-1121`) then takes `recommend` and `rationale` overrides with no change to `round.ts`.
- A `recommend_action` override on a memory review fails in `parse` as an unknown field. Keep this: the kind has no actions.
- Settle by a reviewer: `settleEntryOf` (`round.ts:1166-1225`) already settles the kind like a question: no look, no `approvedActions`, not the repeat question. One change: today an `action` in the settle of a memory review passes and is dropped in silence. Change the check at `round.ts:1205` from `isQuestion && settle.action !== undefined` to `!isFinding && settle.action !== undefined` (move the `isFinding` line above it). The message stays `takes no action in its settle: send choice and cite.`. Delete the `isQuestion` const if nothing else reads it.
- Research required (plan D-h): a memory review needs `research` under the same rule as a question when a reviewer reads the form first. A memory review has no look and no `approves`, so it has no exemption. `itemsMissingResearch` walks the registered kinds in registration order and reads the question kind (exemptions as today) and the memory review kind (no exemption). Each entry carries its kind's `noun`; `index` is 1-based within its kind. `withResearchRequired` calls it. The error lists each entry as `<noun> <index> "<title>"`, joined by `, `.
- The reviewer's hand-off (`review.ts` `researchLinesOf`) writes a `Research:` line for a memory review too, in the same shape, with the kind's noun. Lines follow kind registration order, so memory reviews come before questions.
- `askRoundDescription` takes `kinds: readonly MainItemKind[]` and builds the kind sentences from the registered kinds (closes the follow-up "`ask_round` still names three item kinds"; task 10 removes the follow-up entry). `formsTools(kinds)` passes its `kinds`.
- Review tool text (`tool-definitions.ts`): `REVIEW_KIND_SCHEMA`, `PASS_ROUND_DESCRIPTION`, `ANSWER_ROUND_DESCRIPTION` and the `settle.action` description change to the copy in Pinned values. `reviewToolDefinitions()` keeps its signature.
- `images(item, homeDir)`: `markdownImages` over `summary`, `intro`, `rule`, each evidence `text`, `if_discarded`, then `replacement` and `sources` when not null, in that order.
- No `approvedActions`: a memory review approves no gated action. `finishedEntry` is `withoutDontAsk`.

Pinned values:
- Choice table (`MEMORY_REVIEW_CHOICES`), in order:

  | # | label | line | verdict |
  |---|---|---|---|
  | 1 | `Keep` | `Keep the rule as recorded.` | `keep` |
  | 2 | `Discard` | `Discard the rule.` | `discard` |
  | 3 | `Replace` | `Replace it with the proposed wording.` | `replace` |

- `noun`: `memory review`.
- Required fields (in this order in the schema's `required`): `title, summary, intro, rule, evidence, if_discarded, record, recommend, rationale`. Known optional fields: `replacement, sources, research, layout`. The schema has `additionalProperties: false`.
- Limits: `evidence` 1 to 9 items, each `{lead, text}` with exactly those two fields; `lead` 1 to 32 code points after trim, one line; `text` non-empty. `record` matches `^[a-z0-9][a-z0-9-]*/D[1-9][0-9]*$`. `recommend` is an integer from 1 to the choice count (2, or 3 with `replacement`). `replacement` and `sources`, when sent, are non-empty strings; absent means null. The schema writes `evidence` with `minItems: 1, maxItems: 9`, `lead` with `minLength: 1, maxLength: 32`, `record` with that `pattern`, `recommend` with `minimum: 1, maximum: 3`.
- Parse errors, each a `RoundError` at the item's path (the kind's noun prefixes it, for example `Memory review 1: `):
  - not an object: `each memory review must be an object.`
  - missing fields: `missing <fields joined by ', '>.`, detail `Required: title, summary, intro, rule, evidence, if_discarded, record, recommend, rationale.`
  - unknown fields: `unknown field(s) <fields joined by ', '>.`, detail `The kind draws Keep, Discard and Replace itself; send no choices.`
  - a blank text field: `requireText`'s message, `<field> must be a non-empty string.` (`replacement` and `sources` included when sent)
  - `evidence` not a list, or with 0 or more than 9 items: `evidence must be a list of 1 to 9 objects; it has <n>.` (`it is not a list.` in place of `it has <n>.` for a non-list)
  - an evidence item that is not an object with exactly `lead` and `text`: `evidence[<n>] takes exactly lead and text.`
  - a lead that is blank, holds a line break or passes 32 code points: `evidence[<n>].lead must be one line of 1 to 32 characters.`
  - a blank evidence text: `evidence[<n>].text must be a non-empty string.`
  - a bad record: `record must be a decision id such as managers/D7; it was <JSON of the value>.`
  - a bad `recommend`: `parseRecommend(raw, title, choiceCount, 'choice', at)` as the question does. With no `replacement`, `recommend: 3` gives `'<title>' has 2 choices; recommend was 3.`
  - `research`: `parseResearch`'s messages, unchanged.
  - `layout`: `parseLayoutField`'s messages, unchanged.
- Result: `answerResult({ title, choiceTexts: labels of memoryReviewChoices(item), recommend }, entry)`, then `record: item.record`, then `verdict` (the picked row's verdict) only when `status` is `answered`. `choice_text` is the bare label.
- `reviewText`: `"<title>" (<record>) — choices: 1) Keep 2) Discard[ 3) Replace]; recommended <n>: <rationale cut to REVIEW_RATIONALE_MAX>`.
- Kind list description (`describe().description`): `Stale recorded rules for the user to keep, discard or replace, one object per decision record. Each draws as a Memory Review card after the findings and before the questions: Memory Review: <title>, the summary, the intro, the rule, the evidence, If discarded, the proposed wording and the sources. The card offers Keep, Discard and, when replacement is sent, Replace; send no choices. Wording: the auri:forms skill.`
- Field descriptions (`describe().items.properties.<field>.description`):
  - `title`: `The rule's short name. The card heads it Memory Review: <title>, and the rail names the item by it.`
  - `summary`: `One or two plain sentences: what the user is asked to decide about the rule. Inline markdown.`
  - `intro`: `What the rule is about and where the user meets it, in a few short sentences. Markdown.`
  - `rule`: `The rule in the user's own words, as the decision record holds them. Markdown.`
  - `evidence`: `1 to 9 items, each one fact that makes the rule look stale: lead, a bold label of 1 to 32 characters (such as Built or Gone); text, the fact in inline markdown.`
  - `if_discarded`: `What changes for the user when the record goes. Markdown.`
  - `record`: `The decision id the card reviews, such as managers/D7.`
  - `replacement`: `Optional. Proposed new wording for the rule. When sent, the card offers Replace as choice 3. Markdown.`
  - `sources`: `Optional. Where the evidence comes from. The card draws it folded. Markdown.`
  - `recommend`: `QUESTION_RECOMMEND_DESCRIPTION` + ` 1 Keep, 2 Discard, 3 Replace (only with replacement).`
  - `rationale`: `QUESTION_RATIONALE_DESCRIPTION`
  - `research`: `researchSchema('Required when a reviewer reads the form first; optional otherwise. The same shape as a question\'s research. The user never sees it. The auri:forms skill § Questions.')`
  - `layout`: `ITEM_LAYOUT_SCHEMA`
- `askRoundDescription(kinds)` changes, every other sentence unchanged:
  - `A form needs at least one question, finding or notice, and may carry any mix of the three.` becomes `` `A form needs at least one ${eitherList(nouns)}, and may carry any mix of them.` `` with the nouns in registration order. With the built-ins: `A form needs at least one notice, finding, memory review or question, and may carry any mix of them.`
  - `the same questions, findings and notices re-attach` becomes `the same items re-attach`.
  - `Answers to questions come back in 'answers' and answers to findings in 'findings'.` becomes `` `Answers come back in one list per kind: ${parts}.` `` where each answerable kind in registration order gives `` `${noun}s in '${resultKey}'` ``, joined by `, `. With the built-ins: `Answers come back in one list per kind: findings in 'findings', memory reviews in 'memory_reviews', questions in 'answers'.`
  - `ask the form's questions and findings in your reply` becomes `ask the form's items in your reply`.
  - `answered every question and finding with its recommendation` becomes `answered every item with its recommendation`.
- `REVIEW_KIND_SCHEMA.description`: `The item's kind id: the singular of the ask_round list it came in, such as question for questions and memory_review for memory_reviews.`
- `PASS_ROUND_DESCRIPTION`: `recommend sets the recommended choice of a question or a finding, rationale a question's rationale,` becomes `recommend sets the recommended choice of a question, a finding or a memory review, rationale the rationale of a question or a memory review,`.
- `ANSWER_ROUND_DESCRIPTION`: `send one entry for every question and finding but the app's repeat question` becomes `send one entry for every item the user answers but the app's repeat question`; `a question {choice, notes?}` becomes `a question or memory review {choice, notes?}`.
- `settle.action` description: `Required on a finding, refused on every other kind.`
- Research error detail (`research-required.ts`): change `the question rests on` to `the item rests on`, `why the question stays open` to `why the item stays open`, and `Or settle the question` to `Or settle the item`. Every other word stays.

GIVEN a round with one memory review that has `replacement` WHEN the user picks choice 3 THEN `memory_reviews[0]` holds `choice: 3, choice_text: 'Replace', record: 'managers/D7', verdict: 'replace'`.
GIVEN a memory review with no `replacement` WHEN a reviewer passes it with `recommend: 3` THEN `pass_round` fails with `Memory review 1: 'X' has 2 choices; recommend was 3.`
GIVEN a reviewed owner WHEN it sends a memory review with no `research` THEN `ask_round` fails with `needs research on memory review 1 "X", since a reviewer reads this form first.`

Tests:
- `memory-review-format.test.ts` (new; `describe('memoryReviewKind')`):
  - `parse_Malformed_ThrowsNamingTheField` — one `it.each` row per parse error in Pinned values, each asserting the exact `problem`.
  - `parse_Valid_ReadsEveryField` — rows: every field sent; no `replacement`, `sources` or `research` (they read null, null, absent); `lead` of exactly 32 code points; 9 evidence items.
  - `fingerprintContent_RoundTripsThroughParse` — rows: with and without `replacement`, `sources`, `research` and `layout`; `parse` of the content (plus layout) equals the item.
  - `result_PerPick_SetsVerdictAndRecord` — rows: choice 1 (`keep`), 2 (`discard`), 3 with replacement (`replace`), 3 with no replacement (untouched, no `verdict`), not applicable (no `verdict`), no pick (untouched).
  - `describe_PublishesThePinnedSchema` — required list, `additionalProperties: false`, and each limit in Pinned values.
  - `reviewText_ListsChoicesRecordAndRecommendation` — rows: two choices, three choices.
  - `images_ReadsEachMarkdownFieldInOrder` — one image per field; the order matches Decisions.
- `registry.test.ts`: change every `['notice', 'finding', 'question']` to `['notice', 'finding', 'memory_review', 'question']`, and the order test to end on `'question', 'poll'`. Add `it('registers memory_review beside the built-ins with its pinned spec')`.
- `round.test.ts`:
  - `settledRound` refusal table: add rows `a memory review settle with an action` (`takes no action in its settle: send choice and cite.`) and `a memory review Replace with no replacement` (`has a settle that answers nothing: pick a choice the item has.`).
  - `settledRound`: add `settledRound_MemoryReview_AnswersAndAddsADecidedNotice` — the result carries `settled_by: 'reviewer'`, `choice_text: 'Discard'`, `verdict: 'discard'`, and the notice title is the item's `title`.
  - `reviewedRound_Overrides_ChangesTheItem`: add a row `a memory review's recommend and rationale`.
  - `reviewedRound_Overrides_Refuses`: add rows `a memory review recommend 3 with no replacement` and `a memory review recommend_action`.
  - `a registered kind`: update the unknown-field and empty-round expected texts for the new order (`…'findings', 'memory_reviews', 'questions', and 'polls'.`; `…notice, finding, memory review, question or poll.`).
  - Update every expected payload that lists the result keys: add `memory_reviews: []`.
- `research-required.test.ts`: rename the `questionsMissingResearch` table to `itemsMissingResearch` with `noun` in each expected entry. Add rows `a memory review missing research` and `a memory review with research`. In `withResearchRequired`, add row `reviewed, a memory review missing` with the pinned problem.
- `review.test.ts` (`handOffText` table): add row `a memory review with research` — its item line from `reviewText` and its `- memory review 1 "…": findings … · searches … · forked: …` line under `Research:`.
- `tool-definitions.test.ts`: the existing test `adds a registered kind's list, with its schema, after the questions` stays. Add rows to the `publishes the $argsKey required fields…` table for `memory_reviews`. Add `askRoundDescription_NamesEachRegisteredKind` — with `[...BUILT_IN_KINDS, pollKind]`, the description holds `notice, finding, memory review, question or poll` and `polls in 'polls'`.
- `mcp-wording.test.ts`: update `a round with no items` and the unknown-field expected texts. The test `publishes the round tools as today` takes the new golden: run `npm test -- -u src/plugins/forms/main/mcp-wording.test.ts`, then read the diff of `forms-tools.golden.txt`. It must show only the `memory_reviews` schema, the changed description sentences and the changed review texts.
- `round-type.test.ts`, `confirm.test.ts`, `preview/layout-preview.test.ts`: add `memory_reviews: []` to each expected payload that lists the result keys.

## Cold-read fixes

- Changelog: `npm run lint` runs `scripts/check-changelog.mts`, which fails a `src/` change with no `## Unreleased`
  entry. Task 10 writes that entry. Every check `npm run lint` runs passes except `check-changelog`, which waits on
  task 10; the make test gate runs lint after task 10.
- `settledRound_MemoryReview_AnswersAndAddsADecidedNotice` pins the code's real strings: title `<title>: Discard`,
  context `Settled in review: Discard. Source: <cite>`, `badge: 'Decided'`.
- One list of the kinds that carry `research`: `export function researchKindsOf(kinds: readonly MainItemKind[]):
  MainItemKind[]` in `main/kinds/research-field.ts`, in registration order. `itemsMissingResearch` and
  `researchLinesOf` both use it; neither names a kind id.
- Tests: one `handOffText` row with a memory review and a question, both with research (memory review lines first);
  one `itemsMissingResearch` row with both missing (memory review first, each entry's `noun`).
- Sweep every "question and finding" sentence that a memory review makes untrue: `PASS_ROUND_DESCRIPTION`,
  `SEND_BACK_ROUND_DESCRIPTION`, `ANSWER_ROUND_DESCRIPTION`, `partialAnswerText` in `review-tools.ts` (~:454) and the
  test in `start.test.ts` that pins it, the comment above `roundPayload` in `mcp-wording.ts`, and `AnswersPayload` in
  `contract.ts` (~:548) gains `memory_reviews`. Name the answerable items generically ("every answerable item") where
  a list of kinds would go stale again. The golden diff shows these sentences too.
- `lead` is stored as sent, untrimmed, as `requireText` returns it; the 1-to-32 rule counts code points after trim.

Done when: `npm run typecheck` and `npm run lint` (all but `check-changelog`, see above) pass; the test gate runs the tests above. Runtime checks (a live form with a memory review, `pass_round` and settle on it) are in "11-final-verification.md".
Commit:    one commit for the group

## Proof

Commit 141f87a5c · proof: diff read: MEMORY_REVIEW_KIND_SPEC in src/plugins/forms/memory-review.ts with the pinned keys, memoryReviewKind registered between finding and question; wave 1 typecheck passed · concerns: golden regen ran the whole suite (8 failures in 2 files, mostly fixed, rerun denied): round.test.ts and memory-review-format.test.ts to watch at the gate; page fixtures lack memory_review_answers; docs say research is question-only (task 10)
