# 21 — A manager session's hub shows its Worker chat: what reached the manager, as a running conversation

Status: done
Type: Task
Rung: hard · a section that starts folded (a new chat side-part option over the saved collapsed list), a section that appears and disappears, and a layout part contract with no named pattern path to copy (13's section is the nearest, not a path)
Wave: 8 · Depends on: 13 (same files), 18 (the slot), 20 (both list `src/plugins/managers/page/start.ts`)
Plan: [plan.md](plan.md)

Signed off by the user on 2026-12-02 (Harness #400, answering #399): the look as drawn in the Worker chat mock,
folded shut by default with the count, inbound only. The manager's own messages to its workers come with the
mailbox plan (D36), which starts after this build; this task records nothing new.

Files:
- create `src/plugins/managers/page/worker-chat-model.ts`
- modify `src/plugins/managers/page/hub-sections.ts`
- modify `src/plugins/managers/page/start.ts`
- modify `src/plugins/managers/page/demo-steps.ts`
- modify `src/plugins/managers/manifest.ts` (the `showAllWorkerChat` command; the header comment)
- modify `src/plugins/managers/layouts/layout.d.ts`
- modify `src/plugins/managers/layouts/default/layout.js`
- modify `src/plugins/managers/layouts/default/layout.css`
- modify `src/plugins/managers/page/layout/read-managers-layout.ts`
- modify `src/plugins/chat/contract.ts` (`ChatSidePart.startsCollapsed`)
- modify `src/plugins/chat/page/side-sections.ts` (the fold a part starts in)
- modify `docs/features/managers/design.md` (§ The manager's side pane: the Updates bullet becomes Worker chat)
- modify `docs/features/managers/mock.md` (§ Updates section (held) becomes § Worker chat section, approved, with the
  rules below)
- test `src/plugins/managers/page/worker-chat-model.test.ts`
- test `src/plugins/managers/page/hub-sections.test.ts`
- test `src/plugins/managers/layouts/default/layout.test.ts`
- test `src/plugins/managers/page/demo-steps.test.ts`
- test `src/plugins/chat/page/side-sections.test.ts`
Bookkeeping: `CHANGELOG.md` — under `## Unreleased` › `### Added`: `A manager session's side pane shows its Worker chat: what its workers and the chatroom sent it as a running conversation, newest at the bottom, folded shut by default with the count its manager has not taken in, a click on a sender opening that worker.`. And a follow-up in `docs/features/followups.md`: the manager's own messages to its workers in the Worker chat, pointing at the mailbox plan (D36). The main agent writes both when it commits the group.

Consumes:
- `ManagerNotification { id; at; from; kind: NoticeKind; summary; takenIn }` and `managersNotificationsSlot` (keyed
  by manager row id, newest first) in `src/plugins/managers/contract.ts` ← 18
- `createHubSections`, `HubKit` (with `openWorker`) in `layout.d.ts`, and the hub's tagged-manager rule ← 13
- `ChatSidePart`, `ChatSideSection.setSummary` in `src/plugins/chat/contract.ts`, and the saved collapsed-sections
  list in `src/plugins/chat/page/side-sections.ts` (tree)

Produces:
- `ChatSidePart.startsCollapsed?: true` in `src/plugins/chat/contract.ts`: a part so marked draws its section folded
  until the user opens it; the user's open or fold is kept as every section's is, across tabs and restarts.
- In `worker-chat-model.ts`: `WORKER_CHAT_SHOWN = 5`, `clockText(at: number, now: number): string`, and
  `workerChatModel(list: readonly ManagerNotification[], workers: readonly { rowId: string; title: string }[],
  showAll: boolean, now: number): WorkerChatInput`.
- The managers layout part `workerChat?(parent: HTMLElement, input: WorkerChatInput, kit: WorkerChatKit):
  ManagersPart`, with `interface WorkerChatMessage { id: string; takenIn: boolean; kind: NoticeKind; warn: boolean;
  from: string; text: string; time: string; day: string; workerRowId: string | null }`, `interface WorkerChatInput {
  messages: readonly WorkerChatMessage[]; earlier: number; firstNotTakenIn: string | null; lastTakenIn: string |
  null }` and `interface WorkerChatKit extends HubKit { showAll(element: HTMLElement): void }` (`HubKit`, from 13,
  holds `openWorker`).
- `createHubSections` gains `workerChat: ChatSidePart`.
- The page command `managers.showAllWorkerChat` (`targets: true`, no arg), label `show the whole worker chat`, group
  `sessions`, no key.

## Decisions

- **The section.** `ChatSidePart` id `managers.workerChat`, title `Worker chat`, order `22`, right after Initiatives,
  `startsCollapsed: true`. It draws only on a tagged manager's session, as 13's does, and draws nothing for a manager
  with no notifications.
- **Folded by default.** The saved collapsed-sections list keeps naming the sections the user folded. A part marked
  `startsCollapsed` reads the other way: its id in a second saved list, `expanded-sections`, means the user opened
  it; absent, it draws folded. A head click on such a part toggles its id in that list. Parts without the mark keep
  today's rule unchanged.
- **Summary.** `<n> not taken in`, `n` the count of items with `takenIn` false, drawn in the accent colour; null at 0.
  It shows on the folded head too: it is the count the user asked for.
- **Messages.** Oldest at the top, newest at the bottom: the newest `WORKER_CHAT_SHOWN` (5) in time order, and above
  them a link `Show <n> earlier` while more are held (`earlier` > 0). A click on it runs `managers.showAllWorkerChat`
  targeted at the hub's session, which shows every item for that session for the app run.
- **A message.** A head line: the sender (`from`), the kind word (`question` and `blocker` in the warning colour,
  `warn: true`, the rest tertiary) and the time at its end; under it the body bubble holding `summary` (the sender
  alone in the head and an empty bubble left out when `summary` is `''`). Only inbound messages: every bubble sits on
  the left. A message not taken in draws its bubble's text in the full foreground colour with an accent border.
- **Markers.** A `not taken in` divider (accent, a rule on each side) goes above the oldest shown message not taken
  in (`firstNotTakenIn`); `✓ seen by manager` goes under the newest shown message taken in (`lastTakenIn`), when it
  is above that divider or there is none. A day line (`Today`, `Yesterday`, else the date as `Dec 1`) goes above the
  first message of each day shown.
- **Look.** The approved mock (the open variant without the right-hand bubbles, and the folded variant), written
  into `docs/features/managers/mock.md` § Worker chat section in theme variables: the body a column, gap 8px,
  padding `8px 0 2px 4px`; the head line 11px, the sender semibold `var(--wg-fg-secondary)`, the kind 10px, the time
  10.5px `var(--wg-fg-tertiary)` tabular figures pushed to the end; the bubble 12px, line height 1.4, padding
  `5px 8px`, radius `var(--wg-radius-md)`, background `var(--wg-card-background)`, border `1px solid
  var(--wg-card-border)`, text `var(--wg-fg-secondary)`, max width 88%; the earlier link 11px `var(--wg-fg-link)`
  centred; the day line 10.5px tertiary centred.
- **Click.** A sender whose `from` equals the title (`editableTitle`, else `label`) of one of the manager's workers
  runs `sessions.selectRow` with that row id (`HubKit.openWorker`); with none, the sender takes no click. Two workers
  with one title: the first in the side bar's order, which is the order of the `workers` input (the manager's workers
  in `sessionsRowsSlot` order, as 13's model reads them).
- **Time.** `clockText`: the local `HH:MM` of `at` (24-hour, as the app's other clock times read). The day line reads
  the day of `at` against `now`; an `at` later than `now` reads `Today`. No timer: the part redraws on each change of
  `managers.notifications`, `managers.state`, the rows and the layouts.
- **Demo.** The managers demo step's manager shows seven sample notifications: in time order, three `result`s, a
  `handoff`, a `stopped` and a `question` taken in, then a `result` not taken in. The summary reads `1 not taken in`;
  the step opens the section, which shows five messages, `Show 2 earlier`, the divider above the last and the seen
  mark above the divider.

GIVEN a manager M with 12 notifications, the newest a `result` not taken in WHEN M's hub draws THEN the folded Worker
chat head reads `1 not taken in`
GIVEN the user opens it THEN five messages show oldest to newest, `Show 7 earlier` above them, the `not taken in`
divider above the last
GIVEN that section WHEN the user clicks `Show 7 earlier` THEN all twelve show, in M's hub alone
GIVEN a `question` from a present worker WHEN the user clicks its sender THEN that worker's row becomes active
GIVEN every item taken in WHEN the hub draws THEN the summary is empty and no divider draws

## Tests

- `workerChatModel ($case)` in `worker-chat-model.test.ts`, an `it.each`: `five of twelve with earlier 7`, `show
  all`, `question and blocker warn`, `markers: divider and seen`, `all taken in: no divider`, `day lines`, `from
  matches a worker`, `from matches no worker`. Breaks if the newest shows first, or a sender links a row of another
  manager.
- `clockText ($case)`: a morning and an afternoon time, a time just after midnight. Breaks on 12-hour or unpadded text.
- A `hubSections_WorkerChat` click case: a sender whose `from` is a worker's title runs `sessions.selectRow` with that
  row id; two workers with one title open the first in the `workers` order; a `from` matching none takes no click.
- `hubSections_WorkerChat ($case)`: `summary counts not taken in`, `no notifications draws nothing`, `show all for one
  session`, `a no-manager session draws nothing`.
- A row in the side-sections collapse test: a `startsCollapsed` part draws folded with nothing saved, a head click
  opens it and saves its id in `expanded-sections`, and a part without the mark keeps today's rule. Breaks if a
  default-folded section opens on every restart, or the mark leaks onto other sections.
- A default-layout case: the warn class, the divider and the seen mark where the input names them, the earlier link
  only when `earlier > 0`, every bubble on the left.

Done when: compiles; `npm run typecheck` and `npm run lint` pass; the test gate runs the tests above.

Commit: one commit for the group.

## Proof

Commit f5dc1d89 · proof: diff read: Produces present (startsCollapsed, WORKER_CHAT_SHOWN, clockText, workerChatModel, workerChat layout part with WorkerChatMessage/Input/Kit, managers.showAllWorkerChat); npm run typecheck passes · concerns: accent summary styled from managers layout.css with a selector on chat's side-part frame (crosses owners; clean fix is a tone option on setSummary); clockText duplicates chatroom clockTime and work-inbox month list; 10px/10.5px sizes mapped to text-11 tokens; mock.md section is a text mock written from the Decisions; long lines may fail oxfmt
