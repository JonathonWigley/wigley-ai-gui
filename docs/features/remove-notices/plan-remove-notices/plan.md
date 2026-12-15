# Remove notices — plan

Feature: remove notices as a medium · Implements: none · Ticket: none (managers/I105)
Target: wigley-ai-gui@main and ai@main · Written: 2026-12-15

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

The user reads forms, never notices. Remove the notice as a medium everywhere: the forms tool's notice kind and its
rendering, every rule and skill that tells an agent to send an Applied, Dispatched or Decided notice, the Factory's
listing of auto-applied changes, and every script that reads notices. What the user must see rides in the context of
the question it bears on; the rest goes into the run's closing summary or nowhere.

## Architecture

Two repos, each landed by the wigley commit-and-push route (`~/wigley-agents/WigleyRepos.md` § Commit and push: a
worktree per repo, then `wigley-push`):

- **wigley-ai-gui** (the Auri app): the forms plugin (`src/plugins/forms/**`, its page, layouts, main side, contract,
  tool text, probes, self-test), shared page UI (`src/shared/page/ui/question-card*`, `src/shared/page/layout-host/kit.d.ts`),
  the gallery and labels plugins' sample/evidence code, chat and audio-picker headless text, the managers worker
  note, the Factory plugin (`src/plugins/factory/**`), and the agent plugin's scripts (`agent-plugin/scripts/relay`,
  `agent-plugin/scripts/look-checks`, the look-critic tests).
- **ai**: the factory manifests (`wigley-agents/factories/*/factory.json`), the factory and retro scripts
  (`wigley-ai-marketplace/plugins/wigley/scripts/factory/**`, `scripts/retro/**`) and doc-trial
  (`wigley-agents/tools/doc-trial/doctrial/**`).

The two repos meet at two seams: the saved form files under `~/.agents/wigley-forms/rounds/` (the app writes them;
retro, factory and doc-trial scripts read them) and the factory ledgers (the ai scripts write them; the app's Factory
plugin reads them).

## Preconditions

- wigley-ai-gui `origin/main` at `0ed38b1bf` (Release auri 1.87.0), which already holds the card-outcome-ledger-read
  merge: `git -C ~/Documents/wigley-ai-gui log --oneline -1 origin/main`.
- ai `origin/main` at `1b5d55a69` (wigley 3.42.0, this plan's docs written ahead):
  `git -C ~/Documents/ai log --oneline -1 origin/main`. Its code moved since the premise check read `7195a65a2`
  (doc-trial `claude.py`, factory `ledger.py`, `report.py`, `test_report.py`); that diff touches no notice line, so the
  tasks' line numbers in those files are approximate.
- The inventory of every notice member was taken by grep over both repos at plan time
  (`grep -rni notice` with the exclusions the task documents name); each task re-greps its own area.

## Docs written ahead

- ai `7195a65a2` (branch `remove-notices`): `wigley-agents/{AGENTS,WigleyRepos,deciding,decisions,forms,intent}.md`,
  `wigley-agents/domains/{managers,agent-learning,hill-climb,software-factory}/worker-rules.md`,
  `domains/managers/worker-brief.md`, every `wigley-agents/factories/*/prompt.md`, the factory scripts' `README.md`,
  and the wigley skills `clean-up-branches, debug, explain, explore, factory/*, feature, feature-primer/*, make,
  medium, retro/{SKILL,criteria,daily}, review/{SKILL,triage}, spike, unity-ux-flow`.
- wigley-ai-gui `0ffd2deb7` (branch `remove-notices`): `AGENTS.md`, `DESIGN.md`, `README.md`,
  `agent-plugin/rules/{manager,worker-of-manager}.md`, `agent-plugin/skills/{forms,manager-handoff,explain,visuals}/SKILL.md`,
  `agent-plugin/scripts/{relay,look-checks}/README.md`, `docs/keymap.md`, and
  `docs/features/{factory,forms-probes,layouts,managers,plugin-framework,scheduled-tasks}/design.md`.
- Both branches land on `main` at hand-off by `wigley-push`; the Preconditions' tips move to those merges.

## Mandatory Reads

- `~/Documents/wigley-ai-gui/AGENTS.md`, through its last line (app tasks)
- `~/Documents/ai/wigley-agents/AGENTS.md`, `~/Documents/ai/wigley-ai-marketplace/AGENTS.md` (ai tasks)
- `~/wigley-agents/WigleyRepos.md` § Commit and push
- this plan's § Design Overview

## Design Overview

### Where each notice payload goes

| Today | After |
|---|---|
| Decided notice: a call the agent made alone | Tied to an open question: one line in that question's `context`. Tied to none: shown nowhere. The agent still makes the call. |
| Applied notice: a review fix with a determined fix | Nowhere; the commit is the record. |
| Dispatched notice: a fix handed to another session | Nowhere; the commit is the record. |
| A manager's settle (`pass_round`'s reason drawn as a Decided notice) | Silent to the user. The worker still gets the answer marked `settled_by: reviewer`; the `override` field goes, since the user never sees the settle. The settle audit stays. |
| Per-reply report lines (`decisions.md` § Every reply) while a form is up | News the user must act on becomes a question in the form; the rest waits for the run's closing summary. |
| Factory auto-applied changes (the `notice` tier) | Listed nowhere: not in the weekly review form, not in the Factory tab (its Revert / Leave applied list goes), no `notices` counts. They still auto-apply; the commit is the record and a revert is a normal ask. |
| Headless auto-picked answers | Shown nowhere. |

### Decisions

- The user's (forms, 2026-12-15): the seven rows above.
- The forms tool loses the notice kind entirely: `ask_round`'s `notices` input, a result's `notices` and
  `notice_comments`, the notices page and pane, the notice card and notice line, `KitNoticeLine`, `NOTICE_TONES`, and
  the `za` key (`forms.toggleNotice`). An `ask_round` call that still sends `notices` is refused by the schema like any
  unknown field.
- Saved form files written before the change may hold `notices`; every reader ignores the field. Nothing is migrated
  (local tools, no backwards compatibility).
- The settle audit stays. Its draw counted Decided notices per submit; it now draws once per submitted form at
  `probeSettleAuditRate`, under the same gates and daily cap. Its line reads:
  `Settle audit due: ask the next call you would settle alone as a question with settle_audit set (auri:forms § Settle audit).`
- A worker's final result keeps its `Decided alone:` line: an agent channel the manager reads.
- The Factory tier named `notice` is renamed `auto` in every manifest, script, ledger reader and the app's Factory
  plugin. Ledger entries already written with `tier: notice` are read as `auto`. The `notice` queue and every
  `notices` count in end lines and measures go.
- Measures that only existed to count notices go with them (notice comments in retro picks, the attention track's
  Decided-notice overrule rate).

### Out of scope

- Chat `kind: 'notice'` entries, `/status` notices, OS notifications, toasts, the unity-pool and workflow-gate hook
  notices, the AskUserQuestion hook: other mechanisms that share the word.
- Ledgers and dated reports (`ACTIVE.md`, `*.jsonl`, factory `ledger/**`, `20*.md`): history. The supersession of
  managers D21 (no notice-only forms) is the manager's to record.
- CHANGELOG history entries.

### Flow after the change

```
agent call ──tied to an open question?──yes──▶ one line in that question's context
                 └──no──▶ nowhere (worker: its result's Decided alone line)
review fix / dispatched fix ──▶ commit only
manager pass_round settle ──▶ worker answer {settled_by: reviewer}; user sees nothing
factory auto tier ──▶ commit only
headless pick ──▶ nowhere
```

## File Structure

Shared names more than one task uses:

- **Factory tier value** `auto` (was `notice`), in `factory.json` `kinds[].tier`, the ai ledger's entries, and the
  app Factory plugin's reader (05 and 09 agree on it). A ledger line with `tier: "notice"` reads as `auto`.
- **Saved round files** (`~/.agents/wigley-forms/rounds/*.json`): after 02 they hold no `notices` or
  `notice_comments`; `settle_audit_due` and `settle_audit_posted` stay. Readers in 06, 07, 08, 09 and 12 drop every read
  of the two notice fields and keep the settle-audit fields.
- **Forms result shape** returned to agents: no `notices`, no `notice_comments`; a settled entry holds
  `settled_by: 'reviewer'` and no `override`.

- **Factory report and measures** (09 writes, 05 reads): a report candidate has no `queue` or `notice_reason`; a
  run's measures `offered` and `approved` are `{"card": n}` (old rows print as `{"card": n}`); the end-line JSON has no
  `notices` count; `reviewed.md` and `ledger.py review --clear --listed` go; the schema string stays
  `factory.report/2`; the CLI flag is `--tier auto`.
- **Offline answer of `ask_round`** (the app closed, no form shown), in `src/plugins/forms/main/tool-definitions.ts`
  (13) and quoted in doc-trial's `platform/claude.md` (08): `The app is closed, so no form was shown. Take each item's
  recommended pick.`
- **doc-trial evidence**: with notice items gone, `evidence_sha` changes for old transcripts whose forms held notices,
  so a regrade re-judges them (accepted: no backwards compatibility). Evidence `form.items[].kind` is `question` only:
  08 drops notices read from old transcripts, and the labels plugin's reader of `kind: 'notice'` evidence (03) goes.
- **Layouts**: after 01, a layout defining `notices` or `cards.notice` is refused (none exist under `~/.agents`).

Files removed: `src/plugins/forms/main/kinds/notice/notice-format.ts` and its test,
`src/plugins/forms/page/kinds/notice/notice-card.ts`.

No new files.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 02 → 13 → 10 → 11

The ai factory suite fails between 07's commit and 12's (12 restores it); the test gate runs after every group.
Land the ai branch before or with the app branch: after 03, Labels refuses a `kind: 'notice'` evidence item, which 08
stops writing.

### Wave 1
- [x] [Forms page and shared card UI drop the notice](01-forms-page.md)
- [x] [Shared card UI, gallery and labels drop the notice](03-shared-card-ui.md)
- [x] [Headless and worker-note text](04-headless-text.md)
- [x] [App Factory plugin: auto tier, no notice list](05-app-factory.md)
- [x] [Agent-plugin scripts stop reading notices](06-plugin-scripts.md)
- [x] [Retro scripts stop reading notices](07-retro-scripts.md)
- [x] [doc-trial stops reading notices](08-doc-trial.md)
- [x] [ai factory: auto tier, no notice queue](09-ai-factory.md)

### Wave 2
- [x] [Forms main side and contract drop the notice kind](02-forms-main.md) — after 01
- [x] [Factory tracks stop reading notices](12-ai-factory-tracks.md) — after 07

### Wave 3
- [x] [Forms agent-facing text and self-test drop the notice](13-forms-agent-text.md) — after 02

### Wave 4
- [x] [Doc re-read](10-doc-re-read.md)

### Wave 5
- [ ] [Final verification](11-final-verification.md)

## Run log

Review base: 062d326c5

### Groups
- 01 · hard → deep: bound hit (soft call and context bounds before the test files) · ed2ee6e48 71b1084d1 · diff read: Produces present, no notice names left in source; wave 1 compile passed: app typecheck, oxlint and oxfmt (after lint fix 71b1084d1; changelog entry pending wave 4) · concerns: round-model and read-layout added rows put notice on several lines each by design; layout-cards rollback test now on the question card (unrun); unused formById import fixed in 71b1084d1
- 03 · standard · 21dda8bea · diff read; wave 1 compile passed: app typecheck, oxlint and oxfmt (after lint fix 71b1084d1; changelog entry pending wave 4) · concerns: EvidenceFormItem and LabelsSampleFormItem became plain types; prettier wrap fixed by oxfmt pass
- 04 · standard → standard: pinned text mismatch · fa99ee9dc 4acac0594 · diff read after fix (pinned texts match); wave 1 compile passed: app typecheck, oxlint and oxfmt (after lint fix 71b1084d1; changelog entry pending wave 4) · concerns: none
- 05 · hard · aaba71d72 · diff read: contract A, pinned selftest expects and Done-when greps hold; wave 1 compile passed: app typecheck, oxlint and oxfmt (after lint fix 71b1084d1; changelog entry pending wave 4) · concerns: factory-view.test.ts still seeds 'retro/n1' (no longer in the fixture) in 7 places as a placeholder decision
- 06 · standard → standard: pinned text mismatch · a87978200 · diff read after fix; look-checks 14, look-critic 5, relay 121 unittests pass · concerns: none
- 07 · standard · cc1799a24 · diff read; wave 1 compile passed: py_compile, factory 367 and retro 409 unittests, doc-trial test_claude/test_evidence 78, manifest/version/roles checks · concerns: none
- 08 · standard · 70e873ada · diff read; wave 1 compile passed: py_compile, factory 367 and retro 409 unittests, doc-trial test_claude/test_evidence 78, manifest/version/roles checks · concerns: test_evidence.py 201/203 keep 'notice' by design (ignored-notices row); platform/claude.md wrap slightly uneven
- 09 · deep · a64987076 · diff read: AUTO/LEGACY_AUTO, queued, MEASURE_COUNTS, TIERS, contract A present; wave 1 compile passed: py_compile, factory 367 and retro 409 unittests, doc-trial test_claude/test_evidence 78, manifest/version/roles checks · concerns: LEGACY_AUTO comment names a past name; factory README and prompts still name the notice surface (for 10)
- 12 · standard · 61d05090d · diff read; wave 1 compile passed: py_compile, factory 367 and retro 409 unittests, doc-trial test_claude/test_evidence 78, manifest/version/roles checks · concerns: test_cases engagement question uses kind other; test_session_scrub note counts now 2
- 02 · deep → manager rung: bound hit (soft context); remainder split by the manager into three deep test-file implementers; mcp-wording's last nine edits applied by standard after its same-file bound · a90cd8878 269468a75 · diff read: Done-when greps hold; wave 2 compile passed: typecheck, oxlint, oxfmt (after 269468a75), forms vitest 1719 passed; fingerprint hashes and tools golden regenerated · concerns: settleEntryOf's 'give the user one plain sentence' refusal text is stale now the user never sees the reason; preview-round lost its only :::tree and :::changes samples; probes isEngaged lost its two-file sum row; summarise's empty-count noun and several refusals (takes no settle/callout/answer) are reachable only through a non-answerable plugin kind; SETTLED_NEXT still names override (13)
- 13 · standard · 7077cefeb · diff read (pinned texts match); golden regenerated; wave 3 compile: typecheck, oxlint, oxfmt, forms vitest passed · concerns: kept a j step to land on question 2 before the review group (adjusts the steps per the task's own rule); the fixture's run number moved to its overview so runs still differ; layout-preview.test.ts:61 UNPARSEABLE fixture keeps notices: [] (outside Files, stays unparseable)
- 10 · standard · dee026926 ai:ee291e2d4 · diff read; Done-when greps clean except history (dated interview records, doc-trial experiment records); ai test_check_pointers fixture edit reverted (broke 3 wrapped-heading tests) · concerns: doc-trials experiments/examples/overlap records keep quoting Decided notices as recorded history
### Contract changes
### Rulings
- ai repo's review base is d9b8958dc (origin/main at preflight); the Review base line holds the app's — both repos run in worktrees on branch remove-notices-make per WigleyRepos.md § Commit and push · main agent
- 01: nextLine/prevLine dispatch nextItem/prevItem directly; moveLine gone · group 01
- 01: notices-stop test rows re-pointed to questions/findings where the rule survives, deleted where they pinned only the notices stop · group 01
- 05: markOf drops its unused candidate parameter · group 05
- 05: decisions.ts CARD_DECISIONS list replaces DECISIONS_OF · group 05
- 09: report.run_entry takes the measures path so its refusal names the file · group 09
- 09: legacy notice-tier test rows use ledger.LEGACY_AUTO rather than the literal · group 09
- 02: the deep implementer hit the soft context bound with source, contract, page and 14 main test files done; on the manager's answer (manager rung), what is left is split across three fresh deep implementers, one each for main/round.test.ts, main/start.test.ts and main/mcp-wording.test.ts; the main agent regenerates forms-tools.golden.txt and recomputes round.test.ts fingerprint hashes at the wave compile
- 02: selftest-script.ts (13's file) lost its two payload.notices checks as the minimal typecheck fix 02's Decisions allow
- 02: the mcp-wording.test.ts implementer hit the same-file edit bound (8) from one parallel Edit batch with its nine remaining edits written out exactly; those edits, now mechanical, went to a standard agent applying them in one replace-exact call rather than a step up
- 02: round.test.ts pins the saved-args notices refusal at parseRound (unknown field), not in form-service.test.ts · group 02
- 02: settledRound_Refuses keeps the takes-no-settle row through a non-answerable poll kind · group 02
- 13: the run number of fixtureRound moved from the deleted notice to the overview, so each run's fixture still differs (lead fix through a haiku)
- 10: the app CHANGELOG ## Unreleased entry is written in group 10 so the changelog lint passes; wigley bumped 3.42.0 -> 3.43.0 (origin is 3.42.1)
- 10: doc-trial experiment definitions, example records and overlap scans that quote Decided notices are recorded history, left unedited
- review: forms-main's 'old saved args must load' finding contradicts plan.md 85/246 (unreadable once) — the review brief misstated it; plan holds
### Review rounds
- Implementation review at app 972fee7d9 / ai ee291e2d4: NEEDS FIXES, 16 findings to fix (1 critical: daily.md --tier notice), 4 dismissed as plan-decided (unreadable saved args with notices, fingerprint change, per-form audit draw, LEGACY_AUTO read), 3 left, 5 follow-ups; report /tmp/claude-remove-notices/review/review-merged.md; ai rebased onto origin/main (no conflicts) before fixes
- Fix cycle 1: app ed09a9538, ai 38460fd86 · risk Low: j/k bound to the commands their aliases already ran, two agent-facing strings reworded, the rest tests, docs, wording and the 3.44.0 bump; closed on commit and compile, no re-review
### Test gate
- App: full npm test passed (25359 tests; node-files watcher TempFileEvent cases failed twice under load average ~36 from other sessions and passed on the third full run, src/main/files unchanged by this run), typecheck and lint passed · agent-plugin look-checks 14, look-critic 5, relay 121 (3 skipped) OK · ai factory 367, retro 409, doc-trial 757, check_pointers 26 OK

## Hand-off

Cold read (five readers over all 13 tasks) and premise check (every task, re-checked after each fix round until
`plan.py waves --check --premises` passed). Gaps closed in the task docs:

- 01: `form-state.test-support.ts` and `round-draft.test.ts` added; `BuiltInCard` narrowing in `layout-resolver.ts`;
  importer lists of both `notice` builders; five stay-until-02 lines; three old-input rows (held notice item, saved
  `noticeLine: 2`, `notices` layout part refused).
- 02: split, with agent-facing text and the self-test moved to new task 13 (sizing); saved args holding `notices` read
  as unreadable; fingerprint hashes recomputed; every notice fixture in `round.test.ts`, `round-type.test.ts`,
  `start.test.ts`, `review.test.ts`, `probes.test.ts`, `question-format.test.ts`, `mcp-wording.test.ts` and
  `layout-preview.test.ts` named; kind-built expectations stay with 02; 01's page stopgaps reverted here.
- 03: `NOTICE_JSON` / `NOTICE_VALUE` uses; gallery's pool-notice sample excepted from the grep.
- 05: apply group counts five decisions; the summary screenshot moves to the `x` step; card walk tests replace the
  notice ones; `factory-model.test.ts` / `factory-state.test.ts` queue and revert rows named.
- 07 and 12: factory test files are 12's; greps skip `tests/`; old saved-file rows kept as pass/0 cases; the
  engagement fixtures get a question answered on its recommendation.
- 08: `CANCELLED_FORM` gains `memory_reviews` in the app's key order; the offline text's owner is 13.
- 09: rung deep; `run_entry` refuses a bad `offered` row; 15 shipped measures rows.
- 10 and 11: rewritten with per-repo greps, the history exclusions, and named commands for each live check; 11 runs in
  its own wave after 10.

One premise stays unverifiable: 09's `claude plugin validate .` is a CLI whose contract is not in the tree.

Notices not yet sent (each settled without asking; the manager reports them in the run's result):

- The notice kind is removed outright; `ask_round` refuses a `notices` field.
- A reviewer settle is silent to the user; the worker gets `settled_by: 'reviewer'`, and `override` goes.
- The settle audit draws once per submitted form.
- The factory's `notice` tier is renamed `auto`; old ledger `notice` entries read as `auto`.
- Old saved rounds holding notices are ignored; saved args holding `notices` read as unreadable once.
- The round fingerprint changes with the notice kind gone; the pinned hashes are recomputed.
- Layouts that define a notices pane are refused.
- Weekly-review counts move to the closing reply.
- `CANCELLED_FORM` gains `memory_reviews`, a gap older than this plan.
- Live `ask_round` / `pass_round` checks run as their unit tests, since the drive has no call for them.
