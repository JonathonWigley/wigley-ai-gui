# 08 — Final verification

Status: not started
Type: Task
Wave: 7 · Depends on: 07 (runs after the test gate)
Plan: [plan.md](plan.md)

`wigley:make` walks these checks once, in its live session, after the test gate. The test gate runs the suites the
tasks name, filtered to the touched plugins (forms, workflow, managers, `src/shared/agent-plugin.test.ts` and the
python hook tests). The whole self-test runs only when the user asks.

Checks (the app run through the repo's `drive` skill, offscreen; nothing installed):

1. **Approval send-back, end to end** (expected). Run `npm run drive -- do forms.openRound '<json>'` (the drive
   skill, step 2) with a form holding a question tagged `kind: approval` and no `approves`, on a `sessions.open`
   row. The action's reply or the run's log carries 01's refusal text and no form shows. The same form sent again
   opens. If the drive action bypasses the wrapped service (it opens through the preview path), say so and fall back
   to 01's `start.test.ts` wiring case, naming the gap under Dropped.
2. **Determined-fix send-back** (expected). The same route: a `caused` finding with one `fix_now` choice and
   `recommend_action: fix_now` is refused with 04's text. The same finding with `kept_in_form` opens.
3. **Research entries** (expected). Seed a manager and a worker with `npm run drive -- do managers.seed
   '{"owned":1}'`, then open a form in the worker's `hostSessionId` with `forms.openRound`, so the app holds it for
   the manager. A review call needs the manager's agent to call `pass_round`; the drive has no action that calls a
   review tool as the manager row (checked at plan time: `npm run drive -- actions` lists none), so this check
   confirms the hold and the hand-off text's new Next line, and the refusal and saved `review.items[].research` are
   covered by 05's `start.test.ts` rows, named under Dropped.
4. **Agent guard** (expected). With the `managers.seed` row from check 3, run `agent-guard/hook.py` with
   `WIGLEY_SESSION_ROW` set to the seeded manager's `rowId` and the driven app's channel env that
   `hook_client.app_channel` reads (from the drive run's environment), feeding it a main-agent `git commit` Bash
   input and a Write input inside the app worktree. Each prints a PreToolUse deny naming the worker route. A Write to
   `/private/tmp/…` passes, and a `git -C <domain folder> commit -m x -- <file in it>` passes.
5. **Classifier denial reaches the Stop check** (low-confidence: the `PermissionDenied` event is read from the vendor
   docs and has not been measured here). In a Claude Code session the app started in auto mode, provoke one
   classifier denial, such as a call the classifier is known to block, chosen so that it touches no shared state if
   allowed. Then end the turn on a chat line. Confirm three things:
   - the `PermissionDenied` hook fired, from the hook's log
   - the Stop check sent the turn back once with 02's text
   - a turn ending on an open form is not sent back
   If no safe denial can be provoked, name this in the wrap-up's `Not checked:` line.
6. **M34 reads saved research** (after landing). Once the app has a post-change review call saved (from check 3 or
   any real manager session after install), run the retro's manager checks for that manager row and confirm M34
   counts the call as a case with no miss. With no post-change review call available before the run ends, name
   M34's live read in the wrap-up's `Not checked:` line; 06's unit tests cover its logic.

## Landing (last step)

1. `wigley:make`'s close lands the app branch: `wigley-push` of the app worktree.
2. Then `wigley-push /Users/jonathonwigley/Documents/.worktrees/ai-retro-builds-06` lands 06's and 07's ai-repo
   commits (plan.md, Landing order). No install: the result names that an app install makes the checks live.

## Proof
