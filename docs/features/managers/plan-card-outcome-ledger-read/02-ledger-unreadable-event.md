# 02 — The ledger-unreadable mailbox event

Status: done
Type: Task
Rung: hard · adds the `EventData` member 03 consumes; follows the `card-refused` event kind in the same two files
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/mailbox/contract.ts` · modify `src/plugins/mailbox/main/policy.ts` · test `src/plugins/mailbox/main/policy.test.ts`
Trees:     wigley-ai-gui@main
Consumes:  none
Produces:  `'ledger-unreadable'` in `EVENT_KINDS` in `src/plugins/mailbox/contract.ts`
           `{ kind: 'ledger-unreadable'; ledger: string; reason: string }` member of `EventData` in `src/plugins/mailbox/contract.ts`
Decisions:
- Pattern: `card-refused` — its entry in `EVENT_KINDS`, its `EventData` member (whose `move` and `reasons` carry comments; `card` has none), and its
  `'next-turn'` row in `policy.ts`'s delivery map. `ledger-unreadable` is `'next-turn'` too.
- Field comments: `ledger` the ledger's folder name; `reason` the line the board read logged for it.
- Any other exhaustive switch or record over `EventKind` or `EventData` the compile names gets the new kind the way
  it handles `card-refused`.
GIVEN a `ledger-unreadable` message, sent or copied WHEN the policy picks its delivery THEN it is `next-turn`
Tests:     `policy.test.ts` — two rows beside `card-refused`'s (line ~95): `{ kind: 'ledger-unreadable', copy: false, expected: 'next-turn' }` and `copy: true`
Done when: compiles (`npm run typecheck`); the test gate runs the tests above
Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `src/plugins/mailbox/contract.ts` holds `EVENT_KINDS` with a `'card-refused'` entry to follow | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/contract.ts` 20–38: `'card-refused'` is the last entry (37); `EventKind` derives from it (39) |
| `EventData` is a union with a `card-refused` member to copy | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/contract.ts` 108, 208–215: `{ kind: 'card-refused'; card; move; reasons }`, the union's last member |
| the `card-refused` member's `move` and `reasons` carry comments and `card` has none (premise corrected after the check found it false as first written) | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/contract.ts` 209–215 |
| `policy.ts` has a delivery map with a `'card-refused': 'next-turn'` row | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/main/policy.ts` 3, 28: `DIRECT_DELIVERY: Readonly<Record<MailKind, Delivery>>`, exhaustive, so the compile demands the new row |
| `'next-turn'` is a `Delivery` value | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/contract.ts` 254: `'interrupt' \| 'next-turn' \| 'record'` |
| a `next-turn` kind sent as a copy also delivers `next-turn` (the GIVEN "sent or copied" THEN) | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/main/policy.ts` 57–68: a copy of a non-`record` kind not in `INTERRUPTING_COPY_KINDS` gets `'next-turn'`; `card-refused` copy row expects the same (`policy.test.ts` 96) |
| `policy.test.ts` has `card-refused` rows near line 95 in the shape `{ kind, copy, expected }` | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/main/policy.test.ts` 95–96: `{ kind: 'card-refused', copy: false, expected: 'next-turn' }` and `copy: true` |
| no other exhaustive switch or record over `EventKind` / `EventData` needs the new kind beyond the delivery map | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/main/jsonl-mail-store.ts` 29–30, 72–77 spread `EVENT_KINDS` and check only `data.kind`, so they take the kind automatically; `src/plugins/managers/main/stop-gate.ts` 46–52 lists only agent kinds; no other `Record<MailKind\|EventKind>` in `src` |
| `npm run typecheck` exists | wigley-ai-gui@main | tree | holds | `package.json` 22: `"typecheck": "tsc --noEmit"` |
| `ledger` is the ledger's folder name and `reason` the line the board read logged for it | plan | sibling | holds | `01-snapshot-ledger-states.md` Produces 13 and Decisions 18–21: `unreadable: Readonly<Record<string, string>>` keyed by ledger, holding the line `applyShow` logs; `plan.md` 86 `{ kind: 'unreadable'; reason }` |

## Proof

Commit e1c2aa15b · proof: diff read matches Produces; wave 1 typecheck passed · concerns: none
