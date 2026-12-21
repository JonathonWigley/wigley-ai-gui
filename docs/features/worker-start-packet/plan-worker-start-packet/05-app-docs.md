# 05 — App docs: manager rules, worker rules, handoff skill, design docs

Status: not started
Type: Batch
Rung: standard · default
Wave: 3 · Depends on: 01, 03, 04 (it documents their committed behaviour), 06 (its brief bullets describe the merge, committed only on the user's approval)
Plan: [plan.md](plan.md)

Files:     modify `agent-plugin/rules/manager.md` · modify `agent-plugin/rules/worker-of-manager.md` · modify `agent-plugin/skills/manager-handoff/SKILL.md` · modify `docs/features/managers/design.md` · modify `docs/features/roles/design.md`
Trees:     wigley-ai-gui@main
Consumes:  `start_session` `title` ← 03 · `role.json` `preloadTools` ← 01 · the note's cards line and decisions blocks ← 04 · the approved merge ← 06
Produces:  docs that describe the packet as built
Decisions: the common brief merges into the managers domain's worker rules (form 1, item 1) · every edit is worded by `wigley:writing-for-agents` (managers/D50)

Each doc states what holds now, with no history (`~/wigley-agents/AGENTS.md` § Current state).

- `manager.md`:
  - § The worker brief: the standing brief parts every worker gets now live in the `managers` domain's worker rules,
    which the app pins; drop the `worker-brief.md` paragraph. A worker's start message carries only its own ask, its
    `Task research:` line when there is one, and anything the pinned note lacks. Say the note already carries the
    worker's cards with titles and the decisions in force for its cards' domains, so the start message repeats
    neither and tells the worker to read or run nothing at start.
  - § Starting and linking workers (and the `worker` route at line ~254): name `title` on every worker
    `start_session`, a 2 to 4 word heading of at most the session-title length.
- `worker-of-manager.md`: the line "The worker's start names its cards" says the app's note names them with titles;
  add that the note carries `Decisions in force (<domain>):` blocks that bind as the note's own rules do. The note is
  read by every worker: keep it short.
- `manager-handoff/SKILL.md`: drop the worker brief bullet (line ~70) and step 4 (line ~124); renumber what follows.
- `docs/features/managers/design.md` § Worker rules and messages: the note's order (head, cards line, worker rules,
  research index, Rules from blocks, decisions blocks), the decisions block's source, dedupe, refresh and failure
  line; § Card links and moves: the cards line. Name `worker-decisions.ts` where the doc names modules.
- `docs/features/roles/design.md` § What a role is: `role.json` and `preloadTools`; § How a role reaches a session:
  the preload list reaches the session's `tools/list` through the sessions registration and the harness's mark.
- `docs/features/managers/design.md` or the chat doc that describes `start_session`: its `title` argument and the
  skipped name-yourself text (find the doc that lists `start_session`'s arguments with `grep -rln "start_session"
  docs/features`).

Done when: every bullet above holds in the files; `grep -rn "worker-brief" agent-plugin docs/features/managers docs/features/roles` prints nothing
Commit:    one commit for the group
