# Batched retros — plan

Feature: auto-retro · Implements: none · Ticket: none
Target: `main` of wigley-ai-gui (branch `batched-retros`, worktree `~/Documents/.worktrees/wigley-ai-gui-batched-retros`) and `main` of `ai` (branch `batched-retros`, worktree `~/Documents/.worktrees/ai-batched-retros`) · Written: 2026-12-07

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

The auto-retro plugin stops starting one retro session per closed, cleared or compacted session. It queues them and
runs the queue as one retro session per profile an hour before the scheduled retro task ("Retro daily", prompt
`/wigley:retro`), holding the queue while that task is paused or missing. Asked retros (`auto-retro.retroNow`) still
run at once, alone. The retro skill's `auto` mode splits a batch's digests into analyst batches by size, and an `auto`
run takes the ledger lock only around its ledger writes.

## Architecture

- wigley-ai-gui `src/plugins/auto-retro/`: a new pure module for the batch time (reads scheduling's `nextOccurrence` /
  `latestOccurrence`, as `src/plugins/factory/main/schedule-join.ts` does), the queue's running entry and launch event
  reshaped for batches, the request file for several items, and the main part reading `scheduling.state` with a timer.
- `ai` repo, `wigley-ai-marketplace/plugins/wigley/`: `scripts/retro/digest.py` gains a `batches` command; the retro
  skill's `SKILL.md` uses it in `auto` runs and moves an `auto` run's lock to just before its ledger writes.

## Preconditions

- Both worktrees exist on branch `batched-retros`: `git -C ~/Documents/.worktrees/wigley-ai-gui-batched-retros branch --show-current` and `git -C ~/Documents/.worktrees/ai-batched-retros branch --show-current` print `batched-retros`.
- The app worktree's `node_modules` is a link to the clone's: `test -L ~/Documents/.worktrees/wigley-ai-gui-batched-retros/node_modules`.
- Scheduling exports `nextOccurrence(schedule, after)` and `latestOccurrence(schedule, after, notAfter)` from `src/plugins/scheduling/schedule.ts`, and `ScheduledTaskView` / `schedulingStateSlot` from its `contract.ts`: `grep -n "export function nextOccurrence\|export function latestOccurrence" src/plugins/scheduling/schedule.ts`.
- The wigley plugin's retro strategy command is `/wigley:retro auto {sessions} --request {request}`: `grep -n '"command": "/wigley:retro auto' ~/Documents/.worktrees/ai-batched-retros/wigley-ai-marketplace/plugins/wigley/auri.json`.
- `digest.py` holds `BATCH_CHARS = 400_000` and `def batches(sized, limit)`: `grep -n "BATCH_CHARS = \|def batches" ~/Documents/.worktrees/ai-batched-retros/wigley-ai-marketplace/plugins/wigley/scripts/retro/digest.py`.
- `wigley-agents/learning/INDEX.md` is tracked: `git -C ~/Documents/ai ls-files wigley-agents/learning/INDEX.md` prints it.
- No test or check in this plan launches a real retro session or any paid model run (the manager's brief): tests use the plugin's fakes and fixtures only.

## Docs written ahead

Commit `03d9379d4` on the app branch `batched-retros`: `docs/features/auto-retro/design.md` (§ The batch, the queue,
the request file, the decisions), `README.md` (the `auto-retro.batchLeadMinutes` setting and the plugin row),
`AGENTS.md` (the auto-retro entry in § Architecture).

## Mandatory Reads

- `~/Documents/.worktrees/wigley-ai-gui-batched-retros/AGENTS.md` — § Intent, the auto-retro and scheduling entries of § Architecture, § README, changelog and boundary, § Running and testing
- `~/Documents/.worktrees/wigley-ai-gui-batched-retros/docs/features/auto-retro/design.md` — the whole file; § The batch is the spec
- `~/Documents/.worktrees/ai-batched-retros/wigley-ai-marketplace/AGENTS.md` — § Changing a plugin (the version bump)
- `~/wigley-agents/WigleyRepos.md` — § Commit and push (both repos land by `wigley-push`)

## Design Overview

```
close / clear / managerCompaction ──► queue (queued, oldest first)
asked (retroNow) ──────────────────► queue
                                       │
commit(), on every event, scheduling.state change, settings change, batch timer
   │  task  = findRetroTask(scheduling tasks, strategy command)
   │  state = batchState({ task, served, leadMs, now })
   │     held  → log "retro batch held: <reason>" once per reason; no batch launch
   │     waits → timer at state.at
   │     due   → batch launches allowed; when no non-asked item is queued, served = occurrence
   ▼
launching { batchDue }: none running →
   first queued asked item, alone                      (always)
   else, when batchDue: every queued non-asked item of the
        first non-asked item's profile, oldest first    → running.items
   ▼
request file: one sessions entry per item ──► chat.launch(command with every host id)
   row title: one item → its title; several → "Retro: <n> sessions"
   ▼
wigley retro `auto <ids> --request <file>`:
   digest each id ─► digest.py batches ─► one analyst per batch
   lock acquire ─► record, bookkeeping, commit, draft ─► lock release
```

Decisions (from the interview form and the manager):

- One retro session per profile for the whole queue; the skill splits digests by size like the daily backfill (form: Batch shape).
- Asked retros run at once, alone, ahead of the batch (form: Asked retros).
- Paused scheduled retro: the queue holds; held items run once it is resumed (user's note, manager #1043). Missing task: held too, with the reason logged once (the Retro header shows count only, so the log is its home).
- Lead time is a setting, `batchLeadMinutes`, default 60 (form: Batch lead time).
- The lock is taken only around the writes, in this change, for `auto` runs (form: Ledger lock). The daily run and backfill keep their step 1 lock: they write through most of their steps.
- The Retro header keeps the count only (form: Retro header).
- Follow-ups, not built: the skip pre-check and the cache lifetime, both measured after a week of batching (manager settles).
- Closes, clears and manager compactions all join the batch; the scheduled retro is found by its prompt; a batch time missed while the app was closed runs at the next start (Decided notices in the form).

Out of scope: R46.8 (Artifact tool schema; Managers holds it); showing the batch time anywhere in the UI; the daily run's own lock.

## File Structure

wigley-ai-gui (all under `src/plugins/auto-retro/`):

- create `main/batch-time.ts` — the pure batch-time rule; test `main/batch-time.test.ts`
- modify `main/retro-queue.ts` — `served`, `running.items`, the `launching` and `served` events; test `main/retro-queue.test.ts`
- modify `main/request-file.ts` — a request of several items; test `main/request-file.test.ts`
- modify `main/start.ts` — reads `scheduling.state`, the batch timer, launches a batch; test `main/start.test.ts`
- modify `manifest.ts` — the `batchLeadMinutes` setting, `reads.main` gains `scheduling`, the description
- modify `CHANGELOG.md` (repo root) — one `### Changed` line under `## Unreleased`

Boundary: app code names no `wigley:` skill (`AGENTS.md` § README, changelog and boundary): the scheduled retro is
found from the picked strategy's command text, never a literal. `batch-time.ts` imports only scheduling's `contract.ts`
and `schedule.ts`, as factory's `schedule-join.ts` does.

`ai` (all under `wigley-ai-marketplace/plugins/wigley/`):

- modify `scripts/retro/digest.py` — the `batches` command; test `scripts/retro/tests/test_digest.py`
- modify `skills/retro/SKILL.md` — `auto` steps 1–3 and 7
- modify `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json` — MINOR bump (in 05's `ai` commit, the series' last change to the plugin)

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 02 → 03 → 05

### Wave 1
- [x] [Batch time](01-batch-time.md)
- [x] [Queue and request for batches](02-queue-batches.md)
- [x] [Retro skill: batched digests and the narrow lock](04-skill-batches-lock.md)

### Wave 2
- [x] [Main part launches batches](03-main-batches.md) — after 01, 02

### Wave 3
- [x] [Doc re-read](05-doc-re-read.md) — after 03, 04
- [x] [Final verification](06-final-verification.md)

## Run log

Review base: aaedb153542b34d11550abd664950eb2447275d7

### Groups
- 01 · hard · 1b4ba300a · diff read: the four Produces present as planned; wave typecheck: no error in batch-time files (start.ts only, as planned) · concerns: none
- 02 · deep · 833cbe349 · diff read: running.items, served, launching batchDue, served event, hasBatchable, items-based request-file API all present; wave typecheck: 11 errors, all in start.ts, as planned · concerns: retroRequest reads mail[i] with no length check (03 must pass equal lengths); start.test.ts showed no type errors though it may hold running.item literals for 03 to move; hand-formatted lines may need oxfmt at lint
- 04 · deep · fbb0a5262 (ai) · diff read: batches command as planned, SKILL.md steps 1-5 per Decisions; py_compile passes; unittest runs at the test gate · concerns: step 3's INDEX.md 'as committed' is the working tree, which a daily run may regenerate mid-analysis (step 4 re-indexes under the lock); no row proves the default limit is BATCH_CHARS
- 03 · deep · 7260dfcb4 · diff read: batchLeadMinutes setting, reads.main scheduling, batch state per commit, held log once per reason, batch timer cleared per commit and on dispose, items launch, Retro: <n> sessions title, changelog line; npm run typecheck passes · concerns: README lacks auto-retro.batchLeadMinutes until 05 (lint/readme-coverage red till then); every scheduling.state change now rewrites queue.json; pre-existing sessionSlot.on subscription never disposed; tests assume whole-minute 1970 tz offset
- 05 · standard · 5558f5a3c (app) · 110a54468 (ai) · diff read; batchLeadMinutes and Retro: names match the code; check_manifests --against origin/main passes; check_pointers fails only on two ~/wigley-agents/learning candidates, as on main (pre-existing) · concerns: the Retro section shows only while a retro row is open, so queued retros waiting for the batch (up to a day) show no count; design.md's 'header shows the queued count' now holds only while a row is open
- 06 · standard · 39245d694 · Every 06 check run and passed (see Test gate); check_pointers' 3 failures are live-ledger candidate files outside the repo · concerns: none
### Contract changes
### Rulings
- ai review base dde86e73a (batched-retros fast-forwarded to origin/main at preflight; it held no commits of its own) — the plan spans two repos and plan.py takes one base — none · main agent
- retroTaskWord trims leading whitespace before the first word — a leading space would give an empty word matching blank prompts — a command with a leading space finds its task · group 01
- GIVEN rows naming no lead use 60 min, the setting default — their expected values hold only at 60 — only test rows change · group 01
- parseQueue accepts served null as well as missing or string — the app writes EMPTY_QUEUE's null itself — none · group 02
- afterStart drops a resolved run when any item's profile is gone — a batch holds one profile, so items[0] would agree — only a hand-edited mixed queue differs · group 02
- digest.py batches runs after step 2's all-short skip, since batches with no paths exits 2 — word order only · group 04
- step 5 points back to step 4's acquire and index calls rather than repeating them — wording only · group 04
- withDueBatch seeds served a day back and publishes the due task once the first retro queues — the plan's shape would mark the batch served at start with nothing queued — test harness only · group 03
- two launch-failure tests hold h1's failure until h2 queues — otherwise the due batch empties and h2 waits a day, as designed — test only · group 03
- batch default read from the manifest's settings.batchLeadMinutes, no new constant — none · group 03
- also fixed feature-contributions/design.md's {sessions} row — untrue for a batch — one extra file · group 05
- daily.md left unchanged: no line names when auto runs start — none · group 05
### Review rounds
- Review 1 at 3d867c539 / ai 110a54468: NEEDS FIXES (2 Important, 9 Minor, 2 pre-existing). Lead-applied: app 68dd11660, ai 5d9c73cd8. Worker fixes: ai cc2005966 (batches rows), app 8c21e9418 (queue.json write skip), ai e3c4c2ff3 (auto run drops ids another run recorded under the lock). Risk tier: Low — one contained write guard under the auto-retro tests, one test-only change, one skill-text change checked against ledger.py's commands; no re-review. Finding 2 (Retro header count unseen while retros wait queued) went to the manager as new work: follow-up agent-learning I33.
### Test gate
- App: npm test auto-retro/scheduling/factory 35 files 989 passed; typecheck clean; lint exit 0 after 39245d694 (layer allowance for schedule.ts, README oxfmt); selftest --plugin demo all passed. ai: check_manifests failed on retro SKILL.md's unquoted description, fixed in 51a047a63, then passed, --against origin/main passed; check_roles passed; claude plugin validate passed; retro unittest -t . OK; factory unittest 366 OK; check_pointers fails only on 3 ~/wigley-agents/learning/candidates files, outside the repo (pre-existing ledger content).
