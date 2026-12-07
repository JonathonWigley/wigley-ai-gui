# 06 — Final verification

Status: not started
Type: Task
Wave: 3 · Depends on: 05 (runs after every group)
Plan: [plan.md](plan.md)

No live retro run: launching a real retro session is a paid model run, which the manager's brief rules out. The
batch's behaviour is pinned by 01–03's tests over fakes; no check here starts a session.

Checks, after `wigley:make`'s test gate:

- App, in `~/Documents/.worktrees/wigley-ai-gui-batched-retros`: `npm test -- src/plugins/auto-retro src/plugins/scheduling src/plugins/factory` (expected pass), `npm run typecheck` (expected pass), `npm run lint` (expected pass: changelog entry, boundary scan, README coverage of `auto-retro.batchLeadMinutes`).
- App self-test: `npm run selftest -- --plugin demo` (expected pass; low-confidence: the demo walks auto-retro's step, whose sample queue shape `page/demo-steps.ts` and `main/demo-steps.ts` may build with `running.item` — fix in place if it fails).
- `ai`, in `~/Documents/.worktrees/ai-batched-retros`: `python3 -m pytest wigley-ai-marketplace/plugins/wigley/scripts/retro/tests` (expected pass) and `python3 wigley-ai-marketplace/scripts/check_manifests.py` (expected pass).

To go live (the wrap-up and the `result` to the manager name these): land both branches with `wigley-push` (app: release and secrets stages; `ai`: the plugin bump and update), then the user installs the app (`npm run install-app`, the `install` skill). Until the install, the running app keeps launching one retro per close. With "Retro daily" paused, the installed app holds every close and clear; asks still run.

## Proof
