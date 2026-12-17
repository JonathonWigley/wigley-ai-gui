# 07 — Doc re-read, README and changelog

Status: done
Type: Batch
Rung: standard · edits existing docs against settled code
Wave: 5 · Depends on: 01 (re-reads its code), 02 (re-reads its code), 03 (re-reads its code), 04 (re-reads its code), 05 (re-reads its code), 06 (re-reads its code)
Plan: [plan.md](plan.md)

Files:
- modify `agent-plugin/rules/manager.md`
- modify `docs/features/managers/design.md`
- modify `docs/features/worker-stop-gates/design.md`
- modify `docs/features/mailbox/design.md`
- modify `README.md`
- modify `CHANGELOG.md`
Files (ai):
- modify `wigley-agents/tools/decision/README.md`

Decisions:
- Read each doc written ahead (plan.md § Docs written ahead) line by line against the committed code. Fix each stale
  line. Drop every "planned in `manager-recall`, not built yet" mark. Keep manager.md edits direct and brief
  (managers/D50, `wigley:writing-for-agents`).
- `docs/features/managers/design.md` was corrected at the cold read for the presenter-route seam and the Bash
  lookup mode; re-read those two paragraphs against 03, 04 and 05 as built.
- README: name the settings `managers.lookupNudgeAfter` and `managers.staleCardHours`, the agent-guard hook's new
  `PreToolUse` matcher, and the `decisions-pinned` kind where the README lists mailbox kinds, each in backticks
  (`scripts/readme-coverage.test.mts`).
- CHANGELOG under `## Unreleased` › `### Added`, one line each: decisions sent after a compaction; decisions in the
  form hand-off; the lookup nudge; stale cards under a result. Under `### Changed`: presenter routes may add hand-off
  sections.
Done when: `npm run lint` passes (changelog and boundary); `npm test -- scripts/readme-coverage.test.mts`
passes; `grep -rn "planned in \`manager-recall\`" agent-plugin docs ../ai-manager-recall/wigley-agents/tools` prints
nothing.
Commit:    one commit per repo: "Docs: manager-recall mechanisms as built"

## Proof

Commit app c60d1e7fe, ai c43d809e0 · proof: diff read; readme-coverage test passes; npm run lint passes after the format commit 974411ede; no planned-in-manager-recall mark left outside the plan folder · concerns: none
