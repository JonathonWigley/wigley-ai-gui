# App-written text is not the user's message

**Contents**

- **Status** — built.
- **The problem** — why text in a session needs to say who wrote it.
- **Design** — the rule, the marks, the user's two picks and the calls settled without asking.
- **Paths** — every place text the user did not type is written into a session as a user-role message.
- **History read** — what survives a relaunch.
- **Not app text** — "Tool loaded." and hook feedback.

## Status

Built. The user settled the design (cards auri-engine/I201 and I202). How chat marks, draws and titles this text is
also in `docs/features/agent-chat/design.md` § Chat plugin (Marked text).

## The problem

Every message the app writes on a session's stdin is a `{"type":"user"}` line, the same as a message the user typed.
The chat page can tell them apart only by the text itself.

## Design

Only text the user typed or submitted draws as the user's message. Everything else the app or an agent writes into a
session carries a mark in the text, so the page knows it on a history read too.

The agent receives every text, as a user-role message. A system prompt swap is ruled out: a resumed Claude Code process
keeps the system prompt of its first start (research R36.1), so changed pinned text reaches it as the pins note.

### Marks

- **Mail envelope** — `[#<id> <kind> from "<title>" at HH:MM]`.
- **App note** — `[note from app:<plugin>]` to `[end of note]` (`src/shared/app-note.ts`), for lines the app adds.
- **Written-by mark** — `[written by app:<plugin>]` or `[written by "<session title>"]` (`src/shared/written-by.ts`),
  for a whole message. It is the first line of ordinary text and the last line of slash text, since a line before the
  slash stops the agent expanding the command. A bare `/name` takes it on the command's own line.

Titles read a message through `titleText` (`src/shared/title-text.ts`), which leaves notes and marks out.

### The user's picks

1. **App notes on ordinary rows** draw as a collapsed, dimmed "from the app" row that opens to the full note, the way
   mail rows draw. Chat-only rows (real manager rows) hide them.
2. **Opening briefs the user did not type** are marked. An agent's `start_session` prompt draws as from the session that
   wrote it; an app feature's launch brief, and a workflow button's template text, draw as from the app.

### Settled without asking

- The pins prefix is an app note from `chat`. A turn holding only the pins note and mail counts as mail-only on
  chat-only rows.
- In form messages, the user's `Approved in form: <action>` lines stay plain user text: the auto-mode classifier accepts
  an approval only from a user-role line it reads as the user's. The app's lines beside them are app notes.
- The managers forward-approval texts (`forward-approval.ts`: `Approved in form:` lines and `The user wrote in their
  manager's chat: "…"`) stay plain: they are the user's own words and carry the user's approval.
- The scoped-agents ask (`scoped-agent-service.ts`) relays the user's typed words and stays plain.

## Paths

Every path below goes out through `AgentProcess.send` (`claude-code-harness.ts`). `writtenMessageOf`
(`chat-sessions.ts`) joins prefixes without mail, then prefixes with mail, then the mail end line, then the message.
The `byUser` and `mail` fields never reach stdin.

| # | Path | Writer | Mark |
|---|---|---|---|
| 1 | Chat's pins prefix, `pinsPrefixOf` in chat-sessions.ts, text from `pinsChangedNote` in row-pins.ts; due after a resume, restart, compaction or `pinsMoved` | app | app note |
| 2 | Managers hold note, `createHeldPrefix` in hold-note.ts | app | app note |
| 3 | Mailbox lead prefix, `addLead` in chat-transport.ts | agents, app events | mail |
| 4 | Mailbox direct delivery, `sendForReview` in chat-transport.ts (stage reviews, board, builds, managers events, form hand-offs, agent `send_message`) | agents, app events | mail |
| 5 | Prefix-only write into a turn the agent began, `sendPrefixIntoTurn` in chat-sessions.ts | app (rows 1–3) | as rows 1–3 |
| 6 | Prefixes on a turn-starting send, `deliverStartingTurn` in chat-sessions.ts | app plus sender | as rows 1–3 |
| 7 | Forward approval, forward-approval.ts | the user's words, relayed | plain |
| 8 | Form submit message, form-service.ts → chat-wake.ts | the user's approvals plus the settle-audit line | approval lines plain; settle-audit line in an app note |
| 9 | Form wake, `wakeForFinishedForm` in form-service.ts → chat-wake.ts, also for primer and audio-picker | app pointer plus the user's approvals | wake line in an app note; approval lines plain |
| 10 | Forms answer copy to the reviewing session, review.ts | app summary of the user's answers | app note |
| 11 | Workflow declared actions (`send`, `clearAndSend`, `launch`), workflow/declared/actions.ts | app template | written-by app; Claude Code's built-in controls alone (`/compact`, `/clear`, `/model …`, `/effort …`) are unmarked |
| 12 | Scoped-agents ask, scoped-agent-service.ts | the user's words | plain |
| 13 | Page send, chat/main/start.ts | the user | plain |
| 14 | `start_session` prompt, start-session-tool.ts | another agent | written-by the calling session |
| 15 | Plugin launch first messages: auto-retro, backlog chunk-start, builds queueing, factory, practice, work spin-up and job-runner, scheduling, notes note-sender | app config or brief, some carrying the user's text | written-by app |
| 16 | App `/compact`, `/model`, `/effort` (claude-code-harness.ts, claude-controls.ts) | app | app-command uuid, which hides them |
| 17 | Test tooling: demo and selftest launches, the managers seed drive action (drive-actions.ts) | app | plain: not a real path |

Row 15's practice and notes messages and scheduling prompts can carry text the user typed earlier; the mark still names
the app as the writer, since the user did not send that message.

## History read

Live entries (`foldUserLine` in session-fold.ts) hold the full stdin text. History (`userText` in transcripts.ts) keeps
user text verbatim and drops CLI-written lines, so app notes, envelopes and written-by marks are read again after a
relaunch. `byUser` and `mail` are lost there, which is why every mark lives in the text. The app's own commands keep
their `00000000-` uuid in Claude Code's transcript, and `userText` gives no user message for them.

## Not app text

- **"Tool loaded."** is Claude Code's own text: after a ToolSearch call, Claude Code appends
  `{"type":"text","text":"Tool loaded."}` to the model's request. It is in neither the transcript nor the pipe log, so it
  never reaches the app or the chat; an agent that reports it as a user message is reading its own context.
- **Managers Stop-hook texts** (`holdReminderText` and the other gates) are hook feedback, not stdin.
