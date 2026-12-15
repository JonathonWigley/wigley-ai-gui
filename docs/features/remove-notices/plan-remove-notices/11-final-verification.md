# 11 — Final verification

Status: not started
Type: Task
Wave: 3 · Depends on: 10 (runs last, after the test gate)
Plan: [plan.md](plan.md)

Live checks, run by `wigley:make` in its live session after the test gate (risk tier: local tools, user-only):

1. **Forms self-test** — `npm run selftest` in the app worktree (`.agents/skills/drive/SKILL.md` for the drive and
   self-test rules). Expected: passes with the notice steps gone; the forms page shows questions, findings and memory
   reviews only.
2. **ask_round refuses notices** — through the drive, send an `ask_round` carrying a `notices` array. Expected: the
   schema refuses it naming the unknown field. Expected, since 02's golden-file test pins the schema.
3. **Manager settle** — through the drive, a held form whose item the reviewer settles with `pass_round`. Expected:
   the user's form shows no Decided notice for it; the worker's result has the entry with `settled_by: "reviewer"` and
   no `override`. Low-confidence: the review path spans the managers and forms plugins.
4. **Factory tab** — open the Factory tab against the ai clone's ledgers (some lines still `tier: "notice"`).
   Expected: no notice list, no Revert / Leave applied, no `notices` count; old lines read as `auto` without error.
5. **Retro and factory scripts on real rounds** — run the retro picks/answers report and the factory report once over
   the last 7 days of saved rounds in `~/.agents/wigley-forms/rounds/` (old files still hold `notices`). Expected: both
   run without error and print no notice lines.

Not checked: the forms page's look after the notice pane is gone is the user's eye.

## Premises

## Proof
</content>
</invoke>
