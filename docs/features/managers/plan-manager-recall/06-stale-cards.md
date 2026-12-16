# 06 — Stale cards under a result

Status: not started
Type: Task
Rung: hard · extends the shared `Initiative` record every card reader takes
Wave: 4 · Depends on: 05
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/result-hold.ts` · test `src/plugins/managers/main/result-hold.test.ts` ·
           modify `src/plugins/managers/main/intake-state.ts` · test `src/plugins/managers/main/intake-state.test.ts` ·
           modify `src/plugins/managers/contract.ts` · modify `src/plugins/managers/main/start.ts` ·
           modify `src/plugins/managers/manifest.ts`
Trees:     wigley-ai-gui@main
Consumes:  `CardsRead`, `unstartedFollowUps` in `result-hold.ts` (tree)
Produces:  `Initiative.when: string | null` and `Initiative.due: string | null` in `src/plugins/managers/contract.ts`
           `export function staleCards(cards: readonly Initiative[], now: number, hours: number): Initiative[]` in `result-hold.ts`
           managers setting `staleCardHours` (number, default 24)
Decisions:
- `readItem` in `intake-state.ts` reads `when` and `due` from the item JSON: a string, or null when absent or null;
  any other type is unread, as other fields are. Every place that builds an `Initiative` (fixtures, demo steps, the
  self-test fixture, `contract.test-support.ts`) gets `when: null, due: null` unless it needs a value. The compiler
  names each.
- `staleCards`: a card is stale when every one holds: `open` is true; `state` is not `parked` and not `captured`;
  `waits` is empty; `when` is null; `due` is null or `Date.parse(due) <= now`; `now - Date.parse(updated) >=
  hours * 3_600_000`; it is not in `unstartedFollowUps(cards)`. A card whose `updated` does not parse is not stale.
  Order: oldest `updated` first, then id number. `hours` 0 gives `[]`.
- Block, written after the follow-ups block with a blank line between, from the same `CardsRead`:
  - unavailable: `Stale cards: unavailable (<why>)`
  - none: `Stale cards: none`
  - else `Stale cards:`, then up to `FOLLOW_UPS_MAX` lines `- <id> · <state> · <h> h since its last event · <name>`
    (`<h>` whole hours, floored; `<name>` as `followUpLine` cuts it), then `- and <n> more`.
  - with the setting at 0 the block is left out.
- `ResultHoldDeps` gains `now(): number` and `staleCardHours(): number`. start.ts passes `services.clock.now()` and
  `api.settings().staleCardHours`.
- manifest.ts: setting `staleCardHours: 24`, `settingInfo` label `Stale card hours`, description: `How many hours an
  open card may go with no event before the Stale cards block under a worker's result lists it. 0 leaves the block
  out.`
GIVEN cards updated 30 h, 10 h and 50 h ago, one parked, one with waits, one follow-up not started WHEN a result is
released with the setting at 24 THEN `Stale cards:` lists the 50 h card then the 30 h card and nothing else
Tests:
- `result-hold.test.ts`: `describe('staleCards')` one `it.each` table over each skip rule and the order; release
  cases in the existing `createResultHold` table for the block's `none`, `unavailable` and setting-0 forms.
- `intake-state.test.ts`: rows for `when` and `due` read, null, absent and wrong type.
Done when: typecheck passes; the test gate runs the tests above.
Commit:    one commit: "Managers: list stale open cards under a finished worker's result"

## Premises

## Proof
