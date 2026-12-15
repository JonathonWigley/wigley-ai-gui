# 08 — Doc re-read

Status: not started
Type: Task
Rung: standard · doc-only: prose checked against the committed code
Wave: 5 · Depends on: 01 (reads its code), 02 (reads its code), 03 (reads its code), 04 (reads its code), 05 (reads its code), 06 (reads its code), 07 (reads its code)
Plan: [plan.md](plan.md)

Files (app):   modify `docs/features/managers/design.md` · modify `AGENTS.md`
Files (ai):    modify `wigley-agents/tools/intake/README.md` · modify `wigley-agents/tools/handoff/README.md` (its waits
           line, if it names the single shape)
Done when: each doc below read line by line against the committed code, every stale line fixed, the fixes committed in
           each repo
Commit:    one commit per repo

Check each doc against the code as committed:

- `wigley-agents/tools/intake/README.md` (ai `a80e2011b`): every flag, outcome, refusal line, JSON key and the fold
  paragraph against `intake` and its tests; the README's refusal lines that the tests assert word for word.
- `docs/features/managers/design.md` (app `c047dba29`): § Initiatives `waits`, § The board writer (the rule, the
  outcome table, wants and events), § Card links and moves (table, renumbered ids), the route gate's want, § The
  completion notice and install cards, § Refused moves (the body text and the move words against `card-sync.ts`),
  § The reset list, § The manager's side pane Needs you tags.
- `AGENTS.md` managers entry (app `c047dba29`): file names (`card-wants.ts`, `card-sync.ts`, no `card-links.ts`), what
  each module does; the mailbox entry if it lists event kinds.
- Any other doc naming `card-links.ts`, `CardLinks`, `BoardWriter.apply`, `--waits none` or `show --json` version 2:
  `grep -rn` both worktrees' docs and agent files (`docs/`, `agent-plugin/`, `wigley-agents/`, the marketplace skills),
  excluding `CHANGELOG.md` history entries.
