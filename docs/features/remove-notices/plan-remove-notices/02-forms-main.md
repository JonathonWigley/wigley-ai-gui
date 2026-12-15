# 02 — Forms main side and contract drop the notice kind

Status: not started
Type: Task
Rung: deep · changes the saved form file and the result every agent and the ai repo's readers parse (save/data format), and rewrites the reviewer-settle index logic in `round.ts`. Sized at about 55k tokens of source; the large test files (`round.test.ts`, `start.test.ts`, `review.test.ts`) are edited at the named lines, not read whole. The agent-facing text and the self-test are 13's.
Wave: 2 · Depends on: 01 (01 stops the page reading the notice types and commands this task deletes)
Plan: [plan.md](plan.md)

Paths are relative to the `wigley-ai-gui` repo root.

Files:     delete `src/plugins/forms/main/kinds/notice/notice-format.ts` · delete `src/plugins/forms/main/kinds/notice/notice-format.test.ts`
           modify `src/plugins/forms/contract.ts` · `src/plugins/forms/item-kinds.ts` · `src/plugins/forms/manifest.ts` ·
           `src/plugins/forms/main/kinds/formats.ts` · `src/plugins/forms/main/kinds/question/question-format.ts` ·
           `src/plugins/forms/main/round.ts` · `src/plugins/forms/main/round-type.ts` ·
           `src/plugins/forms/main/review.ts` · `src/plugins/forms/main/review-tools.ts` · `src/plugins/forms/main/probes.ts` ·
           `src/plugins/forms/main/preview/preview-round.ts` · `src/contracts/agent-forms.ts` ·
           `src/plugins/forms/page/presented-round.test.ts` · `src/plugins/forms/page/form-state.test-support.ts` ·
           `src/plugins/forms/page/round-draft.test.ts`
           test `src/plugins/forms/main/forms-tools.golden.txt` (regenerated) · `src/plugins/forms/main/round.test.ts` ·
           `src/plugins/forms/main/round-type.test.ts` · `src/plugins/forms/main/start.test.ts` · `src/plugins/forms/main/review.test.ts` ·
           `src/plugins/forms/main/probes.test.ts` · `src/plugins/forms/main/mcp-wording.test.ts` · `src/plugins/forms/main/tool-definitions.test.ts` ·
           `src/plugins/forms/main/ask-round-rules.test.ts` · `src/plugins/forms/main/research-required.test.ts` ·
           `src/plugins/forms/main/confirm.test.ts` · `src/plugins/forms/main/approved-actions.test.ts` · `src/plugins/forms/main/demo-steps.test.ts` ·
           `src/plugins/forms/main/images.test.ts` ·
           `src/plugins/forms/main/kinds/registry.test.ts` · `src/plugins/forms/main/kinds/finding/finding-format.test.ts` ·
           `src/plugins/forms/main/kinds/question/question-format.test.ts` ·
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
  field is ignored (dropped from every result); nothing is migrated. Saved `args` stay strict: `parseRound` (~166-173)
  refuses unknown fields for a live call and a saved record alike, so a form saved open or unreturned whose args hold
  `notices` reads as unreadable once, with the existing "saved in a shape this app no longer accepts" text (no second
  parse mode; local tools, no backwards compatibility).
- Fingerprint: `fingerprint()` (`round.ts` ~1421-1436) joins each kind with `fingerprintJoinsWhenEmpty`, so dropping
  the notice kind changes every round's hash. Accepted: a draft or open form saved before the change no longer matches
  a re-send once. The pinned hashes in `round.test.ts` (~1987, ~1998, ~2129, ~2139, ~2144, ~2164) are recomputed, and
  the golden test's "breaks when… saved files would stop matching" note is the break being accepted.
- `settledRound` (`round.ts`): `settledPickText` goes with the notice it built; the header comment (~1304-1310, "one
  Decided notice per settle… Each notice shows the settle's reason") says settles leave the form and are recorded in
  `settled`. The comment clauses naming notices at `contract.ts` ~304 and ~1043 are reworded to drop them.
- Any file of 13's (`tool-definitions.ts`, `mcp-wording.ts`, the two format files, `ask-round-rules.ts`,
  `research-required.ts`, `selftest-script.ts`) that stops typechecking or whose tests fail on a fixture holding
  `notices` gets only the minimal fix here (drop the fixture's notices); every wording change is 13's.
- `presented-round.test.ts:20`, `form-state.test-support.ts:100` and `page/round-draft.test.ts` (~534 and the
  `buildBody` comparisons ~403-408, ~616-621) drop `notice_comments` from their `FormBody`.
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
  default `0.05` unchanged. The labels of `nextLine`, `prevLine` and `acceptRecommendation` are 01's, already pinned there.
- Agent-facing text (tool descriptions, next texts, the offline answer) and the self-test script are 13's.
- `preview/preview-round.ts`: `PREVIEW_ROUND_ARGS` loses its `notices` list (the preview form keeps every other card);
  its header comment drops "three notices (one per badge)". `DEMO_ROUND_ARGS` (`main/demo-steps.ts`) is built from it
  and needs no edit of its own.
- `src/shared/agent-forms/**` (form-store, form-service) reads no notice field: `grep -rniE 'notice' src/shared/agent-forms`
  returns nothing at plan time; `form-store.test.ts`'s `settle_audit_due`/`settle_audit_posted` cases stay. Not in Files.

GIVEN an ask_round call with a `notices` list WHEN main parses it THEN it is refused as an unknown field
GIVEN a submitted form WHEN its result is built THEN the payload's keys are `answers, memory_reviews, findings` with no `notices`
GIVEN a saved record whose args hold `notices` WHEN the form service reads it THEN it is reported unreadable with the existing text, and no exception escapes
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
  `review.test.ts`: the `handOffText` notice rows (~182, ~194, ~227-257, ~555-583, `- notice 1: "Renamed" (Decided)`)
  go; the settle fixtures (~695-720) drop their `notice:` fields; `SETTLE_NOTICES` (~820, ~863, ~888) and every
  `notice_comments` (~657, ~825, ~868) go; rows whose only point was `; the user commented:` are deleted.
  `probes.test.ts` `drawSettleAuditLine` table (:752): no `decidedNotices` field; rows for "draws once and posts below
  the rate", "draws once and posts nothing at or above the rate" (assert the `random` call count is 1), and the existing
  gate rows (off, headless, not engaged, due, cap) assert `random` is never called.
  `registry.test.ts` `lists the kinds in registration order` → finding, memory review, question.
  `demo-steps.test.ts` `DEMO_ROUND_ARGS keeps 3 findings, 1 memory review, 6 questions and notices` → `…and 6 questions`,
  the `notices` assertion deleted. `preview-round.test.ts` case name drops "every notice badge" and its notice
  assertions. `tool-definitions.test.ts`, `mcp-wording.test.ts`, `ask-round-rules.test.ts`, `research-required.test.ts`,
  `finding-format.test.ts`, `question-format.test.ts`, `layout-preview.test.ts`, `confirm.test.ts`,
  `approved-actions.test.ts`, `images.test.ts` (its `noticeKind` import and row ~187 go): drop
  `notices`/`notice_comments` from fixtures and expected payloads; expected agent-facing text is 13's.
  `round.test.ts`: recompute the pinned fingerprint hashes (Decisions) and add a row in the saved-record table (or
  `form-service`'s) for the saved args holding `notices` GIVEN above.
- Golden: `forms-tools.golden.txt` is a vitest file snapshot written by `mcp-wording.test.ts` `publishes the round tools as
  today` (`toMatchFileSnapshot('./forms-tools.golden.txt')`). Regenerate it with
  `npm test -- src/plugins/forms/main/mcp-wording.test.ts -u` (`test` is `vitest run`), then read its diff: the only
  change is the removed `notices` schema (13 regenerates it again for its wording).

Done when: `npm run typecheck`; `npm run lint`; `npm test -- src/plugins/forms src/shared/agent-forms src/contracts`;
these greps print nothing (13's text files are checked by 13's own greps):
- `grep -rnE "NoticeBadge|NoticeResult|NoticeComment|noticeKind|ownNoticesOf|noticeCommentOf|settledPickText|decidedNotices|decidedNoticeCount|toggleNotice|focusNoticeAt|noticeLine|override\??:|\.override\b" src/plugins/forms src/contracts/agent-forms.ts src/shared/agent-forms`
  except the old-saved-file test rows (a saved `override`); the word "override" still stands in comments about a
  reviewer's changed recommendations, such as `round.test.ts` near :3036 and the `overrides` helpers in `round.ts`
- `grep -niE "notice" src/plugins/forms/contract.ts src/plugins/forms/item-kinds.ts src/plugins/forms/main/round.ts src/plugins/forms/main/round-type.ts src/plugins/forms/main/review.ts src/plugins/forms/main/review-tools.ts src/plugins/forms/main/probes.ts src/plugins/forms/main/preview/preview-round.ts src/contracts/agent-forms.ts`
- `grep -n "forms.toggleNotice" src/plugins/keymap.ts` (checks 01's removal; other plugins bind `za` too)
Live: the reopened passed form runs in task 11 (Final verification).

Commit: one commit for the group: "Forms main: drop the notice kind, settles leave the form silently, settle audit draws once per form".

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| Every file in Files exists, the two notice-format files included | wigley-ai-gui@main | tree | holds | all 42 paths present at 343c78b89 |
| Files covers every main-side file holding a notice mention | wigley-ai-gui@main | tree | holds | `git grep -ci notice` over `src/plugins/forms/main`, `contract.ts`, `item-kinds.ts`, `manifest.ts`, `src/contracts/agent-forms.ts`: all 39 matching files are in Files |
| 01 leaves nothing with `notice_comments` in the page for 02 (Consumes "each gone from the page"; end grep 1 over `src/plugins/forms` prints nothing) | plan | sibling | false | `01-forms-page.md` "Stay until 02": `src/plugins/forms/page/presented-round.test.ts` 20 and `src/plugins/forms/page/form-state.test-support.ts` 100 (`notice_comments: []`) are left for 02, but 02's Files name neither; they also break typecheck once `FormBody.notice_comments` goes |
| 01 removes every page import of `Notice`, `NoticeComment`, `NoticeBadge`, `BUILT_IN_KIND_SPECS.notice` | plan | sibling | holds | the only page importer is `src/plugins/forms/page/kinds/notice/notice-card.ts` 1, 26, which `01-forms-page.md` Files deletes; nothing outside forms imports these types |
| 01 removes `toggleNotice`/`toggleNoticeAt`/`focusNoticeAt`, their handlers, the two `CommandKey`s and the forms `za` binding | plan | sibling | holds | `01-forms-page.md` Produces and § Keymap; `src/plugins/forms/contract.ts` 198–208, `src/plugins/forms/manifest.ts` 35, 119, 125, `src/plugins/keymap.ts` 473 |
| 01 removes `RoundPlace.noticeLine`, `PageKind.railOrder`'s null case and the `registerKind` comment clauses | plan | sibling | holds | `01-forms-page.md` Produces and § Contract; `src/plugins/forms/contract.ts` 840, 1101–1102, 1130 |
| Page handlers are typed `PageStart<typeof formsManifest>['commands']` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/forms-commands.ts` 120–122 |
| Done-when `grep -n "'za'" src/plugins/keymap.ts` prints nothing after 01 | wigley-ai-gui@main | tree | false | `src/plugins/keymap.ts` 393 (`sessions.listFold`) and 1064 (`labels.toggleJudgeText`) also bind `'za'` and stay; only 473 (`forms.toggleNotice`) goes. The grep needs `forms.toggleNotice` or `'za'.*forms` |
| `contract.ts` holds `NoticeBadge`, `Notice`, `NoticeComment`, `NoticeResult`, `FormBody.notice_comments`, `AnswersPayload.notices`, `AnswerResult.override`, `SettledItem.notice`, `BuiltInItemKind` with `'notice'` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/contract.ts` 19, 22, 121, 354, 489, 508, 543, 554, 571 |
| The comments to reword are on `Round.items`, `SettledItem`, `AnswerResult`, `MainItemKind.noun` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/contract.ts` 302–304, 344–348, 540–541, 706–707 |
| Those four (plus 01's) are every notice comment in `contract.ts` | wigley-ai-gui@main | tree | false | `src/plugins/forms/contract.ts` 1043 (`FormsPageEvents`: "never for a notice comment") is named by neither 01 nor 02; 02's end grep 2 will print it |
| `AgentFormSettle.reason` comment names the Decided notice; `requireReason` exists and `pass_round` requires a reason | wigley-ai-gui@main | tree | holds | `src/contracts/agent-forms.ts` 158–160; `src/plugins/forms/main/round.ts` 1206, 1248; `src/plugins/forms/main/review-tools.ts` 1111 |
| `reviewOf` saves the review's items | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review-tools.ts` 479–491 |
| `BUILT_IN_KINDS` is notice, finding, memory review, question, so the result keys read `answers, memory_reviews, findings` once notice goes | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/kinds/formats.ts` 9–14; `src/plugins/forms/main/mcp-wording.ts` 288–289 (reverse registration order) |
| `BUILT_IN_KIND_SPECS` has a `notice` entry | wigley-ai-gui@main | tree | holds | `src/plugins/forms/item-kinds.ts` 8–12 |
| An unknown `ask_round` field is refused generically | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.ts` 170 |
| `round.ts` holds `ownNoticesOf`, `noticeCommentOf`, `settledResult(kind, settled, comment)` adding `override`, `withSettledResults(…, body)`, `answersResult`'s notice branch, `savedBodyOf`'s notice branch, `shownBodyOf`'s override block, `settledRound` adding notices | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.ts` 569, 575, 583–597, 602–622, 657–661, 769–772, 786, 836–848, 1313–1373 |
| The `overrides` helpers stay in `round.ts`; `round.test.ts` near 3036 is a reviewer-override comment | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.ts` 1095–1146; `src/plugins/forms/main/round.test.ts` 3037 |
| `round-type.ts` `settledForm` calls `settledRound` with `requireReason: false`; it imports `Notice` and `ownNoticesOf` and holds `decidedNoticeCount` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round-type.ts` 14, 47, 113–114, 516–519, 549 |
| `review.ts` `settledLinesOf` takes `body` and appends `; the user commented:` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review.ts` 351–375, 406, 417 |
| `pass_round` success text names Decided notices; comment at 882 does too | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review-tools.ts` 882, 1132–1136 |
| `drawSettleAuditLine` takes `decidedNotices`, has the five gates and draws once per notice; `SETTLE_AUDIT_LINE` exported | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/probes.ts` 234–235, 258–286 |
| `userTextCount` counts the form note, answer notes, finding notes and `notice_comments`; `isEngaged` comment names notice comments | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/probes.ts` 142–149, 173 |
| `probeSettleAuditRate` default 0.05 with a Decided-notice description; `nextLine`/`prevLine`/`acceptRecommendation` labels name the notice line | wigley-ai-gui@main | tree | holds | `src/plugins/forms/manifest.ts` 26, 31, 62, 242, 298 |
| `NEXT_ON_AUTO_ANSWERED`, `NEXT_ON_FORM_REWORK`, `SETTLED_NEXT` hold the clauses to replace; `AUTO_ANSWER_GATE_CLAUSE` exists | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.ts` 41–45, 59–64, 71–76, 289 |
| `tool-definitions.ts` holds the notices passage, layout sentence, Don't-ask sentence, pass_round settle text ("a plain reason for the user"), `reason` description and `ASK_ROUND_OFFLINE` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/tool-definitions.ts` 83–95, 109–111, 179–182, 393, 615 |
| `QUESTIONS_DESCRIPTION`, `SETTLE_AUDIT_DESCRIPTION`, finding text at 129, `KEPT_IN_FORM_DESCRIPTION`, ask-round-rules 180, research-required 96 name notices | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/kinds/question/question-format.ts` 75, 142; `src/plugins/forms/main/kinds/finding/finding-format.ts` 129, 212; `src/plugins/forms/main/ask-round-rules.ts` 180; `src/plugins/forms/main/research-required.ts` 96 |
| `PREVIEW_ROUND_ARGS` holds a `notices` list and a "three notices (one per badge)" header; `DEMO_ROUND_ARGS` spreads it | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/preview/preview-round.ts` 4, 13–30; `src/plugins/forms/main/demo-steps.ts` 8, 20–21 |
| Self-test fixture rounds carry `notices`; `unknownLayoutRound` holds only a notice; the fixture form holds a finding for the user layout's finding card | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 1114–1130, 1216, 1245, 1274, 1306–1318 |
| `SELFTEST_LAYOUT` has a notice card and its "no notes box" step; `SELFTEST_USER_LAYOUT` defines only a notice card throwing `selftest user throw` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 93–124, 143–155, 949–951, 963–966 |
| The named self-test steps exist: `preview-notices`, `preview-notice`, round-layout `j`/`Enter`/`k, 1`, `NOTICE_COMMENT_STEPS` and its entry, the "notice comments group starts" `j`, `payload.notices` checks, `.notice-line-title` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 252, 259, 912–928, 993–995, 999, 1109, 1446–1451, 1697–1699 |
| The listed self-test edits reach every notice text in `selftest-script.ts` | wigley-ai-gui@main | tree | false | not named: `src/plugins/forms/main/selftest-script.ts` 1618 (preview group `why`: "its notices page, the last stop, opens a line with Enter") and 1041 (`REVIEW_STEPS` Ctrl+k `why`: "the notice comments group left the main column at the top"); end grep 2 prints both, and 1041 states a scroll state the deleted group set up |
| The layout box throw stays at `card-kit.ts` 476 | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/layout/card-kit.ts` 476 |
| `src/shared/agent-forms` reads no notice field; `form-store.test.ts` has settle-audit cases | wigley-ai-gui@main | tree | holds | `git grep -i notice` there is empty; `src/shared/agent-forms/form-store.test.ts` holds `settle_audit_due`/`settle_audit_posted` |
| `round.test.ts` names and lines (331, `parseRound with notices`, 483, 739, `roundType.payload notices`, `counts the notices`, 2456, 2591, 2641, 2722, 3326, 3499, 3740–3848) | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.test.ts` 331, 427–472, 483, 739, 1674–1754, 2098, 2457, 2591, 2642, 2722, 3327, 3500, 3743–3848 |
| `round-type.test.ts` cases named exist | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round-type.test.ts` 446, 1069 |
| `start.test.ts` cases and tables named exist | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/start.test.ts` 416, 2063, 2463, 2745, 3048, 4363 |
| `review.test.ts` hand-off tables are at 206, 597, 736 and dropping `; the user commented:` rows and `notice_comments` clears its notices | wigley-ai-gui@main | tree | false | `src/plugins/forms/main/review.test.ts` 597 is `describe('ownerTitle')`; `notice_comments` sits at 657, 825, 868; unnamed notice content also sits in `handOffText` (182, 194, 227–257, 555–583: `- notice 1: "Renamed" (Decided)` rows) and the settle fixtures (695–720, `notice:` fields, `SETTLE_NOTICES` at 820, 863, 888) |
| `probes.test.ts` has the notice-comment engaged row and the `drawSettleAuditLine` table with `decidedNotices` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/probes.test.ts` 414, 752–835 |
| `registry.test.ts` `lists the kinds in registration order` lists notice first | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/kinds/registry.test.ts` 90–98 |
| `demo-steps.test.ts` and `preview-round.test.ts` case names as quoted | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/demo-steps.test.ts` 144; `src/plugins/forms/main/preview/preview-round.test.ts` 12 |
| `memory-review-format.test.ts`, `look-verdicts.test.ts`, `form-send-backs.test.ts` hold `notices`/`notice_comments` in fixtures | wigley-ai-gui@main | tree | false | none holds a notice field; their only matches are `overrides` helper params (`src/plugins/forms/main/kinds/memory-review/memory-review-format.test.ts` 82, `src/plugins/forms/main/look-verdicts.test.ts` 12, `src/plugins/forms/main/form-send-backs.test.ts` 9): no edit needed |
| The golden is written by `publishes the round tools as today` via `toMatchFileSnapshot`, covering ask_round and the review tools; `test` is `vitest run` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.test.ts` 1226–1233; `package.json` 23 |
| `npm run typecheck` and `npm run lint` exist | wigley-ai-gui@main | tree | holds | `package.json` 17, 22 |
| End grep 1's `override\??:` and `\.override\b` match only the notice `override` field, never `overrides` | wigley-ai-gui@main | tree | holds | today's matches: `src/plugins/forms/contract.ts` 543, `src/plugins/forms/main/round.ts` 595, `src/plugins/forms/main/round.test.ts` 2505, 2621, 2750, 2852, `src/plugins/forms/main/mcp-wording.test.ts` 761 |
| No app code outside forms uses the deleted contract types | wigley-ai-gui@main | tree | holds | `git grep` for the types, `notice_comments` and `.override` outside `src/plugins/forms` finds only `agent-plugin/scripts/look-critic/tests/test_record.py` 29 (a Python fixture, 06's area) |

## Proof
