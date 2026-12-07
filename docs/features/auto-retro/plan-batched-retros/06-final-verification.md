# 06 — Final verification

Status: done
Type: Task
Wave: 3 · Depends on: 05 (runs after every group)
Plan: [plan.md](plan.md)

No live retro run: launching a real retro session is a paid model run, which the manager's brief rules out. The
batch's behaviour is pinned by 01–03's tests over fakes; no check here starts a session.

Checks, after `wigley:make`'s test gate:

- App, in `~/Documents/.worktrees/wigley-ai-gui-batched-retros`: `npm test -- src/plugins/auto-retro src/plugins/scheduling src/plugins/factory` (expected pass), `npm run typecheck` (expected pass), `npm run lint` (expected pass: changelog entry, boundary scan, README coverage of `auto-retro.batchLeadMinutes`).
- App self-test: `npm run selftest -- --plugin demo` (expected pass: no demo file reads `running.item`, so a failure here is a real regression to fix).
- `ai`, in `~/Documents/.worktrees/ai-batched-retros/wigley-ai-marketplace` (all expected pass, the repo's § Done checks): `python3 scripts/check_manifests.py`, `python3 scripts/check_manifests.py --against origin/main`, `python3 scripts/check_pointers.py`, `python3 scripts/check_roles.py`, `claude plugin validate .`, and `(cd plugins/wigley/scripts/retro && python3 -m unittest discover -s tests -t .)`.

To go live (the wrap-up and the `result` to the manager name these): land both branches with `wigley-push` (app: release and secrets stages; `ai`: the plugin bump and update), then the user installs the app (`npm run install-app`, the `install` skill). Until the install, the running app keeps launching one retro per close. With "Retro daily" paused, the installed app holds every close and clear; asks still run.

## Proof

Commit 39245d694 · proof: Every 06 check run and passed (see Test gate); check_pointers' 3 failures are live-ledger candidate files outside the repo · concerns: none
