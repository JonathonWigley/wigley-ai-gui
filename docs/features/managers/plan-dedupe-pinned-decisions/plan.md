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
- [x] [decision show --not-kind](01-decision-not-kind.md)
- [x] [Node-keyed decision reads and the manager pin](02-node-decision-reads.md)

### Wave 2
- [x] [Worker note per-node blocks](03-worker-note-blocks.md) — after 02
- [x] [Mirror script one set](04-mirror-one-set.md) — after 01

### Wave 3
- [x] [Doc re-read](05-doc-re-read.md) — after 01, 02, 03, 04
- [x] [Final verification](06-final-verification.md)

## Run log

Review base: a71cb64d6
### Groups
- 01 · standard · 8d00e2e63 · diff read; decision unittest suite OK · concerns: README line 88 planned mark now stale (task 05)
- 02 · hard · dd7255c81 · diff read; wave typecheck passed · concerns: new stores request rulesCheck before 03 reads them (harmless)
- 04 · standard · none (outside git) · diff read; script ran clean; 320 qualified ids across 9 domains each in exactly one decisions-*.md, 0 missing, 0 duplicates · concerns: DECISION constant points at the ai worktree until 01 lands on main (drop at close)
- 03 · hard (resumed once after an outside-Files ticket) · 52eb60a5c · diff read; wave typecheck passed · concerns: unscripted decision reads in start.test fixtures may log failed runs; cross-plugin import of pinsChangedNote in a test
- 05 · standard · 4c879c156 (app), 726038a25 (ai) · diff read: manager.md, design.md, AGENTS.md map and decision README match dd7255c81/52eb60a5c; stale-mention search clean · concerns: AGENTS.md was outside Files: its managers map still named DECISIONS_IN_FORCE and createWorkerDecisions; a learning/ candidate describes the old manager step 1, left out of scope
- 06 · main agent · none · pin bytes per domain re-measured (software-factory-work 30.3 KB to 0.6 KB after compaction, 57.2 KB to 1.9 KB start run; hermes 36.0 to 7.6, start 74.0 to 20.3; auri-engine 30.6 to 9.5, start 71.1 to 31.1); 04 GIVEN re-run after 05: 320 ids, 0 missing, 0 duplicates; installed-build check not run (needs install) · concerns: none
### Contract changes
- WorkerPackets.domainsOf → nodesOf(cards): RowNode[]; createWorkerPackets deps decisions → nodesOf/standingOf/beyondOf; WorkerDecisions/createWorkerDecisions/WORKER_DECISIONS removed · why: note composes from 02's stores · consumers: 03 · group 03
### Rulings
- Review base for the ai repo is 400f9301b (the Review base line holds the app's) — the plan spans two repos — reviews diff each repo from its own base · main agent
- no separate show test: two kind-filter rows cover design-prints/process-dropped — table already owns the filter rule · group 01 · group 01
- data.domains = owned nodes of nodesOf(rowId), root first · group 02 · group 02
- not-read line names --not-kind process; design.md says only run decision show <node> — 05 aligns the doc · group 02 · group 02
- child file lists ancestors below the root only; root's passed-down records are the shared file · group 04 · group 04
- start.test.ts joins group 03's Files: it pins the worker note string, the removed WORKER_DECISIONS read and 02's pre-change args; 03 updates all three — the plan missed the test file — cost if wrong: none, a test file · main agent
- Not read = !isRead || isProgramMissing on either read (old readOf rule) · group 03 · group 03
- standing and passedDown changes also request the rules check, so a changed process record reaches running workers · group 03 · group 03
- 05 takes app AGENTS.md: the stale-mention search found the managers map line naming the removed reads · group 05
- review finding 1 settled by the run: the not-read and lead hints name the exact read (--own, --passed-down for an unowned node) in place of the task docs pinned wording; agent-facing text, no user decision behind it
### Review depth
- 01 · depth Standard · reported concern · cites: shown = [record for record in shown if record.decide["kind"] != args.not_kind]
- 02 · depth Full · shared contract · cites: nodesOf(rowId: string): readonly RowNode[];
- 03 · depth Full · shared contract · cites: a.decisions.every((block, index) => block === b.decisions[index])
- 05 · depth Full · design signal: docs written ahead (code call)
- no escalation: 0 critical, 0 important across groups (minor only: 02, 03, 05 one each)
### Review rounds
- review 1 · pinned 4126d20b9 (ai 726038a25) · NEEDS FIXES · 3 minor (2 determined, 1 coverage flag dismissed: plan files were the plan-and-design lane s) · report .scratch-dedupe-pins/review-4126d20b9.md
- fix 1 · 7f347af75 · Low: hint strings in one module each, owning tests updated (decision-pins, worker-decisions, start.test full pin body) · no re-review
- close pass · 0c33c0b41 · 5
### Test gate
- app at ea6cdff2c: npm run typecheck, npm test (1056 files, 26023 tests), npm run lint all exit 0; ai at 726038a25: decision unittest 93 OK. Lint first failed on a managers→chat layer import in worker-note.test.ts, fixed in ea6cdff2c
- final, app at 0c33c0b41: npm run typecheck, npm test, npm run lint all exit 0; ai at 726038a25 decision unittest 93 OK (no ai change since)

## Hand-off

Cold read (one watch reader, all tasks): 1 gap, closed.

- Task 01 Done when ran `pytest`, which is not installed; `test_decision.py` is a unittest file. Fixed: `python3 -m unittest discover -s wigley-agents/tools/decision/tests`.

Tasks 02–06 clean: before-states hold at the named commits, chat row instructions take a block list, and `pinsChangedNote` compares whole blocks as task 03 assumes.
