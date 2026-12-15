# 10 — Initiatives section: Needs you, In progress and three folds

Status: done
Type: Task
Rung: hard · reshapes the managers layout contract and adds a midnight timer to the hub's lifecycle
Wave: 2 · Depends on: 03
Plan: [plan.md](plan.md)

The hub's Initiatives section grows from "what needs you" into the board's grouped list, the layout the user picked
in form 1797279012-f875d031 (option 1): **Needs you**, each card with a reason chip, then **In progress**, each card
with its worker under it, then the folds **At token reset**, **Parked** and **Done today**. Worker rows in the side
bar stay as they are (same form, Q2).

Files:
- modify `src/plugins/managers/page/initiatives-model.ts`
- modify `src/plugins/managers/page/hub-sections.ts`
- modify `src/plugins/managers/page/start.ts`
- modify `src/plugins/managers/page/demo-steps.ts`
- modify `src/plugins/managers/manifest.ts`
- modify `src/plugins/managers/layouts/layout.d.ts`
- modify `src/plugins/managers/layouts/default/layout.js`
- modify `src/plugins/managers/layouts/default/layout.css`
- test `src/plugins/managers/page/initiatives-model.test.ts`
- test `src/plugins/managers/page/hub-sections.test.ts`
- test `src/plugins/managers/page/start.test.ts`
- test `src/plugins/managers/layouts/default/layout.test.ts`

Consumes (all ← 03, in `src/plugins/managers/contract.ts`):
- `Initiative.state` with `'captured'` and `'offered'` added
- `Initiative.rows: readonly string[]` — app row ids of the card's linked workers, in link order
- `Initiative.until: 'reset' | null` — set only on a parked card
- `Initiative.origin: { ledger: string; id: CardId; words: string } | null` — set on a relayed card
- `Initiative.closed: number | null` — epoch ms of the close that made the card `done`
- `Initiative.id` — the card id `<ledger>/I<n>`
- `Initiative.unrouted: boolean` — a captured card whose waits is the route gate's `Unrouted` mark (03's derivation)
- `InitiativeWaitsKind` = `'answer' | 'review' | 'input' | 'pick' | 'install'`
- `needsYou(initiative: Initiative): boolean` — true for an open card whose `waits` is set, and for a `captured` card
  whose `unrouted` is true; `needYouCount` counts the same cards, so the side bar card's Needs you tag and this
  section's summary agree

Produces:
- `src/plugins/managers/page/initiatives-model.ts` (replaces `InitiativeEntry`, `InitiativeGroup` and the old
  `InitiativesModel`):
  - `export type NeedsYouReason = InitiativeWaitsKind | 'unrouted'`
  - `export interface NeedsYouEntry { initiative: Initiative; reason: NeedsYouReason }`
  - `export interface InProgressEntry { initiative: Initiative; workerRowIds: readonly string[] }`
  - `export interface InitiativesModel { needsYou: readonly NeedsYouEntry[]; inProgress: readonly InProgressEntry[]; atReset: readonly Initiative[]; parked: readonly Initiative[]; doneToday: readonly Initiative[] }`
  - `export function initiativesModel(initiatives: readonly Initiative[], workerRowIds: readonly string[], since: number): InitiativesModel`
  - `export function localMidnightOf(now: number): number`
  - `export function nextLocalMidnightOf(now: number): number`
- `src/plugins/managers/layouts/layout.d.ts` (replaces `InitiativeWaitsKind`, `InitiativeInput` and the old
  `InitiativeGroupInput`):
  - `export type NeedsYouReason = 'answer' | 'review' | 'input' | 'pick' | 'install' | 'unrouted'`
  - `export interface NeedsYouCardInput { id: string; title: string; request: string; reason: NeedsYouReason; reasonText: string; from: string | null; waitsText: string | null }`
  - `export interface InProgressCardInput { id: string; title: string; request: string; workers: readonly InitiativeWorkerInput[] }`
  - `export interface InitiativeGroupInput<Item> { title: string; items: readonly Item[] }`
  - `export type InitiativeFoldId = 'reset' | 'parked' | 'done'`
  - `InitiativeFoldInput.id: InitiativeFoldId` (its other fields unchanged)
  - `export interface InitiativesInput { held: HeldInput | null; needsYou: InitiativeGroupInput<NeedsYouCardInput>; inProgress: InitiativeGroupInput<InProgressCardInput>; folds: readonly InitiativeFoldInput[] }`
  - `InitiativesKit.toggleFold(element: HTMLElement, id: InitiativeFoldId): void`
- `src/plugins/managers/page/hub-sections.ts`:
  - `export type HubFoldId = InitiativeFoldId`
  - `export function isHubFoldId(arg: string): arg is HubFoldId` (moved here from `start.ts`)
  - `HubSectionsDeps` gains `managerTitleOf(ledger: string): string | null`, `now(): number` and `timers: Timers`
    (`src/contracts/ambient.ts`)

Decisions:
- **Buckets.** Each card lands in at most one, in ledger order (the order `initiativesOf` gives):
  - Needs you: `needsYou(card)`. Reason `unrouted` when `card.unrouted`, else `card.waits.kind`.
  - In progress: `card.open` and not `needsYou(card)`, so `new`, `routed` and `in progress` cards that wait on
    nothing. A card with no live worker shows with no worker line.
  - At token reset: `state === 'parked'` and `until === 'reset'`.
  - Parked: `state === 'parked'` and `until !== 'reset'`.
  - Done today: `state === 'done'` and `closed !== null && closed >= since`. `updated` is not the close time: every
    event moves it, and a done card still gets `link` and `unlink` events (04's `CardLinks.forget` unlinks a card
    when its worker row closes), so `closed` (02, 03) is the fact this bucket reads.
  - Never shown: a `captured` card that is not `unrouted`, `dropped`, `moved`, and done before `since`.
- **A card's workers** are `card.rows` kept to the manager's own present worker rows (`workersOf`), in `rows` order.
  `owner` is no longer read by the hub. A row of another manager, or a closed one, is dropped.
- **"Today"** is local: `since = localMidnightOf(deps.now())`, the start of the local calendar day holding `now`
  (`new Date(now)` with `setHours(0, 0, 0, 0)`). `nextLocalMidnightOf(now)` is the start of the next local day, built
  from the date parts (`new Date(y, m, d + 1)`), so a DST day still lands on midnight.
- **Midnight redraw.** `createHubSections` arms one `deps.timers` timer for `nextLocalMidnightOf(now) - now` ms while
  any drawn section's Done today fold holds a card, and clears it once none does and at `dispose`. One `rearm()`
  decides it, run at the end of each `draw`, at each holder's dispose (`buildOf`'s dispose) and at `dispose`: it
  counts the Done today cards of every section still drawn, from the model of its last drawn input (a hidden holder,
  a non-manager, counts none), arms the timer when the count is above 0 and none is pending, and clears it when the
  count is 0. When it fires it redraws every section (`changed`), whose draws re-arm or clear it. With no such fold no timer is pending, so
  `workerLine_Running_TicksWithoutLogging`'s `timers: 0` stays true.
- **Reason chip text**, pinned in `hub-sections.ts` as `REASON_TEXTS: Record<NeedsYouReason, string>`:
  `answer` → `Answer`, `review` → `Review`, `input` → `Input`, `pick` → `Pick now or backlog`, `install` →
  `Install`, `unrouted` → `Unrouted`.
- **From line.** A card with `origin` gets `from` = `from <title>`, the title being
  `deps.managerTitleOf(origin.ledger)`, else `origin.ledger` itself. `start.ts` implements `managerTitleOf` from the
  `managers.domains` slot: the title (`titleOf`) of the first manager row whose domains name the ledger, else null.
  `domains.on` now also calls `hub.changed()`.
- **Card id** shown is the item part of `Initiative.id`: the text after its last `/`, the whole id when it has none
  (`I52`). `title` is `initiative.title ?? initiative.text`, `request` is `initiative.text` (the tooltip), and
  `waitsText` is `initiative.waits?.text ?? null`.
- **Group and fold titles** (pinned): `Needs you`, `In progress`; folds in this order with ids and titles
  `reset` · `At token reset`, `parked` · `Parked`, `done` · `Done today`. Each fold's `items` are its cards' titles.
- **Summary** stays `<n> need you`, n being the stop hold (one) plus the Needs you cards; null at 0.
- **Log text** (pinned): `<n> need you, <m> in progress, <a> at token reset, <p> parked, <d> done today`.
- **Stop hold** draws first, as today, above Needs you.
- **Fold command.** `start.ts`'s `toggleHubFold` uses `isHubFoldId` and throws `no fold <arg>: reset, parked, done`
  for any other arg. Its manifest label becomes `open or fold an Initiatives fold`, and the manifest's comment above
  the commands names all three folds.
- **Demo step** (`managers.section`): its sample initiatives cover every group, built with the step's clock so Done
  today holds one. Pinned samples, in this order (worker 1 and 2 = the boss's first two worker rows, omitted from
  `rows` when absent):
  - `I52` `Retro build: stop-hook check`, `offered`, waits `pick`, origin ledger `agent-learning`
  - `I29` `Enforced board plan`, `in progress`, waits `review`, rows [worker 1]
  - `I47` `Install the app 1.77.0`, `routed`, waits `install`
  - `I53` `Check the nightly build logs`, `captured`, unrouted
  - `I48` `Worker status fix`, `in progress`, no waits, rows [worker 1]
  - `I31` `Follow-up rules revisit`, `routed`, no waits, rows [worker 2]
  - `I40` `Queue the weekly retro`, `parked`, until `reset`
  - `I41` `Theme the settings page`, `parked`
  - `I45` `Wake rule fix`, `done`, `closed` at the step's `now`
  - `I19` `Old capture fix`, `done`, `closed` the day before (shows in no fold)

  Each sample's `id` is the card id in the demo manager's ledger (`<ledger>/I52`), so the card shows `I52`.

  Its caption's last sentence becomes: `A manager's hub lists what needs you, each with why, then the work in
  progress with the workers on it, then the folds At token reset, Parked and Done today.`

Look target:
- Reference: [ref-initiatives-section.png](ref-initiatives-section.png) in this plan folder (today's section, captured
  from the live app at 1x with the hub 500 px wide), and [ref-managers-section.png](ref-managers-section.png) for the
  hub around it.
- Approved mock: option 1 of form 1797279012-f875d031, a grouped list in today's style. Its layout, top to bottom:
  - The stop hold group, unchanged, while one is up.
  - `Needs you` head: today's group head (label in `fg-secondary` semibold `text-12`, count beside it in
    `fg-tertiary`). Under it a card per item, in today's card box (`block-background`, subtle border, `radius-md`).
    Line one: the id (`--wg-font-mono`, `text-12`, `fg-tertiary`), the title taking the rest of the line (one line,
    ellipsis), then the reason chip at the right, an amber `kit.tag(…, reasonText, 'warning')`. Under it, inside the
    card, a quiet `text-12` line `from <title>` for a relayed card, then the waits text when it has one.
  - With no hold and no Needs you card, the dim `Nothing needs you` line stands in the Needs you place.
  - `In progress` head, same style. Each card: line one the id and title; under it a row per worker, as today's
    worker row (status dot, worker title, the worker's step chip from `workerChip`, a click running
    `sessions.selectRow`).
  - The folds, each on its own dim row (`▸`/`▾` chevron, `<title> · <count>`), stacked, each left out at 0, folded
    at first; an open fold lists its cards' titles right under its own row.
  - A group with no items draws no head.

Look sign-off — the first real render, before the rest of the task:
1. Build the layout contract, `layout.js`, `layout.css`, the model and the demo samples first, with `npm run
   typecheck` passing.
2. Render it with the app's drive tooling (read `.agents/skills/drive/SKILL.md` in the app worktree): start a drive
   run, set the hub 500 px wide as the reference was captured, go to the demo step `managers.section` (`demo.goTo`
   with arg `managers.section`), and `screenshot initiatives-section` on the Initiatives section's element at 1x.
   Read the PNG against the look target above, then `quit` the run.
3. Stop and report the render's path. `wigley:make`'s main agent sends the user a look sign-off form
   (`auri:forms`) showing the reference and the render side by side. On a requested change, revise the layout and
   render again; build nothing else until the user approves.
4. After approval: the tests, the timer, `start.ts` and the manifest. The changelog entry is task 13's.

GIVEN a manager with a card offered from `agent-learning`, which a manager row titled `Agent Learning` holds,
WHEN the hub draws THEN the card sits under Needs you with the chip `Pick now or backlog` and the line
`from Agent Learning`.
GIVEN a routed card linked to rows `w2` and `w9`, where `w9` is no worker of this manager, WHEN the hub draws THEN
it sits under In progress with `w2`'s worker row alone.
GIVEN a `captured` card that is not unrouted WHEN the hub draws THEN it shows nowhere and counts in no number.
GIVEN a card closed at 23:59 yesterday and one closed at 00:00 today WHEN the hub draws THEN Done today counts one.
GIVEN a card closed yesterday whose worker row closed today (an `unlink` moved its `updated`) WHEN the hub draws THEN it is not in Done today.
GIVEN Done today holds a card WHEN local midnight passes THEN the hub redraws and Done today counts zero, and no
timer stays pending.
GIVEN `toggleHubFold` with arg `reset` on `m1` WHEN it runs THEN only `m1`'s At token reset fold opens.

Tests:
- `initiativesModel (<case>)` in `initiatives-model.test.ts`, the existing table rewritten to the new buckets
  (the `needsYou` describe there is 03's). Each row asserts the whole model as ids per bucket, with workers
  `[w1, w2]` and `since` = `new Date(2026, 11, 14).getTime()`:

  | case | cards | expected |
  |---|---|---|
  | each reason | routed waits review, offered waits pick, captured unrouted, in progress waits install | needsYou review, pick, unrouted, install |
  | hidden capture | captured, unrouted false | every bucket empty |
  | workers from rows | in progress rows `[w2, w9, w1]` | inProgress workerRowIds `[w2, w1]` |
  | open, no worker | new, routed, no rows | inProgress, each `[]` |
  | parked split | parked until reset, parked until null | atReset one, parked one |
  | done today edge | done `closed` at `since`, done `closed` at `since - 1`, dropped | doneToday the first |
  | done yesterday, unlinked today | done `closed` at `since - 1`, `updated` after `since` | doneToday empty |
  | ledger order | mixed states in each bucket | each bucket in input order |

- `localMidnightOf_And_Next (<case>)` in `initiatives-model.test.ts`, rows built with the local `Date`
  constructor so they hold in any time zone: 2026-12-14 15:30 → 2026-12-14 00:00 and 2026-12-15 00:00; exactly
  2026-12-14 00:00 → itself and 2026-12-15 00:00.
- `hubSections_Initiatives (<case>)` in `hub-sections.test.ts`: the table's `lineTexts` reader learns the new card
  shape (`card <id> <title> [<chip>] (<tooltip>)`, then `from …`, `line …`, `worker …` rows, and a fold row with
  its items). The fakes gain `managerTitleOf`, `now` and fake `timers`. Rows:
  - a manager draws Needs you, In progress and the folds, with summary and the pinned log line
  - every reason chip's pinned text, one card per reason
  - the from line with a manager title, and with the ledger name when `managerTitleOf` is null
  - a held manager: the hold first, counted once
  - nothing needs you: the empty line, then In progress
  - a hidden capture neither drawn nor counted
  - toggle opens one fold of one session, one row per fold id
  - midnight: Done today holds a card, the timer fires at `nextLocalMidnightOf`, the redraw counts zero and no timer
    is pending
  - rearm: the section first draws with no done card (no timer); an initiatives change brings a card closed today
    (the timer is armed); the last holder disposes (no timer pending)
  - kept as they are: no manager draws nothing, tag then untag, an initiatives change redraws, the worker row's click
    runs `sessions.selectRow`, a redraw disposes chips, dispose disposes them (and clears the timer)
- `initiatives_DrawsEachGroupAndFold (<case>)` in `layout.test.ts`, its rows rewritten: a Needs you card (id,
  title, `warning` tag, from line, waits line, tooltip); an In progress card (id, title, worker rows with dot,
  title, chip, click); folds stacked, each open one's items under its own row; the empty line; a zero-count fold
  and an empty group left out; the hold first. The fake kit gains `tag`.
- `start.test.ts`:
  - `toggleHubFold_WithATarget_FlipsOnlyThatSessionsFold` becomes a table over `reset`, `parked` and `done`, plus a
    row where an unknown arg throws `no fold x: reset, parked, done`
  - `initiativesHub_MatchesOnlyTheManagersWorkers` matches by `rows`, not `owner`
  - new `initiativesHub_FromLineFollowsTheDomains`: the from line names the manager row whose `managers.domains` key
    holds the origin ledger, and follows a later change of that slot

Done when: compiles (`npm run typecheck`); the user approved the look in the sign-off form; the test gate runs the
tests above. The live check with real ledgers and a real worker is task 14's.

Commit: one commit for the group, after the look sign-off

## Proof

Commit f22071600 · proof: Diff read; typecheck passes; look signed off by the user in form 1797299377-73d29cfc (choice 1, after one manager send-back) against ref-initiatives-section.png · concerns: demo step's first beat runs before the worker rows exist, so the render needed a reset and step back; docs/features/managers/design.md:432 paraphrases the old Held-messages line (task 13)
