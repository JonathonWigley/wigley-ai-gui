# Managers — plan

Feature: managers · Implements: none · Ticket: none
Target: main (wigley-ai-gui) · Written: 2026-12-01

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

The user works through long-lived **manager** sessions instead of managing each session alone. A manager starts
**worker** sessions in any project. The side bar shows a Managers section at the top: each manager folds, with its
workers nested under it. A worker's form goes to its manager first; the manager reviews the recommendations and passes
the form to the user in the manager's own session. The manager answers forms only while the user has turned its
"Answers forms" switch on, and an `approves` choice always reaches the user. When a worker stops, its manager gets a
short report, so the manager can nudge the worker or ask the user.

The settled design is `docs/features/managers/design.md`. The approved look is `docs/features/managers/mock.md`.

## Architecture

- **chat** — `start_session` records its caller as the launched row's starter, and `sessionOpened` carries it;
  `pickControl` sets a control of a running or a resting row as the user's pick does.
- **sessions** — generic side bar seams: a section at the top, rows nested under a parent row, folding, row tags, the
  row in focus; the main-side presenter route (which session presents a session's forms); and `closeRefusal`, which
  asks the close guards and closes nothing.
- **shared agent-forms service** — a form's owning session and its presenting session split; a routing seam holds a
  form or shows it in another session; a session's popup queues several forms.
- **forms** (with primer and audio-picker wiring) — the review hold, the hand-off message, `pass_round`,
  `answer_round`, the answer copy to the presenting session.
- **managers** (new built-in plugin) — roles, links, the presenter route, the Managers section, row tags and parts,
  commands and keys, demo step, self-test, the worker stop report, and a manager's model and effort on its tag.
- **chatroom** — the board row names a worker's manager.
- **agent-plugin** — the `auri:managing-workers` skill a manager loads.

## Preconditions

Each was checked at plan time on `main` at `5e111272` (2026-12-01). `wigley:make` re-runs them first.

- `git -C <repo> rev-parse origin/main` equals the plan's base or is a descendant of `5e111272`:
  `git merge-base --is-ancestor 5e111272 origin/main`.
- No `managers` plugin exists: `test ! -e src/plugins/managers`.
- `start_session` builds `fields` from `profile`, `message`, `headless` only:
  `grep -n "headless: deps.isHeadless(session.id)" src/plugins/chat/main/start-session-tool.ts`.
- `sessionOpened` has no `startedBy`: `! grep -n startedBy src/plugins/chat/contract.ts`.
- `SidebarSection` has no `placement` or `parentOf`: `! grep -nE "placement|parentOf" src/plugins/sessions/contract.ts`.
- `<Leader>bm`, `<Leader>ba`, `<Leader>bf` and `za` in `sessions.sidebar` are free:
  `! grep -nE "'<Leader>b[maf]'" src/plugins/keymap.ts` and no `za` bind with scope `sessions.sidebar` in it.
- `formOfSession` returns the first match: `grep -n "formOfSession" src/shared/page/session-forms.ts`.
- `callFormTool` serves only the open and collect tools: `grep -n "no agent form tool" src/shared/agent-forms/tool-session.ts`.

## Docs written ahead

Commit `7bdfd445` on branch `managers`:

- `docs/features/managers/design.md` (new) and `docs/features/managers/mock.md` (the approved mock)
- `docs/features/session-groups/design.md` — top and nested sections, folding
- `docs/keymap.md` — `<Leader>bm`, `<Leader>ba`, `<Leader>bf`, `za` in the Sessions list, each marked planned
- `docs/features/followups.md` — the Orca mocks item drops its "N children" chip

## Mandatory Reads

- `AGENTS.md` (repo root) — every worker reads § Intent, § Architecture items "A plugin", "A registration", "A slot",
  "A command", "A key", "A session popup", "A session part", "A row activity", "An MCP tool", "An agent form type",
  "A layout", and § README, changelog and boundary, and § Running and testing (self-test and drive rules).
- `DESIGN.md` — every task that draws or adds a primitive tone (02, 07).
- `docs/keymap.md` — tasks that add a key (02, 07).
- `docs/features/managers/design.md` — every task.
- `docs/features/session-groups/design.md` — 02.
- `docs/features/session-popups/design.md` — 04.
- `agent-plugin/scripts/relay/README.md` § the tool contract — 06 (a new tool changes the contract text).
- `docs/features/chatroom/design.md` — 08.
- `docs/features/layouts/design.md` — 07 (a new layout owner).
- `docs/features/demo/design.md` — 07.
- `src/plugins/chat/contract.ts` § `ChatMainEvents` (`turnFinished`), `chatEntriesSlot`, `send`, `sendIntoTurn` — 13.
- `.agents/skills/drive/SKILL.md` — 09 and 12.

## Design Overview

### Flow after the change

```
worker agent ── ask_round ──► forms (worker owns the form)
                                 │ routing.routeOf(worker)  ── sessions.presenterOf(worker) ── managers route
                                 ├─ no route ───────────────► show in worker's popup (as today)
                                 ├─ route, manager not running ► show in manager's popup, label "Form from <worker>"
                                 └─ route reviews, manager running ► HOLD: form open, not shown
                                        │ held → chat.sendIntoTurn(manager) else chat.send(manager): hand-off text,
                                        │        which carries the route's reviewNote
                                        ▼
manager agent ── pass_round {round_id, items} ─► service.present(form with manager's recommendations)
             └── answer_round {round_id, answers, items} (switch on only)
                    ├─ items left for the user ──► present, manager answers pre-filled as draft
                    └─ nothing left ───────────────► service.finishHeld (saved answered_by: 'reviewer')
user answers in manager's popup ──► worker's waiting ask_round returns; Approved-in-form lines go into the
                                    worker's turn; manager gets one copy line by chat.send
link ends / manager process ends ──► routing changed → held and shown forms move to the new route
manager's turn ends, round still held ──► the round shows in the manager's popup

worker's chat.turnFinished ── managers main: worker of a running manager, worker owns no open form
                                 └─► chat.sendIntoTurn(manager) else chat.send(manager): the stop report
```

### Decisions (all settled; the user answered form 1 with every recommendation on 2026-12-01)

- Form hand-off: app message plus `pass_round`; answers go straight back to the worker's call (form 1, Q1).
- Answer mode: an "Answers forms" switch per manager, a row tag while on, flipped by a row action or by the manager
  through a command; `answer_round` answers the sure items and passes the rest (form 1, Q2).
- The chatroom board names each worker's manager (form 1, Q3).
- A link ends at the user's close of either row; a closed manager's workers go back to their project groups
  (form 1, Q4). Managers hears both `sessions.closed` (every user close, a connected row's included) and
  `chat.sessionClosed`; one close releases once. Closing or untagging a manager toasts
  `Manager "<title>" ended: <n> workers back in their projects` when it released at least one worker (manager's note
  on form 1).
- A busy manager: the hand-off goes into its running turn through `sendIntoTurn`, else `send` queues it; the worker's
  call waits, and its soft deadline re-attaches as today (manager's note on form 1).
- A held round never waits with no way out: when the presenting session's turn ends after the hand-off reached
  it and the round is still held, the round shows to the user in that session's popup at once (Ruling C3; task 06).
- Built in, over generic seams in sessions and the shared agent-forms service; no sessions or forms code names a
  manager (Decided, accepted).
- Tagging and attaching are commands (agents reach them through `run_command`); `pass_round` and `answer_round` are
  forms tools (Decided, accepted).
- Rounds get the review hold; the primer and the audio picker move to the manager's popup through the same route with
  no hold (Decided).
- Fold state is sessions' (`uiState`), generic for any nested section (Decided).
- The commands act on the target, else the caller, else the row in focus: the side bar cursor row while the side bar
  holds the keys, else the focused pane's session (Ruling R1: an agent's "tag me" acts on its own row; a key run
  carries no caller, so keys act on the row in focus). No list key: the leader binds are the row actions.
- `managers.attach` takes a `'string'` argument: `''` opens the manager picker (the key binds `arg: ''`), `'none'`
  detaches, any other value is the manager's row id (`checkCommandArg` refuses an optional string).
- A worker whose form is held shows the activity `at manager` (tone `idle`, rank 25: the default layout draws an
  `idle` activity as quiet text and draws no label for `running`; ruling C7); a form shown elsewhere leaves `needs you` on both the worker and the presenting row (Decided).
- One saved field records who answered a form: `answered_by: 'user' | 'reviewer'` (`AgentFormAnsweredBy`). A round
  payload carries `answered_by: 'reviewer'` only for answers `answer_round` gave (Ruling R2).
- The hand-off text's pointer to a skill comes from the route: `PresenterRoute.reviewNote`. Managers passes
  `Load auri:managing-workers first.`, so forms names no skill (Ruling R2).
- A popup with several forms reads `<status> · <n> more` in its status, where `<n>` counts the waiting forms
  (Ruling R7; task 09 shows it to the user).
- **Worker stop reports** (scope addition from "Auri Build Master", Ruling R9): when a worker of a running manager
  finishes its turn or its process ends (`chat.turnFinished`), and the worker owns no open form (held or shown),
  the manager gets a report by `sendIntoTurn`, else `send`: the worker's title, project, how it stopped, and the
  last up to 6 non-empty lines of its last reply. A manager that is not running gets nothing, and the worker keeps
  its own `Turn finished` mark. The manager nudges the worker with `run_command` `chat.sendTo` (arg `{ sessionId,
  text }`; chat's `send` starts a resting worker's process first, which the chatroom's wake never does), or asks
  the user with its own form; the report and the skill say how (tasks 13 and 10, Ruling C2).
- **Changelog and README per task** (Ruling R3): `npm run lint`'s changelog check wants one added `## Unreleased`
  entry for the whole branch, not one per change (`scripts/check-changelog.mts` reads the working tree's
  `CHANGELOG.md` against the merge base). Tasks 01, 02 and 03 each add their own entry, so no wave-1 task waits on
  another for lint (Ruling C12); each lists it under `Bookkeeping:`, not Files, so the main agent writes it at the
  group's commit and the three share no file in their wave; task 06 adds its tools' entry, its
  two README tool rows and `TOOL_COUNT` 36 → 38 in `scripts/readme-coverage.test.mts`; task 07 adds the README rows
  for the `managers` plugin and its `managers.layout` setting; task 14 adds its model-and-effort entry and the
  `managers.model` and `managers.effort` settings to that README row; task 10 adds every other line and repeats none.
- **Manager model and effort** (design.md § Model and effort; task 14): settings `managers.model` (default
  `fable`) and `managers.effort` (default `medium`). Only the tag action (`toggleManager` making a row a
  manager) sets the row's controls of role `model` and `effort` to them, through `ChatMainExports.pickControl`, as the
  user's own pick: a running idle row at once, a working row when its turn ends, a resting row as a saved pick its
  next start passes. A row with no controls yet (never started, resumed from the host, or still attaching) keeps
  the pick pending and takes it when its controls first come (`chat.controls`); a pending pick is not saved, so a
  relaunch before then drops it, and a log line says so (Ruling C1). A missing role or value leaves that control
  and logs one line; a `no choice fable` line is the expected outcome when the harness's model values hold no
  `fable`. A restore never applies them, so
  the user's later pick stands; an untag leaves them.
- The owner-title rule `editableTitle(titles) || label || id`, written in forms, primer and audio picker, stays three
  copies in this plan; a `SessionsMainExports.title(id)` helper is a follow-up (Ruling R6, task 11).
- The close guard and its cancel act on the forms a session owns; mark and release act on the presenting session, so
  closing a manager never cancels a worker's form (Decided).
- A presenting session may close while a form it shows is open or sending; the route ends with it and the form
  moves to its owner's popup (Ruling C4). A moved form keeps the edits the user typed and the page had not
  saved yet: the page carries them across main's close and show of the same form id and saves them into the
  moved form (Ruling C5; task 04).
- Links live in the managers plugin's data keyed by row id; the starter lives only on the launch and the event
  (Decided).
- The first real render of the Managers section goes to the user for sign-off (task 09) before any look work builds
  on it.

### Out of scope

- Dragging rows under a manager; a manager of managers; folding project groups.

## File Structure

Every name below is shared by more than one task. Signatures are exact.

**chat** (01, and 14 for `pickControl`) — `src/plugins/chat/contract.ts`
- `LaunchRequest.startedBy?: string` — the app row id of the session that asked for the launch.
- `ChatMainEvents.sessionOpened.startedBy?: string` — set only on a launched row whose request carried one.
- `ChatMainExports.pickControl(sessionId: string, controlId: string, value: string): void` (14) — a running row as
  the channel's `setControl`; a resting row gets the value in `chat.controls` and as a saved confirmed pick.

**sessions** (02, and 13 for `closeRefusal`) — `src/plugins/sessions/contract.ts`, page and main
- `SidebarSection.placement?: 'top' | 'end'` (default `'end'`); `SidebarSection.parentOf?(row: SessionRow): string | null`
  — the row id this row nests under, which must be a row the same section claims.
- `interface RowTag { text: string; tone: TagTone }`;
  `SessionsPageExports.setRowTag(sessionId: string, sourceId: string, tag: RowTag | null): void`.
- `SessionsPageExports.rowInFocus(): string | null`.
- In `src/plugins/sessions/layouts/layout.d.ts`: `SessionRowInput.depth: number` (0 for a top row),
  `SessionRowInput.fold: 'open' | 'folded' | null` (null: no nested rows), `SessionRowInput.tags: readonly RowTag[]`,
  `SectionInput.placement: 'top' | 'end' | null` (null for Favorites and Recent), `RowKit.foldToggle(parent:
  HTMLElement): HTMLElement`. In `src/plugins/sessions/page/layout/sessions-parts.ts`:
  `interface DrawnRow extends SessionsPart { foldToggle: HTMLElement | null }`.
- `TagTone` moves to `src/contracts/tag-tone.ts` and gains `'accent-outline'`; `src/shared/page/ui/tag.ts`
  re-exports it, and `src/shared/page/layout-host/kit.d.ts` keeps its own copy with the same members (Ruling R5).
- Command `sessions.listFold` (page, scope `sessions.sidebar`), key `za`. Command `sessions.foldRowAt`
  (`sessionsFoldRowAtCommand: CommandKey<string, 'sessions.foldRowAt'>`, page, no key): a click on a row's chevron.
- Page log lines a fold writes, verbatim (Ruling R8; 07's self-test reads them): `[sessions] folded <label>` and
  `[sessions] unfolded <label>`, `<label>` the row's side bar label.
- `interface PresenterRoute { presentIn: string; reviews: boolean; answers: boolean; reviewNote: string }` in
  `src/contracts/presenter-route.ts` (Ruling C14: 02 creates it, sessions' contract re-exports it, forms'
  `presenter-routing.ts` imports it; no file restates its shape);
  `interface PresenterRouteHandle extends Disposable { changed(): void }`;
  `SessionsMainExports.addPresenterRoute(route: (ownerSessionId: string) => PresenterRoute | null): PresenterRouteHandle`;
  `SessionsMainExports.presenterOf(ownerSessionId: string): PresenterRoute | null`;
  `SessionsMainExports.onPresenterChanged(listener: () => void): Disposable`.
- `SessionsMainExports.closeRefusal(sessionId: string): string | null` (13) — asks every close guard and closes
  nothing: the first guard's reason, or null.

**shared agent-forms** (03) — `src/contracts/agent-forms.ts`, `src/shared/agent-forms/`. The generics are `Form` and
`Body`, as the repo names them.
- `PresentedAgentForm<Form, Body>.ownerSessionId: string` (`sessionId` stays the popup's session).
- `PresentedAgentForm<Form, Body>.ownerLabel: string` — `project · heading` as the owner's own popup labels the
  form, also when `label` is a route's label; the close guard's refusal and cancel texts name it (Ruling C6).
- `interface AgentFormRoute { presentIn: string; label: string; hold: boolean }`.
- `interface AgentFormRouting<Form> { routeOf(ownerSessionId: string, form: Form): AgentFormRoute | null;
  onChanged(listener: () => void): Disposable; held(form: HeldAgentForm<Form>): void }`.
- `interface HeldAgentForm<Form> { formId: string; ownerSessionId: string; form: Form }`. `formId` is the page's
  round id and the saved form's file name `<formId>.json`.
- `AgentFormServiceDeps<Form, Body, Payload>.routing?: AgentFormRouting<Form>`.
- `interface AgentFormHolds<Form, Body> { heldForm(formId: string): HeldAgentForm<Form> | null;
  present(formId: string, form: Form, draft: Body | null): 'shown' | 'not-held';
  finishHeld(formId: string, body: Body): 'finished' | 'not-held' }`;
  `createAgentFormService(deps): AgentFormService<Payload> & AgentFormHolds<Form, Body>` (Ruling R4).
  `AgentFormService`, `afterLoad` and forms' `withKnownLayouts` do not change.
- A held form calls no `presenter.show`; its move to shown calls `presenter.show`; its end calls
  `presenter.close(formId)`, as a shown form's does. So a routing owner tracks its held forms from `held`, `show` and
  `close` alone (Ruling R4).
- `routing.held` runs when a form becomes held, and again when a route change moves a held form's hold to
  another `presentIn`, so the new presenting session gets the hand-off (06 cold read, gap 2).
- `type AgentFormAnsweredBy = 'user' | 'reviewer'`; `AgentFormType.payload(form, outcome, body, messagePosted,
  answeredBy: AgentFormAnsweredBy)` and `AgentFormType.handedBackPayload(form, outcome, body, messagePosted,
  answeredBy: AgentFormAnsweredBy)`; `SavedAgentForm.answered_by: AgentFormAnsweredBy`;
  `AgentFormStore.finish(record, outcome, body, answeredBy?: AgentFormAnsweredBy)` (default `'user'`) (Ruling R2).

**shared page and forms page** (04) — `src/shared/page/session-forms.ts`, `src/shared/page/session-form-popups.ts`,
`src/plugins/forms/contract.ts`, `src/plugins/audio-picker/contract.ts`
- `SessionForm.ownerSessionId: string`; `PresentedRound.ownerSessionId: string`; `OpenRound.ownerSessionId: string`.
- `formsOfSession<Form extends SessionForm>(state: SessionFormsState<Form, string>, sessionId: string): Form[]`;
  `ownersShownElsewhere<Form extends SessionForm>(state: SessionFormsState<Form, string>): ReadonlySet<string>`;
  `sessionPaneView<FormView extends string>(state: SessionFormsState<SessionForm, FormView>, formId: string,
  formView: FormView): FormView | 'review' | 'idle'`.
- `interface PopupForm { formId: string; status: string; count: number }`;
  `SessionFormPopups.mount(sessionId: string, formId: string, root: HTMLElement, restored: boolean): void`;
  `SessionFormPopups.sync(formOf: (sessionId: string) => PopupForm | null, ownersElsewhere: ReadonlySet<string>): void`.
- `AudioPickerChannel.invoke.readAudio(formId: string, at: AudioPosition): Promise<Uint8Array | null>`.
- A session's popup shows its forms one at a time, oldest first; `closeForm` activates the session's next form.

**forms** (06) — `src/plugins/forms/`, `src/shared/agent-forms/presenter-routing.ts`
- Tools `pass_round` and `answer_round` beside `ask_round` (`ROUND_PASS_TOOL`, `ROUND_ANSWER_TOOL` in
  `src/plugins/forms/main/mcp-wording.ts`).
- `interface HeldRound { roundId: string; presentIn: string }`; main slot
  `formsHeldSlot: KeyedSlotKey<readonly HeldRound[], 'main', 'forms'>` (`forms.held`, keyed by owner row id).
- `MainItemKind.reviewText?(item: Item): string`.
- `interface PresenterRoutes` (`presenterOf` and `onPresenterChanged`, typed with `PresenterRoute`) and
  `presenterRouting<Form>(deps): AgentFormRouting<Form>` in
  `src/shared/agent-forms/presenter-routing.ts`, shared by forms, primer and the audio picker.
- A round payload carries `answered_by: 'reviewer'` after `note` only for answers `answer_round` gave.

**managers** (05, 07, 13, 14) — `src/plugins/managers/`
- `interface ManagersState { managers: Record<string, { answersForms: boolean }>; workers: Record<string, string> }`
  (row id → manager row id); `EMPTY_MANAGERS_STATE`; main slot
  `managersStateSlot: SlotKey<ManagersState, 'main', 'managers'>` (`managers.state`).
- `interface ManagersReleased { managerId: string; managerTitle: string; workers: number }`; main event
  `released: ManagersReleased` (`ManagersMainEvents`), for main readers.
- `ManagersChannel`: `invoke: { toggleManager(rowId: string): Promise<void>; attach(rowId: string, managerId: string |
  null): Promise<void>; toggleAnswers(rowId: string): Promise<void> }`; `messages: { released: ManagersReleased }`,
  which the page toasts.
- The presenter route answers a worker with `{ presentIn: <its manager>, reviews: true, answers: <the switch>,
  reviewNote: 'Load auri:managing-workers first.' }`.
- Commands `managers.toggleManager`, `managers.attach` (`arg: 'string'`), `managers.toggleAnswers`, all page,
  `targets: true`; keys `<Leader>bm`, `<Leader>ba` (`arg: ''`), `<Leader>bf`.
- Row tag sources `managers` (`Manager`) and `managers.answers` (`Answers forms`), both tone `accent-outline`; row
  activity source `managers`: `{ word: 'at manager', tone: 'idle', rank: 25 }`.
- `const MANAGER_REVIEW_NOTE = 'Load auri:managing-workers first.'` in `src/plugins/managers/main/review-note.ts`
  (05), the route's `reviewNote` and the stop report's last line (13) both use it.
- Stop reports (13) in `src/plugins/managers/main/stop-reports.ts`.
- Settings `managers.model` (default `'fable'`) and `managers.effort` (default `'medium'`) (14);
  `createManagerControls(deps: ManagerControlsDeps): { tagged(rowId: string): void; finished(event: { sessionId:
  string; how: 'idle' | 'rested' }): void; controlsChanged(rowId: string): void }` in
  `src/plugins/managers/main/manager-controls.ts` (14).

**chatroom** (08) — `BoardRow.manager: string | null`.

### New files and why

- `src/plugins/managers/**` — the new plugin (everything is a plugin; manager knowledge lives here alone).
- `src/contracts/tag-tone.ts` — `TagTone` where the sessions contract may import it (`scripts/check-layers.mts`
  forbids the contract an import from `src/shared/page`).
- `src/contracts/presenter-route.ts` — `PresenterRoute`, one definition that sessions and the shared
  agent-forms routing both import (Ruling C14).
- `src/plugins/managers/main/review-note.ts` — `MANAGER_REVIEW_NOTE` in its own module, so 13's
  `stop-reports.ts` does not import `main/start.ts`, which imports it back (cold read, gap 5).
- `src/plugins/sessions/main/presenter-routes.ts`, `page/row-folds.ts`, `page/row-tags.ts`,
  `main/selftest-nesting-script.ts`, `page/selftest-nesting.ts` — sessions' new seams and their self-test (02).
- `src/shared/agent-forms/presenter-routing.ts`, `src/plugins/forms/main/review.ts`,
  `src/plugins/forms/main/review-tools.ts` — the review hold and the two tools (06).
- `src/plugins/managers/main/manager-controls.ts` — the model and effort a tag sets (14).
- `agent-plugin/skills/managing-workers/SKILL.md` — how a manager agent handles hand-offs, `pass_round`,
  `answer_round`, stop reports and its workers (10).

### Boundary rules

- No file outside `src/plugins/managers/`, the skill and the docs names "manager" or "worker". Sessions and forms
  speak of presenter routes, presenting and owning sessions, review and answers. Two named exceptions: chatroom's
  `BoardRow.manager` field with its doc comment and the `chatroom_board` description (chatroom never says "worker");
  and the `reviewNote` text managers passes, which forms sends as it is and never writes itself (Ruling R2).
- `managers` depends on `sessions` and `chat` (main and page), and reads `forms` (page, for `forms.held`; main, for
  `forms.held` in the stop report). Forms never depends on managers. Chatroom reads `managers` (main).

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 03 → 06 → 07 → 13 → 14 → 10 → 11 → 12 (02 → 05 → 07 joins it at 07)

### Wave 1
- [x] [Starter on launch](01-starter-on-launch.md)
- [x] [Sessions side bar seams and presenter route](02-sessions-seams.md)
- [x] [Agent-forms routing and owning session](03-agent-forms-routing.md)

### Wave 2
- [x] [Managers main: roles, links, route](05-managers-main.md) — after 01, 02
- [x] [Forms review hold and manager tools](06-forms-review.md) — after 02, 03

### Wave 3
- [x] [Form popups queue per session](04-popup-queue.md) — after 03, 06 (both edit `src/plugins/forms/contract.ts`)
- [x] [Managers page: section, tags, commands](07-managers-page.md) — after 02, 05, 06
- [x] [Board names the manager](08-board-manager.md) — after 05

### Wave 4
- [x] [Worker stop reports](13-worker-stop-reports.md) — after 05, 06, 07

### Wave 5
- [x] [Manager model and effort](14-manager-model-effort.md) — after 07, 13 (each edits `manifest.ts` and `main/start.ts`)

### Wave 6
- [x] [Slim worker rows](15-slim-worker-rows.md) — after 07, 14
- [x] [Manager hook points](16-manager-hook-points.md) — after 13, 14
- [x] [Chatroom reporting lines](19-chatroom-hierarchy.md) — after 08

### Wave 7
- [x] [First render sign-off](09-render-signoff.md) — after 04, 07, 15 (second render: slim worker rows)
- [x] [Clear and make exemption](18-clear-and-make-exemption.md) — after 13, 16
- [x] [Answers held: the service](17-answers-held-service.md) — after 16

### Wave 8
- [x] [Answers held: the stop forms and callout](21-answers-stop-forms.md) — after 17
- [x] [A manager's posts reach its workers in full and at once](22-manager-posts-wake.md) — after 19
- [x] [A worker carries its manager's rules at every start](23-worker-rules.md) — after 05, 13, 18

### Wave 9
- [x] [README, changelog, AGENTS.md and skill](10-readme-skill.md) — after every build task but 20

### Wave 10
- [x] [A manager closes its worker](20-manager-closes-worker.md) — after 18, 10 (10 creates the skill this task edits)
- [x] [A worker's question, blocker or handoff reaches its manager](24-worker-asks-reach-manager.md) — after 22

### Wave 11
- [x] [Doc re-read](11-doc-reread.md) — after every build task, 09 and 10

### Wave 12
- [ ] [Final verification](12-final-verification.md) — after every other task

## Run log

Review base: ded611a0

### Groups
- 01 · hard · 709a6d7c · diff read: LaunchRequest.startedBy and sessionOpened.startedBy present; wave 1 typecheck passes · concerns: saved-session test assumes save without restore; origin table now toStrictEqual
- 02 · hard · ceb1bbcf · diff read: every Produces item present (contract, layout.d.ts, DrawnRow.foldToggle, TagTone accent-outline, listFold za, foldRowAt, fold log lines); wave 1 typecheck passes · concerns: formatting needs lint:fix; sidebar-view.test.ts edited outside Files (compile only); preview test expectations moved for the new top-section sample; self-test steps 1 and 4 unverified; two != null checks
- 03 · deep · 9ff4cc52 · diff read: every Produces item present (PresentedAgentForm owner fields, AgentFormRoute/Routing/HeldAgentForm, AgentFormHolds, answeredBy, answered_by); wave 1 typecheck passes · concerns: eight caller test files outside Files gained 'user' and owner fields; formatting needs lint:fix; it.each rows with expects in closures; a moved form re-shows at its last saved draft until 04
- 05 · deep · df162397 · diff read: contract (ManagersState, slot, ManagersReleased, events, channel with released), manifest, main part, MANAGER_REVIEW_NOTE present; registered in main.ts and manifests.ts; compile with wave 2 · concerns: manifest gains settingInfo {} (definePlugin needs it); start tests seed managers.json through harness.restart; released fires with workers 0 (07 toasts only when >0); no demo step until 07; title map duplicates sessions' titles()
- 06 · deep · 4ad2c6db · diff read: pass_round/answer_round in formsTools, HeldRound + formsHeldSlot in forms/contract.ts, presenterRouting in shared/agent-forms; wave 2 typecheck clean; worker ran the 10 touched test files (392 pass) · concerns: self-test row counts unverified; pass_round recommend_action on a question refuses naming missing recommend; heldRound_HoldMoves expects the hand-off twice where the spec says one; worker fixed answersResult answeredBy args and describe-time finding parses after a compile failure
- 04 · hard · 7d313c20 · diff read: session-forms queue (formsOfSession, ownersShownElsewhere, sessionPaneView, closedUnsaved), session-form-popups mount/sync, ownerSessionId on PresentedRound/OpenRound, readAudio keyed by formId; wave 3 typecheck clean · concerns: 7 test files edited outside Files to compile; popupFormOf exported beyond Produces; second-form popup test asserts [add, open] not open twice; a form closed mid-save carries savingRevision; forms-view queue test assumes roundView.element is the mounted root
- 07 · deep · c7e4f370 · diff read: managers page part, foot, layouts, three commands and binds, picker scope, demo steps, self-test; worker fixed 2 test row types; wave 3 typecheck clean; worker ran src/plugins/managers tests (103 pass) · concerns: managers.layout README row has no description; rowParts positive rows depend on the base kit under the fake DOM; long lines hand-wrapped (lint:fix may reformat); docs/features/managers/design.md line 22 still says not built yet (task 10/11)
- 08 · standard · dbd239bd, 77195c19 · diff read: BoardRow.manager, BoardInputs.managers, managerNames from managers.state, refreshEveryRoom; worker fixed 1 test row type; wave 3 typecheck clean; worker ran src/plugins/chatroom tests (455 pass) · concerns: managersStateSlot published in the test harness without the owning plugin declared — passed
- 13 · deep · 9e9c853a · diff read via report and targeted tests: stop-reports.ts, closeRefusal, turnFinished wiring, reads.main forms+workflow; typecheck clean; managers, session-list and forms main tests pass (851) · concerns: titleOf returns an empty label rather than the row id; cutToCodePoints moved to src/shared (forms import lines changed); test rows m/w not m1/w1
- 14 · deep · 6be57eff · diff read: pickControl in chat contract, chat-sessions and start; createManagerControls wired to the tag, turnFinished and chat.controls; typecheck clean; managers and chat tests 2849 pass · concerns: AGENTS.md chat exports line lacks pickControl (task 10); long lines for lint:fix; flush timing assumptions in pickControl and restart tests; finished applies without re-checking activity (decision 12 as written); also fixed task 01's saved-session test that skipped restore
- 19 · hard · f13e3eee · diff read against Produces (ReportingLines, reportingRefusal in reporting-lines.ts, checked last in checkedPost); wave 6 typecheck clean; 211 chatroom tests pass · concerns: ReportingLines doc comment reworded to name no role; oxfmt may reflow test lines (lint:fix at the gate); CHANGELOG, README and AGENTS.md lines left to task 10
- 16 · deep · 67248ad1 · diff read: PresenterRoute {presentIn, reviews, hooks}, hookLines, createManagerHooks, stop report via turn-end hooks; wave 6 typecheck clean; golden regenerated; forms, managers, sessions, primer, audio-picker tests pass · concerns: PresenterHook.line takes PresenterHookEvent & {stop: P}, since Extract over the two-point form stop gives never; hookLines calls each hook through one cast; the answers-switch-off answer_round row dropped as a duplicate; managers design.md lines 8 and 84 stale (task 11)
- 15 · hard · 3b6405e8 · diff read: SidebarSection.nestedLine, slim rows, workerLine in managers page; wave 6 typecheck clean; sessions and managers page tests pass (1048), two stale sessions-view tests fixed · concerns: tokenCount copied from the agent box layout (layouts import nothing); workerLineFacts and PREVIEW_NESTED_LINE exported for tests; slim row keeps the session-row-edge tone class with the edge hidden; sidebar-view.test.ts edited outside Files for the new line argument; long lines left for lint:fix
- 17 · deep · 00dd2e55 · diff read against Produces; typecheck clean; agent-forms and forms review tests 290 pass · concerns: relay README saved-file fields lack answered_by and sent_back (task 21); owner cancel or end while answers held closes the form with no routing callback, task 21 reads not-held as gone; returned draft keeps the old form's shape if the reviewer changes items; lint:fix at the gate
- 18 · deep · 8af264fd · diff read against Produces; typecheck clean; agent-commands and managers main tests 186 pass; boundary, layer, changelog, plugin-type and readme rules 386 pass · concerns: agent-commands start.test drives a real docs page command; a test reads a closure variable through a cast; a rejecting toolCaller is not caught (the contract resolves null); lint:fix at the gate
- 21 · deep · 0a5373da · diff read against Produces; typecheck clean; forms, managers and readme-coverage tests 1561 pass, golden file matches · concerns: callout render sign-off pending (sent to Harness when the stills land); docs/features/managers/design.md:86 stale one-line copy (task 11); layout.d.ts does not name div.item-callout; 'not-held' reply also covers a gone form; lint:fix at the gate
- 09 · standard · 90f6e935 · second render stills (scratchpad render-09b) approved by the user through Harness 3782 with line 2 reordered and spend dropped; managers page tests 49 pass; typecheck clean · concerns: no managers.* drive action; fake hold cannot keep At manager up (render used fake cold + chat.holdCompactions)
- 22 · opus-medium · e83bed12 · Diff read; npm test -- src/plugins/chatroom/ 501 passed, types clean. Typecheck of the whole tree waits for task 23's edits to land. · concerns: Empty-to post in the worker's thread skips the unread check (tracksUnread), so it may repeat once after a read; a cursor peek in room-service.ts would close it.
- 23 · opus-high · adc0223f · Diff read; npm run typecheck clean; npm test -- src/plugins/chat/ src/plugins/managers/ src/plugins/chatroom/ scripts/readme-coverage.test.mts: 88 files, 3190 passed. · concerns: A worker closed while resting keeps its queued release line (one map entry per closed worker); link-notes copies stop-reports' sendIntoTurn-else-send pattern (one helper later); formatter not run (lint:fix at the gate); resume keeps the first system prompt, so task 12 checks a resumed worker gets the note at its turn start.
- 10 · opus-medium · a0c87d0c · Diff read: skill read whole against the tools and texts; readme coverage 240 passed; styles, changelog and boundary checks pass. · concerns: npm run lint's layer check fails on files this run added (agent-form-fakes.test-support.ts imports src/contracts; forms start.test.ts imports chat contract; managers page start.test.ts imports the fakes): fix at the gate; oxfmt may reflow AGENTS.md and README lines (lint:fix at the gate).
- 24 · standard · afc937a2 · Diff read: isLinePost gains the worker-ask case (reportsTo(sender) === row, addressed, WAKING_KINDS); npm test -- delivery.test.ts 36 passed; typecheck clean (vitest typecheck). · concerns: none beyond: delivery.test linePost_ByState gained an isWorkerAsk field on every row
- 20 · deep · d9f40af1 · Diff read: closeExemption checks the six conditions in order with the task's reason; wired beside makeExemption with one hoisted held reader; skill section added. typecheck clean; npm test -- src/plugins/managers/main/ 170 passed. · concerns: The resting-worker row cannot catch a dropped !info.running check (a resting idle row passes the idle clause anyway). The start.test counts only undisposed exemptions, since startPart's restart leaves disposed ones in the fake's array.
- 11 · standard · 3ac5d975 · Diff read; Done-when grep prints nothing; turn-end and the absent reviewNote field checked against src/contracts/presenter-route.ts and src. · concerns: The plan named worker-turn-end and a route reviewNote field; the code has turn-end and no such field, and the docs state the code. keymap, session-groups and chatroom docs already matched.
### Contract changes
- 13: stopReportText gains a required flow: Pick<SessionFlow,'workflow'|'stage'> | null field for the workflow line; no other task calls it.
- 15: sessions seam grows SidebarSection.nestedLine?: SessionPart, SessionRowInput.slim, RowKit.slimLine and a line argument to SessionsParts.row (as planned; a contract change to the sessions seam other plugins can use) · consumers: 09, 11
- 16: PresenterHook.line(event: PresenterHookEvent & { stop: P }) in place of Extract<PresenterHookEvent, { stop: P }> · why: Extract gives never for the two-point form stop · consumers: 17, 18, 21
- 17: AgentFormRouting and presenterRouting gain a Body type argument (default unknown); forms review.ts passes FormBody. Store gains sentBack and SavedAgentForm.sent_back; form-store exports sentBackEntry.
- 18: AgentCommandToolDeps takes riskyExemptions(): readonly RiskyExemption[] in place of riskyExemption(run); steps 1-3 run in tools.ts. agent-commands design.md's run_command reply cell lists the exempt reply.
- 23: createLinkNotes(deps).changed(before, after, launchedRowId) — a third argument, since the launch link cannot be told from the two states; it also returns dispose(), and LinkNotesDeps gains onTurnStarted.
- Task 11 found: the presenter hook point is turn-end (not worker-turn-end), and PresenterRoute has no reviewNote or answers field; the switch is a before-user hook line.
### Rulings
- 01: prepareLaunch test adopts prepared.adopt rather than adoptRun(), so a starter leaking from prepareLaunch would show · group 01
- 02: RowFolds has no fold(); every path toggles · group 02
- 02: rowInFocus returns the cursor row only when main knows it, else the shown pane's session · group 02
- 02: foldRowAt sits in the manifest group list · group 02
- 03: test labels avoid the words manager and worker (boundary rule) · group 03
- 03: a held form that becomes shown opens with its opening draft · group 03
- 03: openForm sets session.open itself so a held callback finds the form · group 03
- 03: isUserSubmitted covers reviewer answers · group 03
- Scope addition (Harness 3429): task 13's stop report gains a workflow line (workflow id and stage from workflow.flows), so a manager sees a worker reach plan ready; task 10's skill gains the plan-to-make section. The approvals default (3427) and a risky-command exemption for clear-and-make wait on the user's answers (question 3438 to Harness).
- 05: released fires also with 0 workers; the page toasts only when workers > 0 · group 05
- 3438 answered by the user (Harness 3464, 3466): Q1 choice 1 — a manager answers every unblock or approval with no approves tag by default and reports each; approves items reach the user pre-filled; the Answers forms switch stays, off by default, for design and scope questions only. Q2 choice 1 — the Allow is skipped only when a manager runs clear-and-make on its own linked worker at planReady; a new task builds that seam.
- User's form flow (Harness 3464, 3467) and rule 10 (3456): the user's answers to a passed form stop at the manager for review before release to the worker; both manager stops are general hook points and the switch is one behaviour on the first. How the callout, the hook registry and the answer_round gate work is asked in 3517; the new tasks wait on that answer, and waves 3-5 go on.
- 3517 answered (Harness 3538): Q1 choice 1 — release_round sends the user's answers to the worker unchanged; return_round reopens the same form with the user's answers as draft and a callout per item. Q2 choice 1 — named hook points before-user and after-user with registered behaviours {stop, line(form)}, generalizing reviewNote; the form hand-off is its own specific hook, shaped so a later general 'worker contacts manager' event can sit beside it. Q3 choice 1 — answer_round refuses only approves items and drops its switch check; the switch is a line in the before-user hand-off. New tasks 16 and 17.
- Harness 3573: the worker stop report becomes a third named hook point (worker-turn-end) on the same registry, so behaviours such as plan ready → clear-and-make hang off it. Folded into task 16.
- Render 09 (Harness 3588): manager row approved as rendered. Worker rows slim down: no card, indented behind the rule; line 1 state dot, title normal weight, Needs you tag only when it applies; line 2 faint: project · model · effort · context tokens · time running or idle · spend (RosterAgent fields minus tools); no context bar, chips, icon row or tool list. New task 15; 09 stays open for a second render after 15. A manager control panel goes to the app's follow-ups (task 10), not built now.
- Message hierarchy (Harness 3633, 3638): the chatroom refuses a post outside the sender's hierarchy and names who to send it to. Allowed: a subagent to the main agent that started it; a worker to its manager and to workers of the same manager; a manager to its workers, other managers and the user. Decided: a session with no manager keeps today's free addressing, its subagents still only to it (Harness's reading, taken). New task 19, built in this plan.
- Q2 of 3438 (Harness 3464): new task 18, the risky-command exemption for clear-and-make on a manager's own linked worker at planReady.
- Decisions Store 94/108: the decision command list is final (wigley-agents/tools/decision/README.md, branch decisions-store); task 10's ledger section uses it.
- 19: the ReportingLines comment names no role (boundary rule) in place of naming managers.state · group 19
- 16 contract change: PresenterHook.line(event: PresenterHookEvent & { stop: P }) in place of Extract<PresenterHookEvent, { stop: P }>, which is never for before-user and after-user; consumers 17, 18, 21 write hooks the same way · group 16
- 15: two sessions-view tests stale since an earlier wave were fixed in this group (parentOf guard logs once per draw; tag order uses a non-Tag activity) · group 15
- Harness 3734 (user): Q1 task 18 exempts the target stage's declared auto action (choice 1; the user knows a workflow file edit widens it). Q2 task 20: an idle worker closes with no Allow, a busy one only with the Allow; the skill says close only an idle worker with its work pushed. Held answers release unchanged in the three Decided cases (no comment).
- OpenForm.heldSubmit {presentIn, body} replaces answersHeldFor and heldBody; releaseAnswers and returnAnswers refuse after detach, heldAnswers does not · group 17
- AgentCommandToolDeps.riskyExemption(run) became riskyExemptions(): the list in order, so tools.ts can skip toolCaller when none is added · group 18
- holdAnswers reuses holdsFor; heldRound and answersHeld share holdAt; passRound_UserSubmits test removed as its claim no longer holds · group 21
- Harness 3782: approved; no At manager tag on worker rows (user's Q2 choice 2); line 2 = time · tokens · project · model · effort, no spend (user's note, Harness settled the order) · group 09
- Harness 3779 (decided by Harness as manager, reported to the user as Decided): a manager's post reaches a busy worker at once inside its running turn (Q1 choice 1); a worker's rules are a fixed app note plus text each manager sets with set_worker_rules, carried at every process start (Q2 choice 1); manager-to-manager posts wake the same way. Tasks 22 and 23 added in wave 8; 10 depends on them.
- 22: a pending line post with an empty to in the row's thread is never returned by unreadAddressed, so it goes out without the unread check (tracksUnread false); a possible repeat is harmless. · group 22
- 22: a line post sendIntoTurn did not take goes out by send at once when the row is idle by then, instead of waiting for the next idle turn end. · group 22
- 23: docs/features/chat/design.md does not exist; the row-reader paragraph went into docs/features/agent-chat/design.md. · group 23
- 23: a resumed Claude conversation keeps its first request's system prompt (agent-chat design, --system-prompt-snapshot), so link-notes holds the latest note or release line for a resting worker and sends it at its next turn start. · group 23
- 23: edits outside Files only add workerRules: '' to manager literals (demo-steps, chatroom and managers tests). · group 23
- 10: the Decisions section runs the decision recall steps only when the decision command is on PATH and returns a domain for the session; else it reads the user's answers from the conversation (the app works for anyone). · group 10
- 10: the manager control panel follow-up and the keymap planned marks moved to task 11 (outside 10's Files). · group 10
- Harness 3850 items 1 and 5 (c49eddc7): the manager checklist exception and an Intake section in managing-workers. Ledger with no decisions domain: the standing checklist is the ledger (worker's ruling, kept). Items 2 and 4 written as follow-ups. Callout after the card's whole head (35bb6395, user sign-off via Harness 3860).
- Harness 3876 (user's item 3): task 24 added in wave 10 — a worker's question, blocker or handoff addressed to its manager is a line post. Row mark and waking a resting manager become follow-ups.
### Review rounds
- Fix range 61a3c26e (forms, primer, picker): Low — local guards and label carry, each pinned by a row; closes on commit and the test gate.
- Fix range 4d9ccc9d (docs): None — prose only.
- Fix range 0436d6e6 (shared forms, contracts, chat): Medium — presenter re-mark, closeForm and returnSubmit change shared form plumbing; correctness re-review over the fix commits.
- Fix range 9383bd19 (sessions, managers page): Low — one activation dropped, one CSS selector, test rows; closes on commit and the test gate. The managers self-test's fold step still expects the boss activated: fixed with the A2 managers half.
- Fix range 081cb2c0 (agent-commands): Low — one abort guard with its row, a test-only cleanup; closes on commit and the test gate.
- Fix range 43163758 (managers main): Medium — link-note state reworked, three helpers extracted across stop reports, exemptions and link notes; correctness re-review over the fix commits with 0436d6e6.
- Fix range 8a7617dd (managers rules tool): Low — a guard moved onto the project mechanism, a self-test expectation dropped; closes on commit and the test gate.
- Fix range ae36a319 (form autosave, A1): Medium — shared autosave rewritten past AutosaveDeps for per-instance results and a kept-draft flush; correctness re-review over the fix commits.
- Fix range 9c88b507 (forms holds and review tools, A2/A5/A6): Medium — the review tools moved to their own contribution and the shared fake reworked; correctness re-review over the fix commits.
- Re-review cycle 1: lane A (0436d6e6, ae36a319, 9c88b507) NEEDS FIXES 1 important 2 minor; lane B (43163758) NEEDS FIXES 1 important (repeat, Harness 3992 chose the stated fix) 2 minor
- 120cfebe autosave instance rule opt-in — Low: one condition restoring pre-A1 behaviour for callers without keptDrafts, row added
- c16f8aa4 re-review minors — Low: test fake, comment reflow, one log guard
- b1f2782d link-notes lastTold — Low: one lookup shared with owe, two rows pin it; closes the review
### Test gate
