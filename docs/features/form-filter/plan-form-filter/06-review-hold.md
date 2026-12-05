# 06 — Review hold: research check and hand-off

Status: done
Type: Batch
Rung: hard · adds `reviewsFormsOf` and the `withResearchRequired` wrapper that task 07 wires
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/forms/main/review.ts` · create `src/plugins/forms/main/research-required.ts` · test `src/plugins/forms/main/review.test.ts` · create `src/plugins/forms/main/research-required.test.ts`
Bookkeeping: `CHANGELOG.md` — one line under `## Unreleased` › `### Added`: a worker's form to a reviewing manager is
refused when a question lacks `research`, and the manager's hand-off shows each question's research.
Consumes:  `Question.research`, `QuestionResearch`, `Round.settled`, `SettledItem` ← 01
Produces:
- `reviewsFormsOf(ownerSessionId: string): boolean` on the object `createReviewHold` returns
- `export function withResearchRequired(service: FormsService, kinds: () => readonly MainItemKind[], reviewsFormsOf: (ownerSessionId: string) => boolean): FormsService`
  and `export function questionsMissingResearch(kinds: readonly MainItemKind[], round: Round): { index: number; title: string }[]`
  in `research-required.ts`
Decisions:
- **`reviewsFormsOf(owner)`**: `sessions.presenterOf(owner)` is not null and `holdsFor(route)` is true — the same test
  that decides the hold, so the check sits where the hold is decided.
- **`questionsMissingResearch`**: the built-in question kind's questions (`questionKindOf(kinds)`) with no `research`,
  leaving out a question with a `look` and one where `approvesAnyChoice` is true; `index` 1-based.
- **`withResearchRequired`**: the `withKnownLayouts` shape (round-type.ts). On `open(args, …)`: when
  `reviewsFormsOf(owner.id)` is false, pass the call on. Else `parseRound(kinds(), args)`; a parse that throws passes
  the call on unchanged, so the inner service words its own error. When questions miss research, reject with a
  `RoundError` at `{ at: 'call' }`:
  - problem: `needs research on ${list}, since a reviewer reads this form first.` where `list` is each missing question
    as `question <n> "<title>"`, joined with `, `
  - detail: `Send research { findings, searches, forked } on each: findings lists the finding and decision ids the question rests on, searches the searches you ran (at least one when findings is empty), forked one line on why the question stays open. Or settle the question by the settle test in the auri:forms skill and send it as a Decided notice. A look sign-off and a question with an approves choice need none.`
  `collect` and `end` pass through.
- **Hand-off `Research:` block** (`handOffText`): after the item lines and before `Images:`, one line per question
  with a `research` field, a question without one left out; no block when no question has one:
  `- question <n> "<title>": findings <ids joined with ", " or "none"> · searches "<q>"; "<q>" · forked: <forked>`
  (`searches none` when the list is empty). The block stays in the pointer form of a long hand-off, as the Images and
  Looks blocks do (manager.md § A form hand-off).
- **Next line, a form with no look item**:
  `Next: call pass_round with round_id <id>, settling in items each item a source answers; answer_round when every item settles or you are sure of every item; or send_back_round with a note naming what to research, settle or re-ask.`
  It keeps the opening `Next: call pass_round with round_id <id>`, which forms `start.test.ts` matches. The look line
  stays as it is.
- **After-user hand-off** (`answersHandOffText`): when `hand.round.settled` is non-empty, a `Settled:` block after the
  answers and the form note, one line per settled item in sent order. Two index spaces meet here: the `Answers:`
  lines number the shown round (as `answerParts` reads it, and as `return_round` callouts take it), and the
  `Settled:` lines number the round the worker sent. The block heading says so, and each line carries the item's
  title:
  `Settled (numbers are the asking agent's, not the Answers numbers):`
  `- <noun> <sent index> "<title>" → <pick> (source: <cite>)`, plus `; the user commented: <comment>` when the shown
  body holds a non-blank comment on that item's notice. `<pick>` is the choice number, or the action when the choice
  is 0, as `pickText` writes a pick. The settle notice's own line is not in `Answers:` (notices are not answerable).
  `answersHandOffText` takes the body's notice comments for this (extend `hand` with `body`).
- **The `Settled:` block in the pointer form**: when the hand-off passes `HAND_OFF_MAX_POINTS`, the pointer line takes
  the place of the answers and the form note, and the `Settled:` block stays, as `Research:` and `Images:` stay in the
  pre-user pointer form. In both forms the block comes after the answers (or the pointer line) and the form note, and
  before `hookLines`.
GIVEN a routed worker whose manager runs WHEN it sends a question with no `research` and no look THEN `ask_round`
fails with `ask_round needs research on question 1 "Pick a name", since a reviewer reads this form first. …` and no
form is held.
GIVEN the same worker with no reviewing route WHEN it sends the same question THEN the form opens.
GIVEN a held round with question 2 carrying research WHEN the hand-off is built THEN it holds `Research:` and
`- question 2 "Cache key": findings R30.4 · searches "cache key per profile" · forked: two viable choices`.
Tests:
- research-required.test.ts. In wave 2 the question kind refuses a `research` key until task 05 lands, so a parse of
  args that carry `research` throws, and the wrapper would pass the call on without reaching the check. So:
  - `questionsMissingResearch_ $case` table on hand-built `Round` objects (`Question` objects with `research` set
    where the row needs it): one missing, all complete, a look question exempt, an approves question exempt, a
    finding and a notice ignored; each row compares the `{ index, title }` list.
  - `withResearchRequired_ $case` table over a fake inner service, with args that carry no `research`: reviewed and
    missing (refused with the pinned problem text, inner not called), not reviewed (inner called), malformed args
    passed on (inner called).
  - The wrapper rows that need `research` in the args (reviewed and complete, a look question exempt, an approves
    question exempt) go to task 07's forms `start.test.ts`, where task 05's parse exists.
- review.test.ts: rows in `'handOffText_Round_WritesEachItem: $case'` — a question with research, one without, the
  form Next line; a row in the over-cap test that keeps the Research block; rows in `'answersHandOffText_ $case'` — a
  settled item with and without a comment, the `Settled (numbers are the asking agent's, not the Answers numbers):`
  heading and the title on each line, and an over-cap row whose pointer form keeps the `Settled:` block before the
  hook lines; a `reviewsFormsOf` row in the `createReviewHold` tests (running presenter true, stopped presenter false,
  no route false).
Done when: compiles; the test gate runs the tests above.
Commit:    one commit for the group

## Proof

Commit ad7aaf29b · proof: diff read: reviewsFormsOf, withResearchRequired, questionsMissingResearch, Research/Settled blocks, Next line present; compile error fixed on the same rung in e469b8193; wave 2 tsc clean · concerns: wrapper rows needing research in args (reviewed-and-complete, look exempt, approves exempt) owed to 07's start.test.ts; the hand-off cap counts the Settled block
