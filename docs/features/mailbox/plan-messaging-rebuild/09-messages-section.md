# 09 — Messages side-pane section

Status: done
Type: Task
Rung: deep · rests on low-confidence claims (the reply keeper against chat's `turnFinished`, redraws on receipts mid-turn) and a per-row in-memory lifecycle; adds the mailbox's page half, a new layout contract and a look the user signs off
Wave: 5 · Depends on: 05, 21 (the Worker chat it replaces goes there first), 10, 20 (both edit `src/plugins/mailbox/main/start.ts`)
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/mailbox/page/start.ts`
- create `src/plugins/mailbox/page/messages-model.ts`
- create `src/plugins/mailbox/page/messages-section.ts`
- create `src/plugins/mailbox/page/demo-steps.ts`
- create `src/plugins/mailbox/page/layout/read-mailbox-layout.ts`
- create `src/plugins/mailbox/layouts/layout.d.ts`
- create `src/plugins/mailbox/layouts/default/layout.js`
- create `src/plugins/mailbox/layouts/default/layout.css`
- modify `README.md` (the mailbox row of the Settings table adds the setting mailbox.layout, which the README coverage test requires)
- modify `docs/features/mailbox/design.md` (§ Guards' Settings line adds the setting mailbox.layout)
- modify `src/plugins/mailbox/manifest.ts`
- modify `src/plugins/mailbox/main/start.ts`
- modify `src/plugins/page.ts`
- modify `src/shared/clock-text.ts`
- test `src/plugins/mailbox/page/messages-model.test.ts`
- test `src/plugins/mailbox/page/messages-section.test.ts`
- test `src/plugins/mailbox/layouts/default/layout.test.ts`
- test `src/plugins/mailbox/main/start.test.ts`
- test `src/shared/clock-text.test.ts`

Consumes:
- `mailboxViewsSlot` (id `mailbox.views`, keyed by row id, published by main) with `MailView = { mail: readonly RowMail[]; held: number | null; replies: Record<string, string> }`
  per row ← 04/05 (plan.md § File Structure): the row's newest 200 messages it sent, got or was copied, a manager's
  workers' traffic included, oldest first, bodies whole, each with all its receipts
- `RowMail = { message: MailMessage; receipts: readonly Receipt[] }`, `MailMessage` (with `toTitles`, `copies`),
  `Sender`, `Receipt`, `ReceiptState`, `mailboxManifest` ← 04
- chat's `turnFinished { sessionId, how, turn, mailOnly, mailTurnReply }` main event ← 10
- `managers.state` (`managersStateSlot`, tree) as a page read, never a dependency (plan.md § File Structure, Boundary)
- `chatPageKey` `addSidePart`, `showHubForNow`; `sessionsRowsSlot`, `editableTitle`, `sessionsSelectRowCommand`,
  `sessionsPageKey`; `clockTime`, `monthDayText` (tree)
- 21 removes the managers hub's Worker chat (`managers.workerChat`, order 22), freeing its place

Produces:
- `createMessagesSection(deps: MessagesSectionDeps): MessagesSection` in `src/plugins/mailbox/page/messages-section.ts`:
  `part: ChatSidePart` (id `mailbox.messages`), `changed(): void`, `toggle(sessionId: string, id: number): void`,
  `showAll(sessionId: string): void`, `showSamples(rowId: string, view: MailView): Disposable`,
  `setLayouts(shown: ShownLayouts<Layout>): void`, `forget(sessionId: string): void`, `dispose(): void`
- `messagesModel(input: MessagesModelInput): MessagesInput` in `src/plugins/mailbox/page/messages-model.ts`, with
  `MESSAGES_SHOWN = 5`
- the layout contract `src/plugins/mailbox/layouts/layout.d.ts`: `Layout { messages?(parent, input: MessagesInput, kit: MessagesKit): MailboxPart }`,
  `CompleteLayout`, `MessagesInput`, `MessageItem`, `MessagesKit`, `MailboxPart`
- `dayText(at: number, now: number): string` exported from `src/shared/clock-text.ts` (the rule of
  `managers/page/worker-chat-model.ts` `dayText`, copied: 21 deletes that file)
- `MailView.replies` filled (see Reply keeper); the field is declared by 04 and published empty by 05
- mailbox page commands `mailbox.toggleMessage`, `mailbox.showAllMessages`; setting `mailbox.layout`
- `mailboxPagePart` in `src/plugins/mailbox/page/start.ts`, listed in `src/plugins/page.ts`

## What the section shows

Worker chat's conversation look, kept (the user's word: "similar to today"; spec § What the user sees; `DESIGN.md`
§ Messages; the old look in `git show HEAD:docs/features/managers/design.md` lines 191-210 and
`managers/layouts/default/layout.js` `workerChat` at the plan's base), in every chat session's side pane, worker and
manager alike, through `chat.addSidePart`.

- Part: `{ id: 'mailbox.messages', title: 'Messages', order: 22, startsCollapsed: true }`. It draws nothing, so chat
  hides it, for a row whose view holds no mail.
- Summary: the count of messages the agent has not taken in, `setSummary('<n>', 'accent')` while n > 0, else null.
  n counts the row's received lines (sent to it or copied to it; not `between`) whose last receipt for the row is
  `queued`, `held` or `returned`.
- A running conversation, oldest at the top: the newest `MESSAGES_SHOWN` (5) of the view, with `Show <n> earlier`
  above them while more are held (n the rest of the view's at most 200); a click runs `mailbox.showAllMessages` for
  the session, which shows every message of the view for the app run.
- A day line (`dayText`: `Today`, `Yesterday`, else `Dec 1`) above the first shown message of each day; a
  `not taken in` divider above the oldest shown received message not taken in.
- Each message: a head line over a bubble holding its subject.
  - Head: the sender (an agent's title at send time, an app's `app:<plugin>`), or `<sender> → <recipients>` for a copy
    of a workers' exchange and for a `between` line on a manager; the kind word, `question` and `blocker` in the
    warning colour while unanswered (no message in the view names it in `replyTo`); the local `HH:MM` (`clockTime`)
    at its end.
  - Side: the session's own sends (agent sender row = the section's row) on the right, in the accent-tint bubble,
    head reversed; every other message on the left.
  - A received message not taken in draws its text in full colour with an accent border.
  - An app event and a `progress` message draw in the tertiary colour.
  - A click on the bubble runs `mailbox.toggleMessage` with its id for the session: the bubble opens to its body as
    markdown (`kit.markdown`) and its refs as neutral Tags (`<type> <value>`), and `replyTo`/`forwardOf` as
    `re #<id>` / `fwd #<id>` Tags; a second click closes it; one message is open per session.
  - A click on a sender that is one row the side bar holds runs `sessions.selectRow` for it.
- Under a message with a reply (Reply keeper), a line set in from the left: the session's title in the tertiary
  colour and the reply, three lines at most.
- A manager (a key of `managers.state.managers`): the view already holds its workers' traffic both directions, copies
  included (`MailView`); the model labels it by direction from the receipts and `copies`.

The section takes no key scope and no focus (chat's side parts take none): `src/plugins/keymap.ts` gets no entry.

## Reply keeper (mailbox main)

A turn that mail alone started draws nothing in a chat-only row, so the section is where the user finds its reply
(spec § What the user sees). In `src/plugins/mailbox/main/start.ts`, on chat's `turnFinished` with `how: 'idle'`,
`mailOnly` true and `mailTurnReply` not null: the reply is set on the newest message whose receipt for that row is
`delivered` with that `turn`, and that row's view is republished. Replies live in memory for the app run, by row and
message id, and are dropped at the row's `sessions.ended` (the Worker chat's replies were the same: an app-run
note, never a log fact). `MailView.replies` maps a message id (as a string key, `JsonSafe`) to its reply.

## Look target

`docs/features/mailbox/messages-section-mock.html` (committed ahead; read only, never overwritten):
the Worker chat's look (`managers/layouts/default/layout.css` ~179-300 at the plan's base: day lines, the accent
divider, the head line, the card-bordered bubble at 88% width, the set-in reply) with the session's own sends added on
the right in an accent-tint bubble, `<sender> → <recipient>` heads for copies, dim events, and an opened bubble with
its body and Tags. The user signs off the first real render in [17-final-verification.md](17-final-verification.md)
(`~/wigley-agents/deciding.md`, a new look's sample sign-off).

## Pieces

- `messages-model.ts` (pure): `messagesModel({ rowId, view, titleOf, rowIdOfTitle, expanded, showAll, now })` →
  `MessagesInput { items: readonly MessageItem[]; earlier: number; firstNotTakenIn: number | null; notTakenIn: number }`,
  items oldest first. `expanded` is the open id or null.
- `MessageItem` (in `layout.d.ts`): `{ id: number; time: string; day: string; side: 'left' | 'right'; from: string; fromRowId: string | null; kind: string; warn: boolean; dim: boolean; notTakenIn: boolean; subject: string; open: boolean; body: string | null; tags: readonly string[]; reply: string | null; replyBy: string }`
  — `body` and `tags` set only while `open`; `replyBy` the section's session title.
- `MessagesKit extends BaseKit`: `toggle(element, id)`, `showAll(element)`, `openRow(element, rowId)`, each running
  its command with `{ targetSessionId: <the section's session> }`.
- `messages-section.ts`: the held-section draw of `src/plugins/managers/page/hub-sections.ts` (input compared as
  `JSON.stringify`, layout pick compared, counts logged on change: `messages <title>: <shown> shown, <n> not taken in`),
  each toggle and show-all logged; `showSamples` puts a sample view in a row's place until disposed (the demo);
  `forget` drops a row that left the side bar. Pattern for the side part: `src/plugins/agent-skills/page/skill-list.ts`.
- `page/start.ts`: reads `mailboxViewsSlot`, `managersStateSlot`, `sessionsRowsSlot`; adds the part; redraws on each
  change of them; `api.layouts.show` as `src/plugins/agent-skills/page/start.ts`; registers the demo step; the two
  commands act on the run's target, else the focused pane's session, and log `no session to act on` otherwise (as
  managers' `hubSessionOf`).
- `read-mailbox-layout.ts`: `LAYOUT_PARTS = { messages: true }`, as
  `src/plugins/agent-skills/page/layout/read-agent-skills-layout.ts`.
- `layout.d.ts` head comment in the shape of `src/plugins/agent-skills/layouts/layout.d.ts`: what the app keeps (the
  section frame, title, summary and fold; no keys or focus; every redraw: on a views, managers state, rows or layout
  change, a toggle and a show-all; no timer, so times and day lines change only at a redraw).
- `layout.js` / `layout.css`: the default `messages` part in the mock's look, classes `mailbox-messages-*`, CSS scoped
  `[data-layout-owner='mailbox'][data-layout='default']`.
- `manifest.ts`: `dependsOn.page: ['chat', 'sessions']`, `reads.page: ['managers']`; commands
  `toggleMessage: { label: 'open or close a message', group: 'messages', runsIn: 'page', arg: 'number', targets: true }`,
  `showAllMessages: { label: 'show every held message', group: 'messages', runsIn: 'page', targets: true }`; setting
  `layout: 'default'`, `settingControls: { layout: 'layout' }`, settingInfo `Layout` / "The mailbox layout the
  session hub's Messages section draws in: a folder name in mailbox's layouts folder, or default."
- `main/start.ts`: `api.layouts.register({ layoutTypes })` (`../layouts/layout.d.ts?raw`, as
  `src/plugins/agent-skills/main/start.ts:20`) and the Reply keeper.
- `page.ts`: `mailboxPagePart` after `managersPagePart`.
- Demo step `mailbox.messages` (`page/demo-steps.ts`): section `sessions`, order 26, title `Messages`, caption "Every
  session's hub keeps its messages as a conversation, its own sends on the right; a manager's adds its workers'
  exchanges, copies included." It holds the section open (`chat.showHubForNow('mailbox.messages')`) and puts a sample
  view on the demo's `boss` session through `showSamples`: a worker question not taken in, the manager's answer
  (right), a workers' handoff copy, an open blocker copy, a `worker-stopped` event from `app:managers` with a reply,
  a `build-finished` event; `files` name the page files above. The samples end with the stage.

Decisions:
- The look is Worker chat's, kept, with sends on the right (the user's word; DESIGN.md § Messages).
- Newest five until show-all, which pages within the view's 200 (the slot's bound, plan.md § File Structure).
- The not-taken-in count includes a manager's copies (they are delivered to it) and leaves out `between` lines.
- Replies are an app-run note held by mailbox main, not stored in the log.
- Clicks go through page commands, so a drive run and the log see them (the managers hub's pattern).

GIVEN a worker that asked its manager a question, then got the answer, not yet taken in WHEN its hub draws THEN its
question sits on the right, the answer on the left under a `not taken in` divider with an accent border, and the
summary reads `1`.
GIVEN a manager copied on a blocker between two workers WHEN its hub draws THEN the head reads
`<worker A> → <worker B>`, `blocker` in the warning colour, on the left.
GIVEN a mail-only turn of a manager that ends idle with a reply WHEN its section redraws THEN the reply shows set in
under the newest message that turn took in.

Tests:
- `messages-model.test.ts` `messagesModel` tables: (1) side and head per row — received from an agent (left, title),
  an own send (right), an app event (left, `app:builds`, dim), `progress` (dim), a copy and a `between` line on a
  manager (`A → B`), a recipient the side bar no longer holds (its title at send time from `toTitles`); (2)
  `notTakenIn` per the row's last receipt — `queued`, `held`, `returned` true; `delivered`, `read`, `recorded` false;
  an own send and a `between` line false; a copy counted; (3) `warn` — unanswered question and blocker true, answered
  false, `answer` false; (4) window — 7 messages give the newest 5, oldest first, `earlier: 2`; `showAll` gives 7
  and 0 (sizes from `MESSAGES_SHOWN` by name); `firstNotTakenIn` the oldest shown not taken in; (5) day lines across
  a midnight; (6) the open item has `body` and `tags`, others null; (7) a reply in `view.replies` lands on its item.
  Breaks if sides flip, a `between` line counts, or the window takes the oldest.
- `messages-section.test.ts`: hidden for a row with no mail; the summary set then cleared when receipts turn
  `delivered`; an unchanged input draws nothing again; `toggle` and `showAll` redraw only their session;
  `showSamples`' dispose restores the row's view. Pattern: `src/plugins/agent-skills/page/skill-list.test.ts`.
- `layouts/default/layout.test.ts` (mailbox): one table over `messages`: left and right items, the divider before
  `firstNotTakenIn`, the day lines, the warn kind, a dim item, an open bubble's markdown and Tags, the reply line,
  `Show <n> earlier` wired to `kit.showAll`, a bubble wired to `kit.toggle`. Pattern: the `workerChat_` tests in
  `src/plugins/managers/layouts/default/layout.test.ts` (~297-410) at the plan's base.
- `mailbox/main/start.test.ts`: a `reply keeper` table — an idle mail-only turn's reply lands on the newest message
  delivered at that turn; not mail-only, `rested`, a null reply, or no message at that turn set nothing; the row's end
  drops its replies. Breaks if the reply goes to the oldest message or to another row's.
- `src/shared/clock-text.test.ts`: `dayText` rows — two days ago `Nov 30`, `Yesterday`, `Today`, a future `at` reads
  `Today`.

Done when: `npm run typecheck` and `npm run lint` pass (layers, styles, boundary); the test gate runs the tests above.
Commit: one commit for the group

Live checks, deferred to [17-final-verification.md](17-final-verification.md):
- sign-off (the user): the first real render of the Messages section on a worker and on a manager, beside
  `docs/features/mailbox/messages-section-mock.html`; screenshots of both, folded and opened
- expected: a manager's section shows its own sends on the right and its workers' exchanges as `A → B` copies, and the
  summary counts what it has not taken in
- expected: a click on a bubble opens its body and Tags and a second closes it; `Show <n> earlier` shows the rest
- low-confidence: a manager's mail-only turn's reply shows set in under the message that turn took in (the reply
  keeper meets chat's `turnFinished` only live)
- low-confidence: the section redraws as receipts arrive while a turn runs

## Proof

Commit 546734b23 · proof: diff read of model, reply keeper, manifest, page.ts, dayText; wave-5 typecheck clean, lint clean after oxfmt on 5 files · concerns: mailbox.traffic main step runs for the first time (unproven live); every row change re-runs the model for every built section; app AGENTS.md mailbox entry left for 16; look unsigned until 17
