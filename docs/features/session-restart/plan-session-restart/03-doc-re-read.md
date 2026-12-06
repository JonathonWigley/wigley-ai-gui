# 03 — Doc re-read against the built restart

Status: done
Type: Task
Rung: standard · doc-only, prose against settled code
Wave: 3 · Depends on: 01, 02
Plan: [plan.md](plan.md)

Files:     modify `docs/features/agent-chat/design.md` · modify `agent-plugin/rules/manager.md` · modify `agent-plugin/skills/manager-handoff/SKILL.md`
Consumes:  the code of 01 and 02
Produces:  nothing another task reads

Decisions:
- Read `docs/features/agent-chat/design.md` § Restart against `restart` in `chat-sessions.ts` and
  `restart-command.ts`. Fix every notice text, log line, step order and kept-state claim that differs, in the doc
  or, if the code broke a plan decision, report it instead of editing.
- Remove the line `Planned in session-restart/plan-session-restart/, not built yet.` from design.md, and the
  matching sentence `` `/restart` is planned in `session-restart/plan-session-restart/`, not built yet. `` from
  `agent-plugin/rules/manager.md`.
- In § Clear of design.md, add one clause where Clear says the harness loads its plugins again: `/restart` (§
  Restart) does the same and keeps the conversation.
- Check the manager-handoff skill's two `/restart` mentions still match the command's name and behaviour.
- Edits follow `wigley:writing-for-agents`.

Done when: no doc claim differs from the code; the plan marks are gone; `npm run lint` passes.
Commit:    one commit for the group

## Proof

Commit 079a27432 · proof: diff read: plan marks removed, § Restart matches rulings and code texts, § Clear clause added; manager-handoff mentions checked, unchanged; lint names none of the three files · concerns: the claim 'Only the user runs it: it has no command, menu item or agent tool' was left unverified by the worker
