# 03 — Worker note per-node blocks

Status: done
Type: Batch
Rung: hard · reshapes WorkerPacket and the note into separate pinned blocks that chat and link-notes both read
Wave: 2 · Depends on: 02
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/worker-decisions.ts` · modify `src/plugins/managers/main/worker-note.ts` · modify `src/plugins/managers/main/link-notes.ts` · modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/worker-decisions.test.ts` · test `src/plugins/managers/main/worker-note.test.ts` · test `src/plugins/managers/main/link-notes.test.ts`
Trees:     wigley-ai-gui@dedupe-pinned-decisions
Consumes:  `BEYOND_STANDING`, `PASSED_DOWN_BEYOND_STANDING` stores and `beyondOf(node)` ← 02 · the `standing`, `passedDown` stores and `blocksOf(node)` in `start.ts` (exist)
Produces:  `WorkerPacket.decisions: readonly string[]` in `worker-note.ts` (one block per node; `NO_PACKET.decisions` is `[]`)
           `workerNote(...): readonly string[]` in `worker-note.ts`: the note as separate blocks
Decisions:
- Worker decisions read nodes, not domains: the nodes are `nodesOfDomains(listedInitiatives.parents, <card domains>)`,
  root first, each once; an owned node (a card domain) reads the owned stores, an ancestor the passed-down stores.
  `WORKER_DECISIONS` and its own `createDomainBlocks` go: the note composes from the four stores 02 holds.
- A node's block: `Decisions in force (<node>):` then the record lines of its process read, then those of its other
  read (each read's block minus its heading line). Both reads empty → no block. Either read not settled or held by no
  good read → the line `Not read: run decision show <node> --brief`. The existing id-dedupe in `decisionsBlocks`
  stays as a guard (a node both owned and an ancestor cannot occur in one `nodesOfDomains` result).
- `start.ts`: the worker card-domain nodes are ensured and refreshed in the four stores (owned nodes in `standing`
  and `beyondStanding`, ancestors in `passedDown` and `passedDownBeyond`), where `workerDecisions.ensure/refresh` run
  today, and in the launch check. `packet.settled` holds when every node's two reads are settled.
- `workerNote` returns blocks in the order the design doc's § The note's order gives: [head line + cards line +
  pinned rules (or fallback lines)], [research index] when present, [composed rules] when non-empty, then each
  decisions block. `rowInstructions` returns the list. `workerRereadNote` and link-notes' sends join the blocks with
  `\n\n`, so a `link-changed` note stays whole (out of scope to change).
- `isSamePacket` compares `cards` and the decisions arrays element by element.
GIVEN a worker on one card in `child` (parent `root`), `root` passing down one process record and `child` owning one
design record WHEN its note is built THEN it holds `Decisions in force (root):` with the process line and `Decisions in
force (child):` with the design line, as two blocks of the returned list, `root` first
GIVEN two cards in sibling domains under one `root` WHEN the note is built THEN `root`'s block appears once
GIVEN a worker whose `child` decisions changed after its start WHEN chat's changed-pins note is built from held and
current blocks THEN it carries `child`'s block alone
Tests:     `worker-decisions.test.ts`: per-node composition table (owned, ancestor, empty, not read, siblings sharing
           root); `worker-note.test.ts`: block list order; `link-notes.test.ts`: an existing packet-change row with
           array decisions; one `row-pins` style assertion of the changed-pins case above may live in
           `worker-note.test.ts` calling `pinsChangedNote`
Done when: `npm run typecheck` and `npx vitest run src/plugins/managers` pass
Commit:    one commit for the group

## Proof

Commit 52eb60a5c · proof: diff read; wave typecheck passed · concerns: unscripted decision reads in start.test fixtures may log failed runs; cross-plugin import of pinsChangedNote in a test
