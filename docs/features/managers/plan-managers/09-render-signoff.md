# 09 — First render sign-off

Status: done
Type: Task
Rung: hard · judges a look against the approved mock and edits layout CSS on the user's feedback
Wave: 7 · Depends on: 04 (its popup status shows in the stills), 07, 15 (the second render shows the slim worker rows the user asked for in Harness 3588)
Plan: [plan.md](plan.md)

The main agent runs this task in its own session, not in a subagent: it waits on the user's answer, which comes
through the chatroom.

Files:     modify `src/plugins/sessions/layouts/default/layout.css` · modify `src/plugins/managers/layouts/default/layout.css`
           (only when the user asks for a change)
Consumes:  the Managers section, row tags and row parts ← 07; nesting, folding and the `accent-outline` tone ← 02;
           the popup status `<status> · <n> more` ← 04
Produces:  the user's sign-off on the Managers section's look, recorded in the Run log under Rulings
Decisions: the approved mock is `docs/features/managers/mock.md` (user, 2026-12-01) · the user signs off on the first
           real render before any later look work (user) · questions go to the session "Auri Build Master" in the
           chatroom as a `question`, which passes them to the user (user's instruction for this run)

Steps:

1. Load the project skill `drive` (`.agents/skills/drive/SKILL.md`) and start a drive run of the worktree.
2. Set up the sample in the run's own home: five sessions; tag one a manager with `managers.toggleManager`; attach two
   workers in two different projects with `managers.attach`; give one worker an open form so it shows `needs you`;
   tag a second manager with one worker. Keep the first manager's process at rest (no process), so a worker's form
   shows in its popup at once; open a form in each of the first manager's two workers, so its popup holds two forms.
   Send `fake: hold` to the second manager, so its turn stays open, then open a round in its worker: the round is
   held and the worker shows `At manager`.
3. Capture the side bar with both managers open. Then fold the second manager with `za` and capture it again. Also
   capture the cursor on a worker row, so the cursor prompt shows. Capture the first manager's popup with its two
   forms, so its status reads `<status> · 1 more`.
4. Read each still against `mock.md`: the section sits above Recent; the manager row has the chevron, the outlined
   accent `Manager` tag and the foot line `2 workers · 1 needs you`; the workers sit indented behind the vertical
   rule, each with its project chip first; a worker whose form waits on its running manager shows `At manager`
   as quiet `idle`-tone activity text (the default layout capitalises the word; ruling C7; set up one such worker under the second manager, whose
   process runs); the folded manager shows only its own row and foot line; the popup with
   two forms shows one form, headed `Form from <worker>`, and its status reads `<status> · 1 more` (plan decision,
   Ruling R7: `· N more`, not `Form 1 of N`). Fix any defect the stills show before sending.
5. Post a `question` to "Auri Build Master" with the stills' absolute paths, one line per point of step 4, and two
   choices: "1. Approve the look (recommended)" and "2. Change it (say what)". Wait on the answer.
6. Apply each change the user asks for, render again, and send again until the user approves.

Done when: the user approved the look in the chatroom answer; any change it asked for is committed.
Commit:    one commit for any look change; none when the user approves the first render

## Proof

Commit 90f6e935 · proof: second render stills (scratchpad render-09b) approved by the user through Harness 3782 with line 2 reordered and spend dropped; managers page tests 49 pass; typecheck clean · concerns: no managers.* drive action; fake hold cannot keep At manager up (render used fake cold + chat.holdCompactions)
