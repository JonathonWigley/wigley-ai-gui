# 08 — Doc re-read

Status: not started
Type: Task
Rung: standard · default
Wave: 6 · Depends on: 01, 02, 03, 04, 05, 06, 07 (it checks the docs against their finished code)
Plan: [plan.md](plan.md)

Files:     modify `docs/features/managers/design.md` · `src/plugins/managers/manifest.ts` · `CHANGELOG.md`
Consumes:  the finished code ← 01–07

Decisions:
- Check § Settles and the closing result line by line against the code, fix what is stale, and drop its "Planned in" paragraph.
- `docs/features/managers/design.md`'s closing-result bullets from `stop-gate-followups` (when a result is pushed, what is logged) say they
  hold for a result with all eight labels.
- `CHANGELOG.md` `## Unreleased`: a card closes when its own lines are met; one thing you owe shows once however many cards wait on it.
- No version heading and no bump by hand: the landing route makes both. The change is a MINOR.

Done when: `grep -rn "plan-card-settle" docs/features/managers/design.md src` prints nothing; `npm run lint` exits 0
Commit:    one commit

## Proof
