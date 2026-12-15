# 06 — Completion notice and form cards

Status: done
Type: Batch
Rung: hard · adds the forms `cards` input and `forms.cards` slot and the completion notice that 09 wires
Wave: 2 · Depends on: 03, 07 (both edit `src/plugins/managers/main/stop-gate.ts`; 07 changes the gate's nudge first)
Plan: [plan.md](plan.md)

Files (app):
- create `src/plugins/managers/main/completion-notice.ts` · test `src/plugins/managers/main/completion-notice.test.ts`
- create `src/plugins/managers/main/form-card-waits.ts` · test `src/plugins/managers/main/form-card-waits.test.ts`
- modify `src/plugins/managers/main/stop-gate.ts` · test `src/plugins/managers/main/stop-gate.test.ts`
- modify `src/plugins/managers/main/completion-check.ts` (its `CompletionCheckEvent` becomes an alias of `StopGateEvent`)
- modify `src/plugins/forms/contract.ts`
- modify `src/plugins/forms/main/round.ts` · test `src/plugins/forms/main/round.test.ts`
- modify `src/plugins/forms/main/tool-definitions.ts` · modify `src/plugins/forms/main/forms-tools.golden.txt`
- create `src/plugins/forms/main/round-cards.ts` · test `src/plugins/forms/main/round-cards.test.ts`
- modify `src/plugins/forms/main/start.ts`
- modify `agent-plugin/skills/forms/SKILL.md`

Consumes:
- `BoardWriter.apply(moves)` ← 03; `CardId`, `CardMove`, `CardWaits`, `Initiative` in
  `src/plugins/managers/contract.ts` ← 03
- `AgentFormPresenter`, `PresentedAgentForm` (`src/contracts/agent-forms.ts`), `KeyedSlotWriter`, `PluginLog`: in the
  tree

Produces:
- `src/plugins/managers/main/completion-notice.ts`:
  - `export interface CompletionNoticeDeps { initiative(card: CardId): Initiative | undefined; workerTitle(workerRow: string): string; post(managerRow: string, text: string): void; mark(managerRow: string): void; board: Pick<BoardWriter, 'apply'>; log: PluginLog; }`
  - `export interface CompletionNotice { result(workerRow: string, result: { text: string; pushed: boolean; managerRow: string | undefined; cards: readonly CardId[] }): Promise<void>; }`
    (09 reads the worker's manager and linked cards when the result's receipt arrives, before any await, and passes
    them in: a worker that closes while 09 reads its facts has its links forgotten by then)
  - `export function createCompletionNotice(deps: CompletionNoticeDeps): CompletionNotice`
  - `export function installNeededOf(text: string): string | null` (D4: the one reader of an install in a result; 09
    sets `BoardEvent.result.installNeeded` from it)
  - `export function completionText(labels: readonly string[], worker: string, resultText: string, install: string | null): string`
- `src/plugins/managers/main/form-card-waits.ts`:
  - `export interface FormCardWaitsDeps { isManager(rowId: string): boolean; initiative(card: CardId): Initiative | undefined; board: Pick<BoardWriter, 'apply'>; log: PluginLog; }`
  - `export interface FormCardWaits { changed(rowId: string, rounds: readonly RoundCards[]): void; forget(rowId: string): void; }`
  - `export function createFormCardWaits(deps: FormCardWaitsDeps): FormCardWaits`
- `src/plugins/managers/main/stop-gate.ts`: `export type StopGateEvent`, the union `CompletionCheckEvent` holds today
  (`turnStarted` with `turn`, `agentEvent`, `turnFinished`), which `StopGate.note` takes; stop-gate.ts and
  stop-gate.test.ts import nothing from `completion-check.ts` after this task
- `src/plugins/managers/main/completion-check.ts`: `export type CompletionCheckEvent = StopGateEvent` (a type import
  from `./stop-gate`), so one union exists until 09 deletes the file
- `src/plugins/forms/contract.ts`:
  - `Round.cards?: readonly string[]`: "the Initiatives card ids (`<ledger>/I<n>`) the form asks about, as the asking
    agent named them, duplicates dropped; absent for none. Outside the fingerprint and the body."
  - `export interface RoundCards { roundId: string; heading: string; cards: readonly string[]; }`
  - `export const formsCardsSlot: KeyedSlotKey<readonly RoundCards[], 'main', 'forms'> = { id: 'forms.cards', process: 'main', kind: 'keyed' }`:
    "each agents' round that names cards, keyed by its owner's row id, in show order, from when it shows to the user
    until it closes; a key with no rounds is deleted."
- `src/plugins/forms/main/round-cards.ts`: `export function withRoundCards<Body>(presenter: AgentFormPresenter<Round, Body>, cards: KeyedSlotWriter<readonly RoundCards[]>): AgentFormPresenter<Round, Body>`
- `ask_round` input `cards?: string[]` (plan.md File Structure)

Decisions:
- **How a result says an install is needed (D4).** The worker's final result has the manager rules' fixed labelled
  lines, one of them `You need to:` (worker-of-manager.md, written ahead, tells a worker to name an install there as
  an item starting `install`, such as `install Auri 1.79.0`). `installNeededOf` finds the first line whose trimmed
  text, less a leading `- ` or `* ` and `**` bold marks, starts with `You need to:` (any case); splits the rest on `;`;
  and returns the first item, trimmed, whose first word is `install` (any case, a whole word: `installer` does not
  count). Null when no line or no item does. There is no `Install needed:` line and no new `send_message` field.
- **When the notice posts**: `result` posts only when the worker has a manager (`managerRow`), at least one linked
  card (`cards`), and `pushed` is true (D2: every commit pushed). Any other result posts nothing and leaves the card in
  progress: the manager tells the user what the app cannot see and closes the card by hand once the push lands.
  Closing the cards is 04's `cardMovesOf`, not this module's.
- **One call per result message**: 09 calls `result` once per worker `result` message to its manager, across restarts
  (09 acts only on a message's first receipt for the manager); the module keeps no record of what it posted.
- **The route**: `tell_user` draws because the manager's agent called it (chat's `addMessageTool` draws that call as
  the manager's message); the app cannot make such a call. So `post` is chat's `notice` entry in the manager's chat
  (`ChatMainExports.notice`, added by 05, wired by 09 with tone `info`), and `mark` is the same `sessions.mark` call
  `tell_user` makes (`Message from <label>`, action `read it`). The line therefore draws as an app notice, not as the
  manager's own message: the settled Q3 notice (D18), not a new look question. Task 14 check 3 captures a still of it
  and checks it is still in the manager's chat after an app restart.
- **The completion line** (`completionText`), lines joined with `\n`:
  - `Finished: <label 1>; <label 2> — <worker title>.`
  - the first non-blank line of the result text, trimmed, cut to 200 characters with `…`; left out when the text has
    none
  - `An install card waits on you: <install item>.`, only when `installNeededOf` found one
  - a card's label is `<title, else its text cut to 60 characters with …> (<card id>)`, or the card id alone when
    `initiative(card)` is undefined
- **The install card** (this task owns it, D4): with an install item, one `BoardWriter.apply` of
  `[{ card: <first linked card>, kind: 'install', text: <install item> }]`, after the post and the mark, only when
  `initiative(<first linked card>)` is open or undefined (a card the app cannot read is written as asked, as the
  writer does). A card that is done, dropped, moved or parked gets no install card, and the notice leaves out its
  `An install card waits on you` line. 09 calls `result` before it applies the result's close, so the check reads the
  card as it stood before this result. A rejected `apply` is logged as
  `completion notice: install card from <card> not opened: <error>`.
- **Each step is guarded on its own.** `post`, `mark` and the install `apply` each run in their own `try`; a throw of
  `post` is logged `completion notice: not posted to <managerRow>: <error>`, a throw of `mark` is logged
  `completion notice: <managerRow> not marked: <error>`, and the later steps still run: the install card is the
  user's cue to install, so a lost chat line must not lose it. 03's writer runs
  `intake add <ledger> --request <item> --title <title> --route follow-up --source <card> --waits install <item> --actor app`
  (D1), so the new card waits `install` in that card's ledger.
- **Form cards**: forms validates `cards` and publishes `forms.cards`; it knows nothing of managers. `ask_round` takes
  `cards` from any session; `form-card-waits.ts` acts only on real manager rows, since a worker's forms move its cards
  through its row links (04).
  - Validation in `parseRound`, path `{ at: 'field', field: 'cards' }`: absent is none; a value that is not an array
    throws `cards must be a list of card ids such as managers/I29.`; an entry that is not a string matching
    `^[^/\s]+\/I[1-9][0-9]*$` throws `cards entry <1-based index> ('<value>') is not a card id such as managers/I29.`;
    `[]` is none. `ROUND_OWN_FIELDS` gains `cards`.
  - `withRoundCards` wraps the presenter inside the review hold, as `hold.presenter(withRoundCards(agentsShows.presenter, cardsWriter))`
    in `createForms`, so a round held for its manager's review before the user enters the slot only when it shows. On
    `show` of a round with cards it appends `{ roundId: form.formId, heading: form.form.heading, cards }` under
    `form.ownerSessionId`; on `close(formId)` it removes that round wherever it sits. Forms' start deletes every key
    of an earlier start, as it does for `forms.held`.
  - The returned-round builder in `round.ts` (the literal that returns `heading`, `overview`, `layout`, `items`,
    `bodyKeys`, `callouts`, `repeat`, `returned`) copies `cards` from the whole round when it has them, so a round a
    reviewer returns with callouts still names its cards when it shows to the user. Nothing else re-derives `cards`:
    it sits outside the fingerprint and the body.
  - `ask_round`'s schema property: `cards: { type: 'array', items: { type: 'string' }, description }` with the
    description `Manager sessions: the ids of the Initiatives cards this form asks the user about (<ledger>/I<n>, such as managers/I29). Each shows in the user's Needs you while the form is open with the user, until it is answered or cancelled. Other sessions leave it out.`
    The golden file updates with it.
  - `createFormCardWaits` keeps, per manager row, its open rounds and the waits text it last applied per card. On
    `changed(rowId, rounds)` the row's rounds are replaced; the target is each card the rounds of every tracked
    manager row name, the first round naming a card giving its heading. It applies one `BoardWriter.apply`:
    - a set, `{ card, kind: 'waits', waits: { kind: 'answer', text: <heading> } }`, for each target card it did not
      apply that text to, only when `initiative(card)` has no waits or waits `answer` with a text this module applied
      (or is undefined): a card that already waits on the user for another reason (a worker's `review`, an unrouted
      mark, an `install`, a `pick`) keeps that waits and already shows in Needs you;
    - a clear, `{ card, kind: 'waits', waits: null, clears: 'answer' }`, for each card it applied and no open round
      of any tracked manager row names any more; 03's no-op rule writes it only while the card still waits `answer`.
    No moves, no call. A non-manager row is ignored; `forget(rowId)` drops the row's rounds and clears the cards only
    that row's rounds named, as a `changed(rowId, [])` does. A rejected `apply` is logged
    (`form card waits: moves of <rowId> failed: <error>`) and the record still advances.
- **`StopGateEvent` has one home (D12).** This task defines it in `stop-gate.ts`, moving `CompletionCheckEvent`'s
  union there under the new name; 09 uses it and deletes `completion-check.ts`. No other task defines it.
- **`completion-check.ts` and its test stay** until 09, which removes their wiring from `start.ts` and
  `start.test.ts` and deletes them: deleting them here breaks `start.ts`'s and `start.test.ts`'s imports in this
  task's commit. This task removes stop-gate's only other import of the file, and replaces the file's own union with
  `export type CompletionCheckEvent = StopGateEvent`, so `start.ts` feeds one event type to both until 09.

GIVEN worker `row-w` linked to `managers/I29` titled `Dock fix` WHEN its result `Status: done\nYou need to: nothing\nCommits: a1b2 (pushed)`
arrives with `pushed` true THEN the manager's chat gets the notice
`Finished: Dock fix (managers/I29) — Dock worker.\nStatus: done` and the manager's row is marked
GIVEN the same result with `You need to: review the copy; install Auri 1.79.0` WHEN it arrives THEN the notice ends
`An install card waits on you: install Auri 1.79.0.` and the board gets one install move on `managers/I29`
GIVEN `pushed` false WHEN the result arrives THEN nothing is posted, marked or moved
GIVEN a manager's `ask_round` with `cards: ['managers/I29']` WHEN it shows to the user THEN `forms.cards` holds it
under the manager's row, and `managers/I29` waits `answer` with the form's heading; WHEN it is answered or cancelled
THEN the key goes and the waits clears

Tests:
- `completion-notice.test.ts` › `result_PostsOnlyForAPushedResultOfALinkedWorker` — rows:
  | given | manager | cards | pushed | posted to | marked | board moves |
  |---|---|---|---|---|---|---|
  | linked, pushed | `row-m` | `managers/I29` | true | `row-m`, the pinned two-line text | `row-m` | none |
  | not pushed | `row-m` | `managers/I29` | false | none | none | none |
  | no cards | `row-m` | none | true | none | none | none |
  | no manager | undefined | `managers/I29` | true | none | none | none |
  | with an install item | `row-m` | `managers/I29`, `managers/I30` | true | text ending `An install card waits on you: install Auri 1.79.0.` | `row-m` | `[{ card: 'managers/I29', kind: 'install', text: 'install Auri 1.79.0' }]` |
- `completion-notice.test.ts` › `result_AnInstallCardThatFailsIsLogged` — the board fake rejects; the post and mark
  still happen and the log holds `completion notice: install card from managers/I29 not opened:`.
- `completion-notice.test.ts` › `result_EachStepIsGuarded` — rows: (`post` throws: logged, `mark` and the install
  move still run); (`mark` throws: logged, the install move still runs).
- `completion-notice.test.ts` › `result_InstallCardOnlyForAnOpenCard` — rows: (`initiative(I29)` in progress: install
  move); (done: no install move, the notice has no install line); (undefined: install move).
- `completion-notice.test.ts` › `installNeededOf_ReadsTheYouNeedToLine` — rows: `'You need to: install Auri 1.79.0'`
  → `'install Auri 1.79.0'`; `'- **You need to:** review the copy; Install the app from main '` → `'Install the app from main'`;
  `'you NEED to: install x; install y'` → `'install x'`; `'You need to: nothing'` → null; `'You need to: run the installer'`
  → null; `'You need to: installer check'` → null; `'Install needed: x'` (no `You need to:` line) → null;
  `'Status: done\nYou need to: install x'` → `'install x'`.
- `completion-notice.test.ts` › `completionText_LabelsEachCard` — rows: a titled card; an untitled card whose text is
  70 characters (label cuts to 59 characters and `…`); an unknown card (id alone); two cards joined with `; `; a blank
  result text (no summary line); a 250-character first line (cut to 199 and `…`).
- `form-card-waits.test.ts` › `changed_SetsAndClearsAnswerWaits` — rows:
  | given | before | rounds now | moves |
  |---|---|---|---|
  | a form opens | none | `{ r1, 'Pick the dock', [I29] }` | I29 waits `{ answer, 'Pick the dock' }` |
  | it closes | I29 applied | none | I29 waits null, `clears: 'answer'` |
  | two forms name one card | none | r1 `[I29]` 'A', r2 `[I29, I30]` 'B' | I29 'A', I30 'B' |
  | one of them closes | I29 'A', I30 'B' | r2 `[I29, I30]` 'B' | I29 'B' |
  | nothing changed | I29 'A' | r1 `[I29]` 'A' | no `apply` call |
  | not a manager | none | r1 `[I29]` | no `apply` call |
  | the card already waits `review` | none; `initiative(I29)` waits `review` | r1 `[I29]` 'A' | no `apply` call |
  | another manager row's form still names it | row m1 r1 `[I29]` and row m2 r2 `[I29]` applied | m1 none | no clear of I29 |
  | `forget` of the row | I29 applied for m1 only | `forget('m1')` | I29 waits null, `clears: 'answer'` |
- `form-card-waits.test.ts` › `changed_AFailedApplyIsLoggedAndTheRecordAdvances` — the board fake rejects once; the
  next `changed` with the same rounds makes no call.
- `round-cards.test.ts` › `withRoundCards_HoldsEachShownRoundsCardsUntilItCloses` — rows: a round with cards shown
  (key set under the owner, not the showing session); a round with none (no write); two rounds of one owner (both, in
  show order); close of one (the other stays); close of the last (key deleted); close of an unknown id (no write);
  `show` and `close` still reach the inner presenter.
- `src/plugins/forms/main/round.test.ts`: rows added to the test that owns field validation: `cards` absent, `[]`,
  `['managers/I29', 'managers/I29']` (one kept), `'managers/I29'` (not an array), `['managers/29']`, `['I29']`, and
  `[7]`, each with the pinned problem text; a row that two rounds differing only in `cards` share a fingerprint; and a
  row that a round returned by its reviewer with callouts keeps its `cards`.
- `src/plugins/forms/main/mcp-wording.test.ts`: the golden file carries `cards` with its pinned description.
- `src/plugins/managers/main/stop-gate.test.ts`: its `CompletionCheckEvent` import becomes `StopGateEvent` from
  `./stop-gate`; no case changes.

Approach:
- `agent-plugin/skills/forms/SKILL.md`: one bullet beside the `wait` bullet: `ask_round` also takes an optional
  `cards` list: a manager session names the Initiatives cards (`managers/I29`) the form asks about, and each shows in
  the user's Needs you while the form is open, until it is answered or cancelled; other sessions leave it out.

Done when: `npm run typecheck` passes; `npm run lint` passes (its changelog step excepted until 13: plan.md § Tasks); the test gate runs
the tests above; the live checks
(the completion line in a manager's chat and its mark, an install card in Needs you, a manager form's card in Needs
you while open and gone once answered) are in task 14, Final verification.
Commit: one commit for the group.

## Proof

Commit d1cb60b01 · proof: Diff read: every Produces line present (completion-notice.ts, form-card-waits.ts, StopGateEvent in stop-gate.ts with the completion-check alias, Round.cards, RoundCards, formsCardsSlot, withRoundCards wired in the review hold, ask_round cards schema and golden); typecheck passes · concerns: kinds/registry.ts reserves cards as an args key and mcp-wording/round tests pinned field lists now naming cards (outside the file list); SKILL.md cards bullet placed after the first ask_round bullet since no wait bullet exists; AGENTS.md map rows for the new files left to 13; completion-text label rows tested through result()
