# 06 — Stale cards under a result

Status: done
Type: Task
Rung: hard · extends the shared `Initiative` record every card reader takes
Wave: 4 · Depends on: 05 (shares `start.ts` and `manifest.ts`)
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/result-hold.ts` · test `src/plugins/managers/main/result-hold.test.ts` ·
           modify `src/plugins/managers/main/intake-state.ts` · test `src/plugins/managers/main/intake-state.test.ts` ·
           modify `src/plugins/managers/contract.ts` · modify `src/plugins/managers/main/start.ts` ·
           modify `src/plugins/managers/manifest.ts` · modify `src/plugins/managers/page/demo-steps.ts` ·
           modify every test fixture that builds an `Initiative` (the compiler names each)
Trees:     wigley-ai-gui@main · ai@main (`intake show --json` item fields)
Consumes:  `CardsRead`, `unstartedFollowUps`, `followUpLine` in `result-hold.ts` (tree) · `cutToCodePoints` (tree)
Produces:  `Initiative.when: string | null` and `Initiative.due: string | null` in `src/plugins/managers/contract.ts`
           `export function staleCards(cards: readonly Initiative[], now: number, hours: number): Initiative[]` in `result-hold.ts`
           managers setting `staleCardHours` (number, default 24)
Decisions:
- `readItem` in `intake-state.ts` reads `when` and `due` from the item JSON (`intake`'s `ITEM_FIELDS` holds both):
  a string, or null when absent or null; any other type is unread, as other fields are.
- Every other place that builds an `Initiative` gets `when: null, due: null` unless it needs a value:
  `src/plugins/managers/page/demo-steps.ts` (two builders) and the card fixtures in about 11 test files (measured at
  plan time, re-verify: card-sync, initiatives-watch, intake-state, manager-flow, reset-list, result-hold, route-gate,
  main/start, page/hub-sections, page/initiatives-model, page/start). The compiler names each.
  `src/plugins/managers/layouts/layout.d.ts` holds no card fields and stays as it is.
- `staleCards`: a card is stale when every one holds:
  - `open` is true
  - `state` is not `parked` and not `captured`
  - `waits` is empty
  - `when` is null (a card with `when` set is skipped, whatever its `due`)
  - `due` is null, or `Date.parse(due) <= now` (a `due` that does not parse counts as ahead: skipped)
  - `now - Date.parse(updated) >= hours * 3_600_000` (an `updated` that does not parse: not stale)
  - it is not in `unstartedFollowUps(cards)`
  The block lists every open card in the manager's ledgers, whatever its `owner`, as the follow-ups block reads them.
  A card a live worker holds (`rows` non-empty) counts like any other: a worker silent for `hours` is worth the
  manager's look. Order: oldest `updated` first, then id number. `hours <= 0` gives `[]`.
- Block, written after the follow-ups block with a blank line between, from the same one `CardsRead`:
  - unavailable (error or the 10 s timeout): `Stale cards: unavailable (<why>)`, beside the follow-ups block's own
    `unavailable` line
  - none: `Stale cards: none`
  - else `Stale cards:`, then up to `FOLLOW_UPS_MAX` lines `- <id> · <state> · <h> h since its last event · <name>`
    (`<h>` whole hours, floored; `<name>` cut as `followUpLine` cuts it: extract that cut into a helper both lines
    use), then `- and <n> more`.
  - with the setting at 0 or below the block is left out.
- `followUpsOf` returns only text today: change it so one cards read feeds both blocks. Read `deps.now()` once, after
  the cards read settles.
- `ResultHoldDeps` gains `now(): number` and `staleCardHours(): number`. start.ts passes `services.clock.now()` and
  `api.settings().staleCardHours`. `managerSuffix` and `holdFixture` in `result-hold.test.ts` gain both deps, and every
  existing release case's expected text gains the `Stale cards:` block.
- manifest.ts: setting `staleCardHours: 24`, `settingInfo` label `Stale card hours`, description: `How many hours an
  open card may go with no event before the Stale cards block under a worker's result lists it. 0 leaves the block
  out.`
GIVEN cards updated 30 h, 10 h and 50 h ago, one parked, one with waits, one follow-up not started WHEN a result is
released with the setting at 24 THEN `Stale cards:` lists the 50 h card then the 30 h card and nothing else
Tests:
- `result-hold.test.ts`: `describe('staleCards')` one `it.each` table over each skip rule (parked, captured, waits,
  `when` set, `due` ahead, `due` unparseable, `updated` unparseable, follow-up not started, closed), the boundary
  (exactly 24 h stale; 23 h 59 min not), `hours` 0 and negative, and the order. Release cases in the existing
  `createResultHold` table: the GIVEN above, the block's `none`, `unavailable` (both blocks say unavailable) and
  setting-0 forms.
- `intake-state.test.ts`: rows for `when` and `due` read, null, absent and wrong type.
Done when: typecheck passes; the test gate runs the tests above.
Commit:    one commit: "Managers: list stale open cards under a finished worker's result"

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `src/plugins/managers/main/result-hold.ts` and its test exist | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/result-hold.ts`, `src/plugins/managers/main/result-hold.test.ts` at fe3a06345 |
| `src/plugins/managers/main/intake-state.ts` and its test exist | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/intake-state.ts`, `src/plugins/managers/main/intake-state.test.ts` |
| `src/plugins/managers/contract.ts`, `main/start.ts`, `manifest.ts` exist | wigley-ai-gui@main | tree | holds | all three read at fe3a06345 |
| `CardsRead` in `result-hold.ts` is `{ cards } \| { unavailable }` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/result-hold.ts` 23–26 |
| `unstartedFollowUps(cards)` exported from `result-hold.ts` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/result-hold.ts` 30–42 |
| `FOLLOW_UPS_MAX` exists (module-level, 10) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/result-hold.ts` 18 (not exported; the new block lives in the same module) |
| `followUpLine` cuts the name (whitespace collapsed, `cutToCodePoints` at 120) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/result-hold.ts` 52–56; cut is inline in `followUpLine`, so the stale line must repeat or extract it |
| follow-ups block forms `unavailable (<why>)`, `none`, list then `- and <n> more` to copy | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/result-hold.ts` 60–74 |
| the released suffix is built from one cards read, block appended after the follow-ups block | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/result-hold.ts` 133–146 (`followUpsOf`) and 167 (`${block}\n\n${followUps}`); `followUpsOf` returns text only, so it must change to hand the read to both blocks |
| `ResultHoldDeps` exists with `state`, `mailbox`, `cards`, `timers`, `log` (no `now`, no setting) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/result-hold.ts` 86–95 |
| `Initiative` has `open`, `state` (with `parked`, `captured`), `waits`, `updated: string`, `id`; no `when`/`due` yet | wigley-ai-gui@main | tree | holds | `src/plugins/managers/contract.ts` 147–172 |
| id-number order helper exists to reuse | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/result-hold.ts` 48–51 `idNumberOf` (private) |
| `readItem` in `intake-state.ts` reads item fields; a wrong-typed field skips the item ("as other fields are") | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/intake-state.ts` `readItem` (title/route/owner: `unread(...,'a string or null')` → item skipped) |
| start.ts builds the hold with `createResultHold({...})` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 1176–1182 |
| `services.clock.now()` available in start.ts | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 417, 1187 and others |
| `api.settings().<name>` reads a manifest setting in start.ts | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 1890 `api.settings().stallMinutes` |
| manifest has `settings` and `settingInfo` with `label` and `description` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/manifest.ts` `settings` / `settingInfo` blocks (e.g. `stallMinutes`) |
| `Initiative` builders: `readItem`, `page/demo-steps.ts` and the test fixtures the task now lists (corrected: not `contract.test-support.ts` or the self-test fixture) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/contract.test-support.ts` holds only `intakeOpen`, no `Initiative`; `src/plugins/managers/main/selftest-fixture.ts` writes a stand-in `intake` whose ledger "holds no items", no `Initiative`. Real builders: `src/plugins/managers/main/intake-state.ts` `readItem`, `src/plugins/managers/page/demo-steps.ts` 67, 117, and test fixtures in `card-sync.test.ts` 239, `initiatives-watch.test.ts` 1154, `intake-state.test.ts` 67, `manager-flow.test.ts` 22, `reset-list.test.ts` 33, `result-hold.test.ts` 49, `route-gate.test.ts` 34, `start.test.ts` 1373, 7136, `page/hub-sections.test.ts` 47, `page/initiatives-model.test.ts` 33, `page/start.test.ts` 109 — none of these but the first is in Files |
| `result-hold.test.ts` has an existing `createResultHold` release table to extend | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/result-hold.test.ts` 447–512 (`stopped_AddsTheFollowUps`); `managerSuffix` 28–33 and `holdFixture` 113–131 build every expected suffix and deps, so each existing case changes once `Stale cards:` is appended and `now`/`staleCardHours` are required |
| `intake-state.test.ts` has a `readLedgerShow` table to add rows to | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/intake-state.test.ts` 262–266, 485 |
| `intake show --json` items carry `when` and `due` | ai@main | tree | holds | not in the named tree; ai@origin/main `wigley-agents/tools/intake/intake` 55–57 `ITEM_FIELDS` lists `due` and `when`, 216 reads `due` as a UTC time — an ai@main tree on the Trees line would settle it |
| `due` is a time `Date.parse` reads; `when` is free text | ai@main | tree | holds | ai@origin/main `wigley-agents/tools/intake/intake` 216 (`--due` a UTC time or date), 1510 `parse_time(item["due"])`, 1520 `when` as text; not in the named tree |
| `updated` is a time string `Date.parse` reads | wigley-ai-gui@main | tree | holds | `src/plugins/managers/contract.ts` 166 `updated: string`; fixtures use ISO (`result-hold.test.ts` 47 `'2026-12-16T09:00:00Z'`) |
| Depends on 05 (lookup nudge) landing first; nothing consumed from it | plan | sibling | holds | `plan.md` Wave 3/4; `06-stale-cards.md` Consumes names only tree items |
| design doc's Stale cards entry matches the task | wigley-ai-gui@main | tree | holds | `docs/features/worker-stop-gates/design.md` 261–265: same skips, order, line shape, `staleCardHours` 24 |

## Proof

Commit app fa071af8f · proof: diff read: Initiative.when/due, staleCards, staleCardHours present; wave 4 typecheck passed; tests at the test gate · concerns: worker-stop-gates design.md 261 still marks Stale cards planned (task 07); demo-steps has one Initiative builder, not two; start.test ledgerItem builds item JSON, not an Initiative
