# Chat bar — settled design

**Contents**

- **Intent** — what the user watches under the transcript, and why.
- **Vocabulary** — strip, box, activity dock, status line, stop, disabled plugin.
- **The composer, top to bottom** — what draws where, and which plugin draws it.
- **The session hub** — the sections beside the transcript, who draws each, and when the hub hides.
- **The activity dock** — the running turn and the finished line, in the hub, and its one line in the composer.
- **The agent strip** — the cards and rows, their lifetime, and the keys.
- **The context line** — context and cache, above the box.
- **The status line** — repo, branch, controls, spend, the running indicator.
- **Subagent facts** — name, model, effort and cost, and where each comes from.
- **Optional plugins** — `plugins.disabled`, the live switch, and the views that start switched off.
- **Decisions** — what the user settled, with the reason for each.
- **Rejected** — the alternatives weighed and why each lost.

The decisions from the 2026-11-02 interviews, kept so a later change does not reopen them. How each surface looks is in
`DESIGN.md`; the plugin seams are in AGENTS.md § Architecture.

## Intent

The user drives several agents from one Chat tab and wants, beside the box they type in, what the session's helpers
are doing and the session's vital numbers: each running subagent as a card and each background task as a one-line row
the cursor can reach, the context used and the cache countdown directly over the box, and one status line with the
repo, the branch, the model and effort and the money spent. Beside the transcript, the session hub collects what the
user checks about the session: the main agent's live activity, the plan or checklist, the skills loaded and the session's facts.
The sidebar's working line (shown while a session runs a subagent or task) and the tab bar's usage line stay available as plugins the user switches on.

## Vocabulary

- **Agent strip** — the boxes above the Chat composer's box, one box per subagent and per task the session's roster
  lists. Drawn by the `agent-strip` plugin.
- **Box** — one subagent's card or one task's row in the strip.
- **Session hub** — the column of side parts beside a Chat tab's transcript (chat's `addSidePart`), each drawn in a
  titled section. The hub is the column; a **section** is one part with its frame.
- **Activity dock** — the running turn, then the finished turn's one line, drawn by chat's `working` layout part in the
  hub's Main agent section.
- **Activity line** in the composer — chat's `workingLine` layout part: the dock's time and state on one line, shown
  only while the hub is not visible. (`agent-chat/design.md` § Activity line names a different thing: a run of steps in
  the transcript.)
- **Turn line** in the transcript — the same `workingLine` part under the last entry: the time and state while the turn
  runs, dim, shown only while the hub is visible, and never the finished line.
- **Context line** — the session's context bar and cache countdown above the box, drawn by the `usage` plugin.
- **Status line** — the line under the Chat composer's box that replaces the composer bar.
- **Stop** — a place the chat's entry cursor (`j`/`k`) can rest that is not a transcript entry: a composer part
  offers one (`ChatComposerPart.stop`).
- **Disabled plugin** — a plugin named in the core setting `plugins.disabled`: the plugin host starts no part of it.

## The composer, top to bottom

```
┌ composer (L3 floating) ───────────────────────────────────────────────┐
│ Build demo · ok · main      [Queue] [Dismiss]   builds (composer part, with a stop; only while an offer waits)
│ ‹ [card] [card] … ›                             agent-strip (composer part, with a stop)
│ ● Shell  Run Chat Row Tests              3m 05s agent-strip (one row per task, in the same part)
│ ▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂  58k/300k  cache 59m    usage (composer part)
│ workflow strip                                  workflow (composer part)
│ 1:05 Working…                                   chat (activity line; only while the hub is not visible)
│ attachments strip                               chat
│ ┌ box ─────────────────────────────────────┐    chat (no mode label; the cursor shape shows the mode)
│ └──────────────────────────────────────────┘
│ repo · branch · hint · model·effort · controls · [status parts] · running    chat + usage spend (status part)
└───────────────────────────────────────────────────────────────────────┘
```

- Composer parts draw above the activity line by each part's `order` (`ChatComposerPart.order`), lowest first, equal
  orders in add order: the build offer (10), the agent strip (20), the context line (30), then the workflow strip
  (40). Chat offers the entry cursor to the parts with a stop in the same order, so while an offer waits its card
  takes `j` from the last entry before the agent strip does.
- The activity line is chat's own slot in the composer (`ComposerKit.working`), between the composer parts and the
  attachments.
- The status line is chat's `statusLine` layout part. Chat draws the repo, the branch and the control chips itself;
  other plugins draw into it through chat's page export `addStatusPart`, the same shape as `addComposerPart`. Usage
  draws the spend there.
- The box hides vim's mode line through `EditorOptions.hidesModeLine`; vim's `:` and `/` prompts still open under its
  text.
- Each row hides while it has nothing to show.
- **A chat-only row** (`ChatSessionInfo.chatOnly`, a manager's) draws the composer as the attachments strip and the
  box alone: no composer parts (no build offer card, agent strip, context line or workflow strip), no activity line and no status line. While the session compacts, chat marks the box
  itself: its border turns accent, and while it holds no text it reads `Compacting… <m:ss>` in accent where the draft
  starts, the time ticking each second. The border stays while the user types; the text goes. Its keys stay bound (`m`/`e`/`o`/`c`, `<Leader>cm`/`ce`/`co`/`cc`, `<C-c>`); only their
  chips and hints are not drawn.

## The session hub

```
.chat-tab  (inline-size container)
├── .chat-main        entries + floating composer
└── .chat-side-parts  264 px wide until the user drags it
      repo ⎇ branch           chat: the Session header — folder, then worktree, harness and model · effort tags, then other plugins' tags
      ▾ Main agent   2:05     chat: the activity dock
      ▾ Live  Game View · game   live-view: the Unity Game View the agent streams (`live-view/design.md`)
      ▾ Plan         5/7      workflow: the side pane (`workflow/design.md` § Where it draws); Checklist for Small and Medium
      ▾ Initiatives  2 need you   managers: the asks that wait on the user, grouped, with their workers, on a manager's session only
      ▸ Worker chat  1 not taken in   managers: what reached a manager as a chat, folded by default, on a manager's session only
      ▾ Skills       4        agent-skills: each skill the main agent started (off by default)
      ▾ Context  128k · 13%   context-sources: where the main agent's context comes from (off by default)
```

- **A side part** declares a `title` and an `order`. Chat sorts the sections by `order` and draws each one's frame
  through the chat layout's `sideSection` part, which gets the part's id. The orders: Session 0, Main agent 10, Live 15,
  Plan 20, Initiatives 21, Worker chat 22 (`managers/design.md` § The manager's side pane), Skills 30, Context 35. The default layout frames Session as the hub's header: its body alone, with no head, so it
  never collapses and the hub's cursor passes over it.
- **A section's frame:** its title, the summary its part sets (the turn's time, `5/7`, the skill count), and a chevron
  that collapses it. A part sets the summary with `setSummary(text, tone?)`: the tone `'accent'` draws it in the accent (Worker chat's count), and a call without a tone clears it. A click on the title toggles the section. Collapsed sections are kept in `uiState` by part id and
  apply to every session. A part marked `startsCollapsed` (Worker chat) starts collapsed instead: `uiState` keeps the
  ids of those the user opened (`expanded-sections`), so it stays open or folded across tabs and restarts as the user
  left it. A section takes no key and no focus.
- **The Session header** (`chat.session`, order 0) holds the repo with its branch, the folder, then Tags: each worktree (`accent`), the harness and the model · effort (neutral), then the Tags other plugins set through chat's `setHeaderTag` (the manager's `Answers forms`), one per source, in the order each source first set one. A session's header tags leave with its row: a row id that comes back starts with none.
- **Height:** the Session header and Main agent always show whole at their own heights, Main agent's bounded by the
  dock: about 60 px idle, about 155 px running. Plan, Skills and Context each take their content's height. When the column is too short they share what is
  left by their content's height, and each scrolls in its own body and keeps its whole head, down to the head alone.
  Plan's action buttons stick to the section's bottom over a task list of at least two rows, or its own height when it
  holds less, so a short list leaves no blank. With a long plan and three
  buttons in the 264 px hub, all three show down to a window about 390 px high, about 490 px during a running turn. Below
  that the hub's scroll reaches them. A section whose part draws nothing hides.
  A part marked `shrinksLast` (Live) changes the order of giving up height: while it shows, the sections that share
  the column give up height first, each down to its head and a few lines (a shorter body leaves blank down to that
  floor), and the `shrinksLast` section takes what is left, up to its content's height, and gives up its own only
  down to a larger floor (`chat.side-shrinks-last-floor`, 160 px of body).
  A part marked `keepsHeight` (the workflow's Checklist or Plan) never gives up height: every other section, Live
  included, gives up height first down to its floor, so the task list always shows in full.
  The sections sit in one scroller: once each is down to its floor, the whole hub scrolls rather than squeezing any
  section further. The hub's cursor scrolls the head it lands on into view, and its scroll keys scroll the whole hub
  when the section's own body cannot move.
- **When the hub shows:** every Chat tab, in every pane, while its width is at least 640 px and the user has not hidden
  it. `Space b h` hides or shows it in every session, and the choice survives a relaunch. `Space w s` still hides only
  the workflow's side pane.
- **Width:** a drag on the hub's start edge sets it, at least 200 px and always leaving the transcript 320 px, in every
  session, kept in `uiState` as `hub-width` across a relaunch. While the hub has the keys `Alt+Shift+h`/`l` move it 24 px; from the
  transcript, box or strip they stay with the chat panes' dividers and the side bar.
- **Plan or Checklist:** the section is the workflow plugin's side pane, one section for each workflow, drawn only while
  a session's flow is of that workflow. It is titled `Plan` for Large, which draws it from the first read of a plan until
  Dismiss or a new plan, and `Checklist` for Small and Medium, which draw it once the agent has set a checklist
  (`workflow/design.md` § Where it draws). The section hides at every other time.
- **Skills:** the skills the main agent started in this row's session, by a Skill call or a typed slash command (the
  `skillStarted` agent event): a chip per skill, in start order, grouped under its namespace (`wigley` for
  `wigley:feature`) with the namespace dim above its chips and skills with none first, each chip holding the rest of
  the name in mono and the full name as its tooltip; a project-scoped skill shows without its folder path. The summary
  counts skills. A subagent's skills stay in the roster and are not listed. A skill's row
  stays through a compaction, the agent's end and a `/clear`, until the session's row ends. After an app relaunch a re-attached process's
  log brings its skills back, and a resumed session's list starts empty, because the roster is not saved. It does not say the skill's text is still in the agent's context.
- **Context:** where the main agent's context comes from, as the harness last reported it (the `contextBreakdown`
  agent event; Claude's `get_context_usage`, asked at start, after each turn and after a compaction). A stacked bar of
  the sources, each coloured by its place in the list; under it the context's fill of the window, with a tick where
  compaction starts and `128k of 1M` / `compacts at 967k` beneath; then one row per source, largest first, with its
  tokens and its share of the context: the largest five, then a `+ 3 more` line that shows them all and turns into
  `Show fewer`, kept per session for the page's life. Claude's Messages category is split into attachments, tool results, tool calls,
  agent replies and user messages, each its own source. A click on a source with items (memory files by path with the
  home as `~`, skills, MCP servers, agents, tools, attachment types) opens or closes them under it, per session, for
  the page's life. Deferred tools, which are not in context until loaded, are one dim line under the rows. The summary
  is the total and its share of the window (`128k · 13%`). The section hides until the session's first breakdown; a
  subagent's context has none.
- **Session:** the hub's header, first and with no head: the repo name in semibold with the branch beside it in mono
  (left out when none), the session folder with the home folder as `~` dim in mono under them, then a Tag per worktree
  the agents wrote in (accent), the harness id and the model · effort (neutral). These read chat's own state, so chat names no other plugin. The spend stays in the
  status line.

## The agent strip

- **What it lists:** every subagent as a card, in start order, then every task as a row under the cards, in start
  order. A task is any process Claude reports that is not a subagent (`agent-tower/design.md` § The agents plugin,
  Tasks).
- **A subagent card:** a running dot, its title (the Agent call's short description, cut to one line) and the elapsed
  time since it started, ticking once a second. Under them a Subagent tag and `model · effort` dim, the latest 3 tool
  calls as mono lines (the two older ones fading), then a context bar with `84k/200k` (the warning colour at 80% or
  more; `84k` alone until the window is known) and the estimated cost. An open card swaps the tool lines for its name,
  the Agent call's `name` when given, else its agent type. The tag reads Subagent however the call was launched; the
  layout input's `kind` still says whether Claude's launch receipt put it in the background.
- **A task row:** one line: a running dot, the Shell tag (the Task tag when the harness names no command), its title and
  the elapsed time. The title is the description the agent gave the call, else the command, cut to
  `sessions.titleMaxLength` with `…`; the plugin's session instruction asks for 2 to 4 words within that limit. A task has no context or cost. Rows stack under the cards and scroll
  past four rows.
- **Lifetime:** a box leaves the strip the moment its subagent or task ends, done or failed, and every box leaves
  when the session's process exits. A background subagent ends at its `task_notification` only once every task it owns
  has ended, since a subagent waiting on its own shell can be notified before it finishes. A line from a background
  subagent that ended done brings its box back, and the box leaves again at the subagent's next end, or at the next
  turn's end that finds it in no tool call; after a stop or a foreground end, a late line brings none back, since that
  line is output still in flight. Nothing stays to be closed, so the strip has no close control.
- **Scrolling:** the cards scroll sideways; `‹` and `›` buttons at their ends scroll by one card and hide when there
  is nothing further that way. The trackpad scrolls it too. An open box's tool list keeps its scroll as the box redraws while the strip shows; a redraw in a hidden tab, or a rebuilt composer, starts the list at the top.
- **Keys:** the strip is a stop in the chat's entry cursor. `j` on the entry cursor's last stop (the newest pending
  row, else the last entry or an open last run's last step) selects the strip's first box; the strip then holds its own key scope: `h`/`l` move through the cards and then the rows, `k` or Esc returns to the last stop, `i` and `a` focus the chat box, Enter opens the selected box in place to list every tool call of that
  subagent (a task row swaps its title for its whole command, wrapped, over its owner and description), and Enter again closes it. `G` and a following cursor stay on the last entry,
  so new output never moves the cursor into the strip. The selected box takes the focus ring.

## The activity dock

- **While a turn runs:** the turn's time `m:ss` and its state word (`1:05 Working…`), the main agent's latest 3 tool
  calls (the newest in `fg`, older ones dim, a failed one in the error colour), and a chip per tool with its count. It
  replaces the working block that sat under the transcript's last entry.
- **When the turn ends:** one dim line, `Done · 1m 05s · $0.57`, over the tool count chips, kept until the user sends
  the next message; the next turn's live dock then takes its place. Idle with no finished turn, the dock takes no space.
- **Main agent only:** a subagent's tool calls show in its strip box, not in the dock.
- **Display only:** the dock is not a stop and has no keys.
- **Where it shows:** in the hub's Main agent section, whose summary is the turn's time while the turn runs. While the
  hub is not visible, the composer's activity line shows the same time and state (`1:05 Working…`), or the finished line
  with its counts once the turn ends (`Done · 1m 05s · $0.57 · Bash 6 · Read 2`). While the hub is visible, the transcript's turn line shows that time and state under the last
  entry, ahead of any pending rows, and hides once the turn ends. All of them read one dock, so they cannot disagree.
  A chat-only row's composer has no activity line, so while its hub is not visible no line shows the turn, and a
  compaction shows only as the box's compacting mark (§ The composer, top to bottom).
  CSS alone picks which line shows, so no code measures the Chat tab.
- **The transcript shows messages and turn dividers:** the default chat layout sets `activityInTranscript` to `false`,
  so the activity lines and their steps leave the transcript and the entry cursor. A user layout that sets it `true`
  brings them back. Each `result` entry stays as a dim turn divider, so a turn's end shows with no user message after it. The rules for the dock's lines are in `agent-chat/design.md` § Activity dock.

## The context line

The usage plugin's composer part (on every row but a chat-only one): the context bar stretched across the composer
against the autocompact limit, its `used/limit` text and the cache countdown. While the session compacts, it opens with the `compacting` chip and its bar
pulses. A session with no usage draws its zero line, `0k`.

## The status line

- **Type hint:** the `i`/`a` keys that focus the box, after the repo and branch.
- **Repo:** the name of the session folder's git top folder; outside git, the folder name, and no branch.
- **Branch:** the current branch, or the short commit on a detached HEAD. Chat main reads it through the Git
  service's `currentBranch` when the session starts and again when each turn ends.
- **Model · effort:** one chip for the two controls; a click opens the model picker, and `o` and `e` keep their
  pickers. The permission-mode chip follows it. Every other control the harness declares keeps its own chip.
- **Spend:** the usage plugin's status part: the session spend alone.
- **Running indicator:** its text closes the line while a turn runs. Enter sends, so the line draws no Send button.

## Subagent facts

Only the Claude adapter knows Claude's shapes, so it alone fills these into agent events:

- **Name:** the Agent call's `name` input, else its `subagent_type`.
- **Model:** the model of the subagent's latest reply; before its first reply, the Agent call's `model` input, else
  the `model` its agent definition names.
- **Effort:** the Agent call's `effort` input, else the `effort` its agent definition names; none when neither names
  one. Definitions are the agent
  `.md` files in the project's `.claude/agents/`, the profile's `agents/`, and each installed plugin's `agents/`,
  matched on the agent type (`plugin:name` for a plugin's agent).
- **Cost:** an estimate: the subagent's reply token usage (input, output, cache write by TTL, cache read) priced by a
  per-model list-price table in the adapter. A subagent with any reply on a model the table lacks shows no cost. The session's own spend stays
  Claude's `total_cost_usd`.
- **Tool calls:** each tool call carries the id of the agent that made it, in the agent events and on the chat's
  `tool` entry (`agentId`), so a box lists its own calls and the activity dock lists the main agent's alone.

## Optional plugins

- The core setting `plugins.disabled` lists plugin ids the plugin host does not run. Its default lists
  `agent-lines`, `agent-skills`, `context-sources`, `usage-tab-line`, `docs-session-tab` and `unity-pool`, so the hub's
  Skills and Context sections are off until the user switches them on. Settings mode shows it as the Plugins section, one switch per plugin.
- Turning a plugin off or on takes effect at once, for both its parts, through the switch in main
  (`docs/features/plugin-framework/design.md` § Hot reload (Wave 4)). Main serves the applied list as
  `plugins.disabled`, without a disabled plugin's commands, binds and key scopes, and the page runs the parts that applied list
  leaves on. A plugin that another running plugin depends on cannot be disabled: the config check reports it as a config
  problem and keeps the last good config, and Settings locks its switch. A plugin holding open work refuses the
  switch-off the same way, as a config problem the switch retries.
- `agents` keeps the roster, the event log and its channel, and draws nothing. `agent-lines` draws the sidebar's working line;
  `agent-strip` draws the strip; `agent-skills` draws the hub's Skills section. All three read the agents roster.
- `context-sources` keeps each session's last context breakdown in its own slot and draws the hub's Context section.
- `usage` keeps the polls, the status-bar plan line, the right bar, the context line and the spend status part.
  `usage-tab-line` draws usage's own whole session-line part (context, cache and spend) in each tab bar.
- `docs` keeps Docs mode, the per-session index sources and the `addView` export. `docs-session-tab` draws each
  session's Docs tab (a split of tree and page) through sessions' `addTab` and docs' `addView`.

## Decisions

- **The strip shows subagents and tasks, not the main chat.** The main agent's work is the activity dock.
- **The live activity sits in the hub, and the transcript shows messages.** The user reads the conversation in the
  transcript and glances at the hub for what the agent does now; the steps stay one layout flag away
  (`activityInTranscript`). The dock moved from the composer to the hub on 2026-11-03, with the plan steps beside it.
- **The hub is one column per Chat tab, not one right bar.** The user chose this over a right bar that follows the
  focused pane, so every split pane shows its own session's hub, at the cost of each pane's width.
- **The composer keeps one activity line while the hub is not visible.** A narrow split hides the hub, and without
  the line it would show no timer, as it did before the move.
- **The hub shows no thinking text.** The Claude stream sends thinking blocks with empty text
  (`agent-chat/claude-stream.md`), and the CLI has no flag that sends it, so the state word `Thinking…` stands for it.
- **The dock keeps the `working` layout part.** It draws in the Main agent section now; the part's name and signature
  stayed, so a user layout's `working` part draws the dock.
- **Sections are side parts, in chat.** Every section's plugin already depends on chat, as the composer parts do. A
  plugin of its own for the hub could not be switched off once chat and workflow depended on it.
- **Only task boxes became rows.** A background agent keeps its card: it has tool calls and a context meter to show,
  and a task has neither.
- **Spend stays in the status line.** The context line holds what the user watches while typing; a Session row for the
  spend would make chat read usage's data.
- **The 5h and Week limits stay in the usage details.** They are the account's, not the session's.
- **Views are plugins the user switches off.** A view and its data split: the data plugin stays on, each view is its
  own plugin, so turning one view off never starves another (the follow-up's "a behaviour is a plugin to enable").
- **A disable list read at start, not a live stop.** A live `PluginHost.stop` is a framework change of its own; the
  setting is the switch it will act on when it lands. Live on/off is its own feature plan, built on the tracked
  unloading follow-ups (`docs/features/followups.md` § Extensibility review: Unloading and reload); the user chose
  this on 2026-11-02.
- **The strip joins the entry cursor through a general stop.** Any composer part may offer one, so chat names no
  plugin.
- **Every box leaves when its process ends, failed ones included.** The user wants the strip to show only live work
  and to close nothing by hand. Under the default layout a failed Agent call shows only as a failed line in the activity
  dock while it is among the latest 3, and a failed background shell has no surface of its own: either reaches the
  transcript only when the main agent says so. Chosen on 2026-11-03, replacing the earlier rule that kept failed boxes
  until the next message.
- **A box shows its kind, runtime, context and cost.** The user wants to tell a subagent, a background agent and a
  shell apart at a glance, and to watch each agent's context fill and spend (design A, 2026-11-03).
- **Subagent context is its latest reply's prompt tokens over its model's window.** Input, cache write and cache
  read of that reply; Claude names a subagent's model's window only in a turn result's `modelUsage`, so the adapter learns it
  there and sends it on the subagent's next `agentReplied`, or on that `result` to every subagent still running whose model's
  window it changed. A foreground subagent of the main agent is failed at the `result` first, so it gets the window
  only from an earlier result.
- **Subagent cost is estimated in dollars from tokens.** Claude reports cost only per process.
- **The status line replaces the composer bar.** One line; model and effort share one chip.
- **The tab-bar usage line and the sidebar's working line start switched off**, one setting away.
- **No vim mode label.** The cursor shape already shows the mode: a block in normal and visual, a bar in insert.

## Rejected

- **A setting inside the plugin that draws a view** (`agents.sideBarLines`) — the user wants behaviours to be plugins.
- **Chat reading usage and agents data itself** — chat would name other plugins; parts keep each plugin drawing what
  it owns.
- **A leader key or scroll chords for the strip** — the user wanted the strip on the `j`/`k` cursor with `h`/`l`.
- **Moving the tab-bar line wholesale** — a session with no Chat tab would lose it with no way back.
- **The hub in the right bar** — only the focused pane's session could show there, and the user wanted every pane's.
- **A live thinking token count** (`Thinking… ~1.2k tokens`) — the user took the moved dock with nothing new; the count
  stays available from the adapter's `thinking_tokens` events if long thinks feel opaque.

The first interview rejected a running-action list and tool counts above the composer as another sketch's; the second
interview took them up as the activity dock (`plan-activity-dock/`), so that rejection no longer holds.
