# 15 — Doc re-read

Status: not started
Type: Task
Rung: standard · doc-only, written against settled code
Wave: 6 · Depends on: 01–14 (each doc below describes their committed code)
Plan: [plan.md](plan.md)

Files:
- modify `docs/features/acp-adapter/design.md`
- modify `docs/features/agent-harnesses/design.md`
- modify `docs/features/session-host/design.md`
- modify `docs/features/agent-chat/design.md`
- modify `AGENTS.md`
- modify `README.md`
- modify `agent-plugin/scripts/relay/README.md`
- modify `docs/features/followups.md` (the "In-app terminal sign-in for an ACP agent" follow-up, about line 256,
  written ahead with a mark)

Consumes:  the committed code of tasks 01–14
Produces:  nothing code reads

Decisions:
- Each doc above was written ahead (plan.md § Docs written ahead) or changed by a task. Check it line by line
  against the committed code: every name, path, setting, field, method, error code and behaviour it states. Fix each
  stale line in place, to `wigley:writing-for-agents`.
- `README.md`: the `acp` plugin, its `acp.agents` setting path, and anything else the task commits added, as
  `scripts/readme-coverage.test.mts` requires.
- `AGENTS.md`: the `acp/` and `src/shared/hosted-agent/` tree entries name the files the tasks created, and the
  self-test list in § Running and testing names any self-test script tasks 12–14 added.
- `agent-chat/design.md` § Clear (about line 496, measured at plan time) still says an alias clears any session,
  whatever its harness: rewrite it to task 04's per-harness aliases (04 left it, since 03 edits that file in Wave 1).
- `AGENTS.md`'s `processes/` tree entry (about line 261) names `findProgram` (task 07).
- `design.md` § Preconditions: name which of Auri's later entries (1.9, 2.1, 2.2, 2.3, 2.5, 3.6) the adapter already
  folds when Auri advertises them, as built.
- `followups.md`: check the sign-in follow-up against task 11's committed `logIn` (the command named in the error)
  and remove its mark.
- The docs written ahead reached `main` with the parked plan, so each line the code did not have yet carries a mark
  "planned in `acp-adapter`, not built yet". Some marks start with a capital (`Planned in`), and some wrap the phrase
  over two lines. Measured at plan time: `AGENTS.md` lines 76, 139, 438 and 1169–1170;
  `docs/features/acp-adapter/design.md` line 3; `docs/features/agent-harnesses/design.md` lines 19, 60, 83 and 118;
  `docs/features/session-host/design.md` lines 76 and 248–249; `docs/features/agent-chat/design.md` lines 71 and
  110; `docs/features/followups.md` lines 256–257. Remove every such mark once its line matches the code. Both
  commands below print nothing when done; the second catches a mark wrapped after "planned in":
  - `grep -rniE "planned in .acp-adapter" AGENTS.md README.md docs agent-plugin --exclude-dir=plan-acp-adapter`
  - `grep -rniE -A1 "planned in *$" AGENTS.md README.md docs agent-plugin --exclude-dir=plan-acp-adapter | grep -i
    "acp-adapter"`

GIVEN the code of tasks 01–14 committed WHEN each listed doc is read against it THEN no line states a name, path or
behaviour the code does not have.

Tests:     none (doc-only)
Done when: every listed doc checked and fixed; `npm run lint` passes (its boundary and changelog checks read these
           files); `npm test -- scripts/readme-coverage.test.mts` passes
Commit:    one commit for the group
