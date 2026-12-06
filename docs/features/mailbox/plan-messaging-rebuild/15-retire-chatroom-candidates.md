# 15 — Retire the chatroom-era learning candidates

Status: done
Type: Batch
Rung: hard · ledger edits through the ledger's own `reject` command and frontmatter wording, no code, but the re-sweep's unlisted hits are judged by the rules below
Wave: 6 · Depends on: none (it runs last so no retro run during the build adds occurrences to these candidates after they are retired)
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-agents/learning/candidates/chatroom-skill-names-post-cap.md`
- modify `wigley-agents/learning/candidates/chatroom-same-title-target-by-id.md`
- modify `wigley-agents/learning/candidates/chatroom-message-id-any-room.md`
- modify `wigley-agents/learning/candidates/stopped-session-resume-via-sendto.md`
- modify `wigley-agents/learning/candidates/peer-answer-wakes-asker.md`
- modify `wigley-agents/learning/candidates/chatroom-is-agent-only.md`
- modify `wigley-agents/learning/candidates/worker-forms-route-to-manager.md`
- modify `wigley-agents/learning/candidates/worker-brief-peer-posts-via-manager.md`
- modify `wigley-agents/learning/candidates/peer-session-handle-lookup-script.md`
- modify `wigley-agents/learning/candidates/handoff-sent-to-peer-session.md`
- modify `wigley-agents/learning/candidates/manager-noop-wake-kept-out-of-chat.md`
- modify `wigley-agents/learning/candidates/manager-stop-report-skips-waiting-worker.md`
- modify `wigley-agents/learning/candidates/manager-not-woken-by-waiting-turn-ends.md`
- modify `wigley-agents/learning/candidates/manager-answer-reaches-worker.md`
- modify `wigley-agents/learning/candidates/finished-run-reports-to-requesting-session.md`
- modify `wigley-agents/learning/candidates/coordinator-question-asks-coordinator.md`
- modify `wigley-agents/learning/candidates/feature-plan-reads-peer-board-first.md`
- modify `wigley-agents/learning/candidates/worker-gated-approval-in-own-approves-round.md`
- modify `wigley-agents/learning/candidates/gui-status-card-designed-from-state-table.md`
- modify `wigley-agents/learning/candidates/manager-nudges-worker-stopped-before-next-step.md`
- modify `wigley-agents/learning/INDEX.md` (rewritten by `ledger.py index`, never by hand)

Paths are relative to the `ai` worktree `/Users/jonathonwigley/Documents/.worktrees/ai-messaging-rebuild`. Below,
`LEDGER` is `python3 /Users/jonathonwigley/Documents/.worktrees/ai-messaging-rebuild/wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py`
and `ROOT` is `/Users/jonathonwigley/Documents/.worktrees/ai-messaging-rebuild/wigley-agents/learning`; the format
reference is `wigley-ai-marketplace/plugins/wigley/scripts/factory/README.md` (statuses, `reject`, `index`).

Consumes: the mailbox and board specs, `docs/features/mailbox/design.md` and `docs/features/board/design.md` in the
app worktree (written ahead).

Produces: nothing another task uses.

Retro runs keep adding candidates during the build: at plan time, `manager-check-m40-reads-handoff-answer-notice` and
`deferred-tool-schema-before-call` were new since the list below was drawn. Before the first edit, re-sweep with
`grep -ilE "chatroom|chat\.sendTo|chatroom_post|stop notice|stop report" ROOT/candidates/*.md` (bare `notice` matches
every "Decided notice"). Judge each hit not listed below
by the same rules as the listed ones, and add the ones that are retired to this group's edits and its Proof.

Decisions:
- **Retire by `reject`**, one call per slug: `LEDGER reject <slug> --root ROOT --reason "<reason>" --tier notice`.
  `reject` closes an open candidate (`watching`, `carded` or `committed`), malformed or not, and stamps
  `reject_reason` and `closed_at`. `--tier notice` because the plan, not the weekly review, closes them: the review's
  `queued` list then shows each close to the user, who can overrule it there (a rejected slug never reopens: `ledger.py
  reopen` takes only a stale one, so an overruled slug comes back as a new candidate). `reject` over `promote`:
  the chatroom stays live until the install, so a retro run in between may meet the same pain again, and an archived
  `rejected` slug records nothing (retro SKILL.md step 4), where an archived `promoted` one would spawn a new
  candidate against the spec.
- **No `archive` run.** `ledger.py archive` also stales unrelated watching candidates; the next retro run archives
  the closed ones as it always does (retro SKILL.md step 4).
- **Reasons**, verbatim (spec = `wigley-ai-gui docs/features/mailbox/design.md`; D55 scrapped the chatroom):

  | Slug | `--reason` |
  |---|---|
  | `chatroom-skill-names-post-cap` | chatroom and its 1500-char post cap deleted (D55); the mailbox body cap is mailbox.bodyCap, 32,000 by default, and send_message's refusal names it (spec § The model, § The agent's tools) |
  | `chatroom-same-title-target-by-id` | chatroom deleted (D55); send_message resolves a title across projects, refuses one held by two live sessions listing the candidates, and takes a row id (spec § The model, Session address) |
  | `chatroom-message-id-any-room` | chatroom rooms deleted (D55); mailbox ids are one sequence for the whole app, so read_messages and replyTo take an id alone (spec § The model, Ids) |
  | `stopped-session-resume-via-sendto` | chat.sendTo deleted (D55); a mailbox interrupt message starts a resting session's process and waits for a user-stopped one (spec § Delivery, The recipient's state) |
  | `peer-answer-wakes-asker` | chatroom WAKING_KINDS deleted (D55); an answer is delivered as interrupt, which wakes an idle or resting asker (spec § Delivery, The policy) |
  | `chatroom-is-agent-only` | chatroom deleted (D55); the mailbox carries only agent and app messages, nobody writes to you, and the user's words stay on chat's path (spec § What it is, § App senders) |
  | `worker-forms-route-to-manager` | chatroom deleted (D55), and the settled design goes the other way: a worker asks the user only through its own ask_round forms, which its manager reviews (spec § App senders, form-handoff) |
  | `worker-brief-peer-posts-via-manager` | chatroom deleted (D55); send_message enforces the reporting lines and its refusal names whom to write to, and workers of one manager now write to each other directly (spec § Reporting lines) |
  | `peer-session-handle-lookup-script` | peer delivery by Claude Code SendMessage rejected for sessions; send_message addresses a session by its side-bar title (spec § The model, § Rejected) |
  | `handoff-sent-to-peer-session` | peer delivery by Claude Code SendMessage rejected for sessions; a handoff to another live session goes by send_message, which always arrives (spec § The model, § Rejected) |
  | `manager-noop-wake-kept-out-of-chat` | chatroom wakes and chat notices deleted (D55); a delivered message draws nothing on a manager's chat-only row (spec § What the user sees) |
  | `manager-stop-report-skips-waiting-worker` | chat stop notices deleted (D55); a worker stop while its own subagents or tasks run is a record-only worker-stopped event (spec § Delivery, The policy) |
  | `manager-not-woken-by-waiting-turn-ends` | chat stop notices deleted (D55); a worker stop that waits on its own lanes is record-only and never wakes the manager (spec § Delivery, The policy) |

- **Kept**, since their job outlives the chatroom; each summary or home that names a deleted chatroom artifact is
  re-expressed by hand in the frontmatter, occurrences and draft text left as written:

  | Slug | Edit |
  |---|---|
  | `manager-answer-reaches-worker` | `summary`: "When a worker's stop event waits on the manager's call, the manager sends that answer to the worker with send_message in the same turn, not only in its own reply" · `home`: "wigley-ai-gui agent-plugin/rules/manager.md (worker stops)" |
  | `finished-run-reports-to-requesting-session` | `summary`: "When a run started from another session's brief finishes, send a result message to each session that briefed it or builds on it, and ask whether it needs anything more" · `home`: "wigley-ai-gui agent-plugin/skills/mailbox/SKILL.md" · `draft_target`: `none`, its `draft_hash` line removed (its target, the chatroom skill, is deleted) |
  | `coordinator-question-asks-coordinator` | `summary`: "through the chatroom" becomes "with send_message" |
  | `feature-plan-reads-peer-board-first` | `summary`: "read the chatroom board" becomes "read the board (read_board)" |
  | `worker-gated-approval-in-own-approves-round` | `summary`: "rather than a chatroom question" becomes "rather than a question message" |
  | `gui-status-card-designed-from-state-table` | `summary`: "peer chatroom traffic" becomes "peer messages" |
  | `manager-nudges-worker-stopped-before-next-step` | `home`: "wigley-ai-gui agent-plugin/rules/manager.md § When a worker stops" (its skill `auri:managing-workers` is gone); "stop report" in `summary` becomes "stop event" |

- **Kept unchanged**, naming the chatroom only in occurrences or body text, whose rules are not about it:
  `deferred-tool-schema-before-call`, `different-architecture-built-fresh-not-morphed`,
  `replacement-designed-from-research-not-predecessor`,
  `research-finding-found-wrong-withdrawn`, `search-app-commands-before-saying-cannot`, `size-make-skill`,
  `wait-on-state-not-timer`, `waited-loop-rule-no-op-test`, `open-session-hooks-run-clone-path`,
  `partial-list-rule-shortened`, `plan-reader-moved-hook-path-live-sessions`, `make-prereq-plan-peer-check`,
  `manager-adds-input-before-relaying`, `manager-check-m40-reads-handoff-answer-notice` (task 14 leaves its forms
  check alone; task 07 decides the notice it reads).
- **Concurrent retro runs.** Retro runs on `main` keep appending occurrences to these files until the merge. At the
  merge, a conflict in a candidate file takes `main`'s occurrences and this task's frontmatter; `INDEX.md` is never
  merged by hand: re-run `LEDGER index --root <the merged tree's learning folder>` and commit its output.

GIVEN the thirteen retired slugs WHEN `LEDGER index --root ROOT` runs THEN `INDEX.md` lists each under `## Closed`
as `rejected` with its reason, and none under `## Open` or `## Carded`.

Tests: none — ledger data, no code (`wigley:writing-tests` § What earns neither). The ledger's own refusals are the
check: `reject` prints `rejected` per slug and refuses anything else.

Done when: every `reject` printed `rejected`; `LEDGER index --root ROOT` ran and its `## Malformed` table names none of the
edited slugs; `grep -l "^status: rejected" ROOT/candidates/<each retired slug>.md` lists all thirteen; the edits
are committed with `INDEX.md`.
Commit:    one commit for the group

## Proof

Commit ai 474a407a3 · proof: 13 candidates rejected via reject --tier notice; 7 kept reworded; INDEX.md rebuilt: 0 malformed, none of the 13 under Open or Carded · concerns: the 13 sit under ## Held as rejected until the next retro archive; three kept candidates' drafts quote chatroom-era manager.md wording; two kept candidates name the removed managing-workers skill in home
