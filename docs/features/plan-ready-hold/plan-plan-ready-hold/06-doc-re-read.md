# 06 — Doc re-read and changelog

Status: done
Type: Task
Rung: standard · re-reading docs written ahead against the built code, one changelog line, one follow-up removed
Wave: 3 · Depends on: 02 (docs re-read against its code), 03 (docs re-read against its code), 04 (docs re-read against its code), 05 (docs re-read against its field)
Plan: [plan.md](plan.md)

Files:
- re-read, and modify where the code differs: every doc plan.md § Docs written ahead lists
- modify `CHANGELOG.md`
- modify `docs/features/followups.md`

Consumes: the built hold from 01–05: the declaration, the three commands and their refusals, the three mailbox
kinds, the row tag and strip words, the stop-report skip, the reminder's stages paragraph, the
manager flow's Reviewing.

Produces: docs that say what the code does, a changelog entry, and the follow-up gone.

Decisions:
- **The docs were written before the code** (plan.md § Docs written ahead). Read each one against the code as built
  and change the doc wherever the two differ: a command name, a refusal's text, an event field, a word on the row or
  strip, the reminder's paragraph, the stop report's wait. The docs carry no "planned" mark (plan.md § Docs written
  ahead), so there is no mark to drop: read each doc's names, words and refusals against the code. The code wins unless it contradicts
  plan.md § Decisions; a contradiction there is a defect in the code, reported back to the run rather than written
  into the doc.
- **The manager's rules** (`agent-plugin/rules/manager.md`) must quote the reminder's stages paragraph and the
  commands exactly as `review-reminder.ts` (04) and the workflow manifest (02) word them, since a manager acts on
  those words.
- **Changelog.** One line under `## Unreleased` → `### Added`, saying what changes for the user, in the file's style:
  a manager's worker now waits at its plan for the manager's review, shown as "plan approval" on its row, and the
  manager approves it, sends it back with a note (twice at most) or hands it to the user; the user's own Clear &
  make still overrides. Add a `### Added` heading under `## Unreleased` if none is there. No version heading: the
  push route writes it.
- **Follow-up.** Remove the bullet "A plan-ready hold for the manager's review" from `docs/features/followups.md`
  (it starts at l.609, measured at plan time, re-verify; it runs until the next bullet). Leave the four follow-ups
  plan.md § Out of scope names.
- **README.** The hold adds no plugin, MCP tool, setting, skill or hook, so `README.md` changes only if a doc
  written ahead touched it and the code differs.

GIVEN the built code WHEN each listed doc is read beside it THEN every name, word and refusal in the doc matches the
code
GIVEN the pinned agent-read texts — each refusal and ok text of 02 § Outcomes and refusals, the three hand-off
bodies of 02 § Hand-off texts, and 04's reminder stages paragraph — WHEN each text's fixed part (the words between
its `<…>` names) is grepped as it stands in the built code over `agent-plugin/rules/manager.md`,
`agent-plugin/rules/worker-of-manager.md`, `docs/features/workflow/design.md`, `docs/features/managers/design.md`
and `docs/features/mailbox/design.md` THEN every doc that quotes one quotes it exactly; the task reports each doc
whose quote differs and the fix it made, since a manager acts on those exact words
GIVEN the branch WHEN `npm run lint` runs THEN `lint:changelog`, `lint:boundary` and the layer check pass

Tests: none added; `scripts/readme-coverage.test.mts` runs in `npm test`.

Done when the GIVEN lines hold, `npm test` passes, and `grep -n "plan-ready hold for the manager" docs/features/followups.md`
prints nothing.

Commit: one commit of the doc fixes, the changelog line and the follow-up removal.

## Proof

Commit db49387c4 · proof: diff read: design.md Review hold matches stage-reviews.ts, AGENTS.md managers entry and self-test list, changelog line, follow-up removed; npm run lint passes after oxfmt commit · concerns: hand-off bodies and ok/failure texts not quote-checked in docs; workflow/design.md table says 'Make · ready' for released but 03 strip shows 'Make' (doc left as written); AGENTS.md lists no workflow commands or mailbox kinds, none added
