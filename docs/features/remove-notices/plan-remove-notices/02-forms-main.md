# 02 — Forms main side and contract drop the notice kind

Status: done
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
           `src/plugins/forms/page/round-draft.test.ts` · `src/plugins/forms/page/kinds/item-format.ts` ·
           `src/plugins/forms/page/layout/layout-resolver.ts`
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
- 01's page stopgaps go once `BuiltInItemKind` loses `'notice'`: `page/kinds/item-format.ts`'s
  `BuiltInCard = Exclude<BuiltInItemKind, 'notice'>` goes back to `BuiltInCard = BuiltInItemKind` (its form
  today, ~46; its users in `card-kit.ts` and `layout-cards.ts` stay as they are), and `page/layout/layout-resolver.ts` drops the `kind !== 'notice'` narrowing after
  `isBuiltInItemKind` (~183), which TypeScript would reject as a no-overlap comparison.
- `round.ts` `returnedRound`'s comment (~426, "The notices, the settled items and the probe draw stay with `whole`")
  drops "The notices,".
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
  `form-service`'s) for the saved args holding `notices` GIVEN above. Its other notice uses go too: the `Notice`
  import (~9) and `notice()` helper (~80); the `notices` / `notice_comments` parts of the fixtures at ~144, ~161, ~206,
  ~221, ~488-512, ~565, ~592, ~862, ~1036, ~1501, ~1771, ~1854, ~1983, ~2035, ~2122, ~2220-2224, ~2295, ~2328-2339,
  ~3026, ~3120-3122, ~3222, ~3282; and in the `a returned round` describe (~2756-2882) the notice parts go and the
  `override` at ~2852 becomes an old-saved-file row or goes with its notice.
  `round-type.test.ts`: the settle-audit table (~1375-1453) is rewritten to the once-per-form draw (no per-notice
  draws; a form with no settled items draws once); the `Notice 2:` error rows (~392-405) and the `notice_comments`
  fixtures go.
  `start.test.ts`: `notice_comments: []` in the `FormBody` at ~308, the `NOTICE_ARGS` / `NOTICES_ONLY_ARGS` constants
  (~1466-1475) with the cases that use them (a notices-only call now fails as an unknown field, covered by the GIVEN
  above), the notice use at ~2848, and the `a notice` row of the table at ~4881 go.
  `review.test.ts`: the `notices only` row (~979-981) goes. `probes.test.ts`: the `notice_comments: [null]` value
  (~495) goes. `kinds/question/question-format.test.ts`: its `noticeKind` import (~6) and `a notice` row (~566-570)
  go, since `notice-format.ts` is deleted. `mcp-wording.test.ts`: `SETTLED_ANSWER` (~761) drops `override:` and
  `results: { notice: [] … }` (~768) drops `notice`.
  Expectations built from the registered kinds change here, not in 13: `round.test.ts` `names every top-level field…`
  (~283) drops `'notices'`; `round-type.test.ts` drops `notices: []` from
  `payload_OutcomeOpen_ReturnsNoAnswersWhateverTheDraftHolds` (~358) and `notices: [DECIDED, DECIDED]` from
  `posts the settle-audit line on submit…` (~1612, which asserts the once-per-form draw: its `probedSession([0.5, 0.01], …)` script (~1611) becomes `[0.01]`,
  since the one draw must fall under the 0.05 rate); `mcp-wording.test.ts`
  `ERROR_ROWS`: the list-field row `notices: 'one item'` (~149-150) uses `findings` instead, and the rows at ~155-158,
  ~164-167 and ~176-178 drop the notice kind from their kind lists and the
  `notice-format.ts` rows (~215-239) go; `tool-definitions.test.ts` `askRoundDescription_NamesEachRegisteredKind`
  (~199) expects the kinds without "notice".
  `preview/layout-preview.test.ts`: its saved fixtures `FIRST_SAVED`, `SECOND_SAVED` and `NAMING_GONE` (~46-58)
  hold only notices, so each takes one question in their place (`UNPARSEABLE` ~54 keeps `notices: []`, which the
  unknown-field refusal keeps unparseable for `open_SavedArgsUnparseable_SkipsAndLogs` and
  `open_NoSavedArgsParse_AsksSampleAgain`), and the `Notice 1: layout 'gone'` expectation (~225) becomes the question's `Question 1: …` error.
- Golden: `forms-tools.golden.txt` is a vitest file snapshot written by `mcp-wording.test.ts` `publishes the round tools as
  today` (`toMatchFileSnapshot('./forms-tools.golden.txt')`). Regenerate it with
  `npm test -- src/plugins/forms/main/mcp-wording.test.ts -u` (`test` is `vitest run`), then read its diff: it changes only by the removed `notices` schema and the "A form needs at least one …"
  sentence, which `tool-definitions.ts` (~39, ~96) builds from the registered kinds' names and so loses "notice"
  (13 regenerates it again for its wording).

Done when: `npm run typecheck`; `npm run lint`; `npm test -- src/plugins/forms src/shared/agent-forms src/contracts`;
these greps print nothing (13's text files are checked by 13's own greps):
- `grep -rnE "NoticeBadge|NoticeResult|NoticeComment|noticeKind|ownNoticesOf|noticeCommentOf|settledPickText|decidedNotices|decidedNoticeCount|toggleNotice|focusNoticeAt|noticeLine|override\??:|\.override\b" src/plugins/forms src/contracts/agent-forms.ts src/shared/agent-forms`
  except the old-saved-file test rows (a saved `override`) and 01's three old-input rows in `page/` (the saved
  `noticeLine: 2` place in `form-state.test.ts`); the word "override" still stands in comments about a
  reviewer's changed recommendations, such as `round.test.ts` near :3036 and the `overrides` helpers in `round.ts`
- `grep -niE "notice" src/plugins/forms/page/kinds/item-format.ts src/plugins/forms/page/layout/layout-resolver.ts src/plugins/forms/contract.ts src/plugins/forms/item-kinds.ts src/plugins/forms/main/round.ts src/plugins/forms/main/round-type.ts src/plugins/forms/main/review.ts src/plugins/forms/main/review-tools.ts src/plugins/forms/main/probes.ts src/plugins/forms/main/preview/preview-round.ts src/contracts/agent-forms.ts`
- `grep -n "forms.toggleNotice" src/plugins/keymap.ts` (checks 01's removal; other plugins bind `za` too)
Live: none. The reopened passed form is pinned by the saved-file GIVEN's `round.test.ts` row; task 11 runs these unit
tests again after the gate.

Commit: one commit for the group: "Forms main: drop the notice kind, settles leave the form silently, settle audit draws once per form".

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| Every file in Files exists, the two notice-format files, `question-format.test.ts`, `item-format.ts` and `layout-resolver.ts` included | wigley-ai-gui@main | tree | holds | all paths present at 825e8f82d (the 36 checked at 7281de44d plus the two added); `git diff origin/main 825e8f82d -- src` is empty |
| Files plus 13's Files cover every main-side and contract file that mentions a notice | wigley-ai-gui@main | tree | holds | `git grep -li notice` over `src/plugins/forms/main`, `contract.ts`, `item-kinds.ts`, `manifest.ts`, `src/contracts`, `src/shared/agent-forms`: every hit is in 02's or 13's Files, except `src/contracts/agent.ts` 175 (chat `kind: 'notice'`, out of scope by plan.md § Out of scope) |
| 01 removes every page import of `Notice`, `NoticeComment`, `NoticeBadge`, `BUILT_IN_KIND_SPECS.notice` and the page's notice kind registration | plan | sibling | holds | `01-forms-page.md` Files and Done when; today's importers: `src/plugins/forms/page/kinds/notice/notice-card.ts` 1, 26, `src/plugins/forms/page/layout/layout-panes.ts` 40, `src/plugins/forms/page/test-rounds.ts` 6, `src/plugins/forms/page/form-state.test-support.ts` 6, `src/plugins/forms/page/forms-commands.test.ts` 19 |
| 01 leaves no page `Record` keyed by `BuiltInItemKind`/`BuiltInCard` holding `notice` | plan | sibling | holds | `01-forms-page.md` Produces (`BuiltInCard = Exclude<BuiltInItemKind, 'notice'>`) and Decisions 129–132 |
| 01's page stopgaps leave the page compiling once 02 narrows `BuiltInItemKind`, because 02 itself removes them | plan | sibling | holds | `01-forms-page.md` 59 (Produces: "02 narrows `BuiltInItemKind`, sets this alias back to `BuiltInItemKind` and removes the `kind !== 'notice'` narrowing in `layout-resolver.ts`") and 130–134; 02 now lists `src/plugins/forms/page/kinds/item-format.ts` and `src/plugins/forms/page/layout/layout-resolver.ts` in Files and both edits in Decisions |
| 01 removes `toggleNotice`/`toggleNoticeAt`/`focusNoticeAt`, their handlers, the two `CommandKey`s and the forms `za` binding | plan | sibling | holds | `01-forms-page.md` Produces and What goes; today at `src/plugins/forms/contract.ts` 196–208, `src/plugins/forms/manifest.ts` 35, 119, 125, `src/plugins/keymap.ts` 473 |
| 01 removes `RoundPlace.noticeLine`, `PageKind.railOrder`'s null case and the `registerKind` comment clauses | plan | sibling | holds | `01-forms-page.md` What goes § Contract; today at `src/plugins/forms/contract.ts` 840–841, 1101–1102, 1123–1130 |
| Page handlers are typed `PageStart<typeof formsManifest>['commands']` at `forms-commands.ts:120-122` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/forms-commands.ts` 120–122 |
| End grep 1 prints nothing after 01 and 02 except the old-saved `override` rows and 01's saved `noticeLine: 2` place row | plan | sibling | holds | today's grep-1 hits under `page/` (`boxes.test.ts` 58, `forms-view.test.ts` 456, `page/start.test.ts` 157, `layouts/layout.d.ts` 47–50, 128, 401, `form-state.ts` and others) are each removed by `01-forms-page.md` 186–202 and What goes; 01 Add row `placeRestored` with `noticeLine: 2` in `form-state.test.ts` (01 150, 209); of 01's three old-input rows only that one matches grep 1's pattern |
| The word "override" stands in comments near `round.test.ts` :3036 and in `round.ts`'s `overrides` helpers, unmatched by grep 1 | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.test.ts` 3036; `src/plugins/forms/main/round.ts` 1095–1146 (neither matches `override\??:` or `\.override\b`) |
| Done-when grep 3 (`forms.toggleNotice` in keymap) checks only 01's line | wigley-ai-gui@main | tree | holds | `src/plugins/keymap.ts` 473; the other `'za'` bindings at 393 and 1064 name other commands |
| `contract.ts` holds `NoticeBadge`, `Notice`, `NoticeComment`, `NoticeResult`, `FormBody.notice_comments`, `AnswersPayload.notices`, `AnswerResult.override`, `SettledItem.notice`, `BuiltInItemKind` with `'notice'` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/contract.ts` 19, 22, 121, 489, 508, 543, 554, 571, 354 |
| The comments to reword sit on `Round.items` (~304), `SettledItem`, `AnswerResult`, `MainItemKind.noun` and `FormsPageEvents` (~1043) | wigley-ai-gui@main | tree | holds | `src/plugins/forms/contract.ts` 302–304, 345–348, 540–541, 706–707, 1043 |
| `SettledItem` today is `{kind, index, item, entry, notice}`, so Produces is it minus `notice`; `AnswerResult` already has `settled_by?: 'reviewer'` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/contract.ts` 349–355, 542 |
| Produces' result shape matches plan.md § File Structure | plan | sibling | holds | `plan.md` File Structure, "Forms result shape" |
| `AgentFormSettle.reason` comment (~160) names the Decided notice; `requireReason` exists; `pass_round` requires a reason | wigley-ai-gui@main | tree | holds | `src/contracts/agent-forms.ts` 158–161; `src/plugins/forms/main/round.ts` 1206, 1248; `src/plugins/forms/main/review-tools.ts` 1111 |
| `reviewOf` (~479) saves the review's items | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review-tools.ts` 479–491 |
| `BUILT_IN_KINDS` is `[noticeKind, findingKind, memoryReviewKind, questionKind]`; `BUILT_IN_KIND_SPECS` has a `notice` entry | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/kinds/formats.ts` 9–14; `src/plugins/forms/item-kinds.ts` 8–15 |
| Payload keys run in reverse registration order, so they read `answers, memory_reviews, findings` once notice goes | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.ts` 284–289 |
| An unknown `ask_round` field is refused generically by `parseRound` (~166-173) | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.ts` 166–173 |
| Saved args go through `parseRound` and a refused one is reported once with "saved in a shape this app no longer accepts" | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round-type.ts` 106; `src/shared/agent-forms/form-service.ts` 439–475 (`reportedUnreadable`, 453–454) |
| `round.ts` holds `ownNoticesOf`, `noticeCommentOf`, `settledResult(kind, settled, comment)` adding `override`, `withSettledResults(…, body)`, `answersResult`'s notice branch, `savedBodyOf`'s notice branch, `shownBodyOf`'s override block, `settledRound` adding notices, `settledPickText` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.ts` 569, 575, 583–597, 602–622, 657–661, 769–772, 786, 836–848, 1279, 1341–1373 |
| `shownBodyOf` drops every saved entry carrying `settled_by`, so a reopened passed form leaves settled items out | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.ts` 826–834 |
| `settledRound` header comment at ~1304-1310 names Decided notices | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.ts` 1303–1312 |
| `returnedRound`'s comment (~426) reads "The notices, the settled items and the probe draw stay with `whole`" | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.ts` 423–428 |
| `fingerprint()` (~1421-1436) joins each kind with `fingerprintJoinsWhenEmpty`, and notice joins when empty, so dropping it changes every hash | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.ts` 1421–1436; `src/plugins/forms/item-kinds.ts` 13 |
| Pinned hashes sit in `round.test.ts` at ~1987, ~1998, ~2129, ~2139, ~2144, ~2164 | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.test.ts` 1987, 1998, 2129, 2139, 2144, 2164 |
| `round-type.ts` `settledForm` calls `settledRound` with `requireReason: false`; it imports `Notice` and `ownNoticesOf` and holds `decidedNoticeCount` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round-type.ts` 14, 47, 113–114, 514–520, 549 |
| `review.ts` `settledLinesOf` takes `body` and appends `; the user commented:`; the comments above it and `answersHandOffText` name notice comments | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review.ts` 347–377, 401–421 |
| `pass_round` success text and the comment at :882 name Decided notices; `countOf` is imported | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review-tools.ts` 52, 882, 1132–1136 |
| `drawSettleAuditLine` takes `decidedNotices`, has the five gates, draws once per notice; `SETTLE_AUDIT_LINE` is exported | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/probes.ts` 234–235, 250–288 |
| `userTextCount` counts form note, answer notes, finding notes and `notice_comments`; `isEngaged` comment names notice comments | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/probes.ts` 142–149, 173 |
| `probeSettleAuditRate` defaults to 0.05 with a Decided-notice description | wigley-ai-gui@main | tree | holds | `src/plugins/forms/manifest.ts` 242, 295–298 |
| 01 pins the `nextLine`/`prevLine`/`acceptRecommendation` labels | plan | sibling | holds | `01-forms-page.md` Pinned values |
| `PREVIEW_ROUND_ARGS` holds a `notices` list and a "three notices (one per badge)" header; `DEMO_ROUND_ARGS` spreads it with no notice of its own | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/preview/preview-round.ts` 4, 9, 13; `src/plugins/forms/main/demo-steps.ts` 8, 20–21 |
| `src/shared/agent-forms` reads no notice field; `form-store.test.ts` has the settle-audit cases | wigley-ai-gui@main | tree | holds | `git grep -i notice` there is empty; `src/shared/agent-forms/form-store.test.ts` 690, 834, 838, 843 |
| 13 owns `tool-definitions.ts`, `mcp-wording.ts`, the two format files, `ask-round-rules.ts`, `research-required.ts`, `selftest-script.ts`, the agent-facing wording, and `round.test.ts`'s `NEXT_ON_AUTO_ANSWERED` expectation (~2240-2251) | plan | sibling | holds | `13-forms-agent-text.md` Files 11–19 and Decisions 30–32; `src/plugins/forms/main/round.test.ts` 2240–2251 |
| `presented-round.test.ts:20`, `form-state.test-support.ts:100`, `round-draft.test.ts` ~534, ~403-408, ~616-621 hold `notice_comments`, and 01 leaves them for 02 | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/presented-round.test.ts` 20; `src/plugins/forms/page/form-state.test-support.ts` 100; `src/plugins/forms/page/round-draft.test.ts` 403–408, 534, 557, 616–622; `01-forms-page.md` "Stay until 02" |
| `round.test.ts` names and lines in Tests exist (331, `parseRound with notices`, 483, 739, `roundType.payload notices`, `counts the notices`, 2456, 2591, 2641, 2722, 3326, 3499, 3740–3848) | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.test.ts` 331, 427–478, 483, 739, 1674–1771, 2098, 2456, 2591, 2641, 2722, 3326/3349–3355, 3499, 3740–3850 |
| The named `round.test.ts` edits reach its notice content | wigley-ai-gui@main | tree | holds | every listed line exists (9, 80, 144, 161, 206, 221, 488–512, 565, 592, 862, 1036, 1501, 1771, 1854, 1983, 2035, 2122, 2220–2224, 2295, 2328–2339, 2756–2882 with 2852, 3026, 3120–3122, 3222, 3282), and `names every top-level field when args are not an object` is now named: `src/plugins/forms/main/round.test.ts` 278–286, its expected list at 283 holding `'notices'` |
| `round-type.test.ts` names `returns notices and their comments…` and `settledForm_ReviewItems_AppliesTheSettles` exist | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round-type.test.ts` 446, 1069 |
| The named `round-type.test.ts` edits reach its notice content | wigley-ai-gui@main | tree | holds | settle-audit table 1375–1453, `Notice 2:` rows 392–405, `notice_comments` at 134, 323, 344, 527, 784, 804, and now `notices: []` at `src/plugins/forms/main/round-type.test.ts` 358 (in `payload_OutcomeOpen_ReturnsNoAnswersWhateverTheDraftHolds`) and `notices: [DECIDED, DECIDED]` at 1612; the 1612 case's random script is a separate row below |
| `start.test.ts` case `passRound_Settle_ShowsANoticeAndReturnsTheSettledAnswer`, the `contributes the form tools…` case and tables at :2062, :2744, :3047, :4362 exist | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/start.test.ts` 416, 2062, 2463, 2744, 3047, 4362 |
| The named `start.test.ts` edits reach its notice content | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/start.test.ts` 308, 1466–1475 (users 3166 and the tables), 2848, 4881 (row 4902–4903) now named; 2257–2278 sit in the :2062 table, 2761–2809 in :2744, 3095–3108 and 3166 in :3047, 4373–4404 in :4362; 434 (offline answer text) is 13's |
| `review.test.ts` notice rows sit at ~182, ~194, ~227-257, ~555-583, ~657, ~695-720, `SETTLE_NOTICES` ~820/~863/~888, `notice_comments` ~825/~868, and the `notices only` row ~979-981 | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/review.test.ts` 182, 194, 227–257, 557–583, 657, 695–720, 723, 820, 825, 863, 868, 888, 979–981; no other notice line in the file |
| `probes.test.ts` has the notice-comment engaged row (:414), the `notice_comments: [null]` value (~495) and the `drawSettleAuditLine` table (:752) with gate rows off, not engaged, headless, due, cap | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/probes.test.ts` 410–414, 495, 752–841 (rows at 763, 769, 781, 787, 794; `decidedNotices` 756, 813, 834); no other notice line |
| `registry.test.ts`, `demo-steps.test.ts`, `preview-round.test.ts` cases as quoted | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/kinds/registry.test.ts` 90–99; `src/plugins/forms/main/demo-steps.test.ts` 144, 153; `src/plugins/forms/main/preview/preview-round.test.ts` 12 |
| `images.test.ts` imports `noticeKind` and uses it at ~187 | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/images.test.ts` 6, 187 |
| `question-format.test.ts` imports `noticeKind` (~6) and has the `a notice` row (~566-570) | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/kinds/question/question-format.test.ts` 6, 567–568; with `images.test.ts` these are the only `noticeKind` importers outside `notice-format*` and `formats.ts` |
| `mcp-wording.test.ts` `SETTLED_ANSWER` (~761) holds `override:` and `results: { notice: [] … }` sits at ~766 | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.test.ts` 761, 768 |
| Every test expectation built from the registered kinds is now named as 02's edit | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.test.ts` `ERROR_ROWS` 149–150, 155–158, 164–167, 176–178 and the `notice-format.ts` rows 215–239 (`withNotice`/`notice` helpers at 51, 107); `src/plugins/forms/main/tool-definitions.test.ts` 199–201 (`'notice, finding, memory review, question or poll'`). Note: 149–150 is not a kind list but the list-field row `args: { heading: 'H', notices: 'one item' }`, which after 02 hits the unknown-field error, so it takes another list field such as `findings` |
| `layout-preview.test.ts` `FIRST_SAVED`, `SECOND_SAVED` and `NAMING_GONE` take one question each and `UNPARSEABLE` keeps `notices: []` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/preview/layout-preview.test.ts` 46–53 and 55–58: `FIRST_SAVED`, `SECOND_SAVED` and `NAMING_GONE` hold only notices and need a question each, which holds. But 54, `UNPARSEABLE = { heading: 'Broken', notices: [] }`, is in the range and must stay unparseable for `open_SavedArgsUnparseable_SkipsAndLogs` (202–212, expects `SECOND_SAVED` opened and one skip log) and `open_NoSavedArgsParse_AsksSampleAgain` (230); given a question it parses and both fail. It stays unparseable with `notices: []` kept (unknown field at 02) or dropped (no items), so it takes no question |
| The golden is written by `publishes the round tools as today` via `toMatchFileSnapshot('./forms-tools.golden.txt')`; `test` is `vitest run` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.test.ts` 1226–1233; `package.json` 23 |
| At 02 the golden changes only by the removed `notices` schema and the kind-built "A form needs at least one …" sentence | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/forms-tools.golden.txt` notice hits: 32–66 (the `notices` schema) and line 4's sentence from `src/plugins/forms/main/tool-definitions.ts` 39, 96; the other hits (4's "Pass 'notices'…", 182, 419, 469, 602) are static strings at `tool-definitions.ts` 83–111, 181, 393, unchanged until 13 |
| End grep 2's file list holds no notice text beyond the edits Decisions names | wigley-ai-gui@main | tree | holds | every hit of grep 2 at 7281de44d is a deleted type or function, a comment on a function Decisions rewrites (`round.ts` 567–582, 629, 748, 810), a Decision's named comment (`round.ts` 426, 1304–1307; `contract.ts` 304, 347–348, 541, 706–707, 1043; `review.ts` 349, 403; `review-tools.ts` 882; `probes.ts` 173, 250–255; `preview-round.ts` 4; `src/contracts/agent-forms.ts` 160), or 01's (`contract.ts` 196–208, 840, 1101–1102, 1123, 1130) |
| An old saved `notice_comments` body is ignored in results, since results are built per registered kind | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.ts` 651–666 (`answersResult` loops `kinds`) |
| `npm run typecheck` and `npm run lint` exist | wigley-ai-gui@main | tree | holds | `package.json` 17, 22 |
| Task 11 runs these unit tests again after the gate (Live line) | plan | sibling | holds | `11-final-verification.md` step 2 runs `round.test.ts`, `start.test.ts` and `mcp-wording.test.ts`, which hold the reopened-form row and the settle case |
| `item-format.ts` and `layout-resolver.ts` exist and are in 02's Files | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/kinds/item-format.ts`, `src/plugins/forms/page/layout/layout-resolver.ts` present at 825e8f82d; `git diff origin/main 825e8f82d -- src` is empty |
| `BuiltInCard = BuiltInItemKind` is the alias's form today (~46), used in `card-kit.ts` and `layout-cards.ts` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/kinds/item-format.ts` 46, 51, 54; `src/plugins/forms/page/layout/card-kit.ts` 70, 166, 294; `src/plugins/forms/page/layout/layout-cards.ts` 26, 243–249 |
| `layout-resolver.ts` looks up `cards?.[kind]` after `isBuiltInItemKind` (~183), so 01's `kind !== 'notice'` there becomes a no-overlap comparison once `BuiltInItemKind` drops `'notice'` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/layout/layout-resolver.ts` 183; `isBuiltInItemKind(kind): kind is BuiltInItemKind` at `src/plugins/forms/item-kinds.ts` 34; `BuiltInItemKind` at `src/plugins/forms/contract.ts` 22 |
| 01 leaves exactly one notice line in each of `item-format.ts` (the `Exclude` alias) and `layout-resolver.ts` (the narrowing) | plan | sibling | holds | `01-forms-page.md` Done when 228–232 (`git grep -n -i notice` over `page/` prints only those two in these files); What goes 100–102 removes the `notices` pane pick, `noticeCards` and the null-rail-order collection, and Round model 76 removes `isNoticesStop` (today's other hits: `src/plugins/forms/page/layout/layout-resolver.ts` 12, 28, 63–68, 79, 95, 209, 219, 232–235, 258, 266, 272–285); `item-format.ts` has no notice text today |
| The widened end grep 2 prints nothing over `item-format.ts` and `layout-resolver.ts` once 02's two stated edits sit on top of 01's | plan | sibling | holds | 02 Decisions 102–105 remove exactly the two lines 01's Done when leaves (row above); the alias goes back to `BuiltInItemKind` and the narrowing is deleted, leaving no "notice" text in either file |
| `posts the settle-audit line on submit…` (~1612) asserts the once-per-form draw once its notices go and its script becomes `[0.01]` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round-type.test.ts` 1611: the case scripts `probedSession([0.5, 0.01], …)` and expects `SETTLE_AUDIT_LINE` (1623). Today the two Decided notices draw 0.5 then 0.01; under the once-per-form draw (`src/plugins/forms/main/probes.ts` 281–285 rewritten) the one draw takes 0.5, which is above `probeSettleAuditRate` 0.05 (`round-type.test.ts` 850), so no line posts and the case fails. `NAMING_ARGS` (75–79, one plain question) draws nothing at open (openFields row with `random: []`, 1100–1107). The script must also become e.g. `[0.01]`, which the task does not say |
| The layout-preview missing-layout expectation (~225) becomes a `Question 1: layout 'gone'…` error | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/preview/layout-preview.test.ts` 223–225; `requireKnownLayouts` prefixes each item's error by kind and number (`src/plugins/forms/main/round.ts` 264–270); questions take `layout` (`src/plugins/forms/main/kinds/question/question-format.ts` 65, 474); same text pinned at `src/plugins/forms/main/mcp-wording.test.ts` 535 |
| `mcp-wording.test.ts` `SETTLED_ANSWER` `results: { notice: [] … }` sits at ~768 (corrected from ~766) | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.test.ts` 761, 768 |

## Proof

Commit a90cd8878 269468a75 · proof: diff read: Done-when greps hold; wave 2 compile passed: typecheck, oxlint, oxfmt (after 269468a75), forms vitest 1719 passed; fingerprint hashes and tools golden regenerated · concerns: settleEntryOf's 'give the user one plain sentence' refusal text is stale now the user never sees the reason; preview-round lost its only :::tree and :::changes samples; probes isEngaged lost its two-file sum row; summarise's empty-count noun and several refusals (takes no settle/callout/answer) are reachable only through a non-answerable plugin kind; SETTLED_NEXT still names override (13)
