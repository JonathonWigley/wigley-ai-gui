# 03 — Agents in the Profile step

Status: not started
Type: Task
Rung: hard · the cursor, pin and skip rules interact across harnesses, and the step's continuation is the seam a later step attaches to
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Spec: `docs/features/agent-harnesses/design.md` § Profiles and the agent of a session (written ahead). Read it first.
Read `DESIGN.md` § Primitives (SectionHeader) and § Surfaces (Floating) for the heading look; this task adds no CSS.

Files:
- modify `src/plugins/chat/page/start-prompt.ts`
- modify `src/plugins/chat/page/start-prompt-items.ts`
- test `src/plugins/chat/page/start-prompt.test.ts`
- test `src/plugins/chat/page/start-prompt-items.test.ts`
- modify `src/plugins/chat/manifest.ts` (the `defaultHarness` setting's description only)
- modify `docs/features/projects/design.md` (the `profile` field bullet and the Start prompt bullet)
- modify `docs/features/agent-chat/design.md` (the **Start prompt** bullet only)

  Both docs state the rule of `docs/features/agent-harnesses/design.md` § Profiles and the agent of a session, which
  is the source, and point at it: the Profile step lists every listed harness's profiles grouped under its label; a
  project's pinned profile is its harness's only row (the pin applies within its agent); the step is skipped when one
  row is left; `defaultHarness` places only the cursor.

Bookkeeping:
- remove "The start prompt opens nothing for a default harness that is missing or has no profiles" from
  `docs/features/followups.md` (§ Harness seams, about line 319 measured at plan time). Leave the other follow-up that
  quotes its title (about line 524) as it is: it records history.
- `CHANGELOG.md` under `## Unreleased`, `### Changed`: `- The start prompt's Profile step lists the profiles of every agent, each under its agent's name, and a missing or profile-less default harness no longer stops the prompt.`

Consumes: `registeredProfiles`, `listedHarnesses`, `RegisteredProfile` (tree: `src/shared/harness-profiles.ts`) ·
`harnessLabel(infos, id)` (tree: `src/shared/agent-harness-label.ts`) · `PickerRequest.section` (tree:
`src/plugins/chat/page/picker.ts`, about line 53)

Produces (all in `src/plugins/chat/page/start-prompt-items.ts`):
- `export function profileStepItems(profiles: readonly RegisteredProfile[], pinned: RegisteredProfile | null): RegisteredProfile[]`
- `export function profileSection(profile: RegisteredProfile, harnesses: ReadonlyMap<string, AgentHarnessInfo>): string`
- `export function preselectedProfile(profiles: readonly RegisteredProfile[], recent: readonly RecentFolder[], projectDir: string | null, defaultHarness: string, paths: Paths): number` (replaces the current signature)
- `recentFolderHarness` is removed.

No other task consumes these.

## What changes

**Now** (`start-prompt.ts`, measured at plan time): `openPrompt` (about line 393–406) toasts and opens nothing when
`defaultHarness` is not registered or has no profiles. `openProfileStep` (about line 566) lists only the profiles of
one harness: a folder target's `harness`, else `defaultHarness`. A project pin (`fixedProfileOrReport`, about line
606) skips the step at once. A recent folder carries its recorded harness through `recentFolderHarness`
(`start-prompt-items.ts`, about line 183).

**After:**

1. `openPrompt` no longer reads `defaultInfo`. It drops both checks (the "No agent harness … is registered" toast and
   `reportNoProfiles(defaultHarness)`). In their place: when `registeredProfiles(listedHarnesses(harnesses))` is
   empty, it logs and toasts `No agent has a profile: add one to an agent's profiles setting first` (tone `error`),
   calls `draftHooks.dropped()`, and returns. `reportNoProfiles` takes no argument and makes that toast; its log line
   is `no listed harness has a profile`.
2. `PromptTarget`'s folder member loses `harness`: `{ kind: 'folder'; projectDir: string }`. The recent-folder pick
   (about line 491) and `chooseFolder` (about line 545) stop passing a harness. Delete `recentFolderHarness` and its
   import.
3. `openProfileStep(context, target)`:
   - `pinned` = `fixedProfileOrReport(context, target.project)` for a project target, else null. `false` drops the
     draft and returns, as now.
   - `rows` = `profileStepItems(context.profiles, pinned)`.
   - `rows.length === 0` cannot happen (step 1 returned). `rows.length === 1`: `checkProfile(context, target, rows[0])`.
   - Else open the step: title `Profile`, `items: rows`, `label: profileLabel`, `rowInput: profileRowInput`,
     `section: (profile) => profileSection(profile, context.harnesses)`, `selected` from `preselectedProfileOf`,
     `picked: (profile) => checkProfile(context, target, profile)`.
4. `preselectedProfileOf(context, target, rows)`: the index of `pinned` in `rows` when a pin exists. Else
   `preselectedProfile(rows, context.recent, dir, context.defaultHarness, deps.paths)`, where `dir` is the folder
   target's `projectDir`, a folder project's expanded folder, or null for a pool project.
5. `checkProfile` stays the one continuation that every path out of `openProfileStep` calls: the skip, the pick, and
   the single-row case. Its comment names it as the place a further step goes, between the Profile step and sign-in
   (`agent-harnesses/design.md` § Profiles and the agent of a session). Do not add that step.
6. `PromptContext` keeps `defaultHarness` and `harnesses`. Its comment changes: `profiles` are every listed harness's;
   `defaultHarness` places the cursor and may name no registered harness.
7. Rewrite the `StartPrompt` doc comment (about line 94–124) so it states the new rules: the Profile step lists every
   listed harness's profiles under each harness's label; a project's pin is its harness's only row; the step is
   skipped when one row remains; the cursor rule of Decisions; the prompt toasts and opens nothing only when no listed
   harness has a profile. Remove the sentences about a recent folder's recorded harness and about `defaultHarness`
   not registered.
8. `manifest.ts` `settingInfo.defaultHarness.description` (about line 332) becomes exactly:
   `The id of the agent harness whose first profile the start prompt's Profile step puts its cursor on when the folder has no last-used profile, and whose first profile a start with no profile named runs under: claude for Claude Code. The Profile step lists every agent's profiles whatever this says. A project that names a profile runs on that profile's harness, and a resumed session on the harness it was saved with.`

## Decisions

- Rows stay in `registeredProfiles` order: harnesses in `core.agentHarnesses` order, then each harness's profile order.
  The picker needs one section's items together, and this order keeps them together. `defaultHarness` does not move
  its group to the top: it moves only the cursor.
- Every open step shows a heading per harness, also with one harness: the spec says one `pickerHeading` per harness
  with a profile, and a skipped step shows nothing anyway.
- The skip rule counts the rows the step would show. Without a pin that is every listed profile ("exactly one
  profile across every harness"). With a pin and no other harness's profiles it is the pin alone, so the step is
  skipped as before.
- A pin whose profile no listed harness declares keeps today's toast `Profile <p> of <project> is not a profile of any
  registered harness` and starts nothing. An unlisted harness's profile is not a row (`listedHarnesses`).
- `profileStepItems(profiles, pinned)`: with `pinned` null, `profiles` unchanged. Else every profile whose `harnessId`
  differs from `pinned.harnessId`, plus `pinned` itself, in `profiles` order.
- `preselectedProfile(profiles, recent, projectDir, defaultHarness, paths)`: with `projectDir` not null and a recent
  folder at the same path (`paths.samePath`) whose `profile` names a row, that row's index. Else the index of the
  first row whose `harnessId === defaultHarness`. Else 0. The recent folder's recorded `harness` is not read: the
  profile name implies the harness.
- `profileSection(profile, harnesses)` is `harnessLabel(harnesses, profile.harnessId)`.
- A section row picked on the first step still resumes on its own row's harness (`resumeSectionRow` is unchanged).
- A `defaultHarness` that is missing, or has no profiles, is not logged at open: the cursor falls to the first row.

## GIVEN / WHEN / THEN

- GIVEN harnesses `claude` (work, personal) and `fake` (spare, extra) WHEN a folder is picked THEN the Profile step
  shows four rows, `claude`'s two under `claude`'s label, then `fake`'s two under `fake`'s label.
- GIVEN `defaultHarness` `gone` (not registered) WHEN the prompt opens THEN it opens, and the Profile step's cursor is
  on row 0.
- GIVEN `claude` with no profiles and `fake` (spare, extra) WHEN the prompt opens THEN it opens, the Profile step
  shows only `fake`'s group, and no toast shows.
- GIVEN every listed harness without profiles WHEN the prompt opens THEN it toasts
  `No agent has a profile: add one to an agent's profiles setting first` and opens nothing.
- GIVEN a project that pins `spare`, with `claude` (work) and `fake` (spare, extra) WHEN the project is picked THEN
  the step shows `work` then `spare`, and the cursor is on `spare`.
- GIVEN exactly one listed profile, `spare` of `fake` WHEN a folder is picked THEN no Profile step opens and the start
  names `harness: 'fake'`.

## Tests

`start-prompt.test.ts` (the `setUp` helper takes `harnesses` and `defaultHarness`; `sectionsOf(opened)` reads each
row's section). Give the two harnesses labels: `claude` → `Claude Code`, `fake` → `Fake`.

- Replace `open_DefaultHarnessNotRegistered_ToastsAndOpensNothing` with
  `open_DefaultHarnessNotRegistered_OpensWithTheCursorOnTheFirstRow`: `defaultHarness: 'gone'`, pick the recent
  folder `~/dev/app` with a recent `profile` naming no row (`profile: 'old'`). Assert `opened[1].title` is
  `Profile`, `opened[1].selected` is 0, and `toasts` is `[]`.
- Replace `recentFolder_OtherHarness_ListsThatHarnessesProfiles` with
  `recentFolder_TwoHarnesses_ListsEveryProfileUnderItsHarness`: the two harnesses above, recent
  `{ ...app, harness: 'fake', profile: 'extra' }`. Assert labels
  `['work · ~/.claude', 'personal · ~/.claude-personal', 'spare · ~/.spare', 'extra · ~/.extra']`, `sectionsOf` is
  `['Claude Code', 'Claude Code', 'Fake', 'Fake']`, `selected` is 3; pick `extra · ~/.extra`; `started` is
  `[{ projectDir: '/Users/u/dev/app', harness: 'fake', profile: 'extra' }]`.
- Replace `projectStep_ProjectPinsAnotherHarnessesProfile_StartsOnThatHarness` with
  `projectStep_PinInAnotherHarness_IsItsHarnessesOnlyRowWithTheCursorOnIt`: `claude` (work), `fake` (spare, extra),
  pool project `Spare` pinning `spare`. Assert the Profile step's labels are `['work · ~/.claude', 'spare · ~/.spare']`,
  `selected` is 1; pick `spare`, then `New session`; `started` is `[{ project: 'Spare', harness: 'fake', profile: 'spare' }]`.
- Add `projectStep_PinAndNoOtherHarnessesProfiles_SkipsTheProfileStep`: one harness `claude` (work, personal), a
  folder project pinning `personal`. Assert no `Profile` title in `opened`, and the start names `profile: 'personal'`.
- Replace `noProfiles_toastsTheHarnessLabelAndOpensNothing` with `noProfiles_EveryHarnessEmpty_ToastsAndOpensNothing`:
  `claude` with `profiles: []`. Assert `opened` is `[]` and `toasts` is
  `[{ text: "No agent has a profile: add one to an agent's profiles setting first", tone: 'error' }]`.
- Add `open_DefaultHarnessWithoutProfiles_ListsTheOtherHarness`: `claude` (no profiles), `fake` (spare, extra),
  `defaultHarness: 'claude'`; choose a folder. Assert `sectionsOf` is `['Fake', 'Fake']`, `selected` 0, `toasts` `[]`.
- Add `chooseFolder_DefaultHarnessSecond_CursorOnItsFirstProfile`: `claude` (work), `fake` (spare),
  `defaultHarness: 'fake'`; choose a folder. Assert `selected` is 1.
- Add `oneProfileAcrossHarnesses_SkipsTheProfileStepOnThatHarness`: `claude` (no profiles), `fake` (spare); pick the
  recent folder. Assert titles are `['Folder']` and `started` is
  `[{ projectDir: '/Users/u/dev/app', harness: 'fake', profile: 'spare' }]`.
- Replace `newSessionWithDraft — default harness not registered resolves null` with
  `newSessionWithDraft — no harness has a profile resolves null`: `claude` with no profiles; resolves null; `opened`
  is `[]`.
- Keep `recentFolder_manyProfiles_opensProfileStepOnItsProfile`, `recentFolder_oneProfile_skipsTheProfileStep` and
  `chooseFolder_folderChosen_opensProfileStepOnFirstProfile` passing unchanged.

`start-prompt-items.test.ts`:

- Delete the `recentFolderHarness_given …` table.
- Rewrite the `preselectedProfile for $given → $index` table to the new signature, over rows
  `[work(claude), personal(claude), spare(fake)]`, with these rows added: a recent folder naming `spare` → 2; no
  recent folder, `defaultHarness: 'fake'` → 2; no recent folder, `defaultHarness: 'gone'` → 0; `projectDir: null`
  with a recent folder naming `personal` → the default harness's first (`claude` → 0).
- Add `profileStepItems: $case` (table): no pin → the list unchanged; pin `spare` among `claude` (work, personal) and
  `fake` (spare, extra) → `[work, personal, spare]`; pin `work` → `[work, spare, extra]`.
- Add `profileSection_RegisteredAndUnregistered`: a registered id → its label; `codex` unregistered → `Codex`.

## Done when

`npm run typecheck`, `npm run lint` and the tests above pass. `grep -n recentFolderHarness src` finds nothing.

## Deferred to 16

- A drive run on `acp-fake` (two ACP entries, `fake-auri` and `fake-acp`, beside the fake harness `Fake`, which
  stands in for Claude there; task 14) shows the Profile step with one heading per agent and the cursor on the
  default harness's first profile.

## Commit

One commit for the group: code, tests, the manifest text, the two docs, the follow-up removal and the CHANGELOG line.

## Proof
