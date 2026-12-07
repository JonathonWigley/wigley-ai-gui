# 02 — Workflow hold engine and manager commands

Status: done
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
  // Ends the record before a main-run action runs; the returned settle takes whether the action ran.
  acted(sessionId: string, callerSessionId: string | null): (ran: boolean) => void;
  approve(callerId: string, sessionId: string, action: string | null): Promise<ReviewOutcome>;
  sendBack(callerId: string, sessionId: string, note: string): Promise<ReviewOutcome>;
  handToUser(callerId: string, sessionId: string): ReviewOutcome;
}
export function createStageReviews(deps: StageReviewsDeps): StageReviews;

// src/plugins/workflow/declared/actions.ts
// DeclaredActionsDeps gains:
//   reviewActed(sessionId: string, callerSessionId: string | null): (ran: boolean) => void;
// DeclaredActions:
//   run(sessionId: string, action: string, callerSessionId: string | null): Promise<boolean>;

// src/plugins/workflow/declared/countdown.ts
// AutoStartDeps gains:
//   // True while the countdown of this flow must not run its action: the demo runs and the flow's stage declares review.
//   waitsForReview(flow: SessionFlow): boolean;
// AutoStart gains:
//   // Arms every known flow whose countdownEndsAt is set and that has no timer.
//   resume(): void;

// src/plugins/workflow/manifest.ts — commands (all runsIn 'main', group 'workflow', targets true, risky true)
approveReview:    { label: 'approve the stage a worker is held at for your review', arg: 'string' }
sendBackReview:   { label: 'send the stage a worker is held at back with a note', arg: 'string' }
handReviewToUser: { label: 'hand the stage a worker is held at to the user' }   // no arg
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
  // autoStart.cancel: writes countdownEndsAt null and stops the session's timer.
  cancelCountdown(sessionId: string): void;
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
  like a live fold. A replayed event at or before the last save folds only the running state (`applyReplayed`), so
  a flow saved idle on the reviewed stage with no record is held by `opened`'s re-check instead.
- **Takeover** (plan.md): a held record moves to the new reviewer, with a fresh `heldAt` and a fresh `stage-held`. A
  revising record changes its reviewer only. An unlink releases with no countdown.
- **The re-check** (plan.md § Decisions, Reviewer changes): whenever reviewers may have changed — a
  `sessions.onPresenterChanged`, `opened`, and the demo's end — the re-check runs. It covers two kinds of flow:
  - a flow with a held or revising record: the re-check table in § Runtime behaviour
  - a flow with no record: an open flow that is idle (`!isBusy(flow)`), on a stage that declares `review`
    (`deps.specOf(flow) !== null`), with `review === null`, whose stage action has not run, is held when
    `deps.reviewerOf` names a reviewer. So a worker linked to a manager after it reached the stage, or a worker that
    reached it during the demo, is held as a worker that entered with a reviewer is.
  - "Its stage action has not run" is read from `actedInStage`, an in-memory `Set<string>` of session ids in
    `stage-reviews.ts`. A settle with `ran: true` (see `acted`) adds the session. `folded(before, after)` deletes it
    when the fold changed the stage or the workflow, and `opened` and a closed flow start without it. It is not
    saved: every Large action leaves `planReady` once it runs, so after a restart the stage alone tells.
- **Demo** (plan.md, OPEN 8 option b): while `demo.run` reads `running`, no re-check runs: presenter changes and
  `opened` leave every record and every flow as they are. The fold step keeps a record's own reviewer and passes
  `reviewer` null to rule 2, so a demo cannot release a revising record, and a fold entering a reviewed stage during
  the demo writes no record. The countdown of such a flow starts as on a normal entry, but it waits: `fire` runs
  nothing for a flow whose stage declares `review` while the demo runs (§ Runtime behaviour, `countdown.ts`). When
  `running` turns false, `reviewersChanged()` runs the re-check, which holds each such flow that has a reviewer, then
  `autoStart.resume()` re-arms each countdown still set; one that ran out during the demo fires at once. The rule is
  broader than its reason: `presenterOf` answers with demo links only while the managers step publishes them, but
  the wait covers the whole demo, a harmless over-wait.
- **Reading the demo slot.** `demoRunSlot` is published by the demo page; workflow main reads it through
  `api.state.read(demoRunSlot)`, as `demo/main/start.ts` does, and declares it with `reads.main: ['demo']`, as
  mailbox's manifest declares `reads.main: ['managers']`.
- **An unregistered workflow keeps its record.** `afterFold` returns `after` unchanged when `deps.declOf(after)` is
  null (the flow's workflow is not registered now, such as a plugin briefly gone, or a drive run before
  `workflow.addSample`), and the re-check skips such a flow. This matches `flow-store`'s rule that such a flow keeps
  its run (`Open_SavedWorkflow`).
- **Old command** (plan.md): a declared action run whose caller is the record's reviewer ends the record as the
  reviewer's own decision. No `stage-released` is sent.
- **The user's override** (plan.md; managers/D20): any other run of a main-run action ends the record first. When the
  record had a reviewer and the action ran, the override sends that reviewer a record-only `stage-released`.
  - "Any other run" means the caller is null (a click or a key) or another session.
  - The hold ends after the action's `enabled` and plan checks pass, and before the action runs. Of two quick runs,
    only the first meets a record, and a run that would do nothing leaves the hold up.
  - An action that then does not run (it rejects) gets the put-back rule below, and no `stage-released` is sent:
    the manager hears only of an action that happened (agent's call, the same rule as a failed approval). The old
    command's run by the reviewer gets the same put-back.
  - `cancelCountdown`, and `openPlan` (which runs in the page), never end a hold.
- **The put-back rule** (approve, the override, the old command): the record `R` that a run ended is written back,
  with `cancelCountdown`, only when all of these hold: the flow exists, its `workflow` is the one at the run's
  start, `flow.stage === R.stage`, `!isBusy(flow)`, and `flow.review === null`. Otherwise the flow keeps no record,
  and the line `review of <worker> not put back: it left <stage> or started a turn` is logged.
- **Countdown** (plan.md): none starts or fires while `flow.review !== null`. Three parts make it so:
  - Every record a fold writes (rules 2 and 3) also writes `countdownEndsAt: null` on the returned flow. The fold's
    record is written in `apply` before the observers hear the fold, so `autoStart.folded` syncs a flow with no
    countdown and stops its timer.
  - Every record written outside a fold (the re-check's hold and takeover, a put-back) is written with `setReview`,
    then `deps.cancelCountdown(sessionId)` runs, which writes `countdownEndsAt: null` and stops the timer.
  - `fire` returns before it runs the action when `flow.review !== null`.
  So the page's Cancel action, which is available while `countdownEndsAt !== null`, never shows on a held worker
  (03 consumes this).
- **Send-backs** count per rendered subject, in `reviewSendBacks[subject]`, capped by `MainStageReview.sendBacks`. A
  claim never resets the count. A new plan folder is a new subject, so it starts at 0 (plan.md).
- **Sending order.**
  - `sendBack` writes `revising` and the count + 1 first, then sends the note. So the worker's turn that the note
    starts always ends on a `revising` record, which rule 3 holds again. A mailbox refusal rolls back: when the
    record is still the `revising` record this call wrote (same `heldAt`, state `revising`), `R` and the old count
    are written back; otherwise nothing is written back.
  - `approve` ends the hold, then runs the action. An action that then does not run (resolves false or rejects)
    gets the put-back rule, so the worker stays held for its manager when it is still idle at the stage (agent's
    call: a failed approval is no decision). When the put-back rule leaves no record, the refusal says the review
    ended.
- **A hand-off the mailbox refuses or drops** is logged, and the record stays held with no hand-off. `opened` sends
  a held record's missing hand-off again, and the reminder (04) names held stages.
- **Labels and words**: `MainStageReview` carries no labels. The hand-off texts read the workflow label, the stage
  label, `heldActivity.word`, `revisingWord` and the action labels from `deps.declOf(flow)`.

## `reviewAfterFold` rules (pure, in order; returns `after` itself when nothing applies)

`R = after.review` (`foldFlow` carries it over from `before`). Rules 1 to 3 run in order on one working flow `f`,
which starts as `after`; each rule reads the `f` the rule before it left.

1. `R !== null` and any of these holds → `f = { ...after, review: null }` (`reviewSendBacks` kept), and the pass
   goes on to rule 2:
   - `after.workflow !== before.workflow`
   - `after.stage !== R.stage`
   - `spec === null`, meaning the stage no longer declares a review
2. `f.review === null`, the fold entered the stage (`after.stage !== before.stage || after.workflow !==
   before.workflow`), `spec !== null` and `reviewer !== null` → `f = { ...f, countdownEndsAt: null, review: { stage:
   after.stage, state: 'held', reviewer, subject: spec.subject(after), heldAt: now, handOff: null } }`.
   So a fold that moves straight from one reviewed stage to another clears the old record and holds the new stage.
3. `R.state === 'revising'`, `f.review === R`, `signal.type === 'turnEnded'` and `!isBusy(after)`:
   - `reviewer !== null` → `f = { ...f, countdownEndsAt: null, review: { ...R, state: 'held', reviewer, subject:
     spec.subject(after), heldAt: now, handOff: null } }`
   - `reviewer === null` → `f = { ...f, countdownEndsAt: null, review: { ...R, state: 'released', reviewer: null,
     handOff: null } }`
4. Return `f`. When no rule changed it, `f` is `after` itself (`toBe`).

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
- hand it to the user: run_command workflow.handReviewToUser, then tell the user why in your form or with tell_user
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
- `handReviewToUser` → `handToUser(caller, target)`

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
| approve | resolved false, put back | refusal `<label> did not run for "<worker>": the workflow log says why. It is still held for your review.` |
| approve | resolved false, not put back | refusal `<label> did not run for "<worker>": the workflow log says why. Its review ended: it left <stage> or started a turn.` |
| approve | rejected, put back | refusal `<label> failed for "<worker>": <error text>. It is still held for your review.` |
| approve | rejected, not put back | refusal `<label> failed for "<worker>": <error text>. Its review ended: it left <stage> or started a turn.` |
| sendBack | `note.trim() === ''` | refusal `The note is empty: write what the worker should change.` |
| sendBack | used ≥ cap | refusal `<used> of <cap> used: approve it or hand it to the user` (Large: `2 of 2 used: approve it or hand it to the user`) |
| sendBack | before the send | write `review: { ...R, state: 'revising', handOff: null }` and `reviewSendBacks[subject] = used + 1`, then send `stage-sent-back` |
| sendBack | the mailbox refuses, rolled back | refusal `The note did not reach "<worker>": <mailbox refusal>. It stays held for your review.` |
| sendBack | the mailbox refuses, record changed meanwhile (no roll back) | refusal `The note did not reach "<worker>": <mailbox refusal>. Its review changed meanwhile.` |
| sendBack | sent | ok `Sent "<worker>" back with your note (<left> of <cap> send-backs left). It comes back for your review when its turn ends.` |
| handToUser | ok | write `review: { ...R, state: 'released', reviewer: null, handOff: null }` → ok `Handed "<worker>" to the user. Tell the user why: in the form you send now, or with tell_user.` |

A send-back's note is sent trimmed.

## Runtime behaviour

**Fold step.** `start.ts`'s `apply` becomes:
1. `folded = foldFlow(...)`
2. `after = reviews.afterFold(before, folded, signal)`
3. the existing put, claim and run-log steps on `after`, then `tellFolded` and `runWriter.folded`
4. `reviews.folded(before, after)`

`afterFold` returns `after` itself when `deps.declOf(after)` is null (Decisions, An unregistered workflow). Else it
calls `reviewAfterFold(before, after, signal, deps.specOf(after), reviewer, clock.now())`. The `reviewer` argument
is:
- while the demo runs: `after.review?.reviewer ?? null`, so no new record is written
- otherwise: `deps.reviewerOf(after.sessionId)`

GIVEN a worker with a reviewing route WHEN a live or replayed fold enters a stage declaring `review` THEN the flow is
held for the reviewer, and no countdown starts.

GIVEN the same with no route, or a route whose `reviews` is false THEN no record is written, and the countdown runs as
today.

**Hand-off.** `folded(before, after)` sends `stage-held` when `after.review` is held with `handOff === null`, and
`before.review` was null, not held, or had another `heldAt`. The re-check's hold and takeover send it the same way.
Once `send` resolves ok, the line `stage-held sent to <reviewer> for <worker> (message #<id>)` is logged, and
`handOff` becomes `{ messageId, takenInTurn: null }`, if the record is still held with the same `heldAt` and
reviewer. Then:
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
- runs the re-check below on the flow
- then a held record with `handOff === null` sends its hand-off

**`reviewersChanged()`**, run on `sessions.onPresenterChanged` under `whenReady`, and once when `demo.run`'s `running`
turns false:
- does nothing while the demo runs
- otherwise runs the re-check on every open flow

The re-check skips a flow whose workflow is not registered (`deps.declOf(flow) === null`). It sets `new =
deps.reviewerOf(sessionId)`:

| Record | `new` | Result |
|---|---|---|
| none; idle on a stage whose `specOf` is not null; not in `actedInStage` | a row | `{ stage: flow.stage, state: 'held', reviewer: new, subject: spec.subject(flow), heldAt: now, handOff: null }`, then `cancelCountdown`, then a `stage-held` to `new` |
| none, any other case | any | unchanged |
| held or revising | same as the record's | unchanged |
| held or revising | null | `{ ...R, state: 'released', reviewer: null, handOff: null }`, logged |
| held | another row | `{ ...R, reviewer: new, heldAt: now, handOff: null }`, then `cancelCountdown`, then a fresh `stage-held` to `new` |
| revising | another row | `{ ...R, reviewer: new }`, no mail |

**`acted(sessionId, caller)`**, called by `actions.run` through `reviewActed`. It acts on the record at once and
returns a settle that `actions.run` calls once with whether the action ran:

| Record | Caller | At once | Settle `ran: true` | Settle `ran: false` |
|---|---|---|---|---|
| none | any | nothing | add to `actedInStage` | nothing |
| any state | the record's reviewer (not null) | review null, logged as the reviewer's approval | add to `actedInStage`; no mail | the put-back rule; no mail |
| any state, reviewer not null | null or another session | review null | add to `actedInStage`; `stage-released` to the old reviewer, logged as `review of <worker> ended by the user: stage-released to <reviewer>` | the put-back rule; no mail |
| released (reviewer null) | null or another session | review null | add to `actedInStage`; no mail | the put-back rule; no mail |

**`actions.ts`.** `run(sessionId, action, callerSessionId)`. After the `enabled` and `lacksPlan` checks pass, and before
`runDeclared`, it calls `settle = deps.reviewActed(sessionId, callerSessionId)`. It then awaits `runDeclared`: when it
resolves, `settle(true)` and the run resolves true; when it rejects, `settle(false)` and the run rethrows.
`cancelCountdown` returns before reaching it. `start.ts` passes the channel arg's `callerSessionId` to it. The
countdown's auto run passes `null`, and `approve` passes the caller, whose record is already null.

**`countdown.ts`:**
- `startCountdown`'s condition gains `flow.review === null`.
- `fire(sessionId)`: when `deps.waitsForReview(flow)` is true, it returns first, before it writes
  `countdownEndsAt`: the countdown stays set and its timer is gone (the timer is forgotten before `fire` runs), so it
  waits. Otherwise it writes `countdownEndsAt: null` and syncs as today, then returns before it runs the action when
  `flow.review !== null`.
- `resume()` calls `sync` on every session in `sessionIds`; `countdown.sync` arms each flow whose `countdownEndsAt`
  is set and that has no timer. A countdown already past its end fires at once.
- The module comment names the three rules.
- `start.ts` builds `waitsForReview: (flow) => isDemoRunning() && specOf(flow) !== null`.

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
- `setReview` is `setFlowFields`, and `cancelCountdown` is `autoStart.cancel`
- `title` is `sessions.label(id) ?? id`
- `onReceipt` is `events.on('mailbox.receipt', …)`, and `onTurnStarted` is `events.on('chat.turnStarted', …)`
- `sessions.onPresenterChanged(() => void whenReady(() => reviews.reviewersChanged(), undefined))`
- `demoRun.on`: a change from running to not running calls `reviewersChanged()`, then `autoStart.resume()`, under
  `whenReady`

## Tests

- `review-fold.test.ts` — `reviewAfterFold_Rules`, one row per case:
  - entering with a reviewer holds, with `countdownEndsAt` null on a flow that had one set
  - entering with no reviewer, and entering a stage with no spec, return `after` itself
  - leaving the stage, a workflow change, and a spec gone each clear the record and keep `reviewSendBacks`
  - a held record in reviewed stage A, then a fold straight into reviewed stage B with a reviewer: the record is
    for B, with a new `heldAt`
  - revising, then an idle `turnEnded` with a reviewer, holds again with a new `heldAt`, a re-rendered subject and
    `countdownEndsAt` null
  - the same with no reviewer releases
  - revising, then a `turnEnded` while a subagent runs, is unchanged
  - revising, then `planChanged`, is unchanged
  - held, then `turnEnded` in the stage, returns `after` itself (`toBe`)
  - Each row's `now` and subject differ from every other value.
- `stage-reviews.test.ts`, on fakes for every dep:
  - `folded_HoldBegan_SendsStageHeldToTheReviewer`: the whole request for the sample Large, the body in full (an agent
    reads it), then `handOff.messageId` written and the `stage-held sent to …` line logged
  - `HandOffTexts_FullBodies` (it.each, each body asserted in full, since an agent reads it): `stage-held` with an
    empty subject (`Do one of these, each with session "<row>":`); `stage-sent-back` with a subject and with an
    empty one (`Revise your work`); `stage-released`
  - `HandOff_Refused_KeepsTheHeldRecordAndLogs`
  - `HandOff_Receipt_SetsTakenInTurn`, a table: `delivered` turn 7 → 7; `read` after turn 4 started → 4; `dropped`,
    a copy, another message id and another row each → null; a second receipt after one set it → unchanged
  - `afterFold_Reviewer_RouteOrTheRecordsWhileTheDemoRuns`: with the demo running, a fold entering the reviewed stage
    writes no record; a revising record re-holds for its own reviewer
  - `afterFold_UnregisteredWorkflow_KeepsTheRecord`: `declOf` null → `after` itself, the record kept
  - `ReviewerRecheck_Table`: the four record rows; the no-record rows (idle on the reviewed stage with a reviewer →
    held, `cancelCountdown` called, `stage-held` sent; busy → unchanged; in `actedInStage` → unchanged; no reviewer →
    unchanged; a stage with no spec → unchanged; an unregistered workflow → unchanged); and "the demo runs →
    unchanged". Each through `reviewersChanged` and through `opened`
  - `actedInStage_LeavingTheStage_Forgets`: a settle `ran: true`, then a fold to another stage and back with no
    reviewer, then a reviewer appears → held
  - `opened_HeldWithNoHandOff_SendsIt`
  - `NotHeldForTheCaller_RefusesEveryMethod`: the four refusals × the three methods
  - `approve_Refusals`: unknown action, busy
  - `approve_DefaultOrNamedAction_EndsTheHoldThenRunsItWithTheCaller`: `null` → `<wf>-clearAndMake`;
    `'makeInNewSession'` → that one; the record is null before `runAction` is called
  - `approve_ActionDidNotRunOrRejected_PutBackOnlyWhileIdleInTheStage` (it.each over resolved false and rejected):
    still idle in the stage → the record put back with `cancelCountdown`, the "still held" refusal; a clear that
    ran before the throw and moved the flow to another stage → no record, the "review ended" refusal; a turn
    running → no record, the "review ended" refusal; a new record written meanwhile → that record kept
  - `sendBack_Table`:
    - an empty note
    - the cap reached: `2 of 2 used: approve it or hand it to the user`
    - the record reads `revising` with the count + 1 when `mailbox.send` is called
    - a mailbox refusal rolls back to the held record and the old count
    - a mailbox refusal after the record changed meanwhile writes nothing back and gives the "changed meanwhile"
      refusal
    - a send gives the ok text, and `stage-sent-back` carries the note and `sendBacksLeft`
    - a `turnEnded` folded while the send is pending holds again (rule 3), and the send still gives the ok text
    - another subject counts from 0
  - `handToUser_Held_ReleasedWithTheOkText`: the record reads `{ ...R, state: 'released', reviewer: null, handOff:
    null }`, and the ok text is `Handed "<worker>" to the user. Tell the user why: in the form you send now, or with
    tell_user.`
  - `acted_Table`: the four rows above, each settled `ran: true` and `ran: false`, with the mail each sends or does
    not and the put-back each makes
- `actions.test.ts` — `Run_ReviewActedBeforeAMainRunAction_WithTheCaller`: `clearAndMake` with caller `m1` calls
  `reviewActed('s1', 'm1')` before `clear`, and its settle with `true` once the send resolves; a `clear` that
  rejects calls the settle with `false` and the run rejects; `cancelCountdown` and a disabled `clearAndMake` call it
  not at all. The existing rows pass `null` as the caller.
- `countdown.test.ts`:
  - the `$name starts no countdown` table gains "a fold into planReady with a review record"
  - new `fire_ReviewOrDemoWait_RunsNothing` (it.each): a countdown running, then a record written with
    `cancelCountdown` → the timer cleared, nothing runs; a timer firing on a flow with a record → `countdownEndsAt`
    null, nothing runs; a timer firing while `waitsForReview` is true → `countdownEndsAt` kept, nothing runs
  - new `resume_ArmsAWaitingCountdown`: after a waited `fire`, `waitsForReview` false and `resume()` → the action
    runs once
- `start.test.ts`, the hook-up proved once per path, on a fake mailbox and a sessions fake whose `presenterOf` the
  test sets:
  - `ReviewStage_FoldIn_HoldsSendsStageHeldAndStartsNoCountdown`, with `autoStart` listing the workflow
  - `ReviewStage_NoReviewer_CountsDownAsBefore`
  - `Restart_SavedHeldRecordWhoseReviewerWent_IsReleasedAtOpen`
  - `Restart_TurnEndedWhileClosed_Holds` (it.each): a replayed `turnEnded` (`origin: 'replay'`, `at` after the last
    save) that enters `planReady` → held; one at or before the save (`foldRunningState`, no fold) on a flow saved
    idle on `planReady` with no record → held by `opened`'s re-check
  - `PresenterAppears_IdleOnTheReviewedStage_Holds`: a worker with no route counting down on `planReady`, then a
    reviewing route → held, `stage-held` sent, the countdown cleared
  - `PresenterChanged_WhileTheDemoRuns_LeavesTheRecord_ThenRechecksWhenItEnds`
  - `EntryWhileTheDemoRuns_CountdownWaits_ThenHoldsOrRunsWhenItEnds` (it.each): a fold into `planReady` while the
    demo runs writes no record and its countdown fires nothing; when the demo ends, with a reviewing route → held
    and the countdown cleared; with none → the countdown runs `clearAndMake`
  - `ApproveReviewCommand_HeldForTheCaller_EndsTheHoldAndRunsClearAndMake`
  - `ApproveReviewCommand_NoTarget_Throws`
  - `RunAction_UsersClearAndMakeOnAHeldWorker_SendsStageReleased`

## Done when

`npm run typecheck` and `npm run lint` pass, the layer check included, with `mailbox` in `dependsOn.main` and `demo`
in `reads.main`. The test gate runs the tests above. Live checks of the hold (row tag, strip, the manager's turn) are
in the final verification task. The old command counting as an approval end to end needs 03's caller in
`page/start.ts`: this task proves it at `actions.run` with a direct caller (`actions.test.ts`), and 03 and 07 prove
the whole path.

## Commit

One commit for the group: "Workflow: hold a reviewed stage for the worker's manager, with approve, send-back and
hand-to-user commands and the user's override".

## Proof

Commit cb5039942 · proof: diff read: reviewAfterFold, StageReviews (all 8 methods), createStageReviews, reviewActed/run caller, waitsForReview/resume, 3 manifest commands present; wave compile passed after test-typing fix 6b2bda8d0 · concerns: design.md § Review hold stale on send-back order and failed-approval restore (for 06); Decisions vs Runtime on a dropped hand-off (followed Runtime); demo afterFold keeps old reviewer across adjacent reviewed stages; takenIn in forms/review.ts near-duplicates takenInTurn; start.test review tests unrun, rest on harness assumptions; hand formatting; two test fixtures failed tsc (fixed 6b2bda8d0)
