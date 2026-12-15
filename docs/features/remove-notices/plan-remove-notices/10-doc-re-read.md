# 10 — Doc re-read

Status: done
Type: Task
Rung: standard · a doc-only task over the docs written ahead, each checked against committed code, as `agent-plugin/scripts/relay/README.md` already describes `relay.py`
Wave: 4 · Depends on: 01 (reads its committed code), 02 (reads its committed code), 03 (reads its committed code), 04 (reads its committed code), 05 (reads its committed code), 06 (reads its committed code), 07 (reads its committed code), 08 (reads its committed code), 09 (reads its committed code), 12 (reads its committed code), 13 (reads its committed code)
Plan: [plan.md](plan.md)

Files: the docs written ahead, listed in plan.md § Docs written ahead (both repos), by path.

Decisions: check each doc line by line against the committed code; fix every stale line; drop every
"planned in `remove-notices`, not built yet" mark once its code is committed; commit the fixes in each repo.

History and other mechanisms, never edited here: ledgers (`ACTIVE.md`, `*.jsonl`, factory `ledger/**`), dated reports
(`20*.md`), `CHANGELOG.md`, `wigley-agents/research/**`, `wigley-agents/learning/**` (the agent-learning owner's, named
in the run's follow-ups), `wigley-agents/doc-trials/variants/**`, `wigley-agents/tools/unity-pool/**` (pool notices),
and this plan folder `docs/features/remove-notices/**`.

Done when, each run from its repo's worktree root:
- `grep -rn --include='*.md' "planned in \`remove-notices\`" agent-plugin src docs AGENTS.md DESIGN.md README.md`
  (app) and the same over `wigley-agents wigley-ai-marketplace` (ai) print nothing outside this plan folder.
- `grep -rniE "decided notice|applied notice|dispatched notice|notices:" agent-plugin src docs` (app) and
  `grep -rniE "decided notice|applied notice|dispatched notice|notices:" wigley-agents wigley-ai-marketplace` (ai) print
  only paths under the history list above; `wigley-agents/tools/doc-trial/platform/claude.md` (08's) prints nothing.
- `grep -rn "§ Decided notices" agent-plugin src docs` (app) and `grep -rn "§ Decided notices" wigley-agents wigley-ai-marketplace`
  (ai) print only paths under the history list above: every live pointer names `deciding.md` § Settled calls or
  § Reading answers.
- `agent-plugin/scripts/relay/README.md`'s transitional line "A form carries no notices: what is already handled
  stays out of it" is gone, since the schema refuses the field.
Commit: one commit per repo

## Premises

## Proof

Commit dee026926 ai:ee291e2d4 · proof: diff read; Done-when greps clean except history (dated interview records, doc-trial experiment records); ai test_check_pointers fixture edit reverted (broke 3 wrapped-heading tests) · concerns: doc-trials experiments/examples/overlap records keep quoting Decided notices as recorded history
