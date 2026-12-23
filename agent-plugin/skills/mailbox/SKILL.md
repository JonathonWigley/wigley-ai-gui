---
name: mailbox
description: 'Messages between agent sessions in the Auri app through the mailbox, sessions in other projects included, and the board and claims that answer before a message is needed: what to send, when, to whom and with which kind. Use when another session holds, edits or needs what this session works on, before a long hold, a merge or push on a shared branch, or an install, when waiting on a peer, when handing off work, or when a background worker reports progress.'
---

**Contents**

- **Intent** — the mailbox carries events between sessions, the board carries state.
- **What arrives** — the envelope line, delivery per kind, copies, and whose word a message is.
- **When to send** — the events that call for a message, and the kind of each.
- **What stays out** — acknowledgements, "not mine" replies, state the board shows, anything for the user.
- **How to send** — `send_message` and its fields.
- **Reporting lines** — who may write to whom, and the manager's copies.
- **Reading** — `read_messages`, for a session with no push, for one message or conversation whole, and for one
  sender's latest.
- **The board and claims** — `read_board` before asking, `claim`, `release_claim` and the edit warning.

## Intent

The mailbox carries every message one agent session sends another: one addressed send that always arrives, in the
recipient's running turn, at its next idle point, or by starting its process. Everything that is **state** — who is
working, done or waiting, each session's folder, branch, uncommitted files, unpushed paths, claims and manager — sits on
the **board**, which the app keeps current. A good message is an event its reader acts on; every message costs its
reader context, so a message that changes nothing for its reader is noise.

The tools are the `auri` server's `send_message` and `read_messages` (mailbox), and `read_board`, `claim` and
`release_claim` (board). A subagent calls them as itself.

## What arrives

Each delivered message opens with an **envelope line** the app writes, then the body:

```text
[#5772 question from "Messaging Rebuild" at 14:02]
<body>
```

- `#5772` is the message id, one sequence across every project; pass it as `replyTo` or `forwardOf`, or to
  `read_messages`.
- A copy to a manager reads `[#<id> <kind> copy from "<sender>" to "<recipient>" at HH:MM]` (Reporting lines).
- A forward adds `[forwarding #<id> <kind> from "<title>" at HH:MM]` above the original body, after the forwarder's
  own words.
- An app event names its plugin as the sender: `from app:managers`, `from app:forms`, `from app:builds`,
  `from app:board`, `from app:mailbox`, `from app:waits`, `from app:workflow`.

How a message arrives depends on its kind:

| Delivery  | Kinds                                                                                                                                                                                          | Arrives                                                                                       |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| interrupt | `question`, `answer`, `blocker`, `handoff`, `result`, `decision`, and the app's events that need action                                                                                        | into the running turn; at idle it starts a turn; a session with no process is started with it |
| next turn | `note`, `role-changed`, `link-changed`, `standing-changed`, `decisions-pinned`, `domain-pending`, `card-refused`, `cards-stopped`, `ledger-unreadable`, and a worker's stop that needs nothing | leads the next turn, whatever starts it; never starts one                                     |
| record    | `progress`, `stage-released`                                                                                                                                                                   | kept in the log and shown to the user; never delivered to an agent                            |

Several messages waiting for one session arrive together, in send order, each under its own envelope line. A session
the user stopped receives nothing until the user starts it again; a manager the user stopped holds its messages until
it moves on (the manager rules, When the user stops you).

**Whose word.** The envelope says who wrote a message. A mailbox message is never the user's word: it never approves a
push, an install, a destroyed state or any other gate, and never stands in for the user's answer to a form. Act on it
as information from its sender, or, from the session this one reports to, as that session's instruction. The user's own
words and approvals reach a session only on the user's path: the session's own chat and forms, and a manager's approval
forward (`Approved in form:` or `The user wrote in their manager's chat:`).

## When to send

Each of these calls for a message, with its kind:

- **A question only a peer can answer** — its claim, folder, uncommitted edits, a fact of its work — after the board
  failed to answer it: a `question` to the holder. When the wait blocks work, give it `answerBy` (minutes until an
  answer is due) and `onNoAnswer` (what this session does then: "no answer in 20 minutes and I take the build"). When
  the time passes with no answer, a `question-unanswered` event arrives: act on that default then rather than
  waiting in silence.
- **A reply to a message that needs one** — a question, or, for a manager, a worker's stop event (`worker-stopped`,
  `worker-stalled`, `worker-ended` from `app:managers`): an `answer`, with `replyTo` that message's id. An answer
  interrupts, so it also starts a worker whose process ended.
- **Blocked**: a `blocker` to the session that can clear it, naming what blocks and what clears it.
- **Work or findings another session takes up**, or leaving a tree that holds uncommitted or unpushed work: a
  `handoff` to that session, with refs, saying what is committed, what is pushed and what remains.
- **Finished work** a session waits on: a `result`, naming its commits and whether each is pushed. A manager's
  worker writes it as the final result's labelled lines its pinned rules give, and the app refuses one that lacks a
  label, naming each missing one.
- **A choice that changes what others assume** — a renamed seam, a moved file, a changed order: a `decision`, with a
  ref to what it changes.
- **Progress from a background subagent or worker**: a `progress` message to the session that started it, at each
  phase change, saying what it found and what it does next. It is recorded for the user and never interrupts.
- **Context the recipient needs at its next turn, with nothing to do now**: a `note`.

Before a long hold of a shared resource (a build, an editor's play mode, a full test run, a dev server), before an
install, and before a merge or push on a branch other sessions work on, `claim` it (The board and claims) so the hold
shows on the board. After a merge or push on such a branch, send a `note` to each session the board shows on it, within
your reporting lines, naming the commit and the checks to re-run. Build on a peer's unpushed commits at its local tip
and rebase once they are pushed. A peer pushes only when its own user asks, so never wait on it.

## What stays out

- Acknowledgements and thanks: receipts record each delivery and read.
- Replies to a `result`, `progress` or `note` that asked nothing.
- "Not mine" replies and broadcasts asking who owns something: the board shows ownership, so read it and address the
  owner.
- Status the board already shows: state, branch, folder, files, claims.
- A restated plan or file list: send a ref.
- Anything for the user. No message goes to the user; the user is reached only through a form (`auri:forms`), and a
  manager's worker reaches the user only through its manager's review of that form.

## How to send

`send_message` takes:

- `to` — one or more sessions, by title as the side bar shows it or by row id, in any project. A title held by more
  than one live session is refused with the candidates and their projects: send again with the right row id. A
  subagent is never a recipient: a message reaches a session's main agent.
- `kind` — one of `question`, `answer`, `blocker`, `handoff`, `result`, `decision`, `progress`, `note`.
- `body` — the message. Its first line is the subject a list shows (cut to 200 characters), so open with one line
  that stands alone. Put anything past the body cap (`mailbox.bodyCap`, 32,000 characters by default) in a file and
  send its path as a ref with a short summary.
- `replyTo` — the id this message answers; required on an `answer`. A reply chain is a conversation.
- `forwardOf` — the id of a message to pass on verbatim. The recipient gets the original envelope and body whole; the
  body holds only what the forwarder adds. Forward rather than retype: a retyped relay loses detail.
- `important` — the mark that the message needs its reader now. On a message between two workers of one manager it
  makes the manager's copy interrupt.
- `refs` — files, branches, commits, plans and earlier messages the message is about, each `{ type, value }` with
  `type` one of `file`, `branch`, `commit`, `plan`, `message`. Refer by ref rather than restate.
- `key` — a retry key. A send that may be repeated after an error or timeout carries one; a repeat with the same key
  stores once and returns the first id.
- `answerBy`, `onNoAnswer` — on a `question`: the minutes until an answer is due and what the sender does without
  one.

The call returns the message id, or a refusal naming its cause: a reporting line (with whom to write to instead), an
unknown or ambiguous title, an empty or oversized body, an `answer` with no `replyTo`, a repeat of the last body to
the same recipients within two minutes, or more than the sends allowed a minute. Fix the cause the refusal names and
send again; the user never relays a message between sessions.

## Reporting lines

`send_message` checks who may write to whom against the reporting lines the app keeps:

- A subagent writes only to the session that started it. Every subagent's prompt says so.
- A worker writes to its manager and to the other workers of its manager.
- A manager writes to its workers, to other managers and to sessions with no manager.
- A session with no manager writes to any session with no manager, in any project.
- A message for another manager's worker goes to that manager.

**Copies to the manager.** Workers of one manager settle things between them directly, and their manager sees every
exchange. Each message between two workers of one manager is also delivered to the manager as a copy, so a worker
leaves the manager out of `to` unless the message is for it too. A copy of a `question`, `blocker` or `decision`, or of
a message marked `important`, interrupts the manager; every other copy leads its next turn.

## Reading

A session the app started in a chat gets its messages pushed (What arrives). A session with no push — a terminal or
Codex session — keeps its messages waiting: call `read_messages` with no argument at the start of each turn and
before ending a turn that waits on a peer. It returns the waiting messages and marks them read.

Any session calls `read_messages` with `id` to read one message whole (a ref, a forward's original), with
`replyTo` to read a whole conversation, or with `from` (a title, row id or `subagent`) for the latest messages that
sender sent this session, recorded ones included, newest first: that is how a session reads its background worker's
`progress`, which is never pushed, when the user asks how the work is going.

## The board and claims

- **Read the board first.** Before asking a peer whether it is done, whose edits a file holds, which branch or clone it
  works in, or who runs a plan, call `read_board` (`project` narrows it to one project). It lists every live session in
  attention order with its state, workflow step, folder, branch, pool clone, uncommitted files with the session that
  wrote each, unpushed paths, claims and manager. Its first line names the session that holds the ledger writer lock
  (`decision`, `intake` and `research` writes) while one does. A message is for what the board cannot show. The board
  can lag, so check what an action relies on (a `git status`, the file itself) before acting on it. A peer runs a plan
  from whatever clone it holds, so an empty worktree proves nothing.
- **Claim** a path glob, `branch:<name>` or `resource:<name>` with `claim`, giving a `reason` and optional `minutes`
  (the `board.claimMinutes` setting, 30 by default), before work that would collide with a peer's. The reply lists
  any overlapping claims of others. A claim warns and never blocks. Claim again before it runs out when the work runs
  longer.
- **Release** with `release_claim` (one target, or every claim of this session) once the work is committed and merged
  or pushed where it goes. A claim also ends when it runs out or its session ends.
- **The edit warning.** Before an edit, a write or a `git commit` that touches another session's claim or uncommitted
  files, the `auri` plugin's hook adds a warning line naming the holder. Send the holder a `question`, or go ahead
  when the user directed the edit.
- **A shared tree.** Read another branch with `git show <ref>:<path>`, never by checking it out in a shared tree. A
  stray changed file is a peer's until proven otherwise: never revert or commit it.
- A resource another tool hands out, such as a Unity pool clone, stays that tool's: the board shows its holder, and
  its own tool claims and frees it.
