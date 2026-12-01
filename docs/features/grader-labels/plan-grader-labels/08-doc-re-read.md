# 08 — Doc re-read

Status: done
Type: Batch
Rung: standard · doc-only: prose checked against committed code
Wave: 5 · Depends on: 02 (the README names its commands), 03 (the auri.json docs name its key), 06 (the design and keymap docs name its keys), 07 (it reads every code task's committed result)
Plan: [plan.md](plan.md)

Files (ai):
- `wigley-agents/tools/doc-trial/README.md`

Files (app):
- `docs/features/grader-labels/design.md`
- `AGENTS.md`
- `DESIGN.md`
- `docs/keymap.md`
- `README.md`
- `agent-plugin/skills/writing-auri-json/SKILL.md`
- `docs/features/feature-contributions/design.md`

Bookkeeping: remove the "doc-trial: label grader examples in the app" item from the ai repo's
`wigley-agents/docs/features/followups.md`, and add the follow-up "doc-trial: add grader examples where a criterion is
short", named in plan.md Decision 7, in that file's shape (`auri:backlog-format`)

Consumes:  the committed code of 01–07
Produces:  nothing new
Decisions:
- Each doc written ahead is read line by line against the committed code: every command, flag, value, schema
  string, key, scope, setting, file path and state copy it names
- A line that disagrees is fixed to the code, unless the code breaks a plan Decision. A code-side break is a
  finding for `wigley:make`'s review, not a doc edit
- The docs were written on the `grader-labels` branches with no "planned" marks, so none need dropping
- `npm run lint` (changelog and boundary) and `scripts/readme-coverage.test.mts` pass in the app worktree

Done when: each doc above is checked and its fixes are committed, in each repo's worktree, as one commit per repo.
Commit:    one commit per repo, "Grader labels: docs match the built code"

## Proof

Commit f26fe59e (app), 58d956e50 (ai) · proof: diff read: each listed doc checked against the code, fixes match the built code; oxfmt applied to the docs (editor tooling); app npm run lint passes in full (boundary and format now clean); ai check_pointers passes; followups bookkeeping made · concerns: feature-contributions/design.md keeps a ~/wigley-agents example path (docs/ is outside the boundary scan); the unbound problem line's exact wording not checked
