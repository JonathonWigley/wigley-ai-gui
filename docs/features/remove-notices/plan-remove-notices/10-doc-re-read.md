# 10 — Doc re-read

Status: not started
Type: Task
Rung: standard · a doc-only task over existing docs
Wave: 3 · Depends on: 01 (reads its committed code), 02 (reads its committed code), 03 (reads its committed code), 04 (reads its committed code), 05 (reads its committed code), 06 (reads its committed code), 07 (reads its committed code), 08 (reads its committed code), 09 (reads its committed code), 12 (reads its committed code)
Plan: [plan.md](plan.md)

Files: the docs written ahead, listed in plan.md § Docs written ahead (both repos), by path.

Decisions: check each doc line by line against the committed code; fix every stale line; drop every
"planned in `remove-notices`, not built yet" mark once its code is committed; commit the fixes in each repo.

Done when:
- `grep -rn "planned in \`remove-notices\`" ~/Documents/.worktrees/<app worktree> ~/Documents/.worktrees/<ai worktree>`
  (excluding this plan folder) prints nothing.
- `grep -rni "decided notice\|applied notice\|dispatched notice\|notices:" ` over agent-plugin/, src/, docs/ (app)
  and wigley-agents/, wigley-ai-marketplace/ (ai) prints only the exclusions plan.md § Out of scope names, the
  CHANGELOG, ledgers, dated reports and `doc-trials/variants/**`.
- Every pointer to `deciding.md` § Decided notices now names § Settled calls or § Reading answers.
- `agent-plugin/scripts/relay/README.md`'s transitional line "A form carries no notices: what is already handled
  stays out of it" is gone, since the schema refuses the field.
Commit: one commit per repo

## Premises

## Proof
