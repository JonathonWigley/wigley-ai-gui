# 15 — The docs written ahead are re-read against the committed code

Status: done
Type: Task
Rung: standard · a doc-only pass: prose checked against settled code
Wave: 9 · Depends on: 20 (re-reads the docs against its code), 21 (re-reads the docs against its code; every other group lands in an earlier wave)
Plan: [plan.md](plan.md)

Files:
- modify `AGENTS.md`
- modify `agent-plugin/skills/chatroom/SKILL.md`
- modify `agent-plugin/skills/managing-workers/SKILL.md`
- modify `docs/features/agent-chat/design.md`
- modify `docs/features/chat-bar/design.md`
- modify `docs/features/chatroom/design.md`
- modify `docs/features/feature-contributions/design.md`
- modify `docs/features/managers/design.md`
- modify `docs/features/managers/mock.md`
- modify `docs/features/permission-review/design.md`
- modify `docs/features/session-groups/design.md`
- modify `docs/features/workflow/design.md`

Consumes: every symbol the docs above name, as the groups committed it.

Produces: nothing new. The docs match the code.

## Decisions

- Read each file above line by line against the committed code. The docs were committed ahead of the code, in the
  commit `plan.md` § Docs written ahead names (`git show --stat <sha>` lists them).
- Every name a doc gives is checked against its source: a symbol, file path, slot id, command id, event, section id or
  order, chip text, notice frame line, or skill rule. A doc line that names a symbol a group renamed in its Contract
  changes (`plan.md` § Run log) takes the new name.
- Lines the code does not bear out are fixed in the doc. The doc follows the code unless the code breaks a decision
  the plan pins. That case is a review finding, not a doc fix.
- **When 21 was cut** (the user chose to drop the Updates section, or its look changed): fix every line that names the
  Updates section, `managers.updates`, `updatesModel`, `ageText` or `managers.showAllUpdates` to match what was built.
  The lines are in `docs/features/managers/design.md` § The manager's side pane, `docs/features/managers/mock.md`,
  `docs/features/chat-bar/design.md` (the hub diagram and orders) and `AGENTS.md`. The notices and
  `managers.notifications` stay either way.
- The `auri:managing-workers` § Speaking for your workers and § Posts and reporting lines say what 07 and 18 built: a
  resting manager wakes on a `result` or an ask unless the user stopped it, and a manager's chat hides notices. They
  are checked against `src/plugins/chatroom/main/delivery.ts` and `src/plugins/managers/main/`.

Done when: every doc above matches the code, and every path and symbol a doc names resolves (a `grep` per name).

Commit: one commit for the group: `Docs re-read against plan-managers-gaps' code`.

## Proof

Commit f28619b5 · proof: every listed doc read against HEAD; three lines fixed (managers design.md size-run tag, managing-workers Becoming a manager, AGENTS.md managers.setRules); Worker chat names already in place · concerns: AGENTS.md managers entry does not name toggleHubFold or showAllWorkerChat (design.md does)
