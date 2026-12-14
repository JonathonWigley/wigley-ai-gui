# 06 — ai repo: prose deletions and the research audit

Status: done
Type: Batch
Rung: hard · crosses into the ai repo and moves the retro audit's data source from transcript text to the saved round files
Wave: 6 · Depends on: 01 (the ClaudeCode.md deletion rests on its approves send-back), 02 (the ClaudeCode.md deletion rests on its Stop check), 04 (the triage.md deletion rests on its determined-fix check), 05
Plan: [plan.md](plan.md)

Files (ai): modify `wigley-agents/ClaudeCode.md` · modify `wigley-ai-marketplace/plugins/wigley/skills/review/triage.md` ·
            modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/research.py` ·
            test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_research.py` ·
            modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json` ·
            modify `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json`
Consumes:  saved round files `review.items[].research` and `review.answers[].research`, each `{searches, findings, outcome}` ← 05
           `ReviewResearch` field names `searches`, `findings`, `outcome` ← 05
Produces:  M34 in `manager_checks/research.py` judges `pass_round`, `answer_round` and `send_back_round` calls from the
           saved round's `review`. No interface another task consumes.

## Mandatory reads for this task

`~/wigley-agents/WigleyRepos.md` (§ Commit and push, § Root agent files). The `ai` repo has no root `AGENTS.md`:
read `wigley-ai-marketplace/AGENTS.md` through its last line (§ Changing a plugin and § Done). `wigley-agents/AGENTS.md`
is already imported into every session.

## Decisions

- **Route.** Run the work in its own ai worktree, per WigleyRepos.md § Commit and push:
  `git -C /Users/jonathonwigley/Documents/ai worktree add -b retro-builds-06 ../.worktrees/ai-retro-builds-06 main`.
  Commit there and do not push: 07's ai-repo fixes ride this worktree, and 08's last step runs
  `wigley-push /Users/jonathonwigley/Documents/.worktrees/ai-retro-builds-06` after the app branch has landed
  (plan.md, Landing order), so the prose deletions never go live before the checks that replace them. That route
  carries the user's standing approval for the merge and the push. This task never touches the app worktree.
- **Version.** The wigley plugin changes (the retro script and `triage.md`), so this commit bumps `version` by PATCH
  in both wigley manifests (`wigley-ai-marketplace/AGENTS.md` § Changing a plugin). Read the number from
  `origin/main` after a fetch. `plan.md`'s "Version bumps" out-of-scope line covers the app's `changelog:release`
  only. `wigley-agents/ClaudeCode.md` is in no plugin and carries no bump.
- **How the audit reaches the round files.** It already loads them. `sources.load` reads every saved round under
  `answers.ROUNDS_DIR` (`~/.agents/wigley-forms/rounds/`) into `sources.rounds`, each as `_round_as_of(record,
  until)`, which keeps `review`. A review call's `round_id` is the round file's `id`: the app's held form id is the
  saved record's id (`review.ts` passes `roundId: form.formId`). M34's guard keeps its sources as they are, with
  `rounds` not added. A review call whose round is not loaded is counted in the note, never as a miss, so a missing
  rounds folder leaves the `ask_round` half of the check running.
- **Which calls M34 judges, and how.** The call set grows from `ask_round` and `pass_round` to `ask_round`,
  `pass_round`, `answer_round` and `send_back_round`. A call that did not succeed (`delegation.succeeded`) is skipped,
  since the app saved nothing for a refused review call. Calls before the rule's start stay in the `before` count as
  today, a review call included, and count in `before_searched` through `_recalled`, as an `ask_round` does.
  - **`pass_round`, `send_back_round`:** the entries are the round record's `review.items`.
  - **`answer_round`:** the entries are `review.answers`.
  - **No round record with that id, or a record whose `review` is null:** counted as "no round file" in the note,
    with no case and no miss.
  - **Entries empty** (a look-only form, or a pre-change `pass_round` with no items): skipped, with no case and no
    note count. A look-only form and an old empty pass cannot be told apart from the file, and neither is a miss;
    the note says nothing about them.
  - **No entry carries a `research` key:** the call is from before 05's change. It is counted as a "saved before
    research entries" call in the note, with no case and no miss. After 05 the app refuses every review call that
    lacks an entry, so no post-change file looks like this. That makes absence a safe marker of an older call, and the
    window that spans the change drops these calls without a false miss.
  - **Otherwise** it is a case. It is a miss when any entry lacks a `research` object, with the detail
    `<tool>: saved review has no research on <n> of <m> items`.
- **`ask_round` (the manager's own form).** The research line is gone, so an `ask_round` counts as researched when
  `_recalled` holds (a research search earlier in the turn or the previous turn, or a finding id in the input), or
  when its input has at least one question and every entry of `input["questions"]` is researched: it carries a
  `research` object, or it is exempt as the app exempts it (a look sign-off, with a `look` key, or a question with a
  non-empty `approves`). Findings, notices and memory reviews are not read. The miss detail becomes `ask_round with no research search, finding id or research field`.
- **What is deleted from `research.py`:** `RESEARCH_LINE_OPENING`, `_SOURCE_ID`, `_VERDICT`, `RESEARCH_LINE`,
  `_research_line_state` and `_assistant_text_before`, and the `malformed` miss. Grep `manager_checks/` and `tests/`
  for each name first, and remove only names nothing else uses.
- **The note.** It keeps its current opening, `<before> forms before the rule (<iso>), <k> of them with a search`. It
  adds `; <n> review calls saved before research entries` when n > 0, and `; <n> review calls with no round file` when
  n > 0.
- **Other "Research check" references.** A grep of the ai repo at plan time found live references only in
  `research.py` and its test, and this task removes them both. The rest are records and stay as written:
  - `wigley-agents/learning/candidates/` and `learning/archive/`
  - `learning/runs.md`
  - the `domains/*/intake.jsonl` rows, which are about `research check` of watch reports and are another tool
  - `wigley-agents/research/reports/`
  - `docs/features/research-recall/benchmark/forms.json`
- **`learning/INDEX.md` and `learning/review-queue.md`.** Both open by saying `ledger.py` writes them from the
  candidate files ("edit the candidate files, not this one"), so they are left unedited. Their mentions come from two
  candidates:
  - `manager-research-check-line-full-ids` teaches how to cite ids in the `Research check:` line, so its lesson is
    moot once the line is gone. Closing it (`ledger.py reject manager-research-check-line-full-ids --reason …`) changes
    the Agent Learning domain's ledger, which belongs to that domain's manager. The task names it in its report as a
    candidate to reject, and the wrap-up carries it to that manager. The task runs no ledger command.
  - `manager-checks-research-skipped-before-form` teaches research before every form, and that lesson still holds:
    M34 keeps measuring it. It stays watching.
- **Last step: the prose deletions.** These go in the same commit as the audit.

## Pinned texts

`wigley-agents/ClaudeCode.md` § Harness, in the auto-mode classifier bullet. Match the text across its line breaks,
then rewrap the bullet at the file's width.

Before:

> In a session the app started, a turn that stops for such an approval ends on a form, never a chat line (`AGENTS.md` § Communication), and every choice that approves the action carries `approves` (`auri:forms` § Questions), an unrecommended choice and a pick that bundles the action into a larger step included: the app posts the pick into the running turn as the user's own message, which the classifier reads, so the user answers once. An untagged choice posts nothing, so the call is blocked: the agent asks again in a form whose choice carries `approves`.

After:

> The app posts the pick of a form choice tagged `approves` into the running turn as the user's own message, which the classifier reads, so the user answers once; an untagged choice posts nothing, so the call stays blocked.

The sentences on both sides stay as written. The sentence before ends "…or editing the agent's own settings or
hooks.", and the sentence after opens "The agent asks in a one-line chat message, naming the action and any bypass,
only where no form can carry the approval: …".

`wigley-ai-marketplace/plugins/wigley/skills/review/triage.md` § Building a form. Delete this sentence (L79–81 at
plan time):

> A lane's `open` mark is re-judged first against `decisions.md` § What is a finding › Determined and open: a finding that is determined there is applied or sent to a worker and shown as a notice, never asked.

The paragraph then reads: "Before the form is sent, each finding goes through `~/wigley-agents/deciding.md` § Asking
and names the **The user decides** line it falls under. A finding that names none is applied or sent to a worker and
shown as a notice, or, when it is a decision the agent settled, as a Decided notice." Both sentences stand on their
own. Rewrap the paragraph.

Miss details and note fragments in `research.py`:
- `ask_round with no research search, finding id or research field`
- `<tool>: saved review has no research on <n> of <m> items`
- `review calls saved before research entries`
- `review calls with no round file`

The module docstrings of `research.py` and the test say what M34 now reads: a research search, a finding id or a
question's research field for `ask_round`, and the saved round's research entries for the three review calls.

## Behaviour

GIVEN a pass_round after the rule whose round file's `review.items` all carry research WHEN M34 runs THEN it is one case and no miss
GIVEN an answer_round whose round file's `review.answers` all carry research THEN it is one case and no miss
GIVEN a send_back_round whose `review.items` carry research THEN it is one case and no miss
GIVEN a pass_round whose round file's review has no research on any entry WHEN M34 runs THEN no case, and the note counts 1 review call saved before research entries
GIVEN a pass_round whose round_id matches no round file THEN no case, and the note counts 1 review call with no round file
GIVEN a pass_round whose result is an error THEN it is no case
GIVEN a pass_round whose review has research on one of two items THEN one miss reading `pass_round: saved review has no research on 1 of 2 items`
GIVEN an answer_round whose `review.answers` have research on one of two THEN one miss reading `answer_round: saved review has no research on 1 of 2 items`
GIVEN a send_back_round whose `review.items` have research on one of two THEN one miss reading `send_back_round: saved review has no research on 1 of 2 items`
GIVEN a pass_round whose one entry carries `research` as a string and the other an object THEN one miss, `1 of 2 items`
GIVEN an ask_round whose every question carries research, with no search and no finding id THEN no miss
GIVEN an ask_round with one look question (no research) and one researched question, with no search and no finding id THEN no miss
GIVEN an ask_round with no search, no finding id and a question without research THEN one miss with the ask_round detail

## Tests

`tests/test_manager_checks_research.py`, `ResearchBeforeFormsTest`:
- `test_forms_after_the_rule_need_a_search`: drop the four `Research check:` rows ("research line", "retired outcome
  words", "ids on a send back", "malformed research line"). Change "pass_round counts too" to a pass_round with no
  round file, which now counts 0 cases. Add rows for the two `ask_round` cases above, using `input={"heading": "Pick",
  "questions": [...]}`.
- New `test_review_calls_are_judged_by_their_saved_research`, a table over the review-call rows above. Each plants a
  `fakes.round_rec("1764-aaaa", …)` with `review` set on the record, the way the M35 test's `manager_gave` does, and a
  `form_turn(..., name=<tool>, input={"round_id": "1764-aaaa"})`. The refused row adds `fakes.tool_result(<call id>,
  "refused", at, is_error=True)`. Each row asserts `(status, total, count)`, the miss details, and the note fragment
  where one applies.
- `test_forms_before_the_rule_are_counted_in_the_note` stays as it is.

Run `(cd plugins/wigley/scripts/retro && python3 -m unittest discover -s tests -t .)` and the five checks in
`wigley-ai-marketplace/AGENTS.md` § Done, from `wigley-ai-marketplace/` in the worktree.

## Done when

The retro unit tests and the five § Done checks pass in the worktree. `grep -rIl "Research check"` over
`wigley-ai-marketplace` prints nothing. Over `wigley-agents`, it prints only the records Decisions lists: files under
`learning/`, `domains/*/intake.jsonl`, `research/reports/` and `docs/features/research-recall/benchmark/forms.json`.
The commit sits unpushed in the ai worktree (pushed in 08). The task's report names the
`manager-research-check-line-full-ids` candidate for the Agent Learning manager. The audit's run against real
sessions is checked in "08 Final verification", check 6.

## Commit

One commit in the ai worktree (`retro-builds-06`) holding every file above. Its message says the audit now reads
review research from the saved round files, and that the two rules the app now enforces are deleted. No push here:
08 runs `wigley-push` after the app branch lands.

## Proof

Commit ai:511bc81ba · proof: diff read: ClaudeCode.md approves paragraph cut, triage.md sentence deleted, M34 judges four tools by saved review research, Research check: parser gone (grep clean in marketplace); retro unittests (408) pass · concerns: M34 may report a false miss on a pass_round entry for an exempt item (look sign-off, repeat question) saved with no research; candidate manager-research-check-line-full-ids is moot (Agent Learning manager to reject)
