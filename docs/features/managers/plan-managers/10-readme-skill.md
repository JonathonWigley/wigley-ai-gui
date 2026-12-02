# 10 — README, changelog, AGENTS.md and skill

Status: done
Type: Batch
Rung: hard · writes the skill a manager agent follows, which steers how forms reach the user
Wave: 9 · Depends on: 15, 16, 17, 21, 18, 19, 22, 23 (the new tasks; task 20 runs after this task and adds its own skill section and CHANGELOG line; see the Run log rulings from Harness 3538–3653), and 04 (the popup queue the changelog and AGENTS.md describe), 06 (the tools the skill teaches),
      07 (the commands and keys the README and skill name), 08 (the board field the skill names), 13 (the stop report
      the skill's "When a worker stops" section reads), 14 (the model and effort settings the skill names; 14 also
      edits `README.md` and `CHANGELOG.md`)
Plan: [plan.md](plan.md)

Files:     modify `README.md` · modify `CHANGELOG.md` · modify `AGENTS.md` · create `agent-plugin/skills/managing-workers/SKILL.md`
Consumes:  the committed code of 01 to 08, 13 and 14; the stop report text pinned in 13 (`stopReportText` in
           `src/plugins/managers/main/stop-reports.ts`) ← 13; the hand-off text and the tools' descriptions pinned in
           06 ← 06
Produces:  `auri:managing-workers` (the skill folder `agent-plugin/skills/managing-workers/`)
Decisions: the README and changelog rules are the repo's `AGENTS.md` § README, changelog and boundary · the skill is
           written to `wigley:writing-for-agents` (read its `SKILL.md` from
           `/Users/jonathonwigley/Documents/ai/wigley-ai-marketplace/plugins/wigley/skills/writing-for-agents/`) · no
           file names a user, a machine path or a `wigley:` skill (the boundary scan)

Items:

1. **README.md** — add the commands and keys `<Leader>bm`, `<Leader>ba`, `<Leader>bf` and `za`, and the skill
   `auri:managing-workers`, each in backticks, in the sections that list their kind. Task 06 added the rows for
   `pass_round` and `answer_round` and the tool count, task 07 the rows for `managers` and `managers.layout`, and
   task 14 the settings `managers.model` and `managers.effort` in that row (plan decision "Changelog and README per task", Ruling R3): read them and add no second row. Run the README
   coverage test (`scripts/readme-coverage.test.mts`). Tasks 17, 21 and 23 added the rows for `release_round`,
   `return_round` and `set_worker_rules`: add no second row.
2. **CHANGELOG.md** — under `## Unreleased`, `### Added`: one line each for manager sessions and the Managers
   section; worker forms reaching the user through the manager (the Answers forms switch, the hand-off, the
   `at manager` activity); the board's `manager` field; the worker stop
   report to its manager. Under `### Changed`: a session's popup queues several forms. Task 01's `start_session`
   line, task 02's side bar sections line, task 03's `answered_by` line, task 06's `pass_round` and `answer_round` line and task
   14's model and effort line are there already: repeat none of them (Ruling R3, ruling C12). The nested, foldable side bar
   sections (`za`) are task 02's line, so this item adds none for them. Tasks 17, 18, 21, 22 and 23 added their own
   lines (held answers, `release_round` and `return_round`, clear-and-make with no Allow, manager posts, worker
   rules). Read `## Unreleased` first and add a line only for a change it does not name yet: the slim worker rows
   (15) and the chatroom's reporting lines (19, a post outside the sender's line is refused and names who to send it
   to) when no line covers them.
3. **AGENTS.md** — in § Architecture's listing: a `managers/` entry in the plugin list (its manifest, contract, main,
   page and layouts, and `docs/features/managers/design.md`); in the `sessions/` entry, the top and nested sections,
   folding, `setRowTag`, `rowInFocus`, the presenter route and `closeRefusal`; in the `src/shared` `agent-forms/`
   entry, the routing seam, `presenter-routing.ts` and the owning and presenting sessions; in the `forms/` entry, the
   review hold and the two tools; in the chat entry, `startedBy` and `pickControl` (task 14); in the `managers/`
   entry, also the worker stop report (`main/stop-reports.ts`, task 13), the manager controls
   (`main/manager-controls.ts`, task 14), the settings `managers.model` and `managers.effort`, the hook behaviours
   (`main/hooks.ts`, task 16: the hook points `before-user`, `after-user` and `worker-turn-end`), the clear-and-make
   exemption (`main/make-exemption.ts`, task 18) and the worker note and rules (`main/worker-note.ts`,
   `main/link-notes.ts`, `main/rules-tool.ts`, task 23); in the chat entry, also `addRowInstructions` (task 23); in
   the `agent-commands/` entry, `addRiskyExemption` (task 18); in the `forms/` entry, also held answers,
   `release_round` and `return_round` and the item callout (tasks 17, 21); in the `chatroom/` entry, the reporting
   lines (`main/reporting-lines.ts`, task 19) and the whole-message delivery of a post along a reporting line
   (`main/delivery.ts`, task 22). In § Architecture "A session popup", that a popup
   holds several forms one at a time. In § Running and testing, the list of self-test scripts gains
   `src/plugins/sessions/main/selftest-nesting-script.ts` and `src/plugins/managers/main/selftest-script.ts`, and
   forms' script its group `presenter route`, in the list's own format. Each entry is read from the committed code.
4. **`agent-plugin/skills/managing-workers/SKILL.md`** — frontmatter `name: managing-workers` and a description that
   fires when a session is a manager or receives a worker's form hand-off. The body holds:
   - the intent: the manager stands between its workers and the user, so the user hops between fewer sessions; it
     improves recommendations and answers nothing on its own
   - starting workers: `start_session` links each new session as the manager's worker; `managers.attach` (through
     `run_command`) links an existing one; `chatroom_board` shows each worker's state, branch and claims
   - a form hand-off: read every item; check each recommendation against what the manager knows of the work and the
     user's goals; change a recommendation or its rationale only with a reason the user can read; call `pass_round`
     with the changes, or with no items when every recommendation stands
   - answering (Harness 3464 Q1 and 3538 Q3, in the Run log's Rulings): the manager answers through `answer_round`
     every unblock or approval item that has no `approves` choice, and reports each answer to the user; it answers
     only the items it is sure of and passes every item it holds medium or high uncertainty on; `answer_round`
     refuses an item with an `approves` choice, which always goes to the user, pre-filled with the manager's pick when
     it passes the form. Design and scope questions it answers only while the Answers forms switch is on (the
     hand-off's switch line says which); otherwise it passes them. The switch is the user's to set: when the user says
     to answer (or to stop), the manager runs `managers.toggleAnswers` through `run_command`, and never on its own
     initiative
   - the user's answers come back (rule 10, the `after-user` stop, tasks 17 and 21): the user's answers to a form the
     manager passed stop at the manager first. The manager reads them, then calls `release_round` to send them on to
     the worker unchanged, or `return_round` to reopen the form for the user with a callout on each item it
     questions, saying why
   - reporting lines (task 19): a manager posts to its workers, other managers and the user; a worker to its manager
     and to workers of the same manager; a subagent only to the main agent that started it. The chatroom refuses any
     other post and names who to send it to
   - tagging: when the user asks it to manage, the session runs `managers.toggleManager` through `run_command`
   - the answer copy: a line saying the user answered; the manager acts on it as the user's decision for that worker
   - a result marked `answered_by: reviewer` is the manager's own answer, never the user's (Ruling R2)
   - a section "When a worker stops" (Ruling R9): the app sends the stop report task 13 pins (`Worker "<title>" …
     finished its turn.` or `… its process ended.`, with the last lines of its reply). The manager reads the lines,
     then does one of two things: when the worker can go on without the user, it nudges the worker with
     `run_command` `chat.sendTo`, arg `{ sessionId: "<worker id>", text: "<what to do next>" }` (ruling C2: the
     command sends through chat's `send`, so it starts a worker whose process ended and queues behind a running
     turn; `chatroom_post` does not, since the chatroom wakes only a running session, for a `question`, `blocker`
     or `handoff` that names it); when the worker needs a decision only the user can make, or `chat.sendTo`
     refuses the worker (`no chat session`: a connected terminal row), it asks the user with its own form
     (`ask_round`), and the manager's row shows `needs you`. When the worker's work is done, it goes on to
     follow-ups (next point). No report comes while the worker owns an open form, nor while the manager's process is
     at rest.
   - follow-ups (the user's rule): a manager's work has no fixed end; it runs until its feature is truly done, or
     for ever for an ongoing effort. On each worker `result` or finished stop report, the manager reads the follow-ups
     that worker wrote and the project's backlog files (the `auri:backlog-format` skill names them), suggests the next
     ones to take up in a form to the user, and starts a worker for each one the user approves
   - a section headed "Working for a manager" (task 23; the fixed worker note points to it by this heading): for a
     worker session. Its forms go to the manager first; questions, blockers and results go to the manager by
     `chatroom_post` with `to` naming it; posts from the manager arrive in the worker's chat in full, also mid-turn
     (task 22), and are the manager's instructions; its subagents post only to it; it never closes its own session.
     Read the note's "Rules from" block, when present, as binding
   - setting worker rules (task 23): the manager calls `set_worker_rules` with the rules every worker must carry
     through clears and compaction (how to route questions, review findings and pushes); the text replaces the last
     one, an empty string clears it, and it reaches running workers at once and others at their next start
   - posts to a worker (task 22): any kind of post the manager sends its own worker, by `to` or in the worker's own
     thread, reaches the worker in full and at once, also mid-turn; so does a post to another manager by `to`
   - a section headed "Decisions the user made" that holds one line: a permanent store of the user's decisions is
     not built yet; until it exists, the manager reads the user's earlier answers from its own conversation
   - model and effort: a manager runs on the `managers.model` and `managers.effort` settings, set when it is tagged
     (task 14; a session tagged mid-turn takes them when that turn ends, and a session with no controls yet takes
     them when its process first reports them and its turn ends); the user changes them with the normal pickers
   - moving a worker from plan to make (Harness, message 3429; the user's rule): when a stop report's workflow line
     names a Large workflow at its plan-ready stage, the manager runs that workflow's clear-and-make action on the
     worker: `run_command` with the command `workflow.<actionCommandShortId(workflow id, 'clearAndMake')>` and
     `session` the worker's row id. The command runs with no Allow when the manager's main agent runs it on its own
     worker at plan ready (task 18; the reply reads `Ran <id> with no Allow: <reason>.`); any other risky command
     still asks the user.
   - the decisions ledger (session "Decisions Store", chatroom message 69): when its `decision` command list is final
     before this task starts, the section "Decisions the user made" holds recall steps 1–4 of that message against
     the posted commands, in place of its one placeholder line.
   Run the README coverage test again after the skill exists.

Tests:     `scripts/readme-coverage.test.mts` passes; `npm run lint` (boundary and changelog checks) passes
Done when: both pass; each item's text matches the committed code
Commit:    one commit for the group

## Proof

Commit a0c87d0c · proof: Diff read: skill read whole against the tools and texts; readme coverage 240 passed; styles, changelog and boundary checks pass. · concerns: npm run lint's layer check fails on files this run added (agent-form-fakes.test-support.ts imports src/contracts; forms start.test.ts imports chat contract; managers page start.test.ts imports the fakes): fix at the gate; oxfmt may reflow AGENTS.md and README lines (lint:fix at the gate).
