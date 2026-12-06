# 01 — Shared memoryReviewCard primitive

Status: done
Type: Task
Rung: hard · adds the MemoryReviewCardInput contract and the kit member that 05 and 08 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/shared/page/ui/memory-review-card.ts`
- create `src/shared/page/ui/memory-review-card.css`
- test `src/shared/page/ui/memory-review-card.test.ts`
- create `src/shared/page/layout-host/memory-review-card.test-d.ts`
- modify `src/shared/page/layout-host/kit.d.ts`
- modify `src/shared/page/layout-host/base-kit.ts`
- test `src/shared/page/layout-host/base-kit.test.ts`
- modify `src/plugins/gallery/page/gallery-view.ts`

All paths are in the wigley-ai-gui repo (`/Users/jonathonwigley/Documents/wigley-ai-gui`).

Consumes: none.

Produces:
- `export interface MemoryReviewCardInput { name: string; summary: string; intro: string; rule: string; evidence: { lead: string; text: string }[]; ifDiscarded: string; replacement: string | null; record: string; sources: string | null }` in `src/shared/page/layout-host/kit.d.ts`, beside `FindingCardInput`.
- The same `export interface MemoryReviewCardInput` as the app copy in `src/shared/page/ui/memory-review-card.ts`.
- `export interface MemoryReviewCardDeps { inlineMarkdown(parent: HTMLElement, text: string): HTMLElement; markdown(parent: HTMLElement, text: string): HTMLElement }` in `src/shared/page/ui/memory-review-card.ts`.
- `export function memoryReviewCard(input: MemoryReviewCardInput, deps: MemoryReviewCardDeps): HTMLElement` in `src/shared/page/ui/memory-review-card.ts`.
- `memoryReviewCard(parent: HTMLElement, input: MemoryReviewCardInput): HTMLElement;` on `BaseKit` in `src/shared/page/layout-host/kit.d.ts`, implemented in `src/shared/page/layout-host/base-kit.ts` beside `findingCard`.

## Pattern

Follow the finding card and its kit wiring:
- `src/shared/page/ui/finding-card.ts`, `finding-card.css`, `finding-card.test.ts`.
- `kit.d.ts:115-188` (the input types) and `kit.d.ts:343-345` (the `findingCard` member and its comment).
- `base-kit.ts:306` (`findingCard: (parent, input) => appended(parent, findingCard(input))`).
- `base-kit.test.ts:586` (`findingCard_AppendsTheCardToItsParent`).
- `src/shared/page/layout-host/finding-card.test-d.ts` (the type test that keeps the kit copy equal to the app copy).

Follow the question card for markdown:
- `src/shared/page/ui/question-card.ts` takes `QuestionCardDeps` (`inlineMarkdown`, `markdown`).
- `base-kit.ts:321-329` passes `kit.inlineMarkdown` and `kit.markdown(target, text, '', { liveFences: false })`.

## Decisions

- One shared drawing primitive beside `findingCard`; forms (05) and the Factory tab (08) both call it (plan D-d).
- The primitive knows nothing of forms or factory. It draws no choices. Each caller draws its own answer controls under it (plan File Structure, boundary rules).
- The text fields are markdown. The finding card draws plain text, so it cannot draw them. The primitive takes `MemoryReviewCardDeps`, as `questionCard` takes `QuestionCardDeps`. The kit member keeps the two-argument signature that plan.md pins, and passes the kit's own markdown parts (see "Kit wiring").
- The layer check keeps `ui/` from importing `kit.d.ts`. So `ui/memory-review-card.ts` declares its own copy of `MemoryReviewCardInput`. The type test fails when the two copies drift.
- There is no If kept block (plan D-f).
- Evidence draws one row per item, with its bold lead (plan D-f).
- The record id draws as a tag. The trial's regex over the sources (`managers/D\d+`) is not used.

## Look target

Judge the render against these files in this plan folder:
- `look-target/style2-factory-d4.png`: the approved render.
- `look-target/layout.js` and `look-target/layout.css`: the trial layout that drew it.
- `look-target/ref-factory.png`: the Factory tab finding card the look follows.

The user signs off the look on the first real render in task 07 ("07-look-sign-off.md"). Do not judge the look in this task.

## Card structure

The root is `article` with the classes `ui-finding-card ui-memory-review-card`. Its children are, in this order:

| # | Part | Element and classes | Content |
|---|---|---|---|
| 1 | Title | `h2.ui-memory-review-card-title` | the plain text `Memory Review: <name>` |
| 2 | Headline | the `inlineMarkdown` element, with class `ui-finding-card-headline` added | `summary` |
| 3 | Intro | the `markdown` element, with classes `md ui-memory-review-card-intro` added | `intro` |
| 4 | The rule | `section.ui-finding-card-block.ui-finding-card-block--changes` | `h3.ui-finding-card-head` reading `The rule`, then the `markdown` element (class `md`) for `rule` |
| 5 | Why it looks stale | `section.ui-finding-card-block.ui-finding-card-block--why` | `h3.ui-finding-card-head` reading `Why it looks stale`, then `ul.ui-memory-review-card-evidence` |
| 6 | If discarded | `section.ui-finding-card-block.ui-finding-card-block--risk` | `h3.ui-finding-card-head` reading `If discarded`, then the `markdown` element (class `md`) for `ifDiscarded` |
| 7 | Proposed wording | `section.ui-finding-card-block.ui-memory-review-card-block--replacement` | `h3.ui-finding-card-head` reading `Proposed wording`, then the `markdown` element (class `md`) for `replacement`. Draw this part only when `replacement` is not null. |
| 8 | Record | `section.ui-finding-card-block.ui-finding-card-block--confidence` | `h3.ui-finding-card-head` reading `Record`, then `div.ui-memory-review-card-tags` holding the tag `record` (tone `neutral`) and the tag `Possibly stale` (tone `warning`) |
| 9 | Sources | `details.ui-finding-card-sources` | `summary.ui-finding-card-sources-head` reading `Sources`, then the `markdown` element (classes `md ui-memory-review-card-sources`) for `sources`. Draw this part only when `sources` is not null. |

Evidence rows (part 5):
- Draw one `li.ui-memory-review-card-evidence-row` per `evidence` item, in the input order.
- Each row holds `strong.ui-memory-review-card-lead` reading `<lead>:`, a space, then the `inlineMarkdown` element for `text`.

Other rules:
- Each `markdown` and `inlineMarkdown` element is the one the deps return. The primitive adds its classes to that element.
- The Sources `details` is folded shut: it has no `open` attribute.
- The Sources `summary` never takes focus: prevent its `mousedown` default, as `finding-card.ts` `sourcesDetails` does.
- The tags draw with `tag` from `src/shared/page/ui/tag.ts`, as `finding-card.ts` does.
- An empty string in a text field draws its part with empty content. The parts do not disappear. (The forms kind and the factory ledger require every non-null field.)
- Parts 6 to 8 stack. Do not use `ui-finding-card-pair`. The plan's order puts Proposed wording between If discarded and Record, so the pair cannot hold them. The approved render stacks them too.

## CSS

`memory-review-card.css` reuses the finding card's classes and tokens. `memory-review-card.ts` imports `./finding-card.css`, `./memory-review-card.css` and `../markdown.css`. The new file adds only these rules:

| Selector | Rule | Source |
|---|---|---|
| `.ui-memory-review-card-title` | `font-size: var(--wg-text-16); font-weight: var(--wg-weight-semibold); margin: 0;` | trial `.mrx-title`. The card's flex gap replaces its bottom margin. |
| `.ui-memory-review-card .ui-finding-card-block--risk` | `border-left: var(--wg-indicator-width) solid var(--wg-status-attention);` | trial `.mrx .ui-finding-card-block--risk` (the attention bar) |
| `.ui-memory-review-card-block--replacement` | `border-left: var(--wg-indicator-width) solid var(--wg-status-success);` | new: the proposed wording is the new text, as the finding card's `+` lines are success |
| `.ui-memory-review-card .md > :first-child` | `margin-top: 0;` | trial |
| `.ui-memory-review-card .md > :last-child` | `margin-bottom: 0;` | trial |
| `.ui-memory-review-card-intro` | `color: var(--wg-fg-secondary);` | trial `.mrx-intro` |
| `.ui-memory-review-card .ui-memory-review-card-evidence` | `display: flex; flex-direction: column; gap: var(--wg-space-1); padding-left: var(--wg-space-4); list-style: disc;` | new: the render's bulleted evidence. The selector outranks `.ui-finding-card ul { margin: 0 }`. |
| `.ui-memory-review-card-lead` | `font-weight: var(--wg-weight-semibold); color: var(--wg-fg);` | new: the render's bold lead |
| `.ui-memory-review-card-tags` | `display: flex; flex-wrap: wrap; gap: var(--wg-space-1_5);` | trial `.mrx-tags` |
| `.ui-memory-review-card-sources` | `margin-top: var(--wg-space-2);` | trial `.mrx-sources` |

## Kit wiring

- `kit.d.ts`: add `MemoryReviewCardInput` after `FindingOccurrence`. Give it a comment in the style of `FindingCardInput`'s comment: `article.ui-memory-review-card`, one recorded rule up for review; markdown fields; `replacement` null draws no Proposed wording block; `sources` null draws no Sources.
- `kit.d.ts` `BaseKit`: add the member directly after `findingCard`, with this comment: `` // `article.ui-memory-review-card`: one recorded rule up for review — its title, summary, intro, The rule, Why it looks stale (a row per evidence item), If discarded, Proposed wording when given, the record and its Sources folded shut. It draws no choices. ``
- `base-kit.ts`: add `memoryReviewCard` directly after `findingCard`. It appends `memoryReviewCard(input, deps)` to `parent`. The deps are `inlineMarkdown: (target, text) => kit.inlineMarkdown(target, text)` and `markdown: (target, text) => kit.markdown(target, text, '', { liveFences: false })`, as `questionCard` passes them.

## Behaviour

- GIVEN an input with a replacement and sources WHEN `memoryReviewCard` draws THEN the root's children are parts 1 to 9 in the table's order.
- GIVEN `replacement: null` WHEN it draws THEN no `.ui-memory-review-card-block--replacement` exists, and Record follows If discarded.
- GIVEN three evidence items WHEN it draws THEN `ul.ui-memory-review-card-evidence` holds three rows in input order, each with its lead in `strong` followed by `:`.
- GIVEN `sources: null` WHEN it draws THEN no `details` exists.
- GIVEN a kit WHEN a layout calls `kit.memoryReviewCard(parent, input)` THEN the card is appended to `parent` and returned, and its markdown draws through the kit's one mount.

## Tests

In `src/shared/page/ui/memory-review-card.test.ts` (use `installFakeDom`, `asFake` and `findAll` from `../test-dom`, as `finding-card.test.ts` does; the deps are fakes that append a `div` or `span` holding the raw text):
- `memoryReviewCard_DrawsItsBlocksInOrder`: the root is `ARTICLE` with class `ui-finding-card ui-memory-review-card`. The children's classes, in order, match parts 1 to 9. The heads read `The rule`, `Why it looks stale`, `If discarded`, `Proposed wording`, `Record`. The title reads `Memory Review: Manager speaks for its workers`.
- `memoryReviewCard_Evidence_DrawsARowPerItemWithItsBoldLead`: a table with the cases of one item and of three items. Each row's `strong` reads `<lead>:`, for example `Built:`, and the rows keep the input order.
- `memoryReviewCard_Replacement_DrawsTheBlockOnlyWhenGiven`: a table with `replacement: null` (no block; 8 children) and `replacement: 'Ask before a push.'` (one block, before Record; 9 children).
- `memoryReviewCard_Sources_FoldedShutOrNone`: with sources, one `details.ui-finding-card-sources` with no `open` attribute, whose summary reads `Sources`. With `sources: null`, no `details`.
- `memoryReviewCard_Record_DrawsTheIdAndPossiblyStaleTags`: the tags read `managers/D9` and `Possibly stale`.

In `src/shared/page/layout-host/base-kit.test.ts`:
- `memoryReviewCard_AppendsTheCardToItsParent`, beside `findingCard_AppendsTheCardToItsParent`: `parent.childNodes` equals the returned node, its tag is `ARTICLE`, and its class is `ui-finding-card ui-memory-review-card`.

In `src/shared/page/layout-host/memory-review-card.test-d.ts`:
- `kitMemoryReviewCardTypes_EqualTheAppCopies`: `expectTypeOf<MemoryReviewCardInput>()` from `./kit` `.toEqualTypeOf<…>()` the copy from `../ui/memory-review-card`. Follow `finding-card.test-d.ts`.

Done when: the code compiles (`npm run typecheck`); the test gate runs the tests above. The render and the look defer to "07-look-sign-off.md" and "11-final-verification.md".

Commit: one commit for the group.

## Cold-read fixes

- Gallery: `DESIGN.md:275-278` says every primitive has a gallery sample. Add a framed `Memory Review card` sample to
  `gallery-view.ts`, beside `Findings card` (~:271) and `Question card` (~:272): one with `replacement` and
  `sources`, one with both `null`.
- `memoryReviewCard_Replacement_DrawsTheBlockOnlyWhenGiven`: both rows set `sources: 'Source text'`, so the counts 8
  and 9 hold.
- The markdown deps are called with the element the text belongs in, and no wrapper is added: `root` for the
  headline and the intro, the section element for the rule, If discarded, Proposed wording and Sources, and the `li`
  for each evidence text. The child counts in the tests rest on this.

## Proof

Commit a7dcfddf2 · proof: diff read: memoryReviewCard(input, deps) in src/shared/page/ui/memory-review-card.ts, kit.memoryReviewCard and MemoryReviewCardInput in kit.d.ts; wave 1 typecheck passed · concerns: no base-kit test of markdown through the kit's one mount; AGENTS.md § Architecture and DESIGN.md § Primitives wait for task 10; test-d line 84 chars may need oxfmt
