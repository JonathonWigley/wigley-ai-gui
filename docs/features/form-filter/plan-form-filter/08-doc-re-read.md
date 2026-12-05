# 08 — Doc re-read

Status: done
Type: Task
Rung: standard · doc-only: prose checked against committed code
Wave: 4 · Depends on: 02 (its research index and seam are named in AGENTS.md and design.md), 03 (manager.md quotes its switch lines), 07 (the docs describe the finished review tools)
Plan: [plan.md](plan.md)

Files:     modify `agent-plugin/skills/forms/SKILL.md` · modify `agent-plugin/rules/manager.md` · modify `agent-plugin/rules/worker-of-manager.md` · modify `agent-plugin/scripts/relay/README.md` · modify `docs/features/managers/design.md` · modify `AGENTS.md` · modify `README.md`
Bookkeeping: none
Consumes:  the committed code of 01–07
Produces:  the six docs written ahead (commit 951cc5589) and the `README.md` and `AGENTS.md` lines the plan's commit
           fixed, true against the code
Decisions:
- Read each doc line by line against the committed code; fix each stale line. The docs ahead are in the present
  tense and hold no "planned in `form-filter`" mark, so there is no mark to drop.
- The plan's commit already fixed two lines outside the docs-ahead commit: `README.md` § Requirements names the
  `research` command, and `AGENTS.md`'s forms entry names `research-required.ts` (the wrapper outermost on the
  agents' forms service in `start.ts`) as the home of the research refusal and `form-send-backs.ts` as the one
  writer of `~/.agents/wigley-forms/form-send-backs.jsonl`. Re-read both against the code like the six docs.
- Check in particular: the `research` refusal and hand-off line texts (05, 06); the settle fields, refusals, notice
  title and context, `settled_by`, `override`, `answered_by` (04, 07); the saved `body` in the asking agent's index
  space (04); the form send-back cap, note refusal and rework item shape (07); the switch lines manager.md quotes
  (03); the Next line (06); the `Research index (<domain>)` block, the cap and pointer line, the seam file names (02);
  the names in plan.md § Names to reconcile.
- A doc that names the form send-back count's store names `~/.agents/wigley-forms/form-send-backs.jsonl`.
- The settle facts that came from the plan's review: the replay of a saved settled form returns `settled_by` and
  `override` (04); the finding notice title `<title>: <action label>` or `<title>: <action label> — <choice text>`
  (04); the refusal of a settle on the repeat question (04); the `Settled (numbers are the asking agent's, not the
  Answers numbers):` block (06).
- A doc change outside the files above is a new finding: report it, do not edit it.
GIVEN each doc WHEN read against the code THEN every fact it states is true.
Tests:     none (prose)
Done when: `grep -n "research-required.ts\|form-send-backs.ts" AGENTS.md` lists both file names, and
`grep -n "research" README.md` lists the Requirements line (both greps read one file, never the plan folder); each
fix is committed.
Commit:    one commit for the group

## Proof

Commit ff52d1c16 · proof: diff read: 11 facts fixed, each against its code; done-when greps list both AGENTS.md files and the README research line · concerns: doc lines added past the 120-column wrap in manager.md, relay README, design.md
