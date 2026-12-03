# 08 — Doc re-read

Status: done
Type: Task
Rung: standard · doc edits only, checked against committed code; no code changes
Wave: 6 · Depends on: 07 (it reads every task's committed code and copies the `Changelog:` lines of 01–07)
Plan: [plan.md](plan.md)

Files:
- modify `agent-plugin/skills/forms/SKILL.md`
- modify `agent-plugin/skills/managing-workers/SKILL.md`
- modify `agent-plugin/scripts/relay/README.md`
- modify `docs/features/managers/design.md`
- modify `docs/features/session-popups/design.md`
- modify `docs/features/followups.md`
- modify `docs/features/primer/design.md`
- modify `docs/features/audio-picker/design.md`
- modify `docs/features/layouts/design.md`
- modify `docs/keymap.md`
- modify `AGENTS.md`
- modify `CHANGELOG.md`

Consumes:
- ← 01–07: the committed code of each task, and the `Changelog:` line in each task document.
- The docs listed under plan.md § Docs written ahead. They were written before the code, so a line may name a
  member, key, text or rule that the code does not have.

Produces: docs that match the committed code, and the `CHANGELOG.md` lines for this plan.

## Decisions

**Re-read each doc against the code.** For each doc under plan.md § Docs written ahead, read the whole doc and check
each line that names this plan's work against the committed code: member names, tool parameters (`wait`,
`round_id`), outcome `open`, the `forms.held` slot, command ids, key names, and every pinned text. The pinned texts
are in plan.md § Pinned values; the code's copy is the true one. Fix a stale line in the doc. When the code and
plan.md disagree, do not change the code: write the difference in the Proof as a concern for `wigley:make`.

**Lines outside Docs written ahead that this plan made stale.** Fix these too. Re-find each by its text, since the
line numbers move:
- `AGENTS.md` (about line 139-141): the forms service "with its per-session open form". After this plan a session
  holds several open forms.
- `AGENTS.md` (about line 436-439), the review hold: "that turn's end releases that one form". After task 04 the hold
  stays until the manager reviews the form.
- `AGENTS.md` (about line 966): "A popup holds several forms and shows them one at a time, oldest first … closing one
  shows the next". After task 01 the popup shows a tab per form and the user picks the active one.
- `AGENTS.md` (about line 1221): "owns the one open form per session".
- `AGENTS.md` (about line 1362), the forms layout parts list ("the rail's `railHead` and `railFoot` and the
  `pager` over …"): add the popup's `tabStrip` part that task 01 adds. Use the part name the committed
  `src/plugins/forms/layouts/layout.d.ts` gives.
- `docs/features/layouts/design.md` (about line 133), the `forms` row of the layout table: add the `tabStrip`
  part the same way.
- `docs/features/primer/design.md` (about line 34) and `docs/features/audio-picker/design.md` (about line 28)
  describe the shared form stack as "one open form per session, deadline, re-attach, hand-back". After this
  plan, the shared service holds several open forms per session, and a waiting call queues behind them; the
  primer and the audio picker, which only wait, still show one. Rewrite each line to say that.
- `agent-plugin/skills/primer/SKILL.md` (line 19, "A session holds one open primer and one open form at the same
  time") stays: the primer and picker keep waiting sends. Edit it only if the committed code makes it untrue,
  and then add the file to the commit and name it in the Proof.
- `docs/keymap.md`: task 01 adds the form tab keys. Check that the keys it names are the keys in
  `src/plugins/keymap.ts` after the sign-off.
- Any other line found in the re-read that this plan made untrue. Search `AGENTS.md`, `docs/` and `agent-plugin/`
  for `one open form`, `open form per session`, `one at a time`, `turn's end releases` and `oldest first`.

**`CHANGELOG.md`.** Under `## Unreleased`, add one line per user-facing change, in the repo's format (`AGENTS.md`
§ Changelog). Copy each `Changelog:` line from tasks 01–07, without any section word it starts with. Put each
line in this section:

| Task | Section |
|---|---|
| 01 | `### Added` |
| 02 | `### Changed` |
| 03 | `### Added` |
| 04 | `### Changed` |
| 05 | `### Added` |
| 06 | `### Changed` |
| 07 | `### Added` |
 Before you copy a line, check each key name,
command name and text in it against the committed code, and fix the line to match. A task whose document has no
`Changelog:` line adds no line. Make no other edit to `CHANGELOG.md`.

**`docs/features/followups.md`.**
- Remove the entry "A manager's forms as a queue, not a block" (about line 524). This plan builds it.
- Update the entry "Work continues while a forms round waits" (about line 619): say that the `wait: false` seam is
  built (`ask_round` with `wait: false` returns outcome `open` with a `round_id`, and the wake names the round_id),
  and keep the part of the entry that this plan does not build.
- Edit the followups file in the format the Backlog reads (`auri:backlog-format`).

## Behaviour

GIVEN the docs written ahead name a member, key or text WHEN the committed code names it differently THEN the doc
follows the code and the Proof names the difference.
GIVEN tasks 01–07 each carry a `Changelog:` line WHEN this task ends THEN `CHANGELOG.md` holds each line once, in its
section, under `## Unreleased`.
GIVEN this task ends THEN `followups.md` has no entry "A manager's forms as a queue, not a block", and its entry
"Work continues while a forms round waits" says the `wait: false` seam is built.

## Tests

None. This task changes no code. `npm run lint` checks the changelog (`lint:changelog`) and the doc links.

## Done when

1. Each doc above is re-read against the committed code and each stale line is fixed.
2. `CHANGELOG.md` holds the lines of tasks 01–07.
3. The two `followups.md` edits are made.
4. `npm run lint` passes, `lint:changelog` included.
5. The edits are committed.

Commit: one commit for the group: `docs: re-read forms-queue docs against the code, changelog and followups`.

## Proof

Commit df906886 · proof: diff read; lint and lint:changelog pass; pinned texts, keys, command ids and tabStrip checked against code · concerns: task 07's stale comments in managers manifest.ts and start.ts left for the review
