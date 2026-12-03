# 06 — The manager tag is the row's role

Status: done
Type: Task
Rung: deep · the managers plugin's saved state, the row lifecycle and a message timed to turn starts, on code `managers-gaps` rewrote
Wave: 3 · Depends on: 04
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/managers/manifest.ts`
- modify `src/plugins/managers/main/start.ts`
- test `src/plugins/managers/main/start.test.ts`
- modify `src/plugins/managers/main/managers-state.ts`
- test `src/plugins/managers/main/managers-state.test.ts`
- create `src/plugins/managers/main/role-notes.ts`
- test `src/plugins/managers/main/role-notes.test.ts`
- modify `README.md`
- modify `CHANGELOG.md`
- modify `docs/features/managers/design.md`
Consumes:  `setRole`, `roleOf`, `defaultRole`, `roleRules`, `onRoleChanged` in `ChatMainExports` ← 04
Produces:
- the managers setting `role` (default `'manager'`) in `src/plugins/managers/manifest.ts`
- `export function createRoleNotes(deps: RoleNotesDeps): { changed(rowId: string, role: string | null, quiet: boolean): void; forget(rowId: string): void; dispose(): void }` in `src/plugins/managers/main/role-notes.ts`
Decisions:
- **Before starting.** Read the managers plugin as it stands after P1: `managers-gaps` rewrote `start.ts`, the
  contract and the design doc. The member names below are origin/main's at a0e42320; follow them to their current
  homes.
- **Spec.** `docs/features/roles/design.md` § Managers is the spec.
- **Setting.** `role: 'manager'` with `settingInfo` label `Manager role` and description: "The role that makes a
  session a manager: a role folder name in chat's roles folder. Tagging a session sets this role; picking it at
  start tags the session." It is read when used; a change re-runs the restore reconcile below, quietly.
- **One record.** The row's role is the tag.
  - The managers record entry (`answersForms`, `workerRules`) exists exactly while `chat.roleOf(row)` equals the
    `role` setting.
  - `managers.toggleManager` keeps its guards (the demo row refusal, "no session row") first. Past them it calls
    `chat.setRole(row, role)` on an untagged row, and `chat.setRole(row, chat.defaultRole())` on a tagged one; it no
    longer flips the record itself.
  - One handler, `applyRole(rowId, role, quiet)`, runs the reducer's existing tag or untag path (`toggleManager(state,
    rowId)` in `managers-state.ts`, split into tag and untag reducers if the flip cannot tell which is meant), emits
    the applied lines (`manager tagged`, `untagged, released N`), calls `managerControls.tagged(rowId)` on a tag, and
    tells role-notes. The `onRoleChanged` listener, the `sessionOpened` handler and the reconcile all call it, so the
    key, the start prompt and `start_session` end in the same state with the same lines.
- **Restoring and reconciling**, quiet (no role note):
  - A restored row whose saved role is null and that has a `managers.json` entry is a manager from before this
    landed: it gets `chat.setRole(row, role)` and keeps its entry and workers.
  - A row whose saved role is a string other than the `role` setting, and that has an entry, loses the entry.
  - A row whose role is the `role` setting and that has no entry gets one with the defaults the tag path uses.
  - A role change to anything other than the `role` setting untags.
- **Role notes** (`role-notes.ts`), in the `createLinkNotes` pattern:
  - `quiet` is true for the launch's own first start (`sessionOpened`, whose start carried the rules) and for the
    reconcile; a quiet change owes nothing and cancels what was owed.
  - **Tagged.** A row tagged with `quiet` false is owed, at its next turn start, `This session is now a manager.`
    followed, when `await chat.roleRules(role)` is non-null, by ` Its manager rules, pinned at its next process
    start:\n\n<rules>`. The text is built when the change happens.
  - **Untagged.** An untagged row is owed `This session is no longer a manager: the manager rules above no longer apply.`
  - **Delivery.**
    - It goes through `sendIntoTurnOrSend` and is never sent as a new message that wakes a resting row.
    - A change back before the turn start cancels what is owed.
  - `forget` drops a closed row.
  - Task 07 adds the app's manager rules to the tagged message.
- **Release notes.** README's managers settings row names `managers.role` (the readme-coverage test). CHANGELOG
  `## Unreleased` `### Changed`: the manager tag is the session's role.
- **Docs.** `managers/design.md` § Roles and links and § Commands and keys: the tag is the row's role, and how the
  key, the start prompt and `start_session` set it. § Model and effort is unchanged.
GIVEN an untagged worker row WHEN `managers.toggleManager` runs THEN `chat.setRole(row, 'manager')` is called and, on the role change, the row is a manager with the manager model and effort
GIVEN the demo row WHEN `managers.toggleManager` runs THEN it is refused and `setRole` is not called
GIVEN a row started with role `manager` WHEN it opens THEN it is a manager with no toggle and no role note
GIVEN a resting tagged row WHEN its next turn starts THEN the tagged message with the role's rules goes into that turn, once
GIVEN a role with no rules.md WHEN a row is tagged THEN the message is `This session is now a manager.` alone
GIVEN a row tagged then untagged before its next turn WHEN the turn starts THEN no message is sent
GIVEN `managers.json` listing a row whose saved role is `worker` WHEN the app restores THEN the row is not a manager
GIVEN `managers.json` listing a row saved with no role WHEN the app restores THEN the row's role becomes `manager`, it keeps its workers, and no message is owed
Tests:
- `managers-state.test.ts`: the reconcile rows, the null-role upgrade row among them.
- `role-notes.test.ts`: a table over tag, untag, tag-then-untag, a running turn, a quiet change, and null rules.
- `start.test.ts`: the toggle's guard before `setRole`, the toggle calling `setRole`, the role-changed path tagging
  with controls and the applied line, and a `role` setting change reconciling.
- The existing toggle tests move to the role-driven path rather than being kept beside it.
Done when:
- typecheck, lint and the tests above pass
- `npm test -- scripts/readme-coverage.test.mts` passes
Commit: one commit for the group.

## Proof

Commit 0f2228cc4 · proof: Diff read: managers.role setting and createRoleNotes(deps) with changed/forget/dispose present; wave typecheck 0, lint 0; 4 test files 396 pass. · concerns: A connected (terminal) row can no longer be tagged manager (setRole ignores it); untag does nothing when chat.defaultRole equals managers.role; ManagersChannel.toggleManager comment in managers/contract.ts describes the old flip; role note carries no MessageNotice
