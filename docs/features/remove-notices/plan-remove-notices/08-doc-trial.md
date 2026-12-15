# 08 — doc-trial stops reading notices

Status: not started
Type: Batch
Rung: standard · removes one item kind from doc-trial's evidence parser and renderer, following the `question` kind beside it, plus two doc lines pinned below
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-agents/tools/doc-trial/doctrial/evidence.py`
- modify `wigley-agents/tools/doc-trial/doctrial/claude.py`
- test `wigley-agents/tools/doc-trial/tests/test_evidence.py`
- test `wigley-agents/tools/doc-trial/tests/test_claude.py`
- modify `wigley-agents/tools/doc-trial/README.md`
- modify `wigley-agents/tools/doc-trial/platform/claude.md`

Trees:     ai@main
Consumes:  nothing (the forms result shape with no `notices` is plan.md § File Structure's shared name)
Produces:  `_ask_round_items` in `doctrial/evidence.py` returns one item per question and per finding, all `kind: "question"` ·
           `CANCELLED_FORM` in `doctrial/claude.py` is `{"outcome": "cancelled", "summary": "0 questions: 0 answered, 0 not applicable, 0 untouched.", "next": "", "answers": [], "findings": []}`

Decisions:
- evidence.py: `NOTICE`, `_DEFAULT_BADGE`, `_notice` and the `notices` line in `_ask_round_items` go. `_render_form`
  loses its `NOTICE` branch: every form item renders through `_question_lines`. An `ask_round` input in an old
  transcript that still holds `notices` yields no item for them (plan.md, Decisions: readers ignore the field). The
  evidence kinds documented are `user|message|call|question|final`.
- Evidence of an old record whose form held notices changes, so its `evidence_sha` changes and `regrade` re-judges
  it. Accepted: local tool, no backwards compatibility (plan.md, Decisions).
- claude.py: `CANCELLED_FORM` drops `"notices": []`, matching the app's `roundPayload` after 02 (its comment names
  `mcp-wording.ts`).
- README.md, § the evidence item JSON (about line 1220-1258):
  - the `form.items` example drops its `{"kind": "notice", "badge": "Decided", "title": "…", "context": "…"}` entry;
  - the `form` bullet drops "and one `notice` per notice (`badge`, `title`, `context`)", so the sentence ends at the
    finding's recommendation clause.
- platform/claude.md, the offline probe's Observed bullet (about line 966): the quoted offline answer becomes
  `The app is closed, so no form was shown. Take each item's recommended pick.` This must equal 02's new forms
  offline text for `ask_round` (`src/plugins/forms/main/tool-definitions.ts` in wigley-ai-gui); if 02 pins other
  words, this line takes 02's.
- Pointers to `deciding.md § Decided notices` (now `§ Settled calls`, and `§ Reading answers` for the Don't-ask press
  and form answers): repoint every one in the two docs above. At plan time
  `grep -n -i "decided notices\|deciding" README.md platform/claude.md` found none; the implementer re-runs it and
  repoints any it finds.
- `wigley-agents/doc-trials/variants/**` copies are trial history and stay as they are.

GIVEN an `ask_round` call whose input holds questions, findings and notices WHEN evidence is built THEN its form holds
one `question` item per question and per finding and nothing for the notices.
GIVEN that form item WHEN evidence renders THEN no line starts `Notice [`.

Tests (run from `wigley-agents/tools/doc-trial`):
- `tests/test_evidence.py`:
  - `FULL_FORM` drops its `notices` entry; the rendered-text case that uses it (about line 370) drops the
    `"Notice [Applied]: Picked main"` and `"The work goes to main."` lines, the lines after them unchanged.
  - the parsed-form row `"notice with context and no badge"` (about line 202) is deleted: it only asserts notice
    parsing.
  - add a row in the same parsed-form table: `"notices are ignored"`, input
    `{"questions": [<one question>], "notices": [{"title": "Picked main", "context": "The work goes to main."}]}`,
    expected the one question's item alone.
  - `RedactionTests.test_redacted_strings_never_reach_items_or_text`: the form drops `"notices"`; the `ORIGIN` and
    `SNAPSHOT` strings stay redacted through the question.
- `tests/test_claude.py`: `CANCELLED_TEXT` (about line 55) drops `"notices": []`.

Done when:
- `python3 -m unittest discover -s tests -p 'test_evidence.py'` and `python3 -m unittest discover -s tests -p 'test_claude.py'`
  pass, from `wigley-agents/tools/doc-trial` (the tests have no `__init__.py`; `tests/helpers.py` puts the tool folder
  on `sys.path`).
- `python3 -m unittest discover -s tests` passes (the whole doc-trial suite, since `evidence_sha` feeds `regrade`,
  `runner`, `calibrate` and `judge`).
- `grep -rn -i notice wigley-agents/tools/doc-trial/doctrial wigley-agents/tools/doc-trial/tests wigley-agents/tools/doc-trial/README.md wigley-agents/tools/doc-trial/platform/claude.md`
  prints nothing (`platform/codex.md`'s stderr notice is outside these paths and stays). The "don't ask"
  override quotes in `test_calibrate.py`, `test_labels_command.py`, `test_pool.py`, `test_suite.py` and README's
  override phrase (about line 1563) do not match `notice` and stay.
- Live checks: none of its own; 11 (Final verification) covers the run.

Commit:    one commit for the group

## Premises

## Proof
