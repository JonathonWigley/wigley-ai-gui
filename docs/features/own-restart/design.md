# Own restart: design

**Contents**

- **Intent** — what the user gets, and what a good restart is.
- **Words** — swap, note turn, carried, past ids.
- **Modules** — what each part owns.
- **The send gate** — how a message waits for a script.
- **The note turn** — a turn that is not a turn of the work.
- **The swap** — its steps and its saved record.
- **Quit and recovery** — what the next app start does, by quit point.
- **Undo** — when the new process fails.
- **Who owns a form** — the one ownership rule.
- **Events** — what each listener acts on.
- **The first message** — what it holds, a manager's waiting reviews included.
- **What is on disk** — the row's past ids and the session log's `carried` line, for scripts.
- **What Chat shows** — the status, the line, and history.
- **The resume list** — one entry per session, with all of its earlier chat.
- **Settings** — the switches and the sizes.

## Intent

A long session restarts as a fresh conversation in the same row. It loses no form, message, task or claim, and no
message goes out twice. When to restart and what to carry are the `carry-over` command's rules; the app collects facts,
holds the queue, and starts and ends processes. A switch each for workers and managers says which rows restart
(Settings). For a row they leave out, every path is as it is without this feature: Claude Code's compaction keeps it
short.

## Words

- **Swap**: the change from the old conversation to the new one, under one row.
- **Note turn**: the turn before a swap in which the agent writes one short note.
- **Carried**: a change of conversation id that is the same work going on, unlike `/clear`.
- **Past ids**: the conversation ids the row held before its current one, since its last `/clear`.

## Modules

| Module | Owns |
|---|---|
| `src/plugins/chat/main/note-turn.ts` | the note turn: what is hidden, its end, its text |
| `src/plugins/chat/main/conversation-swap.ts` | the swap's types and pure helpers: the choice of recovery, the carried lead, the start limit. `chat-sessions.ts` runs the steps, undo and recovery |
| `src/plugins/chat/main/carried-conversations.ts` | the lasting record of each finished swap and each note turn's time span, by conversation id |
| `src/plugins/own-restart/` (main part, no page state) | facts for `carry-over`, one timer per row, the four calls, the note-ready state |
| `src/shared/agent-forms/` | the ownership rule |
| `src/plugins/claude-code/` | the tier and size of a model, the cache lifetime, the end of a message |

`own-restart` depends on chat. It drives it through `writeNote`, `swapConversation` and, after failed notes or a failed
restart, `compact`, and also uses `addSendGate`, `addRestartGate` and `restartFacts`. How a conversation
starts stays behind `swapConversation`, so a fork can replace a fresh start later. Both hold the row for as long as
their promise is open, the script call they are handed included, so no message slips between the note turn and the swap.
Chat finishes or undoes a swap by itself after an app start, from its own record; `own-restart` is not asked. The
note-ready state, the count of notes that were never saved and `restartFailed` are `own-restart`'s own, saved in its data
folder with the conversation id they belong to (`note-state.json`). Beside them `lastFailure` keeps when and why the last
note or swap failed (`at`, `why`), the first reason given in that run. An undone swap, a failed build and a refused swap
set `restartFailed`. A finished compaction, also one that finished while the app was closed, clears it, resets the count
and keeps `lastFailure`; a compaction that only starts leaves a state with `restartFailed` as it is. All of it goes when a
restart succeeds, on `/clear`, when the conversation is carried and when the row closes.

The `/restart` command asks a **restart gate**, chosen by the same rule as the send gate: `own-restart` first, then
today's compaction gate where that rule asks `auto-compact`'s, and for a row whose switch is off. A `/restart` that ends
the running process passes the next one every control value the old one last reported, as a swap does, so a model or
effort the user set by a command goes on.

## The send gate

`SendGate` stays one synchronous kind of gate. Its verdict gains `wait`, which carries a function chat calls once the
message is in the queue. Chat puts the message in its held row, follows its review, and returns. When the function's
promise settles, chat sends the message, asks the later gates, compacts, or finds the swap has already taken it.

- `own-restart`'s verdict comes first in code, whatever order the plugins start in. `none` is final, except for a row
  the restart rules cannot act on: a busy one (a turn, a subagent, background work or a waiting prompt) or a scheduled
  run. That row asks `auto-compact`'s gate, and so does one whose script failed or which the switches
  stopped covering while the script ran.
- While a row waits, a later send queues behind it and `/restart` sees a busy row. `/clear` is not refused: it drops the
  wait.
- After the wait, chat checks that the row, its process start and its conversation are the same ones.
- After a note turn at rest, the first waiting message is written through the path that asks the gates. The queue's
  ordinary drain between turns asks none, as before.

## The note turn

- A rest takes no note while the row's stage goes on by clearing the chat: the clear would throw the note away. A send
  there still asks for one.
- Chat writes the prompt to the process directly. It asks no send prefix and emits no `messageSent`.
- The `compaction` slot holds a `note` trigger in the note turn, and a `restart` trigger from the swap's start to its end.
  A compaction Claude Code starts itself ends the note turn as failed, takes the slot, and its events go out as usual.
- Chat emits no `turnStarted` or `turnFinished`. Of the agent events it forwards `usage` and `sessionEnded`. It emits
  `noteTurnFinished` at the end.
- The note is the text of the first main message that ends the turn. The adapter reports that point from the
  stream's `message_delta` with `end_turn`; when a Stop hook makes the turn go on, chat interrupts once. A second
  interrupt within five seconds kills the process, so one guard covers the hook and the user's stop.
- A tool call before that point fails the note.
- `createHookRoutes.answer` (`src/plugins/sessions/main/relay/hook-routes.ts`) answers `{}` to every `stop` request of a
  row in a note turn, before its handler runs (`addStopPass`), so every `Stop` hook passes and none records anything.
- Its entries are left out live, and from history by its saved time span.

## The swap

1. Mark the first waiting message and hold the rest.
2. Run `carry-over build`, stopped after 60 seconds (`BUILD_TIMEOUT_MS`). It reads the whole transcript: a 303 MB one
   took 9 to 22 seconds, by how busy the machine was. The message waits meanwhile, and a send-now ends the wait. The other
   three commands read no transcript and keep limits of 2 to 5 seconds. A failed build gives the swap up: the message goes
   to the old conversation at once, no second note is asked, and the compaction runs at the next rest.
3. Save the swap record and take the message off the queue, in one awaited write of the row.
4. End the old process and wait for its end. `running` stays true to the end of the swap or its undo. The process ends
   normally: its input closes, its `SessionEnd` hooks finish, and it exits, all before step 5 starts the new one, since
   the Unity clone handover needs the old conversation's `SessionEnd` before the new one's `SessionStart`. The adapter's
   ordinary end sends SIGTERM after 3 seconds and SIGKILL after 6, so a swap passes a longer wait, 15 seconds before
   SIGTERM. Each signal is logged with the row and the conversation id. When the end is not known, because it failed or
   the link to the session host was lost, step 5 does not run and the swap is undone.
5. Start a process with no resume and no conversation id, with the mode the old process held and the model and effort the
   user picked or typed. A model or effort it only reported is not passed, so a profile's own one stays in force. When
   the harness reports the new id, set it as carried and save the row: the new id, the past ids and the record's new
   process id go in one write.
6. When that write has landed, send the first message. The new conversation has to start its turn within 120
   seconds (`SWAP_START_LIMIT_MS`) of the record's save in step 3, the old process's end included, else the swap is
   undone.
7. At the agent's own turn start in the new conversation, the swap is done: add the line, unless the row has
   one for this conversation; emit `conversationCarried`; clear the slot; let the queue go; remove the record last. An app
   that quits in between repeats the event at the next start, and loses nothing.

The **swap record** holds the waiting message itself (text, images, whether the user sent it), or the mailbox ids when
it is mail; the old and new conversation ids; the old and new process ids; the pinned blocks the old conversation holds,
which an undo puts back; the control values step 5 passes, which an undo's or a recovery's resume passes too; the
carried text's path; and the line's fields. The size before the swap is read after the build, since a conversation resumed at an app start reports its size a little later.
The row itself keeps its approvals.

A failure before the old process is ended gives the swap up, with nothing to undo.

A waiting message that is a slash command is never swapped: behind the carried text it would not run as a command. It goes to
the present conversation, and the next plain message restarts the row.

A swap is busy to every check that asks: a send, a mail into the turn, a send-now, `/clear`, `/restart` and a
compaction all wait or refuse. While the swap builds, a send-now stops it, and a pull-back of its message is carried
out and stops it; after the build that pull-back does nothing. A pull-back of any other message is carried out at
every step. A form answer or mail that arrives in a swap waits in the queue and is delivered once, to the
conversation that is left standing. No stop or ended event for the old process reaches the row's manager.

## Quit and recovery

Processes outlive the app on the session host. So the next start reads the swap record before it resumes or attaches,
and asks the host about the recorded processes. The transcript alone never decides: a live process can hold a message
its transcript does not show yet.

| The app quit | What the host and disk show | The next start |
|---|---|---|
| in the note turn | a note-turn mark on the row | attaches and drops the note; interrupts the turn unless the process's log holds its end, after which a later turn is an ordinary one |
| after 3 | the old process may run, no new id | ends nothing, puts the message back, keeps the note ready, asks the gate again |
| after 4 | no process, no new id | resumes the old conversation, then the same |
| in 5, before the row's save | a new process the record does not name, never written to | ends each process of this row the record does not name, then as after 4 |
| after 5 | the new process runs, never written to | ends it, sets the old id back, then as after 4 |
| after 6, the process still runs | its log holds the first message | attaches and finishes the swap |
| after 6, the process has ended | the transcript holds the marker line | finishes the swap |
| after 6, the process has ended | no marker line | sets the old id back, then as after 4 |

Each row of this table has a test. In each, the message is delivered once and one conversation is left. With no waiting
message, the row rests and the gate is not asked again.

## Undo

A failed start arrives as the process's end, or as a throw, or as an id another row holds. The swap handles each before
chat's ordinary end of a process, so `running` never turns false, no `processEnded` goes out, and no message returns to
the box. When the new conversation's history shows it took the first message in, chat rests the row on the new
conversation instead. Undo ends the new process, sets the old id back as carried, resumes the old conversation and sends
the message to it. The old conversation resumes only once no process of the swap runs: one whose end is not known is
ended through the session host first. When the host cannot say so either, nothing starts: the row rests, the message
goes to the box, and the next send asks the host again before it starts a process.

After a failed restart (an undone swap, a failed build or a refused swap) the app asks for no other note until a
compaction finishes. The message that waited goes at once, and a later send that would take a note passes on to chat's
later gates. The ordinary compaction runs at the next rest; a rest that would take a note while the row's stage goes on
by clearing the chat does nothing. When that compaction fails or is stopped, it is tried again only after another turn
or a message sent, one queued during the compaction or sent into it included.
A note that a refused swap left ready is still used by the next send if no turn has run.

The user's stop: in the note turn or steps 1 and 2 it drops the note and sends the message to the old conversation. From
step 3 on the swap finishes, then the new turn stops.

## Who owns a form

No form file is rewritten. A form keeps the conversation id it was made in, and gains the row id it was made in
(`row_id`, at the top level beside `session_id`, null in older files). A form with a null `row_id` is matched by its
conversation id alone. One function in `src/shared/agent-forms/` decides ownership, and every check calls it:
the store's queries, `leaveFormsOfPastHost`, the end of a form, the approval forward, a manager's lookup of its own forms,
held forms and held answers, the probes, the resent check, and the primer and audio picker through the shared service.

A row owns a form when both hold:

1. the form's conversation id is the row's current id or one of its past ids
2. no other open row that made the form holds that id as its current id or among its past ids

- `/clear` empties the past ids, so a real clear lets go of its forms.
- Rule 2 covers an old conversation opened in a second row: the forms stay with the row that restarted, and the second row
  owns only the forms it makes itself.
- An undo sets the old id back, and the unused new id stays in the past ids, so a form made in between is kept. That id
  never held a conversation: chat's history and the `hosts` list sent to `carry-over` read the carried record instead of
  this list, so they leave it out.

## Events

| Event | When | Who acts on it |
|---|---|---|
| `sessions.hostSessionChanged` with `carried: true` | the new id is set, and again on an undo | what can be reversed: workflow changes its key and keeps the run; managers marks a manager as owed the reviews it took in; board, docs and chat take the id as before |
| `chat.conversationCarried` | when the swap is done, and again only after a quit in step 7 | what cannot be reversed: auto-retro, the session log, the agent roster, scoped agents, auto-compact, usage, own restart |
| `chat.noteTurnFinished` | the note turn ended | the mailbox tries its delivery |
| `chat.processAttached` | chat holds a process it attached to, its replay done and the row's recovery over | own restart asks about an idle row with no waiting message, as at rest |

`carried` is an optional field on the payload, which stays the session. A swap's `contextReset` carries
`isNewConversation: false`: it makes mail whole again, and mail that a `/clear` would drop is kept.

## The first message

In order: the carried text, the approval lines, each send prefix, the marked message. All of it is written at step 6;
nothing waits for the turn to start. With no waiting message, as after a `/restart`, the message is an app note of
`own-restart`, which chat draws as a note: `Go on with the work from where the text above ends.`

- The first message carries no pinned instruction and no decision: the new conversation's system prompt is written at its
  start with the current ones, a manager's standing instructions and pinned and open decisions included. An undo resumes
  the old conversation, whose next message leads with one note of what changed.
- A manager's own send prefix names each worker form, held answer and held stage a turn of the old conversation took
  in. At the carry the manager is marked and those count as not yet reminded, an older `review-reminder` mail still owed
  is dropped, and none is sent while the mark lasts; a reminder already handed to chat can still arrive and name them
  again. The prefix marks them reminded, and `delivered` ends the mark; `returned` unmarks them. A restart that ends with
  no prefix in flight, or a `/clear`, ends the mark and leaves them to the ordinary reminder.
- An approval is saved on the row when it is posted, with its round id, which the forms wake and the approval forward pass
  to chat with the send.

## What is on disk

Two places give a row's past ids. Both are in the app's data folder, under `plugins/`.

**The session log**, `session-log/session-events.jsonl`, covers open and closed rows. It is append-only and never pruned.
A swap adds one line when it is done:

| Field | Type | Holds |
|---|---|---|
| `at` | number | epoch milliseconds |
| `event` | `"carried"` | |
| `sessionId` | string | the row id |
| `oldHostSessionId` | string | the conversation that ended |
| `newHostSessionId` | string | the conversation that goes on |
| `projectDir` | string | the row's folder |
| `profile` | string | the row's profile |
| `titles` | object | the row's titles, as on `cleared` |
| `sent` | boolean | whether a message was ever sent in the row |

A row's past ids are its `carried` lines' `oldHostSessionId` values since its last `cleared` line. To go from a
conversation id to its past ones, follow `newHostSessionId` back to `oldHostSessionId`. An undone swap writes no line.

**The open rows**, `chat/open-sessions.json`: each row's `pastHostSessionIds`, oldest first, `[]` when it has none. A
closed row is not in this file.

Chat keeps a third file for itself, `chat/carried-conversations.json`: one item per finished swap (old and new
conversation id, time, and the line's fields) and one per note turn (conversation id, start, end). It outlives the row, so
a closed session opens with all of its chat, and it is the one home of the line's fields and the hidden spans. The chain of
a conversation is found by following its items back. No script reads it: the session log is theirs.

## What Chat shows

- From the swap's start to its end the status reads `Restarting…`, and a waiting message reads `sends after restart`. In
  the note turn the row reads as in any turn, and a waiting message as any waiting message.
- After it, one dim line: `Restarted 202k → 29k · auto · 9s`. A click opens the carried text, which the page asks main for
  by entry id; main reads the path saved with the entry. The look is `look/mock-closed.png` and `look/mock-open.png`,
  option 1, in the type and colour of `look/reference-compaction-line.png`.
- Main cuts the carried text when it builds the drawn entry and the title, by one rule in `src/shared/`: when the first line
  starts `[carry-over v1 row `, cut through the line `[end of the carried text]`. The page only draws, so another front
  end repeats no rule, and copied text is cut because the entry is.
- After an app start, and when a closed session is opened again, the history is every conversation of the chain, oldest
  first, with each line between two of them.

## The resume list

A session that restarted itself has one entry, in Recently closed and in the folder's saved sessions alike. It opens where
the session ended, with all of its earlier chat above, and its row takes the chain as its past ids, so its open forms come
back with it.

- Chat leaves out each conversation the carried record names as an old one. Both lists pass through chat, so the rule is in
  one place.
- The entry's title is the one the chain's oldest conversation is listed under, never the marker line of the carried text.
- A `/clear` still gives the cleared conversation its own entry, and that entry opens its own chain.
- An old conversation's id kept elsewhere, such as in the session stash, opens the conversation the chain ended in.

## Settings

- `own-restart.workers` and `own-restart.managers`, both default off. A row linked to a manager is a worker, a row that is
  itself a manager is a manager whatever it is linked to, and a row that is neither never restarts by itself. The role is
  read at each check from `managers.everyRow`, the real rows and a demo's, so a row whose link changes follows its new
  switch at once, and an idle row whose role changed is asked about as at rest.
- `claude-code.restartSizes`: a size per model tier (weakest 100,000, weak 150,000, strong 200,000, strongest 200,000,
  unplaced 150,000), read at each call. A size not above 0, or at or above the tier's compaction window, is refused and
  logged.
- `auto-compact.minTokens` is sent as the size under which a cold send never restarts.
- Own restart also needs the harness's `restartPlan` and the `carry-over` program; with the program missing it stays off
  until the app restarts. An ephemeral row never restarts.
