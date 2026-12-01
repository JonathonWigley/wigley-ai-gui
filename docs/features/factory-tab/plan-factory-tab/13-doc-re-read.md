# 13 — Doc re-read against the built code

Status: done
Type: Batch
Rung: standard · doc-only: prose checked against settled code
Wave: 5 · Depends on: 04 (report.py and the ledger commands the ai docs describe), 09 (the last app group), 14 (the toast action DESIGN.md describes)
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/README.md`
- modify `wigley-ai-marketplace/plugins/wigley/skills/factory/SKILL.md`
- modify `wigley-ai-marketplace/plugins/wigley/skills/factory/apply.md`
- modify `wigley-ai-marketplace/plugins/wigley/skills/factory/manifest.md`
- modify `wigley-ai-marketplace/plugins/wigley/skills/factory/prompt-template.md`
- modify `wigley-ai-marketplace/plugins/wigley/skills/factory/stages.md`
- modify `wigley-ai-marketplace/plugins/wigley/skills/retro/weekly.md`
- modify `wigley-agents/factories/README.md`
- modify `wigley-agents/factories/review/prompt.md`
- modify `wigley-agents/factories/<watch>/prompt.md`, for each of the 7 watches (`agent-eval-watch`,
  `agent-learning-watch`, `best-practices-watch`, `context-memory-watch`, `harness-watch`,
  `planning-execution-watch`, `software-factory-watch`)
Files (app):
- modify `docs/features/factory/design.md`
- modify `docs/keymap.md`
- modify `AGENTS.md`
- modify `README.md`
- modify `DESIGN.md`
- modify `docs/features/layouts/design.md`

Consumes:  every earlier group's committed code
Produces:  docs that match the code as built
Decisions: the docs were written ahead, at plan time (plan.md § Docs written ahead). This task
           corrects them to what the groups built, and each correction follows the code unless the
           code broke a plan decision. In that case the worker edits no code: it records the break in
           this task's Proof and leaves that doc line, and `wigley:make` rules on it and fixes the code
           before 10's push.
Done when: every flag, command, field, key and path these docs name exists as named in the code;
           `python3 scripts/check_pointers.py` passes from `wigley-ai-marketplace`; the
           `skills/factory/SKILL.md` stays under its 20,000-byte `skill_bytes` budget
Commit:    one commit per repo, before task 10's push

## Checks

For each doc, read it against the code it names:

- `ledger.py` and `report.py` `--help` and argument parsing: every command and flag the README,
  `prompt-template.md`, `stages.md`, `weekly.md` and the 7 watch `prompt.md` files give (`add --evidence`, `note`,
  `measures add --note`).
- `manifest.md`'s `task` field against `registry.py`; `review/prompt.md`'s reads against `report.py` and
  `registry.py list`.
- Contract A as `report.py` prints it, against README § Report and design.md's data section.
- The `report_factory_step` tool schema in the app, against `apply.md`.
- The decisions file the app writes, against `apply.md` and contract B. A notice passed without a
  revert is `keep`.
- `src/plugins/keymap.ts`, and the page's commands, against `docs/keymap.md` and design.md.
- The `factory/` entry in app `AGENTS.md` § Architecture, against `src/plugins/factory/`'s files.
- DESIGN.md § Surfaces' **Factory** entry, against the page and its `default` layout; the toast sentence in its
  **Floating** entry, against `src/renderer/toasts.ts` and the shell's default `toast` part.
- The `factory` row of `docs/features/layouts/design.md` § Adopters, against `src/plugins/factory/layouts/layout.d.ts`.

## Proof

Commit ai afc344739, app 51ecb493 · proof: diff read of both repos' doc edits; factory prompts matched the code unchanged; check_pointers passes; SKILL.md 19,484 bytes; the 8 factory.json task names and the Factory review Monday 09:30 schedule checked against list_scheduled_tasks · concerns: design.md's schedule-join and overview sections were not re-read by 13c; review/prompt.md does not mention queued items' evidence and test_note
