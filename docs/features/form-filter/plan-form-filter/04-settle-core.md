# 04 — Settle core in the round logic

Status: not started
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
`AgentFormType.savedBody` / `shownBody` ← 01
Produces:
- `export function settledRound(kinds: readonly MainItemKind[], round: Round, items: readonly ReviewedItem[]): Round`
  in `round.ts`
- `answersResult` (round.ts) splices settled answers back; signature unchanged
- `export function savedBodyOf(kinds: readonly MainItemKind[], round: Round, body: FormBody): FormBody` and
  `export function shownBodyOf(kinds: readonly MainItemKind[], round: Round, saved: unknown): FormBody` in `round.ts`
- `createRoundType` (round-type.ts) sets `savedBody` and `shownBody` from the two functions above
- form-service.ts calls `type.savedBody` on every body it writes to the store, and `type.shownBody` in `presentHeld`
Decisions:
- **`settledRound(kinds, round, items)`**. Reads only the entries with `settle`; returns `round` itself when none has
  one. For each entry, in `itemsNamed` order, it throws a `RoundError` at the item (`path: { at: 'item', kind,
  number: index }`), with these problems:
  - the kind is not answerable: `takes no settle.`
  - the entry also has `recommend`, `rationale` or `recommend_action`: `has a settle beside a recommend, rationale or recommend_action: send the settle alone.`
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
  layout: null }`, where `pick` is the result's `choice_text` when it is non-empty, else the result's `action`:
  - title: `<item title>: <pick>` (the item's `title` field; the kind id and number when it has none)
  - context: `Settled in review: <pick>. Source: <cite>`
  `round.settled` lists one `SettledItem` per settle: `kind`, `index` (sent, 1-based), `item` (the sent item),
  `entry` (the read entry), `notice` (its notice's 1-based number in the shown notices). Every other round field
  stays, with these re-indexed to the shown questions: `repeat.index` minus the settled questions; each `probes`
  entry's `index` (0-based) minus the settled questions before it, and a probe on a settled question dropped.
- **Order in `pass_round`** (task 07 calls them): `reviewedRound` (recommendations) → `withVerdictLines` → `settledRound`,
  so the verdict lines index the sent questions and a changed rationale keeps its verdict line.
- **`answersResult(kinds, round, …)`** with `round.settled` non-empty: per kind, the shown results are built as today
  (the repeat slice and `withBlindProbe` on shown indexes); then each settled item of that kind is placed at its sent
  index: `kind.result(item, entry)` plus `settled_by: 'reviewer'`, plus `override: <comment>` when the shown body's
  `notice_comments` holds a non-blank comment for that item's `notice`. Every result's `index` is then set to its
  1-based place in the spliced list. The notice kind's results keep only the round's own notices: the shown notices
  minus the `round.settled.length` last ones. A round with no `settled` works as today.
- **`savedBodyOf(kinds, round, body)`**: the body in the sent round's index space, as the relay README § Saved forms
  says: per kind, each shown entry moved to its sent index and its `index` field set to it, each settled item's entry
  placed at its sent index as `answersResult` gives it (`settled_by: 'reviewer'`, `override` when commented); the
  notice comments on settle notices dropped; `PROBE_PICKS_BODY_KEY` picks re-indexed to sent questions; every other
  body key kept. Returns `body` itself when `round.settled` is absent.
- **`shownBodyOf(kinds, round, saved)`**: the inverse, read against the shown round: entries of settled items
  dropped, the rest moved to shown indexes, then `readFormBody(kinds, round, …)`. With no `settled`, it is
  `readFormBody(kinds, round, saved)`. A settled entry never reaches the shown form, so a settle never shows as a
  filled answer (D52).
- **form-service.ts**: `store.saveBody`, `store.finish` and `store.sentBack` get `type.savedBody?.(open.form, body) ??
  body` (the forms the call sites hold: `open.form` at lines 1048, 1089, 1220; `open.form` before line 2203 swaps it
  for `sentBack`). `presentHeld` sets `open.latestBody = type.shownBody?.(form, shownDraft ?? {}) ?? type.readBody(form,
  shownDraft ?? {})` and shows that body as the draft. Payloads still read `open.form` with the shown body. No other
  call changes, and a type with neither hook behaves as before.
- **round-type.ts**:
  - `fieldsWithFirstPicks` matches a pick to a saved probe through the sent index: shown index plus the settled
    questions at or before it (`round.settled`), since the saved `probes` keep the sent indexes.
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
Tests:
- round.test.ts, `describe('settledRound')` (new): `settledRound_Refuses: $case` table, one row per refusal above;
  `settledRound_ShownRound: $case` table — a question settle, a finding settle with an action alone, the repeat and
  probe re-index, two settles keeping notice order; `settledRound_NoSettle_ReturnsTheRound`.
- round.test.ts, `describe('round results')`: `answersResult_Settled_SplicesAtTheSentIndex: $case` table — no comment,
  a comment as `override`, a settled finding, a settle before the repeat question.
- round.test.ts: `savedBodyOf_ shownBodyOf_ RoundTrip: $case` table — a body survives `savedBodyOf` then
  `shownBodyOf` with settled entries dropped; picks re-indexed.
- round-type.test.ts, `describe('withProbes')`: a row in the first-pick test for a pick on a question after a
  settled one, written to the saved probe of its sent index; a row that settle notices do not count toward the
  settle audit.
- form-service.test.ts: one test that a type's `savedBody` shapes every saved body (draft, finish, sentBack) and
  `shownBody` shapes the held form's shown draft; a type without them saves the body unchanged.
Done when: compiles; the test gate runs the tests above and the whole `src/plugins/forms/main` and
`src/shared/agent-forms` folders, since the payload and save paths change.
Bookkeeping: none (no user-visible change on its own: task 07's line covers the settle)
Commit:    one commit for the group

## Proof

