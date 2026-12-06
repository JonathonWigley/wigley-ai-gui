# 05 — Forms page kind and default card

Status: done
Type: Task
Rung: hard · the default layout's first `cards.kinds` builder draws its own choices; no instance of that pattern exists yet
Wave: 2 · Depends on: 01, 02
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/forms/page/kinds/memory-review/memory-review-card.ts`
- test `src/plugins/forms/page/kinds/memory-review/memory-review-card.test.ts`
- modify `src/plugins/forms/page/kinds/formats.ts`
- test `src/plugins/forms/page/kinds/formats.test.ts`
- modify `src/plugins/forms/layouts/layout.d.ts`
- modify `src/plugins/forms/layouts/default/layout.js`
- modify `src/plugins/forms/layouts/default/layout.css`
- test `src/plugins/forms/page/layout/layout-cards.test.ts`
- modify `src/plugins/forms/page/demo-steps.ts`
- test `src/plugins/forms/page/demo-steps.test.ts`
- modify `src/plugins/forms/main/selftest-script.ts`
- modify `src/plugins/forms/main/preview/preview-round.ts`: add one `memory_reviews` item with `replacement`, written in the shape of plan.md's field table, so the layout preview shows the kind beside every other card kind. Update `src/plugins/forms/main/preview/preview-round.test.ts` when it counts the sample's items.

All paths are in the wigley-ai-gui repo (`/Users/jonathonwigley/Documents/wigley-ai-gui`).

Consumes:
- `memoryReviewCard(parent: HTMLElement, input: MemoryReviewCardInput): HTMLElement` on the base kit ← 01
- `MemoryReviewCardInput` in `src/shared/page/layout-host/kit.d.ts` ← 01
- The kind wire in plan.md § File Structure ← 02: kind id `memory_review`, `argsKey` `memory_reviews`, `bodyKey` `memory_review_answers`, `resultKey` `memory_reviews`, `answerable` true, `fingerprintJoinsWhenEmpty` false; the item fields; the fixed choices; `railOrder` 15; `railPrefix` `M`.
- `src/plugins/forms/memory-review.ts` ← 02: `MEMORY_REVIEW_KIND_SPEC`, `MemoryReview`, `MEMORY_REVIEW_CHOICES` and `memoryReviewChoices(item)`. Take the choice labels and lines from `MEMORY_REVIEW_CHOICES`. Do not declare a second copy on the page side.
- Existing: `PageKind`, `ItemAnswer`, `AnswerEntry` (`src/plugins/forms/contract.ts`); `ANSWER_BOXES`, `answerEntry`, `answerText`, `entryAt`, `restoreAnswer`, `UNTOUCHED_ANSWER`, `withAnswerText` (`page/kinds/item-answer.ts`); `labelFor`, `roundInfo` (`page/kinds/card-parts.ts`); `forms.chooseAt` with `FormsChooseAtArg { item, number }`, `forms.clearChoiceAt`, the `choose` and `clearChoice` commands.

Produces:
- `export const memoryReviewPageKind: PageKind<MemoryReview, ItemAnswer, MemoryReviewItemCard>` in `src/plugins/forms/page/kinds/memory-review/memory-review-card.ts` (`MemoryReview`, `MEMORY_REVIEW_KIND_SPEC` and `memoryReviewChoices` from `src/plugins/forms/memory-review.ts` ← 02; `MemoryReview` is snake_case, and `replacement` and `sources` are `null` when absent).
- `export interface MemoryReviewItemCard { label: string; card: MemoryReviewCardInput; choices: { number: number; line: string }[]; recommend: number; rationale: string; round: RoundInfo }` in `src/plugins/forms/layouts/layout.d.ts`, imported from `'../kit'` for `MemoryReviewCardInput`. It is the input a `cards.kinds.memory_review` builder receives. `LayoutCards` does not change.
- `BUILT_IN_PAGE_KINDS` in `src/plugins/forms/page/kinds/formats.ts` holds `memoryReviewPageKind`.
- `cards.kinds.memory_review` in `src/plugins/forms/layouts/default/layout.js`.

## Patterns

- Answerable choice kind: `src/plugins/forms/page/kinds/question/question-card.ts` (`questionPageKind`).
- Kind whose id is outside `BuiltInItemKind`: `src/plugins/forms/page/kinds/plugin-page-kind.test-support.ts` (`pollPageKind`). Its `spec` is a plain `ItemKindSpec`, not a `BUILT_IN_KIND_SPECS` entry.
- Drawing a plugin kind's card through the default layout in a test: `layout-cards.test.ts:396` (`buildPollCard`) and `describe('a plugin kind card')` at `:423`.
- The choice markup the default question card draws: `page/kinds/card-parts.ts:154` (`buildChoiceList`) and `page/layout/card-kit.ts:703` (`appendAnswerArea`). Reuse their class names, so the forms CSS styles the choices with no new rule.

## Decisions

- Route (a): forms registers the kind from its own `BUILT_IN_PAGE_KINDS`. The id stays outside `BuiltInItemKind`. The card draws through `cards.kinds.memory_review` with a `KindKit`, which has no `choiceList`. The `LayoutCards` contract does not change (plan D-e).
- The default layout draws the fixed choices itself, with `kit.command('forms.chooseAt', …)` and `kit.keyHint` (kind-map.md § 4, Kits).
- Choice 3 (`Replace`) exists only when the item carries `replacement`. A pick of any other number is impossible: `choose` returns the answer unchanged (plan D-c).
- One card holds one record (plan D-c).
- `MemoryReviewItemCard` goes in `layout.d.ts`. The app ships that file to user layouts (`main/start.ts:70`), so a user layout can restyle the kind with typed input. The default `layout.js` is `@ts-check`, so it needs the type too.

## Pinned values

- `railOrder: 15`. `railPrefix: 'M'`. Labels read `M1`, `M2`, ….
- Choice count: 2 without `replacement`, 3 with it.
- `choiceText(item, choice)`: `Keep` (1), `Discard` (2), `Replace` (3).
- Choice lines on the card, in order: `Keep the rule as recorded.`, `Discard the rule.`, `Replace it with the proposed wording.`
- The item head's kind text: `Memory Review`.
- The card element's classes: `item memory-review`.

## Page kind

`memoryReviewPageKind`, in the shape of `questionPageKind`:
- `spec`: the kind spec 02 exports.
- `restore.decode`: `restoreAnswer(entryAt<AnswerEntry>(entries, i + 1), choiceCount(item))`. A saved choice 3 on an item with no replacement restores as choice 0.
- `restore.encode`: `answers.map(answerEntry)`.
- `reduce`: `untouched: () => UNTOUCHED_ANSWER`, `text: answerText`, `withText: withAnswerText`.
- `reduce.pick`:
  - `choose`: a number outside `1..choiceCount(item)` returns `answer` itself. The held number again sets choice 0. Any other number sets that choice.
  - `clear`, `recommended`, `isComplete`, `number`, `choice`, `recommend`, `isRecommended`: as `questionPageKind`, reading `item.recommend`.
  - `choiceText`: the bare label in Pinned values.
- `boxes: ANSWER_BOXES`.
- `cardInput.title`: the item's `title`. `cardInput.layout`: the item's `layout`.
- `cardInput.input(item, index, round)` returns `MemoryReviewItemCard`:
  - `label`: `labelFor('M', index)`.
  - `card`: `name` ← `title`; `summary`; `intro`; `rule`; `evidence` ← a new array of `{ lead, text }`; `ifDiscarded` ← `if_discarded`; `replacement` ← `replacement`, null when absent; `record`; `sources` ← `sources`, null when absent.
  - `choices`: one `{ number, line }` per choice in `1..choiceCount(item)`, with the pinned lines.
  - `recommend`, `rationale`: the item's.
  - `round`: `roundInfo(round)`.
- `railOrder: 15`.

`choiceCount(item)` is a module-private helper: 3 when the item carries `replacement`, else 2.

## Registration

`formats.ts`: `BUILT_IN_PAGE_KINDS` becomes `[noticePageKind, findingPageKind, memoryReviewPageKind, questionPageKind]`. This is the order forms' page registers them. 02 must register the main kinds in the same order. The rail order comes from `railOrder`, not from this array.

## Default card

`layout.js`: add `kinds: { memory_review(parent, input, kit) { … } }` to `layout.cards`, after `other`. Cast `input` with a JSDoc `@type {import('../layout').MemoryReviewItemCard}`. The builder:

1. `card = kit.card(parent, 'item memory-review')`.
2. `kit.itemHead(card, 'Memory Review')`.
3. `kit.memoryReviewCard(card, input.card)`.
4. `answer = kit.el(card, 'div', 'answer')`. Under it, `div.answer-head` holds the Clear button: `kit.button(head, 'Clear', 'forms.clearChoiceAt', { arg: kit.position, keys: kit.keys('clearChoice') })`.
5. `list = kit.el(answer, 'ol', 'choices')`. For each of `input.choices`:
   - `li.choice`, plus class `is-recommended` when `number === input.recommend`.
   - In it, `button.choice-pick` with `type="button"`. Its `mousedown` default is prevented, so it never takes focus. Its `click` runs the runner `kit.command('forms.chooseAt', { item: kit.position, number })`, obtained while the card builds.
   - In the button: `span.choice-number` reading the number, `span.choice-text` reading the line, then on the recommended choice `kit.tag(pick, 'Recommended', 'accent')`, then `kit.keyHint(pick, 'choose', { className: 'choice-keys', arg: number })`.
   - On the recommended choice only, after the button: `div.choice-reason` holding `kit.markdown(reason, input.rationale, 'choice-reason-body md')`. A blank rationale draws no `div.choice-reason`.
6. `kit.answerControls?.(answer)`. The kind is answerable, so the kit has it. Keep the guard, as `other` does.
7. Return `{ element: card, update(answer) { … } }`. `update` sets `is-selected` on the `li.choice` whose number equals `answer.choice`, and clears it on the others. It sets `is-locked` on the `ol.choices` while `answer.notApplicable` is true.

Update the header comment of `layout.js`: the `kinds` cards line says the default layout defines `kinds.memory_review` for forms' Memory Review kind.

`layout.css`: add a `/* Memory Review */` section with one rule: `:where(.form-tab) .item.memory-review > .ui-memory-review-card { margin-bottom: var(--wg-space-4); }`. It keeps the card apart from the answer area, as the approved render shows.

## Look target

The approved render `look-target/style2-factory-d4.png` in this plan folder, drawn by `look-target/layout.js` and `look-target/layout.css`. The user signs off the first real render in "07-look-sign-off.md".

## Behaviour

- GIVEN an item with no `replacement` WHEN the user presses 3 THEN the answer does not change.
- GIVEN an item with `replacement` WHEN the user presses 3 THEN the answer's choice is 3, and the result's `choice_text` is `Replace`.
- GIVEN a picked choice WHEN the user picks it again THEN the choice clears.
- GIVEN a round with a finding, a memory review and a question WHEN the rail draws THEN the order is finding, memory review, question, and the memory review's label is `M1`.
- GIVEN the default layout WHEN a memory review card draws THEN the card shows the shared primitive, then the choices with `Recommended` and the rationale under the recommended choice, then the answer controls.
- GIVEN a drawn card WHEN the answer's choice becomes 2 THEN only the second `li.choice` has `is-selected`.

## Tests

In `src/plugins/forms/page/kinds/memory-review/memory-review-card.test.ts` (new):
- `memoryReviewPick_Choose_TakesOnlyAChoiceTheItemOffers`: a table. No replacement: 1 → 1, 2 → 2, 3 → unchanged, 0 → unchanged. With replacement: 3 → 3, 4 → unchanged. Choice 2 held, choose 2 → 0. "Unchanged" asserts the same object (`toBe`).
- `memoryReviewPick_ChoiceText_IsTheBareLabel`: 1 → `Keep`, 2 → `Discard`, 3 → `Replace`.
- `memoryReviewPick_RecommendedAndIsRecommended`: `recommended` sets `item.recommend`; `isRecommended` is true only for that choice.
- `memoryReviewRestore_SavedChoiceOutOfRange_RestoresNoChoice`: a saved entry with choice 3, on an item with no replacement, decodes to choice 0. Its notes are kept.
- `memoryReviewCardInput_MapsTheItemToTheCard`: a table with and without `replacement` and `sources`. Asserts `label` `M1`, every `card` field (`ifDiscarded` from `if_discarded`, `replacement` and `sources` null when absent), `choices` (2 or 3 entries with the pinned lines), `recommend`, `rationale`.

In `src/plugins/forms/page/kinds/formats.test.ts`:
- In `gives each kind its own label for one index, each ending in the index`, add `'memory_review'` to the kinds list and expect 4 distinct labels. Add `expect(itemLabel(kinds, { kind: 'memory_review', index: 4 })).toBe('M4')`.
- `builtInPageKinds_RegisterAndRailInFindingMemoryReviewQuestionOrder`: register each of `BUILT_IN_PAGE_KINDS` through `createPageKinds().register` (it throws nothing, so the pick ⇔ answerable and railOrder checks hold). `pageKindTable(BUILT_IN_PAGE_KINDS).railKinds` ids read `finding`, `memory_review`, `question`.

In `src/plugins/forms/page/layout/layout-cards.test.ts`, a new `describe('the memory review card')`, building the card through `defaultLayout` as `buildPollCard` does:
- `memoryReviewKind_DefaultLayout_DrawsTheCardThenItsChoices`: a table with and without `replacement`. The card has classes `item memory-review` and its item head reads `Memory Review`. It holds one `.ui-memory-review-card`, before the `div.answer`. The `li.choice` count is 2 or 3, and their `choice-text` reads the pinned lines. Only the recommended entry has `is-recommended`, one `Recommended` tag and a `div.choice-reason`. One `toggles` row exists.
- `memoryReviewKind_DefaultLayout_UpdateShowsThePick`: `update` with choice 2 marks only the second entry `is-selected`. `update` with `notApplicable` true marks the list `is-locked`.
- `memoryReviewKind_DefaultLayout_ClickRunsChooseAt`: a click on the second `button.choice-pick` runs `forms.chooseAt` with `{ item: <the card's position>, number: 2 }`.

Done when: the code compiles (`npm run typecheck`); the test gate runs the tests above. The live draw in a form defers to "11-final-verification.md". The look defers to "07-look-sign-off.md".

Commit: one commit for the group.

## Cold-read fixes

- The preview sample's memory review sits on the rail between the findings and the question, so every later position
  moves by one:
  - `page/demo-steps.ts:20` `FIRST_QUESTION` becomes 4 (fix its comment: after three findings and one memory
    review).
  - `page/demo-steps.test.ts` (~:123-130) expects `rail[3]` to be the memory review and `rail[4]` the question.
  - `main/selftest-script.ts` `PREVIEW_ROUND_STEPS`: add a step `preview-memory-review` after `preview-nit`, with a
    `why`, so `preview-question` still lands on the question.
- `preview-round.test.ts` asserts the sample: `round.items.memory_review` has length 1 and its `replacement` is not
  null.
- `layout.d.ts`: add `MemoryReviewCardInput` to the existing import from
  `'../../../shared/page/layout-host/kit'`. `'../kit'` is the path only in the shipped copy.
- The choice count is `memoryReviewChoices(item).length`; declare no second predicate for the replacement.

## Proof

Commit 0950059a1 · proof: diff read: memoryReviewPageKind, MemoryReviewItemCard in layout.d.ts, BUILT_IN_PAGE_KINDS holds it, cards.kinds.memory_review in default layout.js; wave 2 typecheck passed · concerns: pollPageKind test fixture shares railOrder 15; test-rounds BUILT_IN_BODY_KEYS excludes memory_review (tests pass bodyKeys themselves); main/demo-steps.test.ts edited outside the file list
