# 08 — Doc re-read

Status: done
Type: Task
Rung: standard · doc-only: prose checked against the committed code
Wave: 5 · Depends on: 01 (reads its code), 02 (reads its code), 03 (reads its code), 04 (reads its code), 05 (reads its code), 06 (reads its code), 07 (reads its code)
Plan: [plan.md](plan.md)

Files (app):   modify `docs/features/managers/design.md` · modify `AGENTS.md` · modify `docs/features/mailbox/design.md` ·
           modify `agent-plugin/skills/mailbox/SKILL.md` · modify `agent-plugin/rules/manager.md`
Files (ai):    modify `wigley-agents/tools/intake/README.md` · modify `wigley-agents/tools/handoff/README.md` (its waits
           line, if it names the single shape)
Done when: each doc below read line by line against the committed code, every stale line fixed, the new `card-refused`
           lines written, the fixes committed in each repo
Commit:    one commit per repo

Check each doc against the code as committed:

- `wigley-agents/tools/intake/README.md` (ai `a80e2011b` and its fix-up `528fff9e1`): every flag, outcome, refusal
  line, JSON key and the fold paragraph against `intake` and its tests; the README's refusal lines that the tests
  assert word for word.
- `docs/features/managers/design.md` (app `c047dba29` and this plan's commit): § Initiatives `waits`, § The board
  writer (the rule, the outcome table, wants and events), § Card links and moves (table, renumbered ids), the route
  gate's want, § The completion notice and install cards, § Refused moves (the body text, the three move words and the
  whole-truth paragraph against `card-sync.ts`), § The reset list, § The manager's side pane Needs you tags.
- `AGENTS.md` managers entry (app `c047dba29`): file names (`card-wants.ts`, `card-sync.ts`, no `card-links.ts`), what
  each module does; the mailbox entry if it lists event kinds.

Write `card-refused` where the other event kinds are named, from `mailbox/contract.ts` and `policy.ts` as committed:

- `docs/features/mailbox/design.md`: the Kinds list (about line 67), the delivery table (`next-turn`), and a `data`
  section `{card, move, reasons}` beside the other kinds' sections.
- `agent-plugin/skills/mailbox/SKILL.md`: its delivery table row.
- `agent-plugin/rules/manager.md`: what the manager does on a `card-refused` message — read the card, then reopen it
  and redo the move, or let it be — beside the rule for `reset-list` (about line 968). Run `wigley:writing-for-agents`
  on the edit.

Then grep for stale names, scoped to `docs/features/managers`, `docs/features/mailbox`, `AGENTS.md`, `agent-plugin/`
(app) and `wigley-agents/` (ai): `card-links.ts`, `CardLinks`, `cardMovesOf`, `BoardWriter.apply`, `isNoOp`,
`overlay`, `loadedCards`, `saveCards`, `CardsRecord`, `--waits none`, `waits: null`, `clears?`, and `version 2` near
`show --json`. `CHANGELOG.md` history entries stay. The `docs/features/followups.md` entry for the original bug (about
lines 268-271, naming `isNoOp` and `card-links.ts:47`) is `wigley:make` step 9's to remove at close, not this task's.

## Proof

Commit app d83b33eb1, ai 16a52f46b · proof: Diff read in both repos against the committed code: wants, card-refused (kinds list, next-turn row, data), whole-truth read, refusal lines; oxfmt clean after a table reflow. handoff README unchanged (names no single waits shape). · concerns: manager.md's refused-move bullet tells the manager to redo a refused link or close by hand (the sync drops a refused want) and a refused install goes in its next form: a rule the plan did not word
