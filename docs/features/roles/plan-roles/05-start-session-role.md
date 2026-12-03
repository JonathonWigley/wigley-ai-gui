# 05 — start_session takes a role

Status: done
Type: Task
Rung: standard · one new optional property on an existing tool, in the pattern of its `profile` property
Wave: 3 · Depends on: 01, 04 (both list `src/plugins/chat/main/start.ts`)
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/chat/main/start-session-tool.ts`
- test `src/plugins/chat/main/start-session-tool.test.ts`
- modify `src/plugins/chat/main/start.ts`
- modify `AGENTS.md`
- modify `docs/features/projects/design.md`
- modify `docs/features/agent-chat/design.md`
Consumes:  `RoleCatalog` (`refresh`, `list`) and `LaunchRequest.role` ← 01
Produces:  the optional `role` property of `START_SESSION_TOOL` in `src/plugins/chat/main/start-session-tool.ts`
Decisions:
- **Schema.** `role`: `{ type: 'string', description: 'The role the new session starts as: a role folder name in the app\'s roles folder, such as worker or manager. Left out, the default role.' }`.
  `additionalProperties` stays false.
- **Tool description.** The top-level `description` gains one sentence: "`role` picks the role the new session
  starts as; left out, it takes the default role."
- **Validation**, in the `chooseProfile` pattern, before anything launches:
  - `role` null or undefined is left out (`isAbsent`). Left out, no roles are read, so a call with no `role` cannot
    fail on the roles folder, and `LaunchRequest.role` is left out so 04's default applies.
  - A non-string or blank `role` fails with `role must be a non-empty string.`
  - `StartSessionToolDeps` gains `roles(): Promise<RoleEntry[]>`, wired in `chat/main/start.ts` to the catalog's
    `refresh()` then `list()`. A rejection is logged through `deps.log` and fails the call with
    `Roles not read: <error>`, as `chooseFolder` does for `stat`.
  - A `role` that is not one of the names fails with `Unknown role "<role>". Roles: <names joined by ", ">.`, or
    `Unknown role "<role>". No roles folder is set.` when the list is empty.
  - A known role goes into `LaunchRequest.role`.
- **Where managers learn it.** The tool's own description and schema carry `role`; 07's `rules/manager.md` says a
  manager starts a worker with the worker role and another manager with the manager role, by this argument.
- **Release notes.** 08 writes the CHANGELOG line for `start_session`'s `role`: 06 holds `CHANGELOG.md` in this
  wave.
- **Docs.**
  - `AGENTS.md`, chat's module line for the start_session tool (near line 590, measured at plan time): name `role`.
  - `projects/design.md` § Starting from an agent and `agent-chat/design.md` "Starting a session from an agent" each
    name the `role` argument. Sessions started before this lands keep the old schema (`AGENTS.md`'s MCP tool
    paragraph): say so in the second.
GIVEN roles worker and manager WHEN `start_session` runs with `role: 'manager'` THEN the launch request carries `role: 'manager'`
GIVEN `role: 'boss'` WHEN `start_session` runs THEN it fails with `Unknown role "boss". Roles: worker, manager.` and launches nothing
GIVEN no `role` WHEN `start_session` runs THEN the roles are not read and the launch request has no `role` field
GIVEN `role: ''` or `role: 5` WHEN `start_session` runs THEN it fails with `role must be a non-empty string.`
GIVEN `deps.roles()` rejects WHEN `start_session` runs with a role THEN it fails with `Roles not read: <error>` and logs it
Tests: `start-session-tool.test.ts`, rows added to the existing `startSession` table: the five cases above, plus the
empty-roles message.
Done when: typecheck, lint and the tests above pass.
Commit: one commit for the group.

## Proof

Commit e1bf7d2c0 · proof: Diff read: role property, chooseRole validation, launch awaits refresh; wave typecheck 0, lint 0; start-session-tool tests 37/37. · concerns: StartSessionToolDeps.roles comment says default role first (stale since 01's by-name order); a call with a role refreshes the catalog twice
