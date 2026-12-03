# 07 — Worker note and the ai skill line

Status: done
Type: Batch
Rung: standard · a text change in `worker-note.ts` and its existing test, and one skill line
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (app): modify `src/plugins/managers/main/worker-note.ts` · test `src/plugins/managers/main/worker-note.test.ts`
Files (ai): modify `wigley-ai-marketplace/plugins/wigley/skills/unity-playtest/SKILL.md` · modify
           `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json` · modify
           `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json`
Consumes:  none
Produces:  the worker note's second line, verbatim below
Decisions:
- The second note line becomes exactly:
  `- Your forms go to "${title}" first. It may answer them or pass them to the user. It may send a look sign-off back to you with send_back_round: your ask_round then returns outcome "rework" with a checklist and the reference paths, and you render again against the reference and ask again. A look sign-off carries look: { sign_off: <choice number> } and its reference beside each render.`
- The ai skill's line in § Sign-off renders (today: `- each beside its reference or layout mock, labelled and with an approving choice starting \`Sign off\` and a send-back choice per \`auri:forms\` § Questions`) becomes:
  `- each beside its reference or layout mock, labelled, in a question carrying \`look: { sign_off: <choice number> }\` per \`auri:forms\` § Questions`
- The ai change is its own commit in the `ai` repo, in a worktree off `ai` main per `~/wigley-agents/WigleyRepos.md`
  § Commit and push step 1, and lands with the app change at close (one commit in each repo).
- **The ai commit bumps the wigley plugin's version.** `wigley-ai-marketplace/AGENTS.md` § Changing a plugin: every
  change to a plugin bumps `version` in both manifests (`plugins/wigley/.claude-plugin/plugin.json` and
  `plugins/wigley/.codex-plugin/plugin.json`) in the same commit, and the pre-push hook refuses a push without it.
  The bump is a patch bump above the version on `origin/main` of `ai` at commit time (a doc-only skill change; the
  repo names no other level). Both manifests get the same version.
GIVEN a worker of a manager WHEN its note is built THEN the line above holds the manager's title and the words `send_back_round` and `look: { sign_off`
Tests:     `worker-note.test.ts`, `workerNote_FormLine` rewritten: the note contains `send_back_round`,
           `outcome "rework"` and `look: { sign_off`; the `send-back choice` and `not.toContain('send them back')`
           asserts go. Its comment becomes: `// Breaks if the note stops telling a worker how a manager sends a look
           sign-off back, or how to mark one.` Rename the test to `workerNote_FormLine: names send_back_round and the
           look field`.
Done when: `npm test -- src/plugins/managers/main/worker-note.test.ts` passes (run with `source ~/.nvm/nvm.sh && nvm use` first).
           In the ai worktree's `wigley-ai-marketplace/` folder: `python3 scripts/check_manifests.py`,
           `python3 scripts/check_manifests.py --against origin/main`, `python3 scripts/check_pointers.py` and
           `claude plugin validate .` pass; the ai diff is the skill line and the version in the two manifests.
Commit:    one commit in the app repo; one in the ai repo

## Proof

Commit f3853f253 (app), 17e11a19a (ai) · proof: diff read: every Produces present; wave 1 typecheck passed; tests at the gate; ai check_manifests, --against origin/main and plugin validate passed; check_pointers fails on a pre-existing peer learning file on origin/main (stream-g-deciding-import.md:11), not this diff · concerns: none
