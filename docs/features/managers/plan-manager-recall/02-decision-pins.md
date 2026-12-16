# 02 — Decisions re-pinned after a compaction

Status: not started
Type: Task
Rung: deep · crosses chat's compaction events, the mailbox's delivery and the managers turn lifecycle
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/decision-pins.ts` · test `src/plugins/managers/main/decision-pins.test.ts` ·
           modify `src/plugins/managers/main/start.ts` · modify `src/plugins/mailbox/contract.ts` ·
           modify `src/plugins/mailbox/main/policy.ts` · test `src/plugins/mailbox/main/policy.test.ts` ·
           test `src/plugins/managers/main/start.test.ts`
Trees:     wigley-ai-gui@main
Consumes:  `createDomainBlocks`, `DomainBlockSource` in `src/plugins/managers/main/domain-blocks.ts` (tree) ·
           `decisionKnowsNoDomain` in `src/plugins/managers/main/decision-exit.ts` (tree) · `sendEvent` in
           `src/plugins/managers/main/send-event.ts` (tree)
Produces:  `export const DECISIONS_IN_FORCE: DomainBlockSource` in `decision-pins.ts`
           `export function decisionsBlock(domain: string, output: string): string | null` in `decision-pins.ts`
           `export function createDecisionPins(deps: DecisionPinsDeps): { compacted(rowId: string): void; turnStarted(rowId: string): void; turnFinished(rowId: string): void; forget(rowId: string): void }`
           mailbox kind `'decisions-pinned'`, data `{ kind: 'decisions-pinned'; domains: readonly string[] }`
Decisions:
- `DECISIONS_IN_FORCE` mirrors `STANDING_INSTRUCTIONS` in `standing-instructions.ts`: program `decision`, args
  `['show', domain, '--brief']`, `runName` `decision show ${domain} --brief`, `knowsNoDomain: decisionKnowsNoDomain`,
  `changedLine` `decisions in force ${domain}: ${n} records`.
- `decisionsBlock` heading is `Decisions in force (<domain>)`, then the output trimmed; null when empty.
- In `start.ts`, create a third `createDomainBlocks` (`decisionsInForce`) beside `standing` (search
  `source: STANDING_INSTRUCTIONS`) with no `changed` callback. Refresh it with `nodes.owned` wherever
  `standing.refresh(nodes.owned)` runs, and ensure it wherever the owned standing blocks are ensured
  (`ensureManagerNodes`). Dispose it with the others.
- `DecisionPinsDeps`: `mailbox: Pick<MailboxMainExports, 'send'>`, `isManager(rowId)` (real managers only:
  `isRealManager`), `domainsOf(rowId): readonly string[]` (`realDomainsOf`), `blockOf(domain): string | null`,
  `isRead(domain): boolean`, `processRuns(rowId)`, `title(rowId)`, `log`.
- `compacted(rowId)`: when the row is a real manager whose process runs and has at least one domain, send one
  `decisions-pinned` event through `sendEvent`. Body: the line `Decisions in force after the compaction, as `decision
  show <domain> --brief` prints them now:` then, per domain root first, its block, or for a domain not read yet or
  read as null the line `Decisions in force (<domain>): not read; run decision show <domain>.`, joined with a blank
  line. Log `decisions pinned: <title>`; a refusal logs `decisions not pinned to <title>: <reason>`.
- The send sets `important: true` while the row's turn runs (between `turnStarted` and `turnFinished` for that row),
  else `false`. `sendEvent` today hard-codes `important: false`: add an optional `important` parameter (default
  false) rather than calling `mailbox.send` directly.
- Wire in `start.ts`: in the existing `chat.agentEvent` listener (search `api.events.on('chat.agentEvent'`), when
  `!replayed && event.type === 'compactionEnded' && event.outcome === 'done'`, call `decisionPins.compacted(sessionId)`.
  Call `turnStarted` from the `chat.turnStarted` listener and `turnFinished` from `chat.turnFinished`. Call `forget`
  where `standingNotes.forget` runs.
- Mailbox: add `'decisions-pinned'` to the kinds list beside `'standing-changed'` in `mailbox/contract.ts`, its data
  record to the `EventData` union, `next-turn` in `DIRECT_DELIVERY`, and to `PROCESS_SCOPED_KINDS` in `policy.ts`.
  Any exhaustive switch over kinds the compiler names gets the `standing-changed` treatment.
GIVEN a real manager with domains a, b whose blocks are read WHEN its compaction ends with outcome done THEN one
`decisions-pinned` event goes to it holding both blocks, root first
GIVEN the row's turn is running WHEN the compaction ends THEN the event is sent `important`
GIVEN a compaction ends `failed` or `interrupted`, or the row is a worker THEN nothing is sent
Tests:
- `decision-pins.test.ts`: `compacted_SendsEachDomainBlockRootFirst`; `compacted_DuringTurn_SendsImportant`;
  `compacted_UnreadDomain_SaysRunDecisionShow`; `compacted_NotManagerOrNoProcessOrNoDomain_SendsNothing` (table);
  `decisionsBlock_EmptyOutput_IsNull`.
- `policy.test.ts`: add `decisions-pinned` rows to the delivery table (next-turn; interrupt when important) and the
  process-scoped table.
- `start.test.ts`: one test that a `compactionEnded` agent event for a manager row sends `decisions-pinned` through
  the mailbox stub, following the existing `standing-changed` test there.
Done when: `npm run typecheck` (or the repo's `tsc` script) passes; the test gate runs the tests above.
Commit:    one commit: "Managers: send the decisions in force after each compaction"

## Premises

## Proof
