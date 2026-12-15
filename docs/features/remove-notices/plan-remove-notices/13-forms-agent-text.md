# 13 — Forms agent-facing text and self-test drop the notice

Status: done
Type: Task
Rung: standard · string rewrites pinned verbatim below and self-test step deletions, following the clauses beside them in `src/plugins/forms/main/tool-definitions.ts`; no logic changes
Wave: 3 · Depends on: 02 (02 removes the notice kind and its types; this task rewords the text that describes it and re-pins the self-test)
Plan: [plan.md](plan.md)

Paths are relative to the `wigley-ai-gui` repo root.

Files:     modify `src/plugins/forms/main/tool-definitions.ts` · `src/plugins/forms/main/mcp-wording.ts` ·
           `src/plugins/forms/main/kinds/question/question-format.ts` · `src/plugins/forms/main/kinds/finding/finding-format.ts` ·
           `src/plugins/forms/main/ask-round-rules.ts` · `src/plugins/forms/main/research-required.ts` ·
           `src/plugins/forms/main/selftest-script.ts`
           test `src/plugins/forms/main/forms-tools.golden.txt` (regenerated) · `src/plugins/forms/main/tool-definitions.test.ts` ·
           `src/plugins/forms/main/mcp-wording.test.ts` · `src/plugins/forms/main/ask-round-rules.test.ts` ·
           `src/plugins/forms/main/research-required.test.ts` · `src/plugins/forms/main/kinds/question/question-format.test.ts` ·
           `src/plugins/forms/main/kinds/finding/finding-format.test.ts` · `src/plugins/forms/main/start.test.ts` ·
           `src/plugins/forms/main/round.test.ts` (the `NEXT_ON_AUTO_ANSWERED` expectation ~2240-2251 only)
Trees:     wigley-ai-gui@main
Consumes:  from 02, the main side with no notice kind: no `Notice*` types, `BUILT_IN_KINDS` of finding, memory review and
           question, `AnswerResult` with no `override`, every test fixture already free of `notices`/`notice_comments`.
Produces:  `ASK_ROUND_OFFLINE` in `src/plugins/forms/main/tool-definitions.ts` with the text pinned below (plan.md § File
           Structure, quoted by 08)

Decisions: (plan.md § Decisions and § Design Overview)
- Agent-facing text, each a replacement of the clause that names a notice:
  - `tool-definitions.ts` `ASK_ROUND_OFFLINE`, pinned verbatim (plan.md § File Structure):
    `The app is closed, so no form was shown. Take each item's recommended pick.`
  - `mcp-wording.ts` `NEXT_ON_AUTO_ANSWERED`: the auto-picked answers are shown nowhere, so the text ends
    `…answered every item with its recommendation. Build no more forms. ${AUTO_ANSWER_GATE_CLAUSE}` (the
    "list every pick as a Decided notice in your reply" clause goes). `round.test.ts` ~2240-2251 asserts this text
    verbatim and takes the new wording.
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
- `selftest-script.ts` (the live self-test; it runs in task 11). 02 may already have dropped `notices` from its fixture
  rounds to keep typecheck green; whatever is left of the list below is this task's:
  - fixture rounds `fixtureRound`, `secondRound`, `presentingRound`, `layoutsRound`: drop `notices`;
    `unknownLayoutRound` replaces its notice with one question `{ title: 'Never shows', summary, context, choices,
    recommend, rationale }` written like `secondRound`'s questions, since a form needs an item.
  - `SELFTEST_LAYOUT` drops its `notice` card and the comment clause about it; the step expecting
    `'[forms] layout selftest notice card failed: notice card has no notes box'` is deleted (listed under Dropped).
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
  - step descriptions that still name notices are reworded to the state they now check: the Ctrl+k step at ~1041 ("the
    notice comments group left the main column") and ~1618 ("its notices page, the last stop, opens a line with Enter").
  - key expectations naming `forms.nextLine`/`forms.prevLine`/`forms.acceptRecommendation` follow 01's manifest
    command names unchanged.

GIVEN the app closed WHEN `ask_round` is called THEN its answer is the pinned `ASK_ROUND_OFFLINE` text
GIVEN a form every item of which was auto-answered WHEN the result's next text is built THEN it names no Decided notice
GIVEN the ask_round tool description WHEN read THEN it names no `notices` field and no notice

Tests:
- `tool-definitions.test.ts`, `mcp-wording.test.ts`, `ask-round-rules.test.ts`, `research-required.test.ts`,
  `question-format.test.ts`, `finding-format.test.ts`, `start.test.ts`: every expected string that quotes a reworded
  clause takes the wording above.
- Golden: `forms-tools.golden.txt` is a vitest file snapshot written by `mcp-wording.test.ts` `publishes the round tools as
  today` (`toMatchFileSnapshot('./forms-tools.golden.txt')`). Regenerate it with
  `npm test -- src/plugins/forms/main/mcp-wording.test.ts -u` (`test` is `vitest run`), then read its diff: the only
  changes are the reworded descriptions above.

Dropped: the self-test check that a layout card mounting a box its kind lacks falls back to default
(`notice card has no notes box`): no remaining built-in kind lacks a notes box to exercise it; the throw stays in
`page/layout/card-kit.ts:476`.

Done when: `npm run typecheck`; `npm run lint`; `npm test -- src/plugins/forms src/shared/agent-forms src/contracts`;
these greps print nothing:
- `grep -rnE "notice_comments|NoticeBadge|NoticeResult|NoticeComment|ownNoticesOf|decidedNotices|toggleNotice|focusNoticeAt|noticeLine|'Decided'|Decided notice|Applied notice|override\??:|\.override\b" src/plugins/forms/main src/plugins/forms/contract.ts src/plugins/forms/item-kinds.ts src/plugins/forms/manifest.ts src/contracts/agent-forms.ts src/shared/agent-forms`
  (the word "override" still stands in comments about a reviewer's changed recommendations, such as `round.test.ts`
  near :3036 and the `overrides` helpers in `round.ts`; the pattern matches only an `override` field)
- `grep -rniE "notice" src/plugins/forms/main src/plugins/forms/contract.ts src/plugins/forms/item-kinds.ts src/plugins/forms/manifest.ts src/contracts/agent-forms.ts`
  except the old-saved-file test rows 02 adds (a saved `notice_comments` body, a saved `override`, saved args holding
  `notices`); chat `kind: 'notice'` lives outside these paths
Live: the self-test runs in task 11 (Final verification).

Commit: one commit for the group: "Forms: agent-facing text and self-test drop the notice".

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| The seven source files and eight test files in Files exist | wigley-ai-gui@main | tree | holds | all present at b4058b8ea under `src/plugins/forms/main/` |
| `ASK_ROUND_OFFLINE` exists in `tool-definitions.ts`, exported, and its text ends on the "list every pick as a Decided notice" clause | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/tool-definitions.ts` 613–618 (an `OfflineAnswer` whose `result` is `textResult(...)`); used at `src/plugins/forms/main/start.ts` 647 |
| plan.md § File Structure pins the offline text `The app is closed, so no form was shown. Take each item's recommended pick.` and names 13 as its writer | plan | sibling | holds | `plan.md` 129–131 |
| 08 quotes the same offline text and names 13 as its owner | plan | sibling | holds | `08-doc-trial.md` 38–41 (same string; "This must equal 13's new forms offline text … if 13 pins other words, this line takes 13's") |
| `NEXT_ON_AUTO_ANSWERED` in `mcp-wording.ts` ends `…Build no more forms, and list every pick as a Decided notice in your reply. ${AUTO_ANSWER_GATE_CLAUSE}` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.ts` 41–45; `AUTO_ANSWER_GATE_CLAUSE` imported at 14 from `src/plugins/chat/contract.ts` 34 |
| `NEXT_ON_FORM_REWORK` holds `…by the settle test in the auri:forms skill: send each item it settles as a Decided notice. Then send the form again…` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.ts` 59–64 |
| `SETTLED_NEXT` holds `…settle that kind of item yourself the same way and send it as a Decided notice, while it is a small question or the same source settles it.` plus an `override` sentence | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.ts` 71–76 |
| The `mcp-wording.ts` comment at :289 lists `answers, memory_reviews, findings, notices` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.ts` 289 |
| ask_round description holds the `Pass 'notices' … nothing to decide.` passage followed by `Never bundle a decided fix into a question or a finding.` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/tool-definitions.ts` 83–89 |
| ask_round layout sentence ends `…list each layout file you wrote or changed in a notice on that form.` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/tool-definitions.ts` 93–95 |
| ask_round Don't-ask sentence ends `…for the rest of the session and show each such decision as a 'Decided' notice.` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/tool-definitions.ts` 109–111 |
| pass_round description (:181) says the settled item `shows on it as a Decided notice with your reason`, and the settle lead-in says `a plain reason for the user` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/tool-definitions.ts` 179–182 |
| `settle.reason` field description (:393) reads `One plain sentence the user reads on the Decided notice: …` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/tool-definitions.ts` 390–395 |
| `QUESTIONS_DESCRIPTION` says `after the findings and before the notices page` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/kinds/question/question-format.ts` 73–77 |
| `SETTLE_AUDIT_DESCRIPTION` says `the Decided notice you would have sent, asked as a question` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/kinds/question/question-format.ts` 140–144 |
| `finding-format.ts` :129 says `A finding already fixed or decided goes in notices instead; …` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/kinds/finding/finding-format.ts` 128–130 (`FINDINGS_DESCRIPTION`) |
| `KEPT_IN_FORM_DESCRIPTION` (:212) says `you apply such a fix and show it as an Applied notice` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/kinds/finding/finding-format.ts` 209–213 |
| `ask-round-rules.ts` :180 detail begins `Apply the fix and send it as an Applied notice instead. When a deciding.md line keeps …` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/ask-round-rules.ts` 179–183 |
| `research-required.ts` :96 says `Or settle the item by the settle test in the auri:forms skill and send it as a Decided notice.` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/research-required.ts` 95–96 |
| Self-test fixture rounds `fixtureRound`, `secondRound`, `presentingRound`, `layoutsRound` carry `notices`; `unknownLayoutRound` holds only a notice titled `Never shows` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 1114–1124, 1216, 1245, 1274–1280, 1306–1318 |
| `secondRound`'s questions carry `title, summary, context, choices, recommend, rationale` to copy | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 1205–1220 |
| `SELFTEST_LAYOUT` has a `notice` card with a comment clause about it, and a step expects `'[forms] layout selftest notice card failed: notice card has no notes box'` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 93–124, 946–952 |
| `SELFTEST_USER_LAYOUT` today defines only a `notice` card throwing `selftest user throw`, with the step expecting `…selftest-user notice card failed…` and its "its notice takes the setting's layout" why | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 143–155, 958–967 |
| The fixture form holds a finding for the user layout's `finding` card to draw | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 1125–1130 (`fixtureRound` findings) |
| Preview steps with screenshots `preview-notices` and `preview-notice` exist | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 248–261 |
| Round-layout steps exist: third `j` "…reaches the notices stop", `Enter` `round-layout-notice`, `k, 1` "k on the first notice line…", then the clear step `'[forms] cleared the choice on question 2'` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 910–933 |
| After dropping the third `j`, focus sits on question 2 so `1` logs `[forms] chose 1 on question 2` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 904–909 (second `j` shows question 2) and 968–985 (later `k, 2` step assumes focus on question 2) |
| `NOTICE_COMMENT_STEPS` exists with its group entry at :1697 | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 999–1029, 1696–1700 |
| The `j` step "Leaves the focus where the notice comments group starts" exists | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 992–996 |
| Payload checks on `payload.notices` sit at :1446–1451 | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 1446–1451 |
| `'.notice-line-title'` is in `SCROLLS_ITSELF` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 1104–1109 (its comment at 1103 also names "a notice line's title") |
| The Ctrl+k step at ~1041 and the preview group `why` at ~1618 name notices | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/selftest-script.ts` 1041, 1618 |
| 01 keeps `forms.nextLine`, `forms.prevLine` and `forms.acceptRecommendation` under those names | plan | sibling | holds | `01-forms-page.md` 65, 132–133, 140–141 (labels change, command names stay) |
| The card-kit throw for a missing box stays at `page/layout/card-kit.ts:476` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/page/layout/card-kit.ts` 474–477 |
| 02 removes the notice kind: no `Notice*` types, `BUILT_IN_KINDS` of finding, memory review, question; `AnswerResult` with no `override` | plan | sibling | holds | `02-forms-main.md` 38–39, 48, 52–53 |
| 02 leaves every test fixture free of `notices`/`notice_comments` and leaves expected agent-facing text to 13 | plan | sibling | holds | `02-forms-main.md` 80–82, 143–147 |
| `round.test.ts` ~2240–2251 asserts `NEXT_ON_AUTO_ANSWERED` verbatim, so with it in Files the listed test files hold every expected string that quotes a reworded clause | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/round.test.ts` 2240–2249 (`…Build no more forms, and list every pick as a Decided notice in your reply. …`); other literals in listed files: `src/plugins/forms/main/mcp-wording.test.ts` 745–750, 1015–1025, 1115–1122, `src/plugins/forms/main/start.test.ts` 434. The remaining `Decided notice` test literals are other tasks' text: `src/plugins/forms/main/start.test.ts` 2472 quotes `review-tools.ts` 1135 (`02-forms-main.md` 88), `probes.test.ts` 812–823 and `round-type.test.ts` 1391–1412 are 02's tables, `src/plugins/audio-picker/main/start.test.ts` 457 and `src/plugins/managers/main/worker-note.test.ts` 15 are 04's |
| `forms-tools.golden.txt` is a file snapshot written by `mcp-wording.test.ts` `publishes the round tools as today` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.test.ts` 1226–1233 |
| `npm test` is `vitest run`; `typecheck` and `lint` scripts exist | wigley-ai-gui@main | tree | holds | `package.json` 17, 22, 23 |
| `src/shared/agent-forms` exists for the Done-when greps | wigley-ai-gui@main | tree | holds | `git ls-tree` at b4058b8ea lists `src/shared/agent-forms` |
| Every file the Done-when `notice` grep matches today is deleted or edited by 01, 02 or 13 | plan | sibling | holds | the 39 files `git grep -liE notice` finds over the grep's paths are each in 02's or 13's Files (`notice-format.ts` and its test deleted by 02) |

## Proof

Commit 7077cefeb · proof: diff read (pinned texts match); golden regenerated; wave 3 compile: typecheck, oxlint, oxfmt, forms vitest passed · concerns: kept a j step to land on question 2 before the review group (adjusts the steps per the task's own rule); the fixture's run number moved to its overview so runs still differ; layout-preview.test.ts:61 UNPARSEABLE fixture keeps notices: [] (outside Files, stays unparseable)
