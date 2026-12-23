# 02 — The mailbox kind for a background command

Status: done
Type: Task
Rung: standard · default
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/mailbox/contract.ts` · modify `src/plugins/mailbox/main/policy.ts` · test `src/plugins/mailbox/main/policy.test.ts`
Trees:     wigley-ai-gui@stuck-commands
Consumes:  nothing
Produces:  in `src/plugins/mailbox/contract.ts`: the kind `'background-command'` at the end of `EVENT_KINDS`, and on `EventData`:
           `{ kind: 'background-command'; what: 'stopped'; taskId: string; agentId: string }`
Decisions:
- `agentId` is the agent that started the command: `MAIN_AGENT_ID` or a subagent's id.
- `what` is a union of one member now. The second release adds its own.
- Delivery is `interrupt`: into the running turn, else it starts one.
- "Stop Gate Follow-ups" appends `cards-left-open` to the same list. Keep each addition on its own line.
GIVEN a `background-command` message WHEN the policy picks its delivery THEN it is `interrupt`
Tests:     a row in the table of `policy.test.ts` that holds `build-finished`: `{ kind: 'background-command', copy: false, expected: 'interrupt' }`
Done when: compiles; the row is written
Commit:    one commit for the group

## Proof

Commit 4907def2c · proof: diff read; typecheck passes · concerns: docs/features/mailbox/design.md lists kinds and deliveries twice (lines 67 and 138): task 07 checks both
