# 07 — Worker note and the ai skill line

Status: not started
Type: Batch
Rung: standard · a text change in `worker-note.ts` and its existing test, and one skill line
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (app): modify `src/plugins/managers/main/worker-note.ts` · test `src/plugins/managers/main/worker-note.test.ts`
Files (ai): modify `wigley-ai-marketplace/plugins/wigley/skills/unity-playtest/SKILL.md`
Consumes:  none
Produces:  the worker note's second line, verbatim below
Decisions:
- The second note line becomes exactly:
  `- Your forms go to "${title}" first. It may answer them or pass them to the user. It may send a look sign-off back to you with send_back_round: your ask_round then returns outcome "rework" with a checklist and the reference paths, and you render again against the reference and ask again. A look sign-off carries look: { sign_off: <choice number> } and its reference beside each render.`
- The ai skill's line in § Sign-off renders (today: `- each beside its reference or layout mock, labelled and with an approving choice starting \`Sign off\` and a send-back choice per \`auri:forms\` § Questions`) becomes:
  `- each beside its reference or layout mock, labelled, in a question carrying \`look: { sign_off: <choice number> }\` per \`auri:forms\` § Questions`
- The ai change is its own commit in the `ai` repo, in a worktree off `ai` main per `~/wigley-agents/WigleyRepos.md`
  § Commit and push step 1, and lands with the app change at close (one commit in each repo).
GIVEN a worker of a manager WHEN its note is built THEN the line above holds the manager's title and the words `send_back_round` and `look: { sign_off`
Tests:     `worker-note.test.ts` — its expected note text updated to the line above (no new test).
Done when: `npm test -- src/plugins/managers/main/worker-note.test.ts` passes (run with `source ~/.nvm/nvm.sh && nvm use` first); the ai diff is the one line.
Commit:    one commit in the app repo; one in the ai repo

## Proof
