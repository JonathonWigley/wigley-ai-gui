# 11 — Final verification

Status: not started
Type: Task
Rung: standard · live checks with named commands and no code, as the forms self-test in `.agents/skills/drive/SKILL.md` already runs
Wave: 5 · Depends on: 10 (runs last, after the test gate)
Plan: [plan.md](plan.md)

Live checks, run by `wigley:make` in its live session after the test gate (risk tier: local tools, user-only):

1. **Forms self-test** — `npm run selftest` in the app worktree (`.agents/skills/drive/SKILL.md` for the drive and
   self-test rules). Expected: passes with the notice steps gone; the forms page shows questions, findings and memory
   reviews only.
2. **ask_round refuses notices, and a manager settle is silent** — the drive documents no `ask_round` / `pass_round`
   call, so these run as the unit tests that pin them:
   `npm test -- src/plugins/forms/main/round.test.ts src/plugins/forms/main/start.test.ts src/plugins/forms/main/mcp-wording.test.ts`.
   Expected: the unknown-field refusal of `notices` (02), `passRound_Settle_LeavesItOutAndReturnsTheSettledAnswer`
   (02: the form holds no settled item, the answer carries `settled_by: 'reviewer'` and no `override`), and the golden
   schema with no `notices` field all pass.
3. **Factory tab** — open the Factory tab through the drive on the ai worktree's ledgers. Then copy the ai worktree's
   `wigley-agents/factories/` folder to the scratchpad, hand-edit one candidate line in one ledger to `tier: "notice"`,
   and run `python3 <ai worktree>/wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py report --root <the copy>`.
   Expected: the tab shows no notice list, no Revert / Leave applied and no `notices` count; the report exits 0 and the
   edited candidate reads as `auto`.
4. **Retro and factory scripts on real rounds** — over `~/.agents/wigley-forms/rounds/` (old files still hold `notices`),
   with `<since>` 7 days before the run:
   - `python3 <ai worktree>/wigley-ai-marketplace/plugins/wigley/scripts/factory/tracks.py signals --track attention --since <since>`
   - `python3 <ai worktree>/wigley-ai-marketplace/plugins/wigley/scripts/factory/tracks.py signals --track format --since <since>`
   - `python3 <ai worktree>/wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py report --root <ai worktree>/wigley-agents/factories`
   Expected: each exits 0; no row names `decided_overruled`, and the report holds no `queue`, `notice_reason` or
   `notices` key. `answers.round_lines` over old files is pinned by 07's `test_saved_notices_give_no_line`.

Not checked: the forms page's look after the notice pane is gone is the user's eye.

## Premises

## Proof
