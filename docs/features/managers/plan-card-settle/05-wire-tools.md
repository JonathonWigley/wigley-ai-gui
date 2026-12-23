# 05 — Wire the tools, the owed event and the close

Status: not started
Type: Task
Rung: standard · default
Wave: 3 · Depends on: 01, 02, 03, 04
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/start.ts` · `src/plugins/managers/manifest.ts` · test `src/plugins/managers/main/start.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `refine`, `settle` ← 01 · `CARD_TOOLS`, `createCardTools` ← 03 · `settlesSince`, `joinedSettles`, the `ResultHoldDeps` additions ← 04 ·
           event kinds `settle-owes`, `cards-linked` in `src/plugins/mailbox/contract.ts` ← 02 · `checks.commitsOf`,
           `forget(row, ending)`, `cardsOfSession` (in the tree)
Produces:  the running tools; `const lastResultOf = async (row: string, options: { doneOnly: boolean; before: readonly number[] }): Promise<number>` in
           `src/plugins/managers/main/start.ts`, epoch ms, 0 for none

Decisions:
- `sessions.contributeTools(CARD_TOOLS, createCardTools(…), { mainAgentOnly: true })`, for every session: one the user started may hold a card.
- **The guard**: the tools are contributed only when `services.agentEnvironment.DECISION_DOMAINS_ROOT` is set and not empty
  (`DOMAINS_ROOT_ENV`), or in the self-test. The release gate removes it.
- **`settle-owes`** on `settled` with a non-empty `owes`: one event to the card's manager at once, its body
  `<worker> settled <card title>. The user owes:` then `- <target> (<ask id>)`. A card with no manager is logged.
- **At a close**, a card that holds any settle of the row unlinks with no line and is left out of `cards-stopped`, whatever results the row
  sent since: the settle's own `stopped` is the card's note, and a line would replace it. The fresh read the close already makes gives
  the settles.
- **`cards-linked`**: a row that is no real worker, linked by plan, by the button or by a resume, gets one event with its cards' block
  (`cardsBlockOf`), since it carries no worker's note.
- `lastResultOf` reads `mailbox.messagesOf`: the time of the row's newest `result`, those in `before` left out, `doneOnly` for `Status: done` alone.

GIVEN a settle with an ask THEN the manager is woken by one `settle-owes`; the same key again sends none
GIVEN a session closes on two cards, one settled THEN the other alone carries a line and is named to the manager
GIVEN a settle with a `stopped` that leaves the card open, then a short `done` result, WHEN the session closes THEN the unlink carries no `--stopped` and no `cards-stopped` names the card
GIVEN no `DECISION_DOMAINS_ROOT` THEN no session is offered either tool
GIVEN a user-started session is linked by plan THEN it gets one `cards-linked`; a worker gets none

Tests:     `start.test.ts` per the lines above
Done when: `npm run typecheck` exits 0
Commit:    one commit for the group

## Proof
