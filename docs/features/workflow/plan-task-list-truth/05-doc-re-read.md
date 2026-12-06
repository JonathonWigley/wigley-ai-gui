# 05 — Doc re-read

Status: done
Type: Batch
Rung: standard · doc-only: prose checked against committed code
Wave: 3 · Depends on: 01 (reads its code), 02 (reads its code), 03 (reads its code), 04 (reads its code)
Plan: [plan.md](plan.md)

Files (ai):  modify `wigley-agents/tools/intake/README.md`
Files (app): modify `agent-plugin/skills/workflows-and-checklist/SKILL.md` · modify `docs/features/workflow/design.md` · modify `AGENTS.md` (the workflow plugin's ledger watch line, near line 662 at plan time: the run write and re-read) · modify `agent-plugin/scripts/relay/README.md` (§ checklist hook names the reply fields; it already omits `tracked`, `remind`, `plan`, `running`) · modify `README.md` (only if a line it holds is now untrue)
Consumes:  the committed code of 01–04
Produces:  each doc written ahead true line by line to the committed code
Decisions: the docs were written ahead in the docs-ahead commits (plan.md § Docs written ahead); this task changes
           only what the built code made untrue (a flag spelling, an output line, a field name such as `runStart`,
           a tool name in the read-only list)

GIVEN each doc written ahead WHEN read line by line against the committed `intake`, `flow.ts`, `turn-work.ts`,
`checklist-hook.ts`, `hook.py`, `session-tasks.ts` and `stream-decoder.ts` THEN every flag, field, output line,
rule and name it states matches the code.

Also grep the app repo for prose that still states the old behaviour and fix each hit:
`grep -rn "carried over\|carry over\|settledTaskIds\|endsOnUser\|first in-progress\|first open item" docs agent-plugin src AGENTS.md --include='*.md' --include='*.ts' --include='*.py' --exclude-dir=plan-task-list-truth`
(code comments count: `wigley:writing-code` § Edits that reach every reference).

Tests:     none — a doc change picks no test
Done when: every line checked; each fix committed
Commit:    one commit per repo for the group

## Proof

Commit f4bcad711 (app), 9d485e059 (ai) · proof: diff read: every listed doc checked against code at d3ef1869e/d40366025; task grep hits left are unrelated or deliberate · concerns: design.md carrySince column now holds the deciding signal's time for non-first claims and clears
