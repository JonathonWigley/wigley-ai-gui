# 05 — Doc re-read

Status: done
Type: Task
Rung: standard · doc-only re-read of existing docs
Wave: 4 · Depends on: 04 (reads its committed code)
Plan: [plan.md](plan.md)

Files:     modify `docs/features/managers/design.md` · modify `docs/features/mailbox/design.md` · modify `agent-plugin/rules/manager.md` · modify `agent-plugin/skills/mailbox/SKILL.md`
Decisions:
- Check every line commit `609a4e411` wrote in each file above against the committed code of 01–04: field names,
  event body, when `ledger-unreadable` is sent, the `EventTries` record shape, the unknown-ledger refusal reason, the
  alias rename, and what counts as a held write (a read, want change or event finding any wanted card on the
  ledger). Where a doc and the code disagree, the code and 03's and 04's Decisions win. Fix each stale line.
- Check the rest of `docs/features/managers/design.md` for a line still describing uncovered cards, `firstTried`
  or "a card no read covers", and fix it.
- `README.md` names no event kinds (the readme coverage test reads plugin ids, tools, settings, skills and hooks), so
  it needs no change; confirm with `grep -n "card-refused" README.md`.
Done when: each doc matches the code; `grep -rn "firstTried\|coverOf\|uncovered" docs agent-plugin src` prints nothing outside the plan folder; committed
Commit:    one commit for the group

## Premises

## Proof

Commit 669f2c2b9 · proof: diff read: design.md, AGENTS.md managers paragraph and mailbox SKILL.md match the code; oxfmt --check clean on the five docs; the firstTried/coverOf grep is empty apart from two unrelated uses of the word 'uncovered' · concerns: the extended grep hits the plain word 'uncovered' in src/plugins/demo/contract.ts and drive-commands.test.ts, unrelated
