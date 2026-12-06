# 03 — Held look: row tag, strip, note, preview

Status: not started
Type: Batch
Rung: hard · many parts that read one record: the row tag and its log line, the strip's step word, the countdown, the note line, the caller threaded through the page's command path, the preview and demo samples, and a look sign-off that gates the rest
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/workflow/page/workflow-view.ts` — the tag log, the step word, the countdown rule, the note, `runFor`'s caller
- modify `src/plugins/workflow/page/start.ts` — the caller from each command run to `runAction`
- modify `src/plugins/workflow/layouts/layout.d.ts` — `StripInput.note`, the strip's part list
- modify `src/plugins/workflow/layouts/default/layout.js` — the note line
- modify `src/plugins/workflow/layouts/default/layout.css` — the note line
- modify `src/plugins/workflow/declared/preview.ts` — `sampleStageReview`, the review samples
- modify `src/plugins/workflow/page/sample-demo-steps.ts` — the Large step's review beats
- modify `src/plugins/workflow/contract.ts` — `PageWorkflow.runAction` gains the caller (not in plan.md's list for 03; see Decisions, The caller)
- modify `src/plugins/workflow/declared/build-page.ts` — `PageBuildDeps.runAction` and the page half's `runAction` pass the caller (same note)
- test `src/plugins/workflow/page/workflow-view.test.ts`
- test `src/plugins/workflow/page/start.test.ts`
- test `src/plugins/workflow/layouts/default/layout.test.ts`
- test `src/plugins/workflow/page/sample-demo-steps.test.ts`
- test `src/plugins/workflow/declared/build-page.test.ts` — the preview rows and the caller row

`page/demo-steps.ts` (the `workflow.engine` step) and `main/demo-steps.ts` do not change: the Large step is the one
that reaches `planReady`, and its session is the existing sample session `workflow.large`.

Consumes:
- `SessionFlow.review: StageReview | null` ← 01
- `StageReview` (`stage`, `state`, `reviewer`, `subject`, `heldAt`, `handOff`, `note: { text: string; from: string } | null`) and `StageReviewState` ← 01
- `PageStage.review?: PageStageReview`, `PageStageReview { heldActivity: RowActivity; revisingWord: string }` ← 01
- `stageStatusText(stage: PageStage, flow: SessionFlow): string`, with `statusLine` read through it ← 01
- `shownRowActivity(stage, flow)` reading the record: held gives `heldActivity`, revising gives `{ word: revisingWord, tone: 'idle', rank: STAGE_ACTIVITY_RANK }`, released and busy as today ← 01
- `WorkflowChannel.invoke.runAction(arg: { sessionId: string; action: string; callerSessionId: string | null })` ← 01; 01 passes `callerSessionId: null` at `page/start.ts` l.239, and this task replaces that
- `review` on stage `planReady` of the sample Large (`sample-auri.json`), so `sampleDeclared('large')` carries it ← 01
- `sampleFlow` defaulting `review: null` and `reviewSendBacks: {}` ← 01
- at runtime only, read through `workflow.flows`: 02 writes the record (held, revising, released), writes `note.from` as the manager's title (`deps.title(reviewer)`, 02 § Outcomes, `handToUser`), and writes `countdownEndsAt: null` while a record exists, so the `Cancel` action (`available` while `countdownEndsAt !== null`, `declared/build-page.ts` l.176, measured at plan time, re-verify) does not show while held. No compile dependency on 02.

Produces:
- `StripInput` gains `note: { from: string; text: string } | null;` in `src/plugins/workflow/layouts/layout.d.ts` (`SidePaneInput` gets it through `extends`)
- `WorkflowView.runFor(sessionId: string, command: string, callerSessionId: string | null): Promise<void>;` in `src/plugins/workflow/page/workflow-view.ts`
- `PageWorkflow.runAction(sessionId: string, command: string, flow: SessionFlow, callerSessionId: string | null): Promise<void>;` in `src/plugins/workflow/contract.ts`
- `PageBuildDeps.runAction(sessionId: string, action: string, flow: SessionFlow, callerSessionId: string | null): Promise<void>;` in `src/plugins/workflow/declared/build-page.ts`
- `export function sampleStageReview(stage: StageId, state: StageReviewState, subject: string, heldAt: number): StageReview;` in `src/plugins/workflow/declared/preview.ts`
- the page log line `<row name> tag <word>` and `<row name> tag cleared`, under the plugin's prefix (`[workflow] …`), in `src/plugins/workflow/page/workflow-view.ts`

## Decisions

Every line number below was measured at plan time on `e0b014210` (the page files are unchanged at `a33f4dad3`); re-verify each before editing, since 01 lands
first and moves some of them.

- **Side bar row tag** (plan.md § Decisions, Side bar row; form 3). 01's `shownRowActivity` already gives the held
  and revising tags. The view sets them through its existing `showRowActivity` (`workflow-view.ts` l.388), so this
  task adds no tag rule. The chip's `onRowLabel` (l.313) reads the same call, so the chip hides its `Make` tag while
  the row says "plan approval" or "revising". The side bar gets no buttons: `ChipInput` does not change, and the
  default chip draws no action.
- **The tag is logged** (plan.md § Decisions, The tag is logged). `showRowActivity` keeps the last word it set per
  session in a new map, `loggedTags`. When the word it sets differs from the kept one, it logs
  `<name> tag <word>`, `<name>` being `deps.nameOf(sessionId)`. When it sets null after a word, it logs
  `<name> tag cleared`. A first null logs nothing. `forget` drops the session's entry. The line covers every row tag
  the view sets (the stage's `rowActivity`, the unseen word, the held and revising words), since 07 and 04 read the
  held one by text: `[workflow] managers-selftest-worker tag plan approval`.
- **The strip's word** (plan.md § Decisions, Workflow strip; form 3). The sample Large's `planReady` is in the
  stepper (slot `make`), and the default strip draws the status line only for a stage outside the stepper
  (`layout.js` l.128–135). So `stageStatusText` alone never reaches the strip for `planReady`: it reaches the side
  pane's status line and a user layout's `statusLine`. To show the word in the strip, the stepper's current step's
  `progress` (`steps`, l.277) becomes the review word, then the stage's `statusProgress`:
  - held: ` · <heldActivity.word>` (Large: the trail reads `Make · plan approval`)
  - revising: ` · <revisingWord>` (`Make · revising`)
  - released, no record, or a record of another stage: no word (`Make`, as today; its mark reads ready)
  A private helper in `workflow-view.ts`, `reviewWord(stage: PageStage, flow: SessionFlow): string | null`, holds the
  rule. It uses 01's rule that a record counts only in its own stage: `stage.review` is set and
  `flow.review.stage === stage.id`. `statusLine` (l.414, l.435) keeps reading 01's `stageStatusText`, so a stage
  outside the stepper and the side pane read `Make · plan approval`, `Make · revising` and `Make · ready`.
- **No countdown while a record exists** (plan.md § Decisions, Workflow strip). The view's `countdown(flow)` (l.293)
  returns null while `flow.review !== null`, whatever its state or stage. The chip, the strip, the tick and the
  `countdown shown in <name>` log line all read it. 02 pauses the countdown in main; this keeps the page from drawing
  one in the gap before main's write lands.
- **Every stage action stays** as the user's override: `actionInputs` and `runFor`'s gate do not change.
- **The manager's note** (plan.md § Decisions, NOTE-PLACE; the recommended choice, form 3 Q2): a line under the
  strip's status, `From <from>: <text>`, shown while the flow's record is `released` with a `note`, in the stage the
  flow is in. `stripInput` (l.403) sets `note` to `flow.review.note` when `reviewWord`'s stage rule holds,
  `flow.review.state === 'released'` and `flow.review.note !== null`; else null. `baseStripInput` (l.427) sets null.
  The worker leaving the stage ends the line, since the record then names another stage. The side pane does not draw
  it. If the user answers NOTE-PLACE with another place, this decision is redrafted before the run.
- **The note line's look.** The default strip draws it last, after the Headless chip, as
  `kit.el(strip, 'div', 'workflow-strip-note', 'From ' + input.note.from + ': ' + input.note.text)`. Its CSS rule,
  under `[data-layout-owner='workflow']`, gives it `flex-basis: 100%` so it wraps to its own line, the strip's
  `--wg-text-12`, and the status line's colour `var(--wg-fg-secondary)`. Read `DESIGN.md` § Type and § Colour first:
  a new value goes where it says. The text is drawn as text, never markdown.
- **The caller** (plan.md § Shared names: `runAction` gains `callerSessionId`). A manager that runs a declared action
  (`workflow.<wf>-clearAndMake`) or `workflow.mainAction` through `run_command` must reach main as itself, so the old
  command counts as an approval (plan.md § Decisions, Old command). A user's press or key reaches main as null. The
  caller travels in the command run's `CommandSessions`, never in the arg, so the `stageAction` arg schema in
  `manifest.ts` (02's file) does not change:
  - `page/start.ts` `registerActions`' handler (l.270) and `runOnSelected` (l.397) read `callerSessionId` from their
    context and pass it to `runOnTarget` / the stage action run.
  - Both run `workflow.stageAction` through
    `runLogged(workflowStageActionCommand.id, log, () => api.commands.runFor(workflowStageActionCommand.id, { sessionId,
    action }, { callerSessionId }))` when a caller is set, and through `runKey` as today when none is. `runLogged` is
    the helper `runKey` already uses (`src/shared/page/layout-host/base-kit.ts` l.193): a throw at the call logs
    `command <id> failed: <text>`, and a rejection is logged by the command core, so both paths fail the same way.
  - The `stageAction` handler (l.434) reads `callerSessionId` from its context and calls
    `view.runFor(arg.sessionId, arg.action, callerSessionId ?? null)`.
  - `view.runFor` passes it to `workflow.runAction(sessionId, spec.command, flow, callerSessionId)` (l.874). The
    preview and the two engine toggles ignore it.
  - `buildPageWorkflow`'s `runAction` (`build-page.ts` l.76) passes it to `deps.runAction`, and `openPlan` ignores it.
  - `page/start.ts`'s `runAction` (l.238–239) sends `{ sessionId, action, callerSessionId }` on the channel.
  - `cancelCountdown` (l.436) runs through `runOnTarget` with the caller too.
  This touches `PageWorkflow.runAction` in `contract.ts` and `PageBuildDeps.runAction` in `build-page.ts`, which
  plan.md names as 01's files. The new parameter is added last, so an existing `runAction` that takes three
  parameters (`page/start.test.ts` l.397, the test stubs) still type-checks.
- **Preview samples** (`declared/preview.ts`). `previewFlows` keeps one sample per stage, in stage order. After the
  sample of each stage whose declaration has `review`, it adds three samples of that stage, idle, with
  `countdownEndsAt: null`, each with `review: sampleStageReview(stage.id, <state>, <plan file>, now)`, in the order
  held, revising, released. `<plan file>` is the sample plan's folder joined with `planFileName(<the workflow's
  planFormat>)` (`src/plugins/workflow/plan/read-plan.ts`), the same rule 01's `{plan.file}` uses, and `''` with no
  plan. Never write `'plan.md'` by hand: one rule decides the subject.
- **`sampleStageReview`** gives `{ stage, state, reviewer, subject, heldAt, handOff: null, note }`. `reviewer` is
  `'sample-manager'` for held and revising and null for released. `note` is null for held and revising, and for
  released it is (pinned copy):
  `{ from: 'Docs manager', text: 'Two tasks edit one file. Pick which task owns it, then make.' }`.
  The demo beats use the same helper, so the samples hold one truth.
- **Demo beats** (`sample-demo-steps.ts`, the Large step at l.233). The beats become, in this order: `Interview`
  (as today), `Ready to make`, `Plan approval`, `Revising`, `Handed to you`, `Closed` (as today). The four new beats
  are `planReady`, `turnRunning: false`, `countdownEndsAt: null`, the plan at `{ checked: 0, reviewRounds: 0 }`, and
  `review` null, held, revising and released (`sampleStageReview` with the demo plan's file and `clock.now()` of the
  page services). The demo plan's file is its folder (`plan-daily-quests`) joined with `planFileName(<the sample
  Large's planFormat>)`, as in the preview. So the four beats differ only in the record, and none shows a countdown.
  `largeBeat` gains a `review` parameter for this. The caption becomes:
  `'Large workflow: a planned feature from primer to plan, held for a manager's approval when one reviews it, then make, review and close'`.
  `Ready to make` is the reference look for the sign-off step.
- **Doc comments.** The `WorkflowViewDeps` / `WorkflowView` comment (l.82–125) gains the tag log, the countdown
  rule, the step word, the note and `runFor`'s caller. `layout.d.ts`'s header (the `strip` bullet) and the
  `StripInput` comment gain the note: "`note` is the note a reviewer left when it handed the stage to the user, while
  the flow is released in that stage, else null; `default` draws it last, on its own line, as `From <from>: <text>`."
  `layout.js`'s header comment names the note line.
- **User layouts.** The user's `settings.json` picks no `workflow` layout (measured at plan time, re-verify with
  `python3 -c "import json;print(json.load(open('/Users/jonathonwigley/.config/wigley-ai-gui/settings.json')).get('workflow'))"`),
  so the `default` change reaches the user's screen. If it now picks one, apply the note line to that layout too and
  name it in the report (`AGENTS.md`, the paragraph on a user's request to change the look).

## Behaviour

GIVEN the sample Large in `planReady`, idle, held WHEN the view draws the row THEN the row's activity is `plan approval` in tone `idle` with no emphasis, the chip draws no `Make` tag, and the log reads `proj tag plan approval`
GIVEN that row WHEN the same flow draws again THEN no new tag line is logged
GIVEN the held row WHEN the record becomes revising, then a turn starts, then the record becomes released THEN the log reads `proj tag revising`, `proj tag cleared`, `proj tag ready to make`, in that order
GIVEN a held flow in `planReady` WHEN the strip draws THEN its current step reads `Make` with progress ` · plan approval`, and `note` is null
GIVEN a revising flow WHEN the strip draws THEN the current step's progress is ` · revising`
GIVEN a released flow with a note from `Docs manager` WHEN the strip draws THEN the step has no word, `note` is `{ from: 'Docs manager', text: … }`, and the default layout draws `From Docs manager: Two tasks edit one file. Pick which task owns it, then make.` as the strip's last part
GIVEN a released record whose `stage` is `planReady` WHEN the flow moves to `make` THEN the strip draws no note
GIVEN a flow with `countdownEndsAt` set and a record in any state WHEN the chip and strip draw THEN both show no countdown, no tick is armed, and no `countdown shown in proj` line is logged
GIVEN a flow with `countdownEndsAt` set and no record WHEN they draw THEN the countdown shows, as today
GIVEN a manager runs `workflow.wigley-large-clearAndMake` on a worker through `run_command` WHEN it reaches the channel THEN `runAction` carries `callerSessionId` the manager's row id
GIVEN the user clicks Clear & make, or presses `ww` WHEN it reaches the channel THEN `callerSessionId` is null
GIVEN the sample Large WHEN the layout preview steps through it THEN the `planReady` sample is followed by its held, revising and released samples, and only the first of the four runs a countdown
GIVEN the demo's Large step WHEN its beats show THEN they read Interview, Ready to make, Plan approval, Revising, Handed to you, Closed

## Steps

The look is signed off before the rest of this task is built on it (plan.md, the rule for looks; `deciding.md`: a new
look is shown before it is applied).

This task runs as two worker runs, because a worker cannot ask the user:
- The first run does step 1 and the captures of step 2, then stops. It commits nothing: its changes stay in the
  worktree. It reports the eight absolute PNG paths and leaves Status `in progress`.
- `wigley:make`'s main agent sends the sign-off form of step 2.
- On the sign-off pick, `wigley:make` starts the second run with the answer. It does step 3 on top of the first
  run's changes, and makes the group's one commit. A send-back starts a run that changes step 1 and captures again.

1. **The look.** Build the row tag's word path, the strip's step word, the countdown rule, `StripInput.note` with the
   default layout's note line and CSS, `sampleStageReview`, and the Large step's demo beats. Run `npm run typecheck`.
   Done when: typecheck passes and the demo's Large step shows each new beat.
2. **The look sign-off.** Capture the first real render, then stop for the user's sign-off:
   - Start a drive run (`/Users/jonathonwigley/Documents/wigley-ai-gui/.agents/skills/drive/SKILL.md`) from this
     worktree. `resize` it to the live app's window size: read the running Auri window's size, measured at run time.
   - Start the demo (`key Space d d`), go to step `workflow.large` (`demo.goTo` with arg `workflow.large`), and step
     its beats with `demo.next`.
   - At each of the beats `Ready to make` (the reference), `Plan approval`, `Revising` and `Handed to you`, take two
     element screenshots with `screenshot <name> <selector>`: the demo session's side bar row, and the strip
     (`[data-layout-owner='workflow'].workflow-strip`). Confirm each selector with `query` first. Name them
     `ready-row`, `ready-strip`, `held-row`, `held-strip`, `revising-row`, `revising-strip`, `released-row`,
     `released-strip`.
   - Check each PNG is cropped tight to the element and in real 2x pixels: its pixel size is twice the element's CSS
     box from `query`.
   - `quit` the drive run, then end the first worker run: report the eight absolute paths to the run's main agent.
     The main agent sends one form question titled `Plan approval look`,
     with `look: { sign_off: <n> }`, `<n>` being the choice that approves the look. The question shows each state's
     row and strip beside the reference `Ready to make` row and strip, per the `forms` skill's look rules
     (`/Users/jonathonwigley/Documents/wigley-ai-gui/agent-plugin/skills/forms/SKILL.md`). Recommend approve.
   Done when: the user picked the sign-off choice. A send-back changes step 1 and repeats this step; nothing in step 3
   starts before the sign-off.
3. **The rest.** The tag log line, the caller path, the preview samples, the doc comments and every test below.

## Tests

- `workflow-view.test.ts`:
  - new `rowTag_EachChange_LogsOnce` (it.each over a flow sequence): held → `proj tag plan approval`; the same held
    flow again → no line; revising → `proj tag revising`; a turn running → `proj tag cleared`; released →
    `proj tag ready to make`; a first idle flow with no tag → no line. Breaks if the line repeats on every draw, is
    missing on a change, or names the wrong word. Its stage stub gains `review` and a `rowActivity`.
  - new `strip_ReviewRecord_StepWordAndNote` (it.each): no record → progress `''`, note null; held → ` · plan approval`,
    null; revising → ` · revising`, null; released with a note → `''`, the note; released with no note → `''`, null;
    held, its `stage` another id → `''`, null. Each row asserts the current step's `progress` and `note` on the
    drawn strip input.
  - new `rowTag_AfterForget_LogsAgain`: a held row logs `proj tag plan approval`; `forget` of the session, then the
    same held flow drawn again → the line is logged again. Breaks if `forget` leaves the `loggedTags` entry.
  - new `statusLine_ReviewRecord_ReadsStageStatusText` (it.each): the side pane's status line for a held, a revising
    and a released flow in `planReady` reads `Make · plan approval`, `Make · revising` and `Make · ready`. Breaks if
    `reviewWord` replaces `stageStatusText` outside the stepper.
  - new `countdown_ReviewRecord_ShowsNone`: `countdownText` gives `5s`; a held flow draws chip and strip with
    `countdown: null`, arms no tick (`sets` empty), and logs no `countdown shown` line. `Countdown_Generic` stays the
    no-record row.
  - `RunFor_CallsTheFlowsRunAction`: the call becomes `view.runFor('s1', 'b', null)` and the expected call
    `['s1', 'b', flow, null]`; a second run with `'m'` expects `['s1', 'b', flow, 'm']`.
- `start.test.ts`: new `stageAction_CarriesTheCaller` (it.each over `startWithSmallAction`): `workflow.stageAction`
  run with no caller → `ran` holds caller null; run with `callerSessionId: 'm'` → `'m'`. `ran`'s tuple gains the
  caller. A third row runs `cancelCountdown` with `callerSessionId: 'm'` through `runOnTarget` → `'m'`. If the test
  harness's command run cannot carry a caller, report it and assert at `view.runFor` instead.
- `layout.test.ts`: `stripInput` gains `note: null`. New `strip_Note_DrawsLastOnItsOwnLine` (it.each): a note →
  the parts end on `el:workflow-strip-note` reading `From Docs manager: Two tasks edit one file. Pick which task owns
  it, then make.`; null → no such part. `strip_DrawsThePinnedParts` keeps its rows.
- `build-page.test.ts`:
  - `Previews_$workflow.id_OneSamplePerStage`: the Large row's expected stages gain three `planReady` entries right
    after `planReady`; Small's row is unchanged.
  - new `Previews_ReviewedStage_SamplesHeldRevisingReleased`: the three samples after `planReady` hold `review.state`
    held, revising, released, each `countdownEndsAt` null, the released one's note as pinned, and `review.subject`
    the sample plan's folder joined with `planFileName` of the sample Large's `planFormat`.
  - `previewFlows_EverySample_RunsTheCountdownSetting` keeps expecting `['planReady']`: one sample only.
  - new `runAction_DeclaredAction_PassesTheCaller`: `page.runAction('s1', <a declared action>, flow, 'm')` reaches
    `deps.runAction` with `'m'`.
- `sample-demo-steps.test.ts`: `the Large beats show the interview, then the closed run` becomes
  `the Large beats show the interview, the review states, then the closed run`, expecting the six beats' stages and
  `review?.state` (`null`, `null`, `held`, `revising`, `released`, `null`).

## Done when

- `npm run typecheck`, `npm run lint` (layer check: the page imports only workflow's own files and contracts) and
  the tests above pass, through the test gate.
- `npm run selftest -- --plugin demo` passes: the Large step's new beats do not throw.
- The look sign-off in step 2 holds the user's approval pick.
- The held tag line by text, the strip and the note in a real hold are checked live in the final verification task
  (07).

## Commit

One commit for the group, in wigley-ai-gui: "Workflow: draw the review hold — plan approval tag, strip word, the
manager's note, no countdown while held, and the caller on every action run".

## Proof
