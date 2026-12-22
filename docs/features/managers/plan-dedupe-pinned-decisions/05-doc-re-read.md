# 05 — Doc re-read

Status: done
Type: Task
Rung: standard · default
Wave: 3 · Depends on: 01 (reads its code), 02 (reads its code), 03 (reads its code), 04 (reads its code)
Plan: [plan.md](plan.md)

Files:     modify `agent-plugin/rules/manager.md` · modify `agent-plugin/rules/worker-of-manager.md` · modify `docs/features/managers/design.md` · modify `docs/features/mailbox/design.md`
Files (ai):  modify `wigley-agents/tools/decision/README.md`
Consumes:  the committed code of 01–04
Produces:  docs true to the code
Decisions:
- Check each doc written ahead (plan.md § Docs written ahead) line by line against the committed code; fix every
  stale line; drop the README's `(planned in dedupe-pinned-decisions, not built yet)` mark.
- `docs/features/mailbox/design.md` line ~150 (`decisions-pinned` event): check its wording still holds.
- Search `~/Documents/ai/wigley-agents` and the app repo for `decision show <domain> --brief --qualified`,
  `Decisions in force (<domain>)` and `decisions-in-force-`, and fix each stale mention (the managers domain README
  lines 44 and 57 included).
- No version bump by hand: `wigley-push` runs the app's `changelog:release`; the ai repo's marketplace bump does not
  apply (no plugin file changes in ai).
Done when: every doc line matches the code; committed per repo
Commit:    one commit per repo

## Proof

Commit 4c879c156 (app), 726038a25 (ai) · proof: diff read: manager.md, design.md, AGENTS.md map and decision README match dd7255c81/52eb60a5c; stale-mention search clean · concerns: AGENTS.md was outside Files: its managers map still named DECISIONS_IN_FORCE and createWorkerDecisions; a learning/ candidate describes the old manager step 1, left out of scope
