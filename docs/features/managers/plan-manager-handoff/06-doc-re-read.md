# 06 — Doc re-read

Status: not started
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
GIVEN each doc written ahead WHEN read line by line against the committed code THEN every flag,
command, field, section name, reply text and order it states matches the code, and no line says
"planned in `manager-handoff`, not built yet"
Tests:     none: docs only
Done when: every stale line fixed; every planned mark dropped in the four ai docs; the commands the
           skill tells an agent to run (`handoff brief`, `decision … --until`, `decision show
           --kind`, `decision rebind`, `intake … --route duty`, `intake update --note`, `intake
           due`, `managers.takeOver`, `managers.handOff`) each match their `--help` or manifest
           entry
Commit:    one commit per repo, by pathspec
