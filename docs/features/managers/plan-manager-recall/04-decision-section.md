# 04 — Decisions block in the form hand-off

Status: not started
Type: Task
Rung: hard · runs an outside program per item under a deadline and merges two sources
Wave: 2 · Depends on: 01, 02, 03
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/decision-section.ts` · test `src/plugins/managers/main/decision-section.test.ts` ·
           modify `src/plugins/managers/main/start.ts`
Trees:     wigley-ai-gui@main · ai@main
Consumes:  `PresenterSection`, `HandOffItem` ← 03 · CLI `decision search <domain> <words>… --limit 3 --json` ← 01 ·
           `ProcessRunner` in `src/contracts/processes.ts` (tree)
Produces:  `export function createDecisionSection(deps: DecisionSectionDeps): PresenterSection` in `decision-section.ts`
Decisions:
- Heading `Decisions:`. `lines(event, items, signal)` reads the manager's domains with `domainsOf(event.presentIn)`
  (`realDomainsOf` in `start.ts`); no domain, or a demo manager, gives `[]`.
- Per domain, once per call: run `decision show <domain> --json` to resolve cited ids. Per item and domain: run
  `decision search <domain> <words> --limit 3 --json`, where `<words>` are the item's `text` split on whitespace, the
  first 40 words. Run every program through `processes.resolveProgram('decision')` and `processes.run` with the
  call's `signal` and a 5000 ms timeout, as `domain-blocks.ts` `readDomain` does. A domain whose run fails gives no
  lines for that domain and logs once `decision search <domain> failed: <exit text>`.
- A record's shown id: its `id` when its `domain` is the searched domain, else `<domain>/<id>`.
- Per item, the lines in this order, each record once across the manager's domains: first each cited id (an
  `item.cited` entry that matches `/^(?:[a-z0-9-]+\/)?D\d+$/` and names a record in a `show` result), then the search
  hits, until 3 search hits are shown. Ids cited but not found are left out.
- Line shape: `- <item.label>: <shown id> [<key>] <decision>`, where `<decision>` is the record's decision text on one
  line, cut to 100 code points with `…` added when cut (use the shared cut helper `cutToCodePoints` that
  `result-hold.ts` uses).
- Wire in `start.ts`: add `sections: [decisionSection]` to the object the presenter route returns (search
  `sessions.addPresenterRoute`), created once with `processes`, `log` and `domainsOf: realDomainsOf`.
GIVEN a manager with domain `managers` and an item whose research cites `managers/D45` WHEN its form is held THEN the
first Decisions line for that item names `managers/D45 [forms.answer-in-form]`
GIVEN the search hits D45 too THEN D45 shows once
GIVEN `decision` is not on PATH THEN the section gives `[]` and the hand-off goes out
Tests:
- `decision-section.test.ts` over a fake `ProcessRunner`: `lines_CitedThenSearchHits_DedupedAcrossDomains`;
  `lines_AncestorRecord_ShowsQualifiedId`; `lines_LongDecision_CutTo100PointsWithEllipsis`;
  `lines_NoDomainOrNoProgram_IsEmpty` (table); `lines_SearchFails_SkipsThatDomainAndLogsOnce`;
  `lines_PassesWordsCappedAt40`.
Done when: typecheck passes; the test gate runs the tests above.
Commit:    one commit: "Managers: list the decisions in force that bear on each item of a form hand-off"

## Premises

## Proof
