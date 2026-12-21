# 06 — Brief merges into the domains' worker rules, and the agent docs that name the brief

Status: not started
Type: Batch
Rung: hard · authors a merged rule text that goes to the user on a change card
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai): modify `wigley-agents/domains/managers/worker-rules.md` · remove `wigley-agents/domains/managers/worker-brief.md` · modify `wigley-agents/domains/hermes/worker-rules.md` · remove `wigley-agents/domains/hermes/worker-brief.md` · modify `wigley-agents/domains/hermes/README.md` · modify `wigley-agents/domains/README.md` · modify `wigley-agents/domains/managers/README.md` · modify `wigley-agents/tools/handoff/handoff` · modify `wigley-agents/tools/handoff/README.md` · test `wigley-agents/tools/handoff/tests/test_handoff.py`
Trees:     ai@main
Consumes:  none
Produces:  one home for every rule a worker of a manager gets: the app's `worker-of-manager.md` plus the domain worker rules
Decisions: merge, then delete the separate page (form 1, item 1); the Hermes domain's brief follows the same rule, since the manager rules already name a domain's worker rules as the home of its standing brief parts (`manager.md` § The worker brief, `manager-handoff` SKILL) and `handoff` stops listing any `worker-brief.md` · edit in place, merging rather than adding beside (managers/D81) · the merged wording reaches the user on a change card before it is committed (managers/D98)

Steps:

1. Read `worker-brief.md`, `worker-rules.md` and the app's `agent-plugin/rules/worker-of-manager.md` whole. For each
   brief line, find the line in the two pinned texts that already says it. A line already said is dropped; a line said
   differently is merged into the existing line in `worker-rules.md` (or noted as a clash); a line said nowhere is
   added to `worker-rules.md` under the section it belongs to. The brief's "Decisions in force" bullet changes to say
   the app pins them; its "Start with the spec", "Research before any question", "Recommendations", "Looks",
   "Peers", "Reporting", "Installs", "Wigley repos", "Shell", "Subagents" and "Scope" bullets each go through the same
   test.

   Run the same test on `domains/hermes/worker-brief.md` against `domains/hermes/worker-rules.md`. Its § Every brief
   carries bullets go to `worker-rules.md` (its decisions bullet becomes "the app pins them"). Its § The threads
   worker and § Gates for workflow-iteration runs hold what the manager tells one worker or one kind of run, not every
   worker, so they move to `domains/hermes/README.md` under a section the manager pastes from; the card names that
   move.
2. Draft both merged `worker-rules.md` files, the Hermes README section, and the line-by-line mapping (brief line → dropped as said in X / merged into Y
   / added under Z), worded by `wigley:writing-for-agents` (managers/D50).
3. Send the draft to the run's manager as a change card in the Software Factory format (the wigley `factory` skill's
   `card.md`, § Card and § Proof): the change, its wording, and the mapping as proof. A clash between a brief line and
   a pinned line goes on the card as its own question. Both domains go on the one card. Wait for the user's approval
   through the manager before step 4; tasks 01 to 04 do not wait on it, and tasks 05 and 07 do (they describe the
   merged text).
4. On approval: write both `worker-rules.md` files and the Hermes README section as approved, run `decision worker-rules managers --set
   ~/wigley-agents/domains/managers/worker-rules.md` (and the same for `hermes`) if the tool does not read the file in
   place (check `decision worker-rules --help` and `tools/decision/README.md`), and delete both `worker-brief.md` files.
5. `domains/README.md` (line ~90) and `domains/managers/README.md` (line ~61): drop the `worker-brief.md` entries;
   say a domain's standing worker brief is its worker rules.
6. `tools/handoff/handoff`: `WORKER_FILES` drops `"worker-brief.md"`; its README's Worker brief row names only
   `worker-rules.md`; `test_handoff.py`'s cases that build a `worker-brief.md` drop it.

GIVEN a domain chain whose folders hold only `worker-rules.md` WHEN `handoff` lists the worker brief section THEN it names each `worker-rules.md` path and no `worker-brief.md`
Tests:     `test_handoff.py` — the worker brief case's expected paths updated
Done when: `python3 -m unittest discover -s ~/Documents/ai/wigley-agents/tools/handoff/tests` passes; `grep -rn "worker-brief" ~/Documents/ai/wigley-agents/domains ~/Documents/ai/wigley-agents/tools` prints nothing; commit in the `ai` worktree by `WigleyRepos.md` § Commit and push
Commit:    steps 4 to 6 as one commit, only once the card is approved: until then `handoff` and the READMEs keep naming
           the brief files, which still hold the only copy of the unmerged lines
