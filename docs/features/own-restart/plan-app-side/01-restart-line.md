# 01 — The restart line in Chat

Status: done
Type: Task
Rung: hard · adds the entry kind, the carried-text rule and the trigger that 05, 06, 08, 09, 15 and 18 build on
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/contracts/agent.ts`
- create `src/shared/carried-text.ts`
- modify `src/shared/title-text.ts`
- modify `src/plugins/chat/contract.ts`
- modify `src/plugins/chat/main/start.ts`
- modify `src/plugins/chat/main/chat-sessions.ts` (`processEvents`, `readHistory`, `takeInForgotten`, `clearCompaction`)
- modify `src/plugins/chat/main/preview/chat-preview.ts`
- modify `src/plugins/chat/main/preview/preview-session.ts`
- modify `src/plugins/chat/layouts/layout.d.ts`
- modify `src/plugins/chat/layouts/default/layout.js`
- modify `src/plugins/chat/layouts/default/layout.css`
- modify `src/plugins/chat/page/read-chat-layout.ts`
- modify `src/plugins/chat/page/entry-list.ts`
- modify `src/plugins/chat/page/working-turn.ts`
- modify `src/plugins/chat/page/compacting-mark.ts`
- modify `src/plugins/chat/page/chat-view.ts`
- modify `CHANGELOG.md`
- test (create) `src/shared/carried-text.test.ts`
- test `src/shared/title-text.test.ts`
- test `src/plugins/claude-code/main/transcripts.test.ts`
- test `src/plugins/chat/main/start.test.ts`
- test `src/plugins/chat/main/chat-sessions.test.ts`
- test `src/plugins/chat/main/preview/chat-preview.test.ts`
- test `src/plugins/chat/layouts/default/layout.test.ts`
- test `src/plugins/chat/page/entry-list.test.ts`
- test `src/plugins/chat/page/activity-runs.test.ts`
- test `src/plugins/chat/page/working-turn.test.ts`
- test `src/plugins/chat/page/read-chat-layout.test.ts`
- test `src/plugins/chat/page/chat-view.test.ts`

Trees: wigley-ai-gui@main

Consumes: nothing

Produces:
- `ChatEntry |= { kind: 'restart'; id: string; at: number; beforeTokens: number | null; afterTokens: number | null; reason: string; durationMs: number; path: string; raw: unknown[] }` in `src/contracts/agent.ts`
- `withoutCarriedText(text: string): string`, `withoutCarriedEntry(entry: ChatEntry): ChatEntry | null` and
  `carriedTextBody(text: string): string` in `src/shared/carried-text.ts`
- `SessionCompaction.trigger: CompactionTrigger | 'restart'` in `src/plugins/chat/contract.ts`
- chat's channel call `restartText(sessionId: string, entryId: string): Promise<string | null>` in `src/plugins/chat/contract.ts`

Decisions:

The carried text
- `withoutCarriedText` acts only when the first line starts `[carry-over v1 row `. It cuts through the first line that is
  exactly `[end of the carried text]` and returns the rest without its leading blank lines, `''` when nothing follows.
  With no end line the text comes back as is: a broken block is shown, never hidden.
- `carriedTextBody` returns a saved carried text without its marker line and its end line, for the open line. A text with
  neither comes back as is.
- `withoutCarriedEntry` gives a user entry with its text cut by `withoutCarriedText`, and null when no text and no image is
  left. Its `raw`, images and other fields stay whole. Any other entry comes back as is.
- Main cuts, and the page only draws: no page file imports `carried-text.ts`. `chat.entries` holds the cut text, so the drawn
  message, copied text, the mail rows and every plugin that reads the slot get it with no rule of their own.
- The main functions that cut an entry, each leaving a null one out of `chat.entries`:
  - `processEvents` in `chat-sessions.ts`, its `entry` handler, for live and replayed entries: only what `putEntry` gets
    is cut.
  - `readHistory` in `chat-sessions.ts`, on what the harness returns: this covers `prependHistory` and `resume`. 18 reads a
    chain's earlier conversations through it.
  - `open` in `createChatPreview`, on `previewEntries()`.
- `titleText` calls `withoutCarriedText` before it reads anything else. Its callers are all in main: `firstMessageTitleOf` in
  `chat-sessions.ts` (a live message and a resumed row) and `readTranscriptHead` in
  `src/plugins/claude-code/main/transcripts.ts` (the resume list), which moves to the next message on an empty title.
- What a message is matched by stays whole. Chat matches a queued message, a receipt and a title candidate by entry id,
  never by text. In the `entry` handler `takeIn`, `settleTitleCandidate` and `noteBashCommand` still get the entry as the
  harness sent it, a null one included, so a message with nothing left is still taken in. If a comparison by text is ever
  added there, the cut stays after it.
- Mail quoted inside the carried text is not mail. The two places that read ids from a text before the cut,
  `takeInForgotten` and the `messageKept` handler, pass it through `withoutCarriedText` first. `mail-turns.ts` reads
  `chat.entries` and does not change.
- A row of `chat.queued` never holds carried text: 15 writes it ahead of the message, as a send prefix is written.

The line
- The text is `Restarted<before><after> · <reason> · <duration>`, tokens through `kit.tokens`, time through
  `kit.duration`: `Restarted 202k → 29k · auto · 9s`. Before unknown: `Restarted → 29k`. After unknown:
  `Restarted 202k`. Both unknown: `Restarted`. The reason is drawn as given.
- It is one `kit.collapsibleRow` in a `chat-entry chat-restart` root, so a click, Enter, the saved open state and a
  rebuild work as for any expander.
- Its CSS is the compaction line's: `--wg-fg-tertiary`, `--wg-text-12`, tabular numbers, a 1px `--wg-border-default` rule on
  each side, centred. The whole width is one button. Hover changes only the colour, to `--wg-fg-secondary`. The marker is
  the mock's small filled triangle, `▸` closed and `▾` open, at the line's own text size and one space from the text; the kit's
  chevron is hidden on this line.
- The opened box: `--wg-block-background`, 1px `--wg-border-subtle`, `--wg-radius-sm`, text `--wg-fg-secondary`, bold parts
  `--wg-fg`, line height 1.5. It holds the carried text as markdown (`kit.markdown`) as main answers it, without the marker lines.
- The layout's `RestartInput` is the entry's fields but `path`, plus `text(): Promise<string | null>`. The page adds `text`
  and leaves `path` out, so no layout holds a path.
- The body returns its box at once and fills it when `text()` settles. A text that was read is kept for the entry's life. A
  null or a failure is asked for again at the next opening. Null reads `The carried text is no longer kept`; a failure
  reads `The carried text could not be read`, and the page logs it.
- A `restart` entry is a cursor stop, unlike the compaction divider, so the keyboard can open it: `isCursorRow` stays as
  it is. `endsWithReply` in `chat-sessions.ts` stays as it is too: skipping the line would find the old conversation's
  reply.

The channel
- `restartText` in `main/start.ts`, beside `loadHistory`, finds the entry by id in that session's `chat.entries` and reads
  its `path` with `readIfPresent`, and answers `carriedTextBody` of it. The page sends ids only. No such session, no such entry, or an entry of another kind
  answers null. Any read failure but a missing file rejects.
- For the preview's row it answers `carriedTextBody` of the fixture text and reads no file.

The running state
- `CompactionTrigger` in `contracts/agent.ts` and in `layout.d.ts` stay as they are.
- `WorkingState` gains `'restarting'`, worded `Restarting…`. `workingInput` gives it for the `restart` trigger, with the
  time from `startedAt` and the reason (`auto` when null), drawn as a compaction is, bar included. The chat-only box hint
  reads `Restarting… <m:ss>`.
- While that trigger is up, every unsent pending row reads `sends after restart`, held or not, with no skip key, since from
  the swap's step 3 on the key skips nothing. A sent row keeps `sending`.
- `QueuedMessageInput` gains `restarting: boolean`, and the entry list gains `setRestarting(restarting: boolean)`, which
  redraws the pending rows. `chat-view.ts` calls it at mount and at each compaction change.
- The dock's skip still calls `interrupt`, and main's side of it does not change here: nothing sets the trigger yet. 09
  gives the key its meaning in the note turn, 15 in the swap.
- `clearCompaction` for `'restart'` forgets the slot and emits no `compactionEnded`: no harness compaction ran.

The preview and the changelog
- `previewEntries()` gains one `restart` entry, id `preview-restart`, after `preview-14` with a plain message on each side: 202000 → 29000, `auto`,
  9000 ms, with a made-up path outside any user folder. Its text is an exported constant holding the mock's four parts
  (Task list, Your words, Edited files, Note) between the two marker lines.
- The preview's first user entry, `preview-1`, gets the same carried text ahead of its own text. It draws as it does today,
  which shows the cut.
- `CHANGELOG.md`, `## Unreleased` › `### Added`, one line: a long Claude session can restart as a fresh conversation in the
  same row, Chat shows one line that opens to what was carried over, and the feature is off by default. The repo's lint
  fails on an app change with no entry. 17 completes the line.

GIVEN a restart entry 202000 → 29000, `auto`, 9000 ms WHEN it draws THEN the line reads `Restarted 202k → 29k · auto · 9s`
GIVEN a closed line WHEN it is clicked THEN the page asks main with the session id and the entry id, and the box shows the text
GIVEN the saved file is deleted WHEN the line is opened THEN the box reads `The carried text is no longer kept`
GIVEN a live user entry of carried text and `fix the tests` WHEN main takes it THEN `chat.entries` holds `fix the tests` with its `raw` whole
GIVEN the same message in a saved conversation WHEN its history is read or its title is made THEN both give `fix the tests`
GIVEN a user entry of carried text alone WHEN main takes it THEN `chat.entries` has no entry for it, and its sent row still leaves the queue
GIVEN carried text that quotes a mail envelope WHEN its message is kept, or taken in late THEN no mail id is reported
GIVEN the trigger `restart` and one waiting message WHEN the chat draws THEN the dock reads `Restarting…` and the row `sends after restart`
GIVEN the trigger `restart` WHEN chat lets go of the process THEN no `compactionEnded` is emitted

Tests:
- `src/shared/carried-text.test.ts`: a table for `withoutCarriedText` (text after, nothing after, blank lines after, no
  marker, the marker on a later line, no end line, the end line twice), one for `withoutCarriedEntry` (text left, an image
  left, nothing left, `raw` whole, another kind) and one for `carriedTextBody`.
- `title-text.test.ts`: rows for carried text then typed text, then a marked brief, then nothing.
- `transcripts.test.ts`: `readTranscriptHead` titles by the text after the carried text, and by the next message when none
  follows.
- `main/start.test.ts`: a `restartText` table (file read, its marker lines gone, file gone, unknown session, unknown entry, an entry of another
  kind, the preview's row with no read), and one rejection for a read error that is not a missing file.
- `main/chat-sessions.test.ts`, each asserting on `chat.entries` or on what main emits: a live entry, a replayed one, history
  on `loadHistory` and on `resume`; a carried-only message leaves the queue with no entry; the row's first-message title;
  no `mailKept` and no `mailTakenInLate` for quoted mail. The last case above goes here only if the test's seam can put a
  session in that state now. If not, 15 owns it, and the Proof says so.
- `main/preview/chat-preview.test.ts`: `restart` in the set of kinds; `preview-1` holds no carried text in `chat.entries`.
- `layouts/default/layout.test.ts`: the line's text table with its null counts; the body for a text, null and a failure,
  and a second opening after each; the dock and the activity line for `restarting`; the queued labels (held, not held,
  sent).
- `page/entry-list.test.ts`: the kind in `KINDS` and the fixtures; `setRestarting` redraws the pending rows; the input holds
  no `path`.
- `page/activity-runs.test.ts`, `page/working-turn.test.ts`, `page/read-chat-layout.test.ts`: the kind or the trigger in
  each table, and `restart` as a cursor stop.
- `page/chat-view.test.ts`: opening invokes `restartText` with the two ids; the `Restarting…` hint; a row mounted while the
  trigger is up.

The look:
- Target: option 1 in
  `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-own-restart/docs/features/own-restart/look/mock-closed.png` and
  `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-own-restart/docs/features/own-restart/look/mock-open.png`, in
  the type and colour of `reference-compaction-line.png` in the same folder.
- The main agent takes the renders after the commit, 2292x1329 points at 2x, and sends the sign-off form. Each command
  carries the run's `--run <id>`:
  1. `npm run drive -- start`, then `npm run drive -- key Space z l c` (the chat preview)
  2. `npm run drive -- resize 4584 2658`, then `npm run drive -- eval "document.documentElement.style.zoom=2"`
  3. `npm run drive -- eval "document.querySelector('[data-chat-entry=preview-restart]').scrollIntoView({block:'center'})"`
  4. `npm run drive -- screenshot restart-closed`
  5. `npm run drive -- click "[data-chat-entry=preview-restart] .ui-collapsible-head"`, step 3 again, then
     `npm run drive -- screenshot restart-open`
  6. `npm run drive -- quit`. The images are in `.drive/<run>/screenshots/`.

Done when: `npm run typecheck` and `npm run lint` exit 0; `npm test -- src/shared/carried-text.test.ts src/shared/title-text.test.ts src/plugins/chat src/plugins/claude-code/main/transcripts.test.ts` passes; `grep -rn "carried-text" src/plugins --include='*.ts' | grep "/page/"` prints nothing
Commit: one commit, by pathspec

## Proof

Commit bfa5a33f5 · proof: typecheck clean; 2965 tests of chat, carried text, titles and transcripts pass; no page file names carried-text · concerns: the case "clearing a restart trigger emits no compactionEnded" has code and no test: 15 owns the test; the log line of an ended restart still says compaction ended; a real carried text needs hard breaks or blank lines between its parts to draw as the mock does; some comment lines in layout.d.ts run past their neighbours
