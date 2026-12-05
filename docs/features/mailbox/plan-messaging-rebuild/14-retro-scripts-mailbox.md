# 14 — Retro transcript reading and the manager checks read the mailbox

Status: done
Type: Task
Rung: deep · crosses two data formats another repo writes: the mailbox store's day files and the chat transport's envelope text in Claude Code transcripts
Wave: 3 · Depends on: 04, 05 (its receipt fixtures follow the receipts 05's delivery writes)
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/transcript.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/digest.py` (turn headings and window lines only; the request section is task 18's)
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_facts.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/sources.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/turns.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/messages.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/delegation.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/forms.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/outcomes.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/intake.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/replies.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/retro_cost.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/render.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/manager_fakes.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_transcript.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_digest.py` (turn-heading tests only)
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_core.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_messages.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_delegation.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_intake.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_forms.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_outcomes.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_retro_cost.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_replies.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_facts_cli.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_facts_real.py`

Paths are relative to the `ai` worktree `/Users/jonathonwigley/Documents/.worktrees/ai-messaging-rebuild`. Line
numbers below were read at `1047bc4a9`; re-read before editing.

Consumes:
- `MailMessage`, `Receipt`, `ReceiptState`, `Sender` ← 04 (plan.md File Structure): each line of
  `<app plugins>/mailbox/messages/YYYY-MM-DD.jsonl` is one `MailMessage` as JSON (`at` epoch ms, `from` either
  `{"agent": {"rowId", "agentId", "title"}}` or `{"app": "<plugin id>"}`, `to` a list of row ids), each line of
  `<app plugins>/mailbox/receipts/YYYY-MM-DD.jsonl` one `Receipt` (`messageId`, `rowId`, `state`, `at` ms, `turn`,
  `copy`, `reason`)
- `EventData` ← 04 (filled by 06): the `worker-stopped`, `worker-ended` and `worker-stalled` records carry the worker
  as `data.worker` (`StoppedWorker`: `rowId`, `title`, `project`, `workflow`, `stage`, `replyLines`, `hookLines`), and
  `worker-stopped` adds `needsManager` and `waitingOn` (`'open-form' | 'own-work' | null`)
- `envelopeLine(header: EnvelopeHeader)` with `envelopeTime` ← 04: the line shapes `[#<id> <kind> from "<title>" at HH:MM]`,
  `[#<id> <kind> copy from "<title>" to "<title>", "<title>" at HH:MM]` (one or more recipients, comma-separated), `[#<id> <kind> from app:<plugin> at HH:MM]`, a title's
  `"` and `\` backslash-escaped; a forward's `[forwarding #<id> <kind> from "<title>" at HH:MM]` line sits inside the
  body
- the written layout of a message that carries mail ← 04 (plan.md File Structure, the lead-in layout; 10 writes it): any plain
  send-prefix text, then each mail block (envelope line, newline, body) in send order, then, only when text that is
  not mail follows (the user's typed prompt, an approval forward), the line `[end of messages]` (`MAIL_END_LINE` in
  the app's `src/shared/mail-envelope.ts`) and that text. The harness may hand this to the transcript as one text
  item or several; the reading below holds for both

Produces (in `transcript.py`):
- `MAIL_ENVELOPE` — the compiled regex for the three envelope line shapes above, anchored to a whole line
- `MAIL_END = "[end of messages]"` — the app's `MAIL_END_LINE`
- `@dataclass(frozen=True) class Mail: id: int; kind: str; sender: str; copy: bool; to: tuple[str, ...]; clock: str; body: str`
  — `sender` the title, or `app:<plugin>` for an app event; `to` the copy's recipient titles in order, else `()`; `body` the
  text under the envelope line, the envelope line itself excluded
- `def mail_prompt(entry: dict) -> tuple[tuple[Mail, ...], str] | None` — the mail blocks a prompt holds and the
  user's own text (`""` for a mail-only prompt); None for an entry holding no envelope (meta, sidechain and
  compact-summary entries, and non-prompt messages, are None as `peer_message` treats them today)

Produces (in `manager_checks/sources.py`): `Sources.mail: list` (every `MailMessage` dict at or before `until`,
oldest first) and `Sources.receipts: list` (every `Receipt` dict at or before `until`, oldest first) in place of
`Sources.rooms`; the missing-source name `"mail"` in place of `"rooms"`; `stop_events(sources) -> list` in
`messages.py` (below).

Decisions:
- **Transcript recognition.** `mail_prompt` replaces `peer_message`; `AGENT_FRAME`, `CHATROOM_WAKE` and
  `CHATROOM_SENDER` go from their current use. The prompt's text items are joined by a newline and read as one
  text: each line `MAIL_ENVELOPE` matches at a line start opens a block that runs to the next such line, a line that
  is exactly `[end of messages]` (`MAIL_END`), or the end. The text before the first envelope line and the text after
  the end line, each trimmed and joined by a newline, is the prompt's own text (`""` when both are blank); a prompt
  with no envelope line is None. A forwarding line never opens a block. Copy envelopes set
  `copy` and `to`. `is_human_prompt` is unchanged: a mail prompt is still a numbered turn.
- **Legacy transcripts.** A transcript written before the install and digested after it still holds the old frame
  and wake. `mail_prompt` reads both as one `Mail` with `id` 0 and `kind` `"legacy"`: the old agent frame line
  (sender its title, body the text after the line) and the old `Chatroom: ` prefix (sender `chatroom`, body the
  whole text). Keep the two patterns as `LEGACY_FRAME` and `LEGACY_WAKE`, with a comment that they go once no
  transcript older than the install is read (`ledger.STALE_DAYS` after it). The `legacy` kind tags every such block, so
  a legacy block is a `mail` turn (Turn kinds, below) and no check or digest heading counts its words as the user's.
  Reason: retro must never read another session's words as the user's, and transcripts outlive the app's install
  (decided at the plan's seam check; the spec is silent). Their removal is the follow-up "Retro drops its read of the
  chatroom-era frame and wake" in the app's `docs/features/followups.md`.
- **`window_text`.** A mail prompt gives one `PEER <sender>: <envelope line>\n<body>` line per block (the `PEER`
  prefix kept for doc-trial's readers), then `USER: <text>` when the user's own text is non-empty.
- **Digest turn headings** (the wording `skills/retro/SKILL.md` and `criteria.md` already name, committed ahead in
  `1047bc4a9`): a mail-only prompt is `## Turn <n>: message from <senders>` — the blocks' senders once each in
  send order, joined by `, ` — and its text is every block's envelope line and body; a prompt led by mail writes that
  heading and then `## Turn <n>: user` with the same `n` and the user's own text. `prompts` counts a prompt when its
  user text is non-empty. The `## Turn <n>: chatroom wake` heading goes; a legacy block is headed `message from
  <sender>` like any other.
- **Turn kinds** (`turns.py`): `mail` (any block from an agent, legacy included), `event` (every block from
  `app:`), `app` (`APP_PREFIXES`), else `user`. A prompt led by mail with user text is `user`. `Turn` gains
  `mail: tuple` (its `Mail` blocks, `()` for none) and `Turn.text` stays the entry's whole text. `APP_PREFIXES` drops
  `"Chatroom:"` and keeps the rest (older transcripts still hold them). `retro_cost.NUDGE_KINDS` becomes
  `("mail", "event", "app")`; `replies.check_wake_replies` reads `("mail",)`, as it read agent wakes and peers
  before; `delegation.py`'s `turn.kind == "wake"` read is replaced below.
- **Sources.** Read `Path(paths.app_plugins) / "mailbox" / "messages"` and `/ "receipts"`, every `*.jsonl` day
  file, lines that do not parse skipped (`_json_lines`), each record at or before `until` (`at` ms ≤ until × 1000),
  sorted by `at`. A missing messages folder adds `"mail"` to `missing`; a missing receipts folder is an empty list.
  No `_room` field: ids are one sequence for the whole app.
- **Titles and workers.** `titles_of` reads `from.agent.title` of each row's newest message whose `from.agent.rowId`
  is set and `agentId` is null; an app sender names no title. `addressed_to(message, manager)` is
  `manager.row_id in message["to"]` (`to` holds row ids only). `worker_titles` adds, beside `managers.json` and
  `start_session`: the agent senders of messages addressed to the manager, and the sender and every `to` row of each
  message a receipt with `copy: true` for the manager's row names (worker-to-worker traffic). The rule that a row
  another manager owns, or a manager's own row, is no worker stays.
- **Refs.** A message is cited as `mail:<id>`, replacing `room:<stem>#<id>` everywhere (`messages.post_ref`, the
  `manager_facts.py` docstring's ref list).
- **Actionable messages (M7, M8, M9, M13, X2a).** `actionable_posts` keeps its name and returns the messages in the
  window of a kind in `kinds`, the manager's row in `to`, from an agent row other than the manager. A copy is never
  actionable: the workers settle it, and the manager steps in by choice (spec § Copies to the manager).
- **Calls toward a row** (`call_targets`, `_action_kind`): `send_message` replaces `chatroom_post` and `chat.sendTo`.
  Its `to` items are titles or row ids, so each goes into both the rows and the titles set; `text` is `body`; it
  returns `(rows, titles, text, replyTo, forwardOf)`. `sender` when it goes to the row or its title, or its `replyTo`
  is the message id; `relay` when it goes to another session and its body cites `#<id>`, its `forwardOf` is the id,
  or it goes to a row the message names; `read` for a `read_messages` call. `same_room`, `home_rooms`, `USER_TARGET`
  and the `room` element go. `run_command`'s `chat.sendTo` handling goes; a `run_command` naming the row still counts
  through `call.rows()`.
- **Asking the user** (`_asked_user`): an `ask_round` call only; nobody writes to `you`.
- **Touching workers** (`_touches_workers`, M11): `read_board`, `read_messages`, a call naming a worker row, or a
  `send_message` whose `to` names a worker row or title.
- **Stop reports (M10, X2a).** Read from the store, not from turn text: `stop_events(sources) -> list` returns the
  messages in the window of kind `worker-stopped`, `worker-ended` or `worker-stalled`, from an app sender, the
  manager's row in `to`, whose receipt for the manager's row has no `recorded` state (a `record` stop needed nothing,
  spec § The policy; it replaces the `OWN_AGENTS` text match and its "reports waiting on the worker's own agents"
  note, which now counts the `recorded` ones). The worker row is `data.worker.rowId`, its title from
  `sources.workers`, else `data.worker.title`. The miss's ref is `mail:<id>`, its time the message's `at`. `is_stop_report`,
  `stop_report_target`, `STOP_ROW`, `STOP_TITLE` and `OWN_AGENTS` go. M10's sources become `TRANSCRIPTS + ("mail",)`.
- **Duplicate delivery (M12).** A miss is a mail id (not 0) whose block appears in more than one of the manager's
  turns in the window, unless a `returned` receipt for that message and the manager's row falls between the two
  turns' times (a returned message is owed again by design). Ref `mail:<id>`. `WAKE` and `_wake_key` go. Sources
  `TRANSCRIPTS + ("mail",)`.
- **Confirm back (M13).** `_replies_to`: a later message from the manager's row whose `replyTo` is the handoff's
  id or whose `to` holds the sender's row. `thread` and room matching go.
- **Delegation.** `SEND_TO` and `POST` become one `SEND = "send_message"`. `_message_to`: a `send_message` call whose
  `to` names a row in `made` by row id or worker title, or whose `replyTo` is the id of a message a `made` row sent;
  `_replied_rows` drops its room argument. M27's rules message counts a `send_message` to an awaiting row whose body
  matches `RULES_MESSAGE`, where it counted `chat.sendTo`. `READ_TOOLS = ("read_messages",)`. `_read_between`
  counts, from the result to the close: a manager turn whose `mail` holds the result's id, a `read_messages` call
  whose result cites `#<id>`, a Read or Bash read of a file the result names, or a git read of the worker's folder;
  the stop-report and `session:<row>` thread clauses go (no stop event quotes a result). `_results_to_manager`,
  M30 and M31b read `sources.mail`; their sources name `"mail"` where they named `"rooms"`.
- **Intake (M23)** reads `sources.mail` with `_is_worker_result_to_manager` unchanged in meaning; ref `mail:<id>`;
  sources `TRANSCRIPTS + ("mail",)`.
- **Outcomes (X2a).** Waiting items are the actionable messages plus `stop_events`; the `"rooms missing"` note goes,
  and X2a's sources become `TRANSCRIPTS + ("mail",)`.
- **Forms.** `NOT_ACTIONS = ("collect_last_round", "read_messages", "read_board")`. M40's answered-round read
  (`forms.py` `_answer_turn_times`) follows 07, which sends forms' `after-user` hand-off (`The user
  answered the form from …`, text unchanged) as a `form-handoff` mail from `app:forms`: it matches `ANSWERED_TURN`
  against the body of each `Mail` block of kind `form-handoff` and sender `app:forms` in a turn's `mail`, and still
  against the whole text of an `app` turn, for transcripts from before the install. `ANSWERED_TURN` and the
  `"The user answered"` entry of `APP_PREFIXES` stay. The answer copy (`The user answered "<owner>"'s form …`)
  stays on chat's user path and is not this check's input.
- **The audit's note.** `manager_facts.py`'s docstring says the daily scheduled session sends each entry's `note` to
  the entry's `row_id` with the `auri` server's `send_message` tool, kind `note`, which leads the manager's next turn
  and never starts one (spec § The policy; D44); the scheduled session has no manager and writes to a manager, which
  has none (spec § Reporting lines). The audit still sends nothing itself. `render.NOTE_CHARS` becomes 32000, the
  mailbox's default `mailbox.bodyCap`, so the note never meets a refusal; the drop-lines-to-fit loop stays as the
  guard. `render.py`'s module docstring and the `NOTE_CHARS` comment say "mailbox note".
- **Docstrings.** Every module docstring that names rooms, the chatroom, `chatroom_*` tools or wakes is rewritten to
  the mailbox's terms in the same edit (`sources.py`, `messages.py`, `delegation.py`, `turns.py`, `digest.py`'s turn
  paragraph, `transcript.py`'s `human_turns` and `window_text`).
- **No version bump here.** The plan's last task that changes the wigley plugin bumps it once (wigley-ai-marketplace
  AGENTS.md § Changing a plugin).

GIVEN a prompt holding two envelope blocks, `[end of messages]` and the user's text WHEN `mail_prompt` reads it THEN
it returns both blocks with their ids, kinds, senders and bodies, and the user's text.
GIVEN a worker's `question` to the manager and a `send_message` from the manager replying to its id within 60 min
WHEN M7 runs THEN it counts `sender` and reports no miss.
GIVEN a `worker-stopped` event to the manager whose receipt for the manager is `recorded` WHEN M10 runs THEN it
counts the stop as needing nothing, never as a miss.
GIVEN one mail id in two manager turns with no `returned` receipt between WHEN M12 runs THEN it reports a miss
`mail:<id>`.

Tests (rows added to the tests that own each rule; fakes rewritten, not duplicated):
- `manager_fakes.py`: `room_msg` becomes `mail_msg(id, kind, from_row, from_title, to_rows, body, at_ms,
  agent_id=None, reply_to=None, forward_of=None, data=None, app=None)` building a `MailMessage` dict (`app` set makes
  `from` `{"app": app}`); add `receipt(message_id, row_id, state, at_ms, copy=False, turn=None)`; `peer` and `wake`
  become `mail_entry(blocks, at, user_text=None)` writing one text item per block from `(id, kind, sender, body,
  copy_to)` in the envelope shapes above; `sources(..., mail=(), receipts=())` replaces `rooms=`; `write_app(...,
  mail=None, receipts=None)` writes `plugins/mailbox/messages/<day>.jsonl` and `receipts/<day>.jsonl` (day → list).
  Every test that calls a renamed fake is moved to the new one.
- `test_transcript.py`: `test_peer_message_reads_the_frame_line_and_the_chatroom_wake` becomes
  `test_mail_prompt_reads_each_envelope`, a table: one agent message; a copy envelope (`copy`, `to` set); a copy to two recipients (`to` both titles); an app
  event (`sender` `app:managers`); two blocks in one item; two items; two blocks, `[end of messages]` and the user's text (the body stops at the end
  line); a plain send-prefix line before the first envelope (own text); a forwarding line inside a
  body opens no block; a title with an escaped quote; the legacy frame; the legacy wake; a meta entry (None); an
  assistant message opening with an envelope (None); a plain typed prompt (None).
  `test_window_text_shows_a_peer_message_as_a_peer_line` gains a led-in row (`PEER` lines then `USER:`).
- `test_digest.py`: the turn-heading tests (around lines 216 and 802) take rows for a mail-only turn (`message from
  A, B`), a led-in turn (message heading then user heading, same `n`, `prompts` counting it once) and a legacy wake;
  the `chatroom wake` rows go.
- `test_manager_checks_core.py`: sources rows — titles from agent senders only; workers from messages addressed to
  the manager and from copy receipts; `"mail"` missing when `plugins/mailbox/messages` is absent; records after
  `until` left out; turn kinds `mail`, `event`, `app`, `user` and a led-in prompt as `user`.
- `test_manager_checks_messages.py`: M7 rows for `send_message` to the row, to its title, `replyTo` the id
  (`sender`), `forwardOf` the id to another worker (`relay`), `read_messages` (`read`), and a copy (not counted);
  M10 rows for a delivered stop (miss without action), a `recorded` stop (counted waiting), a stalled event; M12
  rows for a repeat id, a repeat with a `returned` receipt between, legacy id 0 ignored; M13 rows for `replyTo` and a
  reply to the sender's row.
- `test_manager_checks_delegation.py`: M29 and M27 rows built on `send_message`; M30 rows for a read by the result's
  id in a manager turn's mail, by `read_messages`, and none; M31b on `sources.mail`.
- `test_manager_checks_intake.py` (M23 ref `mail:<id>`), `test_manager_checks_forms.py` (the `chat.sendTo` call at
  line ~116 becomes `send_message`; M40 rows for an answered round read from a `form-handoff` mail block and from a
  legacy `app` turn, and one for a `form-handoff` block whose body is a `before-user` hand-off, which counts no
  answer), `test_manager_checks_outcomes.py` (X2a waits from stop events),
  `test_manager_checks_retro_cost.py` (the `chatroom_read` row becomes `read_messages` on a `mail` turn; the `app`
  row stays), `test_manager_checks_replies.py` (wake rows become `mail` turns): existing rows moved to the new fakes.
- `test_manager_facts_cli.py`: the audit rows plant `mail=` and `receipts=`; `test_manager_facts_real.py` skips when
  `plugins/mailbox/messages` is missing and its docstring names the mailbox.

Done when: `grep -rnE "chatroom|chat\.sendTo|_room\b|rooms" wigley-ai-marketplace/plugins/wigley/scripts/retro | grep -v '/digest\.py:'`
(18 owns `digest.py`'s chatroom section and greps it) prints only `LEGACY_WAKE`'s and `LEGACY_FRAME`'s lines and their test rows; from `wigley-ai-marketplace`,
`(cd plugins/wigley/scripts/retro && python3 -m unittest discover -s tests -t .)`, `python3 scripts/check_pointers.py`
and `python3 scripts/check_manifests.py` pass.
Commit:    one commit for the group

## Proof

Commit 8bd4c15a8 · proof: diff read; py_compile of every changed file; after the rebase onto ai main the retro suite runs 388 OK, 1 skipped · concerns: test_manager_facts_real pins chatroom-era figures and skips until a mailbox messages folder exists (needs re-pinning); task doc claimed chatroom code in sources.py that main never had; mail_msg sets toTitles to row ids; one over-120 line in manager_fakes.sources
