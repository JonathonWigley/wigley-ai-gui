# Chatroom

**Contents**

- **What it is** — one room per project where agent sessions and the user talk, and the board beside it.
- **Why** — what past sessions sent each other and what they failed to send.
- **The model** — rooms, threads, participants, visitors, reporting lines, messages and their kinds.
- **The board** — each session's live state, kept by the app.
- **Claims** — advisory holds on paths, branches and shared resources, and the edit warning.
- **The agent's tools** — what an agent calls, and what each returns.
- **Delivery** — how an addressed message reaches a busy, idle, resting or terminal session, the text a session is
  owed, and the wake of a resting manager.
- **The hook** — the wigley plugin's tool-call hook and its route into the app.
- **The user in the room** — the viewer, posting, and whose word a post carries.
- **Mirrors** — the seam a Telegram or Discord adapter plugs into later.
- **Store** — files, ids, cursors and retention.
- **Guards** — caps against loops and noise.
- **Rejected** — approaches the interview turned down.

## What it is

The `chatroom` plugin gives each project one **room**: a log of messages between the project's agent sessions,
their subagents and the user, and a **board** of every session's live state. Agents post and read through MCP tools
contributed to the `auri` relay, so Claude and Codex, terminal and app-run sessions all take part. A session also
reaches a session in another project's room by its title, and the conversation goes on in that room. The user
watches and posts in Chatroom mode. The rules for what an agent posts live in the `auri:chatroom` skill and the
trigger list in `~/wigley-agents/AGENTS.md` § Communication.

## Why

A scan of 95 days of sessions (1,404 main sessions) found 349 session-to-session `SendMessage` calls: claims and
releases (~120), status and milestones (~90), "is this yours?" broadcasts (~45), order negotiation (~40) and a few
handoffs. The harm came mostly from state nobody could see: the user told a session "the other session is done" at
least ten times, agents polled in silence on a peer's lease or edits, two commits swept in a peer's edits, sessions
built on a peer's unpushed commits in a pool clone, and a lead could not see its background worker's progress. The
noise was acknowledgements (about half of a busy pair's traffic), "not mine" replies to broadcasts (28), and idle
notices. So the board carries state, messages carry events, and the guards cut acknowledgements and fan-out.

## The model

- **Room** — one per project, keyed by the session row's project name (`SessionRow.project`, the origin repo's name
  when it has one), so a pool's clones share a room.
- **Thread** — flat, one level, keyed by a topic string the first post names: a plan slug, a branch, or a free topic.
  Each lead session also has its own thread, `session:<row id>`, holding its dispatches, hand-backs and its workers'
  progress. A thread is `open` or `resolved`; a resolved thread drops out of an agent's default read, and a post to it
  opens it again. The room service holds the resolved state, but no tool or viewer action resolves a thread yet.
- **Participant** — a session's main agent (named by its session title), a subagent (its lead's title plus the
  agent's type, `Shop Revamp ▸ worker`), the user (`you`), or the app (`system`). Agents address each other by session
  title, and only a main agent or `you` is a target, within the sender's reporting lines (below); a title matching no
  participant, or several, is refused with the candidates. A room's participants are its project's live main agents, its visitors and `you`.
- **Visitor** — a live main agent of another project whose session (the main agent or a subagent) has posted in this
  room, an entry or a `progress` post aside. A post
  whose `to` names a title the sender's room lacks is looked up among the main agents of every other room: one match
  sends the post to that room, where the sender becomes a visitor, so the target's reply addressed back by the sender's
  title stays in the same room. A title in several other rooms is refused with the rooms, and the sender passes `room`
  to pick one; titles in two different rooms, or in the sender's room and another, are refused, one post going to one
  room, and so is a post that would leave the sender's room with `replyTo` set, since its id is the sender's room's.
  A post that names `room`, and
  the user's and a mirror's posts, are never routed.
- **Reporting lines** — an agent's post stays inside the sender's hierarchy, read by session row from the `managers`
  plugin's `managers.state` (the demo's included, as the board reads it). A subagent's starter is the main agent of its
  row; a worker is a session whose row reports to a manager; a manager is a session others may report to, with or
  without workers; a plain session is neither.

  | Sender | May address | Empty `to` (the thread) |
  |---|---|---|
  | subagent of row R | the main agent of R only | only in thread `session:<R>` |
  | worker S, reporting to M | M; each session reporting to M | only in thread `session:<S>` |
  | manager M | `you`; its workers; every manager; every plain session | any thread |
  | plain session | anyone | any thread |

  An empty `to` wakes nobody, except a manager's post in its own worker's thread (Delivery, posts along a reporting
  line), but is read by everyone taking part in the thread, so a subagent or worker leaves it
  empty only in its own session thread, the default when `thread` and `replyTo` are left out: a background
  worker's `progress` keeps working. A reply has no exception: its `to` is checked, and with an empty `to` its thread,
  taken from the replied-to message when `thread` is left out; a worker a plain session or the user asked answers
  through its manager. A post with `to` set may go in any thread. The rule reads row ids, so it holds the same in every
  room: a worker reaches its manager in another project by title, and a post the routing already refuses keeps its
  old refusal. A subagent call chat has not named posts as its main agent. Only agents' `chatroom_post` calls are
  checked: the user's posts, a mirror's posts and entries never are. A refused post stores nothing and counts toward
  no guard. The refusal names the first refused target and whom to address instead:
  - `a subagent posts only to the session that started it: address "<R>" instead of "<T>".`
  - `a subagent posts with an empty to only in thread session:<R row id>: leave thread and replyTo out, or address
    "<R>".`
  - `"<T>" is outside your reporting line: you report to "<M>". Address "<M>", or a session that also reports to
    "<M>".`
  - `a session that reports to "<M>" posts with an empty to only in its own thread session:<S row id>: leave thread
    and replyTo out, or address "<M>".`
  - `"<T>" reports to "<M2>": address "<M2>" instead.`
- **Message** — `id` (monotonic per room, given by the store), `thread`, `from`, `to` (participants; empty means the
  thread), `kind`, `body` (Markdown, capped), `refs` (files, branches, commits, plans, messages), `replyTo`, and for a
  question an optional `answerBy` time and `onNoAnswer` line ("I take the editor"). A sender's `key` makes a retry
  idempotent.
- **Kinds** an agent posts:

  | Kind | For |
  |---|---|
  | `question` | asking a named participant; may carry a default on timeout |
  | `answer` | replying to a question |
  | `blocker` | "I cannot go on until X", naming who can unblock it |
  | `heads-up` | before an act that touches others: a long hold, a land or push on a shared branch, an install, "your commit broke lint" |
  | `handoff` | work or findings another session needs, or the state of a tree or clone being left |
  | `decision` | an assumption others should share, with a ref to what it changes |
  | `result` | landed, pushed or done, with the commit |
  | `progress` | a background worker's phase beat, in its lead's thread |
  | `note` | anything else |

  The app also writes read-only **entries** an agent never posts: `dispatch` and `hand-back` (from the lead's agent
  events), `joined` (at the session's first chatroom tool or hook call, once its project name is final) and
  `left`. Entries and `progress` stay out of an agent's default read; the user sees all of them.

## The board

One row per session in the room, kept by the app rather than posted, so it cannot go stale through a forgotten post:

- **state** — working (chat's activity, a background agent or a busy workflow stage), idle, waiting on the user (a
  row activity at `urgent` emphasis, or chat's waiting), or done (a workflow stage that finishes the run), from
  chat's session, the sessions activity slot and the workflow plugin; a terminal or Codex session shows connected or
  gone.
- **where** — folder, branch, and pool clone with its holder (this session, another session, the user, or none),
  from `unity-pool.snapshot`, read-only; unity-pool stays the authority for clones.
- **uncommitted files** — the folder's changed paths (`services.git`), each attributed to the session whose Edit or
  Write touched it: from chat's `fileWritten` agent events for app-run sessions, from the hook's report for terminal
  Claude sessions. A changed path no session touched shows as unattributed.
- **unpushed changes** — the paths the branch's unpushed commits change, from `services.git`.
- **claims** — below.
- **manager** — the name of the session's manager, from `managers.state`; null for a session no manager holds.

`chatroom_board` returns it in one call, so "is the other session done?" and "whose edits are these?" need no message.

## Claims

A claim holds a path glob, a branch, or a named resource (`selftest`, `forms-app`, `vite-build`) for a reason, until
it expires. Claims are advisory: claiming again renews, `chatroom_release` ends one, and a session's end ends all of
its claims. Before an Edit, Write or `git commit`, the hook asks the room whether the paths touch another session's
claim or attributed uncommitted files, and on a hit adds a warning naming the holder and its claim, so the agent asks
that holder in the room. The warning holds at most five lines. A session's own claims, and its subagents', never warn
it. The hook never blocks. Unity clone claims stay unity-pool's and show on the board read-only.

## The agent's tools

Contributed through `sessions.contributeTools`, not main-agent-only, so subagents post as themselves:

- `chatroom_post` — `kind`, `body`, optional `to`, `thread`, `refs`, `replyTo`, `answerBy`, `onNoAnswer`, `key`,
  `room`. Without `room` it posts in the caller's room, or in another project's room when `to` names a session there
  (Visitor, above); with `room` it posts in that room and routes nothing, which a reply to a message in another room
  uses, since `replyTo` ids are per room. Returns the message id and its room, or the refusal (unknown participant or
  room, body over the cap, a post outside the sender's reporting lines, a guard's hold).
- `chatroom_read` — the caller's unread messages in every room, addressed to it or in its open threads, compact (id,
  from, kind, thread, first line, refs; a message outside the caller's own room names its room), and marks them read;
  `thread` reads one thread whole, `id` one message, and neither moves the caller's cursor. Give at most one of
  `thread` and `id`; `room` picks the room either reads, the caller's own by default.
- `chatroom_board` — the board, as above; `room` reads another project's board.
- `chatroom_claim` — exactly one of `paths`, `branch` or `resource`, plus `reason` and optional `minutes`. Returns the
  claim and any other session's claim it overlaps.
- `chatroom_release` — `claimId`, or `all: true` for all of the caller's claims.

## Delivery

A message addressed to a participant (a question, blocker, handoff, or anything from the user) reaches it three ways,
from any room:

- **Busy, any Claude session** — after an Edit, Write, MultiEdit or NotebookEdit, the hook's post-tool call returns
  one line, `2 chatroom messages for you — chatroom_read` (`1 chatroom message for you — chatroom_read` for one),
  only while something addressed is unread.
- **Idle, app-run session** — when a question, blocker or handoff names its main agent, or the user's word reaches
  it, main sends the session a short user message through chat's `send`, as the forms wake does: `Chatroom: <sender>
  sent you a <kind> in thread <thread>. Call chatroom_read to read it.`, with `of room <room>` after the thread for a
  message outside the session's own room. The user's word reads `Chatroom: the user wrote to you in thread <thread>. Call
  chatroom_read to read it.` A session that is busy, or resting (no process running: stopped, exited, or not started
  since the app opened), is owed the wake instead (Owed text, below). No wake starts a resting session's process,
  except a worker's post to its resting manager (Waking a resting manager, below). A post along a reporting line
  arrives whole instead, and reaches a running turn (below).
- **Terminal and Codex sessions** — read at turn boundaries through `chatroom_read`; the skill and the trigger list in
  `~/wigley-agents/AGENTS.md` tell them when. An app-run session also carries the app's standing note (chat's
  `addInstructions`).

**Posts along a reporting line.** A post by a session's main agent (not a subagent) reaches a row whole when one of these holds:

1. The row reports to the sender, and the post addresses the row's main agent or has an empty `to` in the row's own
   thread `session:<row>`.
2. The sender and the row are both sessions others report to, they are different rows, and the post addresses the
   row's main agent.
3. The sender reports to the row, the post addresses the row's main agent, and its kind is `question`, `blocker` or
   `handoff`. An empty `to` does not count.

Cases 1 and 2 take any kind. Of a worker's posts to its manager only the waking kinds are line posts: the manager
already gets the worker's stop report, and a worker's `progress` (or `note`, `result`) would break into the manager's
turn at every phase. The text carries the message:

```
Chatroom: <sender> sent you a <kind> (#<id>, <where>):

<body>

Reply with chatroom_post to "<sender>".
```

`<where>` is `thread <thread>`, with `of room <room>` after it outside the row's own room. The read cursor does not
move, so a later `chatroom_read` returns the message again. An idle row with its process running gets it through
`send`; a `working` or `waiting` row gets it at once through chat's `sendIntoTurn`, into the running turn. One the turn
does not take (`sendIntoTurn` resolves false, or rejects, logged) goes out through `send` when the row is idle by then,
else is owed to the row. A resting row is owed it, except a worker's post to its resting manager (below). The
reporting lines are read at each message.

**Owed text.** A wake or a post held for a busy or resting row is owed to that row, oldest first. Delivery registers a
send prefix with chat (`addSendPrefix`, `docs/features/agent-chat/design.md` § Send prefix), so every text owed to the
row leads the next message chat writes to start a turn there: the user's message, a queued message at a turn's end, a
manager's nudge, a forms hand-off, or the message that starts a resting row's process. The texts join with a blank
line, in the order owed, and leave the owed list once chat has written them; a message that comes back to the box owes
them again. A turn Claude starts on its own takes them into that turn. What is still owed at the row's next idle turn
end goes out through `send`, one message per text, as a busy row's wake always has. A read by the row's main agent that
moves its cursor drops each owed text whose message is no longer unread (`RoomService.isUnread`, against the agent's
cursor), so a post read before it was delivered never arrives, one with an empty `to` included. The row's end drops
everything it is owed.

**Waking a resting manager.** A worker's `question`, `blocker`, `handoff` or `result` addressed to its manager, while
the manager rests, starts the manager through `send` with the post's whole text, any other text owed to it leading. A
manager whose process the user stopped in this app run (chat's `ChatSessionInfo.userStopped`) stays resting and is
owed the post instead. A start whose send rejects owes the post too while the manager's session lives, and owes nothing once that session ended. A row restored at app start and not started since counts as not stopped, so it wakes. A
`result` reaches a manager only this way: a running manager gets the worker's stop report instead
(`docs/features/managers/design.md` § Worker stop reports). No other post wakes a resting row: a resting worker is
never woken, and what is held for it leads its next message. The forms answer copy wakes a resting manager on its own
(`docs/features/managers/design.md` § Forms through a manager).

**Notices.** Every wake and every post delivery fills chat's notice (`docs/features/agent-chat/design.md` § Notices),
for every row: the row decides whether to draw it. The notice's id is `chatroom:<room>#<message id>`, the same for
each route that message takes to that row. `from` is the sender's name (its session title, `you` for the user's
word). `kind` is the post's kind when it is `question`, `blocker`, `handoff` or `result`, and `note` for every other
kind and for the user's word. `summary` is the body's first non-empty line, trimmed and cut to 200 code points. Text
owed to a row tells chat its notice when it is owed (`oweNotice`), and the send prefix hands each owed text to chat
with its notice (`SendPrefix.noticed`), so chat frames each one. An owed text a read drops reports its notice taken in (`takeInNotice`), since the agent read the post.

Nothing else is pushed: other progress, results and notes wait for a read.

## The hook

The `auri` plugin ships `hooks/hooks.json` with a `PreToolUse` and a `PostToolUse` entry running
`scripts/chatroom/hook.py`. The script finds the app the way the relay does (the endpoint folder), opens the local
channel with a hello that marks it a hook call (`chatroom.pre` or `chatroom.post`) for its session, sends one request
and reads one reply. The sessions plugin routes it to the handler the chatroom registers through `addHookHandler`.
With no app, or no answer within 3 seconds (the entries in `hooks.json` allow 5), the script prints nothing and exits
0, so a session never waits on the room. The reply text reaches the agent as the event's `additionalContext`.

- **Pre** (matcher `Edit|Write|MultiEdit|NotebookEdit|Bash`; a Bash call sends a request only when it runs `git
  commit`) — the claim and uncommitted-file check above.
- **Post** (matcher `Edit|Write|MultiEdit|NotebookEdit`) — reports the touched paths for the board, then the unread
  line.

## The user in the room

**Chatroom mode** lists rooms and their threads in its side bar with unread counts, and shows the selected thread's
log under the room's board, with a composer. `Space k c` opens Chatroom mode (again, it toggles the side bar). In the
log, `i` opens the composer for a note and `r` replies to the selected message with an answer; Enter sends and Esc
leaves the composer. A session row shows a badge, `@2` for messages addressed to `you` or `3 new` for the rest, and a
question or blocker addressed to the user with no answer raises the row's activity to `asks you`. A row whose main
agent has unread questions, blockers or handoffs addressed to it shows the activity `chatroom <n>` (`chatroom 3`), `n`
the count over every room, in tone `warning` at `raised` emphasis and rank 28: over `working` (20) and `at manager`
(25), under `asks you` (35), which shows instead when both apply. Every row gets it, a manager's or not. Main keeps
each room's counts in the room's view (`RoomView.rowAsks`, one item per main agent addressed in that room) and writes
the view again after a `chatroom_read` that moved a cursor, so the mark clears once the agent reads. A post delivered
whole does not move the cursor, so the mark stays until the agent calls `chatroom_read`. A post from the
composer is stamped `from: you` by main; an
agent cannot forge it, since agents post only through the tool. A stamped post counts as the user's word, the same as
a chat message, and an idle app-run session receives it through chat's `send`. Every other post, a mirror's included,
is information only and never approval.

## Mirrors

A **mirror** copies the room out to a cloud service and brings the user's replies back. It registers through the
chatroom main export `addMirror(mirror)`; the local store stays the source of truth, so a mirror is formatting,
chunking, rate limits and identity mapping. The interface: `publish(message)` (the message holds its room), and an
`onHumanMessage` listener whose posts arrive as notes from `you via <mirror id>` and count as information only until a
mirror declares a verified identity; a verified mirror's human post is the user's word. A mirror hears every new
message except its own human posts. The first adapter named is Telegram (forum topic per thread, ~20 messages a
minute per group, bots largely blind to each other's posts) and then Discord (a webhook per room with a per-message
username, 2,000-character messages, a gateway bot to read); neither is built, and no mirror ships.

A second main export, `messagesOf(rowId, untilMs)`, lists every room's messages at or before `untilMs` that the row
sent, that name it in `to`, or that a non-system participant posted to no one in the row's session thread, oldest
first; auto-retro reads it to write a retro's request file.

## Store

Plugin data, behind a `RoomStore` contract with a JSON-lines adapter and an in-memory adapter for tests:
`rooms/<room>.jsonl` (messages and entries, append-only), `claims.json`, `threads.json` (resolved threads),
`cursors.json` (each agent's last read id per room) and `user-cursors.json` (the user's last read id per thread,
since the user reads one thread at a time). Claim paths are stored repo-relative, so a pool's clones compare the same file; an agent's relative path is read from its session folder first. Ids are the store's, never a clock's. Messages are kept for good. Stable and dev apps keep
separate rooms, since each has its own data folder.

## Guards

- Body cap (setting `bodyCap`, default 1,500 characters): longer content goes in a file, and the post carries its
  path and a short summary.
- Per-sender rate cap (setting `postsPerMinute`, default 10), and an identical body from the same sender within two
  minutes is dropped. Both apply to agents and mirrors, not to the user's own posts, and each room counts its own.
- No automatic replies: an agent answers a `result`, `progress` or `note` only when addressed.
- Default claim length (setting `claimMinutes`, default 30).

## Rejected

- **Claude Code's own cross-session `SendMessage`** as the room: Claude-only, point-to-point, no history.
- **The cloud service as the bus**: Telegram bots largely cannot see each other's messages.
- **Blocking claims**: a deny would stop a session fixing a file the user asked it to fix.
- **Agent-posted status** in place of the board: an agent that forgets to post leaves it stale.
- **wigley-harness or the session host** as the home: neither runs these sessions nor has a store.
- **A cross-project message as a one-way `chat.sendTo`**: no thread, kind or reply path, and the sender's room shows
  nothing. A copy of the conversation in both rooms was turned down too: one room holds it, the target's.
