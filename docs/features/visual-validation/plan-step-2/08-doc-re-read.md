# 08 — Doc re-read

Status: done
Type: Batch
Rung: standard · doc-only: prose checked against committed code
Wave: 4 · Depends on: 01–07 (reads their committed code)
Plan: [plan.md](plan.md)

Files:
- `agent-plugin/skills/managing-workers/SKILL.md`
- `agent-plugin/skills/managing-workers/look-critic.md`
- `agent-plugin/skills/forms/SKILL.md`
- `agent-plugin/scripts/relay/README.md`
- `docs/features/managers/design.md`
- `AGENTS.md`
- `README.md`
- `CHANGELOG.md`
- `docs/features/followups.md`
Consumes:  every Produces of 01–07
Produces:  the docs written ahead, true to the committed code
Decisions:
- Read each doc written ahead (plan.md § Docs written ahead) line by line against the committed code: tool and
  argument names, the `rework` payload and saved field, refusal texts the docs quote, the hand-off lines, the store
  path and line shape, record.py's report line. Fix every stale line in the doc, never the code; a code/plan
  mismatch found here goes to the run's main agent as a finding.
- No doc quotes the hand-off's `Next:` line. Check that managing-workers `SKILL.md` § A form hand-off (which lists
  `Next:` among the message's parts) and `design.md`'s review-hold bullet ("the tools to call next") still describe
  it. Add 06's look-round Next line to `SKILL.md` only if its steps need it.
- These claims were corrected in the docs at plan time. Check each one against the committed code:
  - `look-critic.md`: `action` is `send_back` for a fail entry of a `send_back_round` call and `pass` for every
    other entry (05); the `open` class covers a question with no `look` field and an entry with neither choice nor
    notes (04).
  - `forms/SKILL.md` § Questions and `relay/README.md`: a look question's reference counts only as a markdown or
    `<img>` image, never an html `<!-- Mock` mock (01); the refusals for a `sign_off` choice that approves an action,
    for a missing reference or render, and for two look questions with one title (01).
  - `managing-workers/SKILL.md`, `relay/README.md`, `design.md` and `CHANGELOG.md`: the `Images:` block names each
    absolute-path image in a question's summary or context, a finding's `finding` or a notice's `context`, not every
    image (01, 06).
  - `design.md`: the before-user hand-off of a look round waits for the send-back count read, and a failed read logs
    and counts 0 (06); the reminder text quoted there equals `reviewReminderText` (05).
  - `relay/README.md` and `managing-workers/SKILL.md` step 4: a mixed form goes back whole and the spent look's
    count stays at 2; `send_backs.used` is at most 2 (03, 05).
- Check README tool coverage and the changelog lint: `npm test -- scripts/readme-coverage.test.mts` and `npm run lint:changelog`.
Done when: every listed doc agrees with the code; the two checks pass.
Commit:    one commit for the group

## Proof

Commit 9b221c306 · proof: diff read: four doc fixes true to the code; readme-coverage passed after TOOL_COUNT 40->41; lint:changelog passed · concerns: README.md:378 look-checks row says the hook refuses a look sign-off with no reference, but the hook still gates only kind design (pre-existing)
