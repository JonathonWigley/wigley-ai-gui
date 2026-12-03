# Visual validation, step 2 — plan stub

**Contents**

- **Intent** — what step 2 adds on top of step 1.
- **What it builds** — images on the hand-off, `send_back_round`, and the `pass_round` guard.
- **What it changes in step 1's text** — the stand-ins step 2 retires.
- **When to plan it** — after the forms-queue build lands.

Step 1 (`plan-step-1/`) gave the manager a look critic in skill and hook text alone. Its send-back is a stand-in:
the manager passes the form with its recommendation changed to the send-back choice, so the user still sees a render
that failed. Step 2 is the app work that lets a failed render go back to the worker before the user sees it, and
makes the manager's look at each render a fact the app checks. Source: research R33 (option B, steps 2 to 5) and
decision D49.

## What it builds

- **V1. Images on the hand-off.** The form hand-off message (`handOffText` in `src/plugins/forms/main/review.ts`)
  sends `images: []`, so the manager gets image paths as text. Collect each absolute image path from the held items
  and attach the images to the hand-off message, so the manager sees each render without a Read it may skip.
- **V7. `send_back_round`.** A new `auri` tool: the manager ends a held round back to its worker, unanswered, with
  callouts: the critic's checklist and the reference paths. The worker's `ask_round` returns an outcome that says
  the form was sent back, with the callouts. The worker renders again and asks again. The round file records each
  send-back (it already has a `sent_back` field to check).
- **V2. The `pass_round` guard.** `pass_round` and `answer_round` refuse a round with an image item when the
  manager's turn holds no Read of that image path (a tool-call guard in the app, or a PreToolUse hook on the tool).
- **G9, app half.** A plan-ready event that holds the worker at plan-ready for the manager's review, as a form is
  held, instead of the stop report alone.
- **V4, app half.** `start_session` and `set_worker_rules` take reference image paths, and the forms popup shows the
  reference beside a render.

## What it changes in step 1's text

- The pinned manager rules (`agent-plugin/rules/manager.md`) § A form with a look, step 4: `send_back_round` replaces the changed recommendation and
  the post. Attempt 3 stays the user's.
- The pinned worker rules (`agent-plugin/rules/worker-of-manager.md`), the worker note in `src/plugins/managers/main/worker-note.ts`,
  and `auri:forms` § Questions: the send-back choice is no longer needed, and the worker's `ask_round` outcome for a
  send-back is named instead.
- `agent-plugin/rules/look-critic.md` § Recording each round: `record.py report` reads the round file's send-backs as well as the
  user's choice.

## When to plan it

Plan it with `wigley:feature` once the forms-queue build (`plan/forms-queue`) is on `main`: that build reshapes the
forms review code this step changes.
