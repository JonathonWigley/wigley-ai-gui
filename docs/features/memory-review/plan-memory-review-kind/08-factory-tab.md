# 08 — Factory tab Memory Review card

Status: done
Type: Task
Rung: hard · consumes two contracts (01's kit member, 03's report field), changes the layout contract and adds a decision path across page, main and the decisions file
Wave: 4 · Depends on: 01, 03, 07 (the user signs off the card's look before the Factory tab draws it, plan D-k)
Plan: [plan.md](plan.md)

All paths are in the wigley-ai-gui repo (`/Users/jonathonwigley/Documents/wigley-ai-gui`).

Files (app):
- modify `src/plugins/factory/contract.ts`
- modify `src/plugins/factory/page/factory-model.ts`
- modify `src/plugins/factory/page/factory-view.ts`
- modify `src/plugins/factory/layouts/default/layout.js`
- modify `src/plugins/factory/layouts/layout.d.ts`
- modify `src/plugins/factory/main/decisions.ts`
- modify `src/plugins/factory/main/selftest-fixture.ts`
- modify `src/plugins/factory/manifest.ts`
- modify `src/plugins/keymap.ts`
- test `src/plugins/factory/page/factory-model.test.ts`
- test `src/plugins/factory/page/factory-view.test.ts`
- test `src/plugins/factory/main/decisions.test.ts`
- test `src/plugins/factory/main/selftest-fixture.test.ts`
- test `src/plugins/factory/factory-card.test-support.ts`
- modify `src/plugins/factory/main/selftest-script.ts`
- test `src/plugins/factory/main/start.test.ts`
- test `src/plugins/factory/page/demo-steps.test.ts`

Consumes:
- `export interface MemoryReviewCardInput { name: string; summary: string; intro: string; rule: string; evidence:
  { lead: string; text: string }[]; ifDiscarded: string; replacement: string | null; record: string; sources: string
  | null }` in `src/shared/page/layout-host/kit.d.ts` ← 01
- `memoryReviewCard(parent: HTMLElement, input: MemoryReviewCardInput): HTMLElement;` on `BaseKit` ← 01
- the candidate key `memory_review`: `{"title", "summary", "intro", "rule", "evidence": [{"lead", "text"}],
  "if_discarded", "record", "replacement": str | null, "sources": str | null}` or `null` ← 03
- the decisions `rule_keep`, `rule_discard`, `rule_replace` in the decisions file, which `apply.md` routes ← 03

Produces:
- `export interface FactoryMemoryReview { title: string; summary: string; intro: string; rule: string; evidence:
  { lead: string; text: string }[]; if_discarded: string; record: string; replacement: string | null; sources:
  string | null }` in `contract.ts`.
- `memory_review?: FactoryMemoryReview | null;` on `FactoryCandidate` in `contract.ts`.
- `export type FactoryDecision = 'approve' | 'reject' | 'keep' | 'revert' | 'rule_keep' | 'rule_discard' |
  'rule_replace';` in `contract.ts`.
- `CardInput` and `DecisionInput` in `layouts/layout.d.ts` as pinned below.

## Decisions

- Only a candidate with a non-null `memory_review` draws the Memory Review card. Every other candidate draws the
  findings card as today (plan § Out of scope).
- A Memory Review card offers Keep, Discard, Replace and Later. Later is the existing `keep` (Keep watching).
  Replace shows only when `replacement` is not null (plan § Factory wire).
- The page keeps its three decision commands and adds one. On a Memory Review card, `factory.approve` (`a`) saves
  `rule_keep`, `factory.reject` (`x`) saves `rule_discard`, and `factory.keep` (`w`) saves `keep`. The new command
  `factory.replace` (`r`) saves `rule_replace`. This keeps the keys the user knows, and `r` is free in the
  `factory.walk` scope (`keymap.ts` binds `r` only in other scopes). On every other card `factory.replace` does
  nothing and logs it.
- `layout.d.ts` keeps literal unions and imports only kit types, because the app copies it into the user's layouts
  folder and rewrites only the kit import (`src/shared/layouts/layout-registry.ts:140`).
- The sample state gets a decisions-review factory, so "11-final-verification.md" check 4 has a fixture to open.
- The card's look is 01's primitive, signed off in 07. This task adds no CSS.

## contract.ts

Add `FactoryMemoryReview` after `FactoryCard`, with a comment: the Memory Review card's fields, snake case as
`report.py` prints them; `rule` read from the decision ledger; `record` is `<domain>/D<n>`. Change the
`FactoryCandidate` comment to name `memory_review`: null, or absent in an older report, for a findings card.
Change the comment over `FactoryDecision`: the three `rule_` decisions are a Memory Review card's Keep, Discard and
Replace.

## layouts/layout.d.ts

```ts
// The finding's card. `findings`: its title, `kindLine` `<kind> · from <N> sessions`, and `card`, drawn with
// `kit.findingCard(parent, card)`. `memoryReview`: `kindLine` and `card`, drawn with
// `kit.memoryReviewCard(parent, card)`, which draws its own `Memory Review: <name>` title.
export type CardInput =
  | { kind: 'findings'; title: string; kindLine: string; card: FindingCardInput }
  | { kind: 'memoryReview'; kindLine: string; card: MemoryReviewCardInput };
```

`DecisionInput`:
- `held` becomes `'approve' | 'reject' | 'keep' | 'revert' | 'rule_keep' | 'rule_discard' | 'rule_replace' | null`.
- Add `memoryReview: { canReplace: boolean } | null`: set on a Memory Review card, `canReplace` true when
  `replacement` is not null; null on every other card and on a notice.
- Rewrite its comment: a Memory Review card draws Keep, Discard, Replace (only with `canReplace`) and Later.

Import `MemoryReviewCardInput` from `'../../../shared/page/layout-host/kit'` beside `FindingCardInput`.

## page/factory-model.ts

- `cardOf(candidate)`: when `candidate.memory_review` is set (not null, not undefined) it returns
  `{ kind: 'memoryReview', kindLine, card: memoryReviewCardOf(candidate.memory_review) }`. Else it returns today's
  object with `kind: 'findings'`. `kindLine` is the same text for both.
- `memoryReviewCardOf` maps `title` → `name`, `if_discarded` → `ifDiscarded`, and passes every other field as it is.
- `decisionOf`: sets `memoryReview` as `DecisionInput` says.
- `markOf`: `rule_keep` → `✓` `success`; `rule_discard` → `✕` `error`; `rule_replace` → `✎` `success`.
- `summaryLine` and `summaryPart`: add the parts `kept`, `discarded` and `replaced`, in that order after `rejected`.
- `CONFIRM_GROUPS` order: `approve`, `reject`, `ruleKeep`, `ruleDiscard`, `ruleReplace`, `keepWatching`, `seen`,
  `revert`. Headings:
  - `ruleKeep`: `Keep · the rule is recorded as reviewed`
  - `ruleDiscard`: `Discard · the rule is withdrawn`
  - `ruleReplace`: `Replace · the proposed wording supersedes the rule`
- `confirmGroupOf` maps `rule_keep` → `ruleKeep`, `rule_discard` → `ruleDiscard`, `rule_replace` → `ruleReplace`.
- `applySheetOf`: a step's `decision` text is `keep rule`, `discard rule` or `replace rule` for the three new
  decisions; every other decision shows as today.

## page/factory-view.ts

`decide(pressed)` takes `'approve' | 'reject' | 'keep' | 'replace'`. Add the step before the notice checks:
- A Memory Review card maps `approve` → `rule_keep`, `reject` → `rule_discard`, `keep` → `keep`, and `replace` →
  `rule_replace`. `replace` on a card with a null `replacement` logs `replace ignored: <slug> has no proposed
  wording` and saves nothing.
- Any other card or notice: `replace` logs `replace ignored: <slug> is not a memory review` and saves nothing.
  Every other press works as today.
- The held-decision toggle (press the held decision again to clear it) applies to the mapped decision.

Add `replace: () => decide('replace')` to the command handlers beside `approve`, `reject` and `keep`.

## manifest.ts and keymap.ts

- `manifest.ts`: add `replace: { label: 'replace the rule', group: 'decisions', runsIn: 'page' }` after `keep`.
  Change the labels: `approve` → `approve, or keep the rule`; `reject` → `reject, or discard the rule`; `keep` →
  `keep watching, or later`.
- `keymap.ts`: add `{ keys: 'r', scope: 'factory.walk', command: 'factory.replace' }` after the `factory.keep` line.

## layouts/default/layout.js

- `card` part: branch on `input.kind`. For `memoryReview`, draw `div.factory-card`, the muted `kindLine`, then
  `kit.memoryReviewCard(card, input.card)`. Draw no `h2`: the primitive draws the title. For `findings`, draw as
  today.
- `decision` part: when `input.memoryReview` is not null, draw these Buttons in this order from a new constant
  `MEMORY_REVIEW_DECISIONS`, in place of `CARD_DECISIONS`:

  | Decision | Label | Command | Keys |
  |---|---|---|---|
  | `rule_keep` | `Keep` | `factory.approve` | `kit.keys('approve')` |
  | `rule_discard` | `Discard` | `factory.reject` | `kit.keys('reject')` |
  | `rule_replace` | `Replace` | `factory.replace` | `kit.keys('replace')`; drawn only when `canReplace` |
  | `keep` | `Later` | `factory.keep` | `kit.keys('keep')` |

  The held decision's Button is `primary`, the others `secondary`, as today. The reason box, its hint and the line
  `Deciding opens the next finding` stay as they are.
- Update the header comment of `CARD_DECISIONS` to say it is the findings card's set.

## main/decisions.ts

- `DECISIONS` gains `rule_keep`, `rule_discard`, `rule_replace`.
- `decide` reads the decisions a card takes from the candidate, not only its queue:
  - a card with `memory_review` set: `rule_keep`, `rule_discard`, `keep`, and `rule_replace` only when
    `replacement` is not null
  - any other card: `approve`, `reject`, `keep`, as today
  - a notice: `revert`, `keep`, as today
- Refusals, exact text:
  - a decision the Memory Review card does not take: `<decision> does not apply to a memory review card.`
  - `rule_replace` on a Memory Review card with no `replacement`: `rule_replace needs proposed wording.`
  - a `rule_` decision on another card or a notice: `<decision> does not apply to a <queue>.` (today's text)
- `decisionsFile` needs no change: it writes the saved decision as it is.

## main/selftest-fixture.ts

Add a watch factory `decisions-review` (task `Decisions review`) with two cards and a task row
`fixture-decisions-review` due this week with its findings to decide:
- `managers-d13`: kind `withdraw`, `memory_review` with `record` `managers/D13`, three evidence items, and
  `replacement: null`.
- `managers-d14`: kind `supersede`, `memory_review` with `record` `managers/D14`, two evidence items, and a one-line
  `replacement`.
Each card's `card` is `untestedCard(<summary>)`. Update the counts the fixture's tests expect.

## factory-card.test-support.ts

Add `export function memoryReview(overrides: Partial<FactoryMemoryReview> = {}): FactoryMemoryReview`: title
`Manager speaks for its workers`, record `managers/D9`, one evidence item `{ lead: 'Built', text: 'T' }`,
`replacement: null`, `sources: null`, the other strings filled.

## A user layout in the factory layouts folder

`/Users/jonathonwigley/.config/wigley-ai-gui/layouts/factory/` holds only `layout.d.ts`, the types copy the app
writes. No user layout exists, so none breaks now. A user layout written later against the old types:
- its `card` part type-checks against the union only after it checks `input.kind`. At runtime it passes a
  `MemoryReviewCardInput` to `kit.findingCard`, which throws. A part that throws draws with `default`, so the card
  still shows.
- its `decision` part draws Approve, Reject and Keep watching on a Memory Review card. They save `rule_keep`,
  `rule_discard` and `keep`, because the page maps the commands. It offers no Replace.

## Behaviour

- GIVEN a candidate with `memory_review` WHEN the walk shows it THEN the card pane holds one
  `article.ui-memory-review-card` and no findings card, and the decision area holds Keep, Discard, Replace, Later
  when `replacement` is set, and Keep, Discard, Later when it is null.
- GIVEN a candidate without `memory_review` WHEN the walk shows it THEN it draws as today.
- GIVEN a Memory Review card WHEN the user presses `x` THEN the page runs `factory.decide` with `rule_discard`.
- GIVEN a Memory Review card with no replacement WHEN the user presses `r` THEN nothing is saved and the log says why.
- GIVEN a saved `rule_discard` with a reason WHEN Apply writes the decisions file THEN its entry is
  `{factory, slug, decision: 'rule_discard', reason}`.

## Tests

`page/factory-model.test.ts`:
- In `describe('cardOf')`, add `it.each` rows to a new test `'reads a memory review into the memory review card'`:
  `kind` is `memoryReview`; `name` is the title; `ifDiscarded` is `if_discarded`; `replacement` passes `null` and a
  string as they are; a candidate with `memory_review: null` and one with no key give `kind: 'findings'`.
- In `describe('decisionOf')`, add rows: a Memory Review card with a replacement gives `memoryReview: { canReplace:
  true }`; without it `{ canReplace: false }`; a findings card and a notice give `null`.
- In `describe('markOf')`, add rows for `rule_keep`, `rule_discard`, `rule_replace` with the marks above.
- In `describe('summaryLine')` and `describe('confirmSheetOf')`, add one case each that holds the three new
  decisions, with the parts and headings above, in order.

`page/factory-view.test.ts`:
- In `describe('factory view decisions')`, widen `press` to `'approve' | 'reject' | 'keep' | 'replace'` and add
  rows: `a` on a Memory Review card runs `rule_keep`; `x` runs `rule_discard`; `r` with a replacement runs
  `rule_replace`; `r` with none runs nothing and logs `replace ignored: <slug> has no proposed wording`; `r` on a
  findings card logs `replace ignored: <slug> is not a memory review`.
- In `describe('factory view card')`, add `'the walk draws a memory review card and its four decisions'`: one
  `article.ui-memory-review-card`, no `.ui-finding-card-headline` outside it, and the Button labels `Keep`,
  `Discard`, `Replace`, `Later`; a row with `replacement: null` gives `Keep`, `Discard`, `Later`.

`main/decisions.test.ts`:
- In `describe('decide')`, add rows: `memory review rule_keep`, `rule_discard`, `keep`, `rule_replace` with a
  replacement (refusal null); `rule_replace` without one (`rule_replace needs proposed wording.`); `approve` on a
  Memory Review card (`approve does not apply to a memory review card.`); `rule_keep` on a findings card
  (`rule_keep does not apply to a card.`); `rule_discard` on a notice (`rule_discard does not apply to a notice.`).
- In `describe('decisionsFile')`, add a case: a saved `rule_discard` with reason `stale` is written as is.

`main/selftest-fixture.test.ts`: the existing tests cover the new factory and row. Update the counts they expect.

Done when: `npm run typecheck`, `npm run lint` and the tests above pass; the test gate runs them. The drawn card,
the keys and Apply in a drive run defer to "11-final-verification.md" check 4.

Commit: one commit for the group: "Factory: Memory Review card with Keep, Discard, Replace and Later".

## Cold-read fixes

- The fixture's `decisions-review` factory and its task row go after `harness` and `fixture-harness-watch`, so the
  Retro and Harness indexes do not move. The row is due this week at the Harness row's due time, not ran-late, with
  `toDecide: 2` (one Memory Review card with a replacement, one without).
- `selftest-script.ts` walks the new factory after Harness: the Harness summary's `Enter` now opens Decisions review,
  `[factory] no next task` comes after it, and the confirm and apply counts grow by 2. Update `start.test.ts` (~:1517,
  tasks length 5; `week.counts.scheduled` 5, `ran` 4) and `page/demo-steps.test.ts` where they count the fixture.
- A notice never carries a Memory Review: `cardOf` and `decide` both test `queue === 'card' && memory_review !=
  null`. One `decisions.test.ts` row: a notice with `memory_review` takes only `revert` and `keep`.
- `summaryLine` parts, exact strings: `rule kept`, `discarded`, `replaced`; Later still counts in `kept watching`. Pin
  them in the `summaryLine` test.

## Proof

Commit ec6aae17d · proof: diff read: FactoryMemoryReview, memory_review?, FactoryDecision rule_*, CardInput union, DecisionInput.memoryReview present; factory markdown dep renders block markdown (base-kit.ts:241-243, 313-314); typecheck clean; tests wait for the gate · concerns: selftest-fixture.ts (shipped) imports untestedCard from factory-card.test-support.ts; design.md:219 walk keys lack r (task 10); fixture week note now 'Three runs started late'
