# 08 — Doc re-read

Status: not started
Type: Task
Rung: standard · doc-only: prose checked against committed code
Wave: 4 · Depends on: 02 (its research index and seam are named in AGENTS.md and design.md), 03 (manager.md quotes its switch lines), 07 (the docs describe the finished review tools)
Plan: [plan.md](plan.md)

Files:     modify `agent-plugin/skills/forms/SKILL.md` · modify `agent-plugin/rules/manager.md` · modify `agent-plugin/rules/worker-of-manager.md` · modify `agent-plugin/scripts/relay/README.md` · modify `docs/features/managers/design.md` · modify `AGENTS.md`
Bookkeeping: none
Consumes:  the committed code of 01–07
Produces:  the six docs written ahead (commit 951cc5589), true against the code
Decisions:
- Read each doc line by line against the committed code; fix each stale line; drop every "planned in `form-filter`"
  mark (`grep -rn "planned in .form-filter" agent-plugin docs AGENTS.md`).
- Check in particular: the `research` refusal and hand-off line texts (05, 06); the settle fields, refusals, notice
  title and context, `settled_by`, `override`, `answered_by` (04, 07); the saved `body` in the asking agent's index
  space (04); the form send-back cap, note refusal and rework item shape (07); the switch lines manager.md quotes
  (03); the Next line (06); the `Research index (<domain>)` block, the cap and pointer line, the seam file names (02);
  the names in plan.md § Names to reconcile.
- A doc that names the form send-back count's store names `~/.agents/wigley-forms/form-send-backs.jsonl`.
- A doc change outside these six files is a new finding: report it, do not edit it.
GIVEN each doc WHEN read against the code THEN every fact it states is true and no planned mark is left.
Tests:     none (prose)
Done when: the grep above finds nothing; each fix is committed.
Commit:    one commit for the group

## Proof

