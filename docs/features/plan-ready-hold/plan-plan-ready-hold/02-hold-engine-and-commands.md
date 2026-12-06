# 02 — Workflow hold engine and manager commands

Status: not started
Type: Task
Rung: deep · crosses lifecycle (app restart, presenter-route changes, the demo run), async mail hand-offs and receipts, and races between a manager's command and the user's override
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/workflow/main/review-fold.ts` · test `src/plugins/workflow/main/review-fold.test.ts`
- create `src/plugins/workflow/main/stage-reviews.ts` · test `src/plugins/workflow/main/stage-reviews.test.ts`
- modify `src/plugins/workflow/main/start.ts` — the engine wiring and the three command handlers (01 already changed its
  `buildMainWorkflow` call sites and added `addSample`; this task leaves those as they are)
- modify `src/plugins/workflow/manifest.ts`
- modify `src/plugins/workflow/declared/actions.ts` · test `src/plugins/workflow/declared/actions.test.ts`
- modify `src/plugins/workflow/declared/countdown.ts` · test `src/plugins/workflow/declared/countdown.test.ts`
- modify `src/plugins/workflow/main/engine-fakes.test-support.ts` — a mailbox fake, and `presenterOf` and
  `onPresenterChanged` on the sessions fake
- test `src/plugins/workflow/main/start.test.ts`

Not in this task: `src/plugins/workflow/page/start.ts` belongs to 03, which passes `callerSessionId` from the page's
action command (`workflow.<wf>-<action>` and `stageAction`) into `runAction`. Until 03 lands, the page passes `null`
(01's compile-only edit), so every stage-button run reads as the user's. That is the override, which is the right
reading for a click.

Consumes (← 01, word for word):
- `StageReview`, `StageReviewState`, `SessionFlow.review`, `SessionFlow.reviewSendBacks`, `MainStageReview`,
  `MainStage.review`, `isBusy` (existing) — `src/plugins/workflow/contract.ts`
- `WorkflowChannel.invoke.runAction(arg: { sessionId: string; action: string; callerSessionId: string | null })` ← 01
- the mailbox kinds `stage-held`, `stage-sent-back`, `stage-released` and their `EventData` — `src/plugins/mailbox/contract.ts` ← 01
- `ReviewDecl` (`heldActivity.word`, `revisingWord`) on `StageDecl.review` — `src/contracts/contributions.ts` ← 01
- existing: `MailboxMainExports.send`, `MailboxMainEvents.receipt`, `Receipt`, `mailboxMainKey`; `demoRunSlot`
  (`src/plugins/demo/contract.ts`, a value slot whose `running` says whether the demo runs);
  `SessionsMainExports.presenterOf`, `onPresenterChanged`, `label`; chat's `turnStarted` event
  (`{ sessionId, turn }`)

Produces (exact, in the files named):

```ts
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

// src/plugins/workflow/declared/actions.ts
// DeclaredActionsDeps gains:
//   reviewActed(sessionId: string, callerSessionId: string | null): void;
// DeclaredActions:
//   run(sessionId: string, action: string, callerSessionId: string | null): Promise<boolean>;

// src/plugins/workflow/manifest.ts — commands (all runsIn 'main', group 'workflow', targets true, risky true)
approveReview:    { label: 'approve the stage a worker is held at for your review', arg: 'string' }
sendBackReview:   { label: 'send the stage a worker is held at back with a note', arg: 'string' }
handReviewToUser: { label: 'hand the stage a worker is held at to the user with a note', arg: 'string' }
```

`StageReviewsDeps`, internal to this task:

```ts
export interface StageReviewsDeps {
  log: PluginLog;
  clock: Clock;
  flowOf(sessionId: string): SessionFlow | null;
  flows(): readonly SessionFlow[];
  // Writes these fields with no fold, keeping the save time (start.ts's setFlowFields).
  setReview(sessionId: string, patch: Partial<Pick<SessionFlow, 'review' | 'reviewSendBacks'>>): void;
  // The MainStageReview of the flow's stage in its registered workflow; null for none.
  specOf(flow: SessionFlow): MainStageReview | null;
  // The flow's declared workflow and the declaration of its current stage; null when the flow has neither.
  declOf(flow: SessionFlow): { workflow: DeclaredWorkflow; stage: StageDecl } | null;
  // The route's presentIn when the route reviews, else null (sessions.presenterOf).
  reviewerOf(sessionId: string): string | null;
  isDemoRunning(): boolean;
  // sessions.label, else the row id.
  title(rowId: string): string;
  mailbox: Pick<MailboxMainExports, 'send'>;
  onReceipt(listener: (receipt: Receipt) => void): Disposable;
  onTurnStarted(listener: (rowId: string, turn: number) => void): Disposable;
  // actions.run.
  runAction(sessionId: string, shortId: string, callerSessionId: string | null): Promise<boolean>;
}
```

## Decisions

- **Held only while there is a reviewer** (plan.md Decisions): the reviewer is `route.reviews ? route.presentIn :
  null` from `sessions.presenterOf(worker)`. Unlike forms, the reviewer's process need not run. A worker with no
  manager gets no record, and its countdown runs as today.
- **Survives a stop and a restart** (plan.md): a record ends only through the three commands, the user's override,
  leaving the stage, or the reviewer going (released).
- **Commands, not tools** (form 3; AGENTS.md "a new agent ability is a new command, never a new tool"): `targets: true`
  and `risky: true`, so the manager exemption (`manager-exemption.ts`, which already covers `workflow`) runs them with
  no Allow. The target is the worker's row id, and the caller is `callerSessionId`.
- **Restart** (plan.md): a turn that ended while the app was closed folds as a replay through `apply`, so it holds
  like a live fold.
- **Takeover** (plan.md): a held record moves to the new reviewer, with a fresh `heldAt` and a fresh `stage-held`. A
  revising record changes its reviewer only. An unlink releases with no note and no countdown.
- **Demo** (plan.md, OPEN 8 option b): while `demo.run` reads `running`, presenter changes and `opened` leave every
  record as it is. The fold step keeps a record's own reviewer, so a demo cannot release a revising record. When
  `running` turns false, `reviewersChanged()` runs once. Workflow reads the slot through `reads.main: ['demo']`, as
  managers' `reads` does for its slots.
  - **Entry during the demo** (agent's call: `presenterOf` answers with the demo's links while it runs, so the real
    reviewer is unknown): a fold entering a stage that declares `review` writes no record and starts no countdown
    while the demo runs. When `running` turns false, `reviewersChanged()` also re-runs entry for every open flow that
    sits idle on a stage declaring `review` with `review === null` and whose stage was entered while the demo ran:
    held when `deps.reviewerOf` names a reviewer, else the countdown starts as on a normal entry. Test
    `EntryWhileTheDemoRuns_WaitsWithNoCountdown_ThenHoldsOrCountsDownWhenItEnds`.
- **Old command** (plan.md): a declared action run whose caller is the record's reviewer ends the record as the
  reviewer's own decision. No `stage-released` is sent.
- **The user's override** (plan.md; managers/D20): any other run of a main-run action ends the record first. When the
  record had a reviewer, the override sends that reviewer a record-only `stage-released`.
  - "Any other run" means the caller is null (a click or a key) or another session.
  - The hold ends after the action's `enabled` and plan checks pass, and before the action runs. Of two quick runs,
    only the first meets a record, and a run that would do nothing leaves the hold up.
  - `cancelCountdown`, and `openPlan` (which runs in the page), never end a hold.
- **Countdown** (plan.md): none starts while `flow.review !== null`. An entry hold is written in `apply` before the
  observers hear the fold, so the countdown observer sees it. Every write of a record (entry, re-hold, takeover)
  also writes `countdownEndsAt: null`, so a countdown already running stops and the page's Cancel action, which is
  available while `countdownEndsAt !== null`, never shows on a held worker (03 consumes this).
- **Send-backs** count per rendered subject, in `reviewSendBacks[subject]`, capped by `MainStageReview.sendBacks`. A
  claim never resets the count. A new plan folder is a new subject, so it starts at 0 (plan.md).
- **Sending order.**
  - `sendBack` sends the note first and writes `revising` only once the mailbox took it. A refusal leaves the hold
    as it was.
  - `approve` ends the hold, then runs the action. An action that then does not run (resolves false or rejects)
    puts the record back as it was before the approve, so the worker stays held for its manager and its row tells
    the truth (agent's call: a failed approval is no decision).
- **A hand-off the mailbox refuses or drops** is logged, and the record stays held with no hand-off. `opened` sends
  a held record's missing hand-off again, and the reminder (04) names held stages.
- **Labels and words**: `MainStageReview` carries no labels. The hand-off texts read the workflow label, the stage
  label, `heldActivity.word`, `revisingWord` and the action labels from `deps.declOf(flow)`.

## `reviewAfterFold` rules (pure, in order; returns `after` itself when nothing applies)

`R = after.review` (`foldFlow` carries it over from `before`).

1. `R !== null` and any of these holds → `{ ...after, review: null }` (`reviewSendBacks` kept):
   - `after.workflow !== before.workflow`
   - `after.stage !== R.stage`
   - `spec === null`, meaning the stage no longer declares a review
2. `R === null`, the fold entered the stage (`after.stage !== before.stage || after.workflow !== before.workflow`),
   `spec !== null` and `reviewer !== null` → `review: { stage: after.stage, state: 'held', reviewer, subject:
   spec.subject(after), heldAt: now, handOff: null, note: null }`.
3. `R.state === 'revising'`, `signal.type === 'turnEnded'` and `!isBusy(after)`. The flow is in `R.stage` by rule 1.
   - `reviewer !== null` → `{ ...R, state: 'held', reviewer, subject: spec.subject(after), heldAt: now, handOff:
     null, note: null }`
   - `reviewer === null` → `{ ...R, state: 'released', reviewer: null, handOff: null, note: null }`
4. Otherwise `after`.

## Hand-off texts (pinned)

Names used below:
- `<worker>` and `<reviewer>`: `deps.title(rowId)`
- `<wf>`: the declared workflow's `label`
- `<stage>`: the stage's `label`
- `<word>`: `review.heldActivity.word`
- `<revising>`: `review.revisingWord`
- `<cap>`: `sendBacks`
- `<left>`: `max(0, cap - (reviewSendBacks[subject] ?? 0))`, read after any count this send adds
- `<row>`: the worker's row id

Every request is `from: { app: 'workflow' }`, `important: false`, and `replyTo`, `forwardOf`, `answerBy`,
`onNoAnswer` and `key` null. `refs` is `[{ type: 'file', value: subject }]` when the subject is not `''`, else `[]`.

**`stage-held`**, to `[reviewer]`. Data `{ kind, workerRowId: <row>, workflow: <qualified workflow id>, stage:
<stage id>, word: <word>, subject, sendBacksLeft: <left> }`. Body, lines joined by `\n`:

```
Worker "<worker>" (row <row>) is held at <wf> · <stage> for your review (<word>).
Read <subject>, then do one of these, each with session "<row>":
- approve it: run_command workflow.approveReview with arg "" to run <label of approve[0]><, or arg "<id>" to run <label>, for each further approve id>
- send it back for changes: run_command workflow.sendBackReview with your note as arg (<left> of <cap> send-backs left)
- hand it to the user: run_command workflow.handReviewToUser with your note to the user as arg
```

With an empty subject, the second line reads `Do one of these, each with session "<row>":`. The sample Large's
approve line reads: `- approve it: run_command workflow.approveReview with arg "" to run Clear & make, or arg
"makeInNewSession" to run Make in new session`.

**`stage-sent-back`**, to `[<row>]`. Data `{ kind, reviewerRowId: <caller>, stage: <stage id>, word: <revising>,
subject, note, sendBacksLeft: <left> }`. Body:

```
Your manager "<reviewer>" sent <stage> back (<revising>): <note>
Revise <subject> as the note asks, then end your turn: the app holds <stage> for your manager's review again. <left> of <cap> send-backs left.
```

With an empty subject, "Revise <subject>" reads "Revise your work".

**`stage-released`**, to `[<old reviewer>]`, `refs: []`. Data `{ kind, workerRowId: <row>, stage: <stage id>, by:
'user' }`. Body:

```
The user acted on "<worker>" (row <row>) at <wf> · <stage> themselves, so its review ended: nothing waits on you.
```

## Outcomes and refusals (pinned)

Each command handler in `start.ts`:

1. Throws with no target: `Name the worker: run workflow.<command> with session set to the worker's row id.`
2. Throws with no caller: `workflow.<command> runs from a manager's agent, through run_command.`
3. Waits on `ready`, then calls the method.
4. Throws an `Error` carrying a refusal, which run_command hands back to the agent.
5. Logs an ok text.

The handlers map as follows:
- `approveReview` → `approve(caller, target, arg === '' ? null : arg)`
- `sendBackReview` → `sendBack(caller, target, arg)`
- `handReviewToUser` → `handToUser(caller, target, arg)`

The "not held for the caller" checks come first in every method, in this order:

| Case | Refusal |
|---|---|
| no flow, no record, or no spec | `"<worker>" is not held for review: it has no review at its stage.` |
| state `revising` | `"<worker>" is not held for review: it is being revised after a send-back.` |
| state `released` | `"<worker>" is not held for review: it was handed to the user.` |
| reviewer is not the caller | `"<worker>" is held for another manager's review, not yours.` |

Then each method's own checks:

| Method | Case | Result |
|---|---|---|
| approve | action not in `spec.approve` | refusal `"<arg>" is not an action this review approves: use "" or one of <ids joined ", ">.` |
| approve | `isBusy(flow)` | refusal `"<worker>" is busy: approve once its turn ends.` |
| approve | ran | the record is set to null, then `runAction(row, actionCommandShortId(workflow, id), caller)` resolves true → ok `Approved "<worker>": <label> runs.` |
| approve | resolved false | the record is put back as it was; refusal `<label> did not run for "<worker>": the workflow log says why. It is still held for your review.` |
| approve | rejected | the record is put back as it was; refusal `<label> failed for "<worker>": <error text>. It is still held for your review.` |
| sendBack | `note.trim() === ''` | refusal `The note is empty: write what the worker should change.` |
| sendBack | used ≥ cap | refusal `<used> of <cap> used: approve it or hand it to the user` (Large: `2 of 2 used: approve it or hand it to the user`) |
| sendBack | the mailbox refuses | refusal `The note did not reach "<worker>": <mailbox refusal>. It stays held for your review.` |
| sendBack | sent, record unchanged since (same `heldAt`, still held) | write `review: { ...R, state: 'revising', handOff: null }` and `reviewSendBacks[subject] = used + 1` → ok `Sent "<worker>" back with your note (<left> of <cap> send-backs left). It comes back for your review when its turn ends.` |
| sendBack | sent, record changed meanwhile | refusal `The note reached "<worker>", but its review ended meanwhile.` |
| handToUser | `note.trim() === ''` | refusal `The note is empty: write what the user should know.` |
| handToUser | ok | write `review: { ...R, state: 'released', reviewer: null, handOff: null, note: { text: note.trim(), from: <reviewer title> } }` → ok `Handed "<worker>" to the user with your note.` |

The note is sent trimmed.

## Runtime behaviour

**Fold step.** `start.ts`'s `apply` becomes:
1. `folded = foldFlow(...)`
2. `after = reviews.afterFold(before, folded, signal)`
3. the existing put, claim and run-log steps on `after`, then `tellFolded` and `runWriter.folded`
4. `reviews.folded(before, after)`

`afterFold` calls `reviewAfterFold(before, after, signal, deps.specOf(after), reviewer, clock.now())`. The `reviewer`
argument is:
- `after.review.reviewer`, while the demo runs and `after` holds a record
- `deps.reviewerOf(after.sessionId)` otherwise

GIVEN a worker with a reviewing route WHEN a live or replayed fold enters a stage declaring `review` THEN the flow is
held for the reviewer, and no countdown starts.

GIVEN the same with no route, or a route whose `reviews` is false THEN no record is written, and the countdown runs as
today.

**Hand-off.** `folded(before, after)` sends `stage-held` when `after.review` is held with `handOff === null`, and
`before.review` was null, not held, or had another `heldAt`. Once `send` resolves ok, `handOff` becomes `{ messageId,
takenInTurn: null }`, if the record is still held with the same `heldAt` and reviewer. Then:
- the send's `receipts` promise and every `mailbox.receipt` event (`deps.onReceipt`) set `takenInTurn` when all of
  these hold:
  - the receipt's `messageId` is the hand-off's
  - its `rowId` is the record's reviewer
  - it is not a copy
  - `takenInTurn` is still null
- the turn it sets:
  - `delivered` with a `turn` → that turn
  - `read` → the reviewer's latest turn from `onTurnStarted`, when one is known
  - any other state sets nothing; `dropped` is logged with its reason

GIVEN the mailbox refuses the hand-off THEN the line `stage hand-off not sent to <reviewer>: <refusal>` is logged and
the record stays held with `handOff: null`.

**`opened(flow)`**, called by `openFlow` after the observers and the base fold, on `store.get(sessionId)`:
- does nothing while the demo runs
- for a held or revising record, applies the reviewer re-check below
- then a held record with `handOff === null` sends its hand-off

**`reviewersChanged()`**, run on `sessions.onPresenterChanged` under `whenReady`, and once when `demo.run`'s `running`
turns false:
- does nothing while the demo runs
- otherwise runs the reviewer re-check for every open flow with a held or revising record

The re-check sets `new = deps.reviewerOf(sessionId)`:

| Record | `new` | Result |
|---|---|---|
| held or revising | same as the record's | unchanged |
| held or revising | null | `{ ...R, state: 'released', reviewer: null, handOff: null, note: null }`, logged |
| held | another row | `{ ...R, reviewer: new, heldAt: now, handOff: null }`, then a fresh `stage-held` to `new` |
| revising | another row | `{ ...R, reviewer: new }`, no mail |

**`acted(sessionId, caller)`**, called by `actions.run` through `reviewActed`:

| Record | Caller | Result |
|---|---|---|
| none | any | nothing |
| any state | the record's reviewer (not null) | review null, logged as the reviewer's approval, no mail |
| any state, reviewer not null | null or another session | review null, `stage-released` to the old reviewer |
| released (reviewer null) | null or another session | review null, no mail |

**`actions.ts`.** `run(sessionId, action, callerSessionId)`. After the `enabled` and `lacksPlan` checks pass, and before
`runDeclared`, it calls `deps.reviewActed(sessionId, callerSessionId)`. `cancelCountdown` returns before reaching it.
`start.ts` passes the channel arg's `callerSessionId` to it. The countdown's auto run passes `null`, and `approve`
passes the caller, whose record is already null.

**`countdown.ts`.** `startCountdown`'s condition gains `flow.review === null`. The module comment names the rule.

**`manifest.ts`:**
- `dependsOn.main` gains `'mailbox'`
- `reads.main` becomes `['demo']`
- the three commands, as in Produces
- the header comment gains one sentence: "`approveReview`, `sendBackReview` and `handReviewToUser` are a manager's
  decision on a stage its worker is held at for review (plan-ready hold), run through `run_command` with the worker
  as the session."

**`start.ts` wiring:**
- `WorkflowApi`'s events gain `QualifiedEvents<'mailbox', MailboxMainEvents>`
- `mailbox = api.dependency(mailboxMainKey)` and `demoRun = api.state.read(demoRunSlot)`
- `createStageReviews` is built after `actions`. The two reach each other through late-bound lambdas: `runAction` →
  `actions.run`, `reviewActed` → `reviews.acted`.
- `reviewerOf` reads `sessions.presenterOf(id)`: `route !== null && route.reviews ? route.presentIn : null`
- `specOf` finds the flow's stage in `workflowOf(flow)?.stages`
- `declOf` reads `enabled.workflowOf(flow)` and its stage with `flow.stage`
- `setReview` is `setFlowFields`
- `title` is `sessions.label(id) ?? id`
- `onReceipt` is `events.on('mailbox.receipt', …)`, and `onTurnStarted` is `events.on('chat.turnStarted', …)`
- `sessions.onPresenterChanged(() => void whenReady(() => reviews.reviewersChanged(), undefined))`
- `demoRun.on`: a change from running to not running calls `reviewersChanged()` under `whenReady`

## Tests

- `review-fold.test.ts` — `reviewAfterFold_Rules`, one row per case:
  - entering with a reviewer holds
  - entering with no reviewer, and entering a stage with no spec, return `after` itself
  - leaving the stage, a workflow change, and a spec gone each clear the record and keep `reviewSendBacks`
  - revising, then an idle `turnEnded` with a reviewer, holds again with a new `heldAt` and a re-rendered subject
  - the same with no reviewer releases
  - revising, then a `turnEnded` while a subagent runs, is unchanged
  - revising, then `planChanged`, is unchanged
  - held, then `turnEnded` in the stage, returns `after` itself (`toBe`)
  - Each row's `now` and subject differ from every other value.
- `stage-reviews.test.ts`, on fakes for every dep:
  - `folded_HoldBegan_SendsStageHeldToTheReviewer`: the whole request for the sample Large, the body in full (an agent
    reads it), then `handOff.messageId` written
  - `HandOff_Refused_KeepsTheHeldRecordAndLogs`
  - `HandOff_Receipt_SetsTakenInTurn`, a table: `delivered` turn 7 → 7; `read` after turn 4 started → 4; `dropped`,
    a copy, another message id and another row each → null; a second receipt after one set it → unchanged
  - `afterFold_Reviewer_RouteOrTheRecordsWhileTheDemoRuns`
  - `ReviewerRecheck_Table`: the four re-check rows, plus "the demo runs → unchanged", through `reviewersChanged` and
    through `opened`
  - `opened_HeldWithNoHandOff_SendsIt`
  - `NotHeldForTheCaller_RefusesEveryMethod`: the four refusals × the three methods
  - `approve_Refusals`: unknown action, busy
  - `approve_DefaultOrNamedAction_EndsTheHoldThenRunsItWithTheCaller`: `null` → `<wf>-clearAndMake`;
    `'makeInNewSession'` → that one; the record is null before `runAction` is called
  - `approve_ActionDidNotRunOrRejected_PutsTheHoldBackAndReportsIt`
  - `sendBack_Table`:
    - an empty note
    - the cap reached: `2 of 2 used: approve it or hand it to the user`
    - a mailbox refusal leaves the record held
    - a send writes `revising` with the count +1 for that subject, and `stage-sent-back` carries the note and
      `sendBacksLeft`
    - another subject counts from 0
    - a record changed during the send is refused
  - `handToUser_EmptyNoteRefused_ElseReleasedWithTheNote`
  - `acted_Table`: the four rows above, with the mail each sends or does not
- `actions.test.ts` — `Run_ReviewActedBeforeAMainRunAction_WithTheCaller`: `clearAndMake` with caller `m1` calls
  `reviewActed('s1', 'm1')` before `clear`; `cancelCountdown` and a disabled `clearAndMake` call it not at all. The
  existing rows pass `null` as the caller.
- `countdown.test.ts` — the `$name starts no countdown` table gains "a fold into planReady with a review record".
- `start.test.ts`, the hook-up proved once per path, on a fake mailbox and a sessions fake whose `presenterOf` the
  test sets:
  - `ReviewStage_FoldIn_HoldsSendsStageHeldAndStartsNoCountdown`, with `autoStart` listing the workflow
  - `ReviewStage_NoReviewer_CountsDownAsBefore`
  - `Restart_SavedHeldRecordWhoseReviewerWent_IsReleasedAtOpen`
  - `PresenterChanged_WhileTheDemoRuns_LeavesTheRecord_ThenRechecksWhenItEnds`
  - `ApproveReviewCommand_HeldForTheCaller_EndsTheHoldAndRunsClearAndMake`
  - `ApproveReviewCommand_NoTarget_Throws`
  - `RunAction_UsersClearAndMakeOnAHeldWorker_SendsStageReleased`

## Done when

`npm run typecheck` and `npm run lint` pass, the layer check included, with `mailbox` in `dependsOn.main` and `demo`
in `reads.main`. The test gate runs the tests above. Live checks of the hold (row tag, strip, the manager's turn) are
in the final verification task.

## Commit

One commit for the group: "Workflow: hold a reviewed stage for the worker's manager, with approve, send-back and
hand-to-user commands and the user's override".
