# 06 — Doc re-read, changelog and design docs

Status: done
Type: Task
Rung: standard · doc-only edits against settled code
Wave: 4 · Depends on: 01, 02 (its README marks name 02's code), 03 (its changelog line reads 03's tool), 04 (its changelog line reads 04's capture), 05 (its design section reads 05's hold)
Plan: [plan.md](plan.md)

Files (wigley-ai-gui): modify `CHANGELOG.md` · modify `agent-plugin/rules/manager.md` · modify `agent-plugin/skills/forms/SKILL.md` · modify `docs/features/worker-stop-gates/design.md` · modify `docs/features/managers/design.md` · modify `README.md` only if `scripts/readme-coverage.test.mts` asks
Files (ai): modify `wigley-agents/domains/README.md` · modify `wigley-agents/tools/decision/README.md` · modify `wigley-agents/tools/domains/README.md` · modify `wigley-agents/tools/store-git/README.md` · modify `wigley-agents/tools/intake/README.md`
Decisions:
- Check each doc written ahead (plan.md § Docs written ahead) line by line against the committed code; fix every
  stale line, and drop every "planned in `mgr-retro-1216`, not built yet" mark whose code is committed.
- `CHANGELOG.md` `## Unreleased`: one line each under `### Added` or `### Changed` for: `release_round` takes the
  manager's answers for blank items; form notes are captured as intake cards; a worker's result reaches its manager
  after its stop, with the stop's facts and flags and the unstarted follow-up cards; the manager rules changes.
- `docs/features/worker-stop-gates/design.md`: a short section on the result hold (when it holds, the release, the
  cap, the appended blocks). `docs/features/managers/design.md`: the form-note capture and the release with answers,
  where those docs describe capture and the review tools.
Done when: `npm run lint:changelog` and `npm run lint:boundary` pass in the app worktree; no planned mark is left for committed code
Commit:    one commit per repo

## Proof

Commit d06d70567 (app), acc9aa142 (ai) · proof: diff read: planned marks gone from both trees, changelog Added/Changed lines, result-hold and capture design sections; lint:changelog and lint:boundary passed · concerns: design text claims read from code, not tests; other domain READMEs mentioning followups.md belong to domains whose docs remain
