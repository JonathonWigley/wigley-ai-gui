# 08 — Doc re-read

Status: not started
Type: Batch
Rung: standard · doc-only: prose checked against committed code
Wave: 4 · Depends on: 01–07 (reads their committed code)
Plan: [plan.md](plan.md)

Files:
- `agent-plugin/skills/managing-workers/SKILL.md`
- `agent-plugin/skills/managing-workers/look-critic.md`
- `agent-plugin/skills/forms/SKILL.md`
- `agent-plugin/scripts/relay/README.md`
- `docs/features/managers/design.md`
- `AGENTS.md`
- `README.md`
- `CHANGELOG.md`
- `docs/features/followups.md`
Consumes:  every Produces of 01–07
Produces:  the docs written ahead, true to the committed code
Decisions:
- Read each doc written ahead (plan.md § Docs written ahead) line by line against the committed code: tool and
  argument names, the `rework` payload and saved field, refusal texts the docs quote, the hand-off lines, the store
  path and line shape, record.py's report line. One line the docs ahead quote from step 1 changes in 06: the
  hand-off's `Next:` line for a look round (`pass_round` or `send_back_round`), in managing-workers `SKILL.md` and
  `design.md`. Fix every stale line in the doc, never the code; a code/plan
  mismatch found here goes to the run's main agent as a finding.
- Check README tool coverage and the changelog lint: `npm test -- scripts/readme-coverage.test.mts` and `npm run lint:changelog`.
Done when: every listed doc agrees with the code; the two checks pass.
Commit:    one commit for the group

## Proof
