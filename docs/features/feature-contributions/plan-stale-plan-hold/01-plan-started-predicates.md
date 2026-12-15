# 01 — Plan-started and not predicates

Status: done
Type: Batch
Rung: hard · extends the `PredicateDecl` contract that 03's `auri.json` consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/contracts/contributions.ts` · modify `src/shared/contributions-schema.ts` · modify `src/plugins/workflow/declared/workflows-reader.ts` · modify `src/plugins/workflow/declared/triggers.ts` · modify `src/plugins/workflow/declared/uses-plan.ts` · modify `src/plugins/workflow/declared/fixtures/sample-auri.json` · test `src/plugins/workflow/declared/build-main.test.ts` · test `src/plugins/workflow/declared/workflows-reader.test.ts` · test `src/plugins/workflow/declared/uses-plan.test.ts` · test `src/plugins/workflow/declared/sample-large.test.ts` · test `src/plugins/workflow/main/stage-reviews.test.ts` · test `src/plugins/workflow/main/start.test.ts` (its feature-turn plan has 1 of 3 ticked and its rows expect `planReady`) · test `src/main/plugin-catalog/plugin-types.test.ts` (it pins the generated `auri.schema.json`)
Trees:     wigley-ai-gui@stale-plan-hold
Consumes:  none
Produces:  `'planStarted'` in `NAMED_PREDICATES` in `src/contracts/contributions.ts`
           `| { not: PredicateDecl }` in `export type PredicateDecl` in `src/contracts/contributions.ts`
Decisions:
- `planStarted` holds when the read plan's `progress.checked > 0`; false while the plan is unread, like every plan predicate.
- `{ not: p }` is `!holds(p, flow)`, nesting allowed; in `holds()` its branch comes before the early `false` return for an unread plan, or `{ not: 'planStarted' }` would read false there. It is a plain inversion: `{ not: 'planStarted' }` holds while the plan is unread.
- The reader accepts a `not` object with exactly one key `not` whose value is itself a valid predicate (recursive check); anything else is `<path>[<i>]: not a predicate`, the existing reason. A `not` nested inside a `not` passes.
- `contributions-schema.ts`'s `PREDICATE` gains a third `anyOf` branch, a record with the one required key `not` whose value is `ref('predicate')`, so the editor schema checks the same grammar the reader does; `planStarted` arrives through the `NAMED_PREDICATES` enum. Regenerate the committed `auri.schema.json` the way `plugin-types.test.ts` expects.
- `hasPlanPredicate` today counts every predicate but `idle` and `busy`, so it must recurse into `not` to stop counting `{ not: 'idle' }`. It counts `planStarted`, and a `not` whose inner predicate is a plan predicate.
- `sample-auri.json`'s Large changes exactly as task 03 changes the real one: `planReady`'s two triggers gain `{ "not": "planStarted" }` as a third `when` entry; `make`'s `enter` gains, after its step trigger, `{ "event": "turnEnded", "from": ["featureRun"], "when": ["planStarted"] }` and `{ "event": "planChanged", "from": ["featureRun"], "when": ["planStarted"] }`.
- Existing `sample-large.test.ts` rows that move a feature-run flow into `planReady` with a plan holding a ticked box (such as "the rules see the flow after the bookkeeping", whose `READ` has `checked: 1`) now land in `make`: give those rows an unticked progress where the row is about plan ready, and keep the started case as a new make row. Do not weaken a row's claim to make it pass. Other suites read the sample Large too (`build-main.test.ts` around its `planChanged` rows with `checked: 1`, `stage-reviews.test.ts`, `start.test.ts`, `build-page.test.ts`, `countdown.test.ts`, `actions.test.ts`, `running-items.test.ts`): run all of `src/plugins/workflow` after the sample change and fix every row that moved the same way.

GIVEN a feature-run flow (stage `plan`), idle, its plan read with 3 tasks and 1 ticked WHEN an idle `turnEnded` folds THEN it enters `make`, not `planReady`
GIVEN the same flow with 0 ticked WHEN `turnEnded` folds THEN it enters `planReady`
GIVEN a flow in `planReady` WHEN `planChanged` brings a progress with 1 ticked THEN it enters `make`
GIVEN a flow held in `planReady` for review WHEN `planChanged` brings a progress with 1 ticked THEN its review record ends (in `stage-reviews.test.ts`, where `reviewAfterFold` runs)
GIVEN a flow in `explore`, its plan unread WHEN `planChanged` brings a progress with 1 of 3 ticked THEN it enters `make`

Tests:
- `build-main.test.ts` › `holds with the plan unread`: rows `planStarted → false`, `{ not: 'planStarted' } → true`, `{ not: 'idle' }` on an idle flow → false, `{ not: { counterRose: 'r' } }` with the counter unchanged → true.
- `build-main.test.ts`: a `holds` table over a read plan (new `it.each` beside the unread one, or rows in an existing read-plan table if one exists): `planStarted` at checked 0 → false, at checked 1 → true; `{ not: 'planStarted' }` at checked 1 → false; `{ not: { not: 'planStarted' } }` at checked 1 → true.
- `workflows-reader.test.ts` reason table: rows for `{ not: 'nope' }`, `{ not: 'idle', x: 1 }` and `{ not: 1 }` each giving `…when[0]: not a predicate`; the accepted-section table gets a row with `when: ['planStarted', { not: { counterRose: 'r' } }]`.
- `uses-plan.test.ts`: rows for a trigger `when: ['planStarted']` → true and `when: [{ not: 'planOpen' }]` → true, `when: [{ not: 'idle' }]` → false, `when: [{ not: { not: 'idle' } }]` → false, `when: [{ not: 'planStarted' }]` → true.
- `plugin-types.test.ts` (or the schema's own test, if one exists): the generated schema accepts `{ not: { not: 'idle' } }` and rejects `{ not: 1 }`.
- `stage-reviews.test.ts`: the review-record GIVEN row above.
- `sample-large.test.ts` › `foldFlow over Large`: the four stage GIVEN rows above.
- The test gate runs all of `src/plugins/workflow` and `plugin-types.test.ts`.

Done when: compiles (`npm run typecheck`); the test gate runs the tests above
Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `NAMED_PREDICATES` in `src/contracts/contributions.ts` is `idle, busy, planRead, planHasTasks, planOpen` | wigley-ai-gui@stale-plan-hold | tree | holds | `src/contracts/contributions.ts` 56–62 |
| `export type PredicateDecl` is a named predicate or `{ counterRose: string }`, ready to gain a `{ not: PredicateDecl }` member | wigley-ai-gui@stale-plan-hold | tree | holds | `src/contracts/contributions.ts` 154–156 |
| `holds()` in `triggers.ts` is the predicate evaluator, and every plan predicate is false while the plan is unread | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/declared/triggers.ts` 74–100: returns false when `flow.plan?.progress` is null, before the object (`counterRose`) branch. A `not` branch has to sit before that early return for `{ not: 'planStarted' }` to hold while unread |
| the reader's predicate check (`checkPredicates`) refuses with `<path>[<i>]: not a predicate` | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/declared/workflows-reader.ts` 603–623; it also checks action `available`/`enabled` (353–354) and trigger `when` (580) |
| `hasPlanPredicate` sits in `uses-plan.ts` and needs a change for `not` | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/declared/uses-plan.ts` 59–63: it counts every predicate except `idle`/`busy`, so `planStarted` already counts, and `{ not: 'idle' }` counts too until the task changes it |
| `sample-auri.json` Large: `planReady` has two triggers (`turnEnded`, `planChanged` from `featureRun`, `when: [idle, planHasTasks]`); `make`'s `enter` is the `wigley:make` skill trigger and then a `step` trigger | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/declared/fixtures/sample-auri.json`, Large stages 6–7; `featureRun` is `explore, interview, plan, coldRead, planReady` |
| stage order puts `planReady` before `make`, and a non-skill trigger fires only when the flow is outside the target stage | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/declared/triggers.ts` 39–44 (first matching stage), 144–147 (`!isInStage`); Large stage indexes 6 and 7 |
| `build-main.test.ts` has a `holds with the plan unread` table | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/declared/build-main.test.ts` 443–463; there is no table over a read plan yet, so the new `it.each` is the route |
| `workflows-reader.test.ts` has a refusal-reason table and an accepted-section table | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/declared/workflows-reader.test.ts` 52–336 (`Read_$name_IsRefusedWithItsPath`), 338–386 (`Read_$name_Passes`) |
| `Read_TheFourSamples_Pass` reads `sample-auri.json`, so it covers the edited Large | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/declared/workflows-reader.test.ts` 45–50 reads `SAMPLE_WORKFLOWS` (`src/plugins/workflow/declared/sample-fixtures.test-support.ts` 20), from `src/plugins/workflow/declared/sample-workflows.ts` 10, which imports `fixtures/sample-auri.json` |
| `uses-plan.test.ts` can take trigger `when` rows | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/declared/uses-plan.test.ts` 42–44 (`withTrigger`), with true and false tables |
| `sample-large.test.ts` row "the rules see the flow after the bookkeeping" has a `READ` with `checked: 1` and expects `planReady` | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/declared/sample-large.test.ts` 637, 653–656. Row "a stage change stops the countdown" (659–667) uses the same `READ` with `TURN_ENDED` from `explore` and expects `planReady`, so it moves to `make` too |
| the rows that break when Large changes sit in the Files list's tests, `start.test.ts` included, and the gate runs all of `src/plugins/workflow` (fixed after the check) | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/main/start.test.ts` 2996–2997: `PLAN` is `- [x] one`, 1 of 3 ticked, run on `sampleDeclared('large')`. Its feature-turn tests expect `planReady` at 3065, 3108, 3126 and 3210, and the stage-review rows built on `runFeatureTurn` (3502, 3579 and on) expect it too. With `{ not: 'planStarted' }` these flows enter `make` instead. The file has to be in Files, with its `PLAN` unticked where the row is about plan ready |
| a planReady flow's review record ends when the flow leaves for `make` | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/main/review-fold.ts` 17–31 (record ends when `after.stage !== record.stage`), called from `src/plugins/workflow/main/stage-reviews.ts` 387 |
| the review-record row is tested in `stage-reviews.test.ts`, where `afterFold` ends the record; `sample-large.test.ts` asserts the stage only (fixed after the check) | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/flow.ts` 56–83: `foldFlow` never runs `reviewAfterFold`, and `afterMatch`/`afterStage` in `src/plugins/workflow/declared/build-main.ts` 83–88, 144 do not touch `review`. A held record stays set after a `foldFlow` into `make`. The record ends only in main's `afterFold` (`src/plugins/workflow/main/stage-reviews.ts` 373–395), so the null check belongs in `stage-reviews.test.ts` or `start.test.ts` › stage review, or the row asserts only the stage |
| GIVEN 4: a `planChanged` on an `explore` flow with the plan unread is folded into the plan before the rules run | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/flow.ts` 70–76 (`foldFields` before `applyStageRules`); row "the rules see the flow after the bookkeeping" (`src/plugins/workflow/declared/sample-large.test.ts` 653–656) does exactly this with `createPlanFold()` (24–27) |
| `planReady`'s triggers and `make`'s new triggers change identically in the `ai` repo's `auri.json` (task 03) | plan | sibling | holds | `03-large-started-plan.md` Decisions: "change exactly as 01 changed `sample-auri.json`", `stages` arrays compared equal |
| `npm run typecheck` exists | wigley-ai-gui@stale-plan-hold | tree | holds | `package.json` 22: `"typecheck": "tsc --noEmit"` |

## Proof

Commit 9606c420f · proof: diff read: Produces planStarted and { not } present in contributions.ts; wave typecheck passes; implementer's filtered Vitest (src/plugins/workflow, plugin-types) 1732 pass · concerns: plugin-types.test.ts carries a hand-written mini schema matcher (no JSON Schema validator in the repo); formatting checked by eye
