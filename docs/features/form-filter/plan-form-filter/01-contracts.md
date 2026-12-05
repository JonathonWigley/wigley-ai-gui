# 01 — Contracts for research, settle and rework

Status: done
Type: Batch
Rung: hard · adds the shared types every forms task consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/forms/contract.ts` · modify `src/contracts/agent-forms.ts` · modify `src/shared/agent-forms/form-store.ts` · modify `src/plugins/forms/main/review-tools.ts` · test `src/shared/agent-forms/form-store.test.ts` · test `src/plugins/forms/main/start.test.ts` · test `src/plugins/forms/main/mcp-wording.test.ts`
Consumes:  nothing
Produces:
- In `src/plugins/forms/contract.ts`:
  - `export interface QuestionResearch { findings: string[]; searches: string[]; forked: string }`
  - `Question.research?: QuestionResearch` (left off the object when not sent, as `kind` is)
  - `export interface SettledItem { kind: string; index: number; item: unknown; entry: Record<string, unknown>; notice: number }`
    — `index` 1-based within `kind` in the round the worker sent; `item` the sent item; `entry` the answer entry as
    the kind read it, its `notes` the cite; `notice` 1-based among the shown round's notices.
  - `Round.settled?: readonly SettledItem[]` — comment: outside the fingerprint and the body; absent means none.
  - `AnswerResult.settled_by?: 'reviewer'` and `AnswerResult.override?: string`
  - `export interface RoundReworkItem { kind: string; index: number; title: string; checklist?: string[]; references?: string[]; note?: string }`
    and `RoundRework.items: RoundReworkItem[]` (a look entry carries `checklist` and `references`, any other entry
    carries `note`)
  - `export const FORM_SEND_BACKS_FILE = '.agents/wigley-forms/form-send-backs.jsonl';` beside `LOOK_VERDICTS_FILE`
- In `src/contracts/agent-forms.ts`:
  - `export interface AgentFormSettle { choice: number; action?: string; cite: string }`
  - `AgentFormReviewItem.settle?: AgentFormSettle`
  - On `AgentFormType<Form, Body, Payload>`, three optional hooks:
    - `savedBody?(form: Form, body: Body): unknown` — the body as the saved file holds it.
    - `shownBody?(form: Form, saved: unknown): Body` — a saved body, in the owner's index space, read for `form`.
      The return type is `Body`, as `readBody` returns.
    - `settledForm?(form: Form, items: readonly AgentFormReviewItem[]): Form` — `form`, read from a saved file,
      with the settles in the saved review's `items` applied again.
    A type without them saves and shows the body as it is, and reads a saved form as it is.
Decisions:
- Every new field is optional, so every current type and test compiles unchanged, except `RoundRework.items`, whose
  entries now need `kind`: the one builder (`review-tools.ts` `sendBackRound`) sets `kind: 'question'` on each look
  entry in this task, so the tree compiles. The rework payload of a look send-back now carries `kind` on each item:
  update the expected payloads in `sendBackRound_FailLeft_ReturnsReworkToTheWorker` and
  `sendBackRound_MixedForm_GoesBackWholeAtTwoOfTwo` (start.test.ts) and the `REWORK` fixture of the `'a rework'` row
  in `PAYLOAD_ROWS` (mcp-wording.test.ts).
- `reviewItemsFrom` (form-store.ts) keeps `settle` when it is an object with an integer `choice` of 0 or more and a
  string `cite`, and `action` only when it is a string; it drops a malformed `settle` and keeps the rest of the entry.
  The saved `settle` is the source of truth for a saved form's settles: task 04 rebuilds `Round.settled` from it on
  every read of a saved body, since `Round.settled` itself is never saved.
GIVEN a saved file whose review item holds `settle: { choice: 2, cite: "R30.4" }` WHEN the store loads it THEN the
item reads back with that `settle`.
GIVEN a review item whose `settle` is text WHEN the store loads it THEN the item reads back without `settle`.
Tests:     add rows to `reviewed_RecordsTheLastReviewAndReadsItBack` (form-store.test.ts): a pass whose item carries
           a question settle and a finding settle with `action`. Add a row to the malformed-review table beside
           `'a review that is text'`: an item whose `settle` is text reads back without it.
Done when: compiles; the test gate runs the tests above.
Bookkeeping: none (no user-visible change: no `CHANGELOG.md` line)
Commit:    one commit for the group

## Proof

Commit 80dc1e49d · proof: diff read: every Produces present; wave 1 tsc clean · concerns: round-type.test.ts and form-service.test.ts rework fixtures carry no kind (untyped, still compile); checklist/references now optional on RoundReworkItem
