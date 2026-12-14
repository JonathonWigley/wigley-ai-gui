# 05 — Research entries on the review calls

Status: done
Type: Task
Rung: deep · the saved review format crosses the app's tools, its round files and the ai repo's retro audit (06)
Wave: 5 · Depends on: 04
Plan: [plan.md](plan.md)

Files:     modify `src/contracts/agent-forms.ts` · modify `src/plugins/forms/main/kinds/research-field.ts` ·
           modify `src/plugins/forms/main/review-tools.ts` · modify `src/plugins/forms/main/tool-definitions.ts` ·
           modify `src/shared/agent-forms/form-store.ts` · modify `agent-plugin/scripts/relay/README.md` ·
           modify `agent-plugin/rules/manager.md` · modify `src/plugins/forms/main/forms-tools.golden.txt` (regenerated) ·
           test `src/plugins/forms/main/start.test.ts` · test `src/shared/agent-forms/form-store.test.ts` ·
           modify `src/plugins/forms/main/review.ts` · test `src/plugins/forms/main/review.test.ts` ·
           modify `src/plugins/managers/main/hooks.ts` · test `src/plugins/managers/main/hooks.test.ts` ·
           modify `AGENTS.md` (its review tools paragraph) · modify `CHANGELOG.md` (this build's
           `### Changed` line under `## Unreleased`, pinned in 07's Decisions)
Consumes:  nothing from another task. 04 is a dependency because both tasks list the relay README and the golden.
Produces:  in `src/contracts/agent-forms.ts`:
           `export const REVIEW_RESEARCH_OUTCOMES = ['settled', 'forked', 'send_back', 'no_hits'] as const;`
           `export interface ReviewResearch { searches: string[]; findings: string[]; outcome: (typeof REVIEW_RESEARCH_OUTCOMES)[number] }`
           (the same union `plan.md` writes out)
           `AgentFormReviewItem.research?: ReviewResearch` · `AgentFormReviewAnswer.research?: ReviewResearch`
           in `src/plugins/forms/main/kinds/research-field.ts`:
           `export function parseReviewResearch(raw: unknown, at: RoundItemPath): ReviewResearch`
           `export function reviewResearchSchema(description: string): Record<string, unknown>`
           saved round files: `review.items[].research` (pass_round, send_back_round) and `review.answers[].research`
           (answer_round), each `{searches, findings, outcome}` — read by 06

## Decisions

- **Which items need an entry.** Every item of the held form whose kind is answerable (`kind.spec.answerable`):
  questions, findings and memory reviews. Two exemptions: a look sign-off (`lookOf(kind, item) !== null`), whose check
  is the critic's verdict in `looks`, and the app's repeat question (`isRepeatQuestion`), which the asking agent never
  sent. Notices are not answerable and need none. An entry for an exempt item may carry `research`. It is parsed like
  any other entry and saved, never required.
- **pass_round.** `items` holds one entry per item that needs research, in any order. An entry may carry only
  `kind`, `index` and `research`, and it then keeps the asking agent's recommendation: `reviewedRound` already skips an
  entry with no override. `research` rides beside `settle` on a settled item's entry. The settle refusal checks only
  `recommend`, `rationale` and `recommend_action` (`REVIEW_FIELDS` in `round.ts`), so a settle and research together
  pass.
- **answer_round.** Each `answers` entry carries `research` beside `entry`, never inside it. `ANSWER_ENTRY_FIELDS`
  stays as it is, since the research is the reviewer's own record and not part of the form body.
- **send_back_round.** `items` holds one entry per item that needs research. Each entry is
  `{kind, index, research, note?}`, and `note` becomes optional on the entry. Only an entry with a note becomes a rework
  item, so the asking agent's `rework.items` lists exactly the items the reviewer wrote a note for, as today. A note
  sent blank is still refused with `has an empty note.` A look item in `items` is still refused (`notedItems`), and a
  look sign-off needs no entry. The form-level `note` rule is unchanged: required on a form send-back, optional on a
  look send-back.
- **How a send-back's research is saved.** Today both `lookSendBack` and `formSendBack` save
  `reviewOf(caller, { items: [], note: read.note }, null)`, so `review.items` is `[]`. After this task they save
  `items` as one `{kind, index, research}` per `items` entry, in call order. The note stays only in `rework.items`, as
  today. `answers` stays `null`.
- **The outcome is recorded, not cross-checked.** The app does not check the outcome against the call. For example,
  a `send_back` outcome inside `pass_round` is allowed: past the two send-backs the manager passes the item as forked.
  Task 06's audit reads the saved outcomes.
- **The parser.** `parseReviewResearch` sits beside `parseResearch` in `research-field.ts`. It reuses
  `parseResearchList` and the same rule that searches are required when findings is empty, and adds the outcome. Its
  checks run in this order: exact keys, then `searches`, then `findings`, then `outcome`, then the empty-findings
  rule. The question kind's `parseResearch` and its `forked` field stay as they are.
- **When the check runs.** Research is checked once the existing look checks have passed, so a look refusal that
  names `send_back_round` still comes first:
  - pass_round: after the look checks and the send-back count read, before `reviewedRound` and `settledRound`
  - send_back_round: after `notedItems` and the looks refusal, before the look or form send-back branch
  - answer_round: after `answerEntries` and the partial-answer refusal, before `finishHeld`

  The entry checks run first, in call order: `itemsNamed` and then `parseReviewResearch` on each entry that carries
  `research`. Then comes one call-level refusal that lists every item still lacking research. A refused call saves no
  review and changes nothing.
- **Reading the arguments.** `reviewedItemOf`, `readNoteRefs` and `readAnswers` keep `research` as sent (any JSON
  value) when the key is present. They never reject on its shape, so a malformed research gets its item-level text,
  never the `*_ARGS_TEXT`. The call-time types carry the parsed `ReviewResearch` once the check passes.
- **Saving.** `form-store.ts` gets `reviewResearchFrom(value: unknown): ReviewResearch | null`. It returns null unless
  the value is an object whose `searches` and `findings` are lists of strings and whose `outcome` is one of
  `REVIEW_RESEARCH_OUTCOMES`. `reviewItemsFrom` and `reviewAnswersFrom` add `research` when it is not null and drop it
  otherwise, the way `settleFrom` is used. `setReview` copies the lists as today, and the memory store goes through
  `setReview`, so it needs no change. A file saved before this task has no `research`, and reads without it.
- **Hand-off and reminders teach the new call (cold read).** `review.ts`'s form Next line ("settling in items each
  item a source answers") and both answers-forms lines in `managers/main/hooks.ts` ("settle in items each item a
  source answers, and send your picks for the rest as recommendations") teach a call this task refuses. Replace that
  clause in all three with `with one items entry per item, each carrying its research, settling each item a source
  answers` (in `review.ts`, keeping `settling` as the participle it is now). Move the pinned strings in
  `review.test.ts` (~L128, L139) and `hooks.test.ts` (~L7–9) with them. `review-reminder.ts` names no item clause
  and stays.
- **App `AGENTS.md`.** The `review-tools.ts` paragraph's `send_back_round` clause ("the reviewer's required note and
  per-item notes for research") becomes "the reviewer's required note, a `research` entry per item and per-item
  notes"; add to the `pass_round` and `answer_round` clauses that each item carries a `research` entry, saved with
  the review.
- **Last step: the prose deletion.** In `agent-plugin/rules/manager.md`, the `Research check:` rule is deleted in the
  same commit (pinned below). That rule's index line, § A form hand-off step 2 and step 5, § Answering a form's first
  bullet and § Research before a question reaches the user are this task's. Every other manager.md section belongs to
  the "Enforced Board" peer and task 03.

## Pinned texts

Argument texts in `review-tools.ts`, pinned verbatim in `start.test.ts` (`PASS_ARGS_REFUSAL`, the `answer_round` row
near L2797, the `send_back_round` row near L3599):

- `PASS_ARGS_TEXT`: `pass_round takes round_id (string), items (list of {kind, index, research, recommend?, rationale?, recommend_action?, settle?}, one per item), and optional note (string) and looks (list of {index, verdict, regions, checklist}).`
- `ANSWER_ARGS_TEXT`: `answer_round takes round_id (string) and answers (list of {kind, index, entry, research}).`
- `SEND_BACK_ARGS_TEXT`: `send_back_round takes round_id (string), looks (a list of {index, verdict, regions, checklist}, one per look question, on a form with a look question), items (a list of {kind, index, research, note?}, one per item) and optional note (string).`

Item-level refusals from `parseReviewResearch`. Each is a `RoundError` at the item, so it reaches the agent with its
item prefix, such as `Question 2: `:

- not an object, or keys other than exactly the three: `research takes exactly searches, findings and outcome.`
- `research.searches must be a list of non-blank strings.` and `research.findings must be a list of non-blank strings.`
  (the `parseResearchList` text)
- `research.outcome must be settled, forked, send_back or no_hits.`
- `research.searches needs at least one search when research.findings is empty.` (the existing text)

Call-level refusal for items that lack research. It is a `RoundError` at `{ at: 'call' }`, so `roundRefusal` prints
the problem, a space and then the detail. Items are listed in kind registration order, then by index, each as
`<noun> <index> "<title>"` (`itemTitleOf`), joined with `, `. Shown here for question 2 "Cache key" and finding 1
"Null check":

- pass_round: `pass_round needs research on question 2 "Cache key", finding 1 "Null check". Send one items entry per item with research { searches, findings, outcome }: searches the research searches you ran, findings the finding and decision ids you kept (at least one search when findings is empty), and outcome settled, forked, send_back or no_hits. An entry may carry research alone. A look sign-off and the app's repeat question need none.`
- answer_round: `answer_round needs research on question 2 "Cache key", finding 1 "Null check". Send research { searches, findings, outcome } beside each answer's entry: searches the research searches you ran, findings the finding and decision ids you kept (at least one search when findings is empty), and outcome settled, forked, send_back or no_hits.`
- send_back_round: `send_back_round needs research on question 2 "Cache key", finding 1 "Null check". Send one items entry per item with research { searches, findings, outcome }: searches the research searches you ran, findings the finding and decision ids you kept (at least one search when findings is empty), and outcome settled, forked, send_back or no_hits. An entry needs a note only for an item you send back. A look sign-off and the app's repeat question need none.`

Tool descriptions in `tool-definitions.ts`:

- `PASS_ROUND_DESCRIPTION`:
  - Replace `In items, change a recommendation where you know better:` with `In items, send one entry per item but a look item and the app's repeat question, each carrying research: the searches you ran, the finding and decision ids you kept, and the settle test's outcome (settled, forked, send_back or no_hits). On an entry, change a recommendation where you know better:`
  - Replace `with settle, alone on its entry:` with `with settle, beside no recommend, rationale or recommend_action:`
  - Replace `Items you leave out keep the asking agent's recommendation.` with `An entry with research alone keeps the asking agent's recommendation.`
- `ANSWER_ROUND_DESCRIPTION`: after `or {not_applicable: true}.` insert ` Each answer carries research beside its entry: the searches you ran, the finding and decision ids you kept, and the settle test's outcome (settled, forked, send_back or no_hits).`
- `SEND_BACK_ROUND_DESCRIPTION`: replace `with note required and, in items, a note for each answerable item to research, settle or re-ask, never a look item.` with `with note required. Either way, items holds one entry per item but a look item and the app's repeat question, each with research as pass_round takes it, and a note on each item to research, settle or re-ask.`

Schemas:
- `reviewItemsSchema()` gains `research: reviewResearchSchema(...)`, and its `required` becomes
  `['kind', 'index', 'research']`. Its `description` becomes `One entry per item: its research, with any changed recommendation or settle.`
- The `answer_round` `answers` item schema gains `research` and requires `['kind', 'index', 'entry', 'research']`.
- The `send_back_round` `items` item schema gains `research`, and its `required` becomes `['kind', 'index', 'research']`
  (note no longer required). The `items` description becomes `One entry per item but a look item, each with its research; a note on each item sent back.`
- `reviewResearchSchema` builds an object schema with `additionalProperties: false` and requires all three keys:
  `searches` and `findings` are string arrays, and `outcome` is a string enum of `REVIEW_RESEARCH_OUTCOMES`. The
  description passed in is: `What you researched on this item before the call: searches the research searches you ran, findings the finding and decision ids you kept, outcome the settle test's result — settled (one clear answer), forked (several viable choices survive), send_back (research could answer it and nothing on file does) or no_hits (nothing on file, and research cannot answer it).`
- Regenerate `forms-tools.golden.txt` (the `toMatchFileSnapshot` in `mcp-wording.test.ts`).

Relay README (`agent-plugin/scripts/relay/README.md`):
- **`pass_round`** paragraph: `items` becomes required in practice, one entry per item but a look item and the app's
  repeat question, each with `research` (`searches`, `findings`, `outcome` — `settled`, `forked`, `send_back` or
  `no_hits`). An entry may hold research alone. Add the refusal for a missing or malformed entry. The settle line
  "The entry then carries no `recommend`, `rationale` or `recommend_action`" stays.
- **`send_back_round`** paragraph: `items` per entry `kind`, `index`, `research` and an optional `note`. Only noted
  entries reach `rework.items`. Add the same refusal.
- **`answer_round`** paragraph: each answer carries `research` beside `entry`. Add the refusal.
- § Saved forms, the `review` record: `items` entries carry `research` as sent. `send_back_round`'s `items` are its
  `{kind, index, research}` entries, where today it saves `[]`. `answers` entries carry `research` beside `entry`. A
  file saved before the field existed has no `research`.

`agent-plugin/rules/manager.md` (the last step):
- Index line 16 becomes: `- **Research before a question reaches the user** — the settle test on every item and every draft for another agent, the \`research\` entry every review call carries per item, and the action for each outcome.`
- § A form hand-off step 2 becomes: `2. Run the research check on every item (Research before a question reaches the user): its result goes in that item's \`research\` entry of the call that ends the review.`
- Step 5, send-back bullet: replace `Any item \`send back\`:` with `Any item \`send_back\`:`, and replace `and per item in \`items\` when the note differs by item` with `and in \`items\` one entry per item with its \`research\`, with a \`note\` on each item whose note differs`.
- Step 5, pass_round bullet: replace `one entry per settled item and per changed recommendation.` with `one entry per item with its \`research\`, adding \`settle\` on a settled item and the changed field on a changed recommendation.` Delete the sentence `Send no \`items\` when nothing settles and every recommendation stands.`
- § Answering a form, first bullet: replace `An item whose research check's outcome is \`settled\`` with `An item whose \`research\` outcome is \`settled\``.
- § Research before a question reaches the user:
  - Delete the paragraph that opens `Before the call, write one research check line`, its `text` example block and its three bullets.
  - In their place, write this paragraph: `Every \`pass_round\`, \`answer_round\` and \`send_back_round\` call carries a \`research\` entry on each item but a look item and the app's repeat question (beside \`entry\` on an \`answer_round\` answer), and the app refuses a call that leaves one out, naming each item. The entry holds \`searches\` (the research searches you ran), \`findings\` (the source ids you kept: a finding, a decision, or a task-research finding with its \`task:\` prefix; at least one search when it is empty) and \`outcome\`: \`settled\`, \`forked\`, \`send_back\` or \`no_hits\`. The app saves each entry with the form, where the retro reads it. In your own \`ask_round\`, each question you still ask carries its \`research\` field (the \`forms\` skill, Questions).`
  - Restate the outcome bullets under `Then act on each outcome:` with these four labels: **`settled`**, **`forked`**, **`send_back`** and **`no_hits`**. In the `send_back` bullet, change "pass the item as forked" to "pass the item as `forked`". Keep each bullet's body and the rest of the section.

## Behaviour

GIVEN a held form with questions 1 and 2 WHEN pass_round sends an entry with research only for question 1 THEN the call is refused with the pass_round text naming question 2, and no review is saved
GIVEN a held form WHEN pass_round sends `{kind, index, research}` for every item and nothing else THEN the form is shown with the asking agent's recommendations unchanged, and the saved `review.items` holds each entry with its research
GIVEN a settled item WHEN its entry carries settle and research THEN the settle is accepted and the saved item holds both
GIVEN a held form with a look sign-off and one other question WHEN pass_round sends the look verdict and an entry with research for the other question THEN it passes, with no entry for the look item
GIVEN answer_round WHEN one answer lacks research THEN the answer_round text names that item and the form stays held
GIVEN a form send-back WHEN items carry research on every item and a note on one THEN rework.items lists only the noted item, and the saved `review.items` holds every `{kind, index, research}`
GIVEN any of the three calls WHEN an entry's research has outcome `maybe` THEN the call is refused with `<Item> <n>: research.outcome must be settled, forked, send_back or no_hits.`
GIVEN a round file saved before this task WHEN the store loads it THEN its review reads with no research field and nothing else lost

## Tests

- `start.test.ts`:
  - Add a fixture constant `RESEARCH`, a valid `{searches, findings, outcome}`, and give every existing `pass_round`,
    `answer_round` and `send_back_round` call in the file a research entry per item. This covers the tables
    `passRound_ $case`, `passRound_SavesTheReview`, `answerRound_ $case`, `answerRound_Refuses`,
    `answerRound_AllAnswered_SavesTheReviewWithTheBodysEntry`, `lookRound_Refusals` and
    `sendBackRound_FormItems_Refusals`, and the single-case `passRound_*` and `sendBackRound_*` tests. Rows that test
    another refusal keep their expected text.
  - Update `PASS_ARGS_REFUSAL` and the two inline arg-text rows to the pinned texts.
  - In `lookRound_Refusals`, the `send_back_round, an items entry with no note` row changes: with no note and no
    research it now expects the send_back_round missing-research text. In `sendBackRound_FormItems_Refusals`, add a
    row where an entry has research and no note, and the call passes.
  - New table `reviewCalls_MissingResearch_RefusesNamingEachItem: $case`, one row per tool on a form with question 2
    "Cache key" and finding 1 "Null check" lacking research. Each row expects its pinned call-level text and asserts
    `review` stays null in the saved file.
  - New table `reviewCalls_ExistingRefusalComesBeforeResearch: $case`, pinning "When the check runs": pass_round
    with a failing look verdict while send-backs remain and no research; answer_round with a partial answer and no
    research; send_back_round with an entry whose note is blank and no research. Each expects the existing refusal's
    text, not the research text.
  - New table `reviewCalls_MalformedResearch_RefusesAtTheItem: $case` with rows for: research as text, an extra key,
    a blank search, empty searches and findings, and outcome `maybe`. Each expects its pinned item-level text with
    the `Question 1: ` prefix.
  - New table `reviewCalls_ExemptItems_NeedNoResearch: $case` with rows for: a look sign-off on pass_round, the app's
    repeat question on pass_round, and a notice. Each call passes with no entry for the exempt item. Add a row where
    the look sign-off's entry carries research with outcome `maybe`: refused at that item with the outcome text.
  - Extend `passRound_SavesTheReview` with a row whose entries are research-only, plus one with settle and research.
    The expected `review.items` holds the research.
  - Extend `answerRound_AllAnswered_SavesTheReviewWithTheBodysEntry` so each expected answer holds `research` beside
    `entry`.
  - New `sendBackRound_SavesResearchInTheReview`, for a form send-back and a look send-back. The saved `review.items`
    is the `{kind, index, research}` list, and `rework.items` holds only the noted entries.
- `form-store.test.ts`:
  - `reviewed_RecordsTheLastReviewAndReadsItBack`: add a row whose items and answers carry research. It round-trips.
  - `review_FileBeforeTheFieldsOrMalformed_ReadsOnlyWellFormedParts`: add rows for research as text, an outcome
    outside the four, and searches holding a number. Each reads back with the item or answer kept and its `research`
    dropped.
- Golden: regenerate `forms-tools.golden.txt`. Its diff shows only the three schemas and descriptions above.

## Done when

`npm run typecheck` and `npm run lint` pass. The test gate runs the tests above, `review.test.ts` and
`hooks.test.ts` included. The relay README, manager.md, `AGENTS.md` and `CHANGELOG.md` changes ride in the same
commit. `grep -n "Research check" agent-plugin/rules/manager.md` prints nothing. The live
calls are checked in "08 Final verification": a manager passes a worker form with research entries, and the saved
round file holds them.

## Commit

One commit for the group, in the app worktree on `retro-builds`: code, tests, golden, relay README, manager.md,
`AGENTS.md` and `CHANGELOG.md`.

## Proof

Commit 4fe8f994a 252cbb9d3 · proof: diff read: ReviewResearch in agent-forms.ts, shared reviewResearchSchema, three review calls refuse missing research naming each item, review.items[]/answers[] research saved, store drops malformed; golden regenerated; typecheck, lint, forms+managers+agent-forms vitest (3191) pass after the order fix · concerns: round.ts refusal still ends 'send the settle alone.' (outside files); research-required.ts researchError lists kinds in registration order; hand-off texts mention research only for pass_round; followups.md still names Research check: line
