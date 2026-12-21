# 07 — Doc re-read

Status: not started
Type: Task
Rung: standard · default
Wave: 4 · Depends on: 02 (reads its roles README), 05 (reads its app docs), 06 (reads its domain docs)
Plan: [plan.md](plan.md)

Files:     none planned; fixes land in the docs below
Consumes:  the committed code of 01, 03, 04 and the docs of 02, 05, 06

Read each doc below line by line against the committed code, fix every stale line, and commit the fixes
(`wigley:writing-for-agents` § Doctrine before code):

- app: `agent-plugin/rules/manager.md`, `agent-plugin/rules/worker-of-manager.md`,
  `agent-plugin/skills/manager-handoff/SKILL.md`, `docs/features/managers/design.md`, `docs/features/roles/design.md`,
  the doc 05 found for `start_session`'s arguments, the `start_session` tool description in
  `src/plugins/chat/main/start-session-tool.ts`
- ai: `wigley-agents/roles/README.md`, `wigley-agents/domains/README.md`, `wigley-agents/domains/managers/README.md`,
  `wigley-agents/domains/managers/worker-rules.md`, `wigley-agents/tools/handoff/README.md`

Check in particular: the preload lists in `roles/README.md` match the two `role.json` files; the note order in
`managers/design.md` matches `workerNote`; every tool name in a `role.json` is a tool the app contributes (`grep -rn
"name: '<tool>'" src/plugins`).

Done when: each listed doc matches the code; fixes committed in their repo's worktree
Commit:    one commit per repo with fixes
