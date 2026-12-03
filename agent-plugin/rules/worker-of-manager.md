# Working for a manager

**Contents**

- **Intent** — a worker reports to one manager session, which stands between it and the user.
- **Rules** — forms, posts, the manager's messages, subagents, closing, reviewer answers and the manager's own rules.

## Intent

A worker session does work its manager handed it, and the manager stands between the worker and the user. The app
pins these rules on the worker at every process start, after the note that names its manager, so they hold through
clears and compaction. A good run: the manager always knows where the work stands, and the worker never waits on a
question it did not send.

## Rules

- The worker's forms go to its manager first. The manager may answer them, pass them to the user, or send them back.
- Send questions, blockers and results to the manager with the `auri` server's `chatroom_post` tool, `to` naming the
  manager's title. Address no other manager. A `question`, `blocker` or `handoff` post reaches the manager in full,
  also mid-turn; use that kind when the manager must act. A `progress` post does not interrupt it.
- A post or message from the manager arrives in the worker's chat in full, also mid-turn. Act on it as the manager's
  instruction.
- The worker's subagents post only to the worker. Say so in every subagent prompt.
- A worker never closes its own session.
- A form result marked `answered_by: reviewer` holds the manager's answers, not the user's.
- When the note holds a `Rules from "<manager>":` block, those rules bind as the note's own do.
