# 06 — Doc re-read

Status: done
Type: Batch
Rung: standard · reads each doc against committed code and fixes wording; no behaviour
Wave: 3 · Depends on: 01, 02, 03, 04, 05 (it reads each one's committed code)
Plan: [plan.md](plan.md)

Files (ai):
- `wigley-agents/tools/decision/README.md`
- `wigley-agents/tools/intake/README.md`
- `wigley-agents/tools/handoff/README.md`
- `wigley-agents/domains/README.md`

Files (app):
- `agent-plugin/rules/manager.md`
- `agent-plugin/skills/manager-handoff/SKILL.md`
- `docs/features/managers/design.md`

Consumes:  `decision --help` ← 01 · `intake --help` ← 02 · the `managers.takeOver` and
           `managers.handOff` manifest entries and key ← 03 · `handoff --help` ← 04 · the pinned
           block ← 05
Produces:  nothing new
Decisions: each doc above was written ahead of its code (plan.md § Docs written ahead); this task
           makes it true of the code as committed
           - Every list of intake routes in the seven docs, manager.md § Intake step 2 included,
             names `duty`, as `intake --help` and the intake README's route table do.
           - Two lines in domains/README.md state a convention, not code: `worker-brief.md`
             ("planned in `manager-handoff`, not in any domain yet") and § Replacing a manager.
             Check them against tasks 03 and 04 as committed, the skill's § Handing over step 4
             and manager.md § The worker brief. Drop the mark and the "not in any domain yet"
             clause together, rewording to what is true (the file appears when a manager writes
             it) when no domain holds one today.
GIVEN each doc written ahead WHEN read line by line against the committed code THEN every flag,
command, field, section name, reply text and order it states matches the code, and no line says
"planned in `manager-handoff`, not built yet"
Tests:     none: docs only
Done when: every stale line fixed; every planned mark dropped in the four ai docs; every intake
           route list names `duty`; every command the skill, manager.md § Standing instructions,
           § Duties, relays and worker notes and § Handing over name matches its `--help` or
           manifest entry — for example `handoff brief`, `handoff worker`, `decision … --until`,
           `decision decide … --kind process`, `decision show --kind`, `decision review`,
           `decision withdraw`, `decision rebind`, `intake … --route duty`, `intake update
           --note`, `intake close --evidence`, `intake due`, `managers.takeOver`,
           `managers.handOff`
Commit:    one commit per repo, by pathspec

## Proof

Commit ai 5d3773e22, app 583741eff · proof: diff read: no planned marks left, both plain-speech routes in skill/rules/design; toggleManager (page, targets, caller row) and attach arg checked against managers manifest and page/start.ts · concerns: closed old row loses worker rules and Answers switch (kept only in managers.json); re-linking a closed row's workers untested; handoff worker --help still says in-progress only; CHANGELOG and README edited outside Files
