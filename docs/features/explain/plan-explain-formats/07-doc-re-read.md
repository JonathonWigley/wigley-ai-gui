# 07 — Doc re-read

Status: done
Type: Batch
Rung: standard · doc-only task: prose checked against committed code
Wave: 5 · Depends on: 06 (it reads the finished code of every group)
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):
- modify `agent-plugin/skills/explain/SKILL.md`
- modify `agent-plugin/skills/forms/SKILL.md`
- modify `agent-plugin/skills/visuals/SKILL.md`
- modify `docs/features/explain/design.md`
- modify `README.md`
- modify `CHANGELOG.md`
- modify `AGENTS.md`

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/skills/explain/SKILL.md`

Consumes: the committed code of 01 to 06.
Produces: every doc written ahead, true to the code, with no "planned" mark left.

Decisions:
- Read each doc line by line against the committed code. Fix every line the code contradicts: a field name, a
  rule, a default, a file name, a behaviour.
- Remove every "planned in `explain-formats`, not built yet" mark. Remove the § Status section of the
  `auri:explain` skill and its line in the Contents list. Remove "Planned, not built yet." from the skill's
  description and from the README plugin row. Remove the `Status:` line of the design doc.
- `AGENTS.md`: the `explain/` entry describes the folder as built. Name each file and part the code holds.
- `CHANGELOG.md` keeps one `### Added` line per user-visible change under `## Unreleased`. Replace the docs-ahead
  line with lines that say what the user now gets: the four blocks drawn in chat and forms, and the tour's git reads.
- `auri:visuals` and `auri:forms`: their pointer lines now state the blocks as built.
- `wigley:explain` (ai repo): check its format names, fence names and text form against the `auri:explain` skill.
  Remove its planned mark: the one sentence that starts "Planned in `explain-formats`". Keep the next sentence ("The
  situations below are guidance: …"). Change the rest only where the `auri:explain` skill changed.
- Each `json` example in the `auri:explain` skill still parses. Task 02's `skill-examples.test.ts` proves it.

GIVEN the plan's code is committed WHEN this task ends THEN each check below prints nothing:
- `grep -rni --exclude-dir='plan-*' "planned in .explain-formats\|not built yet" agent-plugin docs/features/explain README.md AGENTS.md CHANGELOG.md` (the plan folder is run state, not a doc)
- `grep -n "^## Status\|^- \*\*Status\*\*" agent-plugin/skills/explain/SKILL.md`
- `grep -n "will draw" CHANGELOG.md`
- in the ai worktree: `grep -ni "planned in .explain-formats\|not built yet" wigley-ai-marketplace/plugins/wigley/skills/explain/SKILL.md`

Tests: `src/plugins/explain/page/model/skill-examples.test.ts` (from 02) runs again over the edited skill.

Done when: every check above prints nothing; `npm run lint` passes (boundary, changelog); `scripts/readme-coverage.test.mts`
and `skill-examples.test.ts` pass; in the ai repo, `python3 scripts/check_pointers.py` passes from
`wigley-ai-marketplace/`.

Commit: one commit per repo. The ai repo commit bumps the wigley plugin's version in both manifests (PATCH), per
`wigley-ai-marketplace/AGENTS.md` § Changing a plugin, only when the ai file changed.

## Proof

Commit 7005dbcf (app), e45c48f1f (ai) · proof: diff read against the code; all four grep checks print nothing; app lint clean (pre-existing oxfmt failures only); ai check_manifests, --against origin/main and check_pointers pass; wigley bumped to 3.5.1 · concerns: skill's hold-release wording (same part and label) matches lanes.ts; skill-examples and readme-coverage tests wait for the test gate
