# Agent chat — design

**Contents**

- **Intent** — what the feature gives the user.
- **Vocabulary** — the terms the code and plans use.
- **Flow** — a session from start to end, with a form swapping in and back.
- **Agent harness seam** — the contract, the Claude adapter, the fake, chat entries, controls, images, accounts.
- **Sessions and tabs** — owned sessions, joining the relay, the attention mark.
- **Chat plugin** — the Chat tab, activity lines, the activity dock, the start prompt, sign-in, app slash commands, images, permission cards, the turn-finished mark, keys, starting a session from an agent.
- **Layouts** — chat layouts on the core layout service and the page host.
- **Plans** — what plans A to F each land.
- **Out of scope** — follow-ups.

## Intent

The user starts Claude Code sessions from the app, chats with them, and never switches to a terminal: when a
session's agent sends a forms round, the form slides up over the session's tabs in a popup, and submitting (or
cancelling) closes it onto the chat again. Settled in a four-round interview on 2026-10-19/20 and extended by plan C's two-round
interview on 2026-10-23; this file is the record of both.

## Vocabulary

- **Agent harness** — an agent program the app drives (Claude Code today; Codex and wigley-harness are the named
  next ones). Its seam is `AgentHarness` in `src/contracts/agent.ts`; each harness is one **harness adapter**.
- **Agent process** — one running session of a harness, started by the app: one `claude` child process.
- **Chat entry** — one item in a session's chat, in the app's own shape: a user message, an assistant message,
  thinking, a tool call (with its result), a permission request, a turn result, a notice, or a raw entry. An assistant
  message, thinking and a tool call carry the id of the agent that made them: `main` for the session's own agent, else
  the subagent's id the agent events use. The transcript draws only the main agent's assistant messages and thinking; a
  subagent's text shows nowhere, and its tool calls show in its strip box (`docs/features/chat-bar/design.md`). Every entry
  carries the raw harness events it was built from. Of Claude's stream events it keeps only a text or thinking block's
  `content_block_start`; every other stream event is left out, since the entry's start event or the final `assistant`
  event already holds what it carries. Every entry carries `at`, the epoch milliseconds it first appeared; a later
  version of the entry (same id) keeps it. The Claude adapter stamps a live entry through its injected clock and a
  history entry from its transcript line's `timestamp` (a line with none takes the time of the last line that had one,
  whether or not that line made an entry, `0` before any). Saved history holds no turn result, so the last entry of each
  of its turns carries `endsTurn` instead: the adapter marks the one before each line that starts a turn or a compaction asked for, and chat the
  last one before a process start or a carry-over, which end a turn too; chat main's own notices and permission entries, the layout
  preview's notices and the fake's live entries take their clock's time, while the preview's sample entries and the
  fake's history entries carry fixed times.
- **Step** — a `tool`, `thinking` or `raw` chat entry. A **run** is the steps between two other entries (user,
  assistant, permission, notice, result): any other entry ends it. The **live run** is the run that is the last entry
  while the session is working (`running` and activity `working`); every other run is finished.
- **Activity line** — a run as the Chat tab draws it under a chat layout that sets `activityInTranscript`: one slot
  and one cursor stop, drawn by the chat layout's `activity` part (§ Activity line). The default layout draws none.
- **Activity dock** — the composer row that shows the running turn, then the finished turn's one line, drawn by the
  chat layout's `working` part (§ Activity dock).
- **Session control** — a setting of a running session the harness adapter declares (id, label, choices, current
  value): Claude declares `mode` (permission mode), `effort` and `model`.
- **Profile** — a named Claude config folder (`work` → `~/.claude`, `personal` → `~/.claude-personal`); it sets the
  login, plugins, settings and where transcripts live. Picked with the folder when starting a session.
- **Owned session** — a session the app started; its row exists from start and stays, across a quit and relaunch
  (its process still running in the session host) and after its process ends on its own, resting until the next message starts the process again, until the user
  closes the row (§ Saved sessions). A
  **connected session** is one a relay connection brought (a terminal session), as today.
- **App slash command** — a `/name` the app runs itself when typed in the message box, instead of sending it to the
  agent. Any plugin registers one through chat's page exports. Chat registers `/login`, `/logout` and `/status`, the
  terminal-only commands print mode refuses (`claude-stream.md` § Terminal-only commands), and `/clear` with each name
  a registered harness declares for it (`clearAliases`: Claude's are `/reset` and `/new`) (§ Flow, Clear).
- **Sign-in** — signing a profile in to its harness account, run by the harness adapter (`claude auth login` for
  Claude) and shown by chat in the sign-in dialog. **Account status** is whether a profile is signed in, and as whom.
- **Attached image** — an image pasted or dropped on the Chat tab, shown as a thumbnail above the message box and
  sent with the next message. A paste whose plain text is more than the name of a pasted file or a single URL is a
  text paste: the text goes to the editor and no image is attached (spreadsheet and word-processor copies carry a
  picture beside the text). Blank text, a file name or a lone URL (a Finder copy, Copy Image) attaches the image.

## Flow

```
 Space b n ─► start prompt (overlay): project (each project in settings, then Other folder… for the folder step:
                 │                     the app's recent folders and every folder the harness has sessions in, newest
                 │                     first, or the folder dialog), then profile, grouped under each agent (planned in `acp-adapter`, not built yet)
                 │                     (skipped with one profile in all; a project's pinned profile is its agent's only
                 │                     row, the cursor on it), then sign-in when that
                 │                     profile is signed out, then a new session or one of the project's or folder's
                 │                     saved sessions to resume; a registered resume section sits at the top of the
                 │                     project and session steps (`docs/features/session-log/design.md`,
                 │                     `docs/features/projects/design.md`); with no projects in settings, the
                 │                     prompt opens on the folder step
                 ▼
 chat main ─► sessions.open(info with no host session id for a new session, or the saved one's on resume) ─► row + Chat tab, selected
          └─► AgentHarness.start(...) ─► claude -p --input-format stream-json --output-format stream-json
                                            --include-partial-messages --verbose --session-id <id> (--resume <id> on resume)
                                            --permission-mode <the row's mode, auto without one> --permission-prompt-tool <the claude-code plugin's tool>
                                            --plugin-dir <the auri plugin> (--settings <role folder>/claude.settings.json when the row's role has one)
                                            (a row launched with `permissions: 'auto'`: --dangerously-skip-permissions --permission-mode bypassPermissions, whatever its mode)
                                            (--model <m> and --effort <e> when the user picked them and Claude confirmed)
                                            (--append-system-prompt <the registered instructions>, none when no plugin added any)
                 │ the harness reports the session id (minted by the adapter for a new session) ─► the row adopts it
                 │ claude starts the wigley plugin's relay.py, whose hello carries the same session id and the row id
                 ▼
 sessions relay ─► connect(info) finds the owned session by row id, else by host id ─► joins its row (no second row)

 user types ─► message box (vim), images pasted or dropped ─► Enter / Cmd+Enter
          ├─► `/name` an app slash command registered ─► its handler runs in the page; nothing goes to the agent
          └─► otherwise ─► chat main ─► AgentProcess.send({ text, images }) (Cmd+Enter during a turn: every unsent
              pending message first, § Pending messages, Send now)
 /login ─► chat main ─► AgentHarness.logIn(profile) ─► claude auth login opens the browser ─► sign-in dialog
          (link, paste-code box) ─► process ends ─► accountStatus confirms ─► dialog closes + toast
 claude stdout ─► adapter ─► ChatEntry added / updated ─► chat channel ─► Chat tab, drawn by the chat layout
 tool needs approval ─► permission_prompt tool call ─► permission entry ─► y / n ─► tool result to claude
 agent calls ask_round ─► forms ─► round popup over the tabs ─► user answers ─► submit ─► popup disposed ─► Chat tab shows
 turn ends, window unfocused or session not on screen ─► sessions.mark(row)
 row closed ─► confirm while a turn runs ─► AgentProcess.end() ─► row gone
```

## Agent harness seam

- `src/contracts/agent.ts` holds `AgentHarness`, `AgentProcess`, `ChatEntry` and `SessionControl`, replacing the
  one-shot `AgentClient`. The first ACP adapter (`src/main/acp/`), the mock agent (`src/mock-agent/`, its Forge entry) and
  `@agentclientprotocol/sdk` were removed; ACP comes back as the `acp` plugin's adapter of this contract, with no SDK
  (`docs/features/acp-adapter/design.md`; planned in `acp-adapter`, not built yet).
- The Claude adapter is `src/plugins/claude-code/main/`, the only place the app builds the `claude` command; the session host
  (`docs/features/session-host/design.md`) spawns it. It runs the installed CLI,
  one long-lived process per session, in stream-json mode, with the user's own login, plugins, skills and hooks. It
  is the built-in `claude-code` plugin, which registers the adapter through `services.agentHarnesses`. The `claude`
  path and the profiles are that plugin's settings (`claude-code.command`, `claude-code.profiles`): an empty
  `claude-code.command` looks `claude` up on the login-shell PATH, then in `~/.local/bin`, and the profiles name the
  config folders, since an app started from the Dock has no shell `CLAUDE_CONFIG_DIR`. Chat reads each harness's profiles as the registry publishes them in
  `core.agentHarnesses`, which leaves out a profile whose name an earlier harness already declares.
- A fake adapter in `src/shared/` plays scripted entries for the tests and the self-test, so the seam has two
  adapters now.
- The adapter, not the chat, reads Claude's JSON: it turns stdout events into chat entries (streamed text updates
  one entry in place; a tool call and its result are one entry, paired by tool use id). A layout reads an entry's
  raw events for anything the entry does not name.
- **Raw entries**: the adapter folds related events into their entries and gathers the rest into one raw entry per
  turn, re-sent under one id as it grows (the start hooks open the first). An event of a type the adapter has no
  name for gets a raw entry of its own, since it signals a new CLI event.
- **Controls**: the adapter declares its controls and reports their current values; the chat draws whatever it declares.
  Claude changes `mode` by a `set_permission_mode` control request and `effort` and `model` by sending `/effort <value>`
  and `/model <value>` as messages (`claude-stream.md` records each on the installed CLI). The adapter reads Claude's
  values like this: each control starts at the value the start carries, so a new row starts with its mode at `auto`, the
  value the launch passes, and its model and effort unset (null) until the first `get_settings` reply, and a resumed
  or cleared row starts with the row's mode and the model and effort the user picked; `default` mode is the `manual`
  choice; the model and effort also come from a `get_settings` control request, sent at process start and after each
  turn, local commands included, because no event reports effort and a default depends on the model, the flags and the
  profile: the reply's `applied` values replace the held ones, so the chips show what the process uses, or unset for a
  model with no effort. The last successful `/effort` or `/model` with a value among the control's choices also sets
  its control, and `/effort auto` clears effort until the reply. Claude answers a value it refused with a `success`
  result too, so any other value leaves the control alone, and the reply shows what Claude applied. The model also
  comes from the init event, and a full model name shows as its alias. A failed `get_settings` is logged and changes
  nothing. The adapter marks the uuid of each `/model`, `/effort` and `/compact` message it writes itself
  (`app-command-uuid.ts`), so a history read gives no user message for it.
- **Interrupt**: Ctrl+C ends the running turn by an `interrupt` control request, and stops every running subagent and
  background task by that request and a `stop_task` for each, with a turn running or none (claude-stream.md § Subagents,
  Probe 7). An interrupt that keeps background tasks, as a compaction deadline's does, sends no `stop_task`, and a
  running compaction is interrupted at idle too. The process stays open for the next
  message. A SIGINT would end the process. Ctrl+C always ends the running turn (a message queued behind it still
  runs): when neither the turn's result nor an answer that leaves nothing running arrives within 5 s, the adapter
  drops its turn state, posts the notice `The agent did not stop within 5 s; showing the session idle.` and shows idle. A
  second Ctrl+C while that 5 s grace is pending and the session still works posts `Interrupted again; ending the
  agent process.` and ends the `claude` process; the row rests and resumes on the next message.
- A result entry's `costUsd` is the difference between consecutive results, since Claude's `total_cost_usd` is
  cumulative for the process; a total below the last one gives `null`.
- **Locality**: listing a folder's past sessions and reading a transcript into chat entries are adapter
  calls, so Claude's undocumented transcript format stays in the adapter. A line it cannot read becomes a raw entry,
  marked `outsideConversation` when it cannot tell that the line belongs to the conversation. A message the running turn
  took in is saved as a `queued_command` attachment (`claude-stream.md` § Queued messages) and reads back as a user
  entry that starts no turn.
- Slash commands typed in the chat run as in the terminal (`/model`, `/compact`, `/wigley:build …`), except the
  app slash commands, which the app runs itself (§ Chat plugin).
- **Commands**: `AgentProcessEvents.commands` reports the session's commands and skills as the whole list of
  `AgentCommand` records each time: `name` and `aliases` without a leading `/`, and `description` and `argumentHint`
  (`''` when none). The Claude adapter writes an `initialize` control request as the first stdin line of a started
  process, because `init` waits for the first message (`claude-stream.md` § Initialize), and reads the answer's
  `commands` as the records. Each `init` then replaces the list: an `init` name takes the held record of that exact
  name; a name with none then takes the first record left that holds it as an alias; a name that matches none becomes a
  record with empty text; a record no name took drops. An `init` with no names leaves the list. The list reported adds
  the name after a `plugin:name` record's first `:` to its aliases, unless a held record is named it or holds it as an
  alias, so `/debug` offers the `debug` command ahead of `/wigley:debug`. The held records stay as the CLI listed them,
  so the merge never matches on the added alias. The session fold owns the records, so a failed `initialize` answer
  only logs and leaves the list to `init`, the answer stays out of the chat entries, and a re-attach rebuilds the
  records from the pipe log and writes no `initialize`. A process that started before the request existed has no such
  line in its log, so its list comes from `init`.
- **Messages carry images**: `AgentProcess.send` takes `{ text, images }`, each image `{ mediaType, data }` (base64,
  no `data:` prefix), and the `user` chat entry carries the same `images`. Claude sends them as `image` content blocks
  before the text block (`claude-stream.md` § Images); a resumed transcript's image blocks come back as the user
  entry's `images`, and the CLI's `isMeta` `[Image: source: …]` record shows nothing.
- **Accounts**: `accountStatus(profileDir)` gives `{ signedIn, account }` (`account` the adapter's one-line label,
  for Claude the email and the subscription); `logIn(profileDir, events)` starts a sign-in that reports its fallback
  link and its end, and takes a pasted code and a cancel; `logOut(profileDir)` signs out. Claude runs
  `claude auth status --json`, `claude auth login` and `claude auth logout` with the session launch's environment
  (`claude-stream.md` § Auth). The login's exit code is not measured, so Claude reads the status as the login starts
  and again when it exits: the sign-in finished only when the profile then reads signed in and the login exited 0,
  the profile was signed out before, or the account changed.
- **Project folders**: `listProjects(profileDir)` gives every folder the harness has saved sessions in, each with its
  newest change, so the folder step can offer them; for Claude, one transcript head per project folder names it.

## Sessions and tabs

- `sessions` main gains `open(info)` for an owned session: the row is added at once and the contributed tool sessions
  start; a new session's row opens with no host id and takes the one its harness reports. A relay connection joins
  an owned session's entry, its calls routed to those tool sessions, instead of adding a row: the row its hello's
  `row_id` names (the app's `WIGLEY_SESSION_ROW`), when that row has no host id yet, the hello names none, or the two
  match; otherwise the owned session holding the hello's host id. A retired host id is refused; the relay going away ends nothing, and a later relay joins
  again. A newer relay takes the join from an older one still connected (the harness restarting its MCP connection),
  and the older relay's later end leaves the join alone. The owned session's `end()` drops the row. Joining depends on the child not inheriting the parent's
  `CLAUDE_CODE_SESSION_ID` when the app was started from a Claude Code terminal, so the launch strips the
  nested-session environment (`claude-stream.md` § Launch). Closing an owned
  session's row ends it (chat ends the process), after the Chat tab's confirm while a turn runs.
- `markRound` becomes `mark`: one attention mark per row, raised by forms for a round and by chat for a finished
  turn.
- A round opens as a popup over its session's tabs (`addPopup`, `../session-popups/design.md`), which replaced the
  tab take-over (`SessionTabHandle.takeOver()`, removed): the selected tab never changes. A round for a session not on
  screen opens its popup inside that session and marks its row; the user's current session stays on screen.
- `MainServices.window` gains `isFocused()`, for the turn-finished mark.
- Kept as they are: the relay protocol and `relay.py`, the endpoint files, the MCP adapter, forms' round logic.

## Chat plugin

- `src/plugins/chat/`, depending on `sessions` and `keys`. Main keeps every owned session's entries, so a page
  reload redraws the chat whole (the dev server reloads twice at start).
- **Chat tab**: the entries under a floating composer: a vim message box and, under it, a status line, drawn in this order: repo, branch, the key prompts (`i`/`a`, then `J`, `K`, `V`, `y`, with no labels), the model · effort chip, every other
  control's chip, the status parts other plugins add (usage: spend), the running indicator. `J`, `K`, `V` and `y` carry no labels because labelled they overflowed the line at minimum width, and hiding them when narrow hid them in the default window. The box's cursor shape shows
  the vim mode (changed by ui-design plan C). Enter sends in insert and normal mode, Shift+Enter in insert mode adds a line, Cmd+Enter sends from any mode, and while a turn runs sends the pending messages with it (§ Pending messages, Send now). `i` /
  `a` focus the box, `j` / `k` move between blocks, `J` / `K` jump between messages, `V` starts or ends a range, `y`
  copies the range as markdown source while one is open (a range with nothing to copy, on an activity line or a permission card, toasts that and stays open), else allows a waiting permission, else copies the block, page `Esc` cancels the range, and a
  plain click moves the cursor to the block under it. A block is a paragraph, heading, top-level list item, code block,
  table or quote of a user or assistant message; any other row is one stop, and the turn and compaction dividers are
  none. When the transcript scrolls away from the cursor, it moves to the nearest block wholly in view; a block too tall for the view counts while any of it shows; with no such block, it moves to the nearest that shows. `j` or `J` onto the last stop scrolls to the bottom and follows, unless the stop is too tall for the view: then its start shows, and it follows only once a scroll lands on the bottom; a `j` or `J` that stays on a too-tall last stop while the list follows at its bottom leaves the list there, still following. A layout gets block stops when it draws the text with `kit.markdown`; an entry with no marked block has one stop; a body drawn later is not read until the next redraw; copy reads source lines by position, so copy per block needs the layout to draw `input.text` itself. `Enter` opens or closes
  the entry holding the cursor or the focused activity line and pulls back a focused pending message that carries no mail, `G` jumps to the latest, Ctrl+C interrupts and pulls back every unsent pending message with no mail
  (§ Pending messages). The transcript shows the messages, permission prompts, notices, turn dividers and pending rows; the agent's
  steps show in the session hub's activity dock (§ Activity dock), and in the transcript as
  activity lines only under a layout that sets `activityInTranscript` (§ Activity line). Each `result` entry is a
  turn divider, its step count the main agent's steps since the last user message or result. While the box
  has focus no entry is marked and the box draws no focused frame; once it loses focus (Esc) the cursor's block (the entry, when it has no blocks) shows a
  thin left bar (DESIGN.md § Keys and focus). These keys act only on the Chat tab on screen and its session: on any other tab or mode they do
  nothing, and the control pickers and the chat's dialogs close when another session's Chat tab shows, or when the
  shown session's process exits (the image viewer stays open then; the start prompt and the sign-in dialog, tied to
  no session, stay open). A resting session (§ Saved sessions) keys in the
  same `chat.chat` scope as a running one; interrupt and the control pickers log and do nothing until its process
  runs.
- **Activity line**: under a chat layout that sets `activityInTranscript: true`, the entry list groups each run into
  one slot, a cursor stop, drawn by the layout's `activity` part. The
  default layout sets it `false`: the list then builds no slot and no cursor stop for a run or its steps, and the agent's work shows in the activity dock alone. A user layout that leaves the flag out takes
  `default`'s. Everything below holds while the flag is `true`.
  - **Time**: each line ends with how long its run took, from the entry before the run (the user message or mid-turn
    assistant text; a run that opens the list starts at its first step) to the entry after it, compact in tabular
    numerals: `8s`, `42s`, `1m 05s`, `1h 02m`. A live line's time ticks once a second to now, so it covers the
    thinking before the first step; only that line redraws. A finished run that is the last entry ends at its last
    step.
  - **Live run**: drawn as a finished run's line that grows as steps arrive, its time ticking; the activity dock
    (below) carries the live look.
  - **Finished run**: one dim line, the step count, the tools used and the time, such as
    `6 steps · Read 3 · Bash 2 · Edit · 42s` (most used first, a single use named alone); a failed tool step adds
    `· 1 failed` in the error colour before the time.
  - **Open**: Enter on the focused activity line, or a click on it, opens it, and again closes it. The open line keeps
    its summary line and lists one plain row per step under it, each drawn by the `tool`, `thinking` or `raw` entry
    builder; under a layout that sets `activityInTranscript`, the built-in tool and thinking rows end with the step's
    time (`· 4s`), from the step to the next entry that is not another agent's, shown once that entry arrives; each step row is a cursor stop, `j` / `k` walk into them, and Enter on a step row opens its input and
    result in place. Closing the line makes it one stop again; a cursor on one of its steps moves to the line. A cursor
    following the last activity line stays on it as steps arrive, and `G` lands on that line, until the open run
    overflows: at the bottom, whether or not the list had to scroll there, the cursor moves to the nearest step in view, and it follows the last step from there. A line stays open or
    closed by itself across a layout reload, a history read and the live run finishing.
  - Permission prompts, notices and the turn result stay entries of their own, and each ends the run before it.
  - The key log lines are `focused activity line`, `expanded activity line` and `collapsed activity line`; a step row
    logs as its entry kind does (`focused tool entry`).
- **Activity dock**: the Main agent section of the session hub (`docs/features/chat-bar/design.md` § The session hub),
  drawn by the layout's `working` part. While the hub is not visible, the layout's `workingLine` part draws its time and
  state, or its finished line, into the composer's `working` slot, under the composer parts and above the attached images
  and the box; while the hub is visible and the turn runs, the same part draws the time and state as the turn line, the
  transcript's row after the last entry, which is no cursor stop; all read one dock. A chat-only row's composer has no
  activity line (`docs/features/chat-bar/design.md` § The composer, top to bottom), so while its hub is not visible no
  line shows the turn, and a compaction shows only as the box's compacting mark. It shows the running turn while the session works on one or waits on a permission answer (the harness reports `working`
  or `waiting`), then the finished turn's one line until the user sends the next message. While the session is idle with
  no finished turn to show, the slot is hidden and takes no space. It is display only: not a cursor stop, and it adds no
  key. It counts only the main agent's tool calls (a `tool` entry's `agentId` is `main`); a subagent's calls show in its
  agent strip box. Settled from the user's sketch in an interview on 2026-11-02, and moved into the composer in a second
  interview that day (`docs/features/chat-bar/plan-activity-dock/`), then into the session hub on 2026-11-03.
  - **Header**: the turn's time, the state word, and `…`: `1:05 Working…`. The time counts from the turn's first
    entry to now: the later of the last user entry (a queued message from when it was sent) and the entry after the
    last result, so a turn Claude starts on its own after a background task counts from its own start. While the
    turn holds no entries, the dock keeps what it showed: a live dock drawn then counts from when it was drawn, and
    one live when the result lands keeps the finished turn's live look until the session goes idle. It ticks once a
    second, as `m:ss` (`h:mm:ss` past an hour).
  - **State**: one of four, the first that holds: **Waiting** while a permission entry in the turn is unanswered,
    **Working** while a tool in the turn has no result, **Writing** while the last entry is streaming assistant
    text, else **Thinking**. A pure module picks it, so a layout only words it.
  - **Action box**: the main agent's latest tool calls in the turn, oldest first and the newest highlighted, each the
    tool and what it acted on, a file path as its file name (`Read chat-kit.ts`, `Bash npm test`). The built-in
    layout shows 3 and lists tool calls only: thinking shows as the state. The part's input carries every step of
    the turn but the subagents' tool calls, so a user layout may list more.
  - **Tool counts**: every tool the main agent used in the turn with its count, most used first, always numbered, a
    chip each in the hub (`Read 3` `Bash 2` `Edit 1`).
  - **Finished line**: once the session goes idle, the dock shrinks to one dim line, the word, the time and the cost
    (`Done · 1m 05s · $0.57`), over the tool count chips; the composer's one line adds the counts to it
    (`Done · 1m 05s · $0.57 · Bash 6 · Read 2`). The finished turn is every entry since the
    user's last message, so a turn Claude ran on its own after it (a `success` result) joins it, and the line
    updates in place when such a result lands before the user sends again. The word is `Done` when the last result's
    stop reason is `end_turn` or `success`, else the stop reason itself (`max_tokens`). The time runs from the
    user's last message to the last result, compact (`8s`, `1m 05s`, `1h 02m`). The cost is the sum of every result's
    cost since that message, in cents (`$0.57`); a result with no cost adds nothing, and the line shows no cost when
    no result has one. A finished turn with no result entry (the process ended without one) shows no line. Sending
    the next message starts the next turn's live dock in its place.
  - **No live cost**: Claude reports cost only when the turn ends (`claude-stream.md` § Result), so only the
    finished line shows it. A live estimate from token counts and a price table was rejected for keeping Claude's
    prices out of the app.
- **Pending messages**: a message sent while the harness reports the session's turn running (the process runs and
  its own activity is not `idle`) is not written to the agent. A turn Claude runs on its own after a background task
  ends counts as running too: the session shows working through it, its messages wait, and the turn-finished mark
  fires when it ends. Written into a running tool turn, Claude would fold a message into it with no turn of its own
  (claude-stream.md § Queued messages), so chat holds it until the turn ends, unless the user sends it now (Send now
  below). A permission call left waiting after the turn ended
  queues nothing; a running turn waiting on a permission still queues. Chat main holds the message in the session's
  queue (the `chat.queued` slot, keyed by session, oldest first, each with an id of its own; kept across a page reload, and saved
  with the session's record so a relaunch that re-attaches the session shows and sends them,
  `docs/features/session-host/design.md` § Re-attach), and the Chat tab shows it as a pending row after the last entry, drawn by the layout's `queuedMessage` part:
  dim, with a `pending` label on its own line above the text (`pending · 2 images` when it carries images; `sending` in place of `pending` once sent now). The code names these **queued**
  messages, after claude-stream.md § Queued messages, since `pending` already names chat main's waiting permission cards and a
  restored session's unread history.
  - **Sending**: when the harness reports the turn ended (activity `idle`) and a message is queued, chat main writes
    the oldest unsent queued message to the agent and swallows that `idle`: the activity the session shows does not change,
    so it shows no idle between turns. Each queued message runs as its own turn, in the order sent, so the
    turn-finished mark fires once, after the last one. A write that throws puts the message back at its place in
    the queue and logs `queued message <id> not sent: <error>`. Every message, sent at idle or sent now, joins the
    transcript as its user entry when the agent takes it in, at the place it really ran: the Claude adapter adds the
    entry on the message's `started` lifecycle line (claude-stream.md § Message lifecycle), or at the write when the
    CLI's init has reported no lifecycle; a message sent before that init joins on it. `AgentProcess.send` returns
    the id that entry will carry.
    - A user entry's delivery says how far the message got toward the model. `Received` shows only on the latest user
      message holding a delivery, by the default layout's choice through `isLatestDelivery`, so a user layout can draw
      its own rule; `Sent` and `Not received` stay.
    - Slash text that no `requesting` line named ends with no delivery: a local command never reaches the model, so
      `Not received` would be a false alarm. Slash text a request named ends as plain text does.
    - Fallback mode claims nothing, since it has no uuid evidence.
    - A `Not received` message has no retry and does not change how a message returns to the composer.
    - A bare `message_start` was rejected as the signal: it would mark a folded message received one request early. A
      real main `assistant` line with no `message_start` counts as a response.
  - **Send now**: two routes write a message to the agent at once, ahead of the rest of the queue. Cmd+Enter on the
    focused pending row, with the box unfocused, sends that row only (`chat.sendNow`, bound to `<D-Enter>` in
    `chat.chat`); the rest of the queue keeps waiting in order. Cmd+Enter in the box, while the harness reports the turn
    running, sends every unsent pending message in the order written, then the box's text and images as a last
    message; with the box empty it sends the pending messages alone and leaves the box and the entries as they are,
    and with no unsent pending message it sends nothing and logs `nothing to send`, as Enter does. While the turn
    runs the status line's running indicator shows `⌘↩ send now` beside `stop`. While the session is idle it sends the box as
    Enter does, and an app slash command in the box runs as on Enter. While the turn runs and no compaction is under
    way, main sends each message with `now` (`AgentProcess.send`): Claude ends the running turn, aborting its tool or
    reply, and runs the messages sent now as the next turn (claude-stream.md § Send now). Main writes plainly instead
    while a compaction runs, so the compaction finishes first; for slash text, which may start one; and behind a
    message written plainly that the agent has not taken in, which a message sent now would run ahead of. The page logs `sending a pending message now in <session>` for a row and
    `sending now in <session>` for the box; a refused call logs `sendNow failed: <error>` or `sendAllNow failed:
    <error>`, and a refused box message goes back into the box. Main logs `nothing to send now in <session>` when
    the box call finds nothing unsent and no message. Main writes each message and keeps its row in the queue,
    marked sent (`QueuedMessage.sentEntryId`, the id `send` returned), and the row's label reads `sending` until the
    entry with that id arrives, which drops the row. A send-now for a message no longer queued does nothing and logs
    `queued message <id> no longer queued`; one for a sent row does nothing and logs `queued message <id> already
    sent`. A write that throws leaves the row unsent, logs
    `queued message <id> not sent: <error>` and stops the box call there. When the harness reports the agent dropped a sent message without taking
    it in (`AgentProcessEvents.messageDropped`: Claude's `cancelled`, `discarded` or `refused` with no `started`
    before it), main returns it to the box and logs `sent message <id> returned: never taken in`; main holds every
    message it writes, idle sends included, until its entry arrives, so a dropped idle send returns the same way. The
    event carries the message, so one written before a relaunch returns too: a drop the re-attach's replay finds, one
    that comes live after it, and one the replay left held when the process closes. The saved record keeps the ids
    returned for its process, so a replay of a drop already returned logs `dropped message <id> already returned` and
    returns nothing. A sent-now row the agent drops returns as the row holds it, its mail included: a row carrying mail
    goes back to the mailbox (§ Mail), never to the box. A drop of a message written before a relaunch or
    a re-attach, which chat holds no record of, returns as the harness's text with its mail messages taken out, since
    the mailbox still owes them (it rebuilds its queue from its receipts at start); a text that holds only mail returns
    nowhere, logged `sent message <id> dropped: it held only mail`.
  - **Into the running turn**: a third route, `sendIntoTurn`, is for another plugin, not the box: forms writes a
    submit's `Approved in form: <action>` lines through it (the agent-forms wake's `sendBeforeAnswers`). While the harness
    reports the turn running, with no compaction running, main writes the message plainly at once,
    never with `now`, which would abort the running tool (the `ask_round` call that is returning the answers), so
    the turn folds it in after that tool's result (claude-stream.md § Queued messages). Its row shows in
    `chat.queued`, marked sent, until its entry arrives. The call resolves true once the harness reports the
    message queued (`AgentProcessEvents.messageQueued`: Claude's `queued` lifecycle line, claude-stream.md
    § Message lifecycle) or its entry arrives with a delivery, and false once the agent drops it, the process ends,
    the row closes, or an entry arrives with no delivery (a CLI with no lifecycle gives it at the write, which
    confirms nothing); such a message never returns to the box. Outside a running turn, during a compaction, and when
    the write throws, it writes and queues nothing and resolves false (logged `message not sent into the turn of
    <session>: no turn takes it in` for the first two): chat never writes it late. A line the CLI
    already holds can still fold into the turn after the caller's timeout, or run as a turn of its own after an
    interrupt; cancelling it would take the interrupt's cancel-queued request, not used here.
  - **For review**: a fourth route, `sendForReview`, is for a caller that needs the number of the turn that took its
    message in. While a
    turn takes messages in, as `sendIntoTurn` reads it, main writes the message into that turn as `sendIntoTurn`
    does; otherwise it sends as `send` does: queued while the row waits, written at idle, starting a resting row's
    process. The call resolves with the number of the turn that took the message in (**Turn numbers**, below), read when the
    message's entry arrives `received`; an entry still `sent` settles nothing, and the call waits for its next
    delivery. When the row shows `idle` at that moment, or the entry comes with no delivery (a CLI with no lifecycle
    gives it at the write), it resolves with the number of the next turn that starts. It resolves null when the agent drops the message or the model never gets it (its entry arrives with delivery `notReceived`), its process ends before the message is taken in, the
    row closes or clears, its write into the turn throws, or its queued row leaves the queue unsent (returned to the box or removed). The call rejects for a session chat does not hold at the call (`send`'s refusals), and resolves null when the row closes while the call waits on its attach. A message whose call resolved null because the agent dropped it, its process ended, its row cleared or an interrupt took its queued row out comes back nowhere, neither queue nor box: the caller handles it (a drop logs `sent message <id> dropped: its review went to the user`); the user's pull-back of a review row with no mail returns it to the box. A message the CLI takes
    in at a turn's tail and runs as a turn of its own keeps the same number: the row shows working while any message
    it wrote is still open (claude-stream.md § Message lifecycle), so no `idle` crossing comes between the two.
  - **The user's own**: a message marked as the user's own (`UserMessage.byUser`: the page's sends, a form's
    answers) is the user's word, and a saved queue keeps the mark. Chat holds no row's deliveries: the stop hold of a
    manager the user stopped is the mailbox's, which keeps the manager's mail while the user's own messages reach it
    on chat's path (`docs/features/mailbox/design.md` § The stop hold). `turnFinished` carries `stopped`, true when
    the turn ended idle after the user interrupted it.
  - **A refused turn**: a turn the provider refuses until the user acts or a limit resets stands on the row as
    `ChatSessionInfo.blocked` (`docs/features/mailbox/design.md` § A refused turn). Chat adds one notice and stops
    nothing of the user's own: the user's next send, a compaction, a clear or a sign-in ends the block, and so does the
    reset time, with the `unblocked` event, which carries the block's `reason`. A `signIn` block also ends on a login that
    works, made anywhere (`chat.loginWorked`), and the mailbox then tells the row to carry on (`signed-in`).
  - **Send prefix**: a plugin that owes a row text which should lead the row's next turn, not start a turn of its
    own, registers a reader through `addSendPrefix` (the mailbox's `next-turn` mail). At each write
    that starts a turn — an idle `send` once its gates let it through, the next queued message at a turn's end, a
    held row's release after a compaction, a swap's first message (carried text, approval lines, send prefix, message) —
    chat asks every reader for the row's `SendPrefix`, in registration order,
    and writes their texts joined by a blank line, then a blank line, then the message's text. Slash text takes no prefix, and the
    texts stay owed for the next write. Writes into a running turn (send now, `sendIntoTurn`) and a launch's first
    message ask no reader. Once the agent takes the message in, chat calls each text's `delivered` with the number of the turn that took it in (Turn numbers, below); a write that throws calls each text's `returned`.
    Chat keeps the message as sent without the prefix: the first-message title comes from it (a write into a running turn, `sendIntoTurn` or a prefix-only write into a turn the agent began, registers none), and a return to the box
    (an interrupt, a process end, a clear, a drop) puts it back without the prefix and calls each text's `returned`. A
    drop that a re-attach's replay finds has no record of its prefix and returns as written. A reader that throws
    counts as null; it, and a `delivered` or `returned` that throws, is logged.
    A turn that starts with no write — Claude's own turn after a background task ends, with no write since the row
    last went idle — asks the readers at its `turnStarted` and writes their texts into that turn alone, never by
    `send`: `delivered` runs once the agent takes the write in, and a write it only queued in a turn that is then
    refused hears `returned`. While that write is unsettled chat asks no reader for the row. A `turnStarted` raised while a compaction runs asks no reader.
  - **Marked text**: only text the user typed or submitted draws as the user's message. Everything else the app or an
    agent writes into a session as a message carries a mark in the text itself, so a history read still knows it.
    Mail has its envelope line (Mail, below); the two other marks are:
    - **App note**: lines the app adds for the agent, in a block from `[note from app:<plugin>]` to `[end of note]`
      (`src/shared/app-note.ts`).
    - **Written-by mark**: a whole message the app or an agent wrote, such as a `start_session` prompt or a feature's
      launch brief, carries the line `[written by app:<plugin>]` or `[written by "<session title>"]`
      (`src/shared/written-by.ts`). It leads ordinary text. Slash text takes it as its last line, and a bare `/name`
      on the same line, so the command still expands.

    `Approved in form:` lines, the managers' forwarded approvals and the scoped-agents ask carry the user's own words
    and stay unmarked.
    - **Drawing**: a user message's input holds `injected` rows beside `mail`, one per app note (`note`) and one for
      a written-by mark (`brief`), and `text` is what the user typed. The default layout draws collapsed rows above
      that text: the notes, the mail, then the brief. An app's row reads `from the app` and draws dim; a session's
      reads `from <title>`. A chat-only row leaves app notes out of its entries and draws briefs.
    - **Titles**: a row's first-message title and a saved session's title read the message through `titleText`
      (`src/shared/title-text.ts`): without app notes or the written-by mark, or the first mail's body when the
      message opens on mail. A restart's carried text is cut from them.
  - **Mail**: the mailbox (`docs/features/mailbox/design.md`) is chat's only sender of app and agent mail, through
    its chat transport (§ Delivery, The transport seam). Every message an agent or the app sends a session reaches
    chat that way; chat has no send of its own between sessions. A message that carries mail lists each mail message
    as a note (`UserMessage.mail`, a list of `MailNote`: `id`, `from`, `kind`, `subject`, `copy`, `event`), and a
    send prefix text carries the notes of the mail it holds.
    - **The envelope is in the text**: the text holds each mail message under the mailbox's envelope line
      (`[#<id> <kind> from "<title>" at HH:MM]`, written by the mailbox's `envelopeLine`), and chat writes it as
      given, adding no frame line of its own. The page reads the envelope lines back (`readEnvelopes`). So the agent
      knows who wrote each message and that the user did not, and a transcript that a history read rebuilds at the
      next app start still knows every mail message: a manager's chat stays clean across a restart. The notes
      themselves never reach the harness.
    - **Drawing**: every row that is not chat-only draws each delivered mail message as one collapsed row with its
      sender tag, kind and subject, opened to its body on click; an app event (`event`) draws dim. A chat-only row
      draws each user entry with its mail taken out, with its images; an entry left with no text and no images draws
      nothing, and neither does a pending row whose message carries mail. A harness turn that mail alone started (its
      first message came before any work of the agent's, and each message it took in holds mail and, app notes
      aside, no other text or image) draws nothing there from that message on: no steps, no reply, no result, an
      error notice, a notice answering a command the user typed (`answersUser`) and a message tool call excepted. A message of the user's that joins such a turn draws the whole
      turn, and the list rebuilds when one does. Every other turn mail started draws as before. A message tool call
      is the main agent's call of a tool another plugin adds through `addMessageTool`, whose input's `text` is a
      non-blank string and whose call did not fail: every row draws it as a plain assistant message holding that
      text, in its step's place, and chat knows no such tool by name. `Received` goes
      on the latest drawn user message. Chat knows no reason
      for it: another plugin decides through `addChatOnly`, a reader asked per row, and chat publishes the
      answer as `ChatSessionInfo.chatOnly`, true when any reader says so; the same flag draws the row's composer as
      the box alone (`docs/features/chat-bar/design.md` § The composer). Chat asks again at the row's open, at a
      registration or its disposal, and at a handle's `changed()`.
    - **Taken in.** Chat names the turn that took mail in on the call that carried it, the one channel the mailbox
      reads: its `sendForReview` call resolves with the turn's number, and a send prefix holding mail hears
      `delivered` with it (Turn numbers, below). Chat emits no mail event of its own. A message chat queues takes its
      mail in only when chat writes it. The saved queue never keeps mail: the mailbox owes undelivered mail again at
      app start from its own logs.
    - **Returned.** A message carrying mail that comes back unread — a drop, a process end, a clear, an interrupt
      taking it out of the queue — never goes to the box: it is the app's text, not the user's. Chat drops it, its
      `sendForReview` call resolves null or its prefix hears `returned`, and the mailbox puts those messages at the
      front of its queue (the mailbox owns requeueing, so chat holds no mail across an interrupt). A drop chat holds
      no record of returns the rest of the message to the box and leaves the mail to the mailbox's own logs.
    - **Taken in late.** A let-go a replay can undo settles each written message's call null, so the mailbox owes its
      mail again. Chat emits `mailTakenInLate { sessionId, ids, turn }`, with the ids of the mail the text holds and the
      row's turn then, and the mailbox counts that mail delivered. It fires when an attach's replay, after a let-go or a
      relaunch, shows the process received mail, or left it waiting and the process then receives it; when a queued or
      later message or prefix brings mail that the saved conversation of a row with no process, read once before its next
      start, holds answered under the same envelope line, its body equal or running on after a blank line; when a
      recovered swap finds its first message taken in; and for each later message or prefix that brings mail found so,
      which is then not written, and a send prefix's reader that named it taken in is asked once more for the rest. A
      message bringing mail the replay left waiting waits, unwritten, until that settles, and one already queued when
      the replay shows it leaves the queue unread. One id can come more than once.
  - **Returned messages**: every return (a pull-back, an interrupt, a clear, a process end, a drop) stays with the row
    until the page puts it in the box, since no page or tab may be there to take it, as during a re-attach's replay
    at startup. Main holds each message in the `chat.returned` slot, keyed by session (each with an id of its own),
    and in the saved record. The page puts those it has not placed in the box when `chat.returned` changes and when
    the tab mounts, then calls `returnedPlaced`, and main drops them from the slot and the record.
    A quit before that keeps them: the relaunched row returns them to the box again.
  - **Pulling back**: a pending row is a cursor stop after the last entry, so `G` and a following focus land on the
    newest pending row when any exist. Three routes pull a message back: Enter on the focused row, a click on it, and
    `<Leader>cp` in the box, which pulls back the newest unsent. Each logs `pulling back a pending message in
    <session>` (`no pending message in <session>` for `<Leader>cp` with no unsent row). Main takes the message out of the queue and returns
    it, and the page puts it into the box the way a refused message goes back: its text on its own line above
    anything typed, its images ahead of any attached. `putBack` returns whether the box took the messages, and each
    caller logs its own line: `pulled back <n> message(s) in <session>`, or `put the refused message back in
    <session>` for a refused send. A pull-back for a message no longer queued (already written to the agent, returned,
    or pulled back) does nothing and logs `queued message <id> no longer queued`; one for a sent row, which the agent
    already holds, does nothing and logs `queued message <id> already sent`. A row carrying mail (a message main keeps queued) does not pull back by any route: it draws no pointer, and `pullBackQueued` is the one gate: a click, Enter and the `chat.pullBackMessage` command all log `pending mail stays queued in <session>` and pull nothing, and `<Leader>cp` skips it for the newest unsent row without mail. A `chat.returned` change for a session with no tab
    changes nothing, and the tab reads the slot when it mounts. The key log lines are `focused pending message` for `j` / `k` onto a pending row and
    `following the latest entry` for `G`.
  - **Interrupt and exit**: Ctrl+C returns every unsent queued message with no mail and no `sendForReview` call following it (that call resolves null), oldest first, then interrupts the running
    turn; the oldest ends at the top of the box. A sent row stays: Claude's interrupt cancels nothing it holds, so the
    message runs as its own turn straight after (claude-stream.md § Queued messages, B). A process that exits, and Clear,
    return every queued message, sent rows included, and every written message not yet taken in, in the order written
    (a row counts from when it was queued, a message with no row from its write), so nothing is
    written to a process started later without the user sending it again. Each also settles every waiting `sendIntoTurn` call false and every `sendForReview` call null.
  - A send gate's `wait` verdict (`docs/features/own-restart/design.md` § The send gate) holds the message in the queue
    until its promise settles, with the outcome send, next, compact or taken. The queue also waits behind a wait, a note
    turn, a swap and a recovery.
  - App slash commands run at once, working or not, and never queue; the agent's slash commands queue like any
    message.
- **Saved sessions**: every session chat runs — started, resumed, or launched by another plugin — is saved in
  `open-sessions.json` in chat's plugin data, except one launched `ephemeral` (a demo session): that row is never
  saved, its folder never joins the recent folders, and its `sessionOpened`, `sessionClosed`, `sessionCleared` and
  `processEnded` events carry `ephemeral: true`. A saved row holds its host session id, its row id (`rowId`; the restore reopens the row
  under it), folder and profile, its `titles` (the user, agent and first-message titles; a file without them reads as
  untitled), its last process's
  id (none while a clear's fresh process has not reported its session id), the controls and resume flag that process launched with, the controls the row holds and the values the user
  picked, the entry ids of the messages that process dropped which already went back to the box, and its unsent queued
  messages and the returned messages the page has not placed, with their images (a file without any of these reads as none), its `activeMs` (`docs/features/session-clock/design.md`; a file without it reads as 0), whether it was launched `unattended` (a file without it reads as false), the `permissions` it launched with (`'default'` or `'auto'`; a file without it reads as `'default'`), the `role` it runs as (a file without it reads as null, which starts as `defaultRole`), whether it is `headless` (a file without it reads as false), its own `instructions` and its `owner` (a file without them reads as none and null), the texts the user sent from its composer by key or click, `typed` (the newest 50, each at most 2000 characters, kept across a clear; never a send an agent's command run starts or chat refuses; a file without it reads as none, and a malformed one makes the file unreadable, as any other bad field does), in row order, with the selected
  row (null when it names no row chat still holds), whether a message was ever sent, and whether a turn was running. It
  also holds `pastHostSessionIds`, `approvals`, a `swap` record and a `noteTurn` mark, and a restore that finds either
  of the last two recovers (`docs/features/own-restart/design.md` § Quit and recovery). A
  new, resumed or launched session is saved only after its process starts, and a new or launched one only once its
  harness reports its host session id, so a start that fails leaves no record. A
  close of its row removes its record — the user's, a failed start's, `closeSessionsIn`'s, or chat main's `close`; quit, `install-app`, a process exit and a chat plugin reload keep it.
  Plugin data is per app instance, so the stable and dev apps, drive runs and the self-test each keep their own list.
  Quit and `install-app` end no process: the session host keeps each one running, and quitting only disconnects the
  app from it (`docs/features/session-host/design.md`): chat's main part's stop saves once, detaches each held process, kills only a running process no row holds, and ends its rows, which removes no record. `chat.stopAll` (`<Leader>bX`) ends the process of every owned session chat holds
  and leaves each row resting. On start, chat opens a row for each record, in order and unselected, then
  selects the saved row. A row whose process the host still holds is **re-attached**: the harness replays its pipe
  log, the row shows the transcript up to that process's start and then the process's own entries, and it carries on
  live (`session-host/design.md` § Re-attach). Every other row **rests**, holding no process. A row whose harness
  leaves the registry (its plugin stops or reloads) **waits**: chat detaches its process, which keeps running on the
  session host, rests the row with the notice `<label> is not loaded. This session waits for it to load again.`, and
  refuses a send, Send now, clear or control change until the harness registers again; then the row re-attaches
  through `attach` as a relaunch does (`agent-harnesses/design.md` § A harness reloading). A restored record whose
  harness is not registered waits the same way. Chat forgets a row's written messages and sent rows, as a relaunch forgets them, only while a replay can still return what the process dropped: the attach replaying now, or a later attach of a process left running unheld on the host. A row that lets go of its process this way, or whose attach finds none to hold, forgets them and the replay returns any the process dropped; the process chat ends below (no settled host id) returns its held messages as an exit does, so plain ones go to the box, mail goes back to the mailbox (`mailReturned`), and a reviewed one settles null and goes nowhere. Every `sendIntoTurn` call waiting on that process settles false and every `sendForReview` call null, owed send prefix texts stay owed and lead the row's next write, and on the forgetting branch unsent queued rows stay queued; the returning branch sends unsent plain rows to `chat.returned` and reports rows carrying mail returned (`mailReturned`). A row whose process has not reported its session id yet, or is a
  clear's fresh process, cannot be found again, so chat ends that process instead of detaching it, logs it, and the
  row waits with none. A record whose host id is already open, or whose open throws, is skipped and logged; a skipped record that holds queued or returned messages stays in the saved file, so the next start tries it again. A restored
  row that was ever sent to has its earlier conversation read from its transcript once, on the first show of its Chat
  tab or the first send, whichever comes first, while its harness declares its profile, so start reads no transcripts,
  except for a row whose turn was lost (**Lost turn**, below); a send reads it before starting the process, so the read
  never holds the new turn. A plugin that needs the history read (auto-retro, for a restored retro row) waits on chat's
  `loadHistory` export, which resolves `read` only once chat has read it, trying again after each read, harness return,
  harness refresh (a profile coming back), row close or clear, session host connect (a list the host refused, for a host
  not started or a dropped link, may answer then), 5 s after a try the host's list refused (one shared timer,
  `HOST_LIST_RETRY_MS`, armed again only while a try still sees a refusal, since a reply timeout on a link that stays up
  brings no connect) and chat stop; `unreadable`, with the reason, while the row's unheld process runs in another app
  version, since chat cannot see it end; and `gone` once chat no longer holds the row. A plugin that needs only the
  row's process state (the reopen of agent forms) waits on the `settled` export, which reads no history and runs one wait per row for all its callers: it resolves at
  once for a row running, attaching or at rest, for one whose process runs in another app version, for one chat gave up
  re-attaching (`UNHELD_ATTACH_LIMIT`) and for a session chat does not hold; for a row recovering a swap or a note turn,
  waiting on its harness or a missing profile, or left unheld by a refused host list, once that clears or the row
  closes. While it waits it lists the host itself, since the unheld check watches only a row with a saved turn. The first message sent in a
  resting row starts its process (`--resume` when a message was ever sent, else `--session-id`); app slash commands run
  without one, its controls show what the record held, and the agent's slash commands and the controls' current values
  fill in once it runs. Every process start in a row passes, in `AgentStart.controls`, the `mode` the row holds now as
  `--permission-mode` (`auto` when the row holds none), whoever set it, since a mode narrows nothing: a `plan` Claude
  entered after the user approved its `EnterPlanMode` card carries over. Every start and attach also passes the row's
  `AgentStart.permissions`, the `permissions` it was launched with (`'default'` when left out), so a permissive row
  launches in `bypassPermissions` at each start, whatever mode the row holds. The bypass is granted at launch only:
  Claude refuses to enter it mid-session in a process launched without `--dangerously-skip-permissions`. It passes `model` as `--model` and
  `effort` as `--effort` only once the user picked them through `setControl` in the row and a controls report from the
  same process then held the picked value, or typed them as a command Claude took: a pick Claude refused, or one a clear
  or exit cut short before it resolved, is never passed. The adapter names a taken value in its controls report
  (`typed`), as typed: one of the choices, or a model whose result text says it was set, so a typed `/model opus[1m]`
  goes on as `opus[1m]`. The newest of a pick and a typed value is what a start passes, and any other report never
  changes it, so a typed `/effort low` after a pick of High starts at Low. A report of no value for the control
  drops the pick: after `/effort auto`, or on a model with no effort, the next start passes none for it. A typed value
  Claude refused leaves the pick alone: the adapter goes by the choices and the result's text, because Claude answers a
  value it refused with a `success` result too: `/effort hihg` after a pick of High keeps High. One of the
  choices counts as taken whatever the text says. A model or
  effort Claude only reported is not passed, so a profile's own model (`opus[1m]`, `opusplan`, a pinned id), which the
  chip shows as its alias, is never narrowed to the alias. So a row resumed after its process exits, or cleared, keeps
  its mode and the model and effort the user picked, and its chips show them from the start. A restored row, re-attached
  or resting, keeps them the same way: its record gives it the held controls and the picked values, a replay's one
  report, the fold's final state, then replaces the held values and drops a pick only when its final value is null (a
  clear then a settings reply inside the replay leaves the pick), and its next start passes the mode it holds and the
  picks. A record with no controls opens with none and passes none, so its first start runs in `auto`. Every start also
  passes `AgentStart.instructions`, the text plugins registered through `addInstructions` in registration order, as one
  `--append-system-prompt` value joined with a blank line; no flag when none are registered. On a resume the Claude CLI
  sends the system prompt it recorded on the conversation's first request until compaction (`--system-prompt-snapshot`,
  on by default), so a resumed conversation keeps the instructions of its first launch. After the global texts come the
  rules of the row's role (its `rules.md`, read again before each start; none for a role without rules or one the roles
  folder lacks), then the row readers' texts (`addRowInstructions`), in registration order, then the row's own: chat
  asks each reader at every start of a row's process, a launch, a relaunch, a resume, a `/clear` and a Clear & build,
  with the row's id and `startedBy`, the launching row during a launch's first start (the link a launcher makes on
  `sessionOpened` lands after that start), else null. A reader returns the row's text, a list of blocks (one it could
  not read as an `UnreadPins`, § Changed pins) or null; one that throws is logged
  and counts as null. The managers plugin reads a worker's note and its manager's rules this way. A worker whose link or
  rules change while it rests gets the change at the start of its next turn's first message (Send prefix), since a
  resume keeps the old system prompt. A `launch` or `resume` request's own `instructions` follow the global ones at
  every start of that session's process, saved with the session, so they hold across `/clear` and a relaunch, and across
  a resume only when the request carries them again or chat still holds the row.
  A session whose process exits while the app runs rests the same way, a notice in its chat giving the exit and its
  reason. `ChatSessionInfo.userStopped` is true from the exit of a process the user stopped (`chat.stopAll`) until the
  row's next process start, and false for every other rest, a row restored at app start and not started since
  included; it is not saved. The mailbox reads it to leave a row the user stopped resting
  (`docs/features/mailbox/design.md` § The recipient's state).
  `ChatSessionInfo.endedTurn` is true once an agent turn, a live app compaction being none, ended in the row's current
  process, and the workflow engine reads it to tell a process at rest after a turn from one started since a cut turn.
  **Lost turn**: a row whose turn was running when chat let go of its process, at quit or as its harness left, and
  whose process ended before chat held it again. Chat emits `turnLost` once for it, and `finished` says how the turn
  ended:
  - `true` when the process was last seen in an older app version's host, which ends a process only once it is idle,
    or when the main agent's last transcript entry, notices, compactions and `outsideConversation` entries aside, is a
    reply: the host ends an idle process after the keep window, so a turn often finishes while the app is closed. The
    row shows no notice.
  - `false` for any other last entry, no history, a failed read, or a missing harness or profile. The row gets the
    notice that the app quit during that turn.

  Chat reads that transcript as the row's one history read, as soon as it learns the process ended. While the process
  may still run unheld, the row stays saved as busy, so another relaunch keeps the turn, and chat checks the host by
  itself (`session-host/design.md` § Re-attach). A clear, a close or a new process start drops the turn untold.

  A restored session whose profile its harness no longer declares gets a notice naming both, and a send there toasts
  that the message was not sent because the profile is missing, instead of starting. A message main refuses goes back
  into the box, above anything typed since, with its images ahead of any attached since. A resting row looks like an
  idle one in the sidebar. A file that cannot be read is logged (`open sessions not read`) and restores nothing, and the
  store refuses every save (logged `open sessions not saved: … unreadable`) so the file is never overwritten: it is the
  user's state. A later clean load lifts the refusal. Closing a row asks the end-session confirmation only while the
  agent is working, as before; closing removes the row for good but touches no transcript, so the session stays in the
  start prompt's saved-session list, unarchived.
- **Controls**: raw `m` mode, `e` effort, `o` model in the chat scope (`<Leader>cm` / `ce` / `co` in the composer box),
  each opening a picker of its choices; raw `c` (`<Leader>cc` in the box) lists every control, so a control a new
  adapter declares is reachable before it gets a key (changed by ui-design plan C).
- **Start prompt**: `Space b n`, in the overlay layer: `j` / `k` and Enter, `/` to filter. It picks the project — the
  Project, Branch and Other folder steps are `docs/features/projects/design.md` § Start prompt — or, through Other
  folder…, the folder, then the profile (a single profile is not asked, nor one the project fixes; the last profile
  used in a folder is pre-selected). With no projects in settings, it opens on the folder step. Esc at any step
  starts nothing. `Ctrl+n` (`chat.startNewSession`) opens the same prompt, lists no saved sessions, and after the
  profile and any sign-in starts a new session at once. The prompt offers no headless line: a new session turns headless on
  after it starts, from its own Headless chip or its agent's `set_headless` call (§ Headless from an agent). The folder step lists, newest first, the folders the app started sessions in (`recent-folders.json`
  in chat's plugin data) merged with every folder each profile's harness has saved sessions in (`listProjects`),
  one line per folder, its newest use and the profile of that use kept. A path that is no longer a folder, one that
  sits in an OS temp folder (`MainServices.tempFolders`), and one whose check fails (logged) are left out, and the list
  holds the newest 40 of the rest; `Choose folder…`, the native folder dialog, is last.
  After the profile, chat reads the profile's account status: a signed-out profile opens the sign-in dialog, and a
  finished sign-in goes on to the session step. A status that cannot be read is logged and the prompt goes on.
  Opening the prompt again drops the earlier one: its answers and sign-in still to arrive are logged and go no
  further.
- **Sign-in dialog**: one at a time, in the overlay layer over the `chat.signIn` scope: "Finish sign-in in your
  browser", the fallback link with a Copy button, and a vim box for a code the browser page shows, which Enter (in
  either vim mode, since a code is one line) or Cmd+Enter sends. `Space c y` in the box's normal mode and the Copy
  button, which shows those keys, copy the link. The box opens in insert mode, so Esc first leaves insert mode and Esc
  again cancels the sign-in. When the sign-in ends the dialog closes; a sign-in that finished with no error and
  reads signed in toasts `Signed in to <profile> as <account>`, any other end toasts `Sign-in failed: <reason>` (a
  wrong code on a profile already signed in fails, though the profile still reads signed in), and a sign-in that
  cannot start toasts `Sign-in not started: <reason>`. Opening the dialog while it is open cancels its sign-in and
  starts the new one. Each open calls its caller back exactly once, so a start prompt opened again since never runs
  the old prompt's next step.
- **Clear**: `/clear` and each harness's clear aliases (registered by the page's `clear-commands.ts` from `core.agentHarnesses`; an alias clears any session, whatever its harness), each calling chat's `clear`
  channel call) end the row's process and start a fresh one at once in the same row, as a new conversation whose host
  session id the harness reports, and with the row's mode and the model and effort the user picked (§ Saved sessions), so the harness loads its plugins,
  skills, MCP servers and settings again (`/restart`, § Restart, does the same and the work goes on). A running turn is
  interrupted first; waiting permission calls are cancelled
  and written messages not yet taken in, then queued messages, are pulled back into the box, as on an exit; no exit notice shows for the old process and no
  turn-finished mark fires. The old process's later events are no longer live: none reaches the chat, but its
  `agentEvent`s that do emit keep the old host id, and its `sessionEnded` still emits; the agents roster folds each host
  id apart, so that `sessionEnded` drops only the old process's subagents. The row's active time returns to 0 (`docs/features/session-clock/design.md`). The row's entries become one info notice,
  `Conversation cleared`, followed by whatever the fresh process reports at start (its start step draws under the notice
  as a finished run, such as `1 step · 0s`), and chat logs `conversation cleared in <folder name>`. Once the fresh
  process reports its id, the row's host id moves through the sessions plugin's `OwnedSession.setHostSessionId(newId)`, which keeps the app session id and its
  tool sessions, writes the row to the `sessions.rows` slot and emits `hostSessionChanged` (main); it
  throws when another session holds the id. It changes the id inside the session's one info object, so the row's forms
  and primer sessions save and look up rounds under the new id. The old process's relay loses its join and its later
  tool calls are refused, and a late hello for the old id is refused rather than adding a row. The new process's relay
  joins the same row by its row id. A fresh start that fails leaves the clear pending: the row keeps its old id until
  a later start reports a new one. Chat's saved record (with nothing sent yet), the session's docs source
  (`sessions.hostSessionChanged` disposes it and adds it again, and the page's `followRows` `hostChanged` rebuilds a
  session Docs tab that has shown) and the notes page's session (read from the row in `sessions.rows`) follow the new id, so a later
  resume reopens only the conversation after the clear; the earlier one stays in the past-sessions list. A resting row
  clears the same way, with no process to end, starting its fresh process; a start that fails leaves it resting under
  the new id. A clear for an unknown session, or after chat stops, logs `clear for unknown session <id> ignored` or
  `clear for session <id> ignored: chat is stopping` and does nothing. The app clears rather than passing `/clear` to
  Claude: Claude's own clear (measured on 2.1.314) keeps the same process, so its plugins and settings stay as loaded,
  and it moves the conversation to a new session id the row would not follow. A clear also empties the row's past
  conversation ids and ends a note turn or a send gate's wait; it is refused during a swap or its recovery.
- **Restart**: `/restart` (registered by the page's `restart-command.ts`, calling chat's `restart` channel call) starts
  the row's process again on the same conversation, so the session loads the current role settings, plugins,
  skills, MCP servers and settings, and the current pinned rules (`addRowInstructions`) reach it by a compaction or
  by the changed-pins note. A resume alone keeps the system prompt of the conversation's first start, from the
  `prompt_snapshot` Claude Code stores in the transcript; a compaction on the resumed process takes the new text,
  and over stream-json the same process follows it from then on (R36.1, R36.2, R36.4). Only the user runs it: it has
  no palette command, menu item or agent tool. It works on every row, a manager's or a worker's.
  The restart gates are asked first, and a gate's `wait` can replace the process restart with a swap to a fresh
  conversation that carries the work on (`docs/features/own-restart/design.md`); the `taken` outcome forgets the
  restart. The rest of this item is the restart that keeps the conversation.
- **Changed pins**: each row keeps the pinned blocks its conversation holds (`row-pins.ts`, saved with the row): a
  start on a new conversation holds what it passed; a resumed start keeps what the conversation held and marks the
  row due; a finished compaction holds what the running process started with and marks it due. A plugin whose pinned
  text for a row may have changed calls `pinsMoved(sessionId)` (`ChatMainExports`), which marks the row due too; it
  starts no turn and does nothing for a session chat does not hold. While due, chat's own send prefix, read before
  every `addSendPrefix` reader, compares the held blocks with the current ones (one block per global text, role rules,
  row-reader text or list item, and own text) and leads the next turn with what differs, as an app note from `chat`
  (§ Chat plugin, Marked text) headed `Pinned instructions changed since your system prompt was written`, so several
  changes before that turn arrive in one note. When nothing differs there is no note, and the row keeps the blocks it
  holds and is due no more. The readers are asked with `start` false, so they record nothing as given; a reader whose
  blocks have not ended a first read yet returns undefined, and the row stays due with no note until they have. Once a
  turn takes the note in, the conversation holds the blocks the note was read from and the row is due no more, unless
  `pinsMoved` was called after that read; a compaction that ended after it leaves the pins as the compaction set them,
  and the row due. A returned note stays due. A row saved without them holds unknown blocks, so
  its first due turn gets every current block whole. This covers every resume, a resting row woken by a send included,
  not only `/restart`.
  - **What the note carries**: blocks are matched by their first line, and blocks sharing one are compared as one. A
    block under a first line not held goes whole, and a `No longer in force` line names each held first line with no
    current block, unless that block holds only `Not shown:` or `Not read:` lines under its first line, whose going
    alone makes no note.
    Under a held first line only the changed units go (`pinned-units.ts`), under
    `Changed in "<first line>":`, in their current order, each group under the nearest markdown heading above it in its
    block. A unit is a paragraph, a top-level list item with the indented lines under it, a table row, a fenced block,
    a markdown heading, or a line that opens on a record id (`R133`, `managers/D103`), with `Not shown:` or with
    `Not read:`. Units are compared by that heading plus their text, so a line moved to another heading is sent there.
    A unit that is gone is listed under `No longer in this block:`, by its record id, else by its opening cut to 100
    code points, with its heading when its text still stands under another; the note's first paragraph says that such
    an entry was withdrawn or is no longer listed there, and that a decision only unpinned is still in force. One
    whose record id, else first 60 characters, a changed unit shares is not listed, since that one replaces it, and
    nor is a `Not shown:` or `Not read:` line. The whole current block goes instead when the part would be no shorter.
    Units that only moved within a heading or were spaced anew make no note, and nor does a difference in `Not shown:`
    lines alone, a new block of nothing else included, which goes beside the next note's other parts. A `Not shown:`
    line that takes the place of a `Not read:` line does make one.
  - **Blocks a reader could not read**: a reader lists an `UnreadPins` in their place, whose `unread` is how their
    first lines open and whose `text` stands in for them. A start passes `text`, unless it is null. In a changed-pins
    read the held blocks whose first line starts with `unread` stand as they are, neither changed nor gone, and stay
    held; with none held, or held unknown, `text` stands as an ordinary block.
  - **When**: typed while the row is busy, it waits, and runs at the row's next idle point at which nothing keeps
    the row busy, before any queued message. Busy is a turn or a compaction running or asked for, an attach or a
    resting start running, a written message the process has not taken in yet, background work (subagents, tasks)
    running, or a permission card waiting, since the swap would kill that work or strand the card. While any
    background work or a card is a cause, with a turn or without, the notice is `Restart waits for background work
    and permission cards to finish`, and queued messages go at idle as usual. While only a turn, a compaction, an
    attach, a resting start or an unsent write is the cause, the notice is `Restart waits for the turn to end` and no
    queued message goes ahead of the restart. A card answered or a resting start settling runs the waiting restart
    when the process is idle, as an idle point does. Background work ending does not: a restart waiting on it runs
    at the next harness idle after the work ends. Claude usually runs a turn of its own on a task's notification or
    a subagent's hand-back; when none follows (tasks stopped by an interrupt at idle, for example), the restart waits
    for the end of the user's next turn, so a message sent meanwhile runs under the old rules first, or for a second
    `/restart`. A second `/restart` while one waits shows its notice again, or runs the waiting one when nothing
    keeps the row busy any more; while one runs it only logs. The turn that ends still raises its usual
    turn-finished signals. A waiting restart is dropped when the row rests, clears, closes or detaches; a rest, a
    failed attach or the harness leaving adds
    the info notice `Restart dropped: the session stopped; type /restart again`, and the others drop it silently. A resting row
    with a host id starts its process the same way,
    after settling an unheld process still on the session host; a row with no conversation to resume (no host id, a
    clear pending, or nothing sent yet) shows `Nothing to restart: this session's next start loads the current rules`.
  - **Steps**: the old process is ended and its end awaited, so two processes never write one transcript; the roles
    are read again; the process starts with the row's host id as a resume, with the row's mode and the model and
    effort the user picked or typed; then, at the new process's first idle, chat asks the `addRestartCompactGate` gates.
    When one answers true (auto-compact's, for a context above its `minTokens`), chat starts an app compaction with
    the reason `Restart: loading current rules`, and when it ends done the row shows the info notice `Session
    restarted: current rules loaded`. When none does, the restart ends there with the info notice `Session
    restarted: rule changes go with your next message`, or `Session restarted: rules already current` when there
    is no changed-pins note to send, and the queue's first message goes. A compaction stopped at its deadline
    (`addCompactionDeadline`) ends the restart with `Session restarted. The compaction failed (interrupted), so rule
    changes go with your next message`, or `Session restarted. The compaction failed (interrupted); rules already
    current` when there is no such note. Each end emits `sessionRestarted` with `compacted`. Messages written that
    the old process never took in return to the box. Chat logs `session <id> restarted` as the restart starts and
    `session <id> restart ended (compaction <outcome or none>)` as it ends.
  - **One continuous process**: the row's `running` stays true across the swap, and the old process's events are no
    longer live: its exit fires no `processEnded`, shows no exit notice and raises no turn-finished mark, and its
    `sessionEnded` reaches no listener, though the host id is the same. So the forms review hold keeps a manager's
    held forms and held answers (R36.3), the delivery hold, the queue and the row's owner, role and headless flag
    stay as they were, and the job runner, auto-retro, factory, workflow, the agents roster and auto-compact see no
    end. The entries stay. The compaction draws, and signals its turn start and finish, as any app compaction does.
    A user's interrupt's hold on the queue outlives the swap of a running row, so the compaction's end writes none
    of the rows it holds. A row closed while the old process is still ending lets that process's `sessionEnded`
    reach listeners, since no process goes on with the host id; one already passed over is not sent again, as the
    idle swap leaves listeners nothing open.
  - **Writes and refusals**: a restart blocks writes only while its new process starts, from its start until its
    compaction begins or it ends without one: a send then queues and nothing writes, and `clear` and `compact` are refused. A restart
    waiting blocks neither, though no queued message goes ahead of it at an idle point unless background work
    or a card keeps it waiting.
  - **Failure**: a start that throws leaves the row resting with the error notice `Restart failed: <reason>`, sends
    `sessionRested` with the reason, and, for a row that was running, fires `processEnded` as a `crash` carrying
    the reason (code null), so the job runner, session log and factory hear the end. A compaction that ends other
    than done, or does not start (`not started`), still counts as a finished restart: the info notice reads
    `Session restarted. The compaction failed (<outcome>), so rule changes go with your next message`, or `…;
    rules already current` when there is no such note; the changed-pins note carries what changed. A compaction
    that does not start then writes the queue's first message at once, unless an interrupt holds the queue.
- **Sign-in identity**: main runs one sign-in at a time. The page names each sign-in by an id it picks, since the
  sign-in's link can reach the page before `logIn` answers; the link, the end, the code and the cancel all carry it,
  and the dialog ignores a message for any other id. A cancel stops the sign-in at once, so another may start, and
  the cancelled one's later link and end reach no page. Main cancels the running sign-in when the page loads again
  (the page's `loaded` message, sent once on each load) and when chat's main part is disposed, so a reload never
  leaves one running that refuses every later `/login`.
- **App slash commands**: chat's page exports `addSlashCommand({ name, description, leadsIn?, run })`, returning a
  `Disposable`. Sending a box whose trimmed text is `/name` or `/name <args>` with `name` registered runs
  `run({ sessionId, profile, args })` in place of sending, and clears the box; attached images stay. A registered
  name wins over the agent's command of the same name. The `/` completion offers the registered commands and the
  agent's, without repeats (§ Slash completion). A handler reports through chat's `notice` channel call, which adds a notice entry
  main keeps, in a resting session too, and which a chat-only row draws even inside a turn mail alone started
  (`answersUser`), as it draws `/restart`'s own notices. Chat registers `/login` (the sign-in dialog for the session's profile), `/logout` (signs the profile
  out) and `/status`, each reporting through a notice, never a toast (`/logout`: `Signed out of <profile>`; `/status`: `<profile>: signed in as <account>` or `<profile>: not signed in`).
  Chat's `/restart` is skipped with the log line `/restart skipped: /restart is already registered` when another command holds the name.
- **Images**: pasting an image file into the composer, or dropping one anywhere on the Chat tab, attaches it: PNG, JPEG, GIF and WebP;
  one whose base64 text is over 5 MB (the API's per-image limit, which counts that text) is shrunk to fit first
  (`docs/features/file-drop/design.md` § Images over 5 MB). Any other file goes into the box as a file chip, its path. Attached images show as a strip of
  thumbnails above the message box, each with a remove button; `<Leader>cx` removes the last one. Enter sends the
  text with the images, or the images alone. A sent user entry shows its images as thumbnails under its text;
  clicking one, or Enter on the focused entry, opens the image viewer over the `chat.image` scope: the image fitted
  to the window, `h` / `l` the entry's previous and next image, Esc closes. The chat layout kit's `images(parent)` part
  draws the thumbnails, so a user layout gets the viewer too.
- **Completion popup**: the editor adapter draws CodeMirror's popups on the page body, so the composer's scroll box
  does not clip the slash completion list.
- **Permissions**: a session runs in the `mode` its row holds, `auto` when it holds none; anything that mode would
  still prompt reaches Claude's `permission_prompt` MCP tool, which the `claude-code` plugin contributes to sessions
  and routes by the row id to the session's process; the process raises a permission request and chat shows it as a
  permission entry. `y` allows (with no range open), `n` denies and opens a box for an optional reason Claude reads, each
  answering the oldest pending permission of the session on screen. A row launched `unattended` answers each
  prompt itself with a deny at once, naming the unattended run as the reason, and shows the denied entry. The entry
  shows the call's target line (its `summary`, which the harness writes) with the input folded under a Full call
  expander. Other plugins draw inside an entry through `addEntryPart`, placed by `kit.entryParts`: permission-review's
  verdict (`docs/features/permission-review/design.md` § The card).
- **Status**: a row's activity reads what the chat is doing — `working`, or a needs-you word while it waits for a
  permission — and shows `done` or `error` for a finished turn the user has not viewed; it is empty while idle and
  seen.
- **Turn numbers**: chat main numbers each row's turns. The number starts at 0 when chat first holds the row in an
  app run, is not saved, and rises by one each time the row's shown activity leaves `idle`. Each crossing of a process counts once in the app run: a replay counts only those of its process's crossings past the ones already counted, live or replayed. The `turnStarted` and `turnFinished` events carry it as `turn`: `turnStarted` the new turn's number, and
  `turnFinished` the number of the turn that ended, `rested` included. A numbered turn is chat's working stretch, so
  queued messages chat writes as a harness turn ends, with no `idle` shown between, run in the same numbered turn.
  A listener that needs no turn identity ignores `turn`. `turnFinished` also carries `mailOnly`: true when every
  harness turn since the row's last turn end that took in a message is one mail alone started, and one is, read
  from the entries after the last entry at that end (only the last harness turn before the first end), and
  `mailTurnReply`: the main agent's last text, trimmed, in those of them mail alone started, or null, so a
  stretch that mixed in another message still hands on the reply its hidden turns held, and `mailIds`: the ids
  in the envelopes of every message those turns took in, in the order taken in, so a listener knows the mail a
  turn took in without waiting on the mailbox's receipts. Its `compactionOnly` is true when the stretch ended idle
  after an app compaction, with no message written to the process and no work of the main agent. `historyRead` hands on
  the same reply and mail ids for a conversation read from its transcript: those of each finished turn mail alone
  started.
- **Turn finished**: when the window is not focused or the session is not on screen, the row is marked, with no
  system notification. A row launched `unattended` is not marked: nobody waits on it, and neither is a turn that
  mail alone started on a chat-only row, since its chat drew nothing of it.
- **Slash completion**: typing `/` at the start of the box offers the app slash commands and the session's commands
  and skills (§ Agent harness seam, Commands), and Tab accepts. The typed word fuzzy-matches each command's name
  and aliases through the app's fuzzy matcher (fzf), best match first; with text typed, the completion hands the
  matcher the commands shortest text first, so the shorter text and then the list's own order break ties; an app
  command whose `leadsIn(sessionId)` answers true for the row goes ahead of the shorter ones, as managers' `/restart-all`
  does in a manager row, so Tab on `/rest` there restarts every manager rather than the row alone. A row shows
  and inserts the full name, so `/build` offers `/wigley:build` first. It runs through CodeMirror's completion
  (`@codemirror/autocomplete` 6.20.3, already on disk, added as a direct dependency) inside the editor adapter,
  behind an option on the editor contract. While the popup is open its keys (`Ctrl+n` and `Ctrl+p` among them) run
  ahead of the page's chord binds.
- **Completion rows**: chat's page exports `addCompletionRow(draw)`, returning a `Disposable`. `draw(command, row)`
  gets the row's command (name, description, argument hint, aliases, and whether it is the app's or the agent's)
  and the row's element, an element inside the row after the name, empty at first and cut to the width the name
  leaves, and returns `true` when it drew. The most recently added draw goes first, and the first to return `true` ends
  the row; a draw that returns `false` or throws has the element cleared for the next; a row no draw takes shows the
  name alone. Chat adds its own
  draw through the same export: the description in a dim column after the name: most names fit one width, so their descriptions line up, a longer name pushes only its own, and each is cut to one line, to the width the name leaves, so a long name still shows as much description as fits (the `completionDescription` chat layout part), while the `completionDescriptions`
  setting is on (default on), else `false`.
- **Entry parts**: chat's page exports `addEntryPart(part)`, returning a `Disposable`. A part has an `id`, the `kinds` it
  draws in, and `build(parent, { sessionId, input })`, which returns an optional `update(input)` and an optional
  `dispose()`, run when chat drops the build. A layout places the parts with `kit.entryParts(parent)`; a user layout
  that leaves the call out shows none.
- **Active time**: chat's page exports `activeTime(sessionId)`, a session's clock as an `ActiveTime` (null for a session the
  page does not hold), and runs its `activeTimeListeners` when a session arrives and when its clock changes in `chat.session`; chat's `rowClock` layout part draws it on the
  side-bar row (`docs/features/session-clock/design.md`).
- **Resume and archive**: a plugin's resume section (`addResumeSection`, `docs/features/session-log/design.md`) lists above the projects and above the new-session line. After the project or folder and the profile, the start prompt's session step offers a new session or one of
  the project's or folder's saved sessions and resume-section rows; with no saved sessions to list (archived ones
  count, so `.` still reaches them), a listing that failed, or `Ctrl+n`, the step is skipped and the session starts
  at once. A resumed
  session that was headless resumes headless. Saved sessions (terminal and app alike, newest first, labelled by first message and time; one open in the app
  through the relay or on a row another plugin owns is left out, and picking one that has a chat row selects that row
  instead of opening a second; a resume onto a held row whose owner is not the request's rejects, naming both),
  resume with their earlier conversation read from the transcript. A resume lists the session host first, so a session
  never runs two processes: a process of the session running in the current host (the process id chat last knew for
  that session, or an id starting with its host session id, the prefix of a process started once that id was known)
  has the row open and attach to it, its history pending, as a restored row does; a process running in another app version refuses, and a host that
  cannot be listed rejects, each opening nothing. Chat learns the last process id of each session from its process's
  report, an attach and a restored record, and keeps them in memory for one chat run: a row that moves to a new
  session id with no clear pending drops the old id's. After the app or chat's part reloads, only the prefix finds a
  process no saved record names, so a process started before its session id was known (its id starts with the row id)
  that was left running unheld when its row closed, or that was never saved before a crash, is not found, and the
  resume starts a second process on the conversation. `x` archives the entry under the
  cursor or restores an archived one; `.` shows or hides archived entries. When the transcript cannot be read, the
  chat shows one notice and the session still resumes. A session that restarted itself has
  one entry: the list leaves out the conversations it was carried from and takes the title of the oldest, resume opens
  the newest with the history of all of them and the others as the row's past ids, and adopting one of the older ids
  follows it to the newest. Archived ids live in chat's plugin data; Claude's
  transcript files stay as Claude keeps them.
- **Self-test**: the self-test host takes the scripts each plugin hands it (one plugin may hand several) and runs them in plugin start order, so chat's
  steps live in chat's own script over the fake adapter. The give-back rule is pinned by the tabs unit tests; the
  swap with a real round is a live check in the final verification.
- **Headless from an agent**: the `set_headless` MCP tool, which chat contributes main-agent only beside
  `start_session`, sets the calling session's headless flag (`headless`: true or false) through the same `setHeadless`
  the Headless chip runs, so the chip, the row tag and the forms auto-answer follow at once. Turning it on returns
  `HEADLESS_NOTE` and turning it off `HEADLESS_OFF_NOTE`, the lines the agent already reads its state from; a call
  from a session chat does not own (a terminal session on the relay) returns an error, since only an app session has
  the flag. The agent calls it on the user's word (`~/wigley-agents/workflows.md` § Headless), which is why the start
  prompt offers no headless line.
- **Starting a session from an agent**: the `start_session` MCP tool opens a chat session through the same background
  launch Notes and Workflow use, so the row appears without taking focus. It takes `prompt`, then `folder` or
  `project` (not both), `profile`, `role`, an optional `title` (a 2 to 4 word row heading, checked through sessions'
  `titleProblem` against the session-title length setting: the row opens with it, and its starts leave out the
  name-yourself text, also after an app restart) and an optional `cards` list of Initiatives card ids (`<ledger>/I<n>`, such as `managers/I29`;
  chat checks only that it is a list of strings, and the managers plugin links the new row, as a worker of the caller,
  to those cards) (`docs/features/projects/design.md` § Starting from an agent, which also covers the refusal of a
  folder that is another project's extra working folder). A session started before `role` landed keeps the old schema,
  without it (`AGENTS.md`'s MCP tool paragraph). The tool is the only route from
  outside the window. A command-line route was rejected because it returns nothing to the caller, needs its own check of
  who is calling, and has no caller that lacks the relay. The app adds no approval and no cap: the calling session's
  permission mode gates the call, which has been checked on Claude only since a Codex caller's gate has had no live run,
  and the new row keeps every start visible. The relay re-sends a pending call after a dropped channel, so an app quit
  between the launch and the flushed answer can start a second session on return. This is accepted: the window is
  milliseconds, the extra row is visible, and de-duplicating would need the call id saved across a restart.

## Layouts

- Chat's layouts draw through the core layout service and the page host (`src/shared/page/layout-host/`), as every
  owner's do. Chat keeps its own contract, `default` layout, reader and kit parts.
- A **chat layout** builds each chat entry's element from the entry (with its raw events) and a kit of parts, like a
  forms layout builds cards: each builder takes `(parent, entry, kit)` and appends its element to `parent`. User chat
  layouts are folders in `~/.config/wigley-ai-gui/layouts/chat/`, reloaded on save; an entry that throws is rolled
  back and drawn with the default layout. The `chat.layout` setting names the user's layout.
- Besides the entries, a layout draws the Chat tab's other surfaces through parts that take `(parent, input, kit)`
  and return a `PartView`: `activity` (a run of steps, § Activity line), `working` (the activity dock in the hub's Main agent section, § Activity
  dock: the running turn's state, its steps and its times `startedAt` and `now`, sent again each second, else the
  finished turn's `done` state with its steps, `startedAt`, `endedAt`, stop reason and cost), `queuedMessage` (one pending message, § Pending
  messages: its text, how many images it carries, and whether it was sent now), `composer`, `statusLine`, `attachments` (the
  strip of attached images), `pickerRow` (a row of the start prompt and the pickers), `pickerHeading` (a heading in a picker's list, which the cursor skips), `signIn`, `reasonBox` (the deny
  reason), `closeConfirm` (the end-session confirm) and `imageViewer`. The `activity` part's input is the run's steps
  (each the step's entry input), the current step (the last), whether the run is live, whether it is open, and its times:
  `startedAt` (null when the transcript holds no time for the run's start, and the default layout then draws no
  time), `endedAt` (null while live) and `now`, which the app sends again each second while the run is live, so a
  user layout formats its own time; the part draws the summary line open or closed, and the app places the step rows
  under it when open. The built-in step builders draw a plain one-line row through the kit's `collapsibleRow`; a user layout that redraws `tool`, `thinking` or `raw` draws the
  open line's rows. Each part's kit extends the base kit with the app parts it places (the editor frame, the
  dialog actions). The composer's kit places the `working` slot the layout's `workingLine` part draws into; a composer that leaves
  it out gets it just above the box. The app keeps the composer's box and its draft, the dialogs' frames and titles,
  the keys and the focus; a part a user layout leaves out draws with `default`.
- Beside its parts, a layout holds one flag, `activityInTranscript`: `true` draws the runs as activity lines
  in the transcript, `false` leaves them out of the list and the cursor. The flag is read through
  the same pick as a part: a user layout that leaves it out takes `default`'s, which is `false`.

## Plans

- **Plan A — the loop** (landed 2026-10-20, its plan folder closed): the spike, the harness seam with the Claude and fake adapters, ACP removal,
  owned sessions, take over (since replaced by popups) and `mark`, the shared layout machinery, the chat plugin with its default layout,
  permission cards, controls, alerts, and the start prompt with profiles and recent folders.
- **Plan B — resume and completion** (landed, its plan folder closing): resume with history, archive, slash
  completion.
- **Plan C — chat usability** (landed 2026-10-23, its plan folder closed): sign-in from the app, app slash commands,
  the merged folder list, pasted images with previews, and the completion popup drawn outside the composer.
- **Plan D — slash completion** (`plan-slash-completion/`, settled in a four-round interview on 2026-10-23): the
  command list from `initialize` at start, alias and fuzzy matching on the fzf matcher (shared with every list picker
  and the Settings, keymap, Docs and Backlog filters), descriptions behind a setting, and the completion row hook.
- **Plan E — activity line** (`plan-activity-line/`, settled in an interview on 2026-10-30): the activity line, the
  chat focus outlines, and the `text-prose` token with its `fonts.proseSize` setting.
- **Plan F — clear command** (`plan-clear-command/`, settled in an interview on 2026-10-31): `/clear` as an app
  slash command restarting the row's process under a new host id, the sessions plugin's host-id change, and control
  values carried into every process start.
- **Plan G — working block** (`plan-working-block/`, settled in an interview on 2026-11-02): the turn's working
  block from the user's sketch, the live run drawn as its summary line, and the result entry's cost in cents.
- **Activity dock** (`docs/features/chat-bar/plan-activity-dock/`, settled in an interview on 2026-11-02): the
  working block moved into the composer as the activity dock with its finished line, the main agent's tool calls
  only (`agentId` on tool entries), and the `activityInTranscript` flag, `false` in the default layout.

## Out of scope

In `docs/features/followups.md`: the ACP harness adapter (Auri, Codex and other ACP agents), a read-only view of terminal sessions, files
other than images pasted into the chat, "Always allow" on a permission card.
