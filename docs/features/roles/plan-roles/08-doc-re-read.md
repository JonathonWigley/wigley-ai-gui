# 08 — Doc re-read

Status: done
Type: Task
Rung: standard · doc-only, prose checked against committed code
Wave: 5 · Depends on: 02 (it re-reads 02's AGENTS.md lines), 03 (it re-reads 03's roles README), 05 (it re-reads 05's doc edits), 07 (it re-reads 07's doc edits)
Plan: [plan.md](plan.md)

Files:
- modify `docs/features/roles/design.md`
- modify `docs/features/agent-harnesses/design.md`
- modify `README.md`
- modify `CHANGELOG.md`
Files (ai):
- modify `wigley-agents/AgentsStandardMapping.md`
Consumes:  every task's committed code and docs
Produces:  docs that match the code, with no "planned in `plan-roles`" mark left
Decisions:
- Read each file below line by line against the committed code, and fix every stale line:
  - `docs/features/roles/design.md`: drop § Status's planned line and state what is built
  - `docs/features/agent-harnesses/design.md`: drop the Role step bullet's planned mark
  - `wigley-agents/AgentsStandardMapping.md`: the roles row, whose planned mark 08 alone drops
  - the docs tasks 02–07 edited: `docs/features/managers/design.md`, `docs/features/agent-chat/design.md`,
    `docs/features/projects/design.md`, `AGENTS.md` § An agent harness, `wigley-agents/roles/README.md`,
    `wigley-ai-marketplace/AGENTS.md`, and 07's skill and README edits
- Check `CHANGELOG.md` `## Unreleased` and the README for an entry per user-visible change:
  - the Role step
  - the `rolesFolder` and `defaultRole` settings
  - `start_session`'s `role`
  - the managers `role` setting
  - 07's agent-plugin change
  01, 04, 06 and 07 each wrote their own entry, and 08 writes 05's (`### Added`: `start_session`'s `role`); this
  check fixes a missing or stale one. `npm run lint` covers
  the changelog lint.
Done when: no planned mark is left in the files above, every line matches the code, `npm run lint` and
`npm test -- scripts/readme-coverage.test.mts` pass.
Commit: one commit in each repo it changed.

## Proof

Commit 94858a692, e726f76f9 (ai) · proof: Diff read; typecheck 0, lint 0, readme-coverage 254 pass; check_pointers only the known pre-existing failure; no planned mark left. · concerns: untag is a no-op when chat.defaultRole equals managers.role, undocumented
