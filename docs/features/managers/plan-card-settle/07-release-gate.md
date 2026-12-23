# 07 — The release gate

Status: not started
Type: Task
Rung: standard · default
Wave: 5 · Depends on: 06 (its commit makes the tools live in every app)
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/start.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  the guard ← 05, in `start.ts` after 06's edit ← 06

Decisions:
- **Stop here until the manager of this domain has said a settle may be written to a real ledger.** Send a `blocker` that asks for it and
  names what is ready. A message that does not say so is not the word.
- Then confirm on this machine that `intake settle --help` exits 0. Whether every other machine that shares the ledgers has it is
  the manager's to say; name it in the blocker.
- Remove the guard and its case. Nothing else changes in this commit, so holding it back holds the release.

Done when: the word is quoted in the plan's Rulings; `npm run typecheck` exits 0
Commit:    one commit, last before the docs

## Proof
