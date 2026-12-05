# Manager Handoff — plan

Feature: managers · Implements: none · Ticket: none (intake I77, domain harness)
Target: `main` of wigley-ai-gui and `main` of ai · Written: 2026-12-05

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A manager session can be replaced or reset — on another profile, or on the same one for a fresh
process that loads new plugins, skills and pinned rules — and the new manager carries on with
nothing lost and nothing re-asked of the user. Its in-progress workers move with it: each is
revived as it is, or carried on by a new worker on the new profile from its captured state. The
user's first use: moving the `harness` domain
from "Work Harness" (work profile) to a manager on the personal profile.

What the 2 Dec hand takeover (I37) lost is what this plan makes durable: the user's standing
instructions, timed duties and owed relays, each worker's resume note, the manager's worker brief,
the worker links, worker rules and answers switch, the open forms, and the asks the predecessor's
chat held that no store did.

## Architecture

Three layers, each usable alone (Decided: the user's note on form 1 handed every functional
question to research):

1. **Stores, written as it happens** (ai repo, `wigley-agents/tools/`). Standing instructions are
   `process` decisions in the domain's decisions ledger, carrying the user's words verbatim and an
   optional end (`--until`) — R1.4 (serve only the active value), R1.8 (keep "for now" wording),
   R1.13 (expired claims leave active lookup). Timed duties are intake items on a new `duty` route;
   relays stay on the `relay` route; each worker's resume note is a `note` on its intake item. The
   manager's worker brief lives in the domain folder (`domains/<d>/worker-brief.md`), not
   `/private/tmp`.
2. **A read script** (`handoff brief`), which gathers everything a successor needs from the stores,
   the predecessor's transcript (user messages and form answers, through `transcript-recall`) and
   its open forms. It is read-only and works when the predecessor's profile has no tokens.
3. **The takeover**: the `auri:manager-handoff` skill (successor's § Taking over and the old
   manager's § Handing over), the app's `managers.takeOver` command that moves the manager's app
   state to the successor in one call, and the `managers.handOff` command the user presses on a
   manager row (or the old manager runs `start_session` itself when it can still run).

Staleness of standing instructions (the user's question on form 1): a dated `--until` ends the
record by itself; an event `--until` ("until the game goes live") stays active and is shown with its
condition. An instruction whose reason ends at a milestone the user never named (Launch & Upgrade's
"answer these for me", wrong once the game goes live) is caught because every milestone is a
`direction` or `priority` decision, and recording one forces the writer to answer each standing
instruction of the domain (R1.2: a check forced onto the critical path cut stale use 61–74 points).
Each record keeps the user's words and reason (R1.8), and only active records are pinned (R1.4).
The weekly `decisions-review` factory reviews every `process` record on its interval.

Systems touched: `decision`, `intake`, new `handoff` tool (ai repo); the managers plugin and the
auri agent plugin's rules and skills (wigley-ai-gui).

## Preconditions

- wigley-ai-gui `main` is at `576228532` (Release auri 1.48.0), equal to `origin/main`:
  `git -C ~/Documents/wigley-ai-gui rev-parse main origin/main`.
- ai local `main` equals `origin/main` at `9fb1d995d` (re-run at plan end):
  `git -C ~/Documents/ai rev-list --left-right --count main...origin/main` → `0 0`. The ai worktree
  branch `manager-handoff` (`/Users/jonathonwigley/Documents/.worktrees/ai-manager-handoff`) was
  cut from `6409d2127`; the commits since touch no planned file (`--changed` check at plan end),
  so make rebases it onto `origin/main` at preflight.
- `managers.attach` checks neither profile nor running process, and links by row id:
  `src/plugins/managers/main/managers-state.ts:125-143` (read at plan time, re-verify).
- The app finds a manager's intake ledger by matching `manager_session` to the row's title:
  `src/plugins/managers/contract.ts:79-81`, `main/intake-state.ts:79-86`.
- A resumed Claude conversation keeps its first launch's system prompt until compaction:
  `docs/features/agent-chat/design.md` ~536; only a fresh conversation gets new pinned rules.
- Saved forms are `~/.agents/wigley-forms/rounds/<id>.json`, keyed by the owner's host session id
  (`src/shared/agent-forms/form-store.ts:23-26,48-128`).
- `forwardFormApproval` looks a round up by the calling manager's host session id
  (`src/plugins/managers/main/forward-approval.ts:44-48`), so a successor re-asks owed approvals.

## Docs written ahead

Written by the drafters into the two worktrees and committed there; the commits are named in the
Run log's first entry by the planner before hand-off.

- ai: `wigley-agents/tools/decision/README.md`, `wigley-agents/tools/intake/README.md`,
  `wigley-agents/tools/handoff/README.md` (new), `wigley-agents/domains/README.md` — each new flag,
  command and field marked "planned in `manager-handoff`, not built yet", since ai `main` is live.
- wigley-ai-gui: `agent-plugin/rules/manager.md` (new sections), `agent-plugin/skills/manager-handoff/SKILL.md`
  (new), `docs/features/managers/design.md` (handoff section).

## Mandatory Reads

- wigley-ai-gui: `AGENTS.md` (root), `src/plugins/managers/` design doc `docs/features/managers/design.md`
- ai: `wigley-agents/WigleyRepos.md` § Commit and push, `wigley-agents/tools/decision/README.md`,
  `wigley-agents/tools/intake/README.md`, `wigley-agents/domains/README.md`
- Every `AGENTS*.md` in a folder a task touches (glob `AGENTS*.md` up the tree)

## Design Overview

```
User presses "Hand off…" on manager row M (or M runs § Handing over itself when it can run)
  M (if reachable) ── § Handing over: records unrecorded standing instructions (decision, process,
  │                   --until), duties (intake duty), worker notes (intake --note), copies its
  │                   worker brief to domains/<d>/worker-brief.md, then start_session(role manager)
  ▼
Successor S starts (chosen profile, role manager, takeover prompt naming M's row, session, title)
  S ── handoff brief <d> --from <M's session id>  → charter, standing instructions, open intake
  │    (duties due, relays, worker notes), worker brief, research cards, M's user messages and form
  │    answers since it started, M's open forms
  S ── asks audit: each user message of M against intake; untracked asks added
  S ── per worker: keep (default) or restart on S's profile when its profile cannot run
  S ── run_command managers.takeOver {from: M[, title]}  → app: links moved, worker rules and
  │    answers switch copied, M closed (retro queued), S retitled to M's title (or the new title,
  │    after `decision rebind`)
  S ── first form: owed questions and approvals from M's open forms, re-asked
  ▼
App, every manager start: pins "Standing instructions" = decision show <d> --kind process --brief
```

**Out of scope**: forwarding mail already addressed to a retired row (a follow-up for the paused
Messaging Rebuild plan, which addresses by row id and keeps `managers.state`); a generic in-place
restart for any session; a worker handoff on its own, outside a manager handoff.

**Decisions** (Decided notices; the user's note on form 1 handed these to research):
- Memory is written as it happens, with a flush by the old manager when it can still run.
- Standing instructions are `process` decisions with `--until`, pinned at every manager start.
- Duties are an intake `duty` route; resume notes are an intake `note` field.
- Workers move with the manager (the user's scope, 2026-12-05). The successor picks per worker:
  revive (re-linked by `managers.takeOver`, resumed with `chat.sendTo`) when the worker's profile
  can run and the handoff stays on that profile; new (a worker started on the successor's profile
  from `handoff worker`, continuing in the same tree, branch and plan folder at the same step,
  then the old row closed) on a profile switch or when the worker's profile cannot run.
- Three layers: `managers.handOff` command → `auri:manager-handoff` skill → `handoff brief` script.
- The old manager row is closed by the takeover after its workers move.
- The successor keeps the domain's title; a new title is optional and rebinds the charter.
- Reload: a manager reset is a handoff to the same profile; nothing new for other sessions.
- The successor reads the predecessor's user messages and form answers, and runs an asks audit.
- The successor re-asks owed approvals; approval forwarding stays keyed to the form's own session.
- Briefs move out of `/private/tmp` into the domain folder; the decisions brief is regenerated.

## File Structure

Repos: **app** = wigley-ai-gui, **ai** = the `ai` repo.

Modified (ai): `wigley-agents/tools/decision/decision`, its `tests/`, `README.md`;
`wigley-agents/tools/intake/intake`, its `tests/`, `README.md`; `wigley-agents/domains/README.md`.
New (ai): `wigley-agents/tools/handoff/handoff` (python3, standard library, like its siblings),
`tests/`, `README.md` — the one read of everything a successor needs; no existing tool reads across
decisions, intake, research, transcripts and forms.

Modified (app): `src/plugins/managers/manifest.ts`, `main/start.ts`, `main/managers-state.ts` and
their tests, a new `main/take-over.ts` (+ test) for the takeover command and a new
`main/standing-instructions.ts` (+ test) for the pinned block; `agent-plugin/rules/manager.md`;
new `agent-plugin/skills/manager-handoff/SKILL.md`; `docs/features/managers/design.md`.

Shared contracts (every task uses these names exactly):

- `decision decide <domain> … --until <text>` — optional; stored as record field `until` (string or
  null). A `--until` that parses as a UTC time or a date (`2026-12-04T23:05:00Z`, `2026-12-04`) ends
  the record once passed: computed status `expired`, left out of `show` and `ACTIVE.md` like a
  superseded record, listed in `history`. Any other text is an event condition and never expires.
- `decision show <domain> --kind <direction|design|process|priority>` — filter, combinable with
  `--scope`, `--anchor`, `--brief`, `--json`. A brief line of a record with `until` ends
  ` (until <text>)`.
- Milestone recheck: a `decide` of kind `direction` or `priority` treats every active `process`
  record of the domain as overlapping (on top of the key-parent, scope and anchor rule), so it
  refuses until the writer answers each with `--coexists`, `--flag` or `--supersedes`. A `process`
  record's `--brief` line carries its `why` after the decision and ` (until <text>)` when set.
- `decision rebind <domain> --manager "<title>"` — rewrites only the `manager_session` value in
  `domain.json`, in place, and commits that file alone; it pushes like every write. The domains
  README holds no manager title: `decision domains` lists them (one truth).
- `intake add <ledger> --route duty [--due <time>] [--when <text>]` — a duty needs at least one of
  the two; `--due` takes the same forms as `--received`. `intake update … --due <time> | --when
  <text>` changes them. JSON item fields `due` (UTC time or null) and `when` (text or null).
- `intake update <ledger> <id> --note <text> | --note none` — replaces the item's resume note;
  JSON field `note` (text or null); `show` adds no column.
- `intake due <ledger> [--json]` — open `duty` items whose `due` has passed, then open duties with a
  `when`, each with its id, title and due or condition.
- `handoff brief <domain> --from <host session id> [--json]` — read-only; sections, in order:
  Charter, Standing instructions, Decisions in force (brief), Duties, Relays, Open items with
  owners and notes, Worker brief path, Research cards, User messages and form answers of the
  predecessor (since its first prompt), Predecessor's open forms (round id, heading, each item's
  title and recommendation). Exit 0 with a section reading `none` when a store is empty.
- `handoff worker --from <worker host session id> [--tree <path>]... [--json]` — read-only, same
  section, status and exit-code model as `brief`; sections: Brief (the worker's first prompt),
  Messages and form answers, Open forms, Trees (branch, ahead/behind, uncommitted, unpushed
  commits), Plan folders (ticked/total boxes), Last reply (the worker's last text reply, from a new
  `transcript-recall --kind replies`). The successor builds a new worker's
  prompt from it when a worker moves to another profile (user's scope, 2026-12-05).
- App command `managers.takeOver`, main, arg `{ "from": "<manager row id>", "title": "<title>" }`
  (`title` required, since command args refuse a missing field; `""` keeps `from`'s title), runnable
  by an agent of a manager row other than `from` (a command carries no caller agent id, so "main
  agent only" is the skill's rule, as with `forwardFormApproval`), where `from` is a manager row:
  moves every worker link of `from` to the caller, copies `answersForms` and `workerRules`, closes
  `from` as the user's close (its retro queues), then sets the caller's title to `title` or else
  `from`'s title. `run_command` answers only `Ran <id>.`, so this line is logged and the successor
  checks the result through `read_state` `managers.state` and `sessions.rows`. Logged line: `Took over from "<old title>" (row <id>): moved <n> workers (<row ids>),
  copied worker rules and the answers switch, closed row <id>, this row is now "<title>".`
- App command `managers.handOff`, page, on a manager row: a list picker of the app's profiles (the
  row's own first, labelled `restart here`), then launches a manager-role session on the pick with
  the prompt `Take over as manager from "<title>" (row <rowId>, session <hostSessionId>, profile
  <profile>). Run the auri:manager-handoff skill, § Taking over.` It runs through a main channel
  method `handOff(rowId, profile)` in `contract.ts`, since `chat.launch` runs only in main.
- Skill `auri:manager-handoff` (`agent-plugin/skills/manager-handoff/SKILL.md`), sections
  `§ Handing over` (old manager) and `§ Taking over` (successor).
- Pinned block on every manager row whose title has a domain: heading `Standing instructions
  (<domain>)`, then `decision show <domain> --kind process --brief` output verbatim; nothing when no
  domain or no record.

Boundary rules: the ai tools never read app state; the app runs the ai tools only as commands on
`PATH` (as `initiatives-watch.ts` runs `intake`); the skill drives the app only through
`run_command` and the auri tools.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 03 → 05 → 06 → 07

### Wave 1
- [x] [Decision: until, kind filter, rebind](01-decision-until-kind-rebind.md)
- [x] [Intake: duties and resume notes](02-intake-duties-notes.md)
- [x] [App takeover and hand-off commands](03-takeover-handoff-commands.md)

### Wave 2
- [x] [Handoff tool: brief and worker](04-handoff-brief-tool.md) — after 01, 02
- [x] [Pinned standing instructions](05-pinned-standing-instructions.md) — after 01, 03

### Wave 3
- [x] [Doc re-read](06-doc-re-read.md) — after 01–05
- [ ] [Final verification](07-final-verification.md)

## Run log

Review base: 0f7a45dcc

### Groups

- Docs written ahead (plan time, not pushed): ai `manager-handoff` `1e38e7084`, `8be2628e0`,
  `58bdce8c6`, `882def504`, `f6212eabe`; app `manager-handoff` `20fcdcff7`, `78ff127a4`.
- 02 · hard · ai c0550c94c · diff read: ROUTES duty, ITEM_FIELDS due/when/note, add/update flags, run_due present; script parses; tests deferred to the test gate · concerns: README fixed in three lines (add --note usage error, update --route duty refusal, update event fields); no-lock check for bad --due is ledger bytes unchanged only
- 01 · deep · ai e6499a011 · diff read: until_end, status(now)/expired, show --kind, standing instruction overlap, run_rebind via store_git, retro until copy, plugin 3.19.1 in both manifests; scripts parse; suites and marketplace checks deferred to the test gate · concerns: README --until bullet corrected: only active process records are rechecked, an event until on another kind never is; README restructured beyond marks; store-git's original decision Callers row left as is
- 03 · deep (compile error on test fixtures sent back on deep) · app e88046666 · diff read: tookOver, take-over.ts exports, handOff channel/manifest, handOffChoices present; tsc passes, oxfmt clean; tests and self-test deferred to the test gate · concerns: no command list exists, so handOff without a key is reachable only by run_command or a Settings bind (asked the user, form 1796503156-e8d8ce3b); title read-back is an exact compare though setTitle normalises whitespace; chat.close awaited inside the change-queue step — the review checks it cannot wait on the managers queue
- 04 · hard · ai f1203475c · diff read: handoff brief/worker with the planned flags, executable, opens nothing for writing; recall replies in KINDS not DEFAULT_KINDS; README marks dropped; suites deferred to the test gate · concerns: expected strings in the full-output tests are reasoned, not observed; fixture PATH is temp bin:/usr/bin:/bin with a python3 symlink; an unreadable plan.md propagates OSError; ~/wigley-agents/AGENTS.md § Tools transcript-recall line omits --kind replies (06 fixes)
- 05 · hard · app 0e3a969cd · diff read: ledgerByRow, standingBlock, createStandingInstructions, the rules reader join; tsc passes; oxfmt applied by the main agent to three files (tooling only); tests deferred to the test gate · concerns: files outside the list: decision added to PlatformPrograms, platform candidates, program-lookup, fake-processes, node-processes test; README requirements and AGENTS.md lines; ensure skips a domain whose first read failed until the next watch change; no ensure on tag
- 06 · hard · ai 5d3773e22, app 583741eff · diff read: no planned marks left, both plain-speech routes in skill/rules/design; toggleManager (page, targets, caller row) and attach arg checked against managers manifest and page/start.ts · concerns: closed old row loses worker rules and Answers switch (kept only in managers.json); re-linking a closed row's workers untested; handoff worker --help still says in-progress only; CHANGELOG and README edited outside Files

### Contract changes
- ProgramName: no decision → decision added to PlatformPrograms with candidates and not-found message, as intake has · why: resolveProgram('decision') does not compile otherwise · consumers: 05 · group 05
- initiatives-watch exitText: private → exported · why: standing-instructions shares the exit line · consumers: 05 · group 05
### Rulings
- Review base per repo: app 0f7a45dcc (the Review base line), ai 14f7915aa (docs-ahead commits rebased onto origin/main 518bbe065 at preflight) — the plan spans two repos and the base line takes one sha — a review range from the wrong base would miss or sweep commits · main agent
- update --route duty on a non-duty item ending with neither field refuses with the add line '--route duty needs --due or --when' — the task gave no wording — only the text changes if wrong · group 02 · group 02
- CLEAR_VALUE 'none' always clears --when/--note, so the literal text 'none' cannot be stored — per spec — minor · group 02 · group 02
- Record.status is a method status(now), threaded through every reader — one way of passing time — internal only · group 01 · group 01
- --until validated inside the lock in decide_events (exit 2 may follow the free-main wait) — matches checked_key — minor · group 01 · group 01
- a malformed until in a hand-edited ledger raises in both until_end copies rather than counting as in force — fail loudly · group 01 · group 01
- self-test opens the picker through its own PAGE_BINDS Space b o, as app-update's self-test does — no command list exists — moot if the user binds a real key · group 03 · group 03
- handOff channel runs off the change queue; a null profileOf counts as 'has no chat session' · group 03 · group 03
- managers.handOff stays keyless (user, form 1796503156-e8d8ce3b): the user starts a handoff by telling an agent — the old manager 'hand off your work to a new manager that you start' (§ Handing over, start_session), or a new session 'take over that other manager's work, you are the new manager of that domain' (§ Taking over, with the predecessor's row, session and profile resolved from read_state when the user names it only by title or domain). 06's doc re-read carries both routes into the skill, rules and design; no doc may name a command list · main agent
- a repo-relative plan path counts as named only when no path character or / precedes it, so a linked worktree's copy of the same plan is not matched — needed for 'lists only P1' — a relative path written after a word character no longer matches · group 04 · group 04
- linked worktree paths use the same whole-path boundary as plan folders · group 04 · group 04
- a failed source with empty stderr reads 'unavailable: <cmd>: exit <code>' (README updated) · group 04 · group 04
- ensure tracks a 'started' set, so a failed first read waits for the next domain-folder change — avoids a decision run per row change · group 05 · group 05
- 06 runs on hard, not standard, and adds wigley-agents/AGENTS.md (§ Tools transcript-recall line) to its files — Work Harness put closing the two plain-speech hand-off routes in scope (skill description, § Taking over from a plain session given only a domain or title, § Handing over from manager.md), which is wording with mechanics to settle — a standard worker may miss a route gap · main agent
- Route (a): old manager's rules lead to § Handing over; it starts the successor with start_session role manager, WIGLEY_SESSION_ROW, chat.session profile and folder, takeoverPrompt text · group 06
- Route (b): hand-started session finds the old row via decision domains + sessions.rows shown title, tags itself with managers.toggleManager (no session), then managers.takeOver; closed old row: transcript-search for host id, managers.attach per worker, set_session_title or decision rebind, set_worker_rules · group 06
- Log scan after wave 3: tsc clean; oxfmt flagged agent-plugin/skills/manager-handoff/SKILL.md (frontmatter quoting, two list blank lines), formatted by the main agent as a tooling op
### Review rounds
- Fix cycle 1: ai a559e9681, 328c97ee3; app b1b91f76f, 5278de0ba (+ W4 doc reconcile pending). Risk: High — new persisted ended-manager state in managers.json and a new takeOver path, standing.ensure moved into commit; ai fixes change handoff section statuses and exit codes. Re-review: correctness lane on the fix commits.
- Re-review cycle 1 (correctness, R-app + R-ai): NEEDS FIXES — 1 Important (ended host/profile test gap), 6 Minor (takenOver mark not cleared on failed close; endingOf on every close; endedAt NaN kept; SKILL rewrap; staged-active non-string at crashes; no-tree bash recall failure marks sections unavailable — Decided: recall only with trees). Recs applied: normalizedTitle via sessions contract, tookOverEnded spreads state, drift test skips without the decision file. All folded into fix cycle 2 with the triage Fix-now answers.
- Fix cycle 2: ai 2ea1db86d, 6797f1522; app d9037572c. Risk: High — new recall --json and intake open contracts read across tools and the app, managers.handOff removed, decision milestone recheck widened. Re-review (last of 2): correctness lane on the fix commits.
- Re-review cycle 2 (correctness, R2-app + R2-ai): no Critical or Important; Minor — app comment and SKILL/design rewraps (style, step-7 rewrap pass); handoff accepts a v1 recall doc without session/window (determined); recall JSON heading vs text cut edge (Decided: shorten heading too); recall JSON scrubs only text and heading (applied: scrub every string); decision's 'standing instruction' reason now covers event-until records (Decided: reason until "<text>" for non-process). Max cycles reached; all remaining findings settled, so no remaining-findings form: last fix pass applies them, no further re-review.
### Test gate
