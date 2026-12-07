# 01 — Declaration, shapes, saving and mailbox kinds

Status: done
Type: Batch
Rung: deep · changes the save data format (`flows.json` gains `review` and `reviewSendBacks`, checked by `isFileFlow` at load) and the mailbox's stored event data, and adds the shared shapes 02, 03, 04 and 05 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/contracts/contributions.ts` — `ReviewDecl`, `StageDecl.review`
- modify `src/shared/contributions-schema.ts` — `review` in the stage schema
- modify `src/contracts/presenter-route.ts` — the `reviews` comment
- modify `src/plugins/workflow/contract.ts` — the review types, `SessionFlow` fields, `sampleFlow` defaults, `MainStage.review`, `PageStage.review`, `isHeldForReview`, `stageStatusText`, `shownRowActivity` and `statusLine` through it, `WorkflowChannel.runAction` arg, `WorkflowSelfTestHooks.addSample`
- modify `src/plugins/workflow/main/start.ts` — the three `buildMainWorkflow` call sites (l.164, l.486, l.489), `selfTestHooks.addSample`, and the `addSample` dep of the `addDriveActions` call (l.434); nothing else (02 owns the engine wiring in this file)
- modify `src/plugins/workflow/main/drive-actions.ts` — the `addSample` drive action
- modify `src/plugins/workflow/flow.ts` — `newFlow` defaults, `sameFlow`
- modify `src/plugins/workflow/main/flow-store.ts` — load checks
- modify `src/plugins/workflow/declared/workflows-reader.ts` — `checkReview`, the `{plan.file}` rule
- modify `src/plugins/workflow/declared/templates.ts` — `{plan.file}`, `TemplateContext`
- modify `src/plugins/workflow/declared/build-main.ts` — `MainStage.review`, the `deps` signature
- modify `src/plugins/workflow/declared/build-page.ts` — `PageStage.review`
- modify `src/plugins/workflow/declared/fixtures/sample-auri.json` — `review` on Large's `planReady`
- modify `src/plugins/mailbox/contract.ts` — the three kinds, `review-reminder.stages`
- modify `src/plugins/mailbox/main/policy.ts` — the three kinds' delivery
- modify, to keep the build compiling only (see Decisions, Compile-only edits):
  - `src/plugins/workflow/page/start.ts` — the `runAction` invoke at l.239
  - `src/plugins/managers/main/review-reminder.ts` — the `review-reminder` data at l.109
  - `src/plugins/board/main/board-rows.test.ts`, `src/plugins/auto-compact/main/start.test.ts` — their full `SessionFlow` literals
  - `src/plugins/workflow/declared/build-main.test.ts`, `sample-large.test.ts`, `sample-workflows.test.ts`, `src/plugins/workflow/plan/plan-capability.test.ts` — their `buildMainWorkflow` calls
- test `src/plugins/workflow/declared/workflows-reader.test.ts`, `templates.test.ts`, `build-main.test.ts`, `build-page.test.ts`, `src/plugins/workflow/contract.test.ts`, `src/plugins/workflow/main/flow-store.test.ts`, `src/plugins/mailbox/main/policy.test.ts`

Consumes: nothing from another task. `planFileName(format)` in `src/plugins/workflow/plan/read-plan.ts`,
`checkActivity`, `checkTemplate` and `AUTO_KINDS` in `workflows-reader.ts`, `rowActivity()` in `build-page.ts` and
`STAGE_ACTIVITY_RANK` in `contract.ts` already exist.

Produces (word for word as plan.md § Shared names; each in the file named):

```ts
// src/contracts/contributions.ts
export interface ReviewDecl {
  heldActivity: ActivityDecl;
  revisingWord: string;
  subject?: string;
  approve: string[];
  sendBacks: number;
}
// StageDecl gains:  review?: ReviewDecl;

// src/plugins/workflow/contract.ts
export type StageReviewState = 'held' | 'revising' | 'released';
export interface StageReview {
  stage: StageId;
  state: StageReviewState;
  reviewer: string | null;
  subject: string;
  heldAt: number;
  handOff: { messageId: number; takenInTurn: number | null } | null;
}
// SessionFlow gains:  review: StageReview | null;  reviewSendBacks: Readonly<Record<string, number>>;
export interface MainStageReview {
  subject(flow: SessionFlow): string;
  approve: readonly string[];
  sendBacks: number;
}
// MainStage gains:  review?: MainStageReview;
export interface PageStageReview { heldActivity: RowActivity; revisingWord: string }
// PageStage gains:  review?: PageStageReview;
export function isHeldForReview(flow: SessionFlow): boolean;
export function stageStatusText(stage: PageStage, flow: SessionFlow): string;
// WorkflowChannel.invoke:
//   runAction(arg: { sessionId: string; action: string; callerSessionId: string | null }): Promise<void>;
// WorkflowSelfTestHooks gains:
//   addSample(id: 'small' | 'medium' | 'large' | 'spike'): Disposable;

// src/plugins/workflow/declared/templates.ts
export interface TemplateContext { planFile: string | null }
export function renderTemplate(template: string, flow: SessionFlow, context?: TemplateContext): string;

// src/plugins/workflow/declared/build-main.ts
export function buildMainWorkflow(
  workflow: DeclaredWorkflow,
  deps: { planFold: PlanFold; paths: Pick<Paths, 'join'> },
): MainWorkflow;

// src/plugins/mailbox/contract.ts  (EVENT_KINDS += 'stage-held', 'stage-sent-back', 'stage-released')
| { kind: 'stage-held'; workerRowId: string; workflow: string; stage: string; word: string; subject: string; sendBacksLeft: number }
| { kind: 'stage-sent-back'; reviewerRowId: string; stage: string; word: string; subject: string; note: string; sendBacksLeft: number }
| { kind: 'stage-released'; workerRowId: string; stage: string; by: 'user' }
// 'review-reminder' data gains:  stages: readonly { workerRowId: string; stage: string; subject: string }[];
//   Required on every new send. A review-reminder stored before this change lacks it, so a reader reads
//   `data.stages ?? []`. No code reads the field today.

// src/plugins/workflow/main/drive-actions.ts
// WorkflowDriveDeps gains:  addSample(id: 'small' | 'medium' | 'large' | 'spike'): { workflow: string; shadowed: boolean };
// drive action `workflow.addSample`, args '{ "id": "small" | "medium" | "large" | "spike" }'
```

Each new exported type and member carries a one-line comment: `StageReview.reviewer` "the reviewing row id; null once
released", `subject` "rendered at hold time; '' for none", `MainStageReview.approve` "declared action ids, the default
first", `stage-held.workflow` "the qualified workflow id", each mail kind's `stage` "the stage id".

## Decisions

- **Declaration shape** — pinned in plan.md § Declaration shape: `subject` optional, every other field required
  (plan.md, forms 1796589912-a559ebc4 and 1796590944-fb5b5122). `revisingWord` is the strip word while revising
  (form 3).
- **`{plan.file}`** is the plan folder joined with `planFileName(planFormat)`, and empty while the flow has no plan
  folder. Only a review's `subject` renders with a `TemplateContext`; every other template renders as today, where
  `{plan.file}` would be empty, so the reader refuses it outside a subject (design proposal § 2).
- **`{plan}`** is allowed in an action's text, as today, and in a review's subject.
- **Reader checks** follow the existing per-field pattern (`checkStage`, `checkActivity`): every failure is one reason
  starting with its path, `[i].stages[j].review…`. `approve` ids must name an action of the workflow, listed in the
  stage's own `actions`, of a kind main runs (`AUTO_KINDS`): the approve command runs it through the declared actions.
  Each `approve` id gets at most one reason, from an else-if chain in this order: not an action of the workflow, then
  not in the stage's `actions`, then not an `AUTO_KINDS` kind. So `nope` gives only `nope is not an action`. This
  matches the table (one reason per fault) and the existing `checkStageActions` tests.
- **`sendBacks`** is a whole number of at least 0.
- **Row tag and strip** (form 3):
  - held: the declared `heldActivity` (Large: "plan approval", tone `idle`, no emphasis), strip "Make · plan approval"
  - revising: tag "revising", tone `idle`, strip "Make · revising"
  - released: the stage's own `rowActivity` and status, "Make · ready"
  - busy: no tag, as today
- **A record counts only in its own stage**: `stageStatusText` and `shownRowActivity` read `flow.review` only when
  `flow.review.stage === stage.id` and the stage has `review`.
- **Saving.** `review` and `reviewSendBacks` are saved in `flows.json` with the flow. A file written before them lacks
  them and loads `newFlow`'s `null` and `{}` (the store's existing missing-field rule, no migration). A present field
  of the wrong shape makes the file unreadable, as every other field does today (`isFileFlow`). Every saved flow
  carries `"review": null` until it is held, so `isFileFlow` checks
  `isMissingOr(value.review, (v) => v === null || isStageReview(v))` and `isMissingOr(value.reviewSendBacks, isCounters)`.
  `isStageReview` alone refuses `null` and would make every `flows.json` unreadable.
- **Mailbox delivery** (plan.md § Architecture): `stage-held` interrupt, `stage-sent-back` interrupt, `stage-released`
  record (managers/D20: the user's override never interrupts the manager). A copy follows `policy.ts`'s existing copy
  rule: `INTERRUPTING_COPY_KINDS` does not change, so a copy of `stage-held` or `stage-sent-back` is `next-turn`, and a
  copy of `stage-released` stays `record`. This is how the sibling kinds `form-handoff` and `review-reminder` behave,
  and a manager's copy must not interrupt a second time.
- **Fixture.** `sample-auri.json`'s Large `planReady` gains the pinned `review` object, verbatim, placed after
  `"auto"`. The sample fixture stays in step with the wigley plugin's `auri.json`, which 05 edits.
- **`main/start.ts` in this task** (plan.md File Structure): this task changes the `buildMainWorkflow` signature, so
  it owns the three call sites, each `buildMainWorkflow(x, planFold)` becoming
  `buildMainWorkflow(x, { planFold, paths: services.paths })`. It also adds `addSample` to `selfTestHooks`. 02 owns
  every other change to the file.
- **`addSample`** (plan.md): managers' self-test (04) needs a sample Large it can hold, and the layer check lets
  managers main import only workflow's `contract.ts`, not `declared/sample-workflows.ts`. `addSample(id)` is
  `addDeclared(sampleDeclared(id))`, the same enable `sample-large-selftest-script.ts` l.364 does, disposed the same
  way. The id union is written out in `contract.ts` (it cannot import `SampleWorkflowId` from `declared/`, which
  imports `contract.ts`); `sample-workflows.ts`'s `SampleWorkflowId` stays as it is. The doc comment of
  `WorkflowSelfTestHooks` gains: "`addSample` enables the sample declaration `id` as `addDeclared` does, until the
  dispose." Two enables of one id in one app run are harmless: `mergeDeclared` (`declared/declared-set.ts`) keeps
  the first entry of an id and ignores the later one until the first is disposed, and each dispose removes only its
  own entry.
- **The `workflow.addSample` drive action** (07 needs it: a drive run has no other way to enable the sample Large,
  and 07 checks the hold live). It is added in `main/drive-actions.ts` beside `reportStep` and `foldTasks`, with
  description "Enables the sample declared workflow `id` (small, medium, large or spike) for the rest of the run, as
  the self-test's `addSample` does. `shadowed` is true when a contributed declaration of the same qualified id wins,
  so the sample is not the one enabled." It validates `id` against the four ids and throws
  `id must be one of small, medium, large, spike` for any other value. `start.ts`'s dep builds `sample = sampleDeclared(id)`, enables it with the hooks' `addDeclared(sample)` (the body
  of `addSample`), and returns `{ workflow: sample.id, shadowed }`, where `shadowed` is whether
  `enabled.enabledWorkflows()` holds an entry of `sample.id` that is not `sample` itself. The drive run never disposes it. `selfTestHooks` is built before the drive
  actions are added, or the dep reads it late through a lambda.
- **Compile-only edits.** Changing the `runAction` channel arg and the `review-reminder` data breaks code other tasks
  own. This task makes the smallest edit that keeps `npm run typecheck` green, and the owning task later replaces it:
  - `page/start.ts` (03's file): the invoke at l.239 passes `callerSessionId: null`; 03 fills the real caller.
  - `managers/main/review-reminder.ts` (04's file): the data at l.109 gains `stages: []`; 04 fills it.
  - The test files listed under Files only gain the new arguments or fields.

## Behaviour

GIVEN a Large stage declaring the pinned `review` WHEN the workflows reader reads the section THEN it accepts it.

GIVEN a stage's `review` breaking one rule WHEN the reader reads it THEN it refuses the section with the one reason
below (`<p>` is `[i].stages[j]`):

| Fault | Reason |
|---|---|
| not an object | `<p>.review: not an object` |
| `heldActivity` missing | `<p>.review.heldActivity: not an object` |
| `heldActivity` of a bad shape | `checkActivity`'s own reason under `<p>.review.heldActivity` |
| `revisingWord` missing or empty | `<p>.review.revisingWord: not a non-empty string` |
| `subject` not a string | `<p>.review.subject: not a string` |
| `subject` naming an unknown variable | `<p>.review.subject: {nope} is not a template variable` |
| `approve` not a non-empty string array | `<p>.review.approve: not a non-empty array of action ids` |
| an `approve` id naming no action | `<p>.review.approve: nope is not an action` |
| an `approve` id the stage's `actions` does not list | `<p>.review.approve: resumeMake is not one of the stage's actions` |
| an `approve` id of an `openPlan` action | `<p>.review.approve: openPlan is not a send, clearAndSend, launch, event action` |
| `sendBacks` not a whole number of at least 0 | `<p>.review.sendBacks: not a whole number of at least 0` |

GIVEN `{plan.file}` in any template but a review's subject WHEN the reader reads it THEN it refuses with
`<path>: {plan.file} is only for a review's subject`.
GIVEN `{plan}` outside an action's text and a review's subject WHEN the reader reads it THEN it refuses with
`<path>: {plan} is only for an action's text or a review's subject` (today's text gains "or a review's subject").

GIVEN `{plan.file}` and a context whose `planFile` is `/r/plan-f/plan.md` WHEN `renderTemplate` renders it THEN it
gives `/r/plan-f/plan.md`. GIVEN no context, or a `planFile` of null, THEN it renders `''`.

GIVEN a Large flow with plan folder `/r/plan-f` WHEN `MainStage.review.subject` of `planReady` reads it THEN it gives
`/r/plan-f/<planFileName(sample format)>`. GIVEN no plan folder THEN `''`. A stage with no `review` has
`MainStage.review` undefined.

GIVEN the sample Large `planReady` WHEN `buildPageWorkflow` builds it THEN its `review` is
`{ heldActivity: { word: 'plan approval', tone: 'idle', rank: STAGE_ACTIVITY_RANK }, revisingWord: 'revising' }`.

GIVEN the page `planReady` stage WHEN `stageStatusText` and `shownRowActivity` read a flow THEN:

| Flow | `stageStatusText` | `shownRowActivity` |
|---|---|---|
| no record, idle | `Make · ready` | the stage's `ready to make` |
| held in `planReady`, idle | `Make · plan approval` | `plan approval`, tone idle |
| held in `planReady`, a turn running | `Make · plan approval` | null |
| revising in `planReady`, idle | `Make · revising` | `{ word: 'revising', tone: 'idle', rank: STAGE_ACTIVITY_RANK }` |
| released in `planReady`, idle | `Make · ready` | the stage's `ready to make` |
| held, but its `stage` another stage id | `Make · ready` | the stage's `ready to make` |

GIVEN a held flow on a stage whose `statusProgress` gives ` 3/9` WHEN `statusLine` reads it THEN it is
`Make · plan approval 3/9`: `stageStatusText` followed by the stage's `statusProgress`.
GIVEN any flow WHEN `isHeldForReview` reads it THEN it is `flow.review?.state === 'held'`.

GIVEN a saved flow with a held review (with `handOff`) and `reviewSendBacks: { '/r/plan-f/plan.md': 1 }`
WHEN the store loads and opens it THEN both fields round-trip unchanged. GIVEN a saved flow lacking both THEN it opens
with `review: null` and `reviewSendBacks: {}`. GIVEN a saved `review` whose `state` is `waiting`, or whose
`handOff.messageId` is not a number, or a `reviewSendBacks` count that is not a number THEN the file reads as
unreadable (`flows.json unreadable; starting with no flows`).

`isStageReview(value)`: an object with `stage` a string, `state` one of the three, `reviewer` a string or null,
`subject` a string, `heldAt` a number, and `handOff` null or `{ messageId: number, takenInTurn: number | null }`.
`isFileFlow` wraps it as Decisions, Saving says, so a saved `"review": null`
loads. `reviewSendBacks` takes the existing `isCounters` check.

GIVEN the drive action `workflow.addSample` with `{ "id": "large" }` WHEN it runs THEN the sample Large is enabled
for the rest of the run and it returns `{ workflow: 'wigley:large', shadowed: false }` when no contributed
declaration has that id. GIVEN `{ "id": "huge" }` THEN it throws `id must be one of small, medium, large, spike`.
No unit test: it is a pass-through to `addSample` (`wigley:writing-tests` § What earns neither), proved by 07's drive
run.

GIVEN a `stage-held` or `stage-sent-back` message WHEN `deliveryOf` reads it THEN it is `interrupt` direct and
`next-turn` as a copy. GIVEN a `stage-released` message THEN `record`, direct and as a copy.

`newFlow` and `sampleFlow` default `review: null` and `reviewSendBacks: {}`. `sameFlow` compares `review` and
`reviewSendBacks` by their JSON, as it does `plan` and `counters`, so it stays whole over every saved field.

`src/contracts/presenter-route.ts`: the `reviews` comment reads "Whether the presenting session's agent reviews a form
before the user sees it, and a workflow stage that declares a review."

GIVEN the self-test hooks WHEN `addSample('large')` runs THEN the sample Large is enabled under the sample plugin as
`addDeclared(sampleDeclared('large'))` enables it, and its dispose takes it off again. No unit test: the hook is a
one-line pass-through (`wigley:writing-tests` § What earns neither), proved by 04's managers self-test that consumes it.

`src/shared/contributions-schema.ts`: a `REVIEW` record, `{ heldActivity: ref('activity'), revisingWord: STRING,
subject: STRING, approve: STRINGS, sendBacks: { type: 'integer', minimum: 0 } }`, required
`['heldActivity', 'revisingWord', 'approve', 'sendBacks']`, and `review` in `STAGE`'s properties.

## Tests

- `workflows-reader.test.ts`:
  - `Read_TheFourSamples_Pass` now proves the accepted shape, since the fixture carries `review` with a
    `{plan.file}` subject.
  - `Read_$name_IsRefusedWithItsPath` gains one row per reason in the table above, each built with
    `largeWith` on `stage(decl, PLAN_READY)`, plus a `{plan.file}` row in a stage `progress` and one in
    `actions.clearAndMake.text`. Each row expects exactly one reason.
  - `sendBacks` rows: `-1`, `1.5` and `'2'` are each refused with the `sendBacks` reason.
  - The existing `{plan}` row's reason gains "or a review's subject".
  - Accepted rows (a `Read_…_Passes` it.each beside the refusals, or the existing accepted-shape test): a review
    whose `subject` is `{plan}`, built with `largeWith`; a review with `sendBacks: 0`; a review with no `subject`.
- `templates.test.ts`: the `renderTemplate` table gains a `context` column (undefined for every existing row), with
  rows for `{plan.file}` with a `planFile`, with none, and with `planFile: null`. The `isTemplateVariable` table gains
  `plan.file` → true.
- `build-main.test.ts`: `Review_SubjectRendersThePlanFile_AndAStageWithoutReviewHasNone` — `planReady`'s subject with a
  plan folder and without, `make`'s `review` undefined, and a `planReady` whose `review` has no `subject` (built
  with `largeWith`), whose `MainStageReview.subject(flow)` gives `''`.
- `build-page.test.ts`: `PlanReady_HasCancelThenItsActions_AndItsActivity` also expects `planReady.review` as above.
- `contract.test.ts`:
  - the `shownRowActivity` table gains the held, held-busy, revising, released and other-stage rows. The
    `stageWith` helper today builds id `build`, label `Build`; it gains optional `id`, `label`, `review` and
    `statusProgress` arguments (defaults: today's values, no review, no progress). The new rows use id `planReady`
    and label `Make`, and the other-stage row's record names another stage id.
  - new `stageStatusText_ReviewRecord_ReadsItsWord` holds the six rows of the table above, and one assertion that
    `statusLine` of the held row on a `stageWith` whose `statusProgress` gives ` 3/9` is `Make · plan approval 3/9`
- `flow-store.test.ts`:
  - `Load_ValidFlow_RoundTrips` gains the held-review row
  - `Load_InvalidFlow_DropsAll` gains the three bad-shape rows
  - `Load_ValidFlow_RoundTrips` also gains a row whose saved `review` is `null`, which loads
  - the defaults table's "no declared-workflow fields" row expects `review: null` and `reviewSendBacks: {}`
- `policy.test.ts`: the `deliveryOf` table gains six rows: `stage-held` direct `interrupt`, copy `next-turn`;
  `stage-sent-back` direct `interrupt`, copy `next-turn`; `stage-released` direct `record`, copy `record`.

## Done when

`npm run typecheck` and `npm run lint` pass. The test gate runs the tests above, plus `flow.test.ts`, the
`sample-large`, `sample-workflows` and `plan-capability` tests, and `board-rows.test.ts` and auto-compact's
`start.test.ts`, whose inputs changed. Behaviour the user sees is unchanged until 02 writes a record: no flow holds
one yet.

## Commit

One commit for the group: "Workflow: declare a stage review, and the review record's shapes, saving and mail kinds".

## Proof

Commit 6f101e9d3 · proof: diff read: every Produces signature present; npm run typecheck clean · concerns: lint:changelog fails until 06 adds the entry; foldFlow's claim does not clear review/reviewSendBacks (handed to 02); old stored review-reminder messages lack stages (readers use stages ?? [], 04); formatting by hand, lint:fix may reflow
