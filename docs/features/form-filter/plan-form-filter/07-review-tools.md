# 07 — Review tools: settle and form send-back

Status: done
Type: Task
Rung: deep · adds a saved store and its async count read across a held form's lifecycle, and the end-to-end settle path
Wave: 3 · Depends on: 01, 04, 05 (the research parse its routed fixtures need), 06 (withResearchRequired and reviewsFormsOf, wired in start.ts)
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/forms/main/review-tools.ts`
- create `src/plugins/forms/main/form-send-backs.ts`
- modify `src/plugins/forms/main/start.ts`
- create `src/plugins/forms/main/form-send-backs.test.ts`
- test `src/plugins/forms/main/start.test.ts`

Bookkeeping: `CHANGELOG.md` — two lines under `## Unreleased` › `### Added`: `pass_round` settles single items as
Decided notices, the asking agent getting each marked `settled_by`; `send_back_round` sends a form with no failing look
back for research, at most twice per form.
Consumes:  `AgentFormSettle`, `RoundReworkItem`, `FORM_SEND_BACKS_FILE` ← 01 · `settledRound` ← 04 ·
`questionKind` parse of `research` ← 05 · `withResearchRequired`, `reviewsFormsOf` ← 06
Produces:
- In `form-send-backs.ts`: `export interface FormSendBackLine { at: number; round: string; worker: string; worker_row: string; heading: string; action: 'send_back' }`,
  `export interface FormSendBacks { appendSendBack(line: FormSendBackLine): Promise<void>; sendBacksOf(workerRow: string, heading: string): Promise<number> }`,
  `export function createFormSendBacks(deps: { files: Pick<Files, 'read' | 'append'>; path: string }): FormSendBacks`
- `createReviewTools` deps gain `formSendBacks: FormSendBacks`
- forms `start.ts`: `forms: withResearchRequired(withKnownLayouts(afterLoad(loaded, agentsService), kinds, layoutNames), kinds, (owner) => hold.reviewsFormsOf(owner))`
Decisions:
- **Store**: `form-send-backs.ts` takes the shape of `look-verdicts.ts`: a serial queue, one JSON line per send-back
  in the pinned key order above, a missing file counts 0, a non-object line never counts, `sendBacksOf` capped at
  `MAX_SEND_BACKS`. The match rule differs: `look-verdicts.ts` counts a line by `verdict === 'fail'` and `look`, and a
  `FormSendBackLine` has neither. A line counts toward `sendBacksOf(workerRow, heading)` when its `action` is
  `'send_back'`, its `worker_row` equals `workerRow` and its `heading` equals `heading`. It is a new file beside
  `look-verdicts.jsonl`, so `agent-plugin/scripts/look-critic/record.py` reads no new line shape. Wired in forms
  `start.ts` at `services.paths.join(services.homeDir, FORM_SEND_BACKS_FILE)`.
- **pass_round**: `reviewedItemOf` reads `settle` (an object with an integer `choice` of 0 or more, a string `cite`,
  an optional string `action`; anything else → `PASS_ARGS_TEXT`, which now names `items` entries as `{kind, index,
  recommend?, rationale?, recommend_action?, settle?}`). After the look checks: `reviewedRound` → `withVerdictLines` →
  `settledRound` (04 order). `settledRound` runs first, so its per-item refusals (a settle on a notice, a look item,
  a duplicate) win; its `RoundError` goes through `roundRefusal`. Then, when `settled.length` of the returned round
  equals `answerableCount` of the sent round, so the shown round holds no question or finding, refuse:
  `Every question and finding would be settled: answer the form with answer_round, each answer's notes holding its cite line.` The saved review keeps each item's `settle`. The result
  text adds, when any item settled: ` ${countOf(n, 'item')} settled show as Decided notices.`
- **send_back_round** args (`readSendBackArgs`): `looks` optional (`[]`), `items` optional list of
  `{kind, index, note}` with string `note`, `note` optional; malformed → `SEND_BACK_ARGS_TEXT`:
  `send_back_round takes round_id (string), looks (a list of {index, verdict, regions, checklist}, one per look question, on a form with a look question), optional items (a list of {kind, index, note}) and note (string).`
- **send_back_round flow** after `reach`:
  1. `items` through `itemsNamed(kinds, round, items, 'items')`; a look item →
     `RoundError` `is a look sign-off: send its verdict in looks instead.`; a blank `note` →
     `has an empty note.`; a kind that is not answerable → `takes no send-back note.`
  2. The round has look questions: `looksRefusalText` as today. The round has none: a non-empty `looks` is refused by
     `looksRefusalText` (it names a question that is not a look sign-off). The current refusal `Round <id> holds no look sign-off, so there is nothing to send back` goes.
  3. A `fail` in `looks` → the look send-back, as today, plus each `items` entry as a rework item; the cap per look
     title unchanged.
  4. No `fail` → the form send-back. `note` trimmed empty → refuse:
     `A form send-back needs a note naming what to research, settle or re-ask: send note, and items for single items.`
     Read `formSendBacks.sendBacksOf(owner, heading)` (a read that rejects → the same refusal shape as
     `countedSendBacks`: `The form send-backs file could not be read: <error>. Call send_back_round again.`); `reach`
     again after the read, as the look path does. At `MAX_SEND_BACKS` →
     `Round <id> "<heading>" has used its 2 send-backs: call pass_round with the findings cited, and the user decides.`
     Else end it with `service.sendBack` and `rework = { items, note, send_backs: { used: count + 1, of: MAX_SEND_BACKS } }`,
     append one `FormSendBackLine` (a failed append adds ` The send-back was not saved (<error>), so it does not count toward the cap.`),
     and then append each look's `pass` verdict line as `pass_round` does. When both appends fail, the result holds
     the form send-back's not-saved sentence first, then the verdicts' not-saved sentence.
  5. Rework items: a look entry `{ kind: 'question', index, title, checklist, references }`; an `items` entry
     `{ kind, index, title: <the item's title>, note }`; ordered by kind as `kinds` lists them, then index.
  Result text of a form send-back: `Round <id> went back to "<title>" unanswered with your note; the user saw nothing. Send-backs used: <used> of 2. Its next form comes back to you for review.`
- **Research check wiring**: the `forms` service in `start.ts` is wrapped with `withResearchRequired` outermost. The
  start.test.ts fixtures a routed worker sends (`FIRST_ROUND_ARGS`, `TWO_QUESTIONS_ARGS`, `NOTICE_ARGS`,
  `FINDING_ROUND_ARGS` and any other used under `startRouted`) gain `research` on every question that is not a look
  and has no approves choice. The look and approves fixtures stay.
GIVEN a held form with questions 1 and 2 WHEN the manager passes it with question 1 settled to choice 2 citing `D58`
THEN the user's form shows question 2 and a Decided notice `<title 1>: <choice 2 text>`, and after the user answers
question 2 and the manager releases, the worker's `answers` are 1 and 2, answer 1 `settled_by: "reviewer"` with
notes `D58`, and the saved round file's `body.answers` hold both in that order.
GIVEN a held form with one question WHEN pass_round settles it THEN it refuses, naming answer_round.
GIVEN a form with no look item WHEN send_back_round sends a note and one item note THEN the worker's call returns
outcome `rework` with that item `{kind, index, title, note}` and `send_backs.used` 1; a third send-back of the same
heading from the same worker is refused.
GIVEN a routed worker WHEN it sends `ask_round` with a question lacking research THEN the call fails and nothing is
held.
Tests:
- form-send-backs.test.ts: the `look-verdicts.test.ts` tests mirrored — one line per send-back in key order, call
  order kept, a read after an append sees it, an append failure lets the next call write, the cap, a failed read
  rejects; plus a count row: only lines with `action: 'send_back'` and the same `worker_row` and `heading` count.
- start.test.ts:
  - `passRound_Settle_ShowsANoticeAndReturnsTheSettledAnswer` (the first GIVEN, end to end through release).
  - `passRound_Settle_ReturnedAgainKeepsTheSettle`: after that release, a collect of the round by its round id
    returns answer 1 with `settled_by: "reviewer"` and notes `D58` again.
  - rows in `'passRound_ $case'`: a malformed settle; every item settled (refused); a settle on a look question; a
    settle with a recommend; a settle on a notice next to settles that would fill the count (the notice refusal wins
    over the every-item refusal).
  - Research check rows moved from task 06 (they need task 05's parse of `research`): a routed worker's round that
    is reviewed and complete opens and is held; a look question with no `research` is not refused for it; an approves
    question with no `research` is not refused for it.
  - a row in `'passRound_SavesTheReview: $case'` with a settle.
  - `sendBackRound_FormSendBack_ReturnsTheNoteAndItems` and `sendBackRound_FormSendBack_CapsAtTwoPerHeading`.
  - rows in `'lookRound_Refusals: $case'`: a send-back of a look form with no fail and no note; an `items` entry on
    a look question.
  - rows in a `'sendBackRound_FormItems_Refusals: $case'` table: an `items` entry with a blank `note` (`has an empty
    note.`); an `items` entry on a notice (`takes no send-back note.`).
  - `sendBackRound_LookFormAllPass_TakesTheFormSendBack`: a look form whose looks all pass, sent with a note, ends as a
    form send-back, appends each look's `pass` verdict line, and leaves the look's send-back count unchanged.
  - `sendBackRound_MixedRework_OrdersByKindThenIndex`: a look fail plus `items` on a finding and on question 1 gives
    `rework.items` in `kinds` order, then index.
  - the `'holds no look sign-off'` expectation at line 2802 becomes the form send-back's note refusal.
  - `askRound_RoutedWithoutResearch_IsRefused` and the same worker with a stopped presenter opening the form.
  - rows in `'reviewTools_AppendRejects_AddsTheNotSavedSentence: $tool'` and
    `'reviewTools_HoldMovesDuringTheRead_RefusesAndWritesNothing: $tool'` for the form send-back. These need a failing
    `form-send-backs.jsonl`: add a `failFormSendBacksFile(routed, 'read' | 'append')` helper beside
    `failVerdictsFile`, aimed at `FORM_SEND_BACKS_FILE`.
  - a form send-back whose store read fails refuses with `The form send-backs file could not be read: <error>. Call
    send_back_round again.` (the look path's test at line ~2842 covers only the look store).
  - a look form with all looks passing, sent with a note, where both appends fail: the result holds the form
    send-back's not-saved sentence and the verdicts' not-saved sentence, in that order.
Done when: compiles; the test gate runs the tests above and the whole `src/plugins/forms/main` folder.
Commit:    one commit for the group

## Proof

Commit 1ab61556f · proof: diff read: FormSendBacks store, createReviewTools formSendBacks dep, start.ts withResearchRequired wiring present; two TS7023 test errors fixed on the same rung (4387aa707, 5470524af); wave 3 tsc and lint clean · concerns: settleOf strict vs form-store settleFrom lenient, integer>=0 check written twice; every-item settle check assumes no app repeat question on held forms; FIRST_ROUND_ARGS fixture now carries research everywhere; selftest route would be refused for want of research if ever held
