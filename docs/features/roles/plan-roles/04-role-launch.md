# 04 — The role reaches the launch

Status: done
Type: Task
Rung: deep · crosses chat's row lifecycle, the saved open-sessions record, scheduling's saved runs and the claude-code launch on every process start
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:
- modify `src/contracts/agent.ts`
- modify `src/plugins/chat/contract.ts`
- test `src/plugins/chat/contract.test.ts`
- modify `src/plugins/chat/main/chat-sessions.ts`
- test `src/plugins/chat/main/chat-sessions.test.ts`
- modify `src/plugins/chat/main/open-sessions.ts`
- test `src/plugins/chat/main/open-sessions.test.ts`
- modify `src/plugins/chat/main/start.ts`
- modify `src/plugins/claude-code/main/claude-launch.ts`
- test `src/plugins/claude-code/main/claude-launch.test.ts`
- modify `src/plugins/claude-code/main/claude-code-harness.ts`
- test `src/plugins/claude-code/main/claude-code-harness.test.ts`
- test `src/plugins/scheduling/main/run-records.test.ts`
- modify `CHANGELOG.md`
- modify `docs/features/agent-chat/design.md`
- modify `AGENTS.md`
Consumes:
- `RoleEntry`, `ResolvedRole`, `RoleCatalog`, `createRoleCatalog` ← 01
- `StartRequest.role`, `LaunchRequest.role`, `ResumeRequest.role` ← 01
- the chat settings `rolesFolder` and `defaultRole` ← 01
Produces:
- `AgentStart.role: { name: string; folder: string } | null` in `src/contracts/agent.ts`
- `AdoptRequest.role: string | null` in `src/plugins/chat/contract.ts`, read by `readAdoptRequest`
- `ChatSessionsDeps.roles: Pick<RoleCatalog, 'refresh' | 'resolve' | 'defaultRole' | 'folder'>` in
  `src/plugins/chat/main/chat-sessions.ts`, wired in `start.ts` to the catalog 01 built
- in `ChatMainExports` (`src/plugins/chat/contract.ts`):
  - `setRole(rowId: string, role: string | null): void`
  - `roleOf(rowId: string): string | null`
  - `defaultRole(): string`
  - `roleRules(role: string): Promise<string | null>`: refreshes the catalog, then `resolve(role)?.rules ?? null`
  - `onRoleChanged(listener: (rowId: string, role: string | null) => void): Disposable`
- `ClaudeSpawnInput.roleSettings: string | null` (the role's settings file path when it exists) and
  `--settings <path>` in `claudeLaunch`'s args
Decisions:
- **Spec.** `docs/features/roles/design.md` § How a role reaches a session is the spec.
- **The row's role.** One rule: a held session keeps `role: string | null`, the saved string, null only for a row
  that never had one (a record saved before this lands, or a start with no Role step).
  - A launch, start, resume or adopt request sets it from the request's `role`. A launch with `role` left out and a
    `start` with `role: null` store `defaultRole()`, so `start_session` with no role and a plugin's launch get the
    default. `StartFlags` gains `role` for this.
  - A resume with no `role` keeps the saved row's role; on the history path, where no row is held, it stores
    `defaultRole()`.
  - The role is saved in the open-sessions record and restored with the row, kept across `/clear`, a process
    restart, a Clear & make and a relaunch. It follows `permissions` through every path that field takes. Measured
    at plan time, re-verify with `grep -n "permissions" src/plugins/chat/main/chat-sessions.ts
    src/plugins/chat/main/open-sessions.ts`: `openAndStart`, the history `resume` opening, `openAndAttach`,
    `openRestoredRow`, `adoptedRecordOf`, `savedSessionOf`, and in `open-sessions.ts` the `SavedSession` field, the
    `LaterSavedField` list, the validator and the loader. Each gains `role`.
  - The open-sessions validator and `readAdoptRequest` accept `role` as a string, null or missing (missing reads as
    null) and reject any other type. Scheduling's saved `PendingSpawn` records written before this lands therefore
    still adopt (`run-records.ts` checks them through `readAdoptRequest`).
- **Refreshing the catalog.** Every async request handler that leads to `startProcess` (launch, start, resume,
  adopt, a send that starts a resting row, `/clear`) awaits `deps.roles.refresh()` before it, so an edit to a role's
  files reaches the next process start. `refresh()` never rejects, so it never blocks a start.
- **At each process start** one helper, shared by `startProcess` and `attachProcess`, resolves the role once:
  - `deps.roles.resolve(row.role ?? deps.roles.defaultRole())`
  - null with `deps.roles.folder()` empty → `AgentStart.role` null, no log (no roles in play)
  - null with a folder → `AgentStart.role` null, and the log line `role <name> not found in <folder>`
  - otherwise `AgentStart.role = { name, folder }`, and a non-null `rules` joins the instructions
  - an attach (a restored row whose host process still runs) passes the same resolved role and logs nothing
- **Prepared runs.** `prepareLaunch` resolves the role the same way (`request.role ?? defaultRole()`), passes it in
  `AgentStart.role` and `adopt.role`, and gives its rules to `instructionsOf`. A queued prepared run keeps the role
  files it was prepared with; a settings change of `rolesFolder` or `defaultRole` calls the same
  `instructionListeners` tell that `onInstructionsChanged` uses, so scheduling prepares it again.
- **Instructions order.** `instructionsOf` takes the resolved rules as a parameter, and it and its comment state the
  order: global texts, then the role's rules, then the row readers' texts (`addRowInstructions`, where 06 and 07's
  managers readers sit), then the row's own `instructions`, then the headless note.
- **`setRole`** saves the row's role, then tells the `onRoleChanged` listeners one by one. A throwing listener is
  logged and breaks no other, and `setRole` returns normally, as the `addRowInstructions` readers are handled. It
  does not touch a running process: the next process start picks the role up. An unknown row is ignored and logged.
- **The settings flag.**
  - The claude-code harness, at both `claudeSpawn` sites (a start, and `prepareRun`), awaits
    `files.stat(<role folder>/claude.settings.json)` when `AgentStart.role` is non-null and passes the path, or null,
    as `ClaudeSpawnInput.roleSettings`. `claudeLaunch` stays pure and synchronous.
  - `claudeLaunch` adds `--settings <roleSettings>` right after `--plugin-dir <pluginDir>` when it is non-null, on a
    new conversation and a `--resume` alike.
  - `src/shared/fake-agent-harness.ts` needs no edit: it takes `AgentStart` by type and ignores `role`.
- **Release notes.** CHANGELOG `## Unreleased` `### Changed`: a session starts as its role, with the role's settings
  and rules.
- **Docs.**
  - `agent-chat/design.md`: the instructions paragraph names the role's rules in its place in the order, and the flow
    diagram's launch args gain `--settings`.
  - `AGENTS.md` § An agent harness: next to the `permissions` mapping, say `AgentStart.role` is a role folder each
    adapter reads its own file from (`claude.settings.json` for Claude).
GIVEN a row with role `manager` whose folder holds both files WHEN its process starts THEN the args carry `--settings <folder>/claude.settings.json` and the role's rules sit after the global texts and before a row reader's text and the row's own text
GIVEN the role's folder has no `claude.settings.json` WHEN the process starts THEN no `--settings` flag is passed
GIVEN a role whose `rules` is null WHEN the process starts THEN the instructions gain nothing
GIVEN a row with role `manager` WHEN it is `/clear`ed, relaunched, or resumed after an app restart THEN the next start carries the same role
GIVEN a record saved without a role WHEN it restores and starts THEN it runs as `defaultRole()`
GIVEN `setRole(row, 'manager')` on a resting row WHEN the next turn sends THEN that process start carries the manager role
GIVEN a role name missing from a set folder WHEN the process starts THEN `AgentStart.role` is null and the log names it
GIVEN an empty `rolesFolder` WHEN the process starts THEN `AgentStart.role` is null and nothing is logged
GIVEN a scheduling record whose `adopt` has no `role` WHEN it is read THEN it adopts with role null
Tests:
- `claude-launch.test.ts`: rows added to `describe('claudeLaunch')`: `roleSettings` set on a new and a resumed
  conversation (placed after `--plugin-dir`), and null.
- `claude-code-harness.test.ts`: at a start and at `prepareRun`, a role whose settings file exists passes its path,
  and one without passes null.
- `chat-sessions.test.ts`, with a fake `roles` dep, rows beside the existing `permissions` and `addInstructions`
  tests (found by title): the full order; a null `rules`; the clear, relaunch and restart keeps; a record without a
  role; `setRole` reaching the next start; `setRole` on an unknown row; a throwing `onRoleChanged` listener; the
  missing role with and without a folder; an attach; a prepared launch; `adopt` and `adoptedRecordOf`; `roleRules`
  and `defaultRole()`.
- `open-sessions.test.ts`: the role round-trips the record, a record without one restores null, and a non-string
  role is rejected.
- `contract.test.ts`: `readAdoptRequest` with no role, a string role and a non-string role.
- `run-records.test.ts`: a saved record without `role` still reads.
Done when:
- typecheck, lint and the tests above pass
- every site the `permissions` grep above lists carries `role`
Commit: one commit for the group.

## Proof

Commit 4583981f2 · proof: Diff read: every Produces signature present (AgentStart.role, AdoptRequest.role, ChatSessionsDeps.roles, the five ChatMainExports members); typecheck 0, lint 0, 10 touched test files pass (1456). · concerns: readRunRecord returns the raw record (adoptedRecordOf uses run.role ?? null); start_session's launch calls sync chat.launch with no refresh (handed to 05); a missing role logs at every start of its row; resume role paths have no dedicated test
