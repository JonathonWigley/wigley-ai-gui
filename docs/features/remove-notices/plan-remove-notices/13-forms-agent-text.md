# 13 — Forms agent-facing text and self-test drop the notice

Status: not started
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
           `src/plugins/forms/main/kinds/finding/finding-format.test.ts` · `src/plugins/forms/main/start.test.ts`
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

## Proof
