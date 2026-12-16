# 02 — Card closer: close a result's cards only when the work is done and owes nothing, and post no chat line

Status: not started
Type: Task
Rung: hard · adds the shared `finalResultFields` parser and the close rule that decide when cards close
Wave: 2 · Depends on: 01 (both edit `src/plugins/managers/main/start.ts`)
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/managers/main/result-cards.ts` (rename from `src/plugins/managers/main/completion-notice.ts`, with `git mv`)
- test `src/plugins/managers/main/result-cards.test.ts` (rename from `src/plugins/managers/main/completion-notice.test.ts`, with `git mv`)
- create `src/shared/final-result.ts` (move from `src/plugins/mailbox/main/final-result.ts`, with `git mv`)
- test `src/shared/final-result.test.ts` (move from `src/plugins/mailbox/main/final-result.test.ts`, with `git mv`)
- modify `src/plugins/mailbox/main/mailbox-service.ts`
- modify `src/plugins/mailbox/main/mailbox-tools.ts`
- modify `src/plugins/managers/main/start.ts`
- test `src/plugins/managers/main/start.test.ts`
- modify `src/plugins/managers/manifest.ts`
- modify `scripts/check-layers.mts`
- modify `AGENTS.md`
- modify `docs/features/managers/design.md`
- modify `CHANGELOG.md`

Trees:     wigley-ai-gui@silent-finishes

Consumes:
- `cardSync` in `src/plugins/managers/main/start.ts` (the tree holds them)
- `resultPushed(workerRow)` and `isAllPushed(facts)` in `src/plugins/managers/main/start.ts` (the tree holds them)
- `CardSync.event` and `CardSync.isLedgerHeld` in `src/plugins/managers/main/card-sync.ts` (the tree holds them)

Produces:
- `export const FINAL_RESULT_LABELS` (unchanged) in `src/shared/final-result.ts`
- `export type FinalResultLabel = (typeof FINAL_RESULT_LABELS)[number]` in `src/shared/final-result.ts`
- `export function finalResultRefusal(body: string): string | null` (unchanged) in `src/shared/final-result.ts`
- `export function finalResultFields(text: string): ReadonlyMap<FinalResultLabel, string>` in `src/shared/final-result.ts`
- `export function createResultCards(deps: ResultCardsDeps): ResultCards` in `src/plugins/managers/main/result-cards.ts`
- `export interface ResultCards { result(workerRow: string, result: { text: string; managerRow: string; cards: readonly CardId[]; close: boolean }): Promise<void> }` in `src/plugins/managers/main/result-cards.ts`
- `export function installNeededOf(text: string): string | null` in `src/plugins/managers/main/result-cards.ts`
- `export function closesCards(text: string): boolean` in `src/plugins/managers/main/result-cards.ts`

Decisions:
- **The move.** `src/plugins/mailbox/main/final-result.ts` moves to `src/shared/final-result.ts`, and its test moves beside it. Fix every importer: `mailbox-service.ts` (`finalResultRefusal`), `mailbox-tools.ts` (`FINAL_RESULT_LABELS`), the moved test, and `result-cards.ts`. The moved test's `the pinned worker rules` block reads `agent-plugin/rules/worker-of-manager.md`: fix its relative path for the new folder. No other file imports it (grep `final-result'` under `src` and `scripts` at plan time). `scripts/check-layers.mts` names the old test path in the `mailbox` sublayers (the exemption that lets it read `worker-of-manager.md` with `node:fs`): move that exemption to the moved test's path, in the shape the file uses for a `src/shared` test, with layers `['src/shared']`, and drop the empty `mailbox` entry if nothing else is left in it.
- **`finalResultFields(text)`.** For each label in `FINAL_RESULT_LABELS`, the first line whose `trimStart()` starts with that label gives the value: the rest of that line after the label, with every `**` removed, trimmed. A label no line starts is not in the map. The line rule is the same as `finalResultRefusal`'s `startsALine`, so a result the mailbox let through has every label. A value is one line only. Lines split on `\n`, and a trailing `\r` is trimmed with the value.
- **`installNeededOf(text)`** reads the `You need to:` value from `finalResultFields`, splits it on `;`, trims each item, and returns the first item whose first word is `install` (case-insensitive); null when the label is absent or no item is. Remove its own line scan and the `YOU_NEED_TO`, `BOLD_MARKS` and `LIST_MARK` patterns. A label after a list mark (`- You need to: …`) no longer counts, as `finalResultRefusal` already refuses such a result.
- **`closesCards(text)`** is true when all of these hold, and false otherwise:
  - the `Status:` value's first whitespace-delimited word, with `**` marks and trailing punctuation removed, is `done` (case-insensitive; `done — <outcome>`, `done.` and `done` alone all count)
  - Labels are matched exactly, at a line start, as `finalResultRefusal` matches them: a result with a bold or case-variant label is refused at send, so dropping the old `/i` label match and `BOLD_MARKS` label handling changes nothing for a result that reached the manager
  - the `You need to:` value, with one trailing `.` removed, is `nothing` (case-insensitive), or every `;` item of it has `install` as its first word
  An absent label or an empty value is false.
- **Pushed.** `closesCards` reads the text alone. The pushed rule stays where it is: `resultPushed` in `start.ts`, over `isAllPushed(facts)`. A result closes cards only when both are true. (plan.md, Design Overview)
- **`createResultCards`** is `createCompletionNotice` without the chat line:
  - `ResultCardsDeps`: `isStopping()`, `sync: Pick<CardSync, 'event' | 'isLedgerHeld'>`, `log`. Remove `initiative`, `workerTitle`, `post` and `mark`. The row mark went with the app's line: `tell_user` marks the row when the manager tells the user.
  - It sends each card's `close` event with the result text as evidence, as now.
  - `result(workerRow, {text, managerRow, cards, close})`: `close` says whether the cards close. With `close` true it sends each close and opens the install card once, on the first card whose close is written (on its first try, or on a later try when no close was written on a first try), as today. With `close` false it sends no close and opens the install card at once when `installNeededOf` reads an item; it needs no card for that. It opens none while `isStopping()` is true. `resultHeard` passes `cards` as `closing` (the cards no other open row works on), as today; with `close` false the install card opens even when `closing` is empty, since the user hears of every install (managers/D42).
  - Remove `completionText`, `cardLabel`, `postFinished`, `LABEL_MAX` and `SUMMARY_MAX`. Log lines start `result cards:` (was `completion notice:`).
- **`resultHeard` in `start.ts`.** Keep each guard it has today, in order. After it reads the worker's cards and before it reads the facts, it returns when `closesCards(message.body)` is false and `installNeededOf(message.body)` is null, with the log line `result of <worker title>: cards left open: not done or owes the user`. Then it reads `resultPushed` as now, and calls `resultCards.result(…)` in place of `completionNotice.result(…)`, with `close: closesCards(message.body)`; when `close` is false it logs the same line. Rewrite its comment: a linked worker's `result` to its real manager, at the manager's first receipt of it, closes its cards when the result is done, owes the user nothing beyond installs, and is pushed.
- **Results that stay open.** A `partial` or `blocked` result, a result whose `You need to:` names anything but installs (a `/clear`, a push approval, a check), and a result with an unpushed commit close no card. A pushed result whose `You need to:` names an install still opens the install card when its cards stay open (managers/D42: the user hears of every install); an unpushed one opens none, since an install builds from main. The manager closes those cards by hand (`agent-plugin/rules/manager.md` § States).
- **`markManager`.** Its comment drops "or the app's completion notice"; `tell_user` is its one caller.
- **Docs in this group.**
  - `src/plugins/managers/manifest.ts`: the plugin comment drops "posts a completion notice in the manager's chat when a linked worker's pushed result closes a card" and says the app closes a linked worker's cards on a done, pushed result that owes the user nothing beyond installs.
  - `AGENTS.md`, the managers paragraph: replace the completion notice clause (`completion-notice.ts`) with a `result-cards.ts` clause (sends each card's `close` on a done, pushed result whose `You need to:` holds only installs or `nothing`, and opens the install card on the first written close, none while the app stops; it posts nothing to chat). `AGENTS.md` names no label parser today, so the move adds no line there.
  - `docs/features/managers/design.md`: rename § The completion notice and install cards to § Result cards and install cards, and rewrite it to this behaviour. Fix the line in the overview list (line 15 at plan time), the `written` row of the outcomes table, the card-sync paragraph that names the completion notice, the event table rows for a pushed `result` and an `install` item, `installNeededOf`'s file name, and every other passage naming the completion notice (`grep -n -i "completion"`, then each hit about the app's own completion post: lines 278, 942–944, 952–953 and 1237–1239 at plan time, re-verify; hits about task 01's completion check stay).
  - `CHANGELOG.md`, `## Unreleased` › `### Changed`: one line saying the app no longer posts a "Finished" line in a manager's chat, and closes a worker's cards only on a result that is done, pushed and owes you nothing beyond an install.
- **Demo and sample data.** At plan time no demo step or page sample holds a completion line: `grep -rni completion src/plugins/managers src/plugins/mailbox/page` finds only `completion-notice.ts`, its test, `start.ts` and the `manifest.ts` comment. Re-run that grep after the change; it must find no `completion notice` or `completionText` outside the docs written ahead.

Pinned values:
- Log line: `result of <worker title>: cards left open: not done or owes the user`
- The `Status:` word that closes: `done`. The `You need to:` value that owes nothing: `nothing`.

GIVEN a linked worker's result `Status: done — …` with `You need to: nothing` and all commits pushed WHEN the manager's first receipt of it is heard THEN each card's `close` is sent with the result as evidence, and chat gets no notice
GIVEN a result with `Status: partial — …` and `You need to: nothing` WHEN the receipt is heard THEN no `close` and no install card is sent
GIVEN a pushed result with `Status: partial — …` and `You need to: install the app; /clear the worker` WHEN the receipt is heard THEN no `close` is sent and the install card `install the app` opens
GIVEN a done, pushed result with `You need to: install the app` WHEN the receipt is heard THEN the card closes and the install card `install the app` opens

Tests:
- Fixtures in `start.test.ts`: `RESULT_TEXT` and `INSTALL_TEXT` become full final results (every label of `FINAL_RESULT_LABELS`), `Status: done — Fixed the login.`, with `You need to: nothing` and `You need to: install the app`. Add `PARTIAL_TEXT` (`Status: partial`), `BLOCKED_TEXT` (`Status: blocked`), `PUSH_OWED_TEXT` (`Status: done`, `You need to: approve the push to main`) and `CLEAR_OWED_TEXT` (`Status: done`, `You need to: /clear the worker`). The `closeArgs` evidence follows the fixture text.
- `start.test.ts`, `boardWiring_MovesCards: $given`: every row drops its `notices` field, so each row asserts chat got no notice. Remove the `completionText` import. Add these rows:
  - a done, pushed result → `close` written (the existing `a pushed result's first receipt` row covers it with the new fixture)
  - a partial result, pushed → no writes
  - a blocked result, pushed → no writes
  - a done result that owes a push approval, pushed → no writes
  - a done result that owes a /clear, pushed → no writes
  - a done result that owes only an install, pushed → `close` and the install card (the existing `a pushed result naming an install` row covers it with the new fixture)
  - the existing `an unpushed result` row stays, with the new `RESULT_TEXT`
  - a partial result owing `install the app; /clear the worker`, pushed → no `close`, the install card `install the app` opens
  - the same result, unpushed → no writes
- `result-cards.test.ts` (the renamed `completion-notice.test.ts`): remove the rows that assert chat lines, posts and marks, `result_OpensNoInstallCardWhileStopping` keeps its install assertion only, the `fail: 'post' | 'mark'` table is removed, and the `installNeededOf` table keeps its rows with labels at a line start; its `'you NEED to: install x; install y'` row becomes `'You need to: install x; install y'`, since a case-variant label is refused at send and `finalResultFields` matches labels exactly. Add `result_WithoutClose ($given)`: `close: false` with an install item → the install card opens and no close is sent; `close: false` with an install item while `isStopping()` → no writes; `close: false` with `You need to: nothing` → no writes. Add one table `closesCards_ReadsStatusAndYouNeedTo ($given)`, rows:
  - `Status: done — x` / `You need to: nothing` → true
  - `Status: done` / `You need to: nothing.` → true
  - `Status: **done** — x` / `You need to: nothing` → true
  - `Status: done — x` / `You need to: install Auri 1.94.0` → true
  - `Status: done — x` / `You need to: install A; install B` → true
  - `Status: done — x` / `You need to: install A; /clear the worker` → false
  - `Status: done — x` / `You need to: approve the push` → false
  - `Status: partial — x` / `You need to: nothing` → false
  - `Status: blocked — x` / `You need to: nothing` → false
  - no `Status:` line → false
  - `Status: done — x`, no `You need to:` line → false
  - `Status: done — x` / `You need to:` with an empty value → false
- `src/shared/final-result.test.ts` (moved): keep its rows, and add `finalResultFields_ReadsEachLabelsLine ($given)`, rows:
  - a full result → each label maps to its line's value, trimmed
  - a label line indented → read
  - a value with `**` marks → read without them
  - a label twice → the first line's value
  - a missing label → absent from the map
  - CRLF line ends → no `\r` in a value

Premises the check reads:
- `src/plugins/mailbox/main/final-result.ts` has exactly three importers: `mailbox-service.ts`, `mailbox-tools.ts` and `final-result.test.ts`; no page or `scripts/` file imports it. `scripts/check-layers.mts` names its test's path in an exemption (above).
- `resultHeard` in `start.ts` reads the worker's cards before the facts and calls `completionNotice.result` only when `resultPushed` is true.
- `chat.notice` has no caller in the managers main part but the completion notice's `post` dep.
- `markManager` has two callers: the `tell_user` tool and the completion notice.
- No demo step (`src/plugins/managers/main/demo-steps.ts`) or mailbox page sample holds a completion line or calls `completionText`.
- The `boardWiring_MovesCards` harness compares `notices: row.notices ?? []` with the recorded notices, so a row with no `notices` field asserts that none were posted.
- `RESULT_TEXT` (`'Fixed the login.'`) and `INSTALL_TEXT` hold no `Status:` line today, so every row that expects a close needs the new fixtures.

Done when: `npm run typecheck` passes; the test gate runs the tests above; `grep -rn "completion-notice\|completionText\|mailbox/main/final-result" src scripts` prints nothing. Live checks defer to [Final verification](06-final-verification.md).
Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `src/plugins/managers/main/completion-notice.ts` and its test exist to `git mv` to `result-cards.ts` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/completion-notice.ts`, `src/plugins/managers/main/completion-notice.test.ts` present at 0862f9020 |
| `src/plugins/mailbox/main/final-result.ts` and its test exist to move to `src/shared/` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/mailbox/main/final-result.ts` 1–22, `src/plugins/mailbox/main/final-result.test.ts` |
| `final-result.ts` has exactly three importers: `mailbox-service.ts` (`finalResultRefusal`), `mailbox-tools.ts` (`FINAL_RESULT_LABELS`), the test; no page or `scripts/` file imports it | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/mailbox/main/mailbox-service.ts` 20, `src/plugins/mailbox/main/mailbox-tools.ts` 24, `src/plugins/mailbox/main/final-result.test.ts` 3; no other import under `src`, `scripts`, `agent-plugin` |
| `scripts/check-layers.mts` holds the old test's exemption in a `mailbox` entry with nothing else in it; a `src/shared` test exemption is a `CORE_LAYERS` key with `layers` and `packages: ['node:']`, so the moved test fits `'src/shared/final-result.test.ts': { layers: ['src/shared'], packages: ['node:'] }` and the Done-when grep then prints nothing | wigley-ai-gui@silent-finishes | tree | holds | `scripts/check-layers.mts` 249–257 (the `mailbox` entry of `PLUGIN_EXTRAS`, only the `final-result.test.ts` sublayer, with its `node:fs` comment); 476–487 (`CORE_LAYERS`: `'src/shared'` has `packages: []`; `'src/shared/agent-plugin.test.ts'` is the shared-test shape, with a comment line, layers listing `src/shared` itself); the test imports only `node:fs`, `vitest` and `./final-result` (`src/plugins/mailbox/main/final-result.test.ts` 1–3), so `['src/shared']` covers it; plugins with no `PLUGIN_EXTRAS` entry exist (`agent-commands`, `board`, …), so dropping the empty `mailbox` entry is allowed; `scripts/check-layers.mts` is now in Files |
| The moved test's `the pinned worker rules` block reads `agent-plugin/rules/worker-of-manager.md` by a relative path to fix | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/mailbox/main/final-result.test.ts` 62–67: `'../../../../agent-plugin/rules/worker-of-manager.md'` with `import.meta.url`; file exists |
| `FINAL_RESULT_LABELS` and `finalResultRefusal` with `startsALine` (`trimStart().startsWith(label)`) are the shapes `finalResultFields` mirrors | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/mailbox/main/final-result.ts` 1–22 |
| A result the mailbox lets through to a manager has every label at a line start (`finalResultRefusal` gates worker results), so a list-marked label is already refused | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/mailbox/main/mailbox-service.ts` 283–289: `isWorkersResult ? finalResultRefusal(request.body)` |
| `installNeededOf` has its own line scan with `YOU_NEED_TO`, `BOLD_MARKS`, `LIST_MARK` to remove | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/completion-notice.ts` 10–13, `installNeededOf` near the end |
| The `installNeededOf` table keeps its rows with labels at a line start, its `'you NEED to: install x; install y'` row becoming `'You need to: install x; install y'` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/completion-notice.test.ts` 548–567: the case-variant row at 560 is the only line-start row a case-sensitive `finalResultFields` would read null; the rewritten row reads `install x`. The list-marked row at 557 (`- **You need to:** …`) has no label at a line start, so it goes under the same rule |
| `completionText`, `cardLabel`, `postFinished`, `LABEL_MAX`, `SUMMARY_MAX` exist to remove; log lines start `completion notice:` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/completion-notice.ts` 7–8, 44–83, 199–227 |
| `CompletionNoticeDeps` holds `initiative`, `workerTitle`, `post`, `mark`, `isStopping`, `sync: Pick<CardSync, 'event' \| 'isLedgerHeld'>`, `log` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/completion-notice.ts` 15–24 |
| Today the install card opens once, on the first written close (first try or a later try), none while `isStopping()` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/completion-notice.ts` 85–127: `installOwed` cleared on the first `post`, `deps.isStopping() ? null : install` |
| `CardSync.event` and `CardSync.isLedgerHeld` exist in `card-sync.ts` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/card-sync.ts` 47–52, 588–592 |
| `CardId` is exported from the managers contract for `ResultCards` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/contract.ts` 45 |
| `cardSync` exists in `start.ts` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 943 |
| `resultPushed(workerRow)` and `isAllPushed(facts)` exist in `start.ts` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 202–210, 1661–1680 |
| `resultHeard` reads the worker's cards before the facts and calls `completionNotice.result` only when `resultPushed` is true | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 1684–1736: `cardSync.cardsOf` 1717, `resultPushed` 1721, `if (isStopped \|\| !pushed) return`, `completionNotice.result` 1731 |
| `resultHeard` has a comment to rewrite and is wired to `mailbox.receipt` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 1682–1683, 1737–1739 |
| `chat.notice` has no caller in the managers main part but the completion notice's `post` dep | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 1644 is the only `.notice(` under `src/plugins/managers/main` |
| `markManager` has two callers: the `tell_user` tool and the completion notice; its comment names "the app's completion notice" | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 1412–1417, 1423, 1645 |
| `tell_user` marks the manager's row | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/tell-user-tool.ts` 43, 73 |
| No demo step (`demo-steps.ts`) or mailbox page sample holds a completion line or calls `completionText`; the plan-time `completion` grep finds only `completion-notice.ts`, its test, `start.ts`, `manifest.ts` | wigley-ai-gui@silent-finishes | tree | holds | `git grep -il completion` over `src/plugins/managers src/plugins/mailbox/page` lists exactly those four files |
| `boardWiring_MovesCards` compares `notices: row.notices ?? []`, so a row with no `notices` field asserts none posted | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.test.ts` 4772, 5607, 5667, 5685 |
| `start.test.ts` imports `completionText` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.test.ts` 92 |
| `RESULT_TEXT` is `'Fixed the login.'` and `INSTALL_TEXT` holds no `Status:` line | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.test.ts` 1516–1517 |
| `closeArgs` builds a close with the fixture text as evidence | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.test.ts` 1413 |
| Rows `a pushed result's first receipt`, `a pushed result naming an install`, `an unpushed result` exist in `boardWiring_MovesCards` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.test.ts` 5179, 5191, 5464 |
| `completion-notice.test.ts` has `result_OpensNoInstallCardWhileStopping` (asserts posts, marks, steps), a `fail: 'post' \| 'mark'` table, and an `installNeededOf` table | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/completion-notice.test.ts` 358–378, 381–383, 548–567 |
| `manifest.ts`'s plugin comment says it "posts a completion notice in the manager's chat when a linked worker's pushed result closes a card" | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/manifest.ts` 33–34 |
| `AGENTS.md`'s managers paragraph holds a `completion-notice.ts` clause | wigley-ai-gui@silent-finishes | tree | holds | `AGENTS.md` 736: "the completion notice (`completion-notice.ts`: sends the `close` … none while the app stops)" |
| `AGENTS.md` names no label parser, so the move adds no line there | wigley-ai-gui@silent-finishes | tree | holds | `git grep -i "final.result\|finalResult\|FINAL_RESULT" 0ce0e0989 -- AGENTS.md` finds nothing |
| `design.md` has § The completion notice and install cards, overview line 15, a `written` outcomes row, a card-sync paragraph naming the notice, event-table rows for a pushed `result` and an `install` item, and `installNeededOf`'s file name | wigley-ai-gui@silent-finishes | tree | holds | `docs/features/managers/design.md` 15–16, 241, 268–278, 341, 343, 392–411 (407 names `completion-notice.ts`) |
| The design.md spots listed, with the re-verify grep, are every place design.md names the completion notice | wigley-ai-gui@silent-finishes | tree | holds | `docs/features/managers/design.md` after the rebase: 15, 241, 275–278 (card-sync paragraph, 278 "one completion line"), 341, 343, 393–408, 942–944 ("The app's completion notice … exceptions"; "Telling the user: the app posts a card's completion itself"), 952–953 ("No completion check … the app posts the completion notice itself"), 1237–1239 ("The app posts completion"). The task's plan-time numbers 940–942, 950–951, 1235–1237 sit 2–3 lines low now; the task says re-verify. Lines 944, 952 and 1237 hold "completion" without "completion notice", so the task's grep alone misses them, but its line ranges name them |
| `CHANGELOG.md` has `## Unreleased` › `### Changed` | wigley-ai-gui@silent-finishes | tree | holds | `CHANGELOG.md` 7, 14 |
| `agent-plugin/rules/manager.md` § States says the manager closes cards the app leaves open by hand | wigley-ai-gui@silent-finishes | tree | holds | `agent-plugin/rules/manager.md` 332–339: **States** is step 3 of § Intake (a bold item, not a section); "the card stays `in progress` until you close it yourself once the push lands" |
| managers/D42: the user hears of every install | world | world | holds | `~/wigley-agents/domains/managers/ACTIVE.md` 256: D42 tracks each install or restart as an initiative waiting on the user |
| Task 01 leaves `resultHeard`, `completionNotice` wiring and `markManager` as the tree holds them (02 consumes no 01 output) | plan | sibling | holds | `01-completion-check.md` Files and Decisions: its `start.ts` edits are the completion check wiring and `forgetTurns` only |

## Proof
