# 03 — Reminder: open forms, every running task, re-show

Status: done
Type: Task
Rung: deep · changes the hook reply's `running` wire shape between two processes and reads form lifecycles across three plugins
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (app):
- modify `src/contracts/agent-forms.ts`
- modify `src/shared/agent-forms/form-service.ts` · test `src/shared/agent-forms/form-service.test.ts`
- modify `src/plugins/forms/contract.ts`, `src/plugins/forms/main/start.ts` · test `src/plugins/forms/main/start.test.ts`
- modify `src/plugins/primer/manifest.ts`, `src/plugins/primer/main/start.ts` · test `src/plugins/primer/main/start.test.ts`
- modify `src/plugins/audio-picker/manifest.ts`, `src/plugins/audio-picker/main/start.ts` · test `src/plugins/audio-picker/main/start.test.ts`
- modify `src/plugins/workflow/manifest.ts`, `src/plugins/workflow/main/start.ts` · test `src/plugins/workflow/main/start.test.ts`
- modify `src/plugins/workflow/declared/checklist-hook.ts` · test `src/plugins/workflow/declared/checklist-hook.test.ts`
- modify `agent-plugin/scripts/checklist/hook.py` · test `agent-plugin/scripts/checklist/tests/test_hook.py`

Every path is in the app worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-task-list-truth`.

Bookkeeping: `CHANGELOG.md`, under `## Unreleased` › `### Changed`, these three lines:
- `The turn-end task reminder names every task in progress, and skips a turn only while a form, primer or audio picker of the session is still open when the turn ends.`
- `After a compaction, the re-shown plan marks its running task (in progress).`
- `The edit gate's denial no longer lists open items carried over from before.`

Consumes:  nothing. `turnWork.reminderDue` is read as it is in the tree (see Decisions).

Produces:
- `export interface AgentFormOpenQuery { hasOpenForm(ownerId: string): boolean; }` in `src/contracts/agent-forms.ts`.
- `createAgentFormService` returns `AgentFormService<Payload> & AgentFormHolds<Form, Body> & AgentFormOpenQuery`
  in `src/shared/agent-forms/form-service.ts`.
- In `FormsMainExports` in `src/plugins/forms/contract.ts`:
  - `hasOpenForm(sessionId: string): boolean`
  - `addOpenFormSource(hasOpenForm: (sessionId: string) => boolean): Disposable`
- `'forms'` joins `dependsOn.main` in `src/plugins/primer/manifest.ts`, `src/plugins/audio-picker/manifest.ts`
  and `src/plugins/workflow/manifest.ts`. Each start reads it with `api.dependency(formsMainKey)`.
- In `src/plugins/workflow/declared/checklist-hook.ts`:
  - `ChecklistHookReply.running: { id: string | null; number: number; text: string }[]` (was one entry or `null`)
  - `ChecklistHookContext.formOpen: boolean`
  - `checklistHookHandler` deps gain `formOpen(sessionId: string): boolean`
- In `src/plugins/workflow/main/start.ts`: `const forms = api.dependency(formsMainKey);`, beside the other
  `api.dependency` calls at the top of `start`, and the `checklistHookHandler` dep
  `formOpen: (sessionId) => forms.hasOpenForm(sessionId)`. Task 04 also edits `start.ts`: these two members are this
  task's only edits there.
- In `agent-plugin/scripts/checklist/hook.py`: `TASK_WRITE` matches `run`; the pinned texts below.

Decisions:
- The reminder gate is settled in plan.md § Reminder gate (Decided notices): the form skip is "a form is open in the
  session when the turn ends", read from the agent forms service; the reminder names every in-progress task; a turn
  that ends on a plain-text question still gets the reminder; the compaction re-show marks a running plan task
  `(in progress)` and keeps the 10,000-character cut; the edit-gate denial drops its carried-over list.
- The open-form read goes through the forms plugin's main export, not a slot (plan.md § Design review).
- `turnWork.reminderDue`: this task does not edit `src/plugins/workflow/main/turn-work.ts`. Task 02 removes
  `endsOnUser` there, so after 02 `reminderDue` means `didWork && !listTouched`. This task reads `reminderDue` as
  "the turn did work and left the list as it was" and adds the open-form skip beside it in the reply. Until 02
  lands, `reminderDue` also holds the old `endsOnUser` part. That is harmless: the reply ANDs both.
- Three services, one export. A form, a primer and an audio picker are three agent form services in three plugins:
  the forms plugin's agents' service (`agentsService` in `createForms`), the primer plugin's `primerForms`, and the
  audio-picker plugin's `pickerForms`. Each is a `createAgentFormService` result. Forms' export answers for all
  three: its own agents' service, and each source that `addOpenFormSource` registered. The primer and audio-picker
  plugins each register their service's `hasOpenForm` at start. This follows the `sendsAtOnce(rule)` registration in
  `src/plugins/forms/main/start.ts` (`atOnceRules`, one entry per registration, `consumer.track`).
- These services count no form: forms' `confirmForms` (an Allow or Deny round, which a tool call awaits) and every
  preview or sample service.
- `hasOpenForm(ownerId)` on the service is true while a session of the service that is not ended, whose app session
  id (`SessionContext.sessionId`) is `ownerId`, holds an entry in `openForms` with `end === null` and `closed`
  false. A form held for review counts, and so does a form whose submit waits for review. Forms' `hasOpenForm`
  catches a registered source's throw, logs it through the part's `log`, and counts that source as false: the
  checklist hook handler reads it, and a throw there would silence the edit gate and the compaction re-show too.
  The checklist hook's reply for a session with no flow sends `running: []` (was the literal `null`). A submitted or cancelled
  form does not count. Another owner's form does not count, even when it shows in this session's popup (a manager
  route): the question is whether this session's agent left a form open.
- `AgentFormOpenQuery` is a new interface, not a member of `AgentFormService`, so `afterLoad`, `withKnownLayouts`
  and the demo-form fake do not change.
- In `createForms` (forms `start.ts`), widen the `agents` field type to
  `AgentFormHolds<Round, FormBody> & AgentFormOpenQuery`. Forms' `hasOpenForm(sessionId)` returns
  `agents.hasOpenForm(sessionId)` OR any registered source's answer for `sessionId`.
- The primer start calls `api.dependency(formsMainKey).addOpenFormSource((sessionId) => primerForms.hasOpenForm(sessionId))`.
  The audio-picker start does the same with `pickerForms`. Neither disposes the registration itself: the host's
  `consumer.track` removes it at the plugin's stop.
- Update the prose that names the exports: the `FormsMainExports` comment in `src/plugins/forms/contract.ts`, and the
  comment above `formsMainPart` in `src/plugins/forms/main/start.ts`.
- The reply: `remind` gains `&& !context.formOpen`, after `context.reminderDue`. `NO_FLOW_CONTEXT.formOpen` is
  `false`. The handler sets `formOpen: deps.formOpen(session.id)`. Update the `reminderDue` comment on
  `ChecklistHookContext` to "the turn's `TurnWork.reminderDue`: it did work and left the list as it was".
- `running` lists every item `runningItems` picks, in `items` order, each numbered by its place in `items` from 1.
  `[]` when none runs. Replace `runningOf` with this list. The field keeps its name `running`; only its shape changes.
- `hook.py` texts. Each running entry is `{id} "{text}"` for a list item, and `Task {number} "{text}"` for a plan
  task. Join the entries with `", "`. Pin these two templates verbatim:
  - `CHECKLIST_REMINDER_RUNNING = "auri: this turn did work and left the task list as it was. In progress: {running}. Run intake task done <id> for each one that finished. If the work waits on the user or a later turn, leave the list as it is."`
  - `PLAN_REMINDER_RUNNING = "auri: this turn did work and left the plan's tasks as they were. In progress: {running}. Set the Status and tick the box of each one that finished in the plan. If the work waits on the user or a later turn, leave the plan as it is."`
  - `CHECKLIST_REMINDER` and `PLAN_REMINDER` (the open-count texts) do not change.
- `reminder_text` rule. For a plan: name every running entry; with none, use `PLAN_REMINDER`. For a list: name only
  the running entries whose `id` is a string, since only a ledger id names a task to `intake task done`; with none,
  use `CHECKLIST_REMINDER`.
- `_is_checklist_reply` accepts `running` only as a list whose every entry passes `_is_running`. Any other shape,
  `None` included, is a malformed reply, and the hook prints nothing. An older app that sends one entry or `None`
  therefore gets no reminder. That is the existing rule for a malformed reply.
- Compaction re-show: `item_line` for a plan task (no `id`) that is not done and has `running` true is
  `- [ ] {text} (in progress)`. The other lines do not change. `CONTEXT_CAP` and `compact_list` do not change.
- Edit denial: `decide` returns `_deny(CHECKLIST_DENIAL)` for an untracked-list edit. Remove `denial_text`,
  `CHECKLIST_DENIAL_CARRIED` and `CHECKLIST_DENIAL_CARRIED_FOOTER`. Remove "naming the open items carried over from
  before" from the module docstring.
- `TASK_WRITE`: add `run` to the subcommand alternation, so a subagent's `intake task run` is refused
  (plan.md § Ledger shape: "`task run` is a ledger write").

GIVEN a reported list, `reminderDue` true and a form of the session open WHEN the turn ends THEN `remind` is false
GIVEN a reported list, `reminderDue` true and no form open (the turn ended on a plain-text question) WHEN the turn
ends THEN `remind` is true
GIVEN a list with T2 and T4 in progress WHEN the reply is built THEN `running` is
`[{id: 'T2', number: 2, …}, {id: 'T4', number: 4, …}]`, and the stop text is
`… In progress: T2 "…", T4 "…". Run intake task done <id> for each one that finished. …`
GIVEN a plan with tasks 2 and 3 running WHEN the stop hook runs THEN the text names `Task 2 "…", Task 3 "…"`
GIVEN a list whose running items have no id WHEN the stop hook runs THEN the open-count text is printed
GIVEN a read plan with task 2 running WHEN the session compacts THEN its line is `- [ ] <text> (in progress)`
GIVEN an edit before any list and open items in the reply WHEN the edit hook runs THEN the denial is
`CHECKLIST_DENIAL` alone
GIVEN a subagent's Bash call `intake task run --label x` WHEN the bash hook runs THEN it is denied
GIVEN an agents' form with `wait: false` open in app session `a` WHEN `forms.hasOpenForm('a')` runs THEN it is true;
after the user submits it, it is false; `forms.hasOpenForm('b')` is false throughout
GIVEN an open primer of session `a` WHEN `forms.hasOpenForm('a')` runs THEN it is true

Tests:
- `src/shared/agent-forms/form-service.test.ts` — new `describe('hasOpenForm')` with one
  `it.each` `hasOpenForm_FollowsTheOwnersOpenForms: $case`. Rows: no form (false); a `wait: false` form open (true);
  the form submitted (false); the form cancelled (false); another owner's form open (false for this owner); a form
  held for review (true); a user's submit held for review (`heldSubmit` set, true); the session ended (false).
- `src/plugins/forms/main/start.test.ts` — in `describe('forms main part')`, one `it.each`
  `hasOpenForm_AgentsRoundOrARegisteredSource: $case`, set up like `sendsAtOnce_RuleNamesSession_OpenReturnsAtOnce`.
  Rows: an open agents' round of the session (true); none (false); a source that throws (false, one log line); a
  registered source true for the session (true);
  that source disposed (false); the consumer stopped (false); an open confirm round only (false).
- `src/plugins/primer/main/start.test.ts` — `registersItsOpenPrimersWithForms`: the source the primer start passed
  to a fake forms `addOpenFormSource` answers true while a primer of the session is open, and false after it
  resolves. Every primer start test gets the fake forms dependency.
- `src/plugins/audio-picker/main/start.test.ts` — `registersItsOpenPickersWithForms`, the same for a picker. Every
  audio-picker start test gets the fake forms dependency.
- `src/plugins/workflow/declared/checklist-hook.test.ts`:
  - `DUE` gains `formOpen: false`. `CHECKLIST_REPLY.running` becomes `[{ id: 'T2', number: 2, text: 'b' }]`.
    Rows that expect `running: null` expect `[]`. The plan rows expect a list.
  - `checklistHookReply` table, new rows: "a turn that ends with a form open" (`formOpen: true`, `remind` false);
    "a turn that ends on a plain-text question" (`formOpen: false`, `remind` true); "every running item"
    (two ledger items `running: true`, both in `running`); "every running plan task" (two plan tasks in progress).
  - Every `checklistHookHandler` deps object gains `formOpen`. New test
    `Handler_ReadsTheSessionsOpenForm`: `formOpen: (sessionId) => sessionId === 's1'` gives `remind` false for `s1`.
- `agent-plugin/scripts/checklist/tests/test_hook.py`:
  - `REMINDER_RUNNING` and `PLAN_REMINDER_RUNNING` take the new texts. `REPORTED["running"]` becomes `[RUNNING_T2]`,
    and the other constants follow.
  - `DecideTests.test_decide` rows: "stop, two list items running"; "stop, plan tasks 2 and 3 running"; "stop, list
    items running with no id" (the open-count text); "stop, list items running, one with an id and one without" (names
    only the one with an id); "running not a list" (`None`); "running an empty list" (the
    open-count text). The row "edit, no list sent, open items carried over" expects `deny(DENIAL)`; remove
    `DENIAL_CARRIED`. The rows "running with no number" and "running id not a string" wrap their entry in a list.
  - `DecideTests.test_decide` new row "compact, plan task running": the plan list shows
    `- [ ] Write the hook (in progress)`.
  - `DecideBashTests.test_decide_bash` rows: "subagent, task run" (`intake task run --label x`, denied);
    "subagent, task run with the session flag first" (`intake task --session row-7 run --label x`, denied).
  - `MainTests.test_main_against_a_fake_app` takes the new `REMINDER_RUNNING`.
- `src/plugins/workflow/main/start.test.ts`:
  - The harness `dependencies` map (near line 283) and the harness near line 1693 gain a fake forms dependency
    `{ hasOpenForm: (sessionId) => openForms.has(sessionId) }`, `openForms` a `Set` the test sets.
  - The reply assertion near line 2176 expects `running: [{ id: 'T2', number: 2, text: 'b' }]`.
  - New test `ChecklistHook_NoReminderWhileAFormIsOpen`: the setup of `ChecklistHook_RemindsAfterWorkOnAReportedList`
    with an edit; with `s1` in the fake's open set, `remind()` is false; with it removed, true.

Done when: `npm run typecheck` and `npm run lint` pass (`lint:changelog` sees the Bookkeeping lines); the test gate
runs the tests above and the `hook.py` suite. The live check of the reminder with a form left open is task 06's
(Final verification).

Commit: one commit in the app worktree, branch `task-list-truth`, with the `CHANGELOG.md` lines.

## Proof

Commit 841ef5102, layers e4 fix, b4e586d7d fmt · proof: diff read; wave typecheck+lint clean after layer fix and oxfmt · concerns: workflow, primer, audio-picker now depend on forms (forms off takes them down); engine-fakes startEngineMainPart passes no forms fake; hasOpenForm still counts after detach
