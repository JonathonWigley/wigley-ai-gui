# 11 — Doc re-read

Status: done
Type: Task
Rung: standard · doc-only, prose checked against committed code
Wave: 11 · Depends on: 15, 16, 17, 21, 18, 19, 20, 22, 23, 24, and 09 (the look the user signed off), 10 (the README, AGENTS.md and skill it checks the docs
      against), 13 (the stop report the design doc gains), 14 (the model and effort the design doc states)
Plan: [plan.md](plan.md)

Files:     modify `docs/features/managers/design.md` · modify `docs/features/session-groups/design.md` · modify `docs/keymap.md`
           · modify `docs/features/followups.md` · modify `docs/features/session-popups/design.md` · modify `docs/features/chatroom/design.md`
Consumes:  the committed code of 01 to 10, 13 and 14
Produces:  docs that state the built code
Decisions: each doc written ahead (commit `7bdfd445`) is a hypothesis until this task reads it against the code
           (`wigley:writing-for-agents` § Doctrine before code) · the follow-up in step 5 is Ruling R6 · write in
           Simplified Technical English

Steps:

1. Read each doc in Files line by line against the committed code: names, signatures, keys, texts, slots, events,
   behaviour. Fix every stale line.
2. Drop every "planned in `managers`, not built yet" mark and the design doc's Status line's "Planned" wording; the
   Status names the built files.
3. `docs/features/session-popups/design.md`: add that a popup holds several forms one at a time, with the status
   `<status> · <n> more`, and that a form can show in a session other than its owner.
   `docs/features/chatroom/design.md`: check the board's `manager` bullet task 08 added against the code.
4. Any decision the run's Rulings changed goes into the design doc's Decisions. These plan rulings change
   `docs/features/managers/design.md` as written ahead:
   - § Commands and keys: `managers.attach` takes `''` for the picker and `'none'` to detach. (The order "target,
     else the caller, else the row in focus", Ruling R1, is in the doc already.)
   - § Roles and links: a link also ends at `sessions.closed`; the toast text is
     `Manager "<title>" ended: <n> workers back in their projects`.
   - § Forms through a manager: the saved field is `answered_by` (`'user'` or `'reviewer'`), and the hand-off's
     pointer to `auri:managing-workers` comes from the route's `reviewNote` (Ruling R2).
   - A new bullet or section for the worker stop report (Ruling R9), as task 13 built it.
   - § Forms through a manager, as tasks 16, 17 and 21 built it: the hook points `before-user`, `after-user` and
     `worker-turn-end`; the switch as a line in the `before-user` hand-off; `answer_round` refusing only `approves`
     items; the user's answers held at the manager, then `release_round` or `return_round` with a callout per item.
     Lines 8, 84 and 86 (the one-line copy) are known stale.
   - A section "Clear and make with no Allow" (task 18): a manager's main agent runs its own worker's plan-ready
     `auto` action with no Allow; every other risky command still asks.
   - A section "Closing a worker" (task 20), as task 20 built it.
   - A section "Worker rules and manager posts" (tasks 22, 23): the worker note and `set_worker_rules`, carried at
     every process start, a change sent to a running worker at once and to a resting one at its next turn start; a
     manager's post reaching its worker, or another manager, whole and at once; a worker's question, blocker or
     handoff to its manager arriving the same way (task 24). In `agent-plugin/skills/managing-workers/SKILL.md`
     § Posts and reporting lines and § Working for a manager, add that line too (task 24 left that file to task 20). Point to
     `docs/features/chatroom/design.md` and `docs/features/agent-chat/design.md` for the mechanics rather than
     repeat them.
5. `docs/features/followups.md` (Ruling R6): add one item to § Code cleanup, in the file's item format (a bold title,
   an *agent-ready* mark, one paragraph): **One owner-title helper in sessions main** — forms, primer and the audio
   picker each write the owner-title rule `editableTitle(titles) || label || id` for the `Form from <owner>` label;
   a `SessionsMainExports.title(id)` helper would hold it once.
   Add a second item, under the section for new features in the file's format (Harness 3588, which gave it to task
   10; 10 does not list this file): **A manager control panel** — one place in a manager's session to see and steer
   its workers (state, forms waiting, rules), beyond the side bar rows.
6. `docs/keymap.md`: the keys `<Leader>bm`, `<Leader>ba`, `<Leader>bf` and `za` are still marked planned; state them
   as built, read against the managers and sessions manifests.

Done when: no doc line contradicts the code; `grep -rn "not built yet" docs/features/managers/design.md docs/features/managers/mock.md docs/keymap.md docs/features/session-groups`
           prints nothing (the plan folder `docs/features/managers/plan-managers/` is left out: its task files quote
           the phrase)
Commit:    one commit for the group

## Proof

Commit 3ac5d975 · proof: Diff read; Done-when grep prints nothing; turn-end and the absent reviewNote field checked against src/contracts/presenter-route.ts and src. · concerns: The plan named worker-turn-end and a route reviewNote field; the code has turn-end and no such field, and the docs state the code. keymap, session-groups and chatroom docs already matched.
