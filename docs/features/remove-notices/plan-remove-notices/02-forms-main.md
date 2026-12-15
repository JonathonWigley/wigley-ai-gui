# 02 — Forms main side and contract drop the notice kind

Status: not started
Type: Task
Rung: deep · changes the saved form file and the result every agent and the ai repo's readers parse (save/data format), and rewrites the reviewer-settle index logic in `round.ts`
Wave: 2 · Depends on: 01 (01 stops the page reading the notice types and commands this task deletes)
Plan: [plan.md](plan.md)

Paths are relative to the `wigley-ai-gui` repo root.

Files:     delete `src/plugins/forms/main/kinds/notice/notice-format.ts` · delete `src/plugins/forms/main/kinds/notice/notice-format.test.ts`
           modify `src/plugins/forms/contract.ts` · `src/plugins/forms/item-kinds.ts` · `src/plugins/forms/manifest.ts` ·
           `src/plugins/forms/main/kinds/formats.ts` · `src/plugins/forms/main/kinds/question/question-format.ts` ·
           `src/plugins/forms/main/kinds/finding/finding-format.ts` · `src/plugins/forms/main/round.ts` · `src/plugins/forms/main/round-type.ts` ·
           `src/plugins/forms/main/review.ts` · `src/plugins/forms/main/review-tools.ts` · `src/plugins/forms/main/probes.ts` ·
           `src/plugins/forms/main/mcp-wording.ts` · `src/plugins/forms/main/tool-definitions.ts` · `src/plugins/forms/main/ask-round-rules.ts` ·
           `src/plugins/forms/main/research-required.ts` · `src/plugins/forms/main/preview/preview-round.ts` ·
           `src/plugins/forms/main/selftest-script.ts` · `src/contracts/agent-forms.ts`
           test `src/plugins/forms/main/forms-tools.golden.txt` (regenerated) · `src/plugins/forms/main/round.test.ts` ·
           `src/plugins/forms/main/round-type.test.ts` · `src/plugins/forms/main/start.test.ts` · `src/plugins/forms/main/review.test.ts` ·
           `src/plugins/forms/main/probes.test.ts` · `src/plugins/forms/main/mcp-wording.test.ts` · `src/plugins/forms/main/tool-definitions.test.ts` ·
           `src/plugins/forms/main/ask-round-rules.test.ts` · `src/plugins/forms/main/research-required.test.ts` ·
           `src/plugins/forms/main/confirm.test.ts` · `src/plugins/forms/main/approved-actions.test.ts` · `src/plugins/forms/main/demo-steps.test.ts` ·
           `src/plugins/forms/main/images.test.ts` · `src/plugins/forms/main/form-send-backs.test.ts` · `src/plugins/forms/main/look-verdicts.test.ts` ·
           `src/plugins/forms/main/kinds/registry.test.ts` · `src/plugins/forms/main/kinds/finding/finding-format.test.ts` ·
           `src/plugins/forms/main/kinds/question/question-format.test.ts` · `src/plugins/forms/main/kinds/memory-review/memory-review-format.test.ts` ·
           `src/plugins/forms/main/preview/layout-preview.test.ts` · `src/plugins/forms/main/preview/preview-round.test.ts`
Trees:     wigley-ai-gui@main
Consumes:  from 01, each gone from the page and `layouts/` before this task starts: every import of `Notice`, `NoticeComment`,
           `NoticeBadge` and `BUILT_IN_KIND_SPECS.notice`; the page's notice kind registration (`page/kinds/notice/notice-card.ts`
           deleted); every page `Record` keyed by `BuiltInItemKind`/`BuiltInCard` holding a `notice` key; the forms
           commands `toggleNotice`, `toggleNoticeAt`, `focusNoticeAt` removed from `manifest.ts` together with their page
           handlers, their `CommandKey`s (`formsToggleNoticeAtCommand`, `formsFocusNoticeAtCommand`) in `contract.ts`, and the
           `za` binding in `plugins/keymap.ts` (the handlers are typed `PageStart<typeof formsManifest>['commands']`,
           `page/forms-commands.ts:120-122`, so manifest commands and page handlers leave together in 01); `RoundPlace.noticeLine`,
           `PageKind.railOrder`'s `null` case and the `registerKind` comment's `notices`/`notice` clauses in `contract.ts`
           (page-side contract). This task's end grep checks they are gone.
Produces:  the forms result shape of plan.md § File Structure: `AnswersPayload` with no `notices`; `FormBody` with no `notice_comments`;
           `AnswerResult` with `settled_by?: 'reviewer'` and no `override`
           saved round files under `~/.agents/wigley-forms/rounds/` written with no `notices` arg and no `notice_comments` body
           key; `settle_audit_due` and `settle_audit_posted` unchanged
           `export function drawSettleAuditLine(input: { settings: ProbeSettings; random: () => number; now: number; sessionId: string | null; headless: boolean; saved: readonly Readonly<Record<string, unknown>>[] }): boolean` in `plugins/forms/main/probes.ts`
           `export const SETTLE_AUDIT_LINE` in `plugins/forms/main/probes.ts`, value pinned below
           `export type BuiltInItemKind = 'finding' | 'question';` in `plugins/forms/contract.ts`
           `export interface SettledItem { kind: string; index: number; item: unknown; entry: Record<string, unknown>; }` in `plugins/forms/contract.ts`

Decisions: (plan.md § Decisions and § Design Overview; the coordinator's pins of 2026-12-15)
- The notice kind is gone from main: `noticeKind` deleted, `BUILT_IN_KINDS` (`main/kinds/formats.ts`) is
  `[findingKind, memoryReviewKind, questionKind]`, `BUILT_IN_KIND_SPECS` (`item-kinds.ts`) loses its `notice` entry. An
  `ask_round` call carrying `notices` is refused by the schema as an unknown field, the same refusal any unknown field
  gets; no special message.
- `contract.ts` main-side types: delete `NoticeBadge`, `Notice`, `NoticeComment`, `NoticeResult`, `FormBody.notice_comments`,
  `AnswersPayload.notices`, `AnswerResult.override`, `SettledItem.notice`; `BuiltInItemKind` drops `'notice'`. Comments
  that name notices are reworded: `Round.items` ("The built-ins' items are `Question` and `Finding`"), `SettledItem`
  (drop the `notice` clause), `AnswerResult` ("Only on an answer the reviewer settled."), `MainItemKind.noun` (examples
  become `Question 2: ` and `2 questions`).
- `contracts/agent-forms.ts:160` (`AgentFormSettle.reason` comment): the `reason` is "one plain sentence on why the
  source settles it, with no record id, kept in the saved review for the agents' record, never shown to the user". The
  field and `requireReason` stay: `pass_round` still requires a non-blank reason, and `reviewOf` (`review-tools.ts:479`)
  saves it with the review's items.
- Reviewer settles (`round.ts`): `settledRound` takes each settled item off its kind's list and records it in `settled`
  exactly as today, and adds no notice; `ownNoticesOf` and `noticeCommentOf` are deleted; `settledResult(kind, settled)`
  returns the kind's result plus `settled_by: 'reviewer'`, never `override`; `withSettledResults` loses its `body`
  parameter; `answersResult` loses its notice branch; `savedBodyOf` loses its notice branch and saves settled entries
  without `override`; `shownBodyOf` loses the block that turned a saved `override` back into a notice comment. A form a
  reviewer passed that reopens (`round-type.ts` `settledForm` → `settledRound` with `requireReason: false`) shows with its
  settled items left out and nothing in their place: this is main-side, covered here.
- Old saved files: a body holding `notice_comments` or a settled entry holding `override` is read without error and the
  field is ignored (dropped from every result); nothing is migrated.
- `review.ts` `settledLinesOf`: one line per settle, `- <noun> <n> "<title>" → <pick> (source: <cite>)`, no
  `; the user commented: …` part; it loses its `body` parameter. The comments above it and above `answersHandOffText`
  drop the "user's comment on its notice" clauses.
- `review-tools.ts` `pass_round` success text: the settled suffix becomes `' 1 item settled is left out of the form.'`
  for one and `` ` ${countOf(settledCount, 'item')} settled are left out of the form.` `` for more; none for zero. The
  comment at :882 reads "…with its changed recommendations, the items it settles left out of the form, refusing…".
- Settle audit (`probes.ts`, `round-type.ts`): `drawSettleAuditLine` drops `decidedNotices` and, past the same gates
  (probe on, not headless, engaged, no audit due, under the daily cap), draws `random()` once and returns
  `random() < probeSettleAuditRate`. Every submitted form now draws, whether or not it held anything settled.
  `round-type.ts` deletes `decidedNoticeCount` and its imports of `Notice` and `ownNoticesOf`. Pinned, verbatim:
  `SETTLE_AUDIT_LINE = 'Settle audit due: ask the next call you would settle alone as a question with settle_audit set (auri:forms § Settle audit).'`
- Engagement (`probes.ts` `userTextCount`): counts the form note, answer notes and finding notes; the
  `notice_comments` term goes, and the `isEngaged` comment drops "notice comments".
- `manifest.ts`: setting `probeSettleAuditRate`'s description becomes `'The chance a submitted form makes a settle audit due.'`;
  default `0.05` unchanged. The labels of `nextLine`, `prevLine` and `acceptRecommendation` are whatever 01 left (01 owns
  the page commands); if any still names a notice line, reword it to drop that clause (`'next line or item'`,
  `'previous line or item'`, `'accept the recommendation'`).
- Agent-facing text, each a replacement of the clause that names a notice:
  - `tool-definitions.ts` `ASK_ROUND_OFFLINE`, pinned verbatim (plan.md § File Structure):
    `The app is closed, so no form was shown. Take each item's recommended pick.`
  - `mcp-wording.ts` `NEXT_ON_AUTO_ANSWERED`: the auto-picked answers are shown nowhere, so the text ends
    `…answered every item with its recommendation. Build no more forms. ${AUTO_ANSWER_GATE_CLAUSE}` (the
    "list every pick as a Decided notice in your reply" clause goes).
  - `mcp-wording.ts` `NEXT_ON_FORM_REWORK`: `…by the settle test in the auri:forms skill: settle each item it settles
    without asking and leave it out of the form. Then send the form again…`.
  - `mcp-wording.ts` `SETTLED_NEXT`: `…settle that kind of item yourself the same way, without asking, while it is a
    small question or the same source settles it.`; the `override` sentence goes. The comment at :289 lists
    `answers, memory_reviews, findings`.
  - `tool-definitions.ts` ask_round description: the whole `Pass 'notices' for anything already fixed, … nothing to
    decide.` passage goes, keeping `Never bundle a decided fix into a question or a finding.`; the layout sentence ends
    `…and name each layout file you wrote or changed, with its path, in one line of the context of a question in that
    form.`; the Don't-ask sentence ends `…so settle that kind of item yourself for the rest of the session.` (the
    `'Decided' notice` clause goes).
  - `tool-definitions.ts` pass_round description (:181): `The settled item leaves the user's form, and the user never
    sees the settle; the asking agent's call gets it answered with your pick, marked settled_by.`; the `settle` lead-in
    says `a plain reason` instead of `a plain reason for the user`. `reason` field description (:393): `One plain
    sentence on why the source settles it, in plain words, with no research or decision id. It goes to the saved review
    for the agents' record, never to the user.`
  - `question-format.ts` `QUESTIONS_DESCRIPTION`: `Each draws as its own card after the findings: the summary, …`;
    `SETTLE_AUDIT_DESCRIPTION`: `…"Settle audit due": the call you would have settled alone, asked as a question. …`.
  - `finding-format.ts` :129: `A finding already fixed or decided stays out of the form; an open decision that is not a
    review finding goes in questions.`; `KEPT_IN_FORM_DESCRIPTION` (:212): `…since you apply such a fix without asking.
    …`.
  - `ask-round-rules.ts` :180 detail: `Apply the fix instead of asking. When a deciding.md line keeps …`.
  - `research-required.ts` :96: `Or settle the item by the settle test in the auri:forms skill and leave it out of the
    form.`
- `preview/preview-round.ts`: `PREVIEW_ROUND_ARGS` loses its `notices` list (the preview form keeps every other card);
  its header comment drops "three notices (one per badge)". `DEMO_ROUND_ARGS` (`main/demo-steps.ts`) is built from it
  and needs no edit of its own.
- `selftest-script.ts` (the live self-test; it runs in task 11):
  - fixture rounds `fixtureRound`, `secondRound`, `presentingRound`, `layoutsRound`: drop `notices`;
    `unknownLayoutRound` replaces its notice with one question `{ title: 'Never shows', summary, context, choices,
    recommend, rationale }` written like `secondRound`'s questions, since a form needs an item.
  - `SELFTEST_LAYOUT` drops its `notice` card and the comment clause about it; the step expecting
    `'[forms] layout selftest notice card failed: notice card has no notes box'` is deleted (no kind left lacks a notes
    box to stand in; listed under Dropped).
  - `SELFTEST_USER_LAYOUT` defines only a `finding` card that throws `selftest user throw`; its step expects
    `'[forms] layout selftest-user finding card failed: selftest user throw'`, why: "The fixture form names no layout, so
    its finding takes the setting's layout; its other cards fall through to default."
  - delete the preview steps `preview-notices` and `preview-notice`, the round-layout steps `j` "…reaches the notices
    stop", `Enter` `round-layout-notice` and `k, 1` "k on the first notice line…", replacing the last with
    `{ keys: ['1'], expect: '[forms] chose 1 on question 2', why: 'The card still takes answers after the throwing update.' }`
    ahead of the existing clear step; delete the `notice comments` group (`NOTICE_COMMENT_STEPS` and its entry at :1697),
    the `j` step "Leaves the focus where the notice comments group starts", the payload checks on `payload.notices`
    (:1446-1451) and `'.notice-line-title'` in `SCROLLS_ITSELF`. Where a deleted step left the focus the next group's
    first step assumes, adjust the steps before it so that group starts from the state its first `why` names.
  - key expectations naming `forms.nextLine`/`forms.prevLine`/`forms.acceptRecommendation` follow 01's manifest
    command names unchanged.
- `src/shared/agent-forms/**` (form-store, form-service) reads no notice field: `grep -rniE 'notice' src/shared/agent-forms`
  returns nothing at plan time; `form-store.test.ts`'s `settle_audit_due`/`settle_audit_posted` cases stay. Not in Files.

GIVEN an ask_round call with a `notices` list WHEN main parses it THEN it is refused as an unknown field
GIVEN a submitted form WHEN its result is built THEN the payload's keys are `answers, memory_reviews, findings` with no `notices`
GIVEN a reviewer's `pass_round` settles question 1 of 2 WHEN the form is shown THEN `items.question` holds only question 2, no `items.notice` key exists, and the tool text ends ` 1 item settled is left out of the form.`
GIVEN that settled form answered and released WHEN the asking call returns THEN answer 1 carries `settled_by: 'reviewer'` and its cite in `notes`, and no `override`
GIVEN a saved file whose settled answer holds `override` and whose body holds `notice_comments` WHEN the form reopens and is answered THEN the reopened form leaves the settled item out, and the result carries neither field
GIVEN an engaged session, the probe on, no audit due and under the cap WHEN a form with no settled items is submitted and `random()` returns below `probeSettleAuditRate` THEN the submit message ends with the pinned `SETTLE_AUDIT_LINE`, and `random` was called once
GIVEN `random()` returns at or above the rate WHEN a form is submitted THEN no line posts and `random` was called once

Tests:
- Delete (they assert only notice behaviour): `notice-format.test.ts` (whole file); `round.test.ts` describe
  `parseRound with notices` (whole: `parses notices alone, with no questions`, `parses notices and questions together`,
  `reads omitted or null notices and questions as none`, the badge `it.each` incl. `accepts the %s badge`),
  `reads notice comments by index and gives an absent one an empty comment`, describe `roundType.payload notices`
  (`gives an uncommented notice no comment key`, `carries each comment on its own notice`, `echoes a Decided badge`,
  `never counts a notice in the answers or the summary`, `submits a notices-alone round with an empty answers list`),
  `counts the notices`; `round-type.test.ts` `returns notices and their comments beside the answers`;
  `probes.test.ts` the `isEngaged` row engaged by a notice comment (:414).
- Change: `round.test.ts` `it.each(['notices', 'findings', 'questions'])` (:331) → `['findings', 'questions']`;
  `parses findings beside questions and notices, in their own array` → `parses findings beside questions, in their own
  array`; the settled-round cases (`saved bodies of a settled round` describe, `answersResult_Replay_KeepsTheSettle`,
  the `settledRound` describe's tables at :3326 and :3499, the override `it.each` at :2456 and :2641) assert no notice
  item, no `notice` on `settled` entries and no `override`; every row whose only point was an override or a notice
  comment is deleted. The extension-kind cases (:3740-3848) expect the built-ins without `notices`/`notice_comments`.
  `start.test.ts` `passRound_Settle_ShowsANoticeAndReturnsTheSettledAnswer` → `passRound_Settle_LeavesItOutAndReturnsTheSettledAnswer`:
  expects the pinned `1 item settled is left out of the form.` text and `shown?.form.items.notice` undefined; the
  `contributes the form tools…` case and the tables at :2062, :2744, :3047, :4362 drop `notices`.
  `round-type.test.ts` `settledForm_ReviewItems_AppliesTheSettles` also asserts `settled.items.notice` is undefined.
  `review.test.ts` hand-off tables (:206, :597, :736) drop the `; the user commented:` rows and `notice_comments`.
  `probes.test.ts` `drawSettleAuditLine` table (:752): no `decidedNotices` field; rows for "draws once and posts below
  the rate", "draws once and posts nothing at or above the rate" (assert the `random` call count is 1), and the existing
  gate rows (off, headless, not engaged, due, cap) assert `random` is never called.
  `registry.test.ts` `lists the kinds in registration order` → finding, memory review, question.
  `demo-steps.test.ts` `DEMO_ROUND_ARGS keeps 3 findings, 1 memory review, 6 questions and notices` → `…and 6 questions`,
  the `notices` assertion deleted. `preview-round.test.ts` case name drops "every notice badge" and its notice
  assertions. `tool-definitions.test.ts`, `mcp-wording.test.ts`, `ask-round-rules.test.ts`, `research-required.test.ts`,
  `finding-format.test.ts`, `question-format.test.ts`, `memory-review-format.test.ts`, `layout-preview.test.ts`,
  `confirm.test.ts`, `approved-actions.test.ts`, `images.test.ts`, `form-send-backs.test.ts`, `look-verdicts.test.ts`:
  drop `notices`/`notice_comments` from fixtures and expected payloads, and update expected text to the wording above.
- Golden: `forms-tools.golden.txt` is a vitest file snapshot written by `mcp-wording.test.ts` `publishes the round tools as
  today` (`toMatchFileSnapshot('./forms-tools.golden.txt')`). Regenerate it with
  `npm test -- src/plugins/forms/main/mcp-wording.test.ts -u` (`test` is `vitest run`), then read its diff: the only
  changes are the removed `notices` schema and the reworded descriptions above.

Dropped: the self-test check that a layout card mounting a box its kind lacks falls back to default
(`notice card has no notes box`): no remaining built-in kind lacks a notes box to exercise it; the throw stays in
`page/layout/card-kit.ts:476`.

Done when: `npm run typecheck`; `npm run lint`; `npm test -- src/plugins/forms src/shared/agent-forms src/contracts`;
these greps print nothing:
- `grep -rnE "notice_comments|NoticeBadge|NoticeResult|NoticeComment|ownNoticesOf|decidedNotices|toggleNotice|focusNoticeAt|noticeLine|'Decided'|Decided notice|Applied notice|override\??:|\.override\b" src/plugins/forms src/contracts/agent-forms.ts src/shared/agent-forms`
  (exclusions that stay: none expected. The word "override" still stands in comments about a reviewer's changed
  recommendations, such as `round.test.ts` near :3036 and the `overrides` helpers in `round.ts`; the pattern matches
  only an `override` field)
- `grep -rniE "notice" src/plugins/forms/main src/plugins/forms/contract.ts src/plugins/forms/item-kinds.ts src/plugins/forms/manifest.ts src/contracts/agent-forms.ts`
  (exclusion: none; chat `kind: 'notice'` lives outside these paths)
- `grep -n "'za'" src/plugins/keymap.ts` (checks 01's removal)
Live: the self-test and the reopened passed form run in task 11 (Final verification).

Commit: one commit for the group: "Forms main: drop the notice kind, settles leave the form silently, settle audit draws once per form".

## Premises

## Proof
