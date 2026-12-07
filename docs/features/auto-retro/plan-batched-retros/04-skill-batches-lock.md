# 04 — Retro skill: batched digests and the narrow lock

Status: not started
Type: Batch
Rung: hard · changes the retro skill's step order and adds a script command the skill relies on
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/digest.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_digest.py`
- modify `wigley-ai-marketplace/plugins/wigley/skills/retro/SKILL.md`
- modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json`
- modify `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json`
Consumes:  none (the tree's `batches(sized, limit)` and `BATCH_CHARS` in `digest.py`)
Produces:  `digest.py batches [--batch-chars N] <digest path>...` — prints JSON `{"batches": [[<path>, ...], ...]}`, the paths grouped in the given order by `batches()` over each file's character count (`len(text)` of the file read as UTF-8), default limit `BATCH_CHARS`; a missing path exits 1 naming it on stderr

Work in the `ai` worktree `~/Documents/.worktrees/ai-batched-retros`; edit the skill per `wigley:writing-for-agents` (load it), and keep each step's existing wording where it still holds.

Decisions:
- `SKILL.md` step 1 **Lock**: the daily run and a backfill take the lock here, as today. An `auto` run takes it later, at the start of step 4, after its digests and analysts: its steps 2 and 3 write nothing in the ledger. Say why in one clause: an `auto` run's analysis takes minutes, and holding the lock through it blocked other sessions' ledger writes. Step 4's opening line for an `auto` run is the `lock acquire` call with its wait-and-retry, word for word as step 1 has it. The release lines (step 7 and "when the run stops early") stay; a run that stops before step 4 has no lock to release.
- Step 2, `auto` bullet: replace "Every digest of one `auto` run is one batch." with: the run's digest paths go through `digest.py batches <path>...`, and each batch it lists is one analyst's batch in step 3.
- Step 3 **Analyze**, for an `auto` run: it does not run `ledger.py index`; it reads `~/wigley-agents/learning/INDEX.md` as committed, which the last run's step 5 regenerated and step 6 committed. A no-argument run and a backfill keep the `index` call (they hold the lock already).
- Step 4 notes that an `add` for a session key the ledger already holds prints `already` and writes nothing, so two runs that analyzed one stretch record it once.
- The `description` frontmatter and § Modes's `auto` row say the app sends one `auto` run per profile with every session it batched, before the daily run, and an asked retro alone at once.
- Version: MINOR bump in both manifests, read from `origin/main` after a fetch, in the group's last commit (`wigley-ai-marketplace/AGENTS.md` § Changing a plugin).

GIVEN three digest files of 300k, 200k and 50k characters WHEN `digest.py batches --batch-chars 400000 a b c` THEN `{"batches": [["a"], ["b", "c"]]}`
GIVEN one digest of 500k characters WHEN `digest.py batches a` THEN `{"batches": [["a"]]}` (a digest over the limit goes alone)
GIVEN a missing path WHEN `digest.py batches missing.md` THEN exit 1 and stderr names `missing.md`

Tests:     `test_digest.py` — one table test for the `batches` command through `main([...])` with the rows above, files written to a temp folder, following the file's existing CLI tests; run with `python3 -m pytest wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_digest.py` from the worktree's root (check the file's header for how its other tests run and match it)
Done when: the test passes; `python3 wigley-ai-marketplace/scripts/check_manifests.py` passes
Commit:    one commit for the group, in the `ai` worktree

## Proof
