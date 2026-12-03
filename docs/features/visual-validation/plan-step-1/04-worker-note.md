# 04 — Worker note: a true line on what a manager does with a form

Status: done
Type: Task
Rung: standard · a copy change in `src/plugins/managers/main/worker-note.ts` with its test rows, no new seam
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/worker-note.ts` · test `src/plugins/managers/main/worker-note.test.ts`
Consumes:  nothing
Produces:  nothing another task consumes

## What changes

`workerNote` writes the line ``- Your forms go to "${title}" first. It may answer them, pass them to the user, or send
them back.`` No manager tool sends a form back (step 2 adds `send_back_round`). After the change the line reads,
verbatim:

```text
- Your forms go to "${title}" first. It may answer them or pass them to the user. To send a look back, it recommends the form's send-back choice and posts its reasons to you.
```

This matches `auri:managing-workers` § Working for a manager (docs written ahead).

## Decisions

- Change only this line. The other note lines stay as they are.
- At plan time no test pins this line: `start.test.ts` and `link-notes.test.ts` build their expectations by calling
  `workerNote(...)`, and `worker-note.test.ts` asserts other lines.

## Tests

In `worker-note.test.ts`, one new test: the note contains the new line verbatim (`toContain`), and does not contain
`send them back`. The break it catches: a later edit puts the untrue claim back.

Done when: `npm test -- src/plugins/managers` passes and `grep -rn "send them back" src agent-plugin` prints nothing.
Commit: one commit for the group.

## Proof

Commit c7c1f4bf · proof: diff read: Produces present; wave 1 compile (py_compile, tsc, boundary) passed · concerns: send-back wording in managing-workers SKILL.md:161, forms SKILL.md:75, relay README:205 for task 08; return_round sends a form back to the user, not the worker
