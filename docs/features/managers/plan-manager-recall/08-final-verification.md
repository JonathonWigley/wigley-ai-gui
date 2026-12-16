# 08 — Final verification

Status: not started
Type: Task
Wave: 5 · Depends on: 07 (verifies the finished run)
Plan: [plan.md](plan.md)

Risk tier: the four mechanisms change what a manager agent reads and when; none draws UI. Each rule is pinned by a
unit test, so the live checks are few.

Checks, run by `wigley:make` after its test gate:

1. `decision search managers form notes answer --brief --limit 3` on the real ledgers prints up to 3 lines. At plan
   time the first was `[forms.answer-in-form]`; a different first line after ledger edits is recorded, not a
   failure. Expected.
2. `npm run selftest -- --plugin managers` passes (the plugin's script touches the agent guard's foreground move and
   the presenter route). Expected.
3. Drive run (`.agents/skills/drive/SKILL.md`) with a fake manager and worker: a worker form held for the manager
   reaches it with a `Decisions:` block when the fixture's `decision` stub returns a hit. Low-confidence: the drive
   fixtures may not stub `decision`; if none can, record it under Not checked.
4. Not checked by the agent (record in the result's Checks line): a real Claude Code compaction of a running manager
   delivering `decisions-pinned` mid-turn, and the nudge text reaching a real manager's context.

Dropped: hand-off cut order, stale-card filters and lookup counting are pinned by tests 03, 06 and 05.

## Proof
