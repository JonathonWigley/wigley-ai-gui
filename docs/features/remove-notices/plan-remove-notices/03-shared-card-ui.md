# 03 — Shared question card, gallery and Labels drop the notice

Status: done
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
  `appendNotices` and its call, and the `type TagTone` import (line 5), whose only use is `NOTICE_TONES`; the header
  comment (line ~72) drops "and notice lines". `question-card.css`: the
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
- `doc-trial-cli.test.ts`: `NOTICE_JSON` (defined ~99) and `NOTICE_VALUE` (defined ~262) go, and every use drops it
  from its items or expected value: ~161, ~331, the success case at ~1142 / ~1177, and the failure rows "a form
  question with no rationale" (~829), "an unknown recommend_action" (~842), "a choice with no recommended" (~859) and
  "a choice with no action" (~873) (measured at plan time, re-verify with `grep -n 'NOTICE_JSON\|NOTICE_VALUE'`). In
  the failure table that starts at "a refusal" (~586): row "a notice with no context" (~880) becomes "a notice form item", whose items are
  `[FORM_QUESTION_JSON, { kind: 'notice', badge: 'Decided', title: 'x', context: '' }]` and whose `kind: Error`
  message names `evidence[3].form.items[1].kind` in the shape the neighbouring rows use (the exact wording is
  `requireWord`'s, read from the code).
- `selftest-fixture.test.ts` `show_Example_HoldsItsEvidenceAndItsJudgeText` (~319): drop the notice item from the
  expected evidence.

## Done when

- `npm run typecheck` and `npm run lint` pass.
- `npm test -- src/shared/page src/plugins/gallery src/plugins/labels` passes.
- `git grep -n -i notice -- src/shared/page/ui/question-card.ts src/shared/page/ui/question-card.css src/shared/page/ui/question-card.test.ts src/shared/page/layout-host src/plugins/gallery src/plugins/labels`
  prints only the "a notice form item" row in `doc-trial-cli.test.ts` and the unity-pool notice sample in
  `src/plugins/gallery/page/gallery-view.ts` `untestedFindingCard` (~959-968, another mechanism, out of scope). (`src/shared/page/ui/memory-review-card*` is
  left out of the grep on purpose: its "Decided" lead is a memory review's, not a notice.)
- Live checks: none of its own; 11 (Final verification) covers the run.

Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| All 16 files under Files exist | wigley-ai-gui@main | tree | holds | each `git cat-file -e b4058b8ea:<path>` resolves; `src` and `agent-plugin` are unchanged from 343c78b89 to b4058b8ea |
| `NoticeLine` and `QuestionCardInput.notices` in question-card.ts | wigley-ai-gui@main | tree | holds | `src/shared/page/ui/question-card.ts` 20, 37 |
| `NOTICE_TONES` is the only use of the `type TagTone` import (line 5) | wigley-ai-gui@main | tree | holds | `src/shared/page/ui/question-card.ts` 5, 60; no other `TagTone` in the file (264 calls `tag(`, not the type) |
| `appendNotices` and its call | wigley-ai-gui@main | tree | holds | `src/shared/page/ui/question-card.ts` 100–101 (call), 248–275 (function) |
| Header comment (~72) says "and notice lines" | wigley-ai-gui@main | tree | holds | `src/shared/page/ui/question-card.ts` 72 |
| CSS rules `.ui-question-card-notices`, `-notice`, `-notice-title`, `-notice-context`, and "then the notice lines" in the header | wigley-ai-gui@main | tree | holds | `src/shared/page/ui/question-card.css` 4, 106, 115, 123, 131 |
| `KitNoticeLine` and `KitQuestionCardInput.notices` in kit.d.ts | wigley-ai-gui@main | tree | holds | `src/shared/page/layout-host/kit.d.ts` 256, 273 |
| `questionCard` comment in kit.d.ts names notice lines | wigley-ai-gui@main | tree | holds | `src/shared/page/layout-host/kit.d.ts` 382–383 |
| Gallery `questionCardSample` has two `notices` inputs and a comment naming notices | wigley-ai-gui@main | tree | holds | `src/plugins/gallery/page/gallery-view.ts` 1127–1129, 1158, 1187 |
| `EvidenceFormItem` has a `{ kind: 'notice'; … }` variant (~110) | wigley-ai-gui@main | tree | holds | `src/plugins/labels/contract.ts` 110 |
| `FORM_ITEM_KINDS` is `['question', 'notice']` and `readFormItem` has a notice branch | wigley-ai-gui@main | tree | holds | `src/plugins/labels/main/doc-trial-cli.ts` 122–125, 603–613 |
| A `kind: 'notice'` item then fails the existing `requireWord` check, before any other field is read | wigley-ai-gui@main | tree | holds | `src/plugins/labels/main/doc-trial-cli.ts` 605 (kind read first), 787–797 (`requireWord` throws `MissingField(at)`) |
| selftest-fixture notice variant (~63), "and a notice" comment (~238), call summary (~250), sample notice item (~304) | wigley-ai-gui@main | tree | holds | `src/plugins/labels/main/selftest-fixture.ts` 63, 238, 250, 304–307 |
| `formInput` in judge-model.ts builds `{ questions, notices }` with a comment naming notices | wigley-ai-gui@main | tree | holds | `src/plugins/labels/page/judge-model.ts` 207–235 |
| Labels `layout.d.ts` imports `KitNoticeLine`, has `FormInput.notices` and a comment naming notices; its question items carry no `notices` | wigley-ai-gui@main | tree | holds | `src/plugins/labels/layouts/layout.d.ts` 3, 227–237 |
| Labels `formCards` draws the notices (on the last card, or a count card with no question) | wigley-ai-gui@main | tree | holds | `src/plugins/labels/layouts/default/layout.js` 372–396 |
| No other caller passes `notices` to `questionCard` | wigley-ai-gui@main | tree | holds | `git grep "questionCard("` at b4058b8ea: `src/shared/page/layout-host/base-kit.ts` 334, `src/plugins/gallery/page/gallery-view.ts` 1132/1167, `src/plugins/labels/layouts/default/layout.js` 382/395, and tests; no other file imports `NoticeLine` or `KitNoticeLine` (`src/plugins/forms/page/layout/layout-panes.ts` 533 declares its own local `NoticeLine`) |
| plan.md § Decisions removes the notice line, `KitNoticeLine` and `NOTICE_TONES` | plan | sibling | holds | `plan.md` § Decisions (line 78–80) |
| The forms layout's `NOTICE_TONES` is 01's | plan | sibling | holds | `01-forms-page.md` Files (line 33) and What goes (line 109) |
| doc-trial stops writing `kind: 'notice'` items, old transcripts included (08) | plan | sibling | holds | `08-doc-trial.md` lines 23–25 and the GIVEN at 47–48 |
| question-card.test row "notices with and without context" and test `questionCard_Input_DrawsHeadHeadlineContextChoicesNotices` | wigley-ai-gui@main | tree | holds | `src/shared/page/ui/question-card.test.ts` 275, 303 |
| Row "the plain question" has a `notices` input and four `ul.ui-question-card-notices` lines; row "an empty context and no notices"; `card()` default `notices: []` (~52) | wigley-ai-gui@main | tree | holds | `src/shared/page/ui/question-card.test.ts` 52, 108–124, 128 |
| base-kit.test question input has `notices: []` (~77) | wigley-ai-gui@main | tree | holds | `src/shared/page/layout-host/base-kit.test.ts` 77 |
| kit-builders.test-d imports `NoticeLine`, `KitNoticeLine` and has the `expectTypeOf<KitNoticeLine>` line | wigley-ai-gui@main | tree | holds | `src/shared/page/layout-host/kit-builders.test-d.ts` 8, 21, 44 |
| judge-model.test has `conversationEntries_MapsEvidence_AFormKeepsEveryQuestionNoticeAndField`, a `NOTICE` fixture and expected `notices` | wigley-ai-gui@main | tree | holds | `src/plugins/labels/page/judge-model.test.ts` 88–89, 190–192, 217 |
| doc-trial-cli.test: `NOTICE_JSON` defined ~99 and `NOTICE_VALUE` ~262, used at ~161, ~331, ~1142/~1177, and in rows "a form question with no rationale" (~829), "an unknown recommend_action" (~842), "a choice with no recommended" (~859), "a choice with no action" (~873) | wigley-ai-gui@main | tree | holds | `src/plugins/labels/main/doc-trial-cli.test.ts` 99, 161, 262, 331, 829, 842, 859, 873, 1142, 1177; no other use |
| The failure table starts at "a refusal" (~586); row "a notice with no context" (~880) names `evidence[3].form.items[1].context`, so the new row's message shape is `doc-trial labels show printed a reply missing evidence[3].form.items[1].kind` | wigley-ai-gui@main | tree | holds | `src/plugins/labels/main/doc-trial-cli.test.ts` 586–588, 880–889 |
| selftest-fixture.test `show_Example_HoldsItsEvidenceAndItsJudgeText` (~319) expects a notice item | wigley-ai-gui@main | tree | holds | `src/plugins/labels/main/selftest-fixture.test.ts` 285 (test), 319 (notice item) |
| Done when: after the edits, the `git grep -n -i notice` over the named paths prints only the "a notice form item" row and `untestedFindingCard`'s unity-pool notice sample (~959–968) | wigley-ai-gui@main | tree | holds | every hit at b4058b8ea outside question-card.* and doc-trial-cli.test.ts is a line What goes or Tests removes, apart from `src/plugins/gallery/page/gallery-view.ts` 959, 961, 963, 968 |

## Proof

Commit 21dda8bea · proof: diff read; wave 1 compile passed: app typecheck, oxlint and oxfmt (after lint fix 71b1084d1; changelog entry pending wave 4) · concerns: EvidenceFormItem and LabelsSampleFormItem became plain types; prettier wrap fixed by oxfmt pass
