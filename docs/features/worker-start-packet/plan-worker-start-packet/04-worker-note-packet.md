# 04 — Worker note: cards line and decisions block

Status: not started
Type: Task
Rung: hard · adds the per-row decisions module and its refresh path
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/worker-decisions.ts` · modify `src/plugins/managers/main/worker-note.ts` · modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/worker-decisions.test.ts` · test `src/plugins/managers/main/worker-note.test.ts`
Trees:     wigley-ai-gui@main
Consumes:  the worker row's cards from `managers.json` (`cards`, kept today) · card titles from the managers' ledger snapshot (`intake-state.ts` card `title`, read through `readDomainLedgers`) · the `decision` program through `ProcessRunner`, as `domain-blocks.ts` runs it
Produces:  `export function cardsLine(cards: readonly CardLabel[]): string | null` in `worker-decisions.ts`
           `export function decisionsBlocks(reads: readonly DomainDecisions[]): string | null` in `worker-decisions.ts`
           a `createWorkerDecisions(deps)` reader in `worker-decisions.ts` that holds the last good read per domain and reports a change
Decisions: decisions from the domains of the worker's cards, each record once across blocks (form 1, item 2) · the packet joins the worker note; per-row module, read with `--brief --qualified`, no cap, last good read kept, refresh on decision store and card changes (plan § Design Overview, settled)

What changes:

- **Cards line**, after the head line of the note: `Your cards: <ledger>/I<n> — <title>; <ledger>/I<n> — <title>`.
  A card with no title shows its request text cut to 80 code points. A worker with no cards gets no line.
- **Decisions blocks**, after the `Rules from <node>:` blocks: for each distinct ledger among the worker's cards, in
  the order the cards list them, `Decisions in force (<domain>):` then the output lines of `decision show <domain>
  --brief --qualified`. A line whose leading id (`<domain>/D<n>`) an earlier block already printed is dropped; a block
  left with no lines is dropped.
- **Reads**: one `decision show` per domain, with the domain-blocks run timeout and pool. Read before the worker's
  first process start (the note waits for it as it waits for the domain blocks today), and again when the decisions
  store changes (the watch that refreshes the research index) or the worker's cards change (link or unlink). A changed
  block reaches a running worker through the existing `link-changed` re-send of the whole note.
- **Failure**: a failed read keeps that domain's last good lines; with none, the block is one line: `Not read: run
  decision show <domain> --brief`.
- `worker-note.ts`'s `workerNote` takes the cards line and the decisions blocks as two more optional parts; its
  fallback short form is unchanged.

GIVEN cards software-factory-work/I8 and managers/I3 whose domains both inherit managers/D54 WHEN the note is built THEN managers/D54 prints once, in the first block that lists it
GIVEN a card with title null and request "Build the packet that…" WHEN the cards line is built THEN it shows the request cut to 80 code points
GIVEN a decision read that fails with an earlier good read WHEN the note is rebuilt THEN the earlier lines stay
GIVEN no good read ever WHEN the note is built THEN the block is the Not read line

Tests:     `worker-decisions.test.ts` — `cardsLine` rows (titled, untitled, none) · `decisionsBlocks` rows (one domain, shared record deduped, empty block dropped, failed read with and without a last good read)
           `worker-note.test.ts` — a row added for the note's order: head, cards line, rules text, research index, Rules from blocks, decisions blocks
Done when: `npm run typecheck` passes; the test gate runs the tests above
Commit:    one commit for the group
