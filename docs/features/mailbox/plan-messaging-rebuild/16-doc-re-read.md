# 16 — Doc re-read

Status: done
Type: Task
Rung: standard · a doc-only task: prose checked against settled code
Wave: 7 · Depends on: 12 (it reads the code left after the chatroom is gone), 15 (it greps the candidates 15 retires), 18 (it reads the finished retro scripts)
Plan: [plan.md](plan.md)

Files (app): modified only where found stale — `docs/features/mailbox/design.md`, `docs/features/board/design.md`,
`agent-plugin/skills/mailbox/SKILL.md`, `agent-plugin/rules/manager.md`, `agent-plugin/rules/worker-of-manager.md`,
`README.md`, `AGENTS.md`, `DESIGN.md`, `docs/features/builds/design.md`, `docs/features/followups.md`, and the other
docs `plan.md` § Docs written ahead names

Files (ai): modified only where found stale — `wigley-ai-marketplace/plugins/wigley/skills/retro/SKILL.md`,
`wigley-ai-marketplace/plugins/wigley/skills/retro/criteria.md`, `wigley-agents/AGENTS.md`, and the other docs
`plan.md` § Docs written ahead names

App paths are relative to `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-messaging-rebuild`; `ai` paths
to `/Users/jonathonwigley/Documents/.worktrees/ai-messaging-rebuild`.

Consumes: the committed code of every task.

Produces: nothing another task uses.

Decisions:
- Each doc is read line by line against the committed code. Every name the doc gives (a tool, a setting, an event
  kind, a field, a file path, a key, a section of the side pane) is checked with a grep of the code; a line the code
  does not bear out is rewritten to what the code does, or the code's gap is reported to the main agent as a finding
  when the doc holds the settled design.
- The spec docs, `docs/features/mailbox/design.md` and `docs/features/board/design.md`, are checked against the
  plugins' manifests, settings, tool definitions and event kinds first, since every other doc points at them.
- Every "planned in `messaging-rebuild`, not built yet" mark in a doc written ahead is dropped once its code is in.
  `grep -rn "messaging-rebuild" <both worktrees' docs and agent-plugin>` lists them.
- The skill and rules the agent reads (`agent-plugin/skills/mailbox/SKILL.md`, `agent-plugin/rules/manager.md`,
  `agent-plugin/rules/worker-of-manager.md`) are checked against the tools' real parameter names and the delivery
  policy table in `src/plugins/mailbox/`; a mismatch there misleads every session, so it is fixed before any other.
- The word "chatroom" survives only where it names history: the mailbox and board design docs' Why and Rejected
  sections, `CHANGELOG.md`, retro candidates kept as history, the follow-up "Retro drops its read of the
  chatroom-era frame and wake" in `docs/features/followups.md`, the one-release stub
  `agent-plugin/scripts/chatroom/hook.py` and its line in `agent-plugin/scripts/relay/README.md`, and this plan folder.

GIVEN the committed code WHEN `grep -rniE "chatroom|chatroom_(post|read|board|claim|release)" <app docs, agent-plugin,
README.md, AGENTS.md, DESIGN.md>` runs THEN only the allowed history lines print.

Tests: none (prose).

Done when: every doc written ahead has been read against the code and its stale lines fixed; the grep above prints
only allowed lines; `grep -rn "not built yet" ` over both worktrees' docs prints no line naming this plan.
Commit:    one commit per repo for the group, named "Messaging rebuild: docs match the built mailbox and board"

## Proof

Commit 559b777bb (app) + 2c09b34d5 (ai) · proof: diff read of 13 docs against the code (moveOn command, canPullBack, chat-sessions write shapers, delivered-text.ts, receipt reason); Done-when greps: chatroom left only in history (mailbox design Why/Rejected, CHANGELOG, followups.md:890, messages-section-mock look-target comment), no chatroom_ names, no not-built-yet marks · concerns: relay README has no line for the chatroom hook stub; doc-trial claude.md Plugin hooks list stale against hooks.json (not messaging); manager-facts.md:28 unchecked; manager.md terminal-session no-push claim unchecked; form-turn-cases folder gone so 01/11 had no doc there
