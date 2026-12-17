# wigley-ai-gui follow-ups

Every open follow-up for this app, in priority order: the sections run from the work most later work builds on down
to cleanup, and items inside a section run highest first. A seam many features use outranks a feature nothing builds
on, and a bug seen in use outranks a defect with no path to the user today. The sections, in order: Foundations, Bugs
seen in use, Harness seams, Platform and packaging, Plugin extension points, Features, Code cleanup, Latent defects
and tests.

A new item joins the section that matches it, below the items it builds on. Remove an item when its work lands.
*agent-ready* marks an item an implementer can take as it stands; *needs a feature plan* marks one with a design
decision left, to plan with `wigley:feature`. This file stays list-shaped (no `**Contents**` line and no `###`
headings): the Backlog plugin reads it as one follow-up per top-level list item.

## Foundations

Core seams that most items below assume.

- **Picker ranks recent targets higher** — *needs a feature plan*: every list picker ranks with the `FuzzyMatcher` page
  service, and a row's name outranks its path, so `gui` in the Notes target picker puts `wigley-ai-gui` first. What
  remains is recency: a recently updated target ranks higher. `NoteHome` has no updated time, and "updated" still needs
  a definition (for example the home's latest commit).
- **Reload keeps an open markup session** — *needs a feature plan*: a page reload returns notes and forms on their
  fields, but an open markup session in either is gone. It needs a restore path
  into the live overlay.
- **Reload keeps box focus and vim insert mode** — *needs a feature plan*: a page reload does not return focus to the
  box that held it, nor insert mode, because a box's key scope comes from `shown` today.
- **Reload keeps a Settings row's open edit box** — *needs a feature plan*: after a page reload Settings returns the
  cursor and the filter, but a row's open edit box closes and the text typed in it goes.
- **A page reload comes back in Sessions mode**: the shown mode (Docs, Settings, Backlog) has no page slot, so a reload
  shows Sessions whichever mode the user was in.
- **Chat's confirmed close keeps its press's `atOnce`**: the end-session confirm (`mayClose` in
  `src/plugins/chat/page/chat-view.ts`) answers the close it was asked in, and that close goes on with the `atOnce` its
  press read, so a round opened while the confirm shows still waits on the guard. `plugin-framework/design.md` words the
  close key's act as plain here; whether the confirm should re-read `closesAtOnce` is the user's call.
- **Preview sessions lose their title-bar detail**: the Layout and Primer previews carry `projectDir: null`, so
  `publishFocused` in `sessions/page/start.ts` sets the title bar's detail line to null. The line repeated the name
  when the previews had a path, and no replacement detail was chosen.
- **A marked row's toast text is frozen at its first mark**: while a row stays marked, `mark` in
  `sessions/main/session-list.ts` keeps the first mark's `options` as its `markToast`, so a second mark before the row
  is selected or unmarked does not change the toast text; a mark on an unmarked row replaces it.
- **`workflow.stageAction`'s `onDidRun` listeners hear a rejected action too**: `runFor` in
  `workflow/page/workflow-view.ts` catches a failed `runAction`, logs and toasts it, and resolves, so the command ends
  with no failure and `onDidRun` fires for it, as for "nothing to run" and a preview's skipped run. A listener cannot
  tell a run that did its work from one that did not.
- **Page state survives an app restart** — *needs a feature plan*: the page `*.place` slots live in main's memory, so
  an app restart loses chat's draft, forms' place and the rest.
- **A second page reload loses a session's selected tab** — *needs a feature plan*: a tab added late, after the
  session's first tabs, takes its selection back from the saved place only if nothing selected since the load
  (`tabsAfterRestoredAdd`). A second reload before that tab is added saves the place with the tab the first reload
  left selected, so the late tab's selection is gone.
- **Built-in plugin hot reload** — *needs a feature plan*: built-ins still need a rebuild to change. Reloading one
  with new code compiles TypeScript inside the running app, so a compiler ships with it (a third-party ask). The
  runtime loader's `PluginSource` seam and `reload` are the base: a third source over the repo clone.
- **A confirm prompt's own buttons outlive their view** — *agent-ready*: `ConfirmPrompt`
  (`src/shared/page/confirm-prompt.ts`) disposes its buttons' key anchors only on its next `redraw`, and has no
  `dispose`, so the forms, primer and audio picker views' `dispose` leave the last two button anchors live. Add
  `ConfirmPrompt.dispose` and call it from each owner's view dispose.

## Bugs seen in use

Defects seen in a drive run, a transcript or the user's own use.

- **A drive run starts the user's real scheduled and auto-retro sessions** — *agent-ready*: a drive run's `/clear` sets off the
  auto-retro plugin, which launches a real `wigley:retro auto` session under the user's real HOME and takes the lock on
  the user's learning ledger. A `--user-config --harness claude` run also fires every scheduled task copied in:
  `src/plugins/scheduling/main/start.ts:137` fires when `!isDev || runMode !== 'live'`. The roles live check started
  six factory watches and a `/wigley:retro` in `~/Documents/ai`, and the killed retro left its learning-ledger lock
  held. A drive run should turn auto-retro, scheduling and factory off in its settings, or run them under the run's own
  temp home like the rest of the run, and the drive skill should say so meanwhile.
- **A drive quit leaves a run's session host running** — *agent-ready*: after a start then quit, the session host of
  a drive run (seen on `roles-e2e`, `roles-look`, `roles-look2`) kept running, and `quit` then refuses to delete the
  run because its host still runs. It took a SIGTERM.

- **Self-test steps wait forever on a frozen page** — *agent-ready*: `markLog` (`page-driver.ts`) has no timeout, so
  a page that stops painting (a sleeping machine) hangs a self-test step with no failure.
- **`forms.openRound` returns an earlier round's answers for the same questions** — *needs a look call*: a round
  opened with the same questions as an earlier submitted one returns the old answers at once
  (`src/shared/agent-forms/form-service.ts`), which blocks repeating a drive check. Decide whether a fresh `round`
  id should always open a new form. The same seam pre-fills a cancelled round's notes into a later round: in the task
  12 live check a note typed into a round that was then cancelled showed up in a later round's question of the same
  title. Not reproduced; `openNewForm` pre-fills a new form from the newest save with the same whole-round fingerprint,
  cancelled saves included (`prefillDraft`), and nothing on the page keys a note by title, so the later round was
  most likely the same round sent again. The decision above settles both. The forms-queue review found the same
  seam shares one form between two at-once sends with the same items and different headings.
- **The demo's manager title is cut at the default width** — *needs a look call*: the managers demo step shows "Agent
  Docs Audit" as "A…" at the drive's default window width.
- **Inbox detail pane stacks under the cards at common window widths** — *needs a look call*: the Inbox split's least
  widths (cards 320px, pane 480px, `PANE_SPLIT` in `src/plugins/work-inbox/page/inbox-view.ts`) need a middle area of
  about 810px. With the section list and the system-stats bar open that takes a window about 1410px wide: a drive run at
  1400x900 stacked the pane below the cards, and at 1600x900 it sat beside them. The Board, with no section list,
  sits beside at 1400. Decide whether the Inbox pane's least width drops, or stacking stays the answer at that width.
  Source session: Claude Code 8fcdd4ae (board-detail-pane run).

- **Practice's Solution tab sits under the file name** — *agent-ready*: in a drive run at 1400x900, the practice
  Solution tab lay under `span.practice-file-name`, so a real click on the tab was refused and only a DOM `.click()`
  opened its confirm. Find the overlap in practice's tab row layout and keep the tab clickable.

- **Chat self-test fails the minimum-width fit on the session tab bar** — *needs a feature plan*:
  `npm run selftest -- --plugin chat` fails 8 steps with `<keys> fits the minimum width: nav.ui-tabs.session-tabs
  holds 120px in 99px` (groups: permission round Cmd+Enter, transcript focus Enter twice, controls e and Escape,
  interrupt and close three times). It fails the same on base 46f417b5, so it predates the usage change. The session
  tab bar (`.ui-tabs.session-tabs`, `src/plugins/sessions/page/sessions.css` near line 348, with the usage line from
  `usage-tab-line` in its tab line) does not fit at the minimum width. Find what grew it (check recent commits
  touching the sessions tab bar or the usage tab line, such as 4c8a2b0b and 4b7f175a) and make the bar fit or
  scroll. Source session: Claude Code 76f5a6f5-89a8-4d05-a525-af23402d29ad in wigley-ai-gui. Needs a repro before a fix: the rule is now at `sessions/layouts/default/layout.css:397,414` and the bar was reworked since (ed63f147f, 370a47974); re-run `npm run selftest -- --plugin chat`.
- **Terminal resume of a cleared conversation** — *needs a feature plan*: after `/clear`, the sessions list refuses
  any relay hello carrying the row's pre-clear host id while the row lives (`retiredHostIds`,
  `src/plugins/sessions/main/session-list.ts` `connect`), which is meant for the old process's late relay. A user
  resuming the pre-clear conversation in a terminal (`claude --resume <old id>`) is refused too, so its forms and
  primer tool calls fail until the cleared row ends. Options: retire the id only until the old process ends, or give
  a hello after that a plain connected row. Source session: Claude Code b8ee3503-3c04-48fc-bd7d-bc4f2ec56c17 in
  wigley-ai-gui.
- **A note opening with "Shipped" files as done** — *needs a feature plan*: Notes files a follow-up whose one line is
  the body's first sentence (`src/plugins/notes/main/note-sender.ts`), and Backlog reads an item whose one line
  starts with "shipped" as done (`startsWithShipped`, `src/shared/followups/followup-file.ts`), so such a note never
  shows in the append picker (`note-homes.ts` drops done items). Options: prefix or reword a one line that would read
  as done, or have Backlog mark done by an explicit marker rather than the leading word.
- **Docs editor session module** — *needs a feature plan*: `createDocView` (`src/plugins/docs/page/doc-view.ts`) reads
  `editingSection` at about a dozen sites across the section editor, the conflict flow, `closeEditor` and `writeEditor`.
  An editor-session module owning those, with the mode as data (full text from the edit, saved text, restore, reload),
  would collapse most of them; it also moves the paste and drop code, so it is its own plan.
- **Missed rebuild on a rules folder write** — *needs a feature plan*: in a drive run, a doc written into the temp home's
  `.claude/rules/` from outside the app started no rebuild until Rescan. Check whether the docs watches cover that
  folder or the change was debounced away (`src/plugins/docs/main/view-watches.ts`, which watches one file per view). Open: no folder or source watch exists, so decide between source-folder watches and Rescan as the route.
- **Composer status line cut off in a very short Chat tab** — *needs a feature plan*: the composer's activity slot
  (`.chat-working-slot`, `flex-shrink: 0`) once held the live activity dock, about 97px, and with the box and a wrapped
  status line it outgrew the composer's cap in a tab under about 318px (a 900x360 window, or a pane after `splitDown`
  at 900x700), so the status line ran past the tab's bottom. The dock now draws in the session hub, and the slot holds
  one activity line, only while the hub is not visible; recheck the cut-off at a short tab before planning. CSS-only
  shrinking of the dock was tried and reverted (d22bc1b5, 9bba64c2): flex shrink is weighted, not ordered, so a
  shrinkable dock also gave up its lines to a long draft in a tall tab, and its all-or-nothing wrap dropped parts on
  sub-pixel shares.
- **Composer spills past its cap in a short pane** — *needs a feature plan*: `.ui-floating.chat-composer` caps at
  `max-height: 50%` (`src/plugins/chat/layouts/default/layout.css`) with nothing under it able to scroll enough, so its
  status line runs out of the panel's bottom edge: at 720x600 under `fake: steps`, and at 420x600 under
  `fake: hold`. The dock now draws in the session hub, and these measurements predate that move; recheck both sizes
  before planning. To decide: raise the cap or lower the box's floor. Source session: Claude Code
  c2cde885-2f45-42e7-ad71-cd59618615db in wigley-ai-gui.

- **`/clear` then relaunch loses the row's selection** — *needs a feature plan*: select a row, `/clear` it (running or idle),
  and restart; no row is selected and the main pane says `Pick a session in the side bar`, though
  `open-sessions.json`'s `selectedHostSessionId` holds the row's new host id. A selected row with no `/clear` stays
  selected. Seen on the fake harness through a drive `restart`; the cause isn't traced, and it may be fixture-only,
  since the fake has no saved history for the new id. Needs a repro before a fix: Lane H rewrites the clear path.
- **A re-attach on the real harness reports `Earlier conversation not read: ENOENT`** — *needs a feature plan*: after a drive
  `restart` with `--harness claude`, the first transcript entry read that, for
  `~/.claude/projects/-tmp-claude-session-hub-p3/<id>.jsonl`; later entries stayed. The text comes from
  `src/plugins/chat/main/chat-sessions.ts`. Cause not traced: one lead is a Claude config folder other than `~/.claude`,
  which this machine's profile uses. Source session: Claude Code 368f2c4b-5d54-47bf-8285-14fec015fc6b in wigley-ai-gui. Needs a repro before a fix: a real-harness run, since Lane H rewrites the history path.
- **The `chat: visuals` self-test step failed once** — *needs a feature plan*: `v -> [visual] visual overlay showing 2 of 2`
  (`src/plugins/chat/main/selftest-script.ts`) failed in 1 of 4 filtered runs at 914024cd, with no page reload in the
  log, then passed twice under `--plugin chat` and once under the same wider filter. The cause isn't traced; a late
  rest position on the reply's last block is one lead, since `d3ca10c9` had just changed the chat cursor's band move.
  Source session: Claude Code 368f2c4b-5d54-47bf-8285-14fec015fc6b in wigley-ai-gui. Needs a repro before a fix: re-run it after the chat cursor fixes land.
- **Skills lists a slash the CLI did not recognise** — *needs a feature plan*: on the real harness, `/tiny` drew a Skills row
  `tiny main` while the agent replied that `/tiny` isn't a command in this session. The skill's file was written after
  the session started, so a loaded skill was not seen doing this. The event source is not traced; start at
  the decoder and fold (`src/plugins/claude-code/main/session-fold.ts:361`, `stream-decoder.ts:276`), not the roster. Source session: Claude Code 368f2c4b-5d54-47bf-8285-14fec015fc6b in
  wigley-ai-gui. Needs a repro before a fix: a real-harness run.
- **`G` from an open run's last step can move the cursor up**: `G`, or a turn end, from the last step of an overflowing
  open run walks forward from the run's line and lands on the first step in view, while `design.md` says "the nearest step
  in view". To decide: settle from the last stop in `latest` (recommended, the cursor stays at the end) or keep the
  documented rule. Source session: Claude Code cb0838dd-b8e5-430b-8c21-30e66b9a80ac in wigley-ai-gui.
- **One rule for the chat cursor's scroll exceptions** — *needs a feature plan*: the on-screen rule in `entry-list.ts` was
  patched in four steps of one run: wholly in the band with a 1px tolerance, a fallback to the nearest overlapping stop,
  a band move in `latest` for a list that fires no scroll, and a too-tall exception on scrolling a following focus to the
  bottom; the three items above are the same mechanism again. Each patch was kept rather than stepped back from, because
  the run's two fix cycles ran out. To decide: whether one settle step run after every programmatic scroll and redraw,
  owning the band and following together, replaces the scroll event path and these exceptions. Source session: Claude Code cb0838dd-b8e5-430b-8c21-30e66b9a80ac in wigley-ai-gui.
- **`<Tab>` in a forms round leaves the focused box off screen** — *agent-ready*: the box takes focus at y900 in a
  700px window and the pane does not scroll, so the user types into a box they cannot see. `focusBoxItem` reads the same
  on the base (`7001a175`), so it looks old, not proved. Steps: open a forms round with the notes box on a finding, size
  the window to 700px high, press `<Tab>`, then read the box's rect (`.cm-focused`) or take a screenshot; the box lies
  below the window until the caret moves.
- **`forms.choose` with an arg through `runCommand` across the Bridge is not proved live** — *agent-ready*:
  `window.wigley.runCommand("forms.choose", 2)` resolved with no `[forms]` line, with the round's row not the one
  showing, so the run proves nothing either way. The arg is proved through a `binds` entry only. To prove it: open a
  round that shows the row, run the command by `runCommand` from the page and from main, and read the `[forms]` line.
  A self-test step cannot prove it yet: a self-test page bind to another process's command makes the page throw
  `Keymap names unregistered commands` (`requireRegistered` in `src/renderer/renderer.ts`), because `applySelfTestConfig`
  (`src/main/selftest-config.ts`) filters only the fixture user plugin's binds, not those to a command main registers.
  The fix is a page runtime command in forms' page part.
- **The right bar overlays the main cell at a narrow window** — *needs a feature plan*: at a narrow window the shell's right
  bar (`.shell-right-bar`, System stats; `src/renderer/shell/shell.css`, `shell-layout.ts`) overlays the mode's main
  cell instead of stacking under it or hiding. At the 420px minimum it covers the right half of Backlog (seen at x 220,
  200 wide, in the backlog launcher's live check), so the filter bar is cut off. `fit` does not report the overlap, only
  truncated cells. Fix: below the width the main cell needs, the right bar stacks or hides, as a split's stacked panes
  do; add an overlap check to `fit`. Open: the overlay is deliberate (`src/renderer/shell/shell.css:202`), so decide stack, hide or keep over.
- **Keys do nothing after a resume and send-now until the pane is refocused** — *needs repro*: seen in the Lane H
  final-verification drive run on Claude (`WIGLEY_DRIVE_HARNESS=claude`). After resuming a session and sending with
  ⌘↩ (send now), key presses did nothing until `<A-h>`/`<A-l>` moved focus to another pane and back. Not yet known
  whether Lane H caused it or whether it reproduces on a fake run. A first step is a fake drive run of resume, then
  ⌘↩, then a key that logs, reading `app.log` for the key.
- **A session host killed while the app runs is not replaced until the next request** — *needs a feature plan*: in
  the scheduled-tasks live check, after the drive run's host was killed with the app open, no new host started and no
  `[scheduling] queued` line came within 65 s; one started only when a chat request needed it. Until then the queued
  runs have no host to fire them. The client's connect loop (`src/main/session-host/session-host-client.ts`,
  `startConnecting`, `adopt`) starts only from a caller; the plan wanted the dropped link to reconnect and hand over
  the pending list (session-host design.md, task 13). Decide whether a dropped link with a pending list reconnects at
  once.
- **Main's startup log lines never reach the page log** — *agent-ready*: `createPageLog` (`src/main/page-log.ts`) holds
  lines until `did-finish-load`, then sends them, but the renderer registers `bridge.onLog` inside its async `start()`
  (`src/renderer/renderer.ts:126`), so lines sent before that are dropped. A drive run never shows a main part's start
  lines, such as `[scheduling] queued 0 runs` or the adoption and replay lines after a restart, while later lines show.
  Fix: let the page ask for the held lines once its listener is on, or hold them until a page-side ready message.
- **A scheduled run's `done` mark clears as its turn ends** — *needs a feature plan*: in the live check, the app
  selected the run's row by itself right after its turn ended (`[sessions] activated drive-project`), so the `done`
  mark and the Dock badge cleared before the user saw them. Find what activates a headless run row at turn end, and
  keep run rows out of it.
- **Missed scheduled tasks start twice after the Mac wakes** — *agent-ready*: on 2026-11-30 the Mac woke at 11:15:58
  from a sleep that covered every Monday task's time, and at 11:16:52 the app started all nine tasks, then started each
  a second time: 18 `claude -p` processes, two sessions per task prompt, while each task's history holds one run. Find
  what starts a missed occurrence twice at wake in `src/plugins/scheduling/main/start.ts` (a wake timer and a catch-up
  pass both seeing the same occurrence is the lead, not proven), start each occurrence once, and add the wake case to
  `start.test.ts`.
- **A scheduled run's history says `finished` while its session still works** — *agent-ready*: in the same wake, eight
  of the nine runs were recorded `finished` at the second they started, while their sessions ran on for minutes; only
  the retro run read `running`. Record `finished` when the run's turn ends.
- **The scheduling tools leave `tools.json` at a keep-sessions quit** — *agent-ready*: at `quit --keep-sessions` the
  endpoint's `tools.json` is rewritten without the four scheduling tools, since scheduling stops before the endpoint's
  last write, and they return at the next start. A relay that starts while the app is closed reads that file. Decide
  whether the endpoint keeps a stopping part's tools at quit, then make it so.
- **The Schedules editor's mode line wraps and hides the Prompt text** — *agent-ready*: each editor field's
  `--NORMAL--` line wraps onto two lines, and the Prompt box cuts its text off behind it (live check 1 screenshots, in
  the drive run `sched-check2`). Lay the mode line out per `DESIGN.md`'s form rows.
- **No test checks that the restore sweep still finishes a row this start did not adopt** — *agent-ready*: the
  `adoptedRows` skip in `src/plugins/scheduling/main/start.ts` (`finishRestoredRuns`) has a test for the adopted row
  only. Add the non-adopted row as a case in the outcome table of `start.test.ts`.
- **Box placeholder sits below the editor** — the placeholder of the pane's reply or comment box draws below the editor
  instead of over it: Inbox `inbox.css` `.work-inbox-draft-placeholder` and `inbox-view.ts` near line 494, Board
  `board.css` near line 74 and `board-view.ts` near line 595. This is a look call, so the user judges it. Fix direction:
  placeholder and editor in one grid cell, with `pointer-events: none` on the placeholder. Source session: Claude Code
  8fcdd4ae-9a57-46be-b14f-8983301cd442 in /Users/jonathonwigley/Documents/ai.

- **Factory tab shows a twice-started watch as one run** — *agent-ready*: on Mon 30 Nov 2026 six watches
  (agent-eval, agent-learning, best-practices, context-memory, harness, planning-execution) each ran as two
  concurrent Claude sessions started at about 17:17Z with the same prompt (for example the harness-watch sessions
  174188e5 and 1e247359), and each wrote a measures row. The scheduler's run record holds one run per task (row
  18b5d0cf maps to 174188e5), so the tab's row reads `ran-late`, not `ran-twice`, and `week.notes` has no "started
  twice" line; the report's runs list does show both. Where the second session came from is unknown: it is not in
  the scheduler's run record. Find what launched the twin (a second scheduler instance such as the dev app, or a
  relaunch path), then either stop the double start or have the join count measures runs. Code:
  `src/plugins/factory/main/schedule-join.ts`. Source session: Claude Code 07006900-6fe0-4781-aa13-c0a21c0846a4 in
  wigley-ai-gui.
- **A session Claude refuses for good is retried for ever** — *needs a decision*: auri 1.76.0 stops mail to a session at a
  limit, with a full context or signed out. Every other API error is retried after 30 s, doubling to every 15 minutes
  with no end (`src/plugins/mailbox/main/delivery.ts`). A refusal no retry can clear, such as "Haiku 5.5 can't help with
  this. Start a new session to continue", so costs one refused request per try, and the row never says it is stuck. A
  passing outage must still recover by itself. The user put it off on 2026-12-10 before answering three questions:
  - **When retries stop.** Claude Code names a kind on nearly every error. Final: a safety refusal, a conversation the
    API rejects, a request too large, a model missing or not allowed, an organisation's policy, a turned-off API key.
    Passing: overloaded, server, connection, sleep, a short throttle. Unclear: the `unknown` kind, an empty reply, a
    reply cut off at its length limit, no kind. Recommended: a final refusal stops at the first try, a passing error is
    retried until it passes, and an unclear one stops after 8 failed tries in a row (about 45 minutes), a count that any
    working turn or user message restarts.
  - **What the row says.** Recommended: *Needs you* with Claude's own words on up to two lines and the rest in the
    tooltip, opening with "Failed 8 times" after the tries; a worker's slim row shows a "Refused" tag. Today's lines are in
    `src/plugins/mailbox/page/block-line-model.ts`.
  - **What starts the mail again.** Recommended: the user's message, a clear, a compaction, or a change of model, which
    ends no block today (`src/plugins/chat/main/chat-sessions.ts`). It gets one try, and a second refusal stops the row
    again.

  Known kinds are told apart in `src/plugins/claude-code/main/turn-block.ts`. The one real safety refusal in the kept
  transcripts (2026-11-04) carried the kind `invalid_request` and the stop reason `refusal`. A message Claude had begun to
  answer when it refused is already in the conversation, so it is not sent again. Source: the mailbox loop fix in auri
  1.76.0, filed by the Auri Engine manager.

## Harness seams

What a second harness — Auri (the user's own, `wigley-harness`), Codex, any ACP agent — and the agent settings and
plugin features need.

- **In-app terminal sign-in for an ACP agent** — *needs a decision*: the ACP adapter's `logIn` (planned in
  `acp-adapter`, not built yet) ends with an error naming the command to run (`auri auth add anthropic`), because
  `LogInEvents` reports only a link and takes a code, and no terminal exists at sign-in. To decide: a `LogInEvents`
  member that opens a terminal with the command typed, or Auri pinning a machine-readable sign-in the adapter maps
  onto `link` and `sendCode`. Source: the ACP adapter plan (`docs/features/acp-adapter/plan-acp-adapter/plan.md`
  § Decisions).
- **Agent settings through an adapter** — *needs a feature plan*: Settings mode edits only the app's own
  `settings.json`, so changing an agent's config (Claude's model, effort, permissions, hooks, env, per profile and per
  user, project and local scope) still needs a terminal: in print mode `/config` takes only `key=value`
  (`agent-chat/claude-stream.md` § Terminal-only commands). Add an agent settings seam beside `AgentHarness`
  (`src/contracts/agent.ts`) that each harness adapter fills: the settings it declares (key, label, type, choices,
  scope, current value) and a write checked by the harness's own rules. Settings mode then draws whatever the adapter
  declares, as the Chat tab draws session controls. Claude Code is the first adapter (`src/plugins/claude-code/main/`) and
  Codex's config the next; no file format or key name leaves its adapter. The first question is where each harness's
  key list and types come from (a schema, its CLI, or the adapter's own table) and whether a change reaches a running
  session.
- **Reload plugins and skills in a running session** — *needs a feature plan*: the user reloads a session's plugins
  and its skills from the app, with no `/clear`, so the conversation stays and a changed skill or plugin applies at
  once. Today a chat session picks up a change only through `/clear`, which restarts the process under a new session
  id, because `/reload-plugins` is terminal-only in print mode (`agent-chat/claude-stream.md` § Init). The stream has
  controls for both, measured on 2.1.318 with no message sent: `control_request` subtype `reload_plugins` answers with
  `commands`, `agents`, `plugins`, `mcpServers` and `error_count`, and `reload_skills` answers with `skills`. Add a
  reload to `AgentHarness`, so no control name leaves the Claude adapter, then an app slash command or key for each
  reload. Each reply also refreshes what the app read from init: the `/` completion and the agent-skills list. Open for
  the plan: whether the reload runs one session or every session of a profile; whether it waits while a turn runs; and
  how the app shows `error_count`. `reload_plugins` also takes `hold_on_cache_impact`, which declines a reload that
  would change the tool list and break the prompt cache, so the plan decides whether to use it and what the user sees
  when a reload is held. Source session: Claude Code b35fd8f9-6b58-4dd4-b32c-fc67f930e763 in ~/Documents/ai-dev.
- **Agent plugin management and sync** — *needs a feature plan*: list each profile's installed plugins and
  marketplaces (version, enabled, scope), and install, update, enable, disable, uninstall and reload them from the
  app, behind the harness seam: Claude Code's adapter runs `claude plugin` (`list`, `install`, `update`, `enable`,
  `disable`, `uninstall`, `marketplace`), Codex's its own commands. The Docs view then syncs the user's own plugins:
  commit, push, update the plugin for each harness and reload, acting on the docs-browser statuses (uncommitted,
  unpushed, not installed, session stale; `docs-browser/design.md`). A push still needs the user's press each time.
  The first question is which statuses each sync step acts on. Builds on **Reload plugins and skills in a running
  session**.
- **The harness's fake modes skip a `coreModeSlot` write made inside a `coreModeSlot` listener** — *needs a decision*:
  `tellShownMode` in `src/shared/plugin-part-harness.test-support.ts` (about line 1078) returns when the slot is held,
  and the fake holds its own claim across the write, so a listener that shows a mode finds the write skipped. The real
  `createModes` has no claim there. Only one listener today sets a flag, so nothing fails. To decide: move the
  `coreModeSlot` write to first, as the registry model does, or release the fake's claim before it tells.

- **Headless off note: chat sends it, not the workflow tools** — *needs a feature plan*: turning a session's
  headless flag off reaches the agent only as a line on its next `set_workflow_step` result
  (`src/plugins/workflow/main/headless-line.ts`). Four stacked fixes in the retro-briefs run (track at tool
  start, re-seed at a host id change, `launchedHeadless` at the first result with `forget`, `launchHeadless`
  saved in `SavedSession`) still leave two gaps: a workflow main restart loses the line state, and an agent that
  calls no workflow tool never hears the flag went off. Chosen direction: chat owns the off note and sends it
  with the user's next prompt (or on the next tool result of any kind), so the workflow tools carry no line state.
- **Clear aliases are app-wide** — *needs a decision*: `clearAliasesOf` (`src/plugins/chat/page/clear-commands.ts:70`)
  takes the union of every registered harness's `clearAliases`, and `registerAliases` (`:44`) registers each as an
  alias of `/clear` for every row. So one harness's alias clears the rows of other harnesses and shadows a native
  command of another harness with the same name. Task 12 of lane H chose this global slash-command pattern on purpose.
  Decide per-row scoping (an alias that applies only to rows of its harness) when a second harness lands.
- **Chat's worktree note reads only Claude's `Bash` tool** — *needs a decision*: `noteBashCommand`
  (`src/plugins/chat/main/chat-sessions.ts`, about line 2350) notes a worktree only from a tool entry named `Bash`, and
  `worktree-name.ts` matches only `.claude/worktrees/<name>/`. An ACP agent's shell tool has its own name (ACP kind
  `execute`), so its sessions note no worktree. To decide: a harness-declared shell tool name and worktree folder, or
  the ACP kind. Source: the ACP adapter plan (`docs/features/acp-adapter/design.md`).
- **The docs write guard and a `--harness claude` drive run** — *needs a decision*: in a drive run with
  `--harness claude` the guard (`guardFolders`, `src/plugins/docs/main/doc-files.ts:447-468`) admits the user's real
  `~/.claude*`, because the adapter resolves `configDir` against the agent home, and refuses a create in the run
  home's `.claude`. Options: expand each profile folder against the docs home dir (`docs/main/start.ts:104-131`), or
  settle `HarnessConfigRoots.configDir` as adapter-resolved. Either way, say which in `docs-browser/design.md`.
- **Entry renderers take precedence over a chosen or live default layout** — *needs a decision*: `pickEntryDraw`
  (`src/plugins/chat/page/chat-layouts.ts:106-122`) returns a layout's named entry first, then any renderer, and
  only then the default layout. With no renderer, `defaultBuilderKind` (`:133`) forces the builder kind to `raw`, so
  a live default layout's own `entries['<id>:<kind>']` never runs. To decide: whether the default layout's entry
  outranks a renderer, and whether the builder kind follows the layout that draws.
- **The start prompt opens nothing for a default harness that is missing or has no profiles** — *needs a decision*:
  `src/plugins/chat/page/start-prompt.ts:193-202` reports and returns unless `defaultHarness` is registered with
  profiles. That blocks the resume rows, the recents and the projects of every other harness. To decide: whether the
  prompt falls back to the first harness that declares profiles, or shows the sections of each harness.
- **A clear alias dropped for a conflicting command does not return when that command goes** — *agent-ready*:
  `addAlias` (`src/plugins/chat/page/clear-commands.ts:31-43`) drops an alias whose name another command holds, and
  `registerAliases` runs only on a `core.agentHarnesses` change (`:56`). When the conflicting command is disposed,
  the alias stays gone until the next harness change. Re-run `registerAliases` when the conflicting command is
  disposed.
- **Claude Code's `configRoots(null)` and `installedPlugins(null)` ignore `CLAUDE_CONFIG_DIR`** — *needs a decision*:
  both resolve a null profile through `defaultConfigFolder`
  (`src/plugins/claude-code/main/claude-code-harness.ts:1292-1296`, `:1358-1359`), while the sessions' launch env
  honours an inherited `CLAUDE_CONFIG_DIR` (`claude-launch.ts:123`). Decide whether the contract's `configDir` follows
  the launch env (the docs guard and the plugin list then read the folder the sessions use) or stays the default
  folder.
- **Chat's host-id → process-id map lives one chat run** — *needs a decision*: `processIdsOfHost`
  (`src/plugins/chat/main/chat-sessions.ts:829`, read at `:3779`) is filled at `adoptHostId`, attach and restore. After
  a page reload resume falls back to the `${hostSessionId}-` prefix, so a row-prefixed process left running unheld, or
  one never saved before a crash, still gets a second `--resume`. Options: persist the map in chat's data, or have the
  session host record the conversation id per hosted process (a contract change). Also, `adoptHostId` moving a row
  from host id X to Y with no pending clear could delete the stale X entry (`:1854-1856`).
- **Pending plans name removed symbols** — *agent-ready*: re-read these before running them.
  `intent-alignment/plan-lane-e-extension-points/06-forms-kinds-main.md` and `08-finding-origins.md` use `arraySchema`
  and `argsErrorName`, which lane H replaced with `describe()` and `argsErrorText`. Update each plan to the landed names
  before `wigley:make` runs it.
- **`AgentHarnessRegistry.register` pushes the harness before it calls `info()`** — *agent-ready*:
  `src/main/agent-harness-registry.ts:75` pushes to `harnesses`, then `setChangedEntries` (`:52-53`) runs
  `computeEntries` (`:20-23`), which calls `info()`. A throwing `info()` leaves the harness listed with no slot key.
  Compute the entries first, and push once they succeed.
- **The sessions sidebar does not redraw on a `core.agentHarnesses` change** — *agent-ready*:
  `src/plugins/sessions/page/sidebar-view.ts:431-434` reads `harnessLabel(harnesses(), …)` at each draw only, so a row
  drawn before a harness registers keeps its raw id label until the row next redraws. Redraw the rows on the slot's
  change.
- **`harnessToolUseId` lets a relay without a `harness` field past the `mainAgentOnly` guard** — *needs a decision*:
  `harnessToolUseId` (`src/plugins/sessions/main/start.ts:84-90`) returns null when the session's `info.harness` is
  null, and `callerGuard` (`src/plugins/chat/main/tool-callers.ts:109-111`) runs a call whose tool-use id is null. A
  relay that predates the `harness` field therefore bypasses the `mainAgentOnly` guard. Decide whether a null harness
  falls back to the app's default harness, or the guard refuses the call.
- **Agent tools through an `auri` CLI as well as MCP** — *needs a feature plan*: the agent reaches every app tool
  (forms, workflow, mailbox, board, `run_command`, `read_state`, scheduling) through the `auri` MCP server, relayed to the
  session host. Move that surface to a command-line tool the agent runs through its shell, as Orca's agents use the
  `orca` CLI (https://orca.dev/docs/cli/overview). The gains to weigh: no tool schemas held in every session's
  context; any harness with a shell reaches the tools with no MCP client, which helps an agent driven through
  the ACP harness adapter; the user can run the same commands in a terminal or a script; and output pipes into other
  commands. The costs: a tool call becomes a shell call, so the permission rules, the `mainAgentOnly` guard
  (`src/plugins/chat/main/tool-callers.ts`) and the hooks that read MCP tool names must see the calling session in
  another way, such as an environment variable the session host sets. Open: whether the CLI replaces the MCP server or
  sits beside it; how a blocking call (`ask_round`) waits; and how a plugin's tools reach the CLI, since plugins add
  MCP tools today. The command needs a name other than `auri`: the user's harness takes that command name
  (`wigley-harness/docs/direction.md` in the `ai` repo). Source session: Claude Code 54f5371c-c3cb-4a34-bee8-bf218fc06e72 in ~/Documents/ai.

- **The checklist edit gate lets Bash edits through** — *needs a feature plan*: `agent-plugin/hooks/hooks.json` gates only
  `Edit|Write|MultiEdit|NotebookEdit`, so an edit through `sed`, a heredoc or `replace-exact` passes with no list written.
  The task-list study (2026-12-02, 101 app sessions) saw one never-sent list in 74 compacted sessions, and gating Bash
  would deny reads or need a guess at which commands edit. Options: gate Bash commands that match known edit tools,
  drop the gate, or leave it. Source: Checklist Fix Plan, Decided notice.
- **Old session ledgers are never removed** — *needs a decision*: every app session's task ledger and its `.lock` file
  stay under `~/.local/state/intake/sessions/` (`INTAKE_SESSIONS_ROOT`) after the session closes, so the folder only
  grows (`wigley-agents/tools/intake/README.md` § Session ledgers). To decide: when a session's ledger goes (when its
  row closes, after an age, or on a sweep), and whether the app or `intake` does it. Source: Checklist Fix Plan.
- **The Windows `intake` lookup finds an extensionless Python script spawn cannot run** — *needs a decision*: the
  Windows candidate for `intake` in `src/shared/platform.ts` is a script with no extension, which a spawn cannot run
  there. To decide: a `.cmd` shim, a `python` launcher in the spawn, or a different candidate. Source: Checklist Fix
  Plan review.
- **Move `intakeRunOf` into `src/shared/intake/`** — *needs a decision*: `intakeRunOf`
  (`src/plugins/workflow/main/task-ledger-watch.ts`) builds the `IntakeRun` from the process runner, and the next
  reader of `intake` needs it too. Move it beside `IntakeRun` when the Managers Gaps Plan's reader lands. Source:
  Checklist Fix Plan review.
- **Manager command ok texts never reach the manager** — *needs a feature plan*: `run_command` answers `Ran <id>.` for
  a command that resolved, so the ok text of `workflow.approveReview` and `workflow.sendBackReview`
  (`src/plugins/workflow/main/stage-reviews.ts`, which carries the send-backs left) is lost. Give `run_command` a
  result channel for a command's text. Source: the plan-ready-hold review.

## Platform and packaging

What Windows support and installers need.

- **Session host starts a claude shim on Windows** — *needs a feature plan*: the session host process's own spawn
  starts `claude` unwrapped, so a `claude-code.command` set to an npm `claude.cmd` cannot start a session, and the
  PATH lookup looks only for `claude.exe`. The fix puts the session host's adapters (`src/session-host/`) behind the
  same shim handling, then lets the Windows lookup find shims. Killing a shim's `cmd.exe` also leaves its child
  running, as `run` does today.
- **A `.cmd` shim re-parses its arguments once more** — *needs a decision*: `shimLaunch`
  (`src/shared/program-lookup.ts`) escapes cmd metacharacters once. cross-spawn 7.0.6 escapes twice for a `.cmd`
  under `node_modules\.bin` (`lib/parse.js` `needsDoubleEscapeMetaChars`, checked), because a cmd-shim batch file
  re-parses `%*`. The open question is whether that re-parse breaks this code's single escape (the BatBadBut class);
  the theory, unchecked, is that it matters only when a setting or a bare name resolves to an npm `.cmd` shim and an
  argument holds cmd metacharacters. Options: escape twice for every `.cmd` shim, or refuse `"` in arguments as the
  line-break refusal does. Check cmd's parse rules first.
- **Packaged Windows terminals may fail to start** — *agent-ready*: node-pty 1.1.0's
  `lib/windowsConoutConnection.js:75` rewrites the conout worker's path from `node_modules.asar` to
  `node_modules.asar.unpacked`, but the app packs into `app.asar` (`forge.config.mts` unpacks node-pty under
  `app.asar.unpacked`), so the packaged Windows worker path may point inside `app.asar`. Unchecked theory: whether
  `worker_threads` loads a worker from inside an asar. macOS is unaffected. Fix: check a packaged Windows spawn, then
  rewrite the path in the session-host bundle or unpack the worker beside it.
- **Packaging and installers** — *needs a feature plan*: installers for macOS and Windows (`forge.config.mts` has only
  `packagerConfig`, no makers).
- **Stable signing identity on macOS** — *needs a feature plan*: an agent session lost all access to `~/Documents`
  (`Operation not permitted`) right after the stable app relaunched, and regained it once the user changed the macOS
  privacy setting. The likely cause, not yet confirmed, is that the app is ad hoc signed with no team ID, so macOS
  ties the folder permission to one build and each `npm run install-app` can drop it for every running agent. Confirm
  the cause, then decide which signing identity `install-app` uses.
- **The app install waits while `main` holds half-finished work** — *needs a feature plan*: a half-finished state on `main`,
  such as an in-progress merge, blocks `npm run install-app`: one install rebuilt mid-merge and broke. Make the
  install wait until `main` is clean of it. Open: `scripts/install-app.mts` packages a committed ref and never reads working-tree or merge state, so the observed failure and what "wait" means need settling first.
- **Native window vibrancy** — *needs a feature plan*: macOS `vibrancy` and Windows 11 mica behind a window adapter,
  in place of the CSS backdrop under L1 glass (`docs/features/ui-design/design.md`).
- **Scheduled tasks start at login on Windows** — *needs a feature plan*: the session host starts at login only on
  macOS, so on Windows a scheduled task does not fire after a restart until the app opens. It needs a launcher outside
  the `app-*` build folders that sets `ELECTRON_RUN_AS_NODE` and starts the host, and a Windows `LoginStart` adapter
  behind `src/contracts/login-start.ts`.
- **Shareable build: what is still tied to the user** — *needs a feature plan*: the app now ships its own `auri` agent
  plugin and binds the user's workflow, retro, backlog and docs through `auri.json`, so a build without that plugin
  shows empty states. Three plugins still assume the user's setup:
  - `notes` lists `backlog` in `dependsOn.main` (`src/plugins/notes/manifest.ts`), so notes cannot run without backlog.
    Decide whether backlog stays. If it goes, invert the link: backlog registers a note target into notes.
  - `auto-compact` reads the `workflow` plugin's `workflowFlowsSlot` (`src/plugins/auto-compact/main/start.ts`,
    `reads.main` in its `manifest.ts`). A disabled `workflow` is safe. A deleted one breaks the build.
  - `app-update` installs from the clone's `origin/main` (`INSTALL_REF` in `src/plugins/app-update/main/install-command.ts`),
    so another user needs a fork of their own.

  Source session: Claude Code a20096e5-768a-4100-9290-f3696e2c4543 in `~/Documents/ai`.
- **Update check runs the moment `origin/main` moves** — *needs a feature plan*: the `app-update` plugin checks only
  at start, every 15 minutes and on window focus (`docs/features/app-update/design.md` § What counts as newer), so a
  push to `main` made while the user stays in the app shows no Update available button for up to 15 minutes (auri
  1.74.0, pushed at 12:08 on 2026-12-09, showed none two minutes later). The user's ask: a git hook in the clone tells
  the app when `origin/main` moves, a push from this machine through `wigley-push` included, so the check runs at
  once. To plan: which hook fires on each path that moves the remote-tracking ref (a push updates `origin/main`
  without a fetch, and git has no post-push hook), how it reaches the running app (a command through the relay, a
  touched file the plugin watches), and how the hook is installed in the clone without touching the user's other
  hooks.

  Source: the user in the Managers chat, 2026-12-09, filed by the Auri Engine manager.

## Plugin extension points

Closed lists that become registrations, so a plugin adds what is hardcoded today.

- **A layout part for the review callout** — *needs a feature plan*: the app draws the review callout
  (`div.item-callout`) and places it itself after the card's direct-child head and verdict
  (`insertCallout` in `src/plugins/forms/page/layout/layout-cards.ts`), so a layout can restyle it but not move it or
  draw it. A `kit.itemCallout(parent)` part a layout may place, with today's insertion as the fallback, follows the
  text-box pattern. It changes the forms layout contract the user signed off (Harness 3850, 3860).
- **Fence plugins leave chat's and forms' start order** — *needs a feature plan*: the markdown service's fence
  registry (`addFence`) gives owners no change signal, so a fence plugin is drawn in a restored transcript only if its
  page part starts before chat's and forms'. `markdown-blocks` holds that order through chat's and forms'
  `dependsOn.page`, which locks it on while either runs and makes every new fence plugin edit both manifests; `explain`
  could not (its main part needs chat, which made a cycle). A change event owners redraw on would drop the dependency
  for every fence plugin.
- **View and interaction behaviours as switchable plugins** — *needs a feature plan*: behaviours such as
  `chat.completionDescriptions` and `keys.showHints` could ship as plugins the user switches on and off, rather than as
  settings inside the plugin they change. The live enable switch exists, so the split costs only the plugin boundary.
- **A finding origin registered only in main draws with the `caused` actions** — *needs a feature plan*: the page draws
  an origin it has no registration for with the `caused` card's fields and actions (`drawnOriginSpec`,
  `src/plugins/forms/page/kinds/finding/verdict.ts:36-55`). Main checks the user's pick against its own spec for that
  origin (`findingResult`, `src/plugins/forms/main/kinds/finding/finding-format.ts:686`), so a pick that main's spec
  lacks comes back untouched. Option: send the origin's action words with the round, so the page draws main's
  actions.
- **A broken plugin kind decode blocks its round** — *agent-ready*: `decodeAnswers`
  (`src/plugins/forms/page/round-draft.ts:60-81`) calls a plugin kind's `restore.decode` with no guard. A decode that
  throws propagates out of `restoreRound` into the reducer, and one that returns a non-array fails on `.length` as a
  bare TypeError. Either keeps the round from opening. Catch the failure, log it with the kind id, and start that
  kind's draft empty, as the wrong-count path does.
- **The proof description words every proof-requiring origin as the Nit's** — *agent-ready*:
  `src/plugins/forms/main/kinds/finding/finding-format.ts:144` says the proof is "why it cannot happen" for every
  origin whose spec requires proof. A plugin origin with another reading of proof gets the Nit's wording. Take the
  sentence from the spec, as the proof titles already are.
- **A round submitted while a kind's plugin is off drops that kind's answers silently** — *agent-ready*: Lane E's live
  session (task 12, check 16) answered a plugin `poll` item, switched its plugin off, and sent the round. The poll
  answer was missing from the result, and nothing told the user. The round view hides a departed kind's items and
  keeps its draft entries only in the body (`rederiveRound`, `src/plugins/forms/page/round-draft.ts`). Options: name
  the held items in the send confirmation, or refuse to send while a round holds an answered item whose kind is gone.
- **Should Docs' feature tree depend on Backlog's features-home pick?** — *needs a decision*: Docs indexes the
  features homes Backlog hands it (`docs.setFeaturesHomes`, called from `syncBinding` in
  `src/plugins/backlog/main/start.ts`), so with Backlog off, or no backlog strategy picked, Docs indexes no features
  home. Open: keep Docs' feature tree tied to Backlog's pick, or let Docs read the homes from the `backlog` section of
  `auri.json` itself, so the tree shows with Backlog off. Source: the shareable-app cycle-2 re-review.

## Features

User-facing features, those other work builds on first.

- **A held or asking manager's Manager flow stage** — *needs a decision*: since I73 (Manager Card Rows) the side bar
  card shows Needs you while a manager is held or one of its asks waits on the user, through a row tag, but managers
  main sets the Manager flow stage Waiting on you only from the row's top activity, so the card can say Needs you while
  the stage says Managing, and needs-you navigation and counts that read `sessions.activity` miss it. Decide whether a
  hold and a waiting ask raise the stage too (`src/plugins/managers/main/`, `page/card-line.ts`).

- **An existing manager takes over one domain from another open manager** — *needs a feature plan*: today a domain
  an open manager holds moves only when that manager starts the hand-over (`auri:manager-handoff` § Handing over one
  domain), which starts a new manager session. A domain pending manager, or any running manager, has no route to take
  one domain, and its workers, from another open manager itself, so the manager rules' § Setting up a domain
  (`agent-plugin/rules/manager.md`) leaves a domain in use out of the choices. Add a route the receiving manager can
  run: the domain's rebind, its workers' links and its open forms moved from the holder. Source: the
  manager-domain-mandate review.
- **Two open managers sharing one title split its domains** — *needs a feature plan*: a domain charter names its
  manager by session title, and `ledgerByRow` (`src/plugins/managers/main/initiatives-watch.ts`) gives a title's
  domains to the first manager row in row order that has it, so a second open manager with the same title stays domain
  pending, is sent the domain pending note saying no charter names its title (untrue), and has its workers refused.
  Bind managers by row id rather than title. Source: the manager-domain-mandate review.
- **Chat holds a scrolled-up position and shows a "new messages" bubble** — *needs a feature plan*: the transcript
  jumps to the bottom only while the user is already there. Scrolled up, the user's position holds through every
  new entry, streaming text and resize, and a "new messages" bubble floats at the bottom of the transcript, above
  the composer; clicking it, or scrolling back to the bottom, jumps down, follows again and hides the bubble.
  Today: any scroll that rests off the bottom stops following (`focusAfterScrollEvent`,
  `src/plugins/chat/page/entry-list.ts`), but nothing shows that new entries arrived below. Open for the plan: what
  counts as new (an entry, an assistant message only, or streaming growth too), whether the bubble shows a count,
  its key binding, and its draw through the chat layout contract (`src/plugins/chat/layouts/layout.d.ts`). Settle it
  with `focusAfterChange` in `src/plugins/chat/page/entry-focus.ts`, which holds the following rule.
- **Command palette and fuzzy finders** — *needs a feature plan*: a command palette, and `Space f f` (find a file) and
  `Space f s` (search text), all ranked by the `FuzzyMatcher` page service (Foundations; `docs/keymap.md` reserves
  the keys). Builds on the runtime command API (command labels) and the core picker service (`services.picker`), both landed. Deferred from the docs
  browser (`docs-browser/design.md`).
- **ACP harness adapter** — *needs a feature plan*: one adapter behind `AgentHarness` that drives any agent speaking
  the Agent Client Protocol (ACP: JSON-RPC, one message per line, over stdio; https://agentclientprotocol.com). It
  replaces the separate Codex and wigley-harness adapter items. Settled with the user on 2026-12-01:
  - The user's own harness, Auri (`~/Documents/ai/wigley-harness`, direction in its `docs/direction.md`), is the first
    agent it drives. Auri has no screen of its own, so the app is its main front end. Auri's ACP server is planned in
    its stage 1, not built yet.
  - Codex (through its ACP bridge), opencode, Grok Build and other ACP agents come through the same adapter, each
    declaring its own session controls (`agent-chat/design.md`).
  - Every new session chooses its agent: the start prompt offers Auri or Claude Code per session, so a problem in one
    never blocks work. This settles "The start prompt opens nothing for a default harness that is missing or has no
    profiles" (Harness seams) towards showing each harness.
  - What ACP lacks reaches the app as Auri's namespaced extension messages: steering mid-turn, compaction and its
    events, usage and context numbers, subagent and delegated-work events. An agent that sends none of them still
    gets a chat; the views built on those events stay empty for it.
  - The app's own tools reach an ACP agent as they reach Claude Code: the `auri` MCP server from `agent-plugin/`. The
    hooks in `agent-plugin/hooks/hooks.json` are Claude Code's; Auri runs them through its Claude Code format plugin.

  Open for the plan: the session host's idle rule for ACP lines; how `attach` replays an ACP pipe log; where
  permission requests arrive (ACP's own request, not the `permission_prompt` MCP tool); history and session listing
  through ACP's session list and load; `ask`, `planUsage` and sign-in for an agent with no such call. Carried from the
  Codex item: a Codex process started from a shell Claude Code spawned inherits `CLAUDECODE=1`, so its row reads
  `Claude`; and Codex last-loaded times in the docs index (docs-browser plan D, `docs_index.py` README § Last loaded)
  — Codex sessions (`~/.codex/sessions/`) record no list of loaded files; older ones carry a `# AGENTS.md
  instructions for <cwd>` message, and skills show only as `exec_command` calls running `cat …/SKILL.md`, so a reader
  would match those commands by pattern. Builds on Harness seams.
- **See which skills a session has loaded** — *needs a feature plan*: at any moment the user sees, at a glance, which
  skills a session has loaded. The docs browser's per-session load states hold the data
  (`docs/features/docs-browser/`).
- **Capture each user message to a manager into its intake ledger** — *needs a feature plan*: the manager writes
  its `intake.jsonl` ledger through the `intake` command (the pinned manager rules § Intake, `agent-plugin/rules/manager.md`), and a busy manager can
  still skip the write. A hook that captures each user message to a manager, or reminds the manager when a turn added
  no item. The app reads the ledger as the manager pane's Initiatives section (plan-managers-gaps). Open: whether the
  hook writes items or only reminds.
- **An owner line on an initiative another manager's worker holds** — *needs a look call*: the Initiatives section
  (`src/plugins/managers/page/initiatives-model.ts`) draws worker rows only for the manager's own workers whose title
  equals the item's owner; an item owned by another manager's worker shows no line. A dim owner line would say who has
  it. Raised in the initiatives-needs-you review; Work Harness #5545 sent it to follow-ups.
- **Research hits in a worker's form hand-off** — *needs a feature plan*, after the ai repo's **research: recall
  retrieval** follow-up: when the app holds a worker's form for its manager, put the cite lines of the current
  findings that answer each item into the hand-off message, so the manager reads them before it passes, answers or
  returns the form. Research R30 gap G1, app half; the hook half (a `PreToolUse` hook on `ask_round`,
  `agent-plugin/scripts/recall/`) is in the tree but not wired, because search on a form's text did not separate
  answered forms from unrelated ones. Reuse the retrieval that follow-up settles rather than a second copy.
- **Recent topics pushed at manager start** — *needs a feature plan*: a manager recalls past conversations only by
  pulling them (`transcript-search`). Keep one dated topic line per session (its title, plus the research ids and
  decisions it touched), and push a short recent-topics list into a manager at start and after compaction, beside
  `decision show` and `research cards`. Research R30 gap G11.
- **Reference images in the brief and beside the render** — *needs a feature plan*: a brief for work with a look names
  its reference in prose today. `start_session` takes reference image paths, so the reference
  travels with the worker as data, and the forms popup draws a look item's reference beside its render (R33 V4, app
  half). Source: research R33, managers/D10.
- **A look sign-off gate in make** — *needs a feature plan*: a plan's first-render sign-off becomes a state the make
  gate checks, so no build goes on in a look the user rejected (R33 V6). Source: research R33.
- **Subagent finish seam** — *needs a feature plan*: an auri SubagentStop hook tells the app when a worker's subagent
  ends, so the app sees a worker that waits only on its own subagent (R33 G5). Source: research R33.
- **Commit and push events to the manager** — *needs a feature plan*: the board's `board.pre` hook, which already sees
  `git commit`, has the app send a worker's manager a mailbox event for each commit and push, without a poll (R33 G3).
  Source: research R33.
- **Notify a domain's manager of outside work** — *needs a feature plan*: when a session, a manager's subagent
  included, does work that belongs to another domain, a hook or similar mechanism finds the manager of that domain and
  notifies it through the mailbox, rather than blocking the work. It needs a mapping from repo paths to domains.
  Source: the user's note on the Retro Builds form 1797226521-1b8d2ad7 ("i don't think we should block, but maybe we
  need a hook or some way of ensuring that work done outside the domain check for a manager of that domain and
  notifies it."); the user picked later in form 1797278839-3682a892, 2026-12-14. Intake: managers I75.
- **A close-time check on a worker** — *needs a feature plan*: `sessions.closeSession` on a worker waits until it
  sent its `result` message and its retro is queued (R33 G10). Source: research R33.
- **Prompt and agent hooks for review** — *needs a feature plan*: a `prompt` or `agent` hook in the plugin judges a
  pass or a stop by model (R33 G12). Source: research R33.
- **Render diff before the hand-off** — *needs a feature plan*: a local script compares a new render with its
  reference or the last approved render, and the hand-off line carries the number, so "nothing changed" and
  regressions show (R33 V5). Source: research R33.
- **A decision-recorded event for workers** — *needs a feature plan*: the `decision` tool emits an event when the
  domain's ledger changes, and the managers plugin re-sends the brief's decisions to the workers it touches (R33 G7).
  Source: research R33.
- **A cost threshold per worker** — *needs a feature plan*: the manager or the user hears when a worker passes a set
  cost or token count (R33 G8). Source: research R33.
- **A runaway-output guard** — *needs a feature plan*: the app stops a worker that loops on the same output (R33 G11).
  Source: research R33.
- **Stall watchdog for a working worker** — *needs a feature plan*: the manager hears of a worker that sits in a turn
  with no tool call, or idles on a question nobody answered (R33 G4). The `worker-stalled` event covers only a wait on
  the worker's own subagents or background tasks (`managers.stallMinutes`). Source: research R33.
- **Read-only Chat tab for terminal sessions** — *needs a feature plan*: a Chat tab for sessions started in a
  terminal, following the session's transcript file.
- **"Always allow" on a chat permission card** — *needs a feature plan*: writes the rule to the project's local Claude
  settings; Claude's permission-prompt tool path for it is undocumented, so it starts with a spike.
- **Ctrl+j/k cursor keys in the remaining list views** — *needs a feature plan*: `<C-j>`/`<C-k>` are bound for primer, chat,
  workflow, forms, docs, backlog and gallery (`src/plugins/keymap.ts`). Still missing: settings sections and rows, the
  chat, docs and settings pickers, and the chat session list. `Ctrl+j`/`Ctrl+k` move the cursor a line and
  `Ctrl+Shift+j`/`Ctrl+Shift+k` half a page, so the scroll keys (`docs/keymap.md`, Layers) reach every view. Open: pickers have no half-page commands, so the `Ctrl+Shift` keys need new commands, and new keys are the user's call.
- **Latte theme and OS light/dark following** — *needs a feature plan*: the token model is theme-neutral
  (`colorScheme` per theme), so this is a theme file, its `DESIGN.md` light rules, and a light/dark choice.
- **Theme editor in Settings mode** — *needs a feature plan*: the user's `themes/*.json` token sheets are hand-edited
  today, and the userConfig service writes only `settings.json` and `keymap.json`
  (`docs/features/settings/design.md`).
- **Relative images in rendered docs** — *needs a feature plan*: an image by absolute path draws through the visual
  scheme's local image route (`docs/features/visuals/design.md`), but a doc's own images are relative to it
  (`images/<doc>-….png`, as the editor pastes them), and `document` has no folder to resolve them against, so they
  show their alt text.
- **Keyboard link hints in rendered docs** — *needs a feature plan*: vimium-style hints, if Tab between links is not
  enough.
- **Design skills in wigley-ai-marketplace** — *needs a feature plan*: tailor ui-skills' baseline-ui,
  fixing-accessibility and fixing-motion-performance (MIT) and Impeccable's critique, audit, polish and quieter
  guidance (Apache-2.0; keep notices) into wigley skills that read a project's `DESIGN.md`, dropping the detector
  CLI. Plan it in that repo.

- **Usage's cache mark has no preview route** — *needs a feature plan*: `rowCache` draws nothing without a cache expiry,
  and no `Space z l` sample holds usage, so a usage layout author cannot see the mark in the app. Decide between a usage
  preview and seeding chat's preview session (`AGENTS.md`: a view needing agent data has a preview sample).
- **Judge Large's agent count from the run log** — *needs a feature plan*: does Large use more agents than its results
  earn? The evidence is `runs.jsonl` in the `workflow` plugin's data folder of the stable app (`plugins/workflow/` in the
  app's user data folder), one JSON object per finished workflow with `at`, `sessionId`, `projectDir`, `workflow`,
  `movedUpFrom`, `activeMs`, `costUsd` and `fixCycles`: compare Large's lines against Medium's. Plan it when the file
  holds 20 Large lines, so that one odd run does not set the answer. The options: keep Large's agents as they are;
  reduce the plan drafters and cold readers in `wigley:feature`; reduce the review lanes in `wigley:review`. It waited
  because of `docs/features/workflow-levels/design.md` § Decisions, "Large stays exactly as it was": published guidance
  against many agents on coding work is vendor evidence, and the log gives the user's own.
- **An image, video, HTML and artifact viewer** — *needs a feature plan*: a viewer in the app, so a render or page
  the agent asks the user to look at is visible inside the gui. Reference for the set of file kinds: Orca's viewers
  (https://orca.dev/docs/editing/viewers) cover sandboxed HTML, Mermaid with pan and zoom, PDF, images with a
  side-by-side diff of two versions, audio and video. The side-by-side image diff fits comparing a render against an
  earlier commit's.
- **Wrap-up action chips act on click** — *needs a feature plan*: the wrap-up card (`wigley:wrap-up` § Your move)
  draws standard actions — `push`, `install`, `/clear`, `restart`, `make`, `device build` — as chips, but a visual's
  frame is sandboxed, so a chip only shows the word the user then types. A click could send that word to the
  session, or run the command behind it (`install` through app-update's install line, `make` through the Large workflow's
  Clear & make action). It needs a way for a visual to ask the page to act, and which chips may run without a confirm.
  Source session: Claude Code 2d49f095-112d-44a6-acba-0359d2074186 in ai.
- **Dock badge counts sessions that need the user** — *needs a feature plan*: the Dock badge counts only unviewed
  scheduled runs (`docs/features/scheduled-tasks/design.md`), and session-titles leaves a needs-you badge out of
  scope. Add a count of the sessions waiting on the user (an open form round, a pending approval), and a bounce when
  one starts waiting while the app is hidden. What counts as waiting needs settling against session-titles'
  activities. Reference: OpenCode 2.4.0 taskbar status (https://github.com/anomalyco/opencode/pull/65317). Accepted
  in harness watch 2026-11-23 (`~/wigley-agents/factories/harness-watch/ledger/INDEX.md`).
- **Sidebar marks a session whose last turn was cut off** — *needs a feature plan*: a machine reboot or a dead host
  ends a turn and the row just rests (`docs/features/session-host/design.md` § Intent), so nothing shows that the work
  stopped partway. Mark such a row and offer a Continue action that resumes it. Reference: Qwen Code 0.28.4
  "Continue" badge (https://github.com/QwenLM/qwen-code/pull/18044). Accepted in harness watch 2026-11-23
  (`~/wigley-agents/factories/harness-watch/ledger/INDEX.md`).
- **Edits made through the shell or by another session are attributed** — *needs a feature plan*: a session's
  changed files miss files changed by a shell command (`sed -i`, a heredoc, a script), and sessions share clones and
  worktrees, so two sessions editing one file go unseen. Count shell edits as the session's own, and mark an edit that
  overlaps another session's instead of crediting it to the wrong one. Reference: Nimbalyst 0.84.3
  (https://github.com/nimbalyst/nimbalyst/releases/tag/v0.84.3). Accepted in harness watch 2026-11-23
  (`~/wigley-agents/factories/harness-watch/ledger/INDEX.md`).
- **Scheduled tasks start on events** — *needs a feature plan*: scheduled tasks start only by clock or cron. Add
  event triggers — a mailbox message, a land on `main`, a CI result, an MCP server event — and settle which events the
  app can observe and how a run receives the event's details. Reference: OpenCode 2.4.0 Automations
  (https://github.com/anomalyco/opencode/pull/65296), OpenHands 1.43.0. Accepted in harness watch 2026-11-23
  (`~/wigley-agents/factories/harness-watch/ledger/INDEX.md`).
- **Side questions on a running session** — *needs a feature plan*: the user cannot ask about a running session
  without interrupting its turn. Fork the session's context into a short background session with read-only tools,
  answer there, and leave the main turn untouched. Claude Code's `/btw` does this in its terminal UI only. Reference:
  OpenClaw 2026.11.10-beta.2 side questions
  (https://github.com/openclaw/openclaw/releases/tag/v2026.11.10-beta.2). Accepted in harness watch 2026-11-23
  (`~/wigley-agents/factories/harness-watch/ledger/INDEX.md`).
- **Work continues while a forms round waits** — *needs a feature plan*: an agent that sends a round waits on it.
  An exploration. `ask_round` blocks until its deadline, and `auri:forms` § Outcomes tells the agent to call
  `collect_last_round` again after every `draft`, so the session sits idle while the user answers, even when part
  of the work does not depend on the round. The planning baseline already holds the principle: with an
  unanswered question, do everything that doesn't depend on the answer (Prompting Claude Fable 5.1). The new part is
  asking without blocking: OpenAI's GPT-6.2 Astra prompting guide (approx. 2026-11-17, undated) asks questions
  asynchronously (`request_user_input_async`) while working on other parts, and stops only for scope changes,
  blockers, user decisions or destructive actions. Proposed shape: `auri:forms` names when an agent may work between
  collects: work no open question can change, never an edit an answer could undo. The wake already tells the session
  when the user submits. The seam it tests is built (forms-queue plan, `docs/features/forms-queue/`): `ask_round`
  returns at once with outcome `open` and a `round_id` wherever the app can wake the session (no `wait` argument), and
  the wake names that `round_id` for `collect_last_round`. Not built: the `auri:forms` rule on which work may run
  between collects, and the trial. Test: run three Medium sessions whose rounds leave independent work, and compare
  their wall time and any work an answer undid against runs that wait. Adopt it when the time saved holds and nothing
  needs redoing. Accepted in planning-execution watch 2026-11-24
  (`~/wigley-agents/factories/planning-execution-watch/ledger/INDEX.md`).
- **Slack sweep flags a thread where the user is out of their own area** — *needs a feature plan*: the Work plugin's
  Slack sweep (`sweepMessage` in `src/plugins/work/main/job-text.ts`) reads the user's threads but says nothing when
  one shows the user is lost: the other person reverses or corrects something already built, is guessing themselves,
  or the thread runs past three round trips on one point. `wigley:orient` already names these signals for a session;
  the sweep would apply the same table and mark the work item, so the user opens a session on it and gets the
  orientation before replying. Settled: the sweep only flags, it writes no orientation and keeps no notes about the
  topic; the signals stay in the `wigley:orient` skill alone and the sweep reads them from there. Open: how a flagged
  item looks in the Work list. Source session: Claude Code 49101bd7-da5e-4e9a-9a9c-f8f54fe393d4 in
  /Users/jonathonwigley/Documents/dev/peoplefun/new-games-prototypes
- **Annotate the Live view and send it to the session** — *needs a feature plan*: the user points at what is wrong
  in the game instead of describing it. In the session hub's Live section (`src/plugins/live-view/`), a key freezes the
  current frame and opens it in the notes markup editor (the `MarkupEditor` service, `src/renderer/fabric/`: pen,
  text, arrow, box). Sending attaches the flattened PNG to the Live view's own session, with each mark's position in
  Game View coordinates, so the agent can map a mark to a screen point. Several notes collect in a tray before one
  send. Open: whether the send also carries the GameObject under each mark (a probe script run through the `unity`
  CLI, as `game-view-probe.ts` reads the Game View's rect), and whether a prefab render shown in chat takes the same
  annotate key. Reference: Orca's browser Design Mode (https://orca.dev/docs/browser/design-mode), which sends the
  picked element, a cropped screenshot and its source file and line to the agent. Source session: Claude Code
  54f5371c-c3cb-4a34-bee8-bf218fc06e72 in ~/Documents/ai.
- **Answer a session that needs the user from a phone or another computer** — *needs a feature plan*: the user
  answers a form or a short reply away from the desk. Today the app is local only: the session host and the relay
  talk over a local socket. The first version shows the sessions that need the user, opens a forms round, primer or
  confirm on a narrow screen, sends the answers, and sends a short chat message. Forms already carry structured
  answers, so the page needs no chat transcript to answer them. Open: the transport (a web client the session host
  serves over a private network such as Tailscale, or a relay service); pairing and auth (Orca pairs a phone by a
  one-time code or QR code that expires in ten minutes); a push alert when a row turns Needs you (any push service
  or app is third-party code, so the user approves it per package). Reference: Orca's `orca serve` remote server
  and its mobile app (https://orca.dev/docs/ways-to-run, https://orca.dev/docs/mobile). Source session: Claude Code
  54f5371c-c3cb-4a34-bee8-bf218fc06e72 in ~/Documents/ai.
- **Several shells in a session's terminal drawer** — *needs a feature plan*: the drawer holds one shell per session
  (`docs/features/terminal/design.md`), so a long watch command blocks the short commands the drawer is for. Add
  tabs or side-by-side splits of shells inside the drawer, each kept in the session host's terminal table like the
  first. The terminal design rejected a terminal session tab (the terminal pops up over the work) and one panel for
  the whole window (it swaps shells as focus moves), so the shells stay inside each session's drawer. Open: tabs or
  splits, their keys (`docs/keymap.md`), and which shell `terminal.type` types into. Reference: Orca's terminal
  splits (https://orca.dev/docs/model/tabs-panes-splits). Source session: Claude Code
  54f5371c-c3cb-4a34-bee8-bf218fc06e72 in ~/Documents/ai.
- **Mocks of session side bar touches from Orca** — *agent-ready*: draw mocks so the user can pick which of these
  touches to build; build none of them in this item. For each touch, draw the Sessions side bar as it is now and with
  the touch, through `auri:visuals`, from the default sessions layout (`src/plugins/sessions/layouts/default/`) and
  `DESIGN.md` tokens, and send them in one forms round with a build-or-skip question per touch. The touches:
  a row whose session has new output the user has not seen draws its title in bold, in place of a badge; and a filter menu in the side bar head
  that hides idle, scheduled or headless sessions. A session that started others is covered by managers
  (`docs/features/managers/design.md`), which replaces the "N children" chip. Add any other side bar touch Orca's worktree sidebar shows
  (https://orca.dev/docs/model/worktrees) that Auri lacks. Each touch the user picks becomes its own follow-up.
  Source session: Claude Code 54f5371c-c3cb-4a34-bee8-bf218fc06e72 in ~/Documents/ai.
- **Headless sessions run in a throwaway tree** — *needs a feature plan*: a session the user marks headless runs
  with nobody watching, and today it only differs in that forms auto-answer and risky app commands are refused
  (`agent-commands/design.md` § Risky commands). Give it a launch option that runs it in a throwaway git worktree, or
  later a container, so a wrong command cannot touch the user's trees; the session's commits come back as a branch
  the user merges. Work-inbox workers and scheduled runs take the same option. Open: worktree or container first;
  how a Unity project's run takes a pool clone instead of a worktree (`unity-pool`); whether turning headless on
  mid-session moves a running session (likely not: the option applies at launch); and what the row shows while the
  branch waits to be merged. Reference: Sculptor's container per agent (https://imbue.com/sculptor/). Source
  session: Claude Code 54f5371c-c3cb-4a34-bee8-bf218fc06e72 in ~/Documents/ai.
- **A mission-control floor in the Agent Tower** — *needs a feature plan*: one view of every live session at once,
  built so the gamified tower (`agent-tower/design.md`) draws the same data. Each session is a tile with its status
  (Needs you, Working, Done), its workflow step and checklist progress, its last activity line, its context fill and
  its running subagents from the agents roster. Enter on a tile jumps to the session. A second layout of the same
  tiles groups them into the Board's columns by workflow step, so the Board's flow and the sessions show in one
  place (`work-inbox/design.md`); a card's own column already follows workflow status. Draw it from the agent event
  stream and the existing slots, so the tower later replaces the tile drawing and keeps the data. Open: whether the
  plain view is a mode, a session tab or the tower's zoomed-out view, and whether the tower's floors map to workflow
  steps there. References: Antigravity's Agent Manager, 49 Agents and Maestri canvases. Source session: Claude Code
  54f5371c-c3cb-4a34-bee8-bf218fc06e72 in ~/Documents/ai.
- **Session switcher on a leader key** — *needs a feature plan*: a leader key lists every session, as Neovim's buffer
  picker does, and one more key jumps to the session. Each row shows the session's title, project and status, with
  Needs you rows first; a typed filter narrows the list with the `FuzzyMatcher` page service, and a single label key
  per row (as a jump plugin labels targets) jumps without moving the cursor. `docs/keymap.md` reserves `j` for jump
  to session N, so `<Leader>j` is the likely key. This is a session switcher only, apart from the command palette
  item. Source session: Claude Code 54f5371c-c3cb-4a34-bee8-bf218fc06e72 in ~/Documents/ai.
- **Model comparison runs for the software factories** — *needs a feature plan*: one prompt sent to several
  headless sessions, each on another model or effort, each in its own throwaway tree, with their results side by
  side: the diff, the cost, the time, and a judge's verdict. It serves the factories' model and doc trials
  (`~/wigley-agents/factories/`, `doc-trial`), where a stage is re-tested at each model release, rather than everyday
  work. Builds on the throwaway tree for headless sessions and `start_session`. Open: whether `doc-trial` drives
  it, or the app runs it and `doc-trial` reads the results; and the judge, by rubric or by the user. Source session:
  Claude Code 54f5371c-c3cb-4a34-bee8-bf218fc06e72 in ~/Documents/ai.
- **Computer use for agent sessions** — *needs a feature plan*: let an agent drive a macOS app window by its
  accessibility tree and screenshots (list apps, read an app's state, click, type, press a key, scroll, drag), for
  apps no CLI reaches: the Unity editor's own windows, Rider, a simulator, and Auri itself outside a drive run. Orca
  ships this as `orca computer` (https://orca.dev/docs/cli/computer-use), which needs the Accessibility and Screen
  Recording permissions and runs in the background on macOS. Open: whether the app hosts it or a harness's own
  computer-use tool is used (check the harness docs first); how the user sees what the agent does, such as the Live
  section showing the driven window; and the guard, since a click can reach any app. Any third-party library for it
  needs the user's approval per package. Source session: Claude Code 54f5371c-c3cb-4a34-bee8-bf218fc06e72 in
  ~/Documents/ai.
- **Labels' unbound screen says it twice** — *agent-ready*: with no plugin binding Labels, the mode shows its layout's
  empty line (`No plugin binds Labels: add a "labels" section to a plugin's auri.json.`,
  `src/plugins/labels/layouts/default/layout.js:7`) and below it the contributions problem line (`No installed plugin
  binds Labels.`, `src/plugins/contributions/contract.ts:126`). Show one: the layout's line, which says what to do,
  with the problem line left out while unbound. Seen in the grader-labels live check.
- **A check run's root ignores a `cd` carried across Bash calls** — *agent-ready*: the root of a check run comes from
  the line's own `cd`, else the session's folder. Claude Code keeps a `cd` between Bash calls, so a bare `npm test`
  after an earlier `cd /other` is booked to the session's clone (`src/plugins/checks/main/check-runs.ts`). Read the
  call's real working folder when the tool entry carries one. Source: `docs/features/worker-stop-gates/design.md`
  § Check runs.
- **A submodule's uncommitted edits do not change the clone's content id** — *agent-ready*: `worktreeContentId`
  (`src/contracts/git.ts`) writes the parent clone's tree, which holds a submodule only as its checked-out commit, so
  an edit inside `_NewGamesCommon` leaves a check run fresh and shows in no diff. Fold each submodule's own content id
  into the parent's. Source: `docs/features/worker-stop-gates/design.md` § Worker facts.
- **Check entries for other repos' `auri.json`** — *needs a look call*: a `checks` section binds a gate to one repo's
  commands. Add entries for new-games-prototypes (its Unity tests) and for the ai repo's Python tests beyond the wigley plugin, once the
  commands and the paths that need each are chosen. Source: `docs/features/worker-stop-gates/design.md` § Check runs.
- **A skip marker inside a string flags a skipped test** — *agent-ready*: the skipped-test read matches a
  `skipMarkers` entry as plain text on each added line, so test data holding the marker text
  (`skipMarkers: ['it.skip(']` in `checks-reader.test.ts:31` and `session-facts.test.ts:512`) shows as `Skipped
  tests:` and flags every event of this repo's checks work while it lasts. Skip a marker inside a string literal, or
  match it only at a call's start. Seen in the worker-stop-gates live check. Source:
  `docs/features/worker-stop-gates/design.md` § Worker facts.
- **The Managers section shows no "plan approval" on a held worker** — *needs a decision*: a manager's workers sit in
  the Managers section, whose worker line (`src/plugins/managers/page/worker-line.ts`) draws time, tokens, model and
  effort, and an activity only as an emphasised tag. A worker held for its manager's plan review so shows only a
  hollow dot there, while the plain session list reads "plan approval". To decide with the rest of the Managers
  section's look: whether the worker line shows the plain activity word. Source: the plan-ready-hold live check (user:
  design it later with the section's look).
- **The drive's managers seed attaches no workers** — *agent-ready*: `managers.seed` refuses with "managers seed boss
  has no domain yet" since a manager needs a domain charter to attach workers. Have the seed write a stand-in
  `domain.json` (`manager_session` the seed manager) under the run home's `wigley-agents/domains/` and point
  `DECISION_DOMAINS_ROOT` at it, as the plan-ready-hold live check did by hand. Source: the plan-ready-hold live check.

- **Forms refuse a record id in what the user reads** — *needs a feature plan*: the app draws no research or
  decision id itself any more (a settle's notice shows its plain `reason`, the Memory Review card hides `record`), but
  an agent can still write one into a question, finding or notice. `ask_round` could send back a form whose visible
  fields hold an id; what counts as an id needs the user's word, since file names such as `R2.png` would match.
- **A worker's agent guard skips the app round trip** — *agent-ready*: every app session's Read, Grep, Glob, WebSearch,
  WebFetch and lookup-Bash call asks `managers.agentGuard`, though only a real manager's main agent is counted. A
  manager flag in the session env (set at process start) would let `agent-plugin/scripts/agent-guard/hook.py` ask only
  for a manager.
- **The lookup count reaches more Bash forms** — *agent-ready*: `isCountedLookup` in
  `src/plugins/managers/main/agent-guard.ts` misses `command grep`, `xargs grep` and `sudo cat`; count them, with rows
  in its table test.
- **`decision search --own` for a child domain** — *agent-ready*: the form hand-off's Decisions block searches each of
  the manager's domains, and a child domain's search returns the records its ancestors pass down, so a record can show
  twice. An `--own` flag on `decision search` (ai repo, `tools/decision`) would let `decision-section.ts` search only a
  domain's own records below the root.
- **A late hand-off section keeps what it computed** — *needs a feature plan*: a section past its 5 s deadline
  (`SECTION_DEADLINE_MS`, `src/plugins/forms/main/review.ts`) drops every line, even ones already found; keeping the
  partial lines needs a section contract that streams lines.
- **Decision search words leave out form scaffolding** — *agent-ready*: `decision-section.ts` searches the first 40
  words of an item's text, which carry choice labels and field scaffolding; build the words from the question's title
  and context only.
- **A cut hand-off section names its command** — *agent-ready*: a section cut to fit closes on `- <n> more lines not
  shown`; naming the command that prints them in full (`decision show <domain>`) lets the manager reach them.
- **Non-look images cut before a hand-off falls back to the saved round** — *needs a feature plan*: over the
  4,000-code-point cap, `cutToFit` in `src/plugins/forms/main/review.ts` cuts section lines, then names the saved round in
  place of the items, and only then drops image lines of non-look items; a round whose overflow is image paths loses
  its inline items first. Which to keep first is the user's call.

## Code cleanup

Duplication and drift with no user-visible defect.

- **Forms' question card draws through the shared question card** — *needs a feature plan*: the labels-view plan
  added a read-only `questionCard` to BaseKit (`src/shared/page/ui/question-card.ts`), matching forms' card by look
  (number ring, Recommended tag, notice badge tones), while forms' interactive card
  (`src/plugins/forms/page/kinds/question/question-card.ts`) keeps its own builder. Open: whether the interactive
  card builds on the shared one, so the look has one owner.
- **One owner-title helper in sessions main** — *agent-ready*: forms, primer and the audio picker each write the
  owner-title rule `editableTitle(titles) || label || id` for the `Form from <owner>` label (forms' `ownerTitle` in
  `src/plugins/forms/main/review.ts` is one copy). A `SessionsMainExports.title(id)` helper would hold it once.
  Other copies: `ownerTitle` in `src/plugins/primer/main/start.ts` and `src/plugins/audio-picker/main/start.ts`,
  managers' `src/plugins/managers/main/start.ts` and `src/plugins/managers/page/start.ts`, and system-stats,
  unity-pool and session-stash (grep `editableTitle(`). Managers keeps a closed row's last title in its own map
  because `SessionsMainExports.titles()` returns null once the row is gone; a helper that keeps it would let that map
  go.
- **A managers state module out of the managers main part** — *agent-ready*: `start()` in
  `src/plugins/managers/main/start.ts` is one long closure over the real, demo and published states, the change chain,
  the route, link notes, the rules tool, the exemptions, controls, stop events and the demo. Eight tasks edited it, and
  its chain is testable only through the whole-part harness. Extract the state (`load`, `queued`, `commit`, `applied`,
  `publish`, prune, `titleOf`) into `main/managers-model.ts`, and let `start.ts` compose collaborators over it. It grew
  about 330 lines in the managers-gaps plan, so also lift the bases (`wantedBases`, `setBases` and the `sessions.activity`
  read behind the Waiting on you stage) into `main/manager-bases.ts`.
- **Chat write-shaping as a pure module** — *agent-ready*: `writtenMessageOf`, `prefixMailIdsOf`
  and `tellPrefixes` in `src/plugins/chat/main/chat-sessions.ts` shape what a write carries and read no session state.
  A pure module with a table test would hold them, and shrink the 6,200-line file.
- **Windows candidates for the `intake` program** — *agent-ready*: `INTAKE_CANDIDATES` in `src/shared/platform.ts`
  lists the same two names on every OS and no `.exe` or `.cmd` candidate. Check that Windows finds an installed
  `intake` through the PATH × PATHEXT lookup (unchecked), else a manager's Initiatives show none there; add candidates
  as the other Windows programs' lists do.
- **Claude adapter idle compaction against owed send prefixes** — *needs a feature plan*: unchecked theory. An idle
  harness compaction opens no turn, so a send prefix owed to the row may be asked for and written in a different order
  than the compaction's end releases the held rows. Measure the order under the app's flags
  (`docs/features/agent-chat/claude-stream.md` § Idle compaction) before changing it.
- **Work-inbox and factory on the shared clock text** — *agent-ready*: `MONTHS` and the clock helpers in
  `src/plugins/work-inbox/page/inbox-state.ts` and `src/plugins/factory/page/factory-model.ts` copy
  `src/shared/clock-text.ts` (`clockTime`, `monthDayText`), which managers now uses.
- **Export the initiatives watch's run helper** — *agent-ready*: task 12 of the managers-gaps plan says the parse and
  run helpers of `src/plugins/managers/main/initiatives-watch.ts` stay exported for the Checklist Fix plan's `session`
  ledgers, but the `run` over `intake` is a closure inside `createInitiativesWatch`. The Checklist Fix plan exports it
  when it needs it.
- **Page pull-back routes match main's refusals** — *agent-ready*: a sent row still pulls back by click and Enter on
  the page though main refuses it with a log (`already sent`). Every route already goes through `pullBackQueued`, whose
  gate `canPullBack` (`chat-state.ts`) tests only a row carrying mail (`message.mail`). `<Leader>cp` already skips sent rows. Refusing
  sent rows takes `canPullBack` also testing `sentEntryId`, which also moves `pullsBack` and `is-kept` for sent rows.
- **Managers layout font nudges** — *agent-ready*: `layout.css` in `src/plugins/managers/layouts/default/` keeps
  `± 1px` size and spacing nudges; re-find their lines. Check each against the signed-off look in `docs/features/managers/mock.md`.
- **One token-count formatter for layouts** — *agent-ready*: `tokenCount` in
  `src/plugins/managers/page/worker-line.ts` copies the agent box layout's formatter
  (`src/plugins/agent-strip/layouts/default/layout.js`). A `kit.tokenCount(tokens)` beside `BaseKit.duration` in
  `src/shared/page/layout-host/kit.d.ts` would serve both; it adds to the shared kit contract.
- **One hidden rule for `.ui-scrim`** — *agent-ready*: `.ui-scrim` sets `display: grid`, which beats the `[hidden]`
  attribute, so `visual.css`, `chat.css` and explain's `preview.css` each add their own `[hidden] { display: none }`
  override. One rule in `dialog.css` beside `.ui-scrim` would serve all three.
- **The explain preview's keys anchored in its scope** — *agent-ready*: the explain preview's kit does not anchor its
  keys in the `explain.preview` scope the way visual's overlay kit does; anchor them so the preview's layout keys stay
  inside the preview.
- **One clamped cursor move for every list view** — *agent-ready*: `movedKey`
  (`src/plugins/builds/page/builds-view-model.ts`) is the eighth copy of the same rule — find the cursor's key, step
  by the delta, clamp to both ends, fall back to the first row when the key is gone. Move it to one shared page helper
  and point each copy at it (grep the page view models and states for the clamped `findIndex` step).
- **Saved outcomes from one list** — *agent-ready*: `isSavedOutcome` (`src/shared/agent-forms/form-store.ts`)
  hard-codes `'open' | 'submitted' | 'cancelled'` beside the `SavedOutcome` type; derive both from one
  `SAVED_OUTCOMES` const.
- **"Answered" or "responded" on the forms page** — *needs a feature plan*: the forms page counts a notes-only item as
  `answered` (`isResponded`, `src/plugins/forms/item-response.ts`), while the payload's `answered` is pick-only
  (`isAnswered`). User-visible text still says "answered": the progress line "N of M answered" (`view-model.ts`), the
  card-parts labels 'Answered' and 'Not answered' (`src/plugins/forms/page/kinds/card-parts.ts`), and the
  `p.round-progress` comment in `src/plugins/forms/layouts/layout.d.ts`. Decide whether the page says "responded"
  there.
- **Legacy `question` tolerance in the question format** — *agent-ready*, after 2027-02-06: the form store prunes saved
  rounds after 90 days (`RETENTION_SECONDS` in `src/shared/agent-forms/form-store.ts`), so by that date none saved before
  the `question` to `summary` rename remains. Remove `LEGACY_SUMMARY_FIELD` in
  `src/plugins/forms/main/kinds/question/question-format.ts`, its filter in the missing-field check, the error for both
  fields present, and the two legacy rows in `question-format.test.ts`.
- **The LaunchAgent login adapter has no caller** — *needs a feature plan*:
  `src/main/login-start/launch-agent-login-start.ts` is built and tested, but `main.ts` picks only the agentService
  adapter. Either wire it as a runtime fallback when agentService reports not-found or a failure (the scheduled-tasks
  design's § Login start's intent), or delete it. Source: the scheduled-tasks review, lane p2 finding 1.
- **Scheduling's main part holds its queue rules in one closure** — *needs a feature plan*:
  `src/plugins/scheduling/main/start.ts` holds queue building, adoption outcomes and run-row marks together, and they
  are testable only through the whole part with six fakes. The proposal is to carve `main/run-queue.ts` with `prepare`
  passed in, tested by table. Source: the scheduled-tasks review, lane p3 finding 4.
- **Scheduling offers the first harness's controls, not the task profile's harness's** — *needs a feature plan*:
  chat runs several harnesses since Lane H, but `controlsHarness` in `src/plugins/scheduling/main/start.ts` hands the
  Schedules editor and the task tools the first registered harness's `startControls` and `capControls`, whatever
  harness declares the task's profile. With Claude Code the only real harness the two agree, and a run still rejects a
  control its own harness lacks (chat's `prepareLaunch`). A second harness needs the editor and tools to read the
  controls of the profile's harness (chat's `harnessOfProfile` in `src/plugins/chat/main/lookups.ts`). Source: the
  merge of main into `scheduled-tasks-plan`.
- **One `isStringOrNull` in `src/shared/json.ts`** — *agent-ready*: three copies exist —
  `src/plugins/notes/draft.ts:33` (type guard),
  `src/plugins/workflow/plan/` (the former `workflow-large/contract.ts:197`; re-check the line) and `src/plugins/workflow/main/flow-store.ts:278` (both `boolean`).
  Move the type guard into `src/shared/json.ts` beside `isJsonObject` and point every copy at it. Source session:
  Claude Code ae5bbb7a-62aa-4437-8d30-93cd8c0132e0 in ai.
- **Shared detail-pane module for Board and Inbox** — *needs a feature plan*: the Board and Inbox views carry about 130
  near-identical lines: the split's `PANE_SPLIT`, `drawDetail` with `keepFocusedBox` and `isBoxDropped` and the
  scrollTop reset, `togglePane` and `scrollPane`, the box slot and the end-cell CSS. The scroller fix already had to
  land twice. The board-detail-pane plan settled that the two views share no page code, so the boundary question goes to
  the user: whether the pane code is shared at all. Proposal: `src/shared/page/detail-pane.ts`. Source session: Claude
  Code 8fcdd4ae-9a57-46be-b14f-8983301cd442 in /Users/jonathonwigley/Documents/ai.
- **One per-session state helper for look-checks and recall** — *agent-ready*: about 20 lines of per-session state
  handling are copied between `agent-plugin/scripts/look-checks/looks.py` and `agent-plugin/scripts/recall/hook.py`.
  Move them into one shared helper both hooks import. With the move, key look-checks' once-per-heading state on the
  heading plus the failing image paths, so that a new failing render under the same heading is checked again. Source: the
  visual-validation step 1 review, Q6.
- **Retro drops its read of the chatroom-era frame and wake** — *agent-ready*: the messaging rebuild (plan task 14)
  kept `LEGACY_FRAME` and `LEGACY_WAKE` in the `ai` repo's `wigley-ai-marketplace/plugins/wigley/scripts/retro/transcript.py`,
  so a transcript written before the mailbox's install reads its peer and chatroom words as `legacy` mail, never as the
  user's. Once no transcript older than that install is digested (`ledger.STALE_DAYS` after the install), remove both
  patterns, their `legacy` branch in `mail_prompt` and their rows in `tests/test_transcript.py` and `test_digest.py`.
  Source: the messaging-rebuild plan's seam check.
- **Chat's mail waiters get a module of their own** — *needs a feature plan*: the calls waiting to hear whether a
  process took a message in (`sendForReview`, `sendIntoTurn`, send prefixes) settle by rules spread over
  `forgetWritten`, `letGoOfProcess`, `takeIn` and the replay path in `src/plugins/chat/main/chat-sessions.ts`, each
  carrying a long comment to explain them. Move waiter settling into one module with its own table tests, so one place
  owns when each waiter settles. Source: the messaging rebuild re-review (manager's pick: follow-up).
- **A `heldReviewerOf` helper shared by managers' stop reports and review reminder** — *needs a decision*: both
  (`src/plugins/managers/main/stop-reports.ts`, `review-reminder.ts`) read a flow's reviewer when it is held for a
  manager. A shared helper crosses the workflow and managers boundary, so where it lives is a boundary call. Source:
  the plan-ready-hold review.
- **`SampleWorkflowId` moves into `workflow/contract.ts`** — *agent-ready*: `addSample` in
  `src/plugins/workflow/contract.ts` types its id as a literal union. Move `SampleWorkflowId` into `contract.ts`, so
  `declared/`, `page/` and `main/` import it from there; the layer rules forbid `contract.ts` importing `declared/`.
  Source: the plan-ready-hold review.
- **The ask_round decorators fold into one rule list** — *needs a feature plan*: `research-required.ts`,
  `ask-round-rules.ts` and the layout check wrap the agents' forms service as three decorators in `start.ts`. Open:
  one `AskRoundRule` list with an owner context, so each new rule is one entry rather than another wrapper.
- **One form-order helper** — *agent-ready*: `itemsMissingResearch` (`research-required.ts`) and `itemsLackingResearch`
  (`review-tools.ts`) each reverse kind registration order by hand to list items as the form does (questions first).
  One helper beside the kinds registry owns that order.
- **Agent hooks share `decide` and `is_gated` through hook_client** — *agent-ready*: `agent-plugin/scripts/agent-guard`,
  `approval-stop` and their siblings each carry a copy of the same request and gating helpers; move them into the
  shared hook client.
- **`approval-stop` keeps its own Stop hook runner** — *agent-ready*: `route-gate`, `stale-list-gate`, `stop-gate`,
  `hold-reminder` and `completion-check` run through `run_stop_hook` in `agent-plugin/scripts/relay/hook_client.py`
  (which takes a request builder and a `once` flag), while `agent-plugin/scripts/approval-stop/hook.py` keeps a copy of
  the same runner for its `stop` mode beside its `denied` mode. Move its `stop` mode onto `run_stop_hook`.
- **The retro fold reads a ledger item's text, not `intake show --json`** — *agent-ready*: the managers retro fold
  should read the intake item through `intake show --json` (as a ledger item such as managers #61 is read), so it takes
  the item's fields as data and not by parsing its printed text.
- **`chat.turnStarted` could say an app compaction started** — *agent-ready*: `RunStarts`
  (`src/plugins/managers/main/run-starts.ts:31`, `isOnlyAppCompaction`) infers that a running crossing was an app
  compaction from the events around it. `chat.turnStarted` could carry an app-compaction flag, so the fact has one
  source and `RunStarts` stops inferring it.
- **Design cleanups from the enforced-board review** — *agent-ready*: small items, each one change:
  - `NeedsYouReason` has two homes; give it one and import it where the other copy sits.
  - Open folds leak: a fold opened for a row is not closed when the row goes.
  - The managers store could be a keyed `ManagersStore` rather than loose maps beside each other.
  - `TurnWork`'s resumed tracker belongs with the turn's other tracking, not beside it.
  - `firstReceiptsMail` and the held receipt, and a shared ledger refresh, repeat the same read-and-refresh steps in
    two places; share one.
  - The Stop hook's `last_assistant_message` is read with no type check; check it before use.
- **Factory candidate's `status` and `commit` carry nothing the tab reads** — *needs a feature plan*:
  `FactoryCandidate.status` and `commit` (`src/plugins/factory/contract.ts`) only fed the auto-tier list, which is
  gone. Dropping them changes the report contract `report.py` in the `ai` repo writes, so both repos change together.
- **Forms rail item aliases** — *agent-ready*: `RailItem` and `AnswerableItem` in the forms page name one type since
  the rail lost its non-answerable stop; collapse them into one name.

## Latent defects and tests

Defects with no path to the user today, checks waiting on a live window, and test cleanup. Test cleanup goes last
because the earlier items rewrite many of these tests anyway.

- **A result pushed before the first board read can hold the install card through an outage** — *agent-ready*: the
  result cards (`src/plugins/managers/main/result-cards.ts`) skip waiting on a close only when `isLedgerHeld` says its
  ledger is unread or unreadable, and before the first read no ledger state is known, so they wait on that close's
  first try. When that first read then shows the ledger unreadable, the install card waits for the whole outage. Take
  the batch cut-off from the sync (the first read after the result) rather than one look at the ledger. Source: the
  card-outcome-ledger-read re-review.
- **A queued typed message loses its typed flag across an app restart** — *agent-ready*: a message typed while a turn
  runs is queued with a typed flag, but the flag is not saved with the queue, so after an app restart the message sends
  as not typed (chat, `src/plugins/chat/main/chat-sessions.ts`). Save the flag with the queued message.
- **`recordTyped` runs when chat accepts a message, so a queued-then-pulled one stays recorded** — *agent-ready*:
  `recordTyped` (`src/plugins/chat/main/chat-sessions.ts:448`) records the text at accept. A message the user queues and
  then pulls back before it sends stays in the typed list. Record at send, or drop the entry on a pull.
- **The answer-wait text is emptied while a worker's form is with the user** — *agent-ready*: the line that says what a
  manager waits for goes blank when a worker's form sits with the user, so the card says nothing about the wait. Keep the
  text through that state.
- **A replayed `fileWritten` event reads `inWorkFolder` false** — *agent-ready*: the workflow part judges `inWorkFolder`
  (`src/plugins/workflow/main/start.ts:812`) before the worktree roots and the pool provider have loaded, so a replayed
  write is judged outside the work folder (chat's replay, `chat-sessions.ts`). Judge after the roots load, or re-judge
  the replayed event.
- **An install card made before the board change keeps its old "Install: …" title** — *agent-ready*: cards created
  before the enforced-board run carry the old title; nothing rewrites them. Retitle them at the next board write, or
  leave them to age out (the user's call if it shows in use).
- **The stop gate's mail bound moves past an earlier result after a restart** — *needs a decision*: with the run start
  unknown, the gate (`sentToManager`, `src/plugins/managers/main/stop-gate.ts:440`) counts the worker's mail from the
  manager's last message to it. A manager note sent into the running turn after a restart moves that bound past an
  earlier result, so the gate misses it. Decide a bound that survives a restart, for example the turn's start recorded
  in the managers file.
- **Sleep and wake refresh may be more reliable from Electron's `powerMonitor`** — *needs a decision*: the managers page
  refreshes on `visibilitychange` (`src/plugins/managers/page/start.ts:668`) after a sleep. Unchecked theory: sending
  Electron's `powerMonitor` `resume` event to the page is more reliable than the page's own event. Check against a
  real sleep before changing it.

- **A list change to an earlier run's task during a run write still leaves the reminder due** — *needs a feature
  plan*: while `intake task run` runs, the workflow watch drops live ledger reads (`run-writer.ts` `writing`), and the
  write's re-read reports `listChanged` only from tasks in the new run (`lastUpdated`). An agent that marks done, notes
  or drops an earlier-run task the switch does not carry, inside that window, is never counted as touching its list, so
  the turn-end reminder fires. Rare (one `intake` call long). A repeat of the task-list-truth review's finding 2: the
  window was patched once already, so it needs a design look — a ledger-wide latest `updated` from `show --json`, or a
  dropped live read tested against the turn start once the write lands. Source: the task-list-truth re-review.

- **A finished form's answers can miss the agent when a queued call ends without them** — *needs a feature plan*: in
  `src/shared/agent-forms/form-service.ts`, a form finished while a call for another form waits sends no wake
  (`endForm`'s `noCallWaits`), counting on that call to hand it back; a queued call that ends on its deadline
  (`queuedDeadlinePayload`) or a host cancel (`requireLiveCaller`) returns without it, so the answers wait for the
  agent's next open or collect. Rare: it needs a call queued while the session could not be woken, alive once it can.
  A repeat: the worker-layer run patched exactly-once delivery three times (a lost wake's hand-back, the replay order,
  the wake a queued call suppresses), so it needs a design look at one delivery rule — wake on every queued-call exit
  that leaves an unreturned finished form, or hand unreturned answers back from the deadline payload. Source: the
  worker-layer cycle-2 re-review.

- **The drive takes a reviewer's send-back of an earlier form as its own form's result** — *needs a look call*: the
  engine returns an unreturned send-back (`outcome: 'rework'`) plainly to any call's form, with no `earlier_heading`
  (`form-service.ts` `isSentBack` → `finishedPayload`), so `drive-actions.ts` `isHandedBack` misses it and the drive's
  open or `answers` stores that rework as its own form's and never opens its form. Only in a drive session whose
  earlier form a reviewer sent back unreturned. Fix needs a way to recognise the drive's own form (its round id or
  heading in the payload). Source: the worker-layer cycle-2 re-review.

- **An agent's `chat.send` run posts another session's box as the user's own message** — *needs a look call*:
  `chat.send` and `chat.sendNow` (`src/plugins/chat/manifest.ts`) are page commands with `targets: true` and no risk
  mark, so any agent can send another session's composer box, a draft the user left or text it put there with
  `chat.pullBackMessage`, and it posts as `byUser`, which that session's auto-mode classifier reads as the user's word.
  The approve-once run kept such sends out of `userTyped`, but the `byUser` mark itself is older. Decide whether an
  agent-run send drops `byUser`, or the two commands become risky. Source: the approve-once review.
- **A page command that runs another command drops the agent caller** — *needs a look call*: the keys plugin's leader
  search (`src/plugins/keys/page/start.ts`, `runLeaderAction`), chosen through `picker.chooseRow`, runs its action with
  no `callerSessionId`, so an agent running `keys.searchLeader` then `picker.chooseRow` makes the action read as the
  user's own key. With a user keymap binding `chat.send` or `chat.sendNow` to a leader key, that send would go into
  chat's `userTyped` and could be forwarded as the user's approval (`managers.forwardChatApproval`). Fix: a relay
  forwards its own run's `callerSessionId`. Source: the approve-once review.
- **A manager's process can start before its first pinned-rules read settles** — *needs a feature plan*: managers
  reads `agent-plugin/rules/*.md` asynchronously at app start and at each tag, and a launch's row instructions take
  whatever `pinned` holds, so a manager started in that window launches without the app's manager rules. Closing it
  needs chat's launch to wait on a contributor's async instructions, a chat contract change.
- **A send right after `/clear` can reach the old process** — *agent-ready*: in `chat-sessions.ts`, a send made
  between `clear` ending the old process and the fresh process starting can be written to the process being ended.
- **A gone manager dropped at load releases its workers silently** — *agent-ready*: managers' `keepRows` drops a
  saved manager whose row is gone, with its links, but emits no `released` and logs only "dropped N links", unlike the
  untag's "manager untagged: …, released N".
- **A clear's late process end can drop its fresh process's pinned records** — *agent-ready*, unchecked theory: in
  managers' `start.ts`, `processesHeard` forgets a row's `linkNotes` and `standingNotes` records when its
  `chat.session` turns from running. If a `/clear`'s fresh process start (which pins) is heard before the old
  process's `running → false`, the late end forgets the new pin: the worker's record is gone, so `checkRules` skips it
  and it stops hearing rules changes, and the manager's told map is gone, so its next check re-sends every block.
  Whether chat can deliver the events in that order is in `chat-sessions.ts`; check that first, then key the forget to
  the process it ends. Source: the instruction-scopes review (lane corr-app-rules #7).
- **A resumed row's role may reach it twice** — *agent-ready*, unchecked theory: `resume`'s `withResumedRole`
  (`chat-sessions.ts`) sets the role on an open row, and managers applies the change later on its queue; if a send
  starts the resting row first, `applyRole` finds it running and owes a role note its start already carried.

- **Auto-retro's queue emptied on a drive restart with kept sessions** — *agent-ready*: in a drive run under the fake
  harness, a `restart` that kept sessions emptied `plugin-data/auto-retro/queue.json` about 3 s into the start, with no
  log line and no launched row, for items in both the old and the new shape; `core.restartPlugin` on the same file
  loaded and launched them. The suspected cause, the fake harness numbering host ids from `fake-session-1` again on each
  start, is gone: the composition root gives the fake a run tag (`fake-session-<tag>-<n>`). Reproduce the restart: if
  the queue still empties, find the path that drops queued items; if not, remove this item. Main-process log lines from before the page connects are lost too, which hid it.
- **A retro row closed by hand during its settle wait logs "closed before done"** — *agent-ready*: closing a retro row
  that already read done, while `auto-retro.settleSeconds` held it, logs `retro <id> closed before done; … not
  analyzed` every time (`isSettling` in `src/plugins/auto-retro/main/start.ts`); the request file is still removed.
  A row that reached done should close as finished.
- **Forms self-test fails the minimum-width fit on a finding card's diff** — *agent-ready*: `npm run selftest --
  --plugin forms` fails one step, `␣zg fits the minimum width: pre.md-diff.ui-finding-card-diff holds 376px in 294px;
  code ends at 455px`, in the gallery group. It fails the same on base 6159400d (auri 1.24.0). Make the finding card's
  diff block wrap or scroll inside the card at the minimum width. On auri 1.43.0 the same step also names
  `pre.ui-tool-row-input holds 190px in 168px`, a tool row's input block.
- **A look verdict that fails to save leaves its send-back uncounted** — *agent-ready*: `send_back_round` counts a
  look's send-backs from `~/.agents/wigley-forms/look-verdicts.jsonl` alone, so when `appendVerdicts` fails the
  rework still goes out and the cap (`MAX_SEND_BACKS = 2`) never sees it. Count from the saved rework rounds too,
  or refuse the send-back when the line is not written.
- **Look-image rules held twice: images.ts and the look-checks hook** — *needs a feature plan*: the app's
  `src/plugins/forms/main/images.ts` and the hook's `agent-plugin/scripts/look-checks/looks.py` each hold the
  image-path patterns, and nothing checks they agree. Their reference rules differ too: the hook takes an html
  mock as a `design` question's reference, while the app requires an image. Settle one rule and one source, or add a
  drift test that spans both.
- **Forms self-test's cancelled preview fails after a mid-run page reload** — *agent-ready*: the forms self-test's
  cancelled-preview step assumes main's forms state is fresh on each page load, so it fails only when an earlier step
  reloaded the page (seen in the managers-gaps final verification). Have the step set up its own state, or reset it.
  Code: `src/plugins/forms/main/selftest-script.ts`.
- **No drive route stops one session's process** — *agent-ready*: the drive can stop every process (`Space b X`) or
  have the fake end its own (`fake: end`), but not stop one session as the user would, so a check like "a stopped
  manager holds no form" needs the stop-all. Add a drive action for one session's stop.

- **Nested card rows draw their edge past the rounded corners** — *needs a look call*: `.session-row--nested {
  overflow: visible }` (`src/plugins/sessions/layouts/default/layout.css`) lifts the card's clip so the rail can draw,
  and a nested card row (a section with no `nestedLine`) with an emphasis edge then draws the square `::before` past
  its rounded start corners. No section nests card rows today.
- **`npm run drive -- quit --run <name>` leaves the run's session host alive** — *agent-ready*: `quit` and the
  documented start-then-quit both refused with "session host still runs" until the `session-host.js` process under
  `.drive/<run>` was sent SIGTERM by hand. Seen in the factory-tab plan's final drive run. Have `quit` stop the run's
  own session host. Code: the drive tool (`.agents/skills/drive/SKILL.md` names its script). Source session: Claude
  Code 07006900-6fe0-4781-aa13-c0a21c0846a4 in wigley-ai-gui.
- **Explain walk: a self-step label and a hold label on one lane overlap** — *agent-ready*: when a self step and a
  hold opened at the same step fall on one lane, the self-step label (at the step's `y`, right of its loop) and a
  depth-0 hold label (at `y + 8`) draw over each other (`layouts/default/layout.js` walk drawing, `geometry/lanes.ts`
  `placeHoldLabels`). Geometry should place one clear of the other.
- **A restored retro row's history readability needs one design** — *needs a feature plan*: whether a chat row
  restored at app start can read its session's history has been patched four times in the factory-loop run (D14, O7,
  6c19cc55, then 8fe6b7f7 and 75ed3c06), each fix in `loadHistoryWhenReadable` and its wakes in
  `src/plugins/chat/main/chat-sessions.ts`. Today a refused session-host list waits (`pending`), woken by the host
  client's `onConnected` and a 5s retry (`HOST_LIST_RETRY_MS`), and only a process running in another app version
  resolves `unreadable`. That last row never becomes readable once that process ends, so auto-retro leaves it open.
  Plan one model of readability (polling older hosts, auto-retro asking again, or the host announcing an ended
  process) in place of more wakes. Source: the factory-loop plan's review, fix cycle 2 (F2, a repeat).

- **The build offer card clips in a short window** — *agent-ready*: at a 900x700 window the Builds offer card (a chat
  composer part, `builds.offer` in `src/plugins/builds/page/session-parts.ts`) is clipped inside the scrolling area
  above the composer and its Dismiss button is partly hidden. Seen in the builds plan's live-fix drive run; screenshots
  were in that run's `lf2-*.png`. Find which composer-part container clips it before changing the card.
- **A TeamCity log save holds the whole log in memory** — *agent-ready*: `saveLog` in
  `src/plugins/builds-teamcity/main/teamcity-backend.ts` reads the whole `downloadBuildLog.html` output from the
  `teamcity` CLI into one string, then writes it with `services.files.write`. A long build's whole log sits in main's memory
  before it reaches disk. Stream the CLI's stdout to the file instead, which needs a streaming run on the
  `ProcessRunner` contract and a streaming write on the files contract. Source: the builds redesign review,
  recommendation R2.

- **`npm run selftest` fails 4 scheduling key steps on `main`** — *agent-ready*: 4 `[keys] unplaced` scheduling binds
  (`a` `scheduling.newTask` in `scheduling.list`; `i`, `<Tab>`, `<S-Tab>` in `scheduling.editor`,
  `src/plugins/keymap.ts` ~1205–1250), which the scheduling layout gives no anchor. Fix: anchor or re-scope the
  scheduling binds. Found by the terminal plan's live session, run on `main` to compare.

- **The hosted busy rule lacks the adapter's interrupt rescues** — *needs a feature plan*: the host's busy reading
  (`src/session-host/process-table.ts`, `CLAUDE_IDLE_RULE` in `src/plugins/claude-code/main/claude-launch.ts`) now has
  turn-tracker's no-lifecycle fallback. It still lacks the close of every open message on an interrupt reply when no
  turn is open, and the 5 s interrupt abandon (`claude-stream.md` § Interrupt; `turn-tracker.ts`). Source: the
  scheduled-tasks review, lane c1 finding 2 and lane p1 finding 3.
- **A drain can still cut a late report turn** — *needs a feature plan*: the drain grace (`DRAIN_REPORT_GRACE_MS`,
  10 s, re-armed by each main stdout line) counts from Claude's last line before the first token. A first token later
  than 10 s still closes stdin before the turn reads busy. Whether Claude finishes a turn it has begun after stdin
  closes is unchecked. Source: the review's round-3 report, finding 1 (`process-table.ts`).
- **A run in a draining older host loses its real exit** — *needs a feature plan*: after a protocol bump, an imported
  run still running in the older host gets the host-death exit. Its history reads finished while its turn runs, and a
  message on its resting row resumes beside the running process. Tracking the older host by pid was tried and stepped
  back, because forgotten runs came back through the kept runs file (the in-memory `importedIds`). A fix needs the
  forgotten ids persisted, or `forgetRuns` sent to the older host. Source: review lane c1 finding 5, lane r2-c1
  finding 1; `session-host/design.md` § Older hosts.
- **A listed run can be marked finished while its first turn runs** — *needs a feature plan*: in the adoption of
  `src/plugins/scheduling/main/start.ts`, a run handled as `listed` on an attached row that reads idle counts as
  finished at adoption. Chat opens an adopted row idle (`busy: false`, `chat-sessions.ts` around :723, :1742, :1762)
  until a replayed activity event (:1546). A run fired during a re-plan's read can therefore get its done mark early.
  It is unchecked whether Claude's replay of a near-empty pipe log emits `working`. Source: the fix-X2 worker report.
- **A run on an unheld row stays running** — *needs a feature plan*: a scheduled run whose row rests unheld (the host
  list rejected, or a process in an older host) stays `running` in history until the row is re-attached and its turn
  ends, the row is removed, or the app restarts. The evidence does not show a clear rule for when such a run counts as
  done, so the fix starts with that choice. Source: review lane r2-c2 finding 2 (`scheduling/main/start.ts`).
- **Offline calls are dropped on a row whose callers are not noted** — *needs a feature plan*: on an unheld row, or a
  row with an unknown profile, adopt reads no history. Each replayed main-agent-only call is skipped, and
  `replayCalls` then deletes the calls file (`src/plugins/sessions/main/offline-calls.ts`). Source: review lane c5a
  finding 8.
- **Pool watch's missed-change read can drop a new pool** — *agent-ready*: in
  `src/plugins/unity-pool/main/pool-watch.ts`, an `onMissed` `readPools` can settle after a newer per-folder read and
  drop the pool that read added. A per-folder read number checked before `drop` would close it. Source: review lane
  c5b finding 3.
- **The Schedules page's pending title-context replay may be dead** — *agent-ready*: in
  `src/plugins/scheduling/page/start.ts`, the `pending.context` replay after `modes.add` never sees a non-null context
  in today's start order, so its test (`page/start.test.ts`, the F17 assertion) cannot fail. Prove it dead and remove
  it, or make the test reach it. Source: the review's round-3 report, finding 4.
- **A confirm prompt's scrim and anchors outlive the part that opened it** — *agent-ready*: `ConfirmPrompt` has no
  `dispose`, and primer discards the Disposable its overlay contribution returns
  (`src/plugins/primer/page/primer-view.ts`, the cancel prompt). When the primer part stops with the prompt open, the scrim and the Keep/Cancel key anchors stay.
  Give `ConfirmPrompt` a `dispose` and have each of its 4 callers (forms among them) dispose it, and the overlay
  contribution, with the part. Pre-existing: found by the Lane L review (#30).
- **Old plugin revisions are deleted on the launch path** — *agent-ready*: in
  `src/main/plugin-catalog/user-folder-source.ts` the `loadAll` sweep deletes the whole code folders of plugins that
  are gone (their revisions included), and `nextRevision` deletes a plugin's earlier revisions before its first copy
  this launch. The catalog start awaits `loadAll` (`src/main/main.ts`). The first launch after this change deletes
  every revision ever made (each a full copy with `node_modules`); later launches delete one launch's worth. Measure the first-launch cost, and if it is noticeable,
  run the deletes after `loadAll` returns.
- **A refused review click returns focus to the assistant pane's frame, not its ask box** — *needs a feature plan*
  (it adds a seam): in `src/plugins/backlog/page/backlog-view.ts` (844-849) a click into the review with no row
  selected, while the assistant holds the keys, calls `pane.element.focus()`. In the real pane that is the
  `scoped-agents-pane` body (`src/plugins/scoped-agents/page/agent-pane.ts`, 108-109 and 409), while the assistant's
  keys act in the ask box editor (`askBox.editor.focus`, 178-179) or the chat mount. A user typing in the ask box who
  clicks the empty review loses the caret. The `AgentPane` contract (`src/plugins/scoped-agents/contract.ts`, 113-129)
  has no member that returns DOM focus to where the pane's keys act; the fix is one (for example running
  `holdKeys(true)`), and the view test's fake should then assert that element. Test gap: the backlog view test's fake
  `pushScope` returns an `onBaseChanged` that never fires (`backlog-view.test.ts`, 353 and 362), so a box-close chain
  through a scope change is not modelled; a fake that fires it on `setScope` would.
- **`channelMayHaveListener` has no connect timeout** — *agent-ready*: in `scripts/drive-runs.mts` the socket connect
  has no timeout, and the check now runs every 250 ms in `waitForHostEnd` and once per idle run on every start. A
  connect that neither connects nor errors (a Windows named pipe is the likelier case) would hang the drive. Give the
  connect a timeout that answers "no listener". Pre-existing.
- **`removeExtraTask` never clamps `reviewRow`** — *agent-ready*: `removeExtraTask` in
  `src/plugins/primer/page/primer-state.ts` leaves `reviewRow` as it was, so the live state can hold a cursor past
  the last review row until the next `openReview` or restore clamps it. First check whether any path shows the review
  without `openReview` (for example a confirm Cancel back to the review); if one does, clamp in `removeExtraTask`.
  Pre-existing.
- **A reload can stop a main part as a `restart` that never restarts** — *needs a feature plan*: `reloadRunning`
  (`src/main/plugins/plugin-switch.ts`) picks each stop's `PartStop` before it knows whether a start follows.
  `removeMain(id, 'restart')` stops the old main part as a `restart` even when the new version has no main part. The
  handler-check fallback stops the new part as a `restart` whenever the last good version has a main part, but
  `restoreLastGood` starts it only while the config store admits that version. A part told `restart` keeps state for
  a successor. Chat keeps its rows until `KEPT_SESSION_MS` expires them. Decide whether the stop kind is settled
  after the start is known, or whether a `restart` with no successor is part of the contract.
- **A repeated `forms.openRound` shows nothing** — a second `forms.openRound` of a default round already submitted in
  that session gets its stored answers back from form-service's `replaysLastSubmitted`
  (`src/shared/agent-forms/form-service.ts`). Nothing shows and nothing logs, so a drive run that opens the same
  round twice in one session sees no popup. A drive run passes a different `round` meanwhile
  (`.agents/skills/drive/SKILL.md`). Decide whether the drive action opens a fresh round on a repeat, or logs the
  replay.
- **`forms.openRound` leaves the pane on the previous session** — `forms.openRound` with no `sessionId` connects a
  `drive-forms-<n>` row through `sessions.mark` without selecting it, so the pane keeps showing the previous session
  (`src/shared/agent-forms/drive-actions.ts`).
- **Primer's self-test needs forms' preview session** — run alone (`npm run selftest -- --plugin primer`), the
  primer's script fails on its 'review and cancel' `alsoExpect`, which waits for
  `[sessions] activated Layout preview` (`src/plugins/primer/main/selftest-script.ts`). That line needs forms' Layout
  preview session, so the script passes only with `--plugin forms,primer` (from eb6f544b8). Either drop the wait, or
  have the script open the session it waits on.
- **The live quit hold has no cap** — *needs a decision*: a main part whose dispose never settles makes the app
  quittable only by force-quit, and the `quit is waiting on …` log goes to stderr only. The plan ruled that a second
  quit holds. Options: a second quit exits in a live run, or a long cap after the log.
- **Chat's `<C-n>` bind stays served under gallery's scope while gallery is off** — harmless, since the scope is
  unreachable. Drop it with the other binds of an off plugin if the served config ever lists scopes by owner.
- **Docs editor-landing issues** — when the docs editor lands: an editor key sequence bound only in other scopes is
  taken from vim in every editor, so a normal-mode Esc in a docs box runs nothing and logs `<Esc> has no bind in
  docs.…` while forms binds `<Esc>`. A row removed while its round stays open rebuilds that round's popup in a
  new frame for the gone session (`addPopup`'s `frameOf`, `src/plugins/sessions/page/session-tabs-view.ts`), and
  nothing drops that frame after the round closes.
- **Editor key replay limits** — editor key replay (a broken key sequence replayed into a box through
  `EditorHost.typeInto`, `src/renderer/page-keys.ts`) has three limits only a custom keymap reaches: focus moving
  mid-replay sends the rest to the old box, a replayed `:` does not open the vim command prompt, and Shift is lost on
  named keys.
- **Withdrawn tools reach live hosts late** — *needs a feature plan*: at a stop, withdrawn tools and shrinking tool lists need
  to reach live hosts before `relay.close`, and the relay's second notice arrives only on the host's next `tools/call`. Open: this states a requirement, not a fix, so decide how withdrawn tools reach a host before `relay.close` (`src/plugins/sessions/main/start.ts:321`, `mcp/mcp-server.ts:59`); re-read after Lane H.
- **A stop drops unsaved text** — notes' popup and a forms draft lose what the user typed when their part stops. A
  switch-off asks `mayStop` first and refuses while their text is unsaved or a round is open, so a restart (drive-only) is the stop that still
  drops it.
- **A pushed scope after its host is disposed** — `PushedScope.pop` throws after host disposal (notes popup, rename
  dialog, settings view), and `keys.setScope` leaves its base behind. Same trigger as the item above.
- **A disposed layout preview still opens** — after `dispose`, the layout preview's `show` can open a preview, because
  it does not check. Make a disposed service refuse, as `track` does for a registration made after the stop.
- **The part harness's fakes drift from their contracts** — *agent-ready*: three review rounds each found a fake that
  dropped a throw its contract states; the fake markdown's fence list still lacks the renderer's built-in `diff`. A
  contract row suite run against both fake and real, as `files-contract.test-support.ts` does, would end the site-by-site
  patching.
- **A viewport-sized wide visual ends one scrollbar tall after it grows** — a visual whose root follows the viewport
  (`min-height: 100vh`) and is wider than the column settles one horizontal scrollbar (15 px) taller than it needs
  once its content grows after load (the known limit in `docs/features/visuals/design.md` and
  `src/main/data-protocol/visual-height.test.ts`). One candidate rule: drop a report when the root grew by more than 0
  and no more than the viewport grew; it needs a check that a content-sized visual growing during a frame resize is
  still reported.
- **Chat remounts an unchanged visual on two updates in one task** — two assistant-entry updates landing in one task
  draw the new markdown twice before the mount's sweep, so a visual whose source did not change can mount again. Seen
  in the Visuals review, not reproduced live.
- **A visual may flash light in a dark theme before its first theme post** — the frame's root stays hidden until the
  page's first theme message, but the iframe's own background before that is unproved; check in a real window with a
  dark theme.
- **Per-run drive build** — each dev drive run could build main and preload into its own `.drive/<run>/build` and
  launch Electron on it directly instead of through `electron-forge start`, so drive runs and the user's `npm start`
  stop sharing `.vite/build` (forge plugin-vite fixes that folder at `<project>/.vite`). The start lock in `scripts/`
  covers drive and self-test starts only. Do this if the user's `npm start` keeps getting hit.
- **Docs addView session wording** — when a plugin first adds a non-session docs view, rename `addView`'s
  session-worded internals (`SESSION_TREE_SPLIT`, `sessionTree`, the `Docs tab shown` log line, the `c` toast) in
  `src/plugins/docs/page/start.ts`.
- **Title bar overlay alias blame** — `titleBarOverlayProblem` blames the file at the end of a colour alias chain
  (`src/main/title-bar-overlay.ts`). Colour tokens accept only hex, `transparent` or an alias today, so it is right; if
  the colour kind widens (`rgb()`, `color-mix()`), a user alias onto a built-in token would be blamed on the built-in
  theme and fail start.
- **Nested settings element checks** — settings.json array elements are checked for the default element's top-level
  keys only (`checkElements`, `src/main/config/user-settings.ts`); a nested object inside an element would pass with
  keys missing. No setting has that shape yet.
- **Restored row with a missing profile never gets its saved usage** — `restoreRecord`
  (`src/plugins/chat/main/chat-sessions.ts`, near line 1337; the `lastUsage` read at 1353) reads `harness.lastUsage`
  only when the profile is found at restore. History recovers once the profile returns (`loadHistory` retries, pinned
  by `loadHistory_ProfileMissing_ReadsOnceItIsBack`); usage does not, so the row draws `0k` until its first live turn.
  Choice: retry the saved-usage read from `loadHistory` when it reads (default: the same retry point as history), or
  on a profiles change. Source session: Claude Code 76f5a6f5-89a8-4d05-a525-af23402d29ad in wigley-ai-gui.
- **Restored saved usage is appended to the agents plugin's session log** — *needs a feature plan*: chat emits a
  restored (and resumed) row's saved usage on the shared `chat.agentEvent` bus, and the agents plugin appends every
  `chat.agentEvent` to `logs/<hostSessionId>.jsonl` (`src/plugins/agents/main/start.ts` near lines 65-68). Each app
  start therefore appends one replayed `usage` line, with an old `at`, per sent restored session. Workflow and the
  roster ignore `usage`. Choice: keep the bus and let the log skip replays (a marker on the event), or send saved
  usage to the usage store on its own route. Source session: Claude Code 76f5a6f5-89a8-4d05-a525-af23402d29ad in
  wigley-ai-gui.
- **One rule for returning a dropped message once** — *needs a feature plan*: `clear` silently loses a message a replay
  left held, since the row has moved to a new process when the harness reports it at close (`chat-sessions.ts` `clear`,
  `claude-code-harness.ts` close). A resume that attaches has no `returnedDrops`, so its replay returns placed messages
  again, and `takeOverSkipped` discards a skipped record's list. A message whose process ended while the app was away is
  still lost, since its attach is null. Mechanism: a per-process saved dedupe list, patched in `675e5b1c` and
  `b66b3f02`; these want one rule, not a third patch. Source session: Claude Code 4c0ab18e-9221-4838-ba7b-ecfa6e43c345
  in wigley-ai-gui.
- **Codex tool timeout cannot fit a wait that restarts** — *needs a feature plan*: a re-sent call gets a fresh deadline
  from the new app, so a round open before a drop costs its time plus up to 75 s plus 240 s, past `tool_timeout_sec`
  330. Stated as a limit in the forms README. To decide: carry the time left through the relay, or accept it, since
  `collect_last_round` recovers the round. Source session: Claude Code 4c0ab18e-9221-4838-ba7b-ecfa6e43c345 in
  wigley-ai-gui.
- **An idle harness compaction cannot be interrupted** — *needs a feature plan*: it opens no turn, so `interrupt()` does
  nothing while the chip shows compacting and `compact()` would queue a second (`src/plugins/claude-code/main/claude-code-harness.ts`).
  It cannot happen until an idle compaction is seen under the app's flags (`docs/features/agent-chat/claude-stream.md`
  § Idle compaction); measure that shape, then treat an unended compaction as busy in both calls. Source session: Claude
  Code c2cde885-2f45-42e7-ad71-cd59618615db in wigley-ai-gui.
- **The session clock counts a machine's sleep** — *needs a feature plan*: spans are wall-clock (`src/shared/active-time.ts`),
  so a lid closed during a turn or background work adds the whole sleep to the row's run time. Fixing it needs a power
  signal in chat main, or a cap on a span's gap.
- **Side swap prompt draws over content** — *needs a decision*: `.session-pane-edge.is-left` and `.is-right` in
  `src/plugins/sessions/page/sessions.css` sit at z-index 2 with no inset, while the up and down prompts reserve one.
  In a split the prompt can cover a side pane row while hints show. The choices are an inset, which narrows the pane,
  or moving the prompt. Source session: Claude Code 38d42f6d-8deb-450b-9655-d83e50e050c4 in wigley-ai-gui.
- **Esc on a new split's Folder picker leaves an empty pane** — *needs a feature plan*: choosing New session then Esc on the
  Folder picker leaves the split open and empty, while Esc on Show session cancels the split. Seen in a drive run;
  whether it predates that run's work was not checked. `docs/features/chat-panes/design.md` § Splitting, the picker
  and closing chooses this on purpose (the pane stays empty with "Pick a session", and `Alt+w` closes it), so closing
  the pane overturns a design choice: the user's call. A drafted fix (chat publishes `chat.startPromptCancelled`;
  sessions closes the still-empty split pane) was written in the 2026-11-17 follow-ups sweep. Source session: Claude Code
  38d42f6d-8deb-450b-9655-d83e50e050c4 in wigley-ai-gui.
- **A restore that finds its saved row id held opens the row under a fresh id, so its `/clear` loses the pool claim** —
  *needs a decision*: a row's id now survives a relaunch (`rowId` in `open-sessions.json`), but when another row holds
  the saved id the restore retries with a fresh one. A kept process re-attached to that row still carries the old id in
  `WIGLEY_SESSION_ROW`, so its first `/clear` starts the new process under the new id, the pool misses the handoff, and
  the claim falls back to the expiry rules (`~/wigley-agents/tools/unity-pool/README.md` § Claims). To decide: whether
  the case is rare enough to leave, or `/clear` passes the old row id to the new process.
- **Escape on a chat picker leaves focus off the box** — *needs a decision*: `open` in
  `src/plugins/chat/page/picker.ts` calls `blurFocusedElement()` and the `cancelled` path only logs, so after Escape
  nothing refocuses the box and the next keys go to the page until `i`. To decide: whether a cancelled step hands focus
  back to the box. Pre-existing since 80edb99c. Source session: Claude Code a65d02f6-eab9-453b-be96-34ac71d33876 in
  wigley-ai-gui.
- **`[chat] session <id> closed (code 0)` after a session's close** — *needs a decision*: main's record of the turn it
  ended logs after `[chat] session closed: <label>`, by id, since the row is gone. To decide: keep it as main's record, or
  name the session from what main still holds.
- **Each chat tab draws twice per page load** — *needs a feature plan*: each load logs `Chat tab shown` twice and mounts each
  visual frame twice, the same on the base of plan-commands-and-state. By reading and log order, not confirmed:
  `show-layouts.ts` always calls `setLayouts` on a first load, which runs sessions' `checkVisible(true)` and chat's rebuild
  of the entries. Needs a repro before a fix: the double draw is unconfirmed.
- **A user layout logs `layout st shown` then `layout default shown`** — *needs a decision*: `layout-loader.ts` loads
  `default` on every load and `show-layouts.ts` logs each one, though the user's layout draws. To decide: log only the
  layout in use, or log the default as loaded.
- **The composer paints over the over-bars at 480px** — *needs a decision*: at a narrow window the chat composer
  draws above the side bar and right bar laid over the content (`.shell-side-bar[data-side-bar='over']` and
  `.shell-right-bar[data-right-bar='over']`, `src/renderer/shell/shell.css:193,202`, both `z-index: 1`). Since
  keyboard-reach the bars carry a key cursor, so the covered rows matter more. To decide: raise the over-bars above the
  composer, or keep the composer on top and inset the bars. Source: the keyboard-reach review (finding 32).
- **Self-test `forms: cancelled preview` fails on main** — *needs a feature plan*: `npm run selftest -- --plugin forms`; after
  `<D-w>` closes the Layout preview session the app selects `selftest 3` (its right neighbour in main's rows) where the
  step expects `Codex session`, and the `R` and `<A-o>` steps after it fail on that. Fails the same on a plain `main`
  checkout (b72c74a3): decide whether the close picks the left neighbour or the step follows main's rows. Open: that choice (`src/plugins/forms/main/selftest-script.ts:770-790`).
- **Windows live view under mixed-DPI monitors** — `src/main/screen-capture/windows-window-list.ts` converts each
  window's pixel rect to points with that window's own DPI (pixels x 96 / dpi). On a desktop whose monitors have
  different DPIs, the point ranges of the monitors can overlap. Live view's window pick (`pickEditorWindow`,
  `src/plugins/live-view/window-pick.ts`) then compares that rect with the Game View rect Unity reports, and the
  coordinate space of Unity's Windows `screenPosition` on mixed DPI is unproven. What closes it: a Windows run on a
  mixed-DPI desktop with the Game View on the non-primary monitor, comparing the two rects. If they disagree, convert
  both to one space, for example physical pixels through per-monitor DPI awareness. Source session: Claude Code
  8bbb8a20-7952-4e78-af3b-888ed8197fde in new-games-prototypes.
- **The harness-return self-test never re-attaches and leaves a detached fake per run** — *agent-ready*:
  `runHarnessReturn` (`src/plugins/chat/main/selftest-script.ts:1602`) detaches the fake harness's processes, but they
  are not on the session host, so the return finds none to re-attach and the re-attach path goes untested. Each run
  also leaves one detached fake record in the fake's records (`record.detached`,
  `src/shared/fake-agent-harness.ts:2063`). Add an end API to `fake-agent-harness.ts` for the self-test to call, and
  host the fake's processes on the session host so the return attaches.
- **A reload restores the wrong rail item when a user page part registers a kind** — *needs a feature plan*: the saved
  rail position (`focus`) indexes the rail as it stood before the user's page parts register their kinds, and the
  rail grows with each kind, so the restored position can land on another item (`restorePlace` and `changeKinds`,
  `src/plugins/forms/page/form-state.ts:171-198`). Save the focused item's identity (kind and index) with the
  position, and restore by identity after the kinds register.
- **The Forms tools contribution is not undone when a later start step throws** — *agent-ready*: `contributeFormsTools`
  runs at `src/plugins/forms/main/start.ts:338`, and the steps after it up to the return (`:373`) can throw. The tools
  stay contributed, with no part to stop them. Pre-existing: it predates Lane E. Wrap the later steps so a throw
  disposes the contribution, or move the contribution to the end of start.
- **`ex-definitions.test.ts` imports an undeclared package** — *needs the user's yes*: the test imports
  `@replit/codemirror-vim-core?raw` (`src/renderer/codemirror-vim/ex-definitions.test.ts:1`), and `package.json`
  does not declare it. It resolves only as a hoisted dependency of `@replit/codemirror-vim`, so a change to that
  package's layout breaks the test. Declaring it is a package change, which needs the user's yes.
- **A block whose `render` throws loses its line marks** — *agent-ready*: the fallback in
  `src/renderer/markdown-it/markdown-it-renderer.ts` (`pushBlockAsText`, `:565-579`, called at `:347-349`) draws one
  paragraph per source line with no `data-md-lines`, while a block that renders carries its `map` marks. Text from a
  broken block cannot be marked or picked by line. Give each fallback paragraph its source line range.
- **Demo: the real-session step's row lands in recency and saved panes** — *needs a feature plan*: page readers spot
  a demo row by its harness, but the real-session step runs on the claude harness as an ephemeral session, so
  `sessions/page/session-recency.ts` stamps it and `pane-sessions.ts` saves its `hostSessionId` to uiState. Carry
  `ephemeral` on the page `SessionRow` (from `HeldSession.ephemeral` in `chat-sessions.ts`) and filter there; one
  `isDemoRow(info)` helper in `contracts/demo.ts` would serve every reader. Source: demo-mode review, plan lane 1 M2.
- **Demo: Practice edits made just before the step can save into the sample folder** — *agent-ready*: the page's
  autosave of a draft typed just before `practice.mode` enters can land in the sample folder and be lost when the
  sample goes. The leave also calls the async `saveDrafts()` dispose without awaiting it (`demo/page/start.ts`
  `leave`), so main's `leaveStep` can release the sample first. Flush drafts before main swaps the folder, and decide
  whether a leave awaits an async dispose.
- **Demo: smaller edge cases** — *agent-ready*: a dispose during an in-flight notes draft op can save sample fields
  to the real draft (`notes/page/popup.ts` ~970); the Docs sample split uses the real uiState key, so a drag writes
  the user's tree width (`docs/page/start.ts` `createAddedView`); `live-view/window-pick.ts` `UNITY_EDITOR_TITLE` is
  loose; `next`/`previous`/`reset` with no held step enter the first step (`run-driver.ts`), with no test row;
  `goToCursor` (`demo/page/start.ts`) runs outside the page queue. Source: demo-mode review lanes C, D and 2.
- **Demo self-test: the walk's end depends on the last beat** — *agent-ready*: the walk's `until` waits on the last
  beat succeeding, and the report is taken before the final leave (`demo/main/selftest-script.ts`). Wait on the
  driver's step state instead, and report after the leave. Source: demo-mode review, lane 08 M2/M3.
- **Demo: cleanup** — *agent-ready*: `createStepAgentStore` copies backlog's `createAssistantStore`; share one. Two
  `unicorn(no-useless-spread)` warnings remain in `src/shared/page/demo-start-prompt.test.ts`. The correctness-A
  lane's missing test rows for the per-plugin demo steps are worth one row each where a step holds state.
- **A step's duration ends at any entry no agent wrote** — *needs a feature plan*: `stepDurationMs`
  (`src/plugins/chat/page/activity-runs.ts:113`) skips only entries of another agent, so an entry with no `agentId`
  (a raw entry or a permission entry) ends every step before it. A raw entry ends a subagent's step, against the
  function's comment, and a permission entry ends the tool step it asks about, so a tool waiting on permission shows
  its time only up to the prompt. Options: end a step only at an entry of its own agent, or exempt permission and raw
  entries from ending one.
- **A refused invoke to a stopped plugin rejects in the renderer** — *needs a feature plan*: once `dropParked` ran
  while a plugin's main part had no handlers, `plugin-channel.ts` (`src/main/plugins/plugin-channel.ts:107`) throws
  `Plugin "<id>" has stopped` for each later invoke, and a page caller with no `.catch` logs an unhandled rejection.
  Options: resolve a sentinel the page channel swallows once the caller's part has stopped, or wrap the page channel
  so a stopped part's invoke never settles, which would also close the whole task 24 Rule 1 class (no continuation
  runs after stop) at once.
- **A docs saved place holds one doc's edits, so a held draft leaves it** — *needs a feature plan*: `writePlace`
  (`src/plugins/docs/page/docs-view.ts:829`) writes `edits: doc.edits() ?? draft`. Editing another doc while a beaten
  restore's draft is held saves only that doc's edits, so a reload then loses the draft, though it stays in memory.
- **The pane tree's draw pass drops stale boxes in a plain loop** — *agent-ready*: in
  `src/shared/page/pane-tree/pane-tree-view.ts:304-310` a throwing `box.divider.dispose()` leaves that box in `boxes`
  and skips the rest, so the next pass disposes it again. Hold the stale boxes, delete them from the map, then run
  their disposes through `callEach` (task 24 Rule 3); add a table row with a throwing divider.
- **Forms' main start logs a late layouts failure after stop** — *agent-ready*: `registerLayoutsAfter`
  (`src/plugins/forms/main/start.ts`) attaches `registration.catch(log)` at once, so a fixture write that rejects after
  `dispose` still logs `layouts not registered`, after the plugin stopped (task 24 Rule 1). It happens only in the
  self-test, where `fixtureWritten` is a real write. Check `isDisposed` before logging, with a table row in the
  `registerLayoutsAfter` test. The rest of that file holds no continuation that logs or toasts after stop.
- **Teardowns and guards still without a test row** — task 24 Rule 1 and Rule 3 coverage left over: no throwing-dispose
  row for settings-view (`disposeEntries`), the Settings page start, problem-workspace, forms-view and
  round-view (reached only through the forms start row); no `disposeDraws`-throws row for schedules-view,
  task-editor and backlog-view, whose harnesses lack a throwing drawn-part fake; no guard row for problem-workspace's
  `writeQuit` (`src/plugins/practice/page/problem-workspace.ts:1066`); the audio-picker and primer main teardowns
  cannot make their first step (`service.detach()`) throw without a fake form service; and
  `src/plugins/scheduling/page/task-editor.ts` has no test file.
- **A Chat tab whose build throws stays half-built and live** — *agent-ready*: `hold`
  (`src/plugins/chat/page/chat-view.ts:546-547`) puts a tab in `tabs` only after `createTab` (:1289) returns. When a
  step of `createTab` throws, the tab is not in `tabs`, so the view's `dispose` (:893-907, which tears down only what
  `tabs` holds) never reaches it. That step can be `entries.rebuild` (:1418), `attach` (:1423),
  `deps.editor.create` (:1425) or a later step. What it already built stays live:
  - its side sections (`deps.sideSections.openTab`, :1377)
  - its `rootSize` ResizeObserver (:1412)
  - its entry list and composer surface
  - from :1423 on, its mounted host
  Options: `createTab` tears down what it built when a step throws and rethrows, or `hold` sets the tab in `tabs`
  before building it, so `dispose` reaches a partly built tab (and `tearDownTab` then copes with null `box`/`host`).
  Add a row where `rebuild` throws on arrival, then stop, and assert every registration was released.
- **Every session open runs a Docs index load** — *needs a feature plan*: each session's Docs tab (docs-session-tab) is
  shown as its row opens, before the Chat tab takes over. Its first-show load (`showFirstTime`, `hasRun` in
  `src/plugins/docs/page/docs-view.ts`) therefore runs a `docs_index.py` index read and a status fetch for every session
  that opens, even one where the user never opens Docs. The chat self-test log shows `Docs tab shown` then `session
  index read` for each of its 4 sessions. This may be intended. Options: defer the first load until the Docs tab is
  shown by the user, or keep it and confirm the cost is fine.
- **Docs' first binding at launch never rebuilds the machine index** — *needs a feature plan*: `createDocsBinding`
  (`src/plugins/docs/main/start.ts`) writes the contributions file at its first binding but rebuilds nothing, since the
  launch file is the text the cached index was built from and Backlog's homes come after. A later rewrite whose text
  differs from that launch text rebuilds. A `docs` strategy changed while the app was closed (a plugin update) leaves
  `index.json` built from the old file until a rescan when no later rewrite comes: Backlog hands homes equal to the
  first binding's, and no strategy changes. Options: compare the file with the built text at Backlog's first homes
  handing, rewrite or not, or after a short settle once the app starts. Source: the shareable-app cycle-2 re-review.
- **A press at startup can be marked lost though its job runs** — *agent-ready*: `src/plugins/work/main/start.ts` near
  line 553 runs `clearStaleMarks(file, runner.pending())` after the startup sweep's enqueue. A press in that window has
  its mark stored but its enqueue not yet in the queue, so it is marked lost ("…Its job was lost in a restart.") and
  then runs. Fix: run the clear inside the runner's chain, or count unapplied enqueues in `pending()`. Source session:
  Claude Code 8fcdd4ae-9a57-46be-b14f-8983301cd442 in /Users/jonathonwigley/Documents/ai.
- **The two form stores' tests are duplicated** — *agent-ready*: `src/shared/agent-forms/form-store.test.ts` and
  `memory-form-store.test.ts` hold the same rows for the file store and the memory store. Share one table run over
  both stores. Source: the forms-queue review.
- **`takeUnreturnedFinished` hands forms back in two orders** — *agent-ready*: in
  `src/shared/agent-forms/form-service.ts` the unreturned finished forms come back oldest first from one path and in
  store order from the other. Pick one order and pin it with a row. Source: the forms-queue review.
- **A reconnect overlap can settle a finished form twice** — *agent-ready*: two relay connections for one host id
  that overlap can each settle the same finished form (`src/shared/agent-forms/form-service.ts`). It predates the
  forms queue. Guard the settle by form state, with a row for the overlap. Source: the forms-queue review.
- **`agentPluginHooks_CommandsNameExistingScripts` fails on `main`** — *agent-ready*: 4059dd9e added a hook to
  `agent-plugin/hooks/hooks.json` (7 hooks) without its row in `HOOK_ROWS` (6) in `src/shared/agent-plugin.test.ts`.
  Add the row. Found by the forms-queue test gate.
- **A waiting restart's run point is spread across callers** — *needs a feature plan*: whether a waiting `/restart`
  runs, and whether queued rows go ahead of it, is decided at several idle points in
  `src/plugins/chat/main/chat-sessions.ts` (the activity handler, `compactionEnded`, re-attach, card answers,
  resting-start settles) and not in `writeNextQueued`; review rounds of session-restart fixed this mechanism three
  times (interrupt hold, busy causes, background waits). A restart waiting only on background work runs only at a
  later harness idle, so when no turn follows a background end (tasks stopped by an interrupt at idle) it waits for
  the user's next turn. Step back: one run point, possibly fed by the harness reporting a task it stopped.
- **A restart at a turn's idle may cut off Claude's queued notification turn** — *needs a feature plan*: when
  background work ends during a user turn, the turn's idle runs a waiting `/restart` at once; if Claude had a
  task-notification turn queued behind that idle, the swap ends the process first. Whether a resumed conversation
  keeps an undelivered task notification is unchecked.
- **The board hook misses a commit behind `cd`, `--no-pager`, `-P` or `--git-dir`** — *agent-ready*: `_git_commands` in
  `agent-plugin/scripts/board/hook.py` steps over only the `-C` and `-c` pairs (`GIT_PAIR_OPTIONS`) between `git` and
  its subcommand, so `git --no-pager commit`, `git -P commit` and `git --git-dir=<dir> commit` are not seen as commits,
  and a `cd <dir> && git commit` is checked against the hook input's folder, not the one `cd` moved to. The commit
  check then names no path. Skip the no-value global options, read `--git-dir` and `--work-tree` as folders, and track
  a leading `cd`, with a row in `tests/` for each. Source: the messaging rebuild review.
- **Delete the one-release chatroom hook stub** — *agent-ready*: `agent-plugin/scripts/chatroom/hook.py` exits 0 and
  prints nothing, kept so a live session whose `hooks.json` named it before the messaging rebuild keeps working from the
  new plugin root; `scripts/board/hook.py` replaced it. A release after the rebuild ships, delete the file and its
  folder; no `hooks.json` row or test names it. Source: the messaging rebuild review.
- **The board matches a commit's glob pathspec by claim rules, not git's** — *agent-ready*: a commit given a quoted
  glob such as `src/*.md` stages `src/sub/x.md` too (git's pathspec `*` crosses `/`), but the board's commit check
  matches the glob with the claim rule (`claimCoversPath`, where `*` stops at `/`), so a claim on `src/sub/x.md` is
  not warned of. Match commit pathspecs with git's own glob rules (or ask git: `git ls-files -- <pathspec>`), with a
  row in `src/plugins/board/main/hook-handlers.test.ts`. Source: the messaging rebuild re-review 2 (user: follow-up).
- **A flow entering a reviewed stage while busy holds anyway** — *needs a decision*: `review-fold.ts` writes `held` on
  entry even when a turn or subagent still runs. To decide: whether a busy entry waits for idle before it holds.
  Source: the plan-ready-hold review.
- **`reviewSendBacks` counts are never pruned** — *agent-ready*: `SessionFlow.reviewSendBacks` keeps one count per
  rendered subject for the life of the flow, so old plan files stay in `flows.json`. Prune a subject that no record
  or plan names any more. Source: the plan-ready-hold review.
- **`addSampleForDrive` has no test** — *agent-ready*: `start.test.ts` runs the workflow main part with
  `drive: null`, so the drive action's repeat-call and `shadowed` rules are unchecked. Give the harness a drive fake
  and add the rows. Source: the plan-ready-hold review.
- **A `read` receipt with no known latest turn leaves a hold named by nothing** — *needs a decision*: a
  `stage-held` whose receipt is `read` while chat knows no latest turn of the reviewer writes no `takenInTurn`, so
  neither the review reminder nor a resend names the hold. Unlikely in use. Source: the plan-ready-hold review.
- **A `revising` record can still be released at quit** — *agent-ready*: if a worker's turn ends between the managers
  plugin stopping and workflow stopping, `review-fold.ts` folds the turn end with no reviewer and releases the
  record. The window is narrow. Treat a reviewer missing because its route was removed like the removal itself: leave
  the record for the next open to re-check. Source: the plan-ready-hold restart fix.
- **A late `addSample` triggers no review re-check** — *agent-ready*: a sample workflow added after a worker already
  sits at its reviewed stage writes no hold until the next route change or open. Re-check the open sessions when a
  sample is added. Source: the plan-ready-hold restart debugging.
- **The agent guard misses Bash file writes and some git routes** — *needs a feature plan*: `agent-guard.ts`
  refuses a manager's Edit/Write outside its domain folders and 11 git subcommands, but not a shell redirect or `tee`
  into a repo file, ref-writing subcommands such as `git update-ref`, `tag` or `branch -f`, nor a segment that moves
  with `pushd`, `cd -` or `export GIT_DIR`/`GIT_WORK_TREE` before the git call.
- **determinedFixFinding keys on the origin card** — *agent-ready*: the rule refuses a determined fix by origin
  `caused` or `pre_existing`; keying it on the origin's card being a defect card would hold as origins are added.
- **The approval-question check reads only the body, in base forms** — *agent-ready*: `approvalWithoutApproves`
  matches `GATED_ACTION_WORDS` in the question body; the title and inflections (`pushes`, `merging`, `installed`)
  slip past it.
- **The command matcher keeps which words were quoted** — *needs a feature plan*: `src/shared/command-match.ts`
  strips quotes while it splits words, so a quoted word reads like a bare one. The agent guard then drops a commit
  message such as `-m "<type>: x"` as a redirection (refusing a domain commit, or with a stray pathspec letting one
  through), and a program word split by quotes (`g''it push`) slips past both the guard and hook.py's pre-filter.
  Recording which words were quoted closes both.
- **The drive fake harness cannot drive four enforced-board checks** — *needs a feature plan*: `scripts/drive.mts` with
  the fake harness cannot stage a background task holding the turn, a live usage reset with a past `resetsAt`, a file
  write that moves the step chip to Make, or the "wrote with every task pending" nudge. Each was left as a code-read
  check only. Add a fake mode for each so a live check can run them.
- **Enforced-board check 3c driven only after a restart** — *agent-ready*: check 3c's second result was driven only
  after a restart. Drive it before a restart too.
- **Gallery fails its minimum-width fit check** — *agent-ready*: `npm run selftest -- --plugin forms`, group
  `forms: gallery`, step `␣zg fits the minimum width`, fails: the tool-row input and result samples overflow 168px
  and the finding card's diff sample overflows 294px (`pre.ui-tool-row-input`, `pre.ui-tool-row-result`,
  `pre.md-diff.ui-finding-card-diff`). Seen on 2026-12-14 in the forms-no-ids run, whose range touched none of those
  samples, and again on 2026-12-15 at both the review base and the head of the remove-notices run.
- **Layout preview form lost its tree and changes samples** — *agent-ready*: `PREVIEW_ROUND_ARGS`
  (`src/plugins/forms/main/preview/preview-round.ts`) carried its `:::tree` and `:::changes` blocks in the notices it
  dropped, so the layout preview no longer draws either block. Put one of each in a question or finding context.
- **Disposing a replaced `holdResults` registration releases the later one's mail** — *later*: in
  `src/plugins/mailbox/main/start.ts` (`holdResults`, lines 458-463) disposing a registration that a later
  `holdResults` call replaced still calls `releaseHeld`, so mail the later registration holds goes out. Release only
  when the disposed registration is still the current one.
- **The forms self-test's first run exited 1 once with no captured cause** — *later*: seen in the `mgr-retro-1216` run
  (2026-12-16); no output was kept. Watch for a flake, and keep the run's output if it fails again.
- **Manager-check edges left as is** — *later*: three edges of the retro's manager checks
  (`wigley-ai-marketplace/plugins/wigley/scripts/retro/`, `manager_checks`) were left unfixed on 2026-12-16. A card
  under a paused parent card still counts as stale, since no ledger field marks the pause; check X3 misreads peer
  manager titles; and M7 times a mail that was never delivered from its post time, as it has no delivery receipt to
  time from.
