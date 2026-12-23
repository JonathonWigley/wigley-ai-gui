# 02 — Which install cards the running app satisfies

Status: done
Type: Task
Rung: standard · default
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/install-asks.ts` · modify `src/contracts/plugin.ts` · `src/main/main.ts` ·
           `src/shared/plugin-part-harness.test-support.ts` · test `src/plugins/managers/main/install-asks.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `Initiative` with `ask: InitiativeAsk | null` and `waits` (in the tree)
Produces:  `export function installsDone(cards: readonly InstallCard[], version: string): CardId[]` and
           `export type InstallCard = Pick<Initiative, 'id' | 'open' | 'ask' | 'waits'>` in `src/plugins/managers/main/install-asks.ts`
           `appVersion: string` on `MainServices` in `src/contracts/plugin.ts`

Decisions:
- `appVersion` is Electron's `app.getVersion()`, set in `src/main/main.ts` beside `appBuild` and described in the
  `MainServices` comment. The test harness gives `'0.0.0'`.
- A card counts when it is open and one of these names the whole target: its `ask` of kind `install`, or, on a card with
  no `ask`, the text of an `install` wait. The text matches `^(?:install )?Auri (\d+)\.(\d+)\.(\d+)(?: \(.*\))?$`,
  case-insensitive, trimmed. Anything else, `install wigley 4.2.0` or `Auri 1.130.0 and the plugin` included, never
  counts: a wrong close hides something the user still owes.
- Compare the three numbers as numbers, the card's at or below `version`. A `version` that is not three numbers closes
  none.

GIVEN version 1.130.0 WHEN cards ask for Auri 1.129.9, 1.130.0, 1.130.1 and 1.9.0 THEN the first, second and fourth are done
GIVEN an old card with the wait `install Auri 1.129.0 (restarts every session)` and no ask THEN it is done
GIVEN an ask of kind `do` whose target is `Auri 1.0.0`, a closed ask, or a target naming a second thing THEN none is done

Tests:     `installsDone` table in `install-asks.test.ts`
Done when: `npm run typecheck` exits 0
Commit:    one commit for the group

## Proof

Commit 5d311456e · proof: diff read; typecheck, lint and src/plugins/managers tests (1830) pass on the wave · concerns: a card with no ask and two install waits is judged on the first alone, so a second thing owed could be closed with it
