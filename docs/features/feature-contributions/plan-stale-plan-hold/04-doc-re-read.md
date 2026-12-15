# 04 — Doc re-read

Status: done
Type: Task
Rung: standard · edits existing docs against settled code
Wave: 3 · Depends on: 01 (it reads its committed code), 02 (it reads its committed code), 03 (it reads its committed code)
Plan: [plan.md](plan.md)

Files:     modify `docs/features/feature-contributions/design.md` · modify `agent-plugin/skills/writing-auri-json/SKILL.md`
Decisions:
- Read each doc written ahead (commit 738c7abb8) line by line against the committed code of 01, 02 and 03: § Validation's last good paragraph against `registry.ts`, the predicate table and `PredicateDecl` against `contributions.ts` and `triggers.ts`, § The plan capability against `uses-plan.ts`, the Large example's `planReady` and `make` triggers against `sample-auri.json`, and the Predicates line in `writing-auri-json/SKILL.md`.
- Fix every stale line; leave the rest.

Done when: each doc agrees with the code; fixes committed
Commit:    one commit for the group, or none when nothing changed

## Proof

Commit b85b5533c · proof: diff read: each changed line checked against registry.ts and workflows-reader.ts · concerns: design.md's last good end sentence lost an 'or' between 'leaves the scan' and 'its file loads' — for the review
