# 04 — Mirror script one set

Status: done
Type: Task
Rung: standard · default
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:     modify `~/Documents/agent-docs-tiers.py` (outside git: no commit; the doc re-read lists it)
Trees:     none (the file is outside every repo)
Consumes:  `decision show --not-kind process` ← 01 (the ai worktree's `wigley-agents/tools/decision/decision` until 01 is on `main`; call it by path through a `DECISION` constant only if the PATH `decision` lacks the flag, and drop the constant once 01 lands)
Produces:  Generated files `decisions-shared.md` and `decisions-<domain>.md` per domain; the `decisions-in-force-<d>` and `standing-instructions-<d>` slugs are gone
Decisions:
- In `snapshots()`, replace the two per-domain slugs with one set. The root is the domain whose parent is `-` in
  `decision domains` (today `managers`); each domain's chain comes from the same output's parent column.
  - `decisions-shared`: the root's `--own --passed-down` records.
  - `decisions-<root>`: the root's `--own` records minus the shared ones (compare by line).
  - `decisions-<d>` for every other domain: its `--own` records.
- Every file holds two sections, `## Process rules` (`--kind process --brief --qualified`) and `## Other decisions`
  (`--not-kind process --brief --qualified`), each with `_None._` when empty; a file whose two sections are both
  empty is still written, so every domain has a file.
- Each file's source line (the `> Generated … Source:` header the writer adds) names the `decision show` runs, and a
  first body line `Also in force here: decisions-shared.md[, the passed-down records of decisions-<ancestor>.md, …]`,
  root's chain first; the shared and root files say `Pinned on every domain's sessions.` and `Root domain only.`.
- `research-index-<d>` stays as it is.
GIVEN today's ledgers WHEN the script runs THEN `Generated/` holds `decisions-shared.md` and nine `decisions-<d>.md`,
no `decisions-in-force-*` or `standing-instructions-*`, and every record id printed by any `decision show <d> --brief
--qualified` appears in exactly one of them
Tests:     none in a suite (the script has none); the GIVEN above is the check, run as a one-off Python count over
           the Generated files
Done when: the script runs clean (`python3 ~/Documents/agent-docs-tiers.py`) and the GIVEN holds
Commit:    none (outside git)

## Proof

Commit none (outside git) · proof: diff read; script ran clean; 320 qualified ids across 9 domains each in exactly one decisions-*.md, 0 missing, 0 duplicates · concerns: DECISION constant points at the ai worktree until 01 lands on main (drop at close)
