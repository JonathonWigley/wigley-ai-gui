# 06 — Scheduling controls by the task's harness

Status: not started
Type: Task
Rung: hard · changes the `EditorChoices` contract between scheduling's main and page sides, and the task tools' deps
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/shared/harness-profiles.ts`
- test `src/shared/harness-profiles.test.ts`
- modify `src/plugins/scheduling/contract.ts` (`EditorChoices`, about line 86)
- modify `src/plugins/scheduling/main/start.ts` (`controlsHarness`, about line 188; `editorChoices`, about line 704;
  `toolDeps`, about line 710)
- modify `src/plugins/scheduling/main/task-tools.ts` (`TaskToolsDeps`, about line 145; `readControls`, about line 328;
  the two `capControls` calls, about lines 451 and 592)
- modify `src/plugins/chat/main/lookups.ts` (`harnessOfProfile`'s body only)
- modify `src/plugins/scheduling/page/schedules-state.ts` (`taskDetailInput`, `newTaskEditor`, `taskEditor`,
  `editorRows`, `draftOf`)
- test `src/plugins/scheduling/main/start.test.ts`
- test `src/plugins/scheduling/main/task-tools.test.ts`
- test `src/plugins/scheduling/page/schedules-state.test.ts`
- test `src/plugins/scheduling/page/start.test.ts` (the `CHOICES` fixture, about line 27)
- modify `docs/features/scheduled-tasks/design.md` (the **Start controls from the harness** bullet, about line 396)

Bookkeeping:
- remove "Scheduling offers the first harness's controls, not the task profile's harness's" (about line 840) from
  `docs/features/followups.md`.
- `CHANGELOG.md` under `## Unreleased`, `### Fixed`: `- The Schedules editor and the scheduling tools offer and cap the controls of the agent that runs the task's profile, not the first agent's.`

Consumes: `AgentHarnessRegistry.get()`, `AgentHarness.startControls()`, `AgentHarness.capControls()` (tree:
`src/contracts/agent.ts`) · `registeredProfiles`, `listedHarnesses` (tree: `src/shared/harness-profiles.ts`) ·
`coreAgentHarnessesSlot` (tree: `src/contracts/core-state.ts`)

Produces:
- `export function harnessDeclaring(harnesses: Pick<AgentHarnessRegistry, 'get'>, infos: ReadonlyMap<string, AgentHarnessInfo>, profile: string): AgentHarness | null`
  in `src/shared/harness-profiles.ts`
- `EditorChoices.controls: Readonly<Record<string, SessionControl[]>>` in `src/plugins/scheduling/contract.ts`
- `TaskToolsDeps.controlIds(profile: string): string[]` and
  `TaskToolsDeps.capControls(profile: string, controls: Readonly<Record<string, string>>, cap: Readonly<Record<string, string>>): Record<string, string>`
  in `src/plugins/scheduling/main/task-tools.ts`
- `export function controlsOf(choices: EditorChoices, profile: string): readonly SessionControl[]` in
  `src/plugins/scheduling/page/schedules-state.ts`

No other task consumes these.

## What changes

**Now:** `controlsHarness()` (start.ts, about line 188) is the first registered listed harness. The editor's
`editorChoices.controls`, the tools' `controlIds` and their `capControls` all read it, whatever harness declares the
task's profile.

**After:**

1. `harnessDeclaring(harnesses, infos, profile)`: `infos` is `core.agentHarnesses` as published, where the
   registry's clash rule has already left out each name an earlier harness holds. It finds `profile` in
   `registeredProfiles(listedHarnesses(infos))` and answers `harnesses.get(<its harnessId>)`; null when no published
   profile has the name. A harness's own `info()` and `list()` order are not read: chat's
   `harnessOfProfile_ClashingName_ReturnsTheHarnessThatPublishesIt` pins why.
2. `start.ts` reads the published slot as contributions' start does (`api.state.read(coreAgentHarnessesSlot)`, its
   `all()` at each call) and deletes `controlsHarness`. `profileNames()` reads the same published infos in place of
   `registeredInfos(services.agentHarnesses)`, so a clashing name is listed once. `editorChoices` answers `controls`
   as a record from each name of `profileNames()` to `harnessDeclaring(services.agentHarnesses, infos, name)
   ?.startControls() ?? []`.
3. `toolDeps.controlIds(profile)` is `harnessDeclaring(…, profile)?.startControls().map((c) => c.id) ?? []`.
   `toolDeps.capControls(profile, controls, cap)` is `harness.capControls(controls, cap)` for the declaring harness,
   else `{}`.
4. `task-tools.ts`: `readControls(deps, profile, value)` takes the resolved profile and passes it to `controlIds`. In
   `scheduleTask` it runs after `chooseProfile` with `profile.value`; in `updateScheduledTask` after
   `updatedPlacement` with `placement.value.profile`. Both `capControls` calls pass that same profile first. When
   an update changes the profile and names no `controls`, the kept `task.controls` are first filtered to
   `controlIds(<new profile>)`, as the editor's `draftOf` drops ids the new profile's harness lacks, so no saved id
   makes chat's `prepareLaunch` refuse every later run. The
   comments on `controlIds` and `capControls` in `TaskToolsDeps` name the task profile's harness.
5. `schedules-state.ts`: `controlsOf(choices, profile)` is `choices.controls[profile] ?? []`. Every read of
   `choices.controls` goes through it:
   - `taskDetailInput` labels the task's controls from `controlsOf(choices, task.profile)`.
   - `newTaskEditor` fills `fields.controls` from the first profile's controls.
   - `taskEditor` fills `fields.controls` from `controlsOf(choices, task.profile)`.
   - `editorRows` draws one row per control of `controlsOf(choices, fields.profile)`, so a profile change redraws the
     control rows.
   - `draftOf` keeps only the ids of `controlsOf(choices, profile)` whose value is not `''`.
6. `EditorChoices`'s comment: chat's profiles and project names, and per profile the start controls of the harness
   that declares it.
7. `docs/features/scheduled-tasks/design.md`, the **Start controls from the harness** bullet: scheduling reads the
   controls, and `capControls`, from the harness that declares the task's profile. Remove "from the first registered
   harness; the task profile's own harness is a follow-up (`followups.md`)".

## Decisions

- The route: a shared helper over the registry and the published `core.agentHarnesses`. Scheduling may import
  `src/shared`, the registry service and the core slot, and no plugin imports another plugin's main code. Chat's
  `harnessOfProfile` (`src/plugins/chat/main/lookups.ts`) answers the same question over the same published data
  through chat's per-id `profilesOf`; this task rewrites its body to call `harnessDeclaring` with
  `chatHarnessesOf`'s registry and a map built from `profilesOf`, so the rule lives once, and chat's tests stay
  unchanged.
- The editor gets every profile's controls in one `editorChoices` answer, keyed by profile name, so a profile change in
  the editor needs no second invoke.
- A control value kept in `fields.controls` for an id the newly picked profile's harness lacks stays in the fields but
  is neither drawn nor saved. Picking the first profile again shows it.
- A profile no harness declares has no controls: `controlIds` is `[]`, so a named control is refused as unknown, and
  `capControls` is `{}`, so nothing is granted. `readProfile` already refuses a profile `profileNames` lacks.
- Chat's `prepareLaunch` keeps refusing a control the run's own harness lacks; this task does not change it.

## GIVEN / WHEN / THEN

- GIVEN harness `claude` (profiles work, personal; controls `START_CONTROLS`) and harness `other` (profile spare;
  controls `[{ ...START_CONTROLS[0], id: 'other-mode' }]`) WHEN the editor asks for its choices THEN `controls` is
  `{ work: START_CONTROLS, personal: START_CONTROLS, spare: [<other-mode>] }`.
- GIVEN the editor on profile `spare` WHEN its rows draw THEN the one control row is `other-mode`'s.
- GIVEN `schedule_task` with `profile: 'spare'` and `controls: { mode: 'x' }` WHEN it runs THEN it is refused:
  `Unknown control "mode". Controls: other-mode.`

## Tests

`src/shared/harness-profiles.test.ts`:

- `harnessDeclaring_ProfileName_FindsThePublishingHarness` (table): `work` → `claude`; `spare` → `other`; a name both
  declare, with `list()` order [`other`, `claude`] and the published infos holding it under `claude` only → `claude`;
  `gone` → null; a name published only for an unlisted harness → null.

`src/plugins/scheduling/main/start.test.ts`:

- `editorChoices_ReadsChatAndTheHarness`: `controls` is `{ work: START_CONTROLS, personal: START_CONTROLS }`.
- `editorChoices_UnlistedHarnessRegisteredFirst_LeftOut`: same expected `controls`; no `demo` key.
- Add `editorChoices_TwoHarnesses_EachProfileGetsItsHarnessesControls`: `harnessesFirst` is empty and a second listed
  harness `other` (profile `spare`, controls with id `other-mode`) is registered after `chatHarness`; assert the
  record of the first GIVEN above, and `profiles` `['work', 'personal', 'spare']`. Add an option to `startPart` that
  registers harnesses after `chatHarness` if none exists (the existing `harnessesFirst` registers before it).

`src/plugins/scheduling/main/task-tools.test.ts` (the `harness` helper's deps):

- `controlIds` becomes `(profile) => (profile === 'home' ? ['mode'] : ['mode', 'model'])`; `capControls` records the
  profile it got (`vi.fn((profile, controls, cap) => ({ ...controls, cappedAt: JSON.stringify(cap) }))`).
- Add `scheduleTask_ControlsCheckedAgainstTheChosenProfile`: `profile: 'home'`, `controls: { model: 'opus' }` → error
  `Unknown control "model". Controls: mode.`; with `profile: 'work'` it saves.
- Add `updateTask_ProfileChangeWithoutControls_DropsTheOldHarnessesIds`: `NIGHTLY` saved with `{ model: 'opus' }`,
  updated to `profile: 'home'` with no `controls` argument → saved `controls` is `{}`.
- Add `updateTask_CapsWithTheTasksProfile`: an update of `NIGHTLY` that names `controls` → `capControls`'s first
  argument is `NIGHTLY.profile`; with `profile: 'home'` in the same call → `'home'`.
- Existing rows asserting `Unknown control "effort". Controls: mode, model.` stay (their profile is not `home`).

`src/plugins/scheduling/page/schedules-state.test.ts`: `CHOICES.controls` becomes
`{ main: [<model control>], personal: [] }`.

- Add `editorRows_ProfileChange_DrawsThatProfilesControls`: a new editor (profile `main`) has a `Model` row; after the
  profile field is set to `personal`, it has no control row.
- Add `draftOf_ControlOfAnotherProfile_LeftOut`: fields with profile `personal` and `controls: { model: 'opus' }` →
  the draft's `controls` is `{}`; with profile `main` → `{ model: 'opus' }`.
- Existing `taskDetailInput` and `newTaskEditor_Choices_StartsFromThePinnedValues` rows stay, reading the `main`
  profile's controls.

`src/plugins/scheduling/page/start.test.ts`: the `CHOICES` fixture's `controls` becomes a record keyed by its
profiles; no assertion changes.

## Done when

`npm run typecheck`, `npm run lint` and the tests above pass. `grep -n controlsHarness src` finds nothing.

## Deferred to 16

- In a drive run on `acp-fake` (task 14), after one `fake-acp` session has run (so the controls store holds its
  controls), the Schedules editor's control rows change when the Profile row changes from a `Fake` profile to the
  `fake-acp` profile.

## Commit

One commit for the group: code, tests, the design bullet, the follow-up removal and the CHANGELOG line.

## Proof
