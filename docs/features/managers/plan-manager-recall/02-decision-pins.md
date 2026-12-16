# 02 — Decisions re-pinned after a compaction

Status: done
Type: Task
Rung: deep · crosses chat's compaction events, the mailbox's delivery and the managers turn lifecycle
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/decision-pins.ts` · test `src/plugins/managers/main/decision-pins.test.ts` ·
           modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/start.test.ts` ·
           modify `src/plugins/managers/main/send-event.ts` · modify `src/plugins/mailbox/contract.ts` ·
           modify `src/plugins/mailbox/main/policy.ts` · test `src/plugins/mailbox/main/policy.test.ts` ·
           test `src/plugins/mailbox/main/delivery.test.ts` · modify `agent-plugin/skills/mailbox/SKILL.md`
Trees:     wigley-ai-gui@main · ai@main (the `decision` CLI)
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
  `changedLine` `decisions in force ${domain}: ${n} records`. `--brief` prints one line per record, so `n` is the
  count of non-empty lines. The record-count helper in `standing-instructions.ts` is private: write the module's own.
- `decisionsBlock` heading is `Decisions in force (<domain>)`, then the output with `trimEnd()`, as `standingBlock`
  does; null when the trimmed output is empty.
- In `start.ts`, create a fifth `createDomainBlocks` (`decisionsInForce`) beside `standing` (search
  `source: STANDING_INSTRUCTIONS`) with no `changed` callback. Refresh it with `nodes.owned` wherever
  `standing.refresh(nodes.owned)` runs, and ensure it wherever the owned standing blocks are ensured
  (`ensureManagerNodes`). Dispose it with the others. `nodes.owned` and `realDomainsOf` are both built from
  `ledgerByRow`, so they name the same domains.
- Cost, accepted: one `decision show <domain> --brief` run per owned domain on each trigger that refreshes `standing`
  today (a change under a domain folder). The output stays in memory; nothing reaches a model until a compaction.
- `DecisionPinsDeps`: `mailbox: Pick<MailboxMainExports, 'send'>`, `isManager(rowId)` (real managers only:
  `isRealManager`), `domainsOf(rowId): readonly string[]` (`realDomainsOf`), `blockOf(domain): string | null`,
  `isRead(domain): boolean`, `processRuns(rowId)`, `title(rowId)`, `log`.
- `compacted(rowId)`: when the row is a real manager whose process runs and has at least one domain, send one
  `decisions-pinned` event through `sendEvent`. Body: the line `Decisions in force after the compaction, as `decision
  show <domain> --brief` prints them now:` then, per domain root first, its block, or for a domain not read yet or
  read as null the line `Decisions in force (<domain>): not read; run decision show <domain>.`, joined with a blank
  line. Log `decisions pinned: <title>`; a refusal logs `decisions not pinned to <title>: <reason>`.
- The send sets `important: true` while the row's turn runs (between `turnStarted` and `turnFinished` for that row),
  else `false`. `forget` clears the row's turn state. `sendEvent` today hard-codes `important: false`: add an
  optional `important` parameter (default false) after its optional `sent` parameter, rather than calling
  `mailbox.send` directly.
- Wire in `start.ts`: in the existing `chat.agentEvent` listener (search `api.events.on('chat.agentEvent'`), when
  `!replayed && event.type === 'compactionEnded' && event.outcome === 'done'`, call `decisionPins.compacted(sessionId)`.
  Call `turnStarted` from the `chat.turnStarted` listener and `turnFinished` from `chat.turnFinished`. Call `forget`
  in both places where `standingNotes.forget` runs.
- Mailbox: add `'decisions-pinned'` to the kinds list beside `'standing-changed'` in `mailbox/contract.ts`, its data
  record to the `EventData` union, `next-turn` in `DIRECT_DELIVERY`, and to `PROCESS_SCOPED_KINDS` in `policy.ts`.
  Any exhaustive switch over kinds the compiler names gets the `standing-changed` treatment. Add `decisions-pinned`
  to the `next turn` row of `agent-plugin/skills/mailbox/SKILL.md`.
- Process-scoped, accepted: a process that ends before the next turn drops the mail. The next process re-reads its
  domains' decisions by `manager.md` § Decisions the user made, step 1.
- The peer branch `wake-triage` changes `worker-stalled` delivery in `policy.ts`, beside this task's lines. See
  plan.md § Preconditions for the base.
GIVEN a real manager with domains a, b whose blocks are read WHEN its compaction ends with outcome done THEN one
`decisions-pinned` event goes to it holding both blocks, root first
GIVEN the row's turn is running WHEN the compaction ends THEN the event is sent `important`
GIVEN a compaction ends `failed` or `interrupted`, or the row is a worker THEN nothing is sent
Tests:
- `decision-pins.test.ts`: `compacted_SendsEachDomainBlockRootFirst`; `compacted_DuringTurn_SendsImportant`;
  `compacted_AfterTurnFinished_SendsNotImportant`; `forget_ClearsTurnState`; `compacted_UnreadDomain_SaysRunDecisionShow`;
  `compacted_NotManagerOrNoProcessOrNoDomain_SendsNothing` (table); `compacted_SendRefused_LogsReason`;
  `decisionsBlock_EmptyOutput_IsNull`; `decisionsBlock_TrailingNewline_Trimmed`.
- `policy.test.ts`: add `decisions-pinned` rows to the `deliveryOf` table (next-turn; interrupt when important).
- `delivery.test.ts`: add `decisions-pinned` to the kinds list of the test that drops role, link and standing notes
  at process start.
- `start.test.ts`: one table test over `compactionEnded` agent events, following the existing `standing-changed` test
  there: `done` on a manager row sends `decisions-pinned` through the mailbox stub; `failed`, `interrupted`,
  `replayed: true` and a worker row send nothing.
Done when: `npm run typecheck` passes; the test gate runs the tests above.
Commit:    one commit: "Managers: send the decisions in force after each compaction"

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `createDomainBlocks` and `DomainBlockSource` exist, the source with `program`, `runName`, `args`, `knowsNoDomain`, `block`, `changedLine` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/domain-blocks.ts` 15–22, 48–58 |
| `DomainBlocks` exposes `refresh`, `ensure`, `textOf`, `isRead`, `dispose` (for `blockOf` and `isRead` deps) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/domain-blocks.ts` 32–40 |
| `decisionKnowsNoDomain` exists in `decision-exit.ts` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/decision-exit.ts` 9–13 |
| `sendEvent` exists in `send-event.ts` and hard-codes `important: false` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/send-event.ts` 7–22; its last parameter is the optional `sent`, so a new optional `important` goes after it |
| `STANDING_INSTRUCTIONS` in `standing-instructions.ts` is the source to mirror (program `decision`, `runName`, `args`, `knowsNoDomain: decisionKnowsNoDomain`, `changedLine` with a record count) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/standing-instructions.ts` 16–24; `recordCount` (47–50) is module-private, so the new module needs its own |
| `ProgramName` accepts `'decision'` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/standing-instructions.ts` 17 uses it as a `DomainBlockSource.program` |
| `start.ts` creates `standing` with `source: STANDING_INSTRUCTIONS` beside other `createDomainBlocks` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 484–506 (four instances: standing, passedDown, researchIndex, workerRulesBlocks — "third" is really the fifth) |
| `standing.refresh(nodes.owned)` runs in `start.ts` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 1021 (the one call site, in the initiatives watch) |
| `ensureManagerNodes` ensures the owned standing blocks | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 916–922 |
| The domain blocks are disposed together | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 2255–2258 |
| Owned nodes and `realDomainsOf` name the same keys, so `blockOf(domain)` finds blocks refreshed with `nodes.owned` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 565–569 (`domainsOf` reads `ledgerByRow`), 896–905 (`realManagerNodes` owned from the same `ledgerByRow` via `nodesOfDomains`) |
| `isRealManager` exists (real managers only) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 366–368 |
| `realDomainsOf(rowId)` exists and returns domains root first | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 698–700 |
| `processRuns(rowId)` exists | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 687–688 |
| `titleOf(rowId)` exists for the `title` dep | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 389 |
| `MailboxMainExports` has `send` | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/contract.ts` 402–403 |
| An `api.events.on('chat.agentEvent'` listener exists with `sessionId`, `event`, `replayed` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 1929–1938 |
| `compactionEnded` carries `outcome: 'done' \| 'failed' \| 'interrupted'` | wigley-ai-gui@main | tree | holds | `src/contracts/agent.ts` 450–457 |
| `chat.turnStarted` and `chat.turnFinished` listeners exist and carry `sessionId` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 1917, 1942; `src/plugins/chat/contract.ts` 900–901 |
| `standingNotes.forget` runs where a row is forgotten | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 1559 (row closed) and 1614 (process ended): two sites, `forget` goes in both |
| The mailbox kinds list holds `'standing-changed'` | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/contract.ts` 20–39 (`EVENT_KINDS`, line 28) |
| The `EventData` union holds a `standing-changed` record | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/contract.ts` 109, 151 |
| `DIRECT_DELIVERY` and `PROCESS_SCOPED_KINDS` exist in `policy.ts` | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/main/policy.ts` 3–30, 39–43 |
| `important` raises a `next-turn` delivery to `interrupt` | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/main/policy.ts` 74–76 |
| Exhaustive handling over kinds beyond `DIRECT_DELIVERY` | wigley-ai-gui@main | tree | holds | only `src/plugins/mailbox/main/policy.ts` 3 is a `Record<MailKind, …>`; `src/plugins/mailbox/main/jsonl-mail-store.ts` 29–30 reads `EVENT_KINDS` and takes the new kind with no edit; no other switch names `standing-changed` |
| `policy.test.ts` has a delivery table to extend | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/main/policy.test.ts` 25–117 |
| process-scoped drops are tested in `delivery.test.ts`, whose kinds list gains `decisions-pinned`; `policy.test.ts` gains only `deliveryOf` rows (task corrected) | wigley-ai-gui@main | tree | holds | `src/plugins/mailbox/main/delivery.test.ts` 597–606; `src/plugins/mailbox/main/policy.test.ts` 25–117 |
| `start.test.ts` has an existing `standing-changed` test through the mailbox stub to follow | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.test.ts` 1289–1295 (`standingNotesMailed`), 3975–3990; a compaction agent event helper is at 2477–2514 |
| `npm run typecheck` exists | wigley-ai-gui@main | tree | holds | `package.json` 22 (`tsc --noEmit`) |
| `decision-pins.ts` does not exist yet | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/decision-pins.ts` absent at the commit |
| `decision show <domain> --brief` prints the decisions in force, one line per record (the `changedLine` count) | ai@main | tree | holds | `wigley-agents/tools/decision/decision` `brief_line` (one line per shown record); Trees line now names ai@main |
| `decision show <domain> --brief` on an unknown domain exits 2 with `decision: unknown domain` on stderr, so `decisionKnowsNoDomain` applies | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/decision-exit.ts` 3–6; `standing-instructions.ts` 20 relies on it for `show`; the refusal comes from `decision`'s `main` for every command (premise-01 check) |

## Proof

Commit app 41accf800 · proof: diff read: Produces present (decision-pins.ts, send-event important, decisions-pinned kind and policy); wave 1 typecheck passed; tests run at the test gate · concerns: chat.turnStarted also fires for an app compaction of an idle manager, so the pin goes out important; mailbox design.md § Delivery's process-start drop list lacks decisions-pinned; start.test lines() filter keeps the decisions-in-force changed line; a domain read as empty gets the not-read line
