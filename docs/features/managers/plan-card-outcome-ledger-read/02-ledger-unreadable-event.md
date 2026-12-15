# 02 — The ledger-unreadable mailbox event

Status: not started
Type: Task
Rung: standard · follows the `card-refused` event kind in the same two files
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/mailbox/contract.ts` · modify `src/plugins/mailbox/main/policy.ts` · test `src/plugins/mailbox/main/policy.test.ts`
Trees:     wigley-ai-gui@main
Consumes:  none
Produces:  `'ledger-unreadable'` in `EVENT_KINDS` in `src/plugins/mailbox/contract.ts`
           `{ kind: 'ledger-unreadable'; ledger: string; reason: string }` member of `EventData` in `src/plugins/mailbox/contract.ts`
Decisions:
- Pattern: `card-refused` — its entry in `EVENT_KINDS`, its `EventData` member with a comment per field, and its
  `'next-turn'` row in `policy.ts`'s delivery map. `ledger-unreadable` is `'next-turn'` too.
- Field comments: `ledger` the ledger's folder name; `reason` the line the board read logged for it.
- Any other exhaustive switch or record over `EventKind` or `EventData` the compile names gets the new kind the way
  it handles `card-refused`.
GIVEN a `ledger-unreadable` message, sent or copied WHEN the policy picks its delivery THEN it is `next-turn`
Tests:     `policy.test.ts` — two rows beside `card-refused`'s (line ~95): `{ kind: 'ledger-unreadable', copy: false, expected: 'next-turn' }` and `copy: true`
Done when: compiles (`npm run typecheck`); the test gate runs the tests above
Commit:    one commit for the group

## Premises

## Proof
