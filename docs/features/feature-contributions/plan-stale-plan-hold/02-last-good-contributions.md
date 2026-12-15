# 02 — Last good contributions

Status: done
Type: Task
Rung: hard · changes what every feature's served strategies are when a plugin's section is refused
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/contributions/main/registry.ts` · test `src/plugins/contributions/main/registry.test.ts`
Trees:     wigley-ai-gui@stale-plan-hold
Consumes:  none
Produces:  no new export; `createRegistry`'s `Registry` interface is unchanged
Decisions:
- Each `Feature` holds its last good strategies by plugin name (`source.pluginName`, the strategy `id`): the `Strategy` its reader last accepted from that plugin.
- In `evaluate`, for each source:
  - reader accepts → push the strategy and store it as last good;
  - reader refuses or throws → record the problem as today, and when a last good is held for that plugin, push it;
  - the source's file loads no sections (`'problem' in parsed`) → push the held last good for that plugin, when one is held; the file problem stays as today;
  - the file loads but has no section for the key → push nothing and drop the last good for that plugin.
- After the loop, drop every last good whose plugin is in no current source.
- The pushed last good keeps its stored `source`, `label` and `value` as accepted, even when the plugin's root changed since (an update whose new section is refused): serving the old install's copy through a skewed update is the point.
- A refused section's problem message gets one last line: `${pluginName}: ${key}: serving the last good copy`, only when a last good was pushed for it. A file problem's message is unchanged.
- Strategy order stays source order: a last good is pushed at its source's place in the loop.
- `register` starts a feature with no last good; dispose drops it with the feature.

GIVEN a scan where plugin `p` serves a good `workflows` section WHEN the next scan's section is refused THEN `strategies('workflows')` still holds the first value, and the problem lists the reasons and the last good line
GIVEN that refused state WHEN a later scan's file holds no `workflows` key THEN the strategies are empty and no problem is served for it
GIVEN a good scan WHEN the next scan's file is not JSON THEN the strategies hold the last good value and the problems hold the one file problem
GIVEN a good scan WHEN plugin `p` is gone from the next scan THEN the strategies are empty
GIVEN a first scan whose section is refused THEN the strategies are empty and the problem has no last good line
GIVEN a good scan WHEN the next scan's reader throws THEN the strategies hold the last good value and the problem holds `reader failed:` and the last good line
GIVEN plugins `p` and `q` both good WHEN the next scan refuses `p` THEN the strategies are `p`'s last good then `q`, in source order
GIVEN a good scan, then a scan with `p` gone WHEN `p` returns with a refused section THEN the strategies are empty

Tests:     one `it.each` in `registry.test.ts` over the eight GIVEN rows above, each a sequence of scans with its expected strategies and problem messages; reuse the file's existing fake reader and source helpers. One new test beside `writes nothing and tells no listener on an unchanged scan` (which covers a good scan only): after a good scan, a refused scan that serves the same last good writes nothing to the slot and tells no listener.
Done when: compiles (`npm run typecheck`); the test gate runs the tests above
Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `src/plugins/contributions/main/registry.ts` exists | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 1–252 at 738c7abb8 |
| `src/plugins/contributions/main/registry.test.ts` exists | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.test.ts` 1–324 |
| `createRegistry` returns a `Registry` interface (left unchanged) | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 36–44, 113 |
| A `Feature` type per registered key exists to hold the last good map | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 56–61: `reader`, `strategies`, `json`, `problems` |
| A strategy's `id` is `source.pluginName` | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 159–164 |
| `Strategy` carries `id`, `label`, `source`, `value` | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/contract.ts` 41–46 |
| `evaluate` loops over sources per key, calling the reader | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 147–188 |
| Reader refuse and reader throw both record a section problem today | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 155–174: `reasons` from `result.reasons` or `reader failed:`, then `feature.problems.set` |
| A file that loads no sections is `'problem' in parsed` | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 48–52, 82–105, 124 |
| The file-loads-none case and the section-absent case are told apart in the loop | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 151: one combined early return today (`!('sections' in parsed) \|\| !Object.hasOwn(...)`), which the task splits; both cases are distinguishable |
| A file problem's message comes from `parseFile` and is published apart from section problems | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 122–133 |
| The section problem message is one `${pluginName}: ${key}…` line per reason, so an added last line `${pluginName}: ${key}: serving the last good copy` fits the format | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 67–79 (`sectionMessage` joins lines with `\n`) |
| Strategy order is source order | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 150 `sources.forEach`; `src/plugins/contributions/contract.ts` 48–49 |
| `register` creates a fresh `Feature`; dispose deletes it | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 216–238 |
| An unchanged scan writes nothing and tells no listener (JSON compare), so a pushed last good with stored `source`, `label`, `value` compares equal | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 176–179: `JSON.stringify(strategies)` against `feature.json` |
| `workflows` is a registrable `FeatureKey` | wigley-ai-gui@stale-plan-hold | tree | holds | `src/contracts/contributions.ts` 26–27 |
| The test file has a fake reader and source helpers to reuse | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.test.ts` 13–27 `scanned`, 31 `file`, 50–67 `reader` (refuses on `bad`), 70–87 `setUp`, 43 `BROKEN_TEXT` for the not-JSON row |
| Test `writes nothing and tells no listener on an unchanged scan` exists | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.test.ts` 272–284; it covers an unchanged good scan only, so the task's refused-scan clause is a new behaviour no existing row checks |
| `npm run typecheck` exists | wigley-ai-gui@stale-plan-hold | tree | holds | `package.json` 22: `tsc --noEmit` |
| The registry keeps no fallback today (the bug the task fixes) | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/contributions/main/registry.ts` 149–175: strategies rebuilt from scratch each evaluate |
| Design doc already describes last good as the task does | wigley-ai-gui@stale-plan-hold | tree | holds | `docs/features/feature-contributions/design.md` 100 |

## Proof

Commit 121ae9973 · proof: diff read: Registry interface unchanged, four evaluate cases as decided; wave typecheck passes · concerns: a feature disposed and registered again (plugin reload) loses its last good copy; two sources sharing a plugin name share one entry
