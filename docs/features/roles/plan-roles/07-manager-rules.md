# 07 — Manager rules pinned

Status: done
Type: Task
Rung: hard · moves the managers' procedure from an on-demand skill into pinned instructions, across the app plugin, the managers plugin and the `ai` repo's pointers
Wave: 4 · Depends on: 06
Plan: [plan.md](plan.md)

Q2 choice 1: the app pins its own manager rules. The user wants this flow on every harness the app runs (Claude,
Codex, Auri), which is why the rules live in the app.

Files:
- create `agent-plugin/rules/manager.md`
- create `agent-plugin/rules/worker-of-manager.md`
- delete `agent-plugin/skills/managing-workers/SKILL.md`
- modify `agent-plugin/skills/workflows-and-checklist/SKILL.md`
- modify `src/plugins/managers/main/start.ts`
- modify `src/plugins/managers/main/worker-note.ts`
- test `src/plugins/managers/main/worker-note.test.ts`
- modify `src/plugins/managers/main/review-note.ts`
- modify `src/plugins/managers/main/hooks.ts`
- test `src/plugins/managers/main/hooks.test.ts`
- modify `src/plugins/managers/main/stop-reports.ts`
- test `src/plugins/managers/main/stop-reports.test.ts`
- modify `src/plugins/managers/main/role-notes.ts`
- test `src/plugins/managers/main/role-notes.test.ts`
- modify `README.md`
- modify `CHANGELOG.md`
- modify `docs/features/managers/design.md`
- modify `docs/features/followups.md`
Files (ai):
- modify `wigley-agents/tools/intake/README.md`
- modify `wigley-agents/domains/README.md`
- modify `wigley-agents/factories/manager-practice-watch/prompt.md`
- modify `wigley-agents/docs/features/followups.md`
- modify `wigley-ai-marketplace/docs/features/manager-facts/plan-manager-facts/plan.md`
- modify `wigley-ai-marketplace/docs/features/manager-facts/plan-manager-facts/05-research-forms.md`
- modify `wigley-ai-marketplace/docs/features/manager-facts/plan-manager-facts/10-followups-schedule.md`
Consumes:  `createRoleNotes` ← 06 · `chat.roleOf` and the managers `role` setting ← 04, 06 · `chat.addRowInstructions` (the tree)
Produces:  the manager rules pinned on every manager row's process start, and the worker-of-a-manager rules in the worker note
Decisions:
- **Before starting.** Read `agent-plugin/skills/managing-workers/SKILL.md` as it stands after P1: `managers-gaps`
  and `plan/forms-queue` both rewrote it.
- **The split.**
  - `rules/worker-of-manager.md` gets § Working for a manager.
  - `rules/manager.md` gets every other section, with the skill's frontmatter and its "Use when" framing dropped.
  - § Becoming a manager is rewritten for the role model: a session pinned these rules already is a manager; the
    user makes a session a manager by the Role step, `start_session`'s `role` or the toggle key, all of which set
    the row's role. It also says how a manager starts sessions by role: a worker with the worker role, another
    manager with the manager role, through `start_session`'s `role` (05).
  - Both are written to `wigley:writing-for-agents`, with no text shortened away: the user picked "nothing a manager
    needs becomes on demand".
  - Both are harness-neutral:
    - a tool is named by server and bare name ("the `auri` server's `pass_round` tool"), per the marketplace
      `AGENTS.md` § Portable tool names
    - no Claude-only term (the Skill tool, `subagent_type`, `CLAUDE.md`, `/compact`) unless it is labelled as the
      Claude form of a step
    - they reach the session through `addRowInstructions`, which every adapter hands its harness its own way
  - How Codex and Auri sessions receive the pinned rules is the follow-up named in `plan.md` (R32.10).
- **Pinning.** The managers plugin registers one `addRowInstructions` reader that returns `rules/manager.md`'s text
  for a row whose `chat.roleOf` equals the `role` setting, and null otherwise.
  - Its order: after the role's own `rules.md` (04), with the worker note (another reader) unaffected.
  - The file is read through the injected `Files` from `agentPluginDir(appDir, paths)` (`src/shared/agent-plugin.ts`,
    the helper claude-code's and docs' `start.ts` use), with the managers plugin's own `services.appDir`, so no
    managers → claude-code dependency is added. The reader is synchronous, so the text is read at plugin start and
    again before each tag, and an edit reaches the next process start after either.
- **The worker note.**
  - `workerNote` adds `rules/worker-of-manager.md`'s text after its note lines and before the manager's own rules.
  - Its line naming `auri:managing-workers` § Working for a manager goes.
- **Pointers.**
  - `MANAGER_REVIEW_NOTE` and its uses in `hooks.ts` and `stop-reports.ts` change from `Load auri:managing-workers
    first.` to `Follow your pinned manager rules.`
  - `workflows-and-checklist/SKILL.md` and the `ai` files above point at "the manager rules the app pins on manager
    sessions (`agent-plugin/rules/manager.md` in wigley-ai-gui)" instead of the skill.
  - The comments in `hooks.ts` (near line 4) and `stop-reports.ts` (near line 44) that say the managing-workers skill
    reads a note are reworded to the pinned rules.
  - `docs/features/followups.md` (lines near 554 and 567, measured at plan time) and
    `wigley-agents/docs/features/followups.md`: each mention of the skill becomes "the pinned manager rules".
  - The manager-facts plan folder, when it still exists: each mention becomes the pinned rules, since a plan still to
    run would otherwise point at a deleted skill. A closed plan's folder is gone and needs nothing.
  - Learning candidates and research reports stay as written: they are records.
- **The tagged message.** 06's tagged message gains `rules/manager.md`'s text after the role's rules.
- **Compaction.** Pinned text survives compaction, proved at plan time (plan.md P3, the compaction probe), so
  deleting the skill loses nothing after a `/compact`. 09 E2 checks it again in the app.
- **Release.** README drops the `auri:managing-workers` skill line (the readme-coverage test) and names the pinned
  rules. CHANGELOG `## Unreleased` `### Removed` the skill and `### Changed` the pinned rules. That makes a MINOR
  release at landing.
- **Docs.** `managers/design.md`: § Worker rules and manager posts and a new line in § Roles and links, saying the
  manager rules are pinned and where they live.
GIVEN a manager row WHEN its process starts THEN its instructions hold `rules/manager.md`'s text
GIVEN a worker of a manager WHEN its process starts THEN its note holds `rules/worker-of-manager.md`'s text and no skill name
GIVEN a plain worker WHEN its process starts THEN neither file's text is in its instructions
Tests:
- `worker-note.test.ts`: the note's rows gain the file text.
- `hooks.test.ts` and `stop-reports.test.ts`: the note text, in their existing rows.
- `role-notes.test.ts`: the tagged message carries both texts.
- A start-level test pins the manager reader: manager row → text, other row → null.
Done when:
- typecheck, lint and the tests above pass
- `npm test -- scripts/readme-coverage.test.mts` passes
- `grep -rn "managing-workers" src agent-plugin README.md docs/features/managers` finds nothing
Commit: one commit in each repo.

## Proof

Commit d8d84e6c0, aa3896b6a (ai) · proof: Diff read: rules/manager.md and rules/worker-of-manager.md present, start.ts reads both; wave typecheck 0, lint 0; managers tests + readme-coverage + agent-plugin 627 pass; recall hook 9 pass; managing-workers grep clean over src, agent-plugin, README, docs/features/managers. · concerns: A missing pinned rules file is only logged; worker-note lines overlap worker-of-manager.md; ai mentions of auri:managing-workers left in wigley-harness/docs/features/followups/manager-facts.md and a benchmark record
