# 04 — Decisions block in the form hand-off

Status: done
Type: Task
Rung: deep · runs outside programs in parallel under an abort signal and a deadline, and merges two sources
Wave: 2 · Depends on: 01, 02, 03
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/decision-section.ts` · test `src/plugins/managers/main/decision-section.test.ts` ·
           modify `src/plugins/managers/main/start.ts`
Trees:     wigley-ai-gui@main · ai@main
Consumes:  `PresenterSection`, `HandOffItem` ← 03 · CLI `decision search <domain> -- <words>… --limit 3 --json` ← 01 ·
           `ProcessRunner` in `src/contracts/processes.ts` (tree) · `cutToCodePoints` in
           `src/shared/cut-to-code-points.ts` (tree)
Produces:  `export function createDecisionSection(deps: DecisionSectionDeps): PresenterSection` in `decision-section.ts`
Decisions:
- Heading `Decisions:`. `lines(event, items, signal)` reads the manager's domains with `domainsOf(event.presentIn)`
  (`realDomainsOf` in `start.ts`, root first); no domain, or a demo manager, gives `[]`.
- Runs. Resolve the program once per call with `processes.resolveProgram('decision')`; no program gives `[]`. Per
  domain, once per call: `decision show <domain> --json`. Per item and domain: `decision search <domain> -- <words>
  --limit 3 --json`, where `<words>` are the item's `text` split on whitespace, the first 40. An item with no words
  runs no search. Start every run at once through a pool of at most 6 runs in flight, each through `processes.run`
  with the call's `signal` and a 4000 ms timeout, so the section settles before 03's 5 s deadline. A run that
  finishes keeps its lines; an aborted or timed-out run gives none. Copy only the resolve-then-run shape from
  `domain-blocks.ts` `readDomain`; its timeout and signal are not this task's.
- Failures. A `show` run that fails (non-zero exit, timeout, or output that is not a JSON array) gives no cited lines
  for that domain. A `search` run that exits 2 (only stopwords) gives that item no hits from that domain and logs
  nothing. Any other `search` failure gives that item/domain pair no hits. Log once per domain per call: `decision
  <show|search> <domain> failed: <exit text>`. One item's failure never blanks another item's lines.
- Shown id: always `<record.domain>/<record.id>`, whichever domain's run found it. The same record is the same text
  and one dedup key (`domain`, `id`), and the form matches the cited form in `manager.md`'s example.
- Cited ids: an `item.cited` entry that matches `/^(?:([a-z0-9-]+)\/)?(D\d+)$/`. A qualified id resolves against the
  `show` result of its domain. A bare `D<n>` resolves to the first `show` result, in root-first domain order, that
  holds a record with that id in its own domain. An id not found is left out. Research findings are mostly research
  ids (`R30.4`); they do not match and are ignored.
- Per item, the lines in this order, each record once: first each cited record, in `cited` order; then the search
  hits from every domain merged by `score` descending (ties: root-first domain order, then the run's rank), skipping
  records already shown, until 3 search hits are shown.
- Line shape: `- <item.label>: <shown id> [<key>] <decision>`, where `<decision>` is the record's decision text on one
  line, cut with `cutToCodePoints(text, 100)` (the cut counts the `…` inside the 100 points).
- Wire in `start.ts`: add `sections: [decisionSection]` to the object the presenter route returns (search
  `sessions.addPresenterRoute`). `realDomainsOf` is declared after that call, so pass `domainsOf: (rowId) =>
  realDomainsOf(rowId)` and create the section where the route callback reads it lazily. Deps: `processes`, `log`,
  `domainsOf`.
GIVEN a manager with domain `auri-engine` (a child of `managers`) and an item whose research cites `managers/D45`
WHEN its form is held THEN the first Decisions line for that item names `managers/D45 [forms.answer-in-form]`
GIVEN the search hits D45 too THEN D45 shows once
GIVEN `decision` is not on PATH THEN the section gives `[]` and the hand-off goes out
Tests (`decision-section.test.ts`, over a fake `ProcessRunner`):
- `lines_CitedThenSearchHits_DedupedAcrossDomains`
- `lines_AncestorRecord_ShowsQualifiedId` (an own record of the searched domain also prints qualified)
- `lines_BareCitedId_ResolvesRootFirst`
- `lines_CitedNotFound_LeftOut`; `lines_CitedTwice_ShownOnce`
- `lines_HitsMergedByScoreAcrossDomains` (two domains, 3 hits each: the top 3 by score)
- `lines_LongDecision_CutTo100PointsWithEllipsis` (99 points then `…`)
- `lines_NoDomainOrNoProgram_IsEmpty` (table)
- `lines_SearchFails_SkipsThatPairAndLogsOncePerDomain`; `lines_SearchExit2_NoLog`
- `lines_UnparseableOutput_SkipsAndLogs`; `lines_ShowFails_SearchHitsStillShown`
- `lines_OneRunHangs_OtherItemsKept` (the hung run is aborted by the signal; the settled item's lines come back)
- `lines_PassesDoubleDashAndWordsCappedAt40` (a 45-word text: argv holds `--`, then words 1–40 in order)
Done when: typecheck passes; the test gate runs the tests above.
Commit:    one commit: "Managers: list the decisions in force that bear on each item of a form hand-off"

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `PresenterSection` with `heading` and `lines(event, items, signal): Promise<readonly string[]>`, and `PresenterRoute.sections?` | plan | sibling | holds | `03-handoff-sections.md` Produces: same names and signature |
| `HandOffItem { label; text; cited }`, `label` the Research line's label, `cited` the item's research `findings` | plan | sibling | holds | `03-handoff-sections.md` Produces and Decisions |
| CLI `decision search <domain> <words>… --limit 3 --json` | plan | sibling | holds | `01-decision-search.md` Produces; ai `wigley-agents/tools/decision/README.md` 87 states the same row |
| `search --json` elements carry `id`, `domain`, `key`, `decision` (the `show --json` object) | plan | sibling | holds | `01-decision-search.md` Decisions: each element is the `show --json` object plus `matched` and `score`; `show --json` sets `domain` and the settled `decision`: ai `wigley-agents/tools/decision/decision` 445–452, README 235–238 (`id` stays bare `D<n>`) |
| `decision show <domain> --json` exists, prints passed-down then own records | ai@main | tree | holds | `wigley-agents/tools/decision/decision` 1241–1249 (`--json` flag), README 86 |
| `ProcessRunner` in `src/contracts/processes.ts`, with `run(command, args, { timeoutMs, signal })` and `resolveProgram(name)` returning null when not found | wigley-ai-gui@main | tree | holds | `src/contracts/processes.ts` 18–19 (options), 45–91 (interface; `resolveProgram` null when none found) |
| `'decision'` is a valid `ProgramName` for `resolveProgram` | wigley-ai-gui@main | tree | holds | `src/contracts/platform.ts` 33 (`PlatformPrograms.decision`); used as `program: 'decision'` in `src/plugins/managers/main/standing-instructions.ts` 17 |
| `domain-blocks.ts` `readDomain` resolves the program then runs it with a timeout and a signal (the pattern to follow) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/domain-blocks.ts` 78–100; note its own timeout is `RUN_TIMEOUT_MS = 30_000` (line 10) and its signal is the module's `stopRuns`, so the task's 5000 ms and the call's `signal` are the task's own values, not copied from it |
| an exit-text helper exists for `<exit text>` in the failure log | wigley-ai-gui@main | tree | holds | `src/shared/error-text.ts` 24 `exitText(result: ProcessResult)`, used at `src/plugins/managers/main/domain-blocks.ts` 95, 98; `errorText` at line 4 for a rejected run |
| `realDomainsOf` in `start.ts` gives a real manager's domains, `[]` for no domain or a demo manager | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 698–700 over `domainsOf(real, …)` 565–571 (`[]` for a row `real` does not hold; demo managers are not in `real`, 366–368) |
| `sessions.addPresenterRoute` in `start.ts` returns the route object `sections` is added to, and `processes` and `log` are in scope | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 380–386 returns `{ presentIn: managerId, reviews: true, hooks }`; `log` 304, `processes` 320. The route is registered at 380 but `realDomainsOf` is declared at 699, so the section must be created after 699 (or pass `(rowId) => realDomainsOf(rowId)`) and read lazily in the callback |
| `event.presentIn` names the manager row | wigley-ai-gui@main | tree | holds | `src/contracts/presenter-route.ts` `PresenterFormStop.presentIn`; `start.ts` 385 sets it to `managerId` |
| shared `cutToCodePoints` used by `result-hold.ts`, cutting to max code points with `…` | wigley-ai-gui@main | tree | holds | `src/shared/cut-to-code-points.ts` 3–9 (the `…` takes the last of the `max` points); imported at `src/plugins/managers/main/result-hold.ts` 3 |
| an item's research `findings` may hold decision ids such as `managers/D45` | wigley-ai-gui@main | tree | holds | `agent-plugin/skills/forms/SKILL.md` 126 (`R30.4`, `managers/D32`); `src/plugins/forms/main/forms-tools.golden.txt` 425 ("the finding and decision ids") |
| a fake `ProcessRunner` for the tests | wigley-ai-gui@main | tree | holds | `src/shared/fake-processes` `FakeProcesses`, used in `src/plugins/managers/main/domain-blocks.test.ts` 3, 68 |
| record shown id: bare `id` in the searched domain, else `<domain>/<id>` | ai@main | tree | holds | `wigley-agents/tools/decision/decision` 371–372 `shown_id` |
| managers D45 has key `forms.answer-in-form` | ai@main | tree | holds | `wigley-agents/domains/managers/decisions.jsonl` 55 |
| GIVEN a manager of `auri-engine` (below `managers`) citing `managers/D45` names `managers/D45 [forms.answer-in-form]`; the shown id is now always `<domain>/<id>` (task corrected) | ai@main | tree | holds | D45 in `wigley-agents/domains/managers/decisions.jsonl` 55; `agent-plugin/rules/manager.md` 406 example |
| the Decisions line shape matches the docs written ahead | wigley-ai-gui@main | tree | holds | `agent-plugin/rules/manager.md` 404–406, 414–416; `docs/features/managers/design.md` 646 |

## Proof

Commit app fe4948794 · proof: diff read: createDecisionSection present in decision-section.ts, route returns sections: [decisionSection]; wave 2 typecheck passed after the rebase; tests run at the test gate · concerns: pool limit of 6 untested; other managers tests driving a before-user hold now run decision show unscripted on FakeProcesses and may log; formatting not checked (lint:fix at the gate); AGENTS.md managers/main architecture list lacks decision-section.ts (task 07); createDecisionSection comment runs five lines
