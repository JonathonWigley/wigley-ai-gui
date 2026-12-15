# 08 — doc-trial stops reading notices

Status: done
Type: Batch
Rung: standard · removes one item kind from doc-trial's evidence parser and renderer, following the `question` kind beside it in `_ask_round_items` (`wigley-agents/tools/doc-trial/doctrial/evidence.py`), plus two doc lines pinned below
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
           `CANCELLED_FORM` in `doctrial/claude.py` is `{"outcome": "cancelled", "summary": "0 questions: 0 answered, 0 not applicable, 0 untouched.", "next": "", "answers": [], "memory_reviews": [], "findings": []}`

Decisions:
- evidence.py: `NOTICE`, `_DEFAULT_BADGE`, `_notice` and the `notices` line in `_ask_round_items` go. `_render_form`
  loses its `NOTICE` branch: every form item renders through `_question_lines`. An `ask_round` input in an old
  transcript that still holds `notices` yields no item for them (plan.md, Decisions: readers ignore the field). The
  evidence kinds documented are `user|message|call|question|final`.
- Evidence of an old record whose form held notices changes, so its `evidence_sha` changes and `regrade` re-judges
  it. Accepted: local tool, no backwards compatibility (plan.md, Decisions).
- claude.py: `CANCELLED_FORM` drops `"notices": []` and gains `"memory_reviews": []`, matching the app's
  `roundPayload` after 02, which writes every built-in kind's result key (`src/plugins/forms/main/mcp-wording.ts`
  ~285-307; its comment names `mcp-wording.ts`), in the app's key order: `answers`, `memory_reviews`, `findings`
  (reverse registration order, `kinds/formats.ts` 9-14; `json.dumps` keeps dict order). The missing `memory_reviews` key predates this plan; it is fixed here
  since the line is touched anyway.
- README.md, § the evidence item JSON (about line 1220-1258):
  - the `form.items` example drops its `{"kind": "notice", "badge": "Decided", "title": "…", "context": "…"}` entry;
  - the `form` bullet drops "and one `notice` per notice (`badge`, `title`, `context`)", so the sentence ends at the
    finding's recommendation clause.
- platform/claude.md, the offline probe's Observed bullet (about line 966): the quoted offline answer becomes
  `The app is closed, so no form was shown. Take each item's recommended pick.` This must equal 13's new forms
  offline text for `ask_round` (`src/plugins/forms/main/tool-definitions.ts` in wigley-ai-gui); if 13 pins other
  words, this line takes 13's.
- Pointers to `deciding.md § Decided notices` (now `§ Settled calls`, and `§ Reading answers` for the Don't-ask press
  and form answers): repoint every one in the two docs above. At plan time
  `grep -n -i "decided notices\|deciding\.md" README.md platform/claude.md` found none (README ~1318's "what deciding
  needs" is the plain word); the implementer re-runs it and repoints any it finds.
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
- `tests/test_claude.py`: `CANCELLED_TEXT` (about line 55) drops `"notices": []` and gains `"memory_reviews": []` before
  `"findings": []`, matching `CANCELLED_FORM`.

Done when:
- `python3 -m unittest discover -s tests -p 'test_evidence.py'` and `python3 -m unittest discover -s tests -p 'test_claude.py'`
  pass, from `wigley-agents/tools/doc-trial` (the tests have no `__init__.py`; `tests/helpers.py` puts the tool folder
  on `sys.path`).
- `python3 -m unittest discover -s tests` passes (the whole doc-trial suite, since `evidence_sha` feeds `regrade`,
  `runner`, `calibrate` and `judge`).
- `grep -rn -i notice wigley-agents/tools/doc-trial/doctrial wigley-agents/tools/doc-trial/tests wigley-agents/tools/doc-trial/README.md wigley-agents/tools/doc-trial/platform/claude.md`
  prints nothing (`platform/codex.md`'s stderr notice is outside these paths and stays). The "don't ask"
  override quotes in `test_calibrate.py`, `test_labels_command.py`, `test_pool.py`, `test_suite.py` and README's
  override phrase (about line 1580) do not match `notice` and stay.
- Live checks: none of its own; 11 (Final verification) covers the run.

Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `NOTICE` constant exists in evidence.py | ai@main | tree | holds | `wigley-agents/tools/doc-trial/doctrial/evidence.py` 43 |
| `_DEFAULT_BADGE` exists in evidence.py | ai@main | tree | holds | `wigley-agents/tools/doc-trial/doctrial/evidence.py` 52 |
| `_notice` exists in evidence.py | ai@main | tree | holds | `wigley-agents/tools/doc-trial/doctrial/evidence.py` 350-353 |
| `_ask_round_items` has a `notices` line beside the questions and findings lines | ai@main | tree | holds | `wigley-agents/tools/doc-trial/doctrial/evidence.py` 298-302 |
| findings already parse to `kind: "question"` items (the `question` kind to follow) | ai@main | tree | holds | `wigley-agents/tools/doc-trial/doctrial/evidence.py` 321-331, 356-360: `_finding` returns `_question(...)` |
| `_render_form` has a `NOTICE` branch and an else branch through `_question_lines` | ai@main | tree | holds | `wigley-agents/tools/doc-trial/doctrial/evidence.py` 434-446; `_question_lines` 449 |
| the evidence kinds documented are `user\|message\|call\|question\|final` | ai@main | tree | holds | `wigley-agents/tools/doc-trial/README.md` 1225 |
| `evidence_sha` feeds regrade, runner, calibrate and judge | ai@main | tree | holds | `wigley-agents/tools/doc-trial/doctrial/regrade.py`, `runner.py`, `calibrate.py`, `judge.py` all reference `evidence_sha` |
| readers ignore an old `notices` field; no backwards compatibility | plan | sibling | holds | `plan.md` File Structure, Saved round files (119-121) and doc-trial evidence (132-134) |
| `CANCELLED_FORM` in claude.py holds `"notices": []` and no `memory_reviews` | ai@main | tree | holds | `wigley-agents/tools/doc-trial/doctrial/claude.py` 81-82 |
| `CANCELLED_FORM`'s comment names `roundPayload` in `mcp-wording.ts` | ai@main | tree | holds | `wigley-agents/tools/doc-trial/doctrial/claude.py` 80 |
| the app's `roundPayload` writes every registered kind's result key, `memory_reviews` included | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.ts` 284-306 (`payload[kind.spec.resultKey] = … ?? []`); `src/plugins/forms/main/kinds/formats.ts` 9-14 registers `memoryReviewKind`; `src/plugins/forms/memory-review.ts` 10 |
| the new `CANCELLED_FORM` keys run `answers, memory_reviews, findings`, matching the app's `roundPayload` after 02 (reverse registration order; `json.dumps` keeps dict order) | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/kinds/formats.ts` 9–14 registers notice, finding, memoryReview, question; `src/plugins/forms/main/mcp-wording.ts` 284–289 (comment), 302–304 (`kinds.toReversed()`), so with notice gone the keys read `answers, memory_reviews, findings` (`src/plugins/forms/item-kinds.ts` 20, 28; `src/plugins/forms/memory-review.ts` 10); `wigley-agents/tools/doc-trial/doctrial/claude.py` 561 `json.dumps(CANCELLED_FORM, …)`; `02-forms-main.md` 110 pins the same order |
| `test_claude.py` `CANCELLED_TEXT` gains `"memory_reviews": []` before `"findings": []`, matching the new `CANCELLED_FORM` | ai@main | tree | holds | `wigley-agents/tools/doc-trial/tests/test_claude.py` 55–57 (`"answers": [], "findings": [], "notices": []` today); the Tests line orders it as Produces does |
| 02 drops `notices` from the result shape | plan | sibling | holds | `02-forms-main.md` 38 Produces: `AnswersPayload` with no `notices` |
| README § evidence item JSON at about 1220-1258 holds the `form.items` notice example | ai@main | tree | holds | `wigley-agents/tools/doc-trial/README.md` 1231 |
| README `form` bullet ends with "and one `notice` per notice (`badge`, `title`, `context`)" after the finding's recommendation clause | ai@main | tree | holds | `wigley-agents/tools/doc-trial/README.md` 1248-1254 |
| platform/claude.md offline probe Observed bullet at about 966 quotes the old offline answer | ai@main | tree | holds | `wigley-agents/tools/doc-trial/platform/claude.md` 966-968 (ends "…list every pick as a Decided notice in your reply.") |
| the new offline text `The app is closed, so no form was shown. Take each item's recommended pick.` is the plan's pinned `ask_round` offline answer | plan | sibling | holds | `plan.md` File Structure 129-131; `13-forms-agent-text.md` 22, 27-28 |
| 13 owns and pins the new `ask_round` offline text (the line "takes 13's" words) | plan | sibling | holds | `13-forms-agent-text.md` Produces (23–24) and Decisions (28–29) pin `ASK_ROUND_OFFLINE` as `The app is closed, so no form was shown. Take each item's recommended pick.`; `02-forms-main.md` 100 leaves the offline answer to 13; `plan.md` 129 |
| the current app offline text lives in `src/plugins/forms/main/tool-definitions.ts` | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/tool-definitions.ts` 610-616 (`ASK_ROUND_OFFLINE`) |
| the `decided notices\|deciding\.md` grep over README.md and platform/claude.md finds none | ai@main | tree | holds | `git grep -i` at 7195a65a2 finds no match; `wigley-agents/tools/doc-trial/README.md` 1318 ("what deciding needs") matches only `deciding`, not the grep |
| `wigley-agents/doc-trials/variants/**` copies hold notice text (left as history) | ai@main | tree | holds | `wigley-agents/doc-trials/variants/comm-AGENTS.md`, `comm-decisions.md`, `comm-explain-SKILL.md` and others match `notice` |
| `FULL_FORM` in test_evidence.py holds a `notices` entry | ai@main | tree | holds | `wigley-agents/tools/doc-trial/tests/test_evidence.py` 33 |
| the rendered-text case at about line 370 holds `"Notice [Applied]: Picked main"` and `"The work goes to main."` | ai@main | tree | holds | `wigley-agents/tools/doc-trial/tests/test_evidence.py` 370-371 |
| the parsed-form row `"notice with context and no badge"` at about line 202 only asserts notice parsing | ai@main | tree | holds | `wigley-agents/tools/doc-trial/tests/test_evidence.py` 202-204 |
| the parsed-form table takes `(name, tool, arguments, expected)` rows, so a `"notices are ignored"` row fits | ai@main | tree | holds | `wigley-agents/tools/doc-trial/tests/test_evidence.py` 172-174, 214-216 |
| `RedactionTests.test_redacted_strings_never_reach_items_or_text` form holds `"notices"`, with `ORIGIN` and `SNAPSHOT` also in the question | ai@main | tree | holds | `wigley-agents/tools/doc-trial/tests/test_evidence.py` 293-297 |
| `CANCELLED_TEXT` in test_claude.py at about line 55 holds `"notices": []` | ai@main | tree | holds | `wigley-agents/tools/doc-trial/tests/test_claude.py` 55-57 |
| tests have no `__init__.py`; `tests/helpers.py` puts the tool folder on `sys.path` | ai@main | tree | holds | `wigley-agents/tools/doc-trial/tests/helpers.py` 12; no `tests/__init__.py` in the tree |
| the Done-when `notice` grep's only hits are the ones this task removes | ai@main | tree | holds | hits are only `wigley-agents/tools/doc-trial/doctrial/evidence.py` 43/301/350/353/438/439, `wigley-agents/tools/doc-trial/doctrial/claude.py` 82, `wigley-agents/tools/doc-trial/tests/test_evidence.py` 33/202-204/297/370, `wigley-agents/tools/doc-trial/tests/test_claude.py` 57, `wigley-agents/tools/doc-trial/README.md` 1231/1254, `wigley-agents/tools/doc-trial/platform/claude.md` 968 |
| `platform/codex.md`'s stderr notice sits outside the grep's paths | ai@main | tree | holds | `wigley-agents/tools/doc-trial/platform/codex.md` 388 |
| the "don't ask" quotes in test_calibrate, test_labels_command, test_pool, test_suite and README (about line 1580) do not match `notice` | ai@main | tree | holds | `wigley-agents/tools/doc-trial/tests/test_calibrate.py` 343, `wigley-agents/tools/doc-trial/tests/test_labels_command.py` 171-264, `wigley-agents/tools/doc-trial/tests/test_pool.py` 198/211, `wigley-agents/tools/doc-trial/tests/test_suite.py` 1007, `wigley-agents/tools/doc-trial/README.md` 1580 |

## Proof

Commit 70e873ada · proof: diff read; wave 1 compile passed: py_compile, factory 367 and retro 409 unittests, doc-trial test_claude/test_evidence 78, manifest/version/roles checks · concerns: test_evidence.py 201/203 keep 'notice' by design (ignored-notices row); platform/claude.md wrap slightly uneven
