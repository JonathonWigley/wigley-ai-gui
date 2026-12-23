# Reviewing looks

**Contents**

- **Intent** — why a critic sees a render before the user does.
- **A form with a look** — the critic, its report, and the call for each verdict.

## Intent

The user judges a look on sight, and a render that misses its reference costs the user a round. So before an item
that asks the user to judge a render reaches the user, a fresh critic compares the render with the reference the item
carries. The user alone signs a look off.

## A form with a look

A look item is a question with a `look` field; the hand-off's Looks block lists each one. Review the form's other items by
`reviewing-forms.md`.

1. Start the critic for each look item, with the inputs and prompt in [look-critic.md](../look-critic.md). The Images
   block gives the reference and render paths.
2. Put each critic's report in the `looks` argument of the call that ends the review, one entry per look item:
   `index` (the question's 1-based number) and `report` (the critic's final message, whole and unedited). The app
   reads the verdict, the `REGIONS` line and the checklist from the report, refuses a report not in the critic's
   shape, and records each entry (look-critic.md, Recording each round), so you record nothing by script. Never
   summarise or reword the critic's lines: the user and the worker see them as the critic wrote them.
3. **pass**: review the form as usual and call `pass_round` with the report in `looks`. The app adds the verdict line
   after the item's rationale, so the user sees the critic's view beside the render.
4. **fail, send-backs used 0 or 1**: call `send_back_round` with `round_id`, every look item's report in `looks`, and
   an optional `note` for the worker. The form ends unanswered and the user never sees it. The worker's `ask_round`
   returns the checklist and reference paths of each failed item, and the worker renders again and asks again; its
   next hand-off counts one more send-back. The tool carries everything the worker needs, so no message goes with
   it. When one failing look has used its two send-backs and another has not, send the form back: it goes back
   whole, and the spent look's count stays at two.
5. **fail, send-backs used 2**: call `pass_round` with the failing report in `looks`. The app leads the item's
   rationale with the verdict line and its checklist, and the user judges the render with the critic's view of it.
