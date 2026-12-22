# Dedupe pinned decisions — plan

Feature: managers · Implements: none · Ticket: none (card software-factory-work/I79)
Target: wigley-ai-gui `dedupe-pinned-decisions` (worktree `~/Documents/.worktrees/wigley-ai-gui-dedupe-pinned-decisions`) · ai `dedupe-pinned-decisions` (worktree `~/Documents/.worktrees/ai-dedupe-pinned-decisions`) · Written: 2026-12-21

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

Each decision record shows once: in the always-loaded review files, and in each session the Auri app pins decisions on.

- The review mirror (`~/Documents/agent-docs-by-load/1 Always loaded/Generated/`) becomes one set: a shared file of
  the records the root domain passes down, then one file per domain holding only its own records, each file in two
  sections, process rules and other decisions. It replaces today's two sets (`decisions-in-force-<d>.md`,
  `standing-instructions-<d>.md`), which repeat the same 21 KB of shared manager rules in all nine domains.
- A worker's note carries one `Decisions in force (<node>):` block per node on its card domains' chains, root first,
  an ancestor's block holding only what it passes down (today: one block per card domain, inherited records repeated
  inside it).
- After a compaction or restart, a session gets only what its system prompt lacks: a manager's `decisions-pinned`
  event drops the process records its system prompt already pins (78–98% of today's event), and a worker's note is
  separate row-instruction blocks, so chat's changed-pins note re-sends only the blocks that changed rather than the
  whole note.
- A manager's start run of `decision show` drops the process records too (`agent-plugin/rules/manager.md`, written
  ahead).

Out of scope, by the user's answer: rule-change notes (`standing-changed`, `link-changed`) keep sending whole blocks;
sending only the changed records is noted on the memory storage card (software-factory/I547).

## Architecture

Systems touched:

- `decision` tool (ai repo, `wigley-agents/tools/decision/decision`): `show --not-kind <kind>`.
- Managers plugin main (app repo, `src/plugins/managers/main/`): the node-keyed domain block reads
  (`standing-instructions.ts`, `decision-pins.ts`, `worker-decisions.ts`), the worker note (`worker-note.ts`,
  `link-notes.ts`) and their wiring in `start.ts`.
- The mirror script `~/Documents/agent-docs-tiers.py` (not in git; the user's own file).

Four node-keyed reads, each a `createDomainBlocks` over a `DomainBlockSource`, feed every pin:

```
             owned node                                      ancestor node
process      decision show N --own --kind process            decision show N --own --passed-down --kind process
             --brief --qualified   (STANDING_INSTRUCTIONS)   --brief --qualified   (PASSED_DOWN_INSTRUCTIONS)
other        decision show N --own --not-kind process        decision show N --own --passed-down --not-kind process
             --brief --qualified   (new)                     --brief --qualified   (new)

manager system prompt  ← process reads (unchanged, ids now qualified)
manager decisions-pinned after compaction/restart ← other reads, one block per node
worker note decisions  ← process + other reads, one block per node of nodesOfDomains(parents, card domains)
```

## Preconditions

- App base `bd2d4aed4` (origin/main at plan time): `git -C ~/Documents/wigley-ai-gui rev-parse origin/main`.
- ai base `4bc97dd23`: `git -C ~/Documents/ai rev-parse origin/main` at worktree creation.
- `decision show` has `--kind` and no `--not-kind`: `decision show --help`.
- `nodesOfDomains(parents, domains)` in `src/plugins/managers/main/domain-tree.ts` returns `RowNode { node, owned }`,
  root first, each node once: read at plan time.
- The mirror script's `reset_out()` deletes `OUT` before writing, so retired file names leave no stale copies:
  `grep -n rmtree ~/Documents/agent-docs-tiers.py` (line 374).
- chat's `pinsChangedNote` (`src/plugins/chat/main/row-pins.ts`) re-sends only the current blocks a conversation does
  not hold, comparing whole blocks, and names a held block gone by its first line: read at plan time.

## Docs written ahead

- App `77f0090b5`: `agent-plugin/rules/manager.md` (start run `--not-kind process`; per-node `decisions-pinned`),
  `agent-plugin/rules/worker-of-manager.md` (per-node decisions blocks), `docs/features/managers/design.md` (worker
  note blocks, decisions blocks, standing reads `--qualified`, decisions after a compaction).
- ai `400f9301b`: `wigley-agents/tools/decision/README.md` (`--not-kind`, planned mark; qualified standing reads).

## Mandatory Reads

- `~/Documents/wigley-ai-gui/AGENTS.md` (app tasks), through its last line, § README, changelog and boundary first.
- `~/Documents/ai/AGENTS.md` and `~/wigley-agents/WigleyRepos.md` § Commit and push (ai task).
- `docs/features/managers/design.md` § Worker rules and messages and § The pinned standing instructions, as written
  ahead.

## Design Overview

```
decision ledgers ──decision show (4 node-keyed reads)──► managers main
   ├─ process reads ──► manager row instructions: Standing instructions (<node>) blocks   [start]
   │                    chat changed-pins note re-sends a changed one                     [compaction/resume]
   ├─ other reads ────► decisions-pinned event: Decisions in force (<node>) blocks        [compaction/restart]
   └─ both ───────────► worker row instructions: head+cards+rules · research · rules ·
                        Decisions in force (<node>) × node                                [start]
                        chat changed-pins note re-sends only changed blocks               [compaction/resume]
                        link-changed note: same blocks joined, whole (unchanged)          [rule change]
agent-docs-tiers.py ──decision show──► Generated/decisions-shared.md, decisions-<domain>.md
```

Decisions (form answers, 2026-12-21):

- The mirror is one set: shared file, then one file per domain, process rules and other decisions in two sections
  (form 2). The layout does not affect the app: the app never reads the mirror.
- After a compaction, re-send only what the system prompt lacks, to managers and workers (form 1, Q3).
- Rule-change notes stay whole in this run (form 1, Q2; manager's relay).

Settled without asking:

- Worker blocks per node, matching the mirror's shared/own split; each record shows once across a worker's note.
- The standing reads gain `--qualified`, so every pinned id names one record (`managers/D54`). Every running manager
  gets one `standing-changed` note at the deploy, once.
- The worker note's rules stay one block (every node's `Rules from` / `Brief from` joined): rules change rarely.

## File Structure

App, modified: `src/plugins/managers/main/{standing-instructions,decision-pins,worker-decisions,worker-note,link-notes,start}.ts`
and their `.test.ts` files; `CHANGELOG.md`. No new app file.
ai, modified: `wigley-agents/tools/decision/decision`, `wigley-agents/tools/decision/tests/test_decision.py`.
Outside git: `~/Documents/agent-docs-tiers.py`.

Shared names:

- `BEYOND_STANDING` and `PASSED_DOWN_BEYOND_STANDING: DomainBlockSource` in `decision-pins.ts` (02 produces, 03 consumes).
- `WorkerPacket.decisions: readonly string[]` in `worker-note.ts`, one block per node (03).

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 02 → 03 → 05 → 06

### Wave 1
- [ ] [decision show --not-kind](01-decision-not-kind.md)
- [ ] [Node-keyed decision reads and the manager pin](02-node-decision-reads.md)

### Wave 2
- [ ] [Worker note per-node blocks](03-worker-note-blocks.md) — after 02
- [ ] [Mirror script one set](04-mirror-one-set.md) — after 01

### Wave 3
- [ ] [Doc re-read](05-doc-re-read.md) — after 01, 02, 03, 04
- [ ] [Final verification](06-final-verification.md)

## Run log

## Hand-off

Cold read (one watch reader, all tasks): 1 gap, closed.

- Task 01 Done when ran `pytest`, which is not installed; `test_decision.py` is a unittest file. Fixed: `python3 -m unittest discover -s wigley-agents/tools/decision/tests`.

Tasks 02–06 clean: before-states hold at the named commits, chat row instructions take a block list, and `pinsChangedNote` compares whole blocks as task 03 assumes.
