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
- ai `origin/main` at `e2cef5bed`: `git -C ~/Documents/ai log --oneline -1 origin/main`.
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
- [ ] [Forms page and shared card UI drop the notice](01-forms-page.md)
- [ ] [Shared card UI, gallery and labels drop the notice](03-shared-card-ui.md)
- [ ] [Headless and worker-note text](04-headless-text.md)
- [ ] [App Factory plugin: auto tier, no notice list](05-app-factory.md)
- [ ] [Agent-plugin scripts stop reading notices](06-plugin-scripts.md)
- [ ] [Retro scripts stop reading notices](07-retro-scripts.md)
- [ ] [doc-trial stops reading notices](08-doc-trial.md)
- [ ] [ai factory: auto tier, no notice queue](09-ai-factory.md)

### Wave 2
- [ ] [Forms main side and contract drop the notice kind](02-forms-main.md) — after 01
- [ ] [Factory tracks stop reading notices](12-ai-factory-tracks.md) — after 07

### Wave 3
- [ ] [Forms agent-facing text and self-test drop the notice](13-forms-agent-text.md) — after 02

### Wave 4
- [ ] [Doc re-read](10-doc-re-read.md)
- [ ] [Final verification](11-final-verification.md)

## Run log

Review base: <sha, written by wigley:make at preflight>

### Groups
### Contract changes
### Rulings
### Review rounds
### Test gate
</content>
</invoke>
