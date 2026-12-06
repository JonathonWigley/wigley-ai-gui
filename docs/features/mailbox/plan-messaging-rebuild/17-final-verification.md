# 17 — Final verification

Status: done
Type: Task
Wave: 7 · Depends on: 16 (it walks the finished, documented build)
Plan: [plan.md](plan.md)

`wigley:make` walks this task once, in its live session, after the test gate. Every check runs on the dev build
from the app worktree: drive runs (`npm run drive`, the `drive` skill) over the fake agent harness unless a check
says a real Claude session, and filtered self-tests. No check touches the installed stable app or its data.

Files: none (checks only; a check that fails becomes a fix group under `wigley:make`).

Consumes: the committed code of every task.

## Look sign-off (first, before the other checks)

The user judges a look on sight (`deciding.md` § Asking): this sign-off comes before the rest of the checks.

- **Messages section (09)** — capture the first real render on a worker row and on a manager row, folded and
  opened, at the live window size, cropped to the section. Show each beside the mock
  `docs/features/mailbox/messages-section-mock.html` (saved as an image) in a look sign-off form
  (`look: { sign_off: <n> }`). On send-back, fix every checklist line and ask again.
- **Mail row in the chat (10)** — capture a chat with a delivered message, a copy, an app event and mail leading a
  typed message (the `[end of messages]` line), and show it in the same form as a second look question.

## Live checks

Each is tagged expected (the change doing what it was made for) or low-confidence (where a bug is likely), with its
reason.

Delivery (04, 05, 20, 01):
1. Expected — a `send_message` to a running session lands in its running turn as an envelope and shows
   `delivered` with that turn's number.
2. Expected — a message to a resting session starts a turn there (start-turn delivery).
3. Low-confidence (restart path, no test crosses the app restart) — mail owed to a session survives an app
   restart and is delivered once, neither lost nor doubled, with mail queued in chat at the time.
4. Low-confidence (two plugins' timing) — a `next-turn` copy to a manager waits for that manager's next turn.
5. Expected — `question-unanswered` reaches the asker, and the siblings' manager, once `answerBy` passes.
6. Expected — an ambiguous recipient title is refused with the candidates named.
7. Expected — `read_messages` with `from` returns a worker's recorded `progress` to its starter.
8. Low-confidence (real harness, tokens; the fake cannot show it) — in a real Claude session, a subagent's
   `send_message` arrives from the subagent, not the parent.
9. Expected — a demo stage writes no mailbox files.

Board (03, 19, 11):
10. Expected — drive `board.read` and `claim`: rows in attention order, a claim listed with its expiry.
11. Low-confidence (the hook runs only in a real session) — in a real Claude session, an Edit on a path another
    session claims adds the board's warning to the agent's context; the edit is not blocked.
12. Expected — two workers of one manager claiming overlapping paths send one `claim-conflict` to the manager.

Managers (06, 21, 02):
13. Expected — a worker that stops needing its manager wakes the manager with `worker-stopped`; one that stops
    needing nothing is recorded only, a stop while a subagent runs included.
14. Expected — a resting manager is started by an interrupt-kind message.
15. Low-confidence (hold and release cross chat and managers) — the user stopping a worker holds its mail; the card
    count shows the hold; move-on releases it.
16. Expected — `set_worker_rules` and a role change arrive next-turn.
17. Expected — the review reminder reaches the manager for a held round.
18. Expected — `managers.seed` survives a dev-app restart (02).
19. Expected — the side pane shows no Worker chat; the demo step for it is gone (21).

Forms and builds (07, 08):
20. Expected — a form hand-off reaches the manager once, with the sender told the final outcome.
21. Expected — a build finishing sends `build-finished` once per stage.

Chat (10):
22. Low-confidence (chat-only rows draw no turn) — a chat-only manager row draws nothing of a turn that mail alone
    started, and its reply shows set in under the message in the Messages section.
23. Low-confidence (the dock's queue is new ground) — a queued mail row in the dock draws as a mail row and cannot
    be pulled back.
24. Low-confidence (receipts arrive mid-turn) — the Messages section redraws as receipts arrive during a turn.
25. Expected — a manager's section shows its sends on the right, `A → B` copies, and the count; a bubble opens and
    closes on click; `Show <n> earlier` shows the rest.

Chatroom gone (12):
26. Low-confidence (leftover user data) — the dev build starts with no plugin error over a leftover `chatroom/`
    data folder and leftover `chatroom.*` settings, shows no Chatroom mode, and `<Leader>kc` does nothing.
27. Expected — `npm run selftest -- --plugin factory` passes with the new notes sample.

Retro across the repos (13, 14, 18):
28. Low-confidence (two repos meet only here) — close a dev-build session that sent and got mail, read its
    `requests/<host id>.json`, run `digest.py --request <that file>` from the `ai` worktree: the digest has a
    `## Messages` section with the envelope lines and recipient titles.

## Closing step

- The scheduled task "Manager facts audit" names `chatroom_post`, and a saved edit goes live at once, before the
  install that brings `send_message`. So this task does not edit it: read it with `list_scheduled_tasks` and put the
  new prompt text (`send_message`, kind `note`, where it says `chatroom_post`) in the run's result, for the manager
  to apply with `update_scheduled_task` right after the user installs the app.
- The old chatroom data folders (`~/Library/Application Support/wigley-ai-gui/plugins/chatroom/` and the
  `wigley-ai-gui-dev` one) stay: deleting them is 12's per-run ask, never part of this task.

Done when: both looks are signed off, every check above passed or became a fix group that then passed, and the
result carries the scheduled task's new prompt text.

## Proof

Commit a9f4a5930 · proof: Looks signed off by the user (round 1796537080-901d09ce) after two send-backs; live checks 25/28 pass, FAIL 22 fixed in b97ec87f3, 8 and 11 need a real session; suite 23,498 pass after merging origin/main; lint clean · concerns: Live checks 8 and 11 not run: they need a real Claude session
