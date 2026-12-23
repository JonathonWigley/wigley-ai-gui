# 07 — Doc re-read

Status: done
Type: Task
Rung: standard · default
Wave: 5 · Depends on: 01 (reads its code), 02 (reads its code), 03 (reads its code), 04 (reads its code), 05 (reads its code), 06 (reads its code)
Plan: [plan.md](plan.md)

Files:     modify `docs/features/background-waits/design.md` · modify `docs/features/agent-chat/claude-stream.md` · modify `docs/features/mailbox/design.md` · modify `AGENTS.md`
Decisions:
- Check each line these docs hold about the stuck watch against the committed code, and fix each stale line.
- Drop every "planned in `plan-stuck-stop`, not built yet" mark. In § Status the stuck watch reads "built". The stated length keeps its planned marks.
- `AGENTS.md`'s chat exports list gains `stopTask` and `findTask`.
- `wigley-push` sets the version. This plan bumps none.
Done when: `grep -rn "plan-stuck-stop" AGENTS.md docs --include='*.md' --exclude-dir=plan-stuck-stop` prints nothing
Commit:    one commit for the group

## Proof

Commit 9bb387c77 · proof: diff read against the code; the plan-stuck-stop grep prints nothing · concerns: none
