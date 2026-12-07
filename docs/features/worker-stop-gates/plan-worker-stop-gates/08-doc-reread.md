# 08 — Doc re-read

Status: done
Type: Task
Rung: standard · doc-only, against committed code
Wave: 5 · Depends on: 06, 07 (reads their committed code and data)
Plan: [plan.md](plan.md)

Files:     modify `docs/features/worker-stop-gates/design.md` · modify `agent-plugin/rules/manager.md` · modify `agent-plugin/skills/writing-auri-json/SKILL.md` · modify `.agents/skills/drive/SKILL.md` · modify `README.md` · modify `AGENTS.md` · modify `CHANGELOG.md`
Decisions:
- Check each doc written ahead (commit 31e905e93) line by line against the committed code: the reason texts, body-line wording, field names and defaults, the hook row. Fix every stale line in the doc, unless the code is the one that strayed from a user decision — then report it as a finding instead.
- `AGENTS.md` § Architecture: add a `checks/` entry in the plugin list beside `live-view/` (manifest, contract, `checks-reader.ts`, `check-runs.ts`, `session-facts.ts`, what each does, `docs/features/worker-stop-gates/design.md`); add `stop-gate.ts` to the managers entry beside `completion-check.ts`; name `managers.stopGate` in the list of hook handlers beside `managers.completionCheck` (line ~809 at plan time); name `src/shared/command-match.ts` (and `path-glob.ts` if 04 made it) where `bash-command.ts` is listed.
- `CHANGELOG.md` `## Unreleased`: under `### Added`, one line each — a manager's worker is stopped (twice at most) when it changed code and reported nothing, or a check its change needs failed, went stale or never ran; the manager's stop event shows the worker's checks, diff, deleted or skipped tests, commits with push state and the gate's outcome, and flagged work goes back to the worker twice before the user is asked; `auri.json` takes a `checks` section.
Done when: every doc matches the code; `npm test` passes the README and changelog coverage tests.
Commit:    one commit for the group

## Proof

Commit 441612b28 · proof: diff read: every listed doc edited; lint coverage runs at the test gate · concerns: AGENTS.md mailbox entry lacks StoppedWorker facts, gate, flagged and messagesOf
