# 14 — Final verification

Status: not started
Type: Task
Wave: 6 · Depends on: 13 (it runs last, after the test gate)
Plan: [plan.md](plan.md)

Files: none
Consumes:  the whole branch, both repos
Produces:  live evidence for each check below, in the Run log

Live checks run through the app's drive tooling (`.agents/skills/drive/SKILL.md`), offscreen, with a `managers.seed`
manager (`managers seed boss`, profile `work`) and a worker it starts. A demo step's managers and workers never move a
card (09), so no check uses them. The user's own app is never installed or restarted by this task.

Setup, before check 1:
1. Make a scratch git clone with a bare remote under the session scratchpad. It is the domain ledger root, never the
   user's `~/wigley-agents/domains`. Create two domains in it with the ai worktree's `decision` tool (its folder first
   on `PATH`, `DECISION_DOMAINS_ROOT` set to the scratch clone): one whose charter names the manager title
   `managers seed boss`, so the manager is not domain-pending and capture finds its ledger, and a second for check 5's
   relay (review #47).
2. Start the drive run with these in its environment:
   - `PATH` with the ai worktree's `wigley-agents/tools/intake` folder first, so `resolveProgram('intake')` finds the
     new tool and not `~/.local/bin/intake` (the main clone's old tool).
   - `DECISION_DOMAINS_ROOT` set to the scratch clone.
   - `MANAGERS_DRIVE_REAL_INTAKE=1`, so the managers plugin uses the real `services.processes` and not the drive's
     stand-in intake (09).
3. Read the app log for the line `drive: real intake on <root>`. When it is absent, stop and report the setup failure;
   run no check.
4. Seed `usage.seed` with a plan named `work`, since 08 matches a plan to the manager by profile name (check 6).
5. For check 3, make a scratch repo with a bare remote, one pushed commit and one unpushed commit, and start the worker
   with its cwd in that repo.

Each check is tagged expected (the change doing what it was made for) or low-confidence (where a bug is likely).

1. **Capture stays hidden** — expected. Send the seeded manager a chat message. The ledger gains a `captured` card, the
   Initiatives section shows nothing new, and the chat shows no app line.
2. **Route gate nudges, then shows unrouted** — low-confidence (Stop-hook streak with real turns). End the manager's
   turn without routing the capture: two nudges, then the stop passes and Needs you shows the card with an Unrouted chip.
3. **Worker card moves** — low-confidence (event wiring across plugins). Start a worker with `cards`; its card goes in
   progress and shows under In progress with the worker's title and step; a plan hold shows Review in Needs you; the
   worker's `result` with pushed commits closes the card, the completion line appears in the manager's chat as an app
   notice (capture a still of it) and is still there after the app restarts, and with `You need to: install …` an
   Install card appears in Needs you. A `result` with an unpushed commit leaves the card in progress.
4. **Quiet stops** — expected. A worker turn that sent a `result` ends: no extra wake of a resting manager (the
   manager's process stays at rest). A worker turn with no terminal action gets two stop-gate nudges, then the manager
   wakes. A worker turn that ends with a background task still running: no nudge and no wake. Hold the
   background task open through the fake harness's own way to do so; when the harness has none, record this case as
   not checked in the Run log, with the reason.
5. **Relay and pick** — low-confidence (two ledgers in one write). `intake relay` from one seeded domain to another:
   the source card reads `moved` to the new id, the owner's section shows the card in Needs you with Pick now or
   backlog and "from <origin>"; `intake pick --now` moves it to routed.
6. **Reset list** — low-confidence (time-driven). Park a card `--until reset`, seed a plan-usage `resetsAt` in the past
   through the drive's fixture route: the At token reset fold lists it, and the manager receives one `reset-list` mail.
   Then quit the run, seed a stored `resets` entry whose `ahead` has passed, and start again: the missed reset's mail
   arrives once at start.
7. **Step tag follows the work** — expected. The seeded worker loads `wigley:small`, writes a file, runs the review skill,
   then wrap-up: the chip reads Explore → Make → Review → Close without any `set_workflow_step` call.
8. **Stale list nudge** — low-confidence. The seeded worker writes a file with every task pending: one nudge at its Stop.
9. **Look** — the Initiatives section captured at the live window size (hub 500 px) beside
   [ref-initiatives-section.png](ref-initiatives-section.png) and [ref-managers-section.png](ref-managers-section.png)
   in this plan folder, matching the look the user signed off in task 10: once with the demo samples, and once with
   real (seeded) ledgers and a linked worker, cards in Needs you, In progress with the worker's row, and a fold.
10. **Renumbered id** — low-confidence (two clones). Seed a clone pair whose ledgers both made one id, link the seeded
   worker to the local card, and let the background pusher land origin: the watch's `renamed` reaches the card links,
   and the worker's card in `managers.json` and In progress carries the new id, with `renamedSeq` at the entry's `seq`.
   Run `intake show --json` twice by hand first: both print the same `renamed` list. Restart the app: the card keeps
   the new id and nothing is rewritten.

Dropped: a check that only a passing test pins (the pure `cardMovesOf` rows, intake command refusals, the wake
policy table) is covered by the tests named in tasks 02, 04 and 07.

Done when: every check above has its evidence (a still or the ledger lines) in the Run log, or a failing check is fixed
and re-run.
