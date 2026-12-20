# App-written text is not the user's message

**Contents**

- **Status** — a settled design, not built yet.
- **The problem** — text the app or an agent writes into a session draws in chat as the user's own message.
- **Settled design** — the user's two picks and the calls settled without asking.
- **Paths** — every place text the user did not type is written into a session as a user-role message.
- **History read** — what survives a relaunch.
- **Not app text** — "Tool loaded." and hook feedback.
- **Build notes** — where to start, and what to check.

## Status

The user settled this design in a form on 2026-12-20 (cards auri-engine/I201 and I202) and parked the build as a
not-pressing follow-up. A fresh run builds it from this doc. Nothing in this doc is built yet.

## The problem

Every message the app writes on a session's stdin is a `{"type":"user"}` line, and the chat page draws any user line
as the user's bubble unless its text marks it otherwise. Two marks exist today: mail envelopes
(`[#<id> <kind> from "<title>" at HH:MM]`) and app notes (`appNoteBlock`, `src/shared/app-note.ts`). Ordinary rows draw
envelopes as collapsed rows but draw app notes inside the bubble; only chat-only rows (real manager rows) strip both
(`shownEntry`, `src/plugins/chat/page/entry-list.ts`). Text with no mark draws as the user's words on every row.

The case the user saw: after `/restart` in a manager chat, chat's pins prefix ("Your system prompt may hold older
pinned instructions…", then the pinned blocks) drew as the user's message. `pinsPrefixOf`
(`src/plugins/chat/main/chat-sessions.ts`) sends the text of `pinsChangedNote` (`row-pins.ts`) with no mark.

## Settled design

The rule: only text the user typed or submitted draws as the user's message. Every other text the app writes into a
session carries a mark the page reads from the text alone, so the mark survives a history read.

The agent still receives every text, as a user-role message. A system prompt swap was ruled out: a resumed Claude
Code process keeps the system prompt of its first start (research R36.1), and resumes are when the pins note is due.

### The user's picks

1. **App notes on ordinary rows** draw as a collapsed, dimmed "from the app" row that opens to the full note, the way
   mail rows already draw. Chat-only rows keep hiding them.
2. **Opening briefs the user did not type** are in scope. An agent's brief sent with `start_session` draws as from the
   session that wrote it; an app feature's launch brief, and a workflow button's template text, draw as from the app.
   The agent gets the same text with a short header line naming its writer.

### Settled without asking

- The pins prefix is wrapped with `appNoteBlock('chat', …)`. A turn holding only the pins note and mail then counts
  as mail-only on chat-only rows, as it should.
- In form messages, the user's `Approved in form: <action>` lines stay plain user text: the auto-mode classifier
  accepts an approval only from a user-role line it reads as the user's. The app lines beside them go in an app note:
  the settle-audit line (`SETTLE_AUDIT_LINE`, forms `probes.ts`), the wake pointer (`wakeLineOf`, forms
  `form-service.ts`, also sent by primer and audio-picker), and the answer copy to a reviewing session
  (`answerCopyText`, forms `review.ts`).
- The managers forward-approval texts (`forward-approval.ts`: `Approved in form:` lines and `The user wrote in their
  manager's chat: "…"`) stay plain: they are the user's own words and carry the user's approval.
- The scoped-agents ask (`scoped-agent-service.ts`) relays the user's typed words and stays plain.

## Paths

Every path below goes out through `AgentProcess.send` (`claude-code-harness.ts`). `writtenMessageOf`
(`chat-sessions.ts`) joins prefixes without mail, then prefixes with mail, then the mail end line, then the message.
The `byUser` and `mail` fields never reach stdin or the page. Line numbers are as of main at a3930c876.

| # | Path | Writer | Mark today | Change |
|---|---|---|---|---|
| 1 | Chat's pins prefix, `pinsPrefixOf` chat-sessions.ts:6675, text from `pinsChangedNote` row-pins.ts:49; due after a resume, restart or compaction | app | none | app note |
| 2 | Managers hold note, `createHeldPrefix` hold-note.ts:51 | app | app note | none |
| 3 | Mailbox lead prefix, `addLead` chat-transport.ts:116 | agents, app events | mail | none |
| 4 | Mailbox direct delivery, `sendForReview` chat-transport.ts:110 (stage reviews, board, builds, managers events, form hand-offs, agent `send_message`) | agents, app events | mail | none |
| 5 | Prefix-only write into a turn the agent began, `sendPrefixIntoTurn` chat-sessions.ts:5312 | app (rows 1–3) | as rows 1–3 | follows row 1 |
| 6 | Prefixes on a turn-starting send, `deliverStartingTurn` chat-sessions.ts:5265 | app plus sender | as rows 1–3 | follows row 1 |
| 7 | Forward approval, forward-approval.ts:111-112 | the user's words, relayed | none | stays plain |
| 8 | Form submit message, form-service.ts:1175 → chat-wake.ts:53 | the user's approvals plus the settle-audit line | none | approval lines plain; settle-audit line in an app note |
| 9 | Form wake, `wakeForFinishedForm` form-service.ts:1101 → chat-wake.ts:37; also primer start.ts:138, audio-picker start.ts:166 | app pointer plus the user's approvals | none | wake line in an app note; approval lines plain |
| 10 | Forms answer copy to the reviewing session, review.ts:1096 | app summary of the user's answers | none | app note |
| 11 | Workflow declared actions `send` / `clearAndSend`, workflow/declared/actions.ts:71, :76 | app template | none | "from the app" header |
| 12 | Scoped-agents ask, scoped-agent-service.ts:269, :173 | the user's words | none | stays plain |
| 13 | Page send, chat/main/start.ts:536 | the user | none | stays plain |
| 14 | `start_session` brief, start-session-tool.ts:381 | another agent | none | header naming the writing session |
| 15 | Plugin launch first messages: auto-retro start.ts:655, backlog chunk-start.ts:92, builds queueing.ts:341, factory start.ts:582, practice practice-sessions.ts:33, work spin-up.ts:251 and job-runner.ts:575, scheduling start.ts:346, notes note-sender.ts:226, managers drive-actions.ts:148/157, workflow actions.ts:100 | app config or brief, some carrying the user's text | none | "from the app" header |
| 16 | App `/compact`, `/model`, `/effort`, harness.ts:711 and claude-controls.ts:251, app-command uuid | app | hidden live | check history (below) |
| 17 | Demo and selftest launches (auto-compact demo-steps.ts:82 and others) | app | none | none: not a real path |

Row 15's practice and notes messages and scheduling prompts can carry text the user typed earlier; the header still
names the app as the writer, since the user did not send that message.

## History read

Live entries (`foldUserLine`, session-fold.ts:821) hold the full stdin text. History (`transcripts.ts` `userText`)
keeps user text verbatim and drops only CLI-written lines, so app notes, envelopes and the new headers are recognised
again after a relaunch. `byUser`, `mail` and the app-command uuid are lost there, which is why every mark lives in the
text.

Unchecked: the transcript may record the app's `/compact` or `/model …` as `<command-name>` lines, which `typedText`
would draw as user bubbles on a history read (transcripts.ts:252 notes that history cannot tell the app's compact from
a typed one). The build checks a real transcript and fixes it if so.

## Not app text

- **"Tool loaded."** is Claude Code's own text: after a ToolSearch call, Claude Code appends
  `{"type":"text","text":"Tool loaded."}` to the model's request. It is in neither the transcript nor the pipe log,
  so it never reaches the app or the chat; an agent that reports it as a user message is reading its own context.
  No app change.
- **Managers Stop-hook texts** (`holdReminderText` and the other gates) are hook feedback, not stdin.

## Build notes

- Start at `pinsPrefixOf`, then `shownEntry` / `mailRowsOf` in entry-list.ts for the ordinary-row draw.
- The header for rows 11, 14 and 15 is a new mark next to `appNoteBlock` in `src/shared/`, read by the page the same
  way; its exact text is the build's call.
- Update `docs/features/agent-chat/design.md` § Send prefix, § Mail and § Changed pins, which describe today's draw.
- Run `npm run selftest -- --plugin chat` (and forms, managers), `npm test` and `npm run lint`.
