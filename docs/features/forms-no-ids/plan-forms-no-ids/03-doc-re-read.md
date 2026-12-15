# 03 — Doc re-read

Status: done
Type: Task
Rung: standard · doc-only re-read against committed code
Wave: 3 · Depends on: 01, 02 (reads their committed code)
Plan: [plan.md](plan.md)

Files:
- modify `agent-plugin/rules/manager.md`
- modify `agent-plugin/skills/forms/SKILL.md`
Consumes:  `reason: string` on `AgentFormSettle` ← 01 · `MemoryReviewCardInput` without `record` ← 02

Decisions:

- Read each doc written ahead (commit `4e5b5d0f3`) line by line against the committed code of 01 and 02:
  `agent-plugin/skills/forms/SKILL.md` and `agent-plugin/rules/manager.md`.
- `manager.md` § A form hand-off: drop the mark "`reason` planned in `forms-no-ids`, not built yet" and the
  parenthesis "(the cite until `forms-no-ids` lands)". The settled item's notice now shows the manager's `reason`.
- `manager.md` § Research before a question reaches the user, the `settled` and `forked` bullets: where they say to
  settle "with its pick and cite line" or "with a cite line naming managers/D29 and your reason", say the settle
  carries the cite and a plain `reason`.
- Forms `SKILL.md` § Memory reviews, the `record` bullet (line 249, measured at plan time): say the id is for the
  agent and the card does not draw it.
- `manager.md` near line 448 (`answer_round` notes keep the cite): it stays true. Leave it.
- Fix every other stale line either doc holds about the settle or the card.
- Add no `CHANGELOG.md` line. The entries of 01 and 02 cover the branch, and `lint:changelog` asks for one entry per
  branch.

Done when: no `forms-no-ids` planned mark remains (`grep -rn "forms-no-ids" agent-plugin` prints nothing); `npm run lint` passes.
Commit: one commit for the group

## Proof

Commit 8d974495e · proof: diff read against 01 and 02: planned marks gone (grep forms-no-ids in agent-plugin empty), settle lines name cite and reason, record bullet says the card does not draw it; npm run lint passed · concerns: none
