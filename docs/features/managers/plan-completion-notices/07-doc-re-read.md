# 07 — Doc re-read

Status: done
Type: Task
Rung: standard · doc-only
Wave: 4 · Depends on: 01 (reads its code), 02 (reads its code), 03 (reads its code), 04 (reads its code), 05 (reads its code)
Plan: [plan.md](plan.md)

Files:     modify `agent-plugin/rules/manager.md` · modify `docs/features/managers/design.md` · modify `README.md` · modify `docs/features/agent-chat/design.md` · modify `docs/features/mailbox/design.md` · modify `AGENTS.md` · modify `CHANGELOG.md`
Decisions:
- Check each doc written ahead (commit `e2686d3e2`) line by line against the committed code: tool name and
  description, the row mark's text, handler name, hook path and behaviour. Check `M54` and its description against
  task 06's code when 06 has landed, else against plan.md, so this task does not wait on the `ai` repo. Fix every
  stale line.
- `CHANGELOG.md` under `## Unreleased` › `### Added`, the hook's line, checked against task 05's code:
  `- A manager's turn that took in a worker's result or stop and told you nothing is sent back once at its stop with a reminder (the \`completion-check\` Stop hook).`
- App `AGENTS.md`: the managers `main/` file list gains `tell-user-tool.ts` and `completion-check.ts`, chat's exports
  list gains `addMessageTool` and `isMailOnlyTurn`.
- `docs/features/agent-chat/design.md`, the chat-only-row bullets in the Mail section (near the lines that say a
  mail-only turn is hidden), and `docs/features/mailbox/design.md` § What the user sees: add one sentence each that a registered message tool's call (`addMessageTool`) draws as an assistant message even in
  a mail-only turn.
- The managers design's § Decisions list gains a D59 entry (a manager tells the user in chat with `tell_user`) unless
  the written-ahead commit already added one there.
Done when: every named doc agrees with the code; `npm test -- scripts/readme-coverage` passes
Commit:    one commit for the group

## Proof

Commit 26a6bf6d3 · proof: diff read: each written-ahead doc checked against 01-05's code; lint passed; readme-coverage runs at the test gate · concerns: M54 checked against plan.md only (06 not landed)
