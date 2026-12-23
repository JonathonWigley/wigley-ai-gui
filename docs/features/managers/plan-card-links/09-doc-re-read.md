# 09 — Doc re-read

Status: done
Type: Task
Rung: standard · default
Wave: 6 · Depends on: 01, 02, 03, 04, 05, 06, 07, 08 (it checks the docs against their finished code)
Plan: [plan.md](plan.md)

Files:     modify `docs/features/managers/design.md` · `src/plugins/managers/manifest.ts` · `CHANGELOG.md`
Consumes:  the finished code ← 01–08

Decisions:
- Check each line `fd68a21e4` added about this plan's parts against the code, fix what is stale, and drop every "planned in
  `plan-card-links`, not built yet" mark. The marks of `plan-card-settle` stay.
- `CHANGELOG.md` `## Unreleased`, one line each, what changes for the user:
  - an install card closes itself once the app is at or above its version
  - a card stays with its work when a plan moves to its build session, when a build is started by typing, and when a closed
    session is resumed
  - a card whose session closes says where the work stopped
  - a worker's note holds its cards' goals and what makes each done
- No version heading and no version bump by hand: the landing route makes both. The change is a MINOR.

Done when: `grep -rn "plan-card-links" docs/features/managers/design.md src` prints nothing; `npm run lint` exits 0
Commit:    one commit

## Proof

Commit 5c9681ad6 · proof: diff read; typecheck, lint and the whole suite pass (26,656) · concerns: none
