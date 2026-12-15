# 06 — Final verification

Status: not started
Type: Task
Wave: 4 · Depends on: 05 (runs after every group)
Plan: [plan.md](plan.md)

Checks, each run as its own plain command in the worktree:

- `npm run typecheck`
- `npm run lint` (changelog and boundary included)
- `npm test`

No live run: the change is main-process logic with no view, key or look, and every behaviour is pinned by the unit
tests of 01–04 (risk tier: logic proven by tests). Dropped: a self-test of the managers plugin, since its script
covers tagging, attaching and the plan hold, none of which this change touches.

Not checked: a real unreadable ledger against the installed app, which needs an `intake` whose show version the
app does not read.
