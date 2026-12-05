# 07 — Doc re-read

Status: not started
Type: Task
Rung: standard · doc-only
Wave: 3 · Depends on: 01 (reads its code), 02 (reads its code), 03 (reads its code), 04 (reads its code), 05 (reads its code), 06 (reads its code)
Plan: [plan.md](plan.md)

Files:     modify `agent-plugin/rules/manager.md` · modify `docs/features/managers/design.md` · modify `README.md` · modify `docs/features/agent-chat/design.md` · modify `docs/features/mailbox/design.md`
Decisions:
- Check each doc written ahead (commit `e2686d3e2`) line by line against the committed code: tool name and
  description, the row mark's text, handler name, hook path and behaviour, the check id `M54`. Fix every stale line.
- `docs/features/agent-chat/design.md` § chat-only rows and `docs/features/mailbox/design.md` § What the user sees:
  add one sentence each that a registered message tool's call (`addMessageTool`) draws as an assistant message even in
  a mail-only turn.
- The managers design's Decisions list gains a D59 line: a manager tells the user in chat with `tell_user`.
Done when: every named doc agrees with the code; `npm test -- scripts/readme-coverage` passes
Commit:    one commit for the group

## Proof
