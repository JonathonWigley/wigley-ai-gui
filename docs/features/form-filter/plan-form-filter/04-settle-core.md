# 04 — Settle core in the round logic

Status: done
Type: Task
Rung: deep · re-indexes answers, probes, the repeat question and the saved round file's body across the shown and the sent round
Wave: 2 · Depends on: 01 (consumes its SettledItem, Round.settled, AnswerResult and AgentFormType hooks)
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/forms/main/round.ts`
- modify `src/plugins/forms/main/round-type.ts`
- modify `src/shared/agent-forms/form-service.ts`
- test `src/plugins/forms/main/round.test.ts`
- test `src/plugins/forms/main/round-type.test.ts`
- test `src/shared/agent-forms/form-service.test.ts`

Consumes:  `SettledItem`, `Round.settled`, `AnswerResult.settled_by` / `override`, `AgentFormReviewItem.settle`,
`AgentFormType.savedBody` / `shownBody` / `settledForm` ← 01
Produces:
- `export function settledRound(kinds: readonly MainItemKind[], round: Round, items: readonly ReviewedItem[]): Round`
  in `round.ts`
- `answersResult` (round.ts) splices settled answers back; signature unchanged
- `export function savedBodyOf(kinds: readonly MainItemKind[], round: Round, body: FormBody): FormBody` and
  `export function shownBodyOf(kinds: readonly MainItemKind[], round: Round, saved: unknown): FormBody` in `round.ts`
- `createRoundType` (round-type.ts) sets `savedBody` and `shownBody` from the two functions above, and
  `settledForm(round, items)` as `settledRound(kinds, round, items)`
- form-service.ts calls `type.savedBody` on every body it writes to the store, and `type.settledForm` and
  `type.shownBody` on every read of a saved body (section "Saved-body reads" below)
Decisions:
- **`settledRound(kinds, round, items)`**. Reads only the entries with `settle`; returns `round` itself when none has
  one. For each entry, in `itemsNamed` order, it throws a `RoundError` at the item (`path: { at: 'item', kind,
  number: index }`), with these problems:
  - the kind is not answerable: `takes no settle.`
  - the entry also has `recommend`, `rationale` or `recommend_action`: `has a settle beside a recommend, rationale or recommend_action: send the settle alone.`
  - the item is the app's repeat question (the question kind, `round.repeat` set, and `index === round.repeat.index +
    1`, since `repeat.index` is 0-based): `is the app's repeat question, which only the user answers.` `round` here is
    the held form, which `shownFormOf` already gave the repeat question.
  - the item is a look question (`lookOf(kind, item) !== null`): `is a look sign-off, which only the user may answer: pass it with its verdict in looks.`
  - `approvesAnyChoice(kind, item, index)`: `has a choice that approves an action, so only the user may answer it.`
  - `settle.cite` trims empty: `has a settle with no cite: name the source it rests on.`
  - the question kind and `settle.action` is present: `takes no action in its settle: send choice and cite.`
  - the finding kind and `settle.action` is absent: `needs an action in its settle.`
  - the pick does not answer: build the entry `{ index, choice, action?, notes: cite }`, read it with
    `kind.readEntry(index, built, item)`; `kind.status(kind.result(item, read)) !== 'answered'` →
    `has a settle that answers nothing: pick a choice the item has.`
  The "every item settled" refusal is not here: `review-tools.ts` (task 07) words it.
- **The shown round** `settledRound` returns: each settled item removed from its kind's list; for each settled item,
  in `itemsNamed` order, one `Notice` appended after the round's own notices: `{ title, context, badge: 'Decided',
  layout: null }`, where `pick` is read from the result `kind.result(item, read)`:
  - a question: its `choice_text`.
  - a finding with choice 0: its `action_label` (the card's word, never the raw `fix_now` / `follow_up` /
    `leave_it` id).
  - a finding with a choice: `<action_label> — <choice_text>` (an em dash with one space each side).
  - title: `<item title>: <pick>` (the item's `title` field; the kind id and number when it has none)
  - context: `Settled in review: <pick>. Source: <cite>`
  For example, a finding `Cache key` settled to action `fix_now` with choice 2 `Key per profile` has the title
  `Cache key: Fix now — Key per profile`.
  `round.settled` lists one `SettledItem` per settle: `kind`, `index` (sent, 1-based), `item` (the sent item),
  `entry` (the read entry), `notice` (its notice's 1-based number in the shown notices). Every other round field
  stays, with these re-indexed to the shown questions: `repeat.index` minus the settled questions; each `probes`
  entry's `index` (0-based) minus the settled questions before it, and a probe on a settled question dropped.
- **Order in `pass_round`** (task 07 calls them): `reviewedRound` (recommendations) → `withVerdictLines` → `settledRound`,
  so the verdict lines index the sent questions and a changed rationale keeps its verdict line.
- **`answersResult(kinds, round, …)`** with `round.settled` non-empty: per kind, the shown results are built as today
  (the repeat slice and `withBlindProbe` on shown indexes); then each settled item of that kind is placed at its sent
  index: `kind.result(item, entry)` plus `settled_by: 'reviewer'`, plus `override: <comment>` when the shown body's
  `notice_comments` holds a non-blank comment for that item's `notice`. The payload is the result's JSON text, so key
  order is part of the contract: `settled_by` and then `override` come last, after every key `kind.result` writes
  (`notes` and the rest). A settled question has no probe, so it carries no `probe` or `first_pick`. Every result's
  `index` is then set to its 1-based place in the spliced list. The notice kind's results keep only the round's own notices: the shown notices
  minus the `round.settled.length` last ones. A round with no `settled` works as today.
- **`savedBodyOf(kinds, round, body)`**: the body in the sent round's index space, as the relay README § Saved forms
  says: per kind, each shown entry moved to its sent index and its `index` field set to it, each settled item's entry
  placed at its sent index as `answersResult` gives it (`settled_by: 'reviewer'`, `override` when commented); the
  notice comments on settle notices dropped; `PROBE_PICKS_BODY_KEY` picks re-indexed to sent questions; every other
  body key kept. Returns `body` itself when `round.settled` is absent.
- **`shownBodyOf(kinds, round, saved)`**: the inverse, read against `round`, in these steps:
  1. Drop every saved entry that carries `settled_by`, and every entry at the sent index of an item in
     `round.settled`. With no `round.settled` (a re-sent form's prefill), this still drops each entry carrying
     `settled_by`.
  2. Move the rest to shown indexes.
  3. For each item in `round.settled` whose saved entry carried a non-blank `override`, write that `override` into
     the body's `notice_comments` at the item's `notice`, so `answersResult` returns it again and a reopened form
     shows the comment on its notice.
  4. `readFormBody(kinds, round, …)`.
  A settled entry never reaches the shown form, so a settle never shows as a filled answer (D52).
- **form-service.ts, writes**: `store.saveBody`, `store.finish` and `store.sentBack` get `type.savedBody?.(open.form,
  body) ?? body` (the forms the call sites hold: `open.form` at lines 1048, 1089, 1220; `open.form` before line 2203
  swaps it for `sentBack`). Payloads still read `open.form` with the shown body.
- **form-service.ts, `presentHeld`**: `open.latestBody = type.shownBody?.(form, shownDraft ?? {}) ??
  type.readBody(form, shownDraft ?? {})`. The page gets `open.latestBody` as its draft only when `shownDraft !== null`;
  a form that opened with no draft still shows with a `null` draft, as today.
- **Saved-body reads**: `Round.settled` is never saved. The saved review's `items[].settle` (task 01) is the source of
  truth, and every read of a saved body rebuilds the settles from it. One form-service helper,
  `savedShownForm(session, record)`, gives the form for a saved record: `shownFormOf(session, formFromRecord(session,
  record), record.fields)`, then `type.settledForm?.(form, record.review.items)` when `record.review` is not null and
  one of its items has a `settle` (through `hookOrFallback`, so a throw logs and keeps the form). One more helper,
  `savedBodyRead(session, form, raw)`, gives `type.shownBody?.(form, raw) ?? type.readBody(form, raw)`. The paths:

  | Path | Form | Body | What the user or the worker gets |
  |---|---|---|---|
  | `finishedFromRecord` (an unreturned finished form after a lost reply or an app restart, through `returnFinishedRecord`; a form returned again, through `returnedAgainPayload`) | `savedShownForm` | `savedBodyRead` | the worker's `answers` with each settled answer at its sent index, `settled_by: "reviewer"`, and `override` when the user commented |
  | `collectFormById`, a file left open | `savedShownForm` | `savedBodyRead` | the shown round: settled items off the form, their Decided notices on it, the user's comments on them kept |
  | `reopenFormsLeftOpen` (line ~1411) | `savedShownForm` | `savedBodyRead` | as the row above |
  | `prefillDraft` (a re-sent form's draft from `store.newestFor`) | the re-sent form, no settles | `savedBodyRead`, then `type.prefill` | no pick for an item a reviewer settled: step 1 of `shownBodyOf` drops each entry carrying `settled_by` |

  Bodies the page sends (lines 1085, 1095, 2204, 2331) are in the shown index space already and stay on
  `readBody`. A type with none of the three hooks behaves as before.
- **round-type.ts**:
  - `fieldsWithFirstPicks` matches a pick to a saved probe through the sent index, since the saved `probes` keep the
    sent indexes. The sent index of shown question `s` (0-based) is the sent index of the `s`-th sent question that
    `round.settled` does not hold (0-based). Do not count the settled indexes at or before `s`: with sent questions
    A, B, C and A and B settled, shown question 0 is C, sent index 2.
  - `decidedNoticeCount` leaves out the settle notices (the last `round.settled.length` notices), so the settle audit
    counts only the asking agent's own Decided notices.
- **`approvedActionsOfRecord`** needs no change: the saved body is in the sent index space.
GIVEN questions A, B, C with a blind probe on C and a repeat question WHEN B is settled to choice 2 with cite
`R30.4` THEN the shown questions are A, C and the repeat, `repeat.index` is 2, C's probe index is 1, and the shown
notices end with `B: <choice 2 text>`.
GIVEN that shown round and a user body answering A and C and commenting `No` on the settle notice WHEN the payload is
built THEN `answers` are A, B, C with indexes 1, 2, 3, B `answered` with choice 2, `notes` `R30.4`,
`settled_by: "reviewer"`, `override: "No"`, and `notices` holds no settle notice.
GIVEN the same submit WHEN the service saves it THEN the saved `body.answers` hold A, B, C at indexes 1, 2, 3, B
carrying `settled_by`.
GIVEN a held form re-sent after a restart with a saved draft holding B's settled entry WHEN the manager settles B
again THEN the shown draft holds no answer for B.
GIVEN a held form re-sent with a saved draft holding B's settled entry WHEN the manager does not settle B again
THEN the shown form holds B with no pick.
GIVEN that finished saved file, whose review holds B's settle, and a worker whose reply was lost WHEN the worker
collects the form by its id THEN `answers` are A, B, C, B with `settled_by: "reviewer"` and `override: "No"`.
GIVEN a held form passed with B settled and left open at an app restart WHEN the form reopens THEN it shows A, C and
the repeat with the settle notice for B, and B's notice keeps the user's comment.
GIVEN a held round whose last question is the repeat question WHEN a settle names it THEN `settledRound` refuses with
`is the app's repeat question, which only the user answers.`
Tests:
- round.test.ts, `describe('settledRound')` (new): `settledRound_Refuses: $case` table, one row per refusal above,
  the repeat question included; `settledRound_ShownRound: $case` table — a question settle, a finding settle with an
  action alone (title `<title>: <action label>`), a finding settle with an action and a choice (title `<title>:
  <action label> — <choice text>`), the repeat and probe re-index, two settles keeping notice order;
  `settledRound_NoSettle_ReturnsTheRound`.
- round.test.ts, `describe('round results')`: `answersResult_Settled_SplicesAtTheSentIndex: $case` table — no comment,
  a comment as `override`, a settled finding, a settle before the repeat question. Each row compares the whole
  answer object with `toStrictEqual` and its keys with `Object.keys`, so `settled_by` then `override` last is pinned.
- round.test.ts: `savedBodyOf_ shownBodyOf_ RoundTrip: $case` table — a body survives `savedBodyOf` then
  `shownBodyOf` with settled entries dropped; picks re-indexed; a commented settle's `override` comes back as its
  notice's comment; a round with no `settled` drops each entry carrying `settled_by` (the prefill row).
- round.test.ts: `answersResult_Replay_KeepsTheSettle` — `savedBodyOf`, then `settledRound` again on the sent round
  from the saved review items, then `shownBodyOf`, then `answersResult`, returns B with `settled_by` and `override`.
- round-type.test.ts, `describe('withProbes')`: a row in the first-pick test that settles two adjacent questions (A
  and B) before the picked one (C), written to the saved probe of sent index 2; a row that settle notices do not count
  toward the settle audit; a row that `settledForm` applies the settles of review items and returns the round itself
  for items with no `settle`.
- form-service.test.ts, over a fake type that records its hook calls:
  - `savedBody` shapes every saved body (draft, finish, sentBack); a type without it saves the body unchanged.
  - `presentHeld`: `shownBody` shapes the shown draft; a form that opened with no draft still shows a `null` draft.
  - A finished record whose review holds a settle: a collect by id, first return and return again, builds its
    payload from the form `settledForm` gave and the body `shownBody` gave.
  - A file left open with a settle in its review reopens with the `settledForm` form and the `shownBody` body.
  - A re-sent form's prefill reads the newest save through `shownBody`.
Done when: compiles; the test gate runs the tests above and the whole `src/plugins/forms/main` and
`src/shared/agent-forms` folders, since the payload and save paths change.
Bookkeeping: none (no user-visible change on its own: task 07's line covers the settle)
Commit:    one commit for the group

## Proof

Commit 6e5141b9c · proof: diff read: settledRound, savedBodyOf, shownBodyOf, round-type hooks and form-service saved-body reads present; wave 2 tsc clean · concerns: a held, settled form reopened after an app restart then held again may have its draft mapped sent→shown twice in presentHeld (untested); draft and notShown payloads of a settled round carry settled answers as answered
