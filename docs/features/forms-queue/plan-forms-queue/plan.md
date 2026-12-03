# Forms queue — plan

Feature: A manager's forms as a queue, not a block (joined with "Work continues while a forms round waits") ·
Implements: none · Ticket: none
Target: main (wigley route) · Written: 2026-12-02

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

**Contents**

- **Goal** — what the run delivers.
- **Architecture** — the systems touched.
- **Preconditions** — repository state the plan rests on, with the command that checks it.
- **Docs written ahead** — the docs committed before the run, and the commit.
- **Mandatory Reads** — the files every worker reads first.
- **Design Overview** — after-state flow, decisions, out of scope.
- **File Structure** — files per task, shared names and signatures, boundary rules.
- **Tasks** — the wave checklist.
- **Run log** — written by wigley:make.

## Goal

A form that a manager session sends never blocks the manager (decision D32). The manager's `ask_round` returns
at once with outcome `open` and a `round_id`. Several forms stay open in one session at once. The user moves
between them with a tab strip in the popup header. The app wakes the session when the user finishes a form,
and the agent collects that form by its `round_id`. Any other session gets the same send when it passes
`wait: false`. A worker form that waits for the manager's review stays held until the manager reviews it or
the manager's process stops. The manager is reminded once at the end of a turn that leaves it unreviewed.

## Architecture

Systems touched:

- **Shared forms service** (`src/shared/agent-forms/`): one open form per session becomes a map of open forms
  per session. A send can return at once. Collect can name a form. The wake names the form and carries the
  approval line.
- **Forms plugin main** (`src/plugins/forms/main/`, `src/plugins/forms/contract.ts`): the tool arguments
  (`wait`, `round_id`), the outcome `open`, the tool wording, the `sendsAtOnce` export, and the review hold
  without the turn-end release.
- **Shared page forms state and popups** (`src/shared/page/session-forms.ts`, `session-form-popups.ts`) and the
  **forms page** (`src/plugins/forms/page/`): the tab strip, the active form the user picks, and keys for the
  next and previous form.
- **Shared channel presenter** (`src/shared/agent-forms/channel-presenter.ts`): the row mark follows popup
  order.
- **Managers plugin main** (`src/plugins/managers/main/`): it registers the send rule for manager sessions and
  sends the reminder about unreviewed holds at turn end.

## Preconditions

`wigley:make` runs each command before the first worker starts. `<tree>` is the run's worktree.

1. The plan branch holds the managers build: `git -C <tree> merge-base --is-ancestor f5dc1d89 HEAD` exits 0.
   The plan was written on managers-gaps tip f5dc1d89, which is not on origin yet.
2. The managers build is on origin before this run starts:
   `git -C <tree> fetch origin && git -C <tree> merge-base --is-ancestor f5dc1d89 origin/main` exits 0. If it
   exits 1, the run stops and posts a `blocker` to Work Harness. Do not push managers-gaps work from this run.
3. The plan branch is rebased onto origin/main before the first worker starts:
   `git -C <tree> rebase origin/main` ends clean.
4. The aside option from main fed7432d: `grep -n "AgentFormOpenOptions\|aside" <tree>/src/contracts/agent-forms.ts
   <tree>/src/shared/agent-forms/form-service.ts <tree>/src/plugins/forms/main/confirm.ts
   <tree>/src/plugins/forms/main/round-type.ts`. Task 02 removes every `aside` hit it prints. Task 02 keeps
   `AgentFormOpenOptions` with the `wait` member only. Zero hits is valid: the managers build removed it.
5. The confirm service is its own service with a memory store (managers-gaps task 02):
   `grep -n "confirmForms\|leading(" <tree>/src/plugins/forms/main/start.ts` prints both names.
6. The turn-end release is still in place: `grep -n "hold.turn === turn" <tree>/src/plugins/forms/main/review.ts`
   prints one line. Task 04 removes it.

## Docs written ahead

The docs below are written into the plan branch and committed in one commit before any task. That commit is
named in the Run log (commit `687e1a7d` on `plan/forms-queue`). They describe the after-state. Task 08 re-reads each one against the committed code.

- `agent-plugin/skills/forms/SKILL.md` — `wait: false`, outcome `open`, `round_id`, collect by `round_id`, the
  wake that names the form and carries the approval line.
- `agent-plugin/skills/managing-workers/SKILL.md` — a manager never waits in `collect_last_round`. Held worker
  forms stay until the manager reviews them. The reminder comes once.
- `agent-plugin/scripts/relay/README.md` — the draft rule, the wake, the outcomes table, several open forms per
  session.
- `docs/features/managers/design.md` — open forms per owner, the popup order, the hold without the turn-end
  release, the reminder, the send rule behind the managers plugin's seam.
- `docs/features/session-popups/design.md` — the tab strip, the active form, the keys.
- `docs/features/followups.md` — "Work continues while a forms round waits" names `wait: false` as its seam.

## Mandatory Reads

- `AGENTS.md` (the repo root), through its last line.
- `docs/features/forms-queue/plan-forms-queue/plan.md` (this file).
- Each doc under Docs written ahead that the task's area owns.

## Design Overview

### After-state flow

```
manager agent ──ask_round(args)──▶ forms tool ──▶ service.open(args, {wait})
                                                  │ sendsAtOnce(session) or wait:false
                                                  ▼
                                   opens beside the session's open forms
                                   returns { outcome: "open", round_id }   (no wait, no queue)
manager keeps working: pass_round / answer_round / release_round / return_round, chat.sendTo, ...

user ──picks a tab in the popup header──▶ answers form B before form A ──submit──▶ service.finish(B)
service.finish(B): no call waits on B
   └▶ wake: chat.sendForReview(session, "The user submitted the form "<heading>" (round_id <B>) ...
                                 Call collect_last_round with round_id "<B>" ...")
        + the "Approved in form:" line when an approves pick was made
manager ──collect_last_round({round_id: B})──▶ B's answers (outcome "submitted", round_id B)

worker ──ask_round──▶ held for the manager (review hold, before-user)
manager turn ends with the hand-off taken in and not reviewed
   └▶ the hold stays (no turn-end release)
   └▶ managers plugin: one reminder to the manager naming each unreviewed round (once per round)
manager process stops ──▶ the hold releases as today (shows unreviewed / answers go to the worker)
```

### Decisions

From the user (form "Design choices for the ACP plans and the forms queue", 2026-12-02, through Work Harness):

- Q1 = 1: every send from a manager session returns at once. Any other session gets it only with `wait: false`.
- Q2 = 1: a tab strip in the popup header, one tab per open form, with keys for the next and previous form.
  The first render goes to the user for sign-off through Work Harness before the rest is built.
- Q3 = 1: held worker forms stay with the manager until it reviews them or its process stops. The manager gets
  one reminder at the end of a turn that leaves them unreviewed.
- The app and harness line (D5) holds: forms and manager wakes are app features. The manager-facing parts (the
  send rule, the reminder, the held forms read) stay behind the managers plugin's own seam, so a manager on the
  harness side can take them over later. The forms plugin knows nothing about managers. It exposes
  `sendsAtOnce` and the `forms.held` slot, and the managers plugin decides.

Decided notices (sent with the questions; none overridden):

- D-a Answers come back by the wake. Each finished form wakes the session with its `round_id`.
  `collect_last_round` takes an optional `round_id`. Refinement made while planning: without `round_id`,
  collect returns one form per call, the oldest by finish time (when the form finished, not when it opened) not yet returned. Its `next` names how many more
  are waiting. One payload shape stays for every reader. This replaces "a list" in the notice.
- D-b An `approves` pick is posted in the wake when no call waits. A call that waits keeps today's posting into
  the running turn. Once a turn of the session takes the wake in (the running turn, or a new turn when none runs), the
  form's answers carry `approval_posted: true`. A wake that fails, or is not taken in within the timeout, leaves it
  false.
- Collect without `round_id`, with no finished form waiting: it re-attaches to the oldest open form. In a
  session that sends at once (`sendsAtOnce` true), collect never waits, whatever its `wait` argument says: it
  returns the open form's `open` payload at once.
- D-c A send that returns at once opens beside the open forms. It never comes back as a hand-back
  (`earlier_heading`). Calls that wait keep today's queue: a waiting call for a different form waits until no
  form of the session is open.
- D-d Popup order: the Allow prompt leads (`leads: true`), then forms oldest first. The manager's own forms and
  its workers' forms are in one order.
- D-e This plan builds `wait: false` and the manager's use of it. The forms-skill rule for other sessions and
  the three-session trial stay in the follow-up "Work continues while a forms round waits".
- D-f The skill and tool text is rewritten (Docs written ahead, task 05 for the tool text).
- D-g `AgentFormOpenOptions.aside` is removed (task 02). The confirm service has its own service and slot.
- D-h Base: the plan is written on managers-gaps tip f5dc1d89. It is rebased onto origin/main once that build
  is pushed (Preconditions 2 and 3).
- The row mark (`Form from …`, `answer`) follows popup order, not main's show order. Managers-gaps task 02's
  proof flagged it, and several forms per session make it visible (task 06).
- Primer and audio picker keep waiting sends. They share the service code, but no send rule applies to them
  and their tools take no `wait` argument.

### Out of scope

- The forms-skill rule that tells ordinary sessions when to use `wait: false`, and its trial (follow-up
  "Work continues while a forms round waits").
- A manager control panel (follow-up "A manager control panel").
- The chatroom mailbox (D36).

## File Structure

### Files per task

| Task | Files |
|---|---|
| 01 | `src/shared/page/session-forms.ts`, `src/shared/page/session-forms.test.ts`, `src/shared/page/session-form-popups.ts`, `src/shared/page/session-form-popups.test.ts`, `src/plugins/forms/page/forms-commands.ts`, `src/plugins/forms/page/forms-commands.test.ts`, `src/plugins/forms/page/forms-view.ts`, `src/plugins/forms/page/forms.css`, `src/plugins/forms/page/form-state.ts`, `src/plugins/forms/manifest.ts`, `src/plugins/keymap.ts`, `src/plugins/forms/page/layout/layout-panes.ts`, `src/plugins/forms/page/layout/layout-panes.test.ts`, `src/plugins/forms/page/layout/read-layout.ts`, `src/plugins/forms/layouts/layout.d.ts`, `src/plugins/forms/layouts/default/layout.js`, `src/plugins/forms/layouts/default/layout.css`, `src/plugins/primer/page/primer-view.ts`, `src/plugins/audio-picker/page/picker-view.ts`, `src/plugins/forms/main/selftest-script.ts`, `docs/keymap.md`, `src/plugins/forms/page/layout/layout-resolver.ts`, `src/plugins/forms/page/layout/layout-resolver.test.ts` |
| 02 | `src/shared/agent-forms/form-service.ts`, `src/shared/agent-forms/form-service.test.ts`, `src/shared/agent-forms/form-store.ts`, `src/shared/agent-forms/form-store.test.ts`, `src/contracts/agent-forms.ts`, `src/plugins/forms/main/confirm.ts`, `src/plugins/forms/main/confirm.test.ts`, `src/plugins/forms/main/round-type.ts`, `src/shared/agent-forms/memory-form-store.test.ts` |
| 03 | `src/shared/agent-forms/form-service.ts`, `src/shared/agent-forms/form-service.test.ts`, `src/contracts/agent-forms.ts`, `src/shared/agent-forms/tool-session.ts`, `src/shared/agent-forms/tool-session.test.ts`, `src/shared/agent-forms/form-store.ts`, `src/shared/agent-forms/form-store.test.ts`, `src/shared/agent-forms/memory-form-store.test.ts`, `src/shared/agent-forms/memory-form-store.ts`, `src/shared/agent-forms/chat-wake.ts`, `src/shared/agent-forms/chat-wake.test.ts`, `src/shared/agent-forms/test-form-type.ts`, `src/shared/agent-forms/agent-form-preview.ts`, `src/shared/agent-forms/agent-form-preview.test.ts`, `src/shared/agent-forms/demo-form.ts`, `src/plugins/forms/main/round-type.ts`, `src/plugins/forms/main/round-type.test.ts`, `src/plugins/forms/main/preview/layout-preview.test.ts`, `src/plugins/primer/main/preview/primer-preview.test.ts` |
| 04 | `src/plugins/forms/main/review.ts`, `src/plugins/forms/main/start.ts`, `src/plugins/forms/contract.ts`, `src/plugins/forms/main/start.test.ts`, `HeldRound` literals in `src/plugins/managers/page/start.test.ts`, `src/plugins/managers/main/start.test.ts`, `src/plugins/managers/main/stop-reports.test.ts`, `src/plugins/managers/main/owns-open-form.test.ts`, `src/plugins/managers/main/close-exemption.test.ts` |
| 05 | `src/plugins/forms/contract.ts`, `src/plugins/forms/main/tool-definitions.ts`, `src/plugins/forms/main/tool-definitions.test.ts`, `src/plugins/forms/main/forms-tools.golden.txt`, `src/plugins/forms/main/mcp-wording.ts`, `src/plugins/forms/main/mcp-wording.test.ts`, `src/plugins/forms/main/round.ts`, `src/plugins/forms/main/round.test.ts`, `src/plugins/forms/main/round-type.test.ts`, `src/plugins/forms/main/kinds/registry.ts`, `src/plugins/forms/main/kinds/registry.test.ts`, `src/plugins/forms/main/round-type.ts`, `src/plugins/forms/main/start.ts`, `src/plugins/forms/main/start.test.ts`, `src/plugins/forms/main/preview/preview-round.ts`, `src/plugins/forms/main/preview/preview-round.test.ts` and `src/plugins/forms/main/preview/layout-preview.test.ts` (only where they pin the removed sample text) |
| 06 | `src/shared/agent-forms/channel-presenter.ts`, `src/shared/agent-forms/channel-presenter.test.ts` |
| 07 | `src/plugins/managers/main/start.ts`, `src/plugins/managers/main/start.test.ts`, `src/plugins/managers/manifest.ts` (moves `forms` from `reads.main` to `dependsOn.main`), create `src/plugins/managers/main/review-reminder.ts`, create `src/plugins/managers/main/review-reminder.test.ts` |
| 08 | every doc under Docs written ahead, `docs/keymap.md`, `AGENTS.md`, `CHANGELOG.md`, `docs/features/primer/design.md`, `docs/features/audio-picker/design.md`, `docs/features/layouts/design.md` |
| 09 | none |

### Shared names and signatures

Every name below is used by more than one task. Write it word for word.

- `src/contracts/agent-forms.ts` (task 02 shapes, task 03 adds `wait`):
  - `export interface AgentFormOpenOptions { wait?: boolean; }` — `wait` is true when absent.
  - `AgentFormSession.open(args: unknown, toolUseId: string | null, signal: AbortSignal, options?: AgentFormOpenOptions): Promise<Payload>`
  - `AgentFormSession.collect(wait: boolean, roundId: string | null, signal: AbortSignal): Promise<Payload>` (task 03)
  - The type's payload builder receives the form's id, so every payload that carries a form carries `round_id`
    (task 03 names the parameter).
- More contract names from task 03 (`src/contracts/agent-forms.ts`):
  - `AgentFormType.takesRoundIds?: true` — only a type that sets it gets `wait` stripped from ask args and
    `round_id` read for collect in `tool-session.ts`. Task 05 sets it on the forms round type.
  - `AgentFormPayloadOutcome = AgentFormEndKind | 'draft' | 'open'`.
  - The payload builder's last parameter is `context: AgentFormPayloadContext` with `formId` and
    `finishedWaiting`. `handedBackPayload` and `AgentFormAutoAnswer.payload` take the same context.
  - `AgentFormWake.formFinishedUnheard` returns `Promise<boolean>`: whether the wake was sent.
- Service deps (task 03): `AgentFormServiceDeps.sendsAtOnce?: (sessionId: string) => boolean`. Absent means
  false. When it returns true for the session, `open` behaves as `wait: false`, whatever `options` says.
- `src/plugins/forms/contract.ts`:
  - `Outcome` gains `'open'` (task 05).
  - `AnswersPayload` gains `round_id?: string` (task 05). It is set on every payload that names a form.
  - `FormsMainExports.sendsAtOnce(rule: (sessionId: string) => boolean): Disposable` (task 05). The forms
    service treats a session as sending at once when any registered rule returns true.
  - `HeldRound` gains `handedOffTurn: number | null` (task 04): the turn of the reviewing session that took
    the hand-off in, null until a turn takes it in.
  - `HeldRound` gains `heading: string` (task 04): the held form's heading. Task 07's reminder names it, and
    the managers plugin does not read the forms plugin's saved files.
- Tool arguments (task 05):
  - `ask_round` takes `wait` (boolean, optional, default true). It is stripped before parsing, so it is not in
    the saved `args` and not in the fingerprint.
  - `collect_last_round` takes `round_id` (string, optional) beside `wait`.
- Page (task 01): `selectForm(state, formId, formView)` on the session-forms state sets the active form of its
  session. `formView` is the plugin's form view, as `showForm` and `closeForm` take it.
  Two forms commands move to the next and the previous form of the focused session's popup.

### Pinned values

- Outcome `open` summary: `The form '<heading>' is open in the user's popup.` (single quotes since review round 1)
- Outcome `open` next: `Carry on with work no answer can change. When the user submits or cancels, the app
  wakes this session with the round_id; then call collect_last_round with that round_id.`
- Wake, submit: `The user submitted the form "<heading>" (round_id <id>) in the forms app. Call
  collect_last_round with round_id "<id>" for its answers.` Cancel uses `cancelled` in place of `submitted`.
  The reviewer variant keeps today's first words and adds the same `(round_id <id>)` and collect sentence.
  When the submit carries an `approves` pick, the wake adds the `Approved in form:` text that
  `submitMessageOf` builds today, on the lines after it.
- Collect without `round_id` with more finished forms waiting: `next` ends with
  `<n> more finished forms wait: call collect_last_round again.` (`<n>` ≥ 1).
- Reminder (task 07), one message per turn end that has new unreviewed holds:
  `Worker forms wait for your review: <list>. Review each with pass_round or answer_round (before the user) or
  release_round or return_round (after the user). This reminder comes once per form.` `<list>` is
  `"<heading>" from <worker title> (round_id <id>)`, joined with `; `.

### Boundary rules

- The forms plugin and the shared service never read a managers type or slot. The managers plugin reads
  `forms.held` and calls `FormsMainExports.sendsAtOnce`.
- `src/shared/` code reaches plugin code only through what the plugins pass in (deps, presenters, routes).
- Primer and audio picker pass no `sendsAtOnce` and no `wait`. Their behaviour does not change.
- Changelog: task 08 writes every `CHANGELOG.md` line. Until task 08, `npm run lint:changelog` (part of
  `npm run lint`) fails on each group, because the branch changes app code with no Unreleased entry. A group's
  gate runs the other lint checks and records this one as expected. From task 08 on, the whole `npm run lint`
  passes.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 02 → 03 → 05 → 07 → 08

### Wave 1
- [x] [Popup tab strip, sign-off render](01-popup-tab-strip.md)

### Wave 2
- [x] [Several open forms per session](02-open-forms-map.md) — after 01 (sign-off)
- [x] [Hold without the turn-end release](04-hold-until-reviewed.md) — after 01 (sign-off)
- [x] ~~[Row mark follows popup order](06-row-mark-popup-order.md)~~ — dropped: built on managers-gaps (122a57e0: firstFormShownIn picks the newest leading form, else the oldest; show marks from it; rowMark_LeadingFormOpen_NamesIt tests)

### Wave 3
- [x] [Sends that return at once, collect by round_id, the wake](03-send-at-once.md) — after 02

### Wave 4
- [x] [Forms tools: wait, round_id, outcome open, sendsAtOnce](05-forms-tools.md) — after 03, 04

### Wave 5
- [x] [Managers: send rule and review reminder](07-managers-send-rule-reminder.md) — after 04, 05

### Wave 6
- [x] [Doc re-read](08-doc-re-read.md) — after 07
- [x] [Final verification](09-final-verification.md) — after 08

## Run log

Review base: 1c2197cfd9b5a4cc644b81ff47a16054d62dc157

### Groups
- 01 · hard; active-tab scroll fix standard · 1338cef6 bded57bd 748156d8 b71e418d · diff read; typecheck, lint, 2933 tests; selftest form-tabs group clean under caffeinate; drive renders at the live 2292x1329 window, signed off by the user (tabs, look, four keys); drive steps: Allow call by row id, a wide window for the third-tab click · concerns: possible anchor leak in FormsView.dispose; first scroll lost if the strip draws detached; min-width live check of the scroll rides wave 2's drive run
- 02 · deep · 062422d8 · diff read; Produces present (AgentFormOpenOptions, open options?, openOwned, SessionContext.openForms); wave typecheck; full suite 22381 pass, 2 node-files watch tests flaked under load and pass alone (file untouched by the run); drive: three forms open in one popup at 900px · concerns: third-form test follows the table (oldest finished handed back first: A, then B, then C shows) over the spec prose; unparseable-file test proves B through a new connection; no-replay test rebuilt from the GIVEN line; older same-fingerprint file stays closed when the newer is held; options not threaded to startSession.open (task 03 owns it); AGENTS.md:101 and the changelog line left for task 08; openOwned sort pinned only against reversed order
- 04 · deep · c18249c3 · diff read; HeldRound matches Produces; stale hand-off guard (isStillHeld) keeps a replaced hold's entry; wave typecheck and full suite as task 02 · concerns: review.test.ts edited outside Files (its harness passed onTurnFinished; forced by the task); late-settle test renamed KeepsTurnOrReleases; AGENTS.md 437-439 stale, left for task 08
- 03 · deep · 694583da · diff read of the at-once, collect-by-id and collect-oldest paths; Produces present ('open' outcome, AgentFormPayloadContext, takesRoundIds, collect roundId, sendsAtOnce); typecheck; full suite 22434 pass, 1 node-files watch flake (passes alone, untouched) · concerns: typecheck forced call-site edits outside Files (round-type.ts payload annotation, round/mcp-wording/primer/picker/preview tests); collectFormById may reopen a file whose fingerprint another open form already holds (duplicate show); auto-answered record sets finished = created; ChatFormWakeTarget drops send, gains sendForReview; chat-wake has 4 rows (running vs idle turn indistinguishable in the fake); seven wait-false collects now expect 'open'
- 05 · hard · 9b64abd1 · diff read (golden diff: two descriptions and the wait and round_id schemas only; sendsAtOnce export present); typecheck; worker's forms main 740 pass and full suite 22454 pass with the known watch flake · concerns: roundPayload takes a required context param; ask_round.wait has default true; same-questions at-once sends with different headings share one form (fingerprint ignores heading, today's behaviour); RESERVED_KEYS.resultKey does not reserve answered_by (pre-existing)
- 07 · deep · 8df12b84 · diff read (rule registered after the empty state, reminder fed by chat.turnFinished and forms.held, disposed at stop; manifest moves forms to dependsOn.main); typecheck; full suite 22469 pass, 1 node-files watch flake (untouched) · concerns: demo exclusion of the reminder rests on isRealManager, pinned only for the rule; extra rows beyond GIVENs (later running turn, another manager's hold, process end then held change); DueForm not exported; edited comment lines in managers manifest.ts and start.ts run past the file's wrap width
- 08 · standard · df906886 · diff read; lint and lint:changelog pass; pinned texts, keys, command ids and tabStrip checked against code · concerns: task 07's stale comments in managers manifest.ts and start.ts left for the review
- 09 · main agent · ac88a027 · A checks and drive run 20261203-125043-7200 B1, B2, B4, B5 passed; details below · concerns: none
### Contract changes
### Rulings
- Plan built on managers-gaps local tip 8f90837e (rebased from f5dc1d89; docs-written-ahead commit is now 1105bfdb) at Work Harness's word, since managers-gaps is not on origin yet; rebase onto origin/main once it pushes — D-h — wrong base costs a rebase · main agent
- Task 06 struck: managers-gaps 122a57e0 built its Decisions; its uncovered GIVEN rows (L1,L2 with L2 closing → L1; A,B with A closing → B) go to the review as a concern — the plan's test shape is a table refactor of the same rule — a missing row lets a leads-order regression through · main agent
- Selftest 'forms result outcome draft' FAIL was the Mac's idle sleep past the 120 s ask deadline (pmset Sleep/Wake), not a regression: run selftests under /usr/bin/caffeinate -s -i · group 01
- Sign-off renders crop to the pixels of the thing judged, at the live app's window size (user's rule via Work Harness) · group 01
- Several finished forms in a session's map hand back oldest first, one per call (takeUnreturnedFinished); task 03 expects this when a send returns at once · group 02
- handedOffTurn is written by replacing the owner's forms.held entry of the same roundId; a hold moved to a new presenter starts again at null. Task 07 reads null -> number as a turn taking the hand-off in · group 04
- D-c read as written in plan.md: a waiting call for another form waits until no unfinished form of the session is open, at-once forms included; the task's 'until A finishes' test row is the narrower GIVEN · group 03
- Task 05: round payload outcome stays AgentFormEndKind | 'draft' until 05 maps 'open' through RoundOutcome and answersResult; finishedWaiting arrives on payload's context, nonzero only for a collect with no round id · group 03
- sendsAtOnce rules get the app session id (row id) and run on every ask and collect; a throwing rule fails the call; the export's Disposable is consumer-tracked, so task 07 need not dispose it · group 05
- Reminder memory is in-memory only: a rested turn end forgets the manager's last idle turn, so a hand-off landing after a process stop is reminded at the next idle turn end; a failed send forgets its ids and goes again at the next held change or idle turn end · group 07
- Rebase onto origin/main fa765ef8 (managers-gaps on origin, per Work Harness): conflicts in managing-workers SKILL.md (origin dropped set_workflow_checklist; kept collect_last_round), managers start.ts and start.test.ts (kept both sides), CHANGELOG (forms-queue lines moved under Unreleased, origin's manager card line kept), managers manifest.ts comment (reflow kept, origin's card-line phrase added); 898d6452 gives origin's new HeldRound test literal the task 04 fields.
### Review rounds
- Round 1 (pinned eea2fff5, 5 lanes): NEEDS FIXES, 0 critical, 10 important, 22 minor, 2 pre-existing. Fixes 56b380da (docs, None), 9120e00b, ed8d846d, 4dd952f2 after rebase onto origin/main fa765ef8. Tier: Medium (behaviour moves in the form service replay and collect by id, the reminder key and the tab strip scroll), so re-review correctness on the three code fix commits. Open to Work Harness: Q1 reminder after a user stop, Q2 held form with no nudge, Q3 primer and audio-picker wake route.
- re-review 1 (correctness, 9120e00b ed8d846d 4dd952f2): every round-1 finding closed; 4 Minor determined (test row, 3 prose) lead-applied in ac88a027; tier None; no further cycle
### Test gate
- rebased on fa765ef8: typecheck clean; lint clean (pre-existing chatroom no-thenable warnings); full suite 22826 passed, 2 failed not caused (node-files watch flake; agent-plugin.test HOOK_ROWS behind hooks.json on origin since 4059dd9e); selftests managers, primer, audio-picker, sessions, demo all passed, forms 1 failed (gallery ␣zg min-width diff-card overflow, known follow-up); live drive B1, B2, B4 (changed: second hold turn), B5 passed
