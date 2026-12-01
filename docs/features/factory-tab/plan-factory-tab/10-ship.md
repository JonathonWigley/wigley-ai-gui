# 10 — Merge, push, update the plugin and install the app

Status: done
Type: Task
Rung: standard · follows `~/wigley-agents/WigleyRepos.md` § Commit and push and the app's `install` skill step for step
Wave: 6 · Depends on: 13 (the doc re-read must land before the push, or a doc fix needs a second version bump)
Plan: [plan.md](plan.md)

Files (ai): none edited; ships the `factory-tab` branch of `/Users/jonathonwigley/Documents/.worktrees/ai-factory-tab`
Files (app): none edited; ships the `factory-tab` branch of `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-factory-tab`
Consumes:  every earlier group's commits
Produces:  both branches on `main` and pushed; the `wigley` plugin updated in both Claude Code
           profiles; the app installed from `main`
Decisions: the standing approval in `WigleyRepos.md` § Commit and push covers the merges and pushes
           of both repos (no force push) · the install quits and relaunches the user's app, so it waits on the
           user's approval: the backfill (11) and the live check (12) need the tab in the app the user runs
Done when: both `main`s on origin hold the branches; `claude plugin list` shows the new wigley
           version in both profiles; the install printed `Installed main (<commit>)` and `codesign`
           names `certificate leaf`
Commit:    none of its own; `wigley-push` commits the app's changelog release

## Steps

1. **ai first**, since the app's tab binds to the plugin's `auri.json`:
   `wigley-push /Users/jonathonwigley/Documents/.worktrees/ai-factory-tab`. It rebases onto `main`,
   fast-forwards, removes the worktree, pushes and updates the plugin. Any local `main` commits not yet
   on origin (retro and watch runs) travel with this push. Exit 3 means
   `main` is busy: run it again. Any other refusal stops the task: report what it names.
2. **App next:** `wigley-push /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-factory-tab`.
   It writes the changelog release and runs the secrets scan. The plan folder lives in this
   worktree: once it is removed, the plan sits at
   `/Users/jonathonwigley/Documents/wigley-ai-gui/docs/features/factory-tab/plan-factory-tab/`.
   Report that path with `set_workflow_plan` and work from it for 11 and 12.
3. **Install:** ask the user in a form, recommending yes: install the app from `main` now (it quits and relaunches;
   sessions survive), with the yes choice tagged `approves` "install wigley-ai-gui from `main`, quitting and
   relaunching the app". A no stops the plan here, with 11 and 12 left for the user's next run. On yes, follow
   `/Users/jonathonwigley/Documents/wigley-ai-gui/.agents/skills/install/SKILL.md` § Steps from
   `/Users/jonathonwigley/Documents/wigley-ai-gui`. Sessions survive the relaunch.
4. Confirm the app picked up the plugin's `factory` section: run the command `factory.refresh`
   through the `auri` server's `run_command`, then `read_state` the `factory.state` slot. `status`
   reads `ready`. `unbound` means the plugin update did not reach the app: restart sessions with
   `/clear` and check `claude plugin list`. Do not run `factory.open` here or in 11: showing the mode clears
   `unseen`, which 12's check 14 reads.

## Proof

Commit 5e61d465 · proof: ai main 212b2a761 and app main 5e61d465 pushed; wigley 3.8.0 in both profiles and Codex; the user installed the app (1.21.0, which holds 5e61d465); factory.refresh then factory.state status ready, 10 tasks, unseen 8 · concerns: both pushes met merge conflicts with main (hill-climb card shape; Labels mode), resolved by workers keeping both sides; main's card shape won and the untested line moved into its Performance section
