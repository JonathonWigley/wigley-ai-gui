# 04 — Retro skill: batched digests and the narrow lock

Status: done
Type: Batch
Rung: deep · moves the ledger lock's acquire across the skill's steps (lifecycle and concurrency between runs) and adds a script command the skill relies on
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/digest.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_digest.py`
- modify `wigley-ai-marketplace/plugins/wigley/skills/retro/SKILL.md`
Consumes:  none (the tree's `batches(sized, limit)` and `BATCH_CHARS` in `digest.py`)
Produces:  `digest.py batches [--batch-chars N] <digest path>...` — prints JSON `{"batches": [[<path>, ...], ...]}`, the paths grouped in the given order by `batches()` over each file's character count (`len(text)` of the file read as UTF-8), default limit `BATCH_CHARS`; paths are `nargs='+'` (none is argparse's exit 2); a missing or non-UTF-8 path exits 1 naming it on stderr; output is `json.dumps(..., indent=2)` as `backfill` prints

Work in the `ai` worktree `~/Documents/.worktrees/ai-batched-retros`; edit the skill per `wigley:writing-for-agents` (load it), and keep each step's existing wording where it still holds.

Decisions:
- `SKILL.md` step 1 **Lock**: the daily run and a backfill take the lock here, as today. An `auto` run takes it later, at its first ledger write: the opening of step 4, or of step 5 when step 2 skips there because every id is `short` or skipped (common for a batch of short closes). Its steps 2 and 3 write nothing in the ledger. Say why in one clause: an `auto` run's analysis takes minutes, and holding the lock through it blocked other sessions' ledger writes. The `auto` acquire is the `lock acquire` call with its wait-and-retry, word for word as step 1 has it, followed at once by `ledger.py index --root ~/wigley-agents/learning`, so step 4's `## Held` check and routing read the ledger as it stands under the lock, not as step 3 saw it. Step 4 routes each finding by the current candidate files, not the analyst's slug; the existing "add under a new slug that neither candidates/ nor archive/ holds" line covers a slug added meanwhile. The release lines (step 7 and "when the run stops early") stay; a run that stops before its acquire has no lock to release.
- Step 2, `auto` bullet: replace "Every digest of one `auto` run is one batch." with: the run's digest paths go through `digest.py batches <path>...`, and each batch it lists is one analyst's batch in step 3.
- Step 3 **Analyze**, for an `auto` run: it does not run `ledger.py index`; it reads `~/wigley-agents/learning/INDEX.md` as committed, which the last run's step 5 regenerated and step 6 committed. A no-argument run and a backfill keep the `index` call (they hold the lock already).
- Step 4 notes that an `add` for a session key the ledger already holds prints `already` and writes nothing, so two runs that analyzed one stretch record it once.
- The `description` frontmatter, the intro sentence ("An `auto` run analyzes each session soon after the user closes it") and § Modes's `auto` row, its "Who starts it" cell included, say the app sends one `auto` run per profile with every session it queued, an hour before the daily run, and an asked retro alone at once.
- No version bump here: 05 changes `SKILL.md` again, and the bump rides in the series' last commit that changes the plugin, which is 05's `ai` commit.

GIVEN three digest files of 300k, 200k and 50k characters WHEN `digest.py batches --batch-chars 400000 a b c` THEN `{"batches": [["a"], ["b", "c"]]}`
GIVEN one digest of 500k characters WHEN `digest.py batches a` THEN `{"batches": [["a"]]}` (a digest over the limit goes alone)
GIVEN two digests of 200k characters each WHEN `digest.py batches --batch-chars 400000 a b` THEN `{"batches": [["a", "b"]]}` (a batch at exactly the limit holds)
GIVEN a missing path WHEN `digest.py batches missing.md` THEN exit 1 and stderr names `missing.md`

Tests:     `test_digest.py` — one `DigestTests` method looping the rows above with `subTest`, files written under `self.base`, output caught with `redirect_stdout`/`redirect_stderr` as the backfill CLI tests do, comparing `json.loads` of stdout, not its text; run with `(cd wigley-ai-marketplace/plugins/wigley/scripts/retro && python3 -m unittest tests.test_digest)` (unittest, the repo's route; pytest is third-party and not run)
Done when: the test passes; `python3 wigley-ai-marketplace/scripts/check_pointers.py` passes
Commit:    one commit for the group, in the `ai` worktree

## Proof

Commit fbb0a5262 (ai) · proof: diff read: batches command as planned, SKILL.md steps 1-5 per Decisions; py_compile passes; unittest runs at the test gate · concerns: step 3's INDEX.md 'as committed' is the working tree, which a daily run may regenerate mid-analysis (step 4 re-indexes under the lock); no row proves the default limit is BATCH_CHARS
