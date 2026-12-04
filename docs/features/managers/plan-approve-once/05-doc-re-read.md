# 05 — Doc re-read and landing docs

Status: done
Type: Task
Rung: standard · doc-only: prose checked against committed code
Wave: 3 · Depends on: 01 (its Fixed line describes 01's committed behaviour), 04 (the docs describe its commands)
Plan: [plan.md](plan.md)

Files:     modify `CHANGELOG.md` · modify `agent-plugin/rules/manager.md` · modify
           `agent-plugin/rules/worker-of-manager.md` · modify `agent-plugin/skills/forms/SKILL.md` · modify
           `docs/features/managers/design.md` · modify `docs/features/followups.md` · modify `AGENTS.md`
Files (ai): modify `wigley-agents/ClaudeCode.md` in `/Users/jonathonwigley/Documents/.worktrees/ai-approve-once`
Consumes:  the committed code of 01 to 04
Produces:  none
Decisions: Decided notice "Docs move with the change" · the relay README needs no change: its `approves` paragraph
           already says `approval_posted` is true once a turn takes the wake in, which 01 makes true.

## The change

1. Re-read each doc written ahead line by line against the committed code, and fix every line the code contradicts:
   command ids, arg field names, the two posted lines, the refusal cases, and the `userTyped` and `approvedActions`
   descriptions in `docs/features/managers/design.md` § Forwarding an approval.
   - `agent-plugin/rules/manager.md` § Forwarding an approval
   - `agent-plugin/rules/worker-of-manager.md` (the forwarded-approval rule)
   - `agent-plugin/skills/forms/SKILL.md` (the `approves` bullet)
   - `docs/features/managers/design.md` (Forwarding an approval, Commands and keys, Decisions)
   - `wigley-agents/ClaudeCode.md` § Harness in the `ai` worktree
2. `docs/features/managers/design.md` § Forwarding an approval: add one sentence that a form saved under an earlier
   host session id of the manager is not found (02 keys the export on the host session id). The host id changes on
   every `adoptHostId` move (`src/plugins/chat/main/chat-sessions.ts`, its `setHostSessionId` call): a `/clear`, and a
   process that reports a new id. Word it by that, not by `/clear` alone.
3. Repo-root `AGENTS.md`, its file map: add `forward-approval.ts` and the two commands under the managers plugin's
   main files (beside `move-on-tool.ts` and `managers.moveOn`), `userTyped` (and the saved `typed` field, where the map
   names saved row fields) where it names chat's main exports, and `approvedActions` where it names forms' main
   exports.
4. `CHANGELOG.md` under `## Unreleased`:
   - `### Added`: `Managers forward an approval the user gave in their form or chat to the worker that makes the gated
     call (managers.forwardFormApproval, managers.forwardChatApproval), so the user approves once.`
   - `### Fixed`: `A form's approval posted by a wake that starts a turn at idle now reports approval_posted true.`
5. `docs/features/followups.md`: remove the item "An approval in a manager's form does not reach the worker that makes
   the gated call". 01 removed the idle-wake item.
6. Commit the app-repo docs in one commit. Commit any `ClaudeCode.md` fix in the `ai` worktree. The `ai` branch
   `approve-once` lands with `wigley-push /Users/jonathonwigley/Documents/.worktrees/ai-approve-once` at the run's
   close, beside the app worktree's `wigley-push`.

Done when: `npm run lint` passes (it runs `lint:changelog`); every doc line names a command, field and line the code
holds.
Commit:    one commit per repo.

## Proof

Commit c0e7a8ffa · proof: diff read against the run's code; npm run lint passes, changelog included; ai ClaudeCode.md already matched (014f819c4) · concerns: none
