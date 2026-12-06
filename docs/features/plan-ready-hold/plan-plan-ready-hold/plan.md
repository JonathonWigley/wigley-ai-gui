# Plan-ready hold — plan

Feature: plan-ready hold for the manager's review · Implements: none · Ticket: none
Target: `main` of wigley-ai-gui, plus `main` of the `ai` repo (one field in the wigley plugin's `auri.json`) · Written: 2026-12-06

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A worker whose workflow reaches a stage that declares a manager review — the Large workflow's `planReady` ("Make ·
ready") — is held there until its manager acts. The app tracks the review as state, the way it already holds a worker's
forms. The follow-up "A plan-ready hold for the manager's review" (`docs/features/followups.md`; research R33 G9,
managers/D10) is built, and its bullet is removed in the commit that builds it.

## Architecture

The systems touched:

- **Workflow plugin** (`src/plugins/workflow/`) owns the hold:
  - a `review` field on the session's flow, saved in `flows.json` and published in `workflow.flows`
  - the stage declaration field and its reader checks
  - the fold step that starts and re-starts a hold
  - the runtime that sends hand-offs and handles reviewer changes
  - three manager commands
  - the countdown pause, the user's override, the strip text and the row tag
- **Sessions' presenter route** (`src/plugins/sessions/main/presenter-routes.ts`) answers "who reviews this worker", as
  it already does for held forms. The managers plugin fills it. No new seam.
- **Mailbox plugin**: three new event kinds and their delivery policy. `stage-held` interrupts the manager,
  `stage-sent-back` interrupts the worker, and `stage-released` is only recorded.
- **Managers plugin**:
  - the stop report skips a held stop
  - the review reminder covers held stages
  - the manager flow reads Reviewing while a stage is held for it
- **Agent docs**: `agent-plugin/rules/manager.md`, `worker-of-manager.md` and the `writing-auri-json` skill.
- **The `ai` repo**: `wigley-ai-marketplace/plugins/wigley/auri.json` gains the `review` field on stage `planReady`.

## Preconditions

Each was verified at plan time. `wigley:make` re-runs them before the first group.

- The worktree is on branch `plan-ready-hold` from `origin/main` at `e0b014210`:
  `git -C /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-plan-ready-hold log --oneline -1`.
- The stage `planReady` in `/Users/jonathonwigley/Documents/ai/wigley-ai-marketplace/plugins/wigley/auri.json` has
  `auto: "clearAndMake"` and actions `clearAndMake`, `makeInNewSession`, `openPlan`:
  `grep -n '"planReady"' -A 30 <that file>`.
- managers fills the presenter route with `reviews: true`:
  `grep -n "reviews: true" src/plugins/managers/main/start.ts`, measured at plan time as l.235.
- The manager exemption covers the workflow plugin's risky commands:
  `grep -n workflowMainKey src/plugins/managers/main/manager-exemption.ts`.
- A command run carries the caller:
  `grep -n callerSessionId src/plugins/agent-commands/main/tools.ts`, measured at plan time as l.264.
- The follow-up bullet is present:
  `grep -n "A plan-ready hold for the manager's review" docs/features/followups.md`.

## Docs written ahead

Committed on `plan-ready-hold` in the docs commit named in the Run log. This repo's docs go live only through an app
install from `main`, so no "planned" marks are needed.

- `docs/features/workflow/design.md`
- `docs/features/managers/design.md`
- `docs/features/mailbox/design.md`
- `docs/features/feature-contributions/design.md`
- `agent-plugin/rules/manager.md`
- `agent-plugin/rules/worker-of-manager.md`
- `agent-plugin/skills/writing-auri-json/SKILL.md`
- `README.md`

## Mandatory Reads

- `AGENTS.md` (the repo root, whole): plugin architecture, commands, slots, layouts, demo steps, tests, changelog,
  boundary scan, layer check.
- `docs/features/workflow/design.md` and `docs/features/managers/design.md`: their hold sections, written ahead.

## Design Overview

```
auri.json stage.review ─► workflows-reader (checkReview) ─► build-main: MainStage.review · build-page: PageStage.review
workflow main apply(): foldFlow ─► reviewAfterFold(before, after, signal, spec, reviewer, now) ─► put ─► observers
    reviewer = sessions.presenterOf(worker): route.reviews ? route.presentIn : null      (managers fills the route)
    hold began        ─► mailbox `stage-held` (interrupt) to the reviewer; receipt ─► handOff.takenInTurn
    presenter changed ─► held moves to the new reviewer (fresh stage-held) · no reviewer ─► released
SessionFlow.review { stage, state: held|revising|released, reviewer, subject, heldAt, handOff, note }
    page:     row tag = heldActivity while held · strip "<label> · <word>" · note line while released
    managers: stop report skips a held stop · review reminder lists held stages · manager flow reads Reviewing
manager commands (run_command, target = the worker):
    workflow.approveReview     ─► ends the hold, runs the approve action (default Clear & make)
    workflow.sendBackReview    ─► revising; worker gets `stage-sent-back`; its next idle turn end holds again
    workflow.handReviewToUser  ─► released with the note
user's Clear & make / Make in new session ─► ends the hold (override), records `stage-released`, runs the action
```

### Decisions (forms 1796589912-a559ebc4, 1796590201-48bac7e4, 1796590944-fb5b5122)

- **What is held.** A stage the workflow declares `review` on. The core names no plan. Held only while the worker
  has a reviewer: a presenter route with `reviews: true`.
- **A worker with no manager** is never held. It reads "ready to make" and counts down, as today.
- **Survives a stop.** A held plan outlasts a stopped manager process and an app restart. It ends only through the
  manager's commands, the user's override, an unlink that leaves the worker with no reviewer, or the worker leaving
  the stage. This differs from held forms, which release on a manager stop (R36.3);
  forms are not changed.
- **Manager actions**, all three are commands run through `run_command` (form 3, settled by the reviewer from the
  AGENTS.md rule "a new agent ability is a new command, never a new tool"):
  - approve: Clear & make by default, Make in new session on request
  - send back with a note, at most 2 per plan, counted per rendered subject (the plan file)
  - hand to the user with a note
- **Side bar row.** While held, the tag is "plan approval", tone `idle`, with no emphasis (form 3). The side bar has
  no buttons (form 1 note). While revising, the tag is "revising", tone `idle`.
- **Workflow strip:**
  - held: "Make · plan approval"
  - revising: "Make · revising" (form 3)
  - released: "Make · ready"
  - every stage action stays, as the user's override
  - no countdown runs while a review record exists
- **The manager's note to the user** when the manager hands a plan over: NOTE-PLACE (form 3 Q2, pending).
- **Hand-off to the manager.** `stage-held` interrupts the manager and names the plan file. A held stop sends no
  `worker-stopped`. The stop report waits up to 2 s for the worker's turn-end fold to land, then skips if held.
- **Manager flow** reads Reviewing while it holds a worker's stage. The review reminder names held stages. Workflow
  opens its flows only after `ready`, which waits on managers' `firstBasesSet`, so `workflow.flows` is empty when
  `reminder.seed()` runs: after seed, a held stage whose `heldAt` is earlier than the reminder's creation is named as
  soon as it lands in `workflow.flows`, whatever its `takenInTurn` [04].
- **The tag is logged.** The page logs `[workflow] <row name> tag <word>` when a row's tag changes [03], so the
  managers self-test's held tag is asserted by text in 07; 04's group asserts `shows planReady` and the skipped stop
  report, which need no page change, and keeps its wave.
- **Restart.** A turn that ended while the app was closed is held on restart.
- **Takeover** moves the hold to the new manager with a fresh `stage-held`. An unlink releases it with no countdown.
- **Demo runs.** While the managers demo runs, the workflow ignores presenter-route changes, so the demo cannot
  release real holds. A worker entering a reviewed stage during the demo waits with no countdown; when the demo ends
  it is held, or counts down when it has no reviewer [02].
- **A failed approval** (the action does not run, or throws) puts the hold back, and the manager's command is
  refused saying the worker is still held [02].
- **A lost hand-off.** A held stage whose `stage-held` the mailbox refused or dropped is named by the manager's next
  review reminder [04].
- **Old command.** The manager's old `workflow.<wf>-clearAndMake` run on a held worker counts as an approval with
  that action.
- **The user's override** records a `stage-released` mailbox event for the manager (record-only, never interrupts:
  managers/D20).

### Out of scope

These remain their own follow-ups in `docs/features/followups.md`:

- "A worker's stop as a decision gate"
- "Result checks on a worker's stop"
- "A look sign-off gate in make"
- making mailbox event kinds a registration

### Declaration shape (pinned)

```json
"review": {
  "heldActivity": { "word": "plan approval", "tone": "idle" },
  "revisingWord": "revising",
  "subject": "{plan.file}",
  "approve": ["clearAndMake", "makeInNewSession"],
  "sendBacks": 2
}
```

`subject` is optional. Every other field is required.

## File Structure

### Shared names (exact; every task uses these words)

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
  reviewer: string | null;            // the reviewing row id; null once released
  subject: string;                    // rendered at hold time; '' for none
  heldAt: number;
  handOff: { messageId: number; takenInTurn: number | null } | null;
  note: { text: string; from: string } | null;
}
// SessionFlow gains:  review: StageReview | null;  reviewSendBacks: Readonly<Record<string, number>>;
export interface MainStageReview {
  subject(flow: SessionFlow): string;
  approve: readonly string[];         // declared action ids, the default first
  sendBacks: number;
}
// MainStage gains:  review?: MainStageReview;
export interface PageStageReview { heldActivity: RowActivity; revisingWord: string }
// PageStage gains:  review?: PageStageReview;
export function isHeldForReview(flow: SessionFlow): boolean;      // flow.review?.state === 'held'
export function stageStatusText(stage: PageStage, flow: SessionFlow): string;
// WorkflowChannel.invoke.runAction arg gains:  callerSessionId: string | null
// WorkflowSelfTestHooks gains:  addSample(id: 'small' | 'medium' | 'large' | 'spike'): Disposable;
//   implemented in workflow main/start.ts as addDeclared(sampleDeclared(id)) [01]; managers' self-test uses it [04]

// src/plugins/workflow/declared/templates.ts
export interface TemplateContext { planFile: string | null }
export function renderTemplate(template: string, flow: SessionFlow, context?: TemplateContext): string;

// src/plugins/workflow/declared/build-main.ts
export function buildMainWorkflow(
  workflow: DeclaredWorkflow,
  deps: { planFold: PlanFold; paths: Pick<Paths, 'join'> },
): MainWorkflow;

// src/plugins/workflow/main/review-fold.ts  (pure)
export function reviewAfterFold(
  before: SessionFlow, after: SessionFlow, signal: WorkflowSignal,
  spec: MainStageReview | null, reviewer: string | null, now: number,
): SessionFlow;

// src/plugins/workflow/main/stage-reviews.ts
export type ReviewOutcome = { ok: true; text: string } | { ok: false; refusal: string };
export interface StageReviews {
  afterFold(before: SessionFlow, after: SessionFlow, signal: WorkflowSignal): SessionFlow;
  folded(before: SessionFlow, after: SessionFlow): void;
  opened(flow: SessionFlow): void;
  reviewersChanged(): void;
  acted(sessionId: string, callerSessionId: string | null): void;
  approve(callerId: string, sessionId: string, action: string | null): Promise<ReviewOutcome>;
  sendBack(callerId: string, sessionId: string, note: string): Promise<ReviewOutcome>;
  handToUser(callerId: string, sessionId: string, note: string): ReviewOutcome;
}
export function createStageReviews(deps: StageReviewsDeps): StageReviews;

// src/plugins/mailbox/contract.ts  (EVENT_KINDS += 'stage-held', 'stage-sent-back', 'stage-released')
| { kind: 'stage-held'; workerRowId: string; workflow: string; stage: string; word: string; subject: string; sendBacksLeft: number }
| { kind: 'stage-sent-back'; reviewerRowId: string; stage: string; word: string; subject: string; note: string; sendBacksLeft: number }
| { kind: 'stage-released'; workerRowId: string; stage: string; by: 'user' }
// 'review-reminder' data gains:  stages: readonly { workerRowId: string; stage: string; subject: string }[];
```

The workflow manifest's three commands (`runsIn: 'main'`, `targets: true`, risky, so the manager exemption runs them
with no Allow; the target is the worker):

- `approveReview` — `arg: 'string'`: the action id, `''` for the default
- `sendBackReview` — `arg: 'string'`: the note
- `handReviewToUser` — `arg: 'string'`: the note

Every refusal names its reason:

- not held for the caller: no review record, the state is not `held`, or the reviewer is not the caller
- an unknown action, listing the ids
- the worker is busy: "approve once its turn ends"
- an empty note
- send-backs used: "2 of 2 used: approve it or hand it to the user"

### Existing files modified

The task that owns each file is in brackets.

- `src/contracts/contributions.ts`, `src/shared/contributions-schema.ts` — the declaration [01]
- `src/contracts/presenter-route.ts` — the `reviews` comment widens to held stages [01]
- `src/plugins/workflow/contract.ts`, `flow.ts`, `main/flow-store.ts` — the shapes and saving [01]
- `src/plugins/workflow/declared/workflows-reader.ts`, `templates.ts`, `build-main.ts`, `build-page.ts`,
  `fixtures/sample-auri.json` — reading the declaration, `{plan.file}` [01]
- `src/plugins/workflow/main/start.ts` — the `buildMainWorkflow` call sites and `selfTestHooks.addSample` [01], so 01
  compiles alone; the engine wiring in it is 02's
- compile-only edits by 01, replaced by the owning task: `workflow/page/start.ts` passes `callerSessionId: null`
  [03 owns], `managers/main/review-reminder.ts` sends `stages: []` [04 owns], and the tests that build a full
  `SessionFlow` or call `buildMainWorkflow` (`board/main/board-rows.test.ts`, `auto-compact/main/start.test.ts`,
  `build-main.test.ts`, `sample-large.test.ts`, `sample-workflows.test.ts`, `plan-capability.test.ts`) [01]
- `src/plugins/mailbox/contract.ts`, `src/plugins/mailbox/main/policy.ts` — the three kinds [01]
- `src/plugins/workflow/main/start.ts`, `manifest.ts`, `declared/actions.ts`, `declared/countdown.ts` — the engine
  wiring, the commands, the override, the countdown pause [02]
- `src/plugins/workflow/page/workflow-view.ts`, `page/start.ts`, `layouts/layout.d.ts`, `layouts/default/layout.js`,
  `layout.css`, `declared/preview.ts`, `page/sample-demo-steps.ts` — the look [03]; also `workflow/contract.ts`
  (`PageWorkflow.runAction` gains the caller) and `declared/build-page.ts` (`PageBuildDeps.runAction`) with
  `build-page.test.ts`, after 01's edits to them in wave 1
- The default strip draws a stepper stage's status as the step's progress word, so held reads "Make · plan
  approval" and revising "Make · revising" through the step trail [03]; released shows the stage as today.
- `src/plugins/managers/main/stop-reports.ts`, `review-reminder.ts`, `manager-flow.ts`, `start.ts`,
  `selftest-script.ts` — the managers side [04]
- `CHANGELOG.md`, `docs/features/followups.md` — [06], the doc re-read

### New files

- `src/plugins/workflow/main/review-fold.ts` — the pure fold step. It is kept apart from `flow.ts` because it needs the
  reviewer and the stage spec, which the pure fold does not see. [02]
- `src/plugins/workflow/main/stage-reviews.ts` — the runtime. It holds hand-offs, receipts, reviewer changes, the three
  decisions and the override. [02]
- Tests beside each: `review-fold.test.ts`, `stage-reviews.test.ts`. [02]

### Other repo

- `/Users/jonathonwigley/Documents/ai/wigley-ai-marketplace/plugins/wigley/auri.json` — the `review` field [05]. It is
  pushed after the app's `main`, so an app built from `main` knows the field first.

### Boundary rules

- Workflow depends on `sessions` (already) and on `mailbox` (new in `dependsOn.main`; no cycle).
- managers reads `workflow.flows` and names no workflow internals beyond `SessionFlow.review` and `isHeldForReview`.
- No plugin names "plan" in the hold's code. The word comes from the declaration.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 02 → 06 → 07

### Wave 1
- [ ] [Declaration, shapes, saving and mailbox kinds](01-declaration-and-shapes.md)

### Wave 2
- [ ] [Workflow hold engine and manager commands](02-hold-engine-and-commands.md) — after 01
- [ ] [Held look: row tag, strip, note, preview](03-held-look.md) — after 01
- [ ] [Managers: stop report, reminder, Reviewing](04-managers-side.md) — after 01
- [ ] [wigley plugin declaration](05-wigley-declaration.md) — after 01

### Wave 3
- [ ] [Doc re-read and changelog](06-doc-re-read.md) — after 02, 03, 04, 05

### Wave 4
- [ ] [Final verification](07-final-verification.md) — after 06

## Run log
