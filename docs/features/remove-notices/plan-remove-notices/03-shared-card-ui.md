# 03 — Shared question card, gallery and Labels drop the notice

Status: not started
Type: Batch
Rung: standard · removes one input field and its drawing from the shared question card and its two callers (gallery, Labels), following the card's existing shape; every choice is pinned below
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/shared/page/ui/question-card.ts`
- modify `src/shared/page/ui/question-card.css`
- test `src/shared/page/ui/question-card.test.ts`
- modify `src/shared/page/layout-host/kit.d.ts`
- test `src/shared/page/layout-host/base-kit.test.ts`
- test `src/shared/page/layout-host/kit-builders.test-d.ts`
- modify `src/plugins/gallery/page/gallery-view.ts`
- modify `src/plugins/labels/contract.ts`
- modify `src/plugins/labels/main/doc-trial-cli.ts`
- test `src/plugins/labels/main/doc-trial-cli.test.ts`
- modify `src/plugins/labels/main/selftest-fixture.ts`
- test `src/plugins/labels/main/selftest-fixture.test.ts`
- modify `src/plugins/labels/page/judge-model.ts`
- test `src/plugins/labels/page/judge-model.test.ts`
- modify `src/plugins/labels/layouts/layout.d.ts`
- modify `src/plugins/labels/layouts/default/layout.js`

Trees:     wigley-ai-gui@main
Consumes:  nothing
Produces:  `QuestionCardInput` in `src/shared/page/ui/question-card.ts` with no `notices` field, and no `NoticeLine` export
           `KitQuestionCardInput` in `src/shared/page/layout-host/kit.d.ts` with no `notices` field, and no `KitNoticeLine` export
           `EvidenceFormItem` in `src/plugins/labels/contract.ts` with the `question` variant only
           `FormInput` in `src/plugins/labels/layouts/layout.d.ts` as `{ questions: … }` only

## What goes

- **Question card** (`question-card.ts`): `NoticeLine`, `QuestionCardInput.notices`, `NOTICE_TONES`,
  `appendNotices` and its call; the header comment (line ~72) drops "and notice lines". `question-card.css`: the
  `.ui-question-card-notices`, `.ui-question-card-notice`, `.ui-question-card-notice-title` and
  `.ui-question-card-notice-context` rules, and "then the notice lines" in the header comment.
- **Kit contract** (`kit.d.ts`): `KitNoticeLine`, `KitQuestionCardInput.notices`; the `questionCard` comment becomes
  "`div.ui-question-card`: a read-only forms question, its headline, context, numbered choices with their reasons; a
  finding's choices drawn in a group per action."
- **Gallery** (`gallery-view.ts` `questionCardSample`): both `notices` inputs; its comment becomes "A question with a
  reason per choice and a rationale, then a finding's Fix now and Follow-up groups, each in its own frame."
- **Labels**, the reader of doc-trial's evidence (`form.items[]`): doc-trial stops writing `kind: 'notice'` items in
  08, so Labels reads questions only.
  - `contract.ts` (~line 110): the `{ kind: 'notice'; … }` variant of `EvidenceFormItem`.
  - `main/doc-trial-cli.ts`: `FORM_ITEM_KINDS` becomes `['question']`; `readFormItem` loses its notice branch. An item
    with `kind: 'notice'` now fails the existing `requireWord` check like any unknown kind.
  - `main/selftest-fixture.ts`: the notice variant of its evidence type (~63), the sample notice item in
    `ex101Evidence` (~304), "and a notice" in its comment (~238), and the call summary (~250, pinned below).
  - `page/judge-model.ts` `formInput`: builds `{ questions }` only; its comment becomes "A form's questions, each field
    as the evidence gives it."
  - `layouts/layout.d.ts`: the `KitNoticeLine` import and `FormInput.notices`; `FormInput`'s comment becomes "A form
    the agent sent: each question with its fields as `kit.questionCard` takes them."
  - `layouts/default/layout.js` `formCards`: one `kit.questionCard` per question, passing the question as it is; a
    form with no question draws nothing. Its JSDoc becomes "A form the agent sent: a question card per question."

## Decisions

- The notice line goes from every card that drew it (plan.md § Decisions: the notice card and notice line,
  `KitNoticeLine`, `NOTICE_TONES` go).
- Labels' evidence format is the seam with 08 (doc-trial): after both, `form.items[].kind` is `question` only. Labels
  refuses a stale `notice` item rather than skipping it; evidence is produced fresh by doc-trial on each run, and 08
  drops notices from every form it reads (old saved transcripts included).
- No other caller passes `notices` to `questionCard` (claim: `git grep -n "questionCard(" -- src` lists only
  `base-kit.ts`, `gallery-view.ts`, the Labels layout and tests).
- The forms plugin's own `layouts/default/layout.js` `NOTICE_TONES` is 01's, not this task's.

Pinned values:
- `selftest-fixture.ts` ex-101 call summary: `'Sample: two questions.'`

GIVEN a question card input with choices and a rationale WHEN `questionCard` draws it THEN the tree ends after the
choices (or the rationale) with no `ul.ui-question-card-notices`.
GIVEN doc-trial evidence whose form holds two questions WHEN Labels shows it THEN two question cards draw.
GIVEN doc-trial evidence holding a form item with `kind: 'notice'` WHEN `readFormItem` reads it THEN it throws the
existing unknown-word error for `<at>.kind`.

## Tests

Delete:
- `question-card.test.ts` row "notices with and without context" of
  `questionCard_Input_DrawsHeadHeadlineContextChoicesNotices`.

Change:
- `question-card.test.ts`: the test is renamed `questionCard_Input_DrawsHeadHeadlineContextChoices`; row "the plain
  question" drops its `notices` input and its four `ul.ui-question-card-notices` lines; row "an empty context and no
  notices" becomes "an empty context"; the `card()` helper's default (`notices: []`, ~line 52) goes.
- `base-kit.test.ts` (~77): drop `notices: []` from the question-card input.
- `kit-builders.test-d.ts`: drop the `NoticeLine` and `KitNoticeLine` imports and the
  `expectTypeOf<KitNoticeLine>().toEqualTypeOf<NoticeLine>()` line.
- `judge-model.test.ts`: `conversationEntries_MapsEvidence_AFormKeepsEveryQuestionNoticeAndField` becomes
  `conversationEntries_MapsEvidence_AFormKeepsEveryQuestionAndField`; the `NOTICE` fixture and its expected `notices`
  go.
- `doc-trial-cli.test.ts`: `NOTICE_JSON` / `NOTICE_VALUE` leave the form-item fixtures (~100, ~161). In the
  failure table that starts at "a refusal" (~586): row "a form question with no rationale" (~825) drops
  `NOTICE_JSON` from its items; row "a notice with no context" (~880) becomes "a notice form item", whose items are
  `[FORM_QUESTION_JSON, { kind: 'notice', badge: 'Decided', title: 'x', context: '' }]` and whose `kind: Error`
  message names `evidence[3].form.items[1].kind` in the shape the neighbouring rows use (the exact wording is
  `requireWord`'s, read from the code).
- `selftest-fixture.test.ts` `show_Example_HoldsItsEvidenceAndItsJudgeText` (~319): drop the notice item from the
  expected evidence.

## Done when

- `npm run typecheck` and `npm run lint` pass.
- `npm test -- src/shared/page src/plugins/gallery src/plugins/labels` passes.
- `git grep -n -i notice -- src/shared/page/ui/question-card.ts src/shared/page/ui/question-card.css src/shared/page/ui/question-card.test.ts src/shared/page/layout-host src/plugins/gallery src/plugins/labels`
  prints only the "a notice form item" row in `doc-trial-cli.test.ts`. (`src/shared/page/ui/memory-review-card*` is
  left out of the grep on purpose: its "Decided" lead is a memory review's, not a notice.)
- Live checks: none of its own; 11 (Final verification) covers the run.

Commit:    one commit for the group

## Premises

## Proof
