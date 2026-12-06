# 04 — Out-of-app forms readers in the app repo

Status: done
Type: Batch
Rung: standard · follows each script's own item-list pattern (`ITEM_FIELDS` in `look-checks/looks.py`, the `questions` read in `recall/hook.py`) and adds no shared interface
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

All paths are in `/Users/jonathonwigley/Documents/wigley-ai-gui/agent-plugin/scripts/`.

Files:
- modify `look-checks/looks.py` · test `look-checks/tests/test_looks.py` · modify `look-checks/README.md`
- modify `recall/hook.py` · test `recall/tests/test_hook.py` · modify `recall/README.md`
- modify `relay/relay.py` · test `relay/tests/test_relay.py` · modify `relay/README.md` (the `_ROUND_WORDS` row only, ~:389)

Consumes: the kind wire keys pinned in plan.md § File Structure (`memory_reviews`, the item fields). No task output: this task reads only the `ask_round` input and the payload shape.

Produces: no new name. The three scripts read the `memory_reviews` list.

Decisions:
- `look-critic/record.py` does not change, and its file leaves this task. Reason: it reads only look questions (`questions` with a `look` field) and their `answers`. A memory review never carries a look (plan D-h; `lookOf` returns null for every kind but the question).
- `relay/relay.py` `not_started()` adds `"memory_reviews": []`. The returned payload becomes `{**payload, "answers": [], "memory_reviews": [], "findings": [], "notices": []}` (the app's key order: reverse registration order). Reason: the app's own `no_round` payload carries an empty list for every registered kind (`roundPayload` in `src/plugins/forms/main/mcp-wording.ts`), and the relay's `needs_manual_open` payload keeps the same shape. The README boundary rule bars the relay from validating, storing or rendering a form; an empty result list does none of these, so the rule holds. The relay README line "`needs_manual_open` and `no_round` carry empty `answers`, `findings` and `notices`" (`relay/README.md:421`) is task 10's edit.
- `look-checks/looks.py`: add `("memory_reviews", ("summary", "intro", "rule", "evidence", "if_discarded", "replacement", "sources"))` to `ITEM_FIELDS`, after `findings` and before `notices`. `_failures` gets the texts of each field through one new helper, `_field_texts(value) -> list[str]`: a string gives `[value]`; a list gives the `text` of each element that is a dict with a string `text`; any other value gives `[]`. So `evidence` gives each item's `text`. The reference gate (`_lacks_reference`) stays for `questions` only. The docstring of `_failures` names the new order: questions, findings, memory reviews, notices.
- `recall/hook.py`: a memory review gets the same research recall as a question (plan D-h). `_hook_output` reads `questions` and `memory_reviews`. It returns None only when both are absent or empty. It searches the questions first, then the memory reviews, in form order, under the same budget. The query of a memory review joins `title`, `summary` and `rule`. The section line is `Memory review <n>: <title>` (`<n>` 1-based within memory reviews); a question keeps `Question <n>: <title>`. The cut line `… {count} more questions cut` becomes `… {count} more items cut` (constant `ITEMS_CUT`, replaces `QUESTIONS_CUT`), since a cut can drop either kind. `RECALL_ENABLED` stays `False`: this change keeps the hook ready for the kind, and nothing wires it.
- READMEs: `look-checks/README.md` lines 16, 37 and 59 name the scanned lists; add the memory review fields and order. `recall/README.md` lines 23, 48-51 and 68 name questions; say "questions and memory reviews" where the hook reads both, and change the cut line text. Write in the README's own style. These sentences also go untrue and are fixed:
  - `recall/README.md` "Failing open": "has no `questions` list or an empty one" — the hook now runs when either list holds items.
  - `recall/README.md` step 2: add the memory review query (`title`, `summary`, `rule`).
  - `recall/README.md` step 6: "drops whole questions from the end" and "searches once per question" become items.
  - `look-checks/README.md` "Failing open" bullet names `memory_reviews` beside the other lists; the "Reference gate" sentence says the gate stays on questions only.
- The relay's agent-facing words name the new kind, since an agent whose form of memory reviews hits `needs_manual_open` reads them: the `_ROUND_WORDS` fallback (`relay.py:103`) says "ask the form's questions, findings and memory reviews in the reply"; the `ask_round` stand-in description (`relay.py:55`) says "questions, findings, memory reviews and notices". Update `ROUND_NOT_STARTED_NEXT` in `test_relay.py` and the README row (~:389) to match.
- Test rows for `_field_texts` in `test_looks.py` (subTest table): `evidence` not a list gives no scan; an element that is not a dict, has no `text`, or has a non-string `text` is skipped while the others are scanned; `replacement: None` gives no scan.
- Python standard library only. No new import beyond the standard library.

Pinned values:
- `ITEM_FIELDS = (("questions", ("summary", "context")), ("findings", ("finding",)), ("memory_reviews", ("summary", "intro", "rule", "evidence", "if_discarded", "replacement", "sources")), ("notices", ("context",)))`
- Recall section line: `Memory review {number}: {title}`; cut line: `… {count} more items cut`.
- Relay payload keys after `next`: `answers`, `memory_reviews`, `findings`, `notices`, each `[]`.

GIVEN an `ask_round` input with only a `memory_reviews` list whose evidence text shows a missing image WHEN the look-checks hook runs THEN it denies, naming that image path as `missing`.
GIVEN a form with one question and one memory review that each match a new finding WHEN the recall hook runs with recall on THEN the reason holds `Question 1: …` then `Memory review 1: …`.
GIVEN a failed start for `ask_round` WHEN the relay answers THEN the payload holds `"memory_reviews": []`.

Tests:
- `look-checks/tests/test_looks.py`:
  - `LooksTestCase.form` takes `memory_reviews=None` and writes it under `memory_reviews`.
  - Add `test_memory_review_fields_are_scanned` — one subTest row per field in the pinned tuple: an image in that field (for `evidence`, in an item's `text`) is checked and a missing path denies.
  - `test_deny_reason_shape`: add a memory review image to the form, and assert its line sits after the finding's and before the notice's.
- `recall/tests/test_hook.py`:
  - `test_main_prints_nothing`: add row `no questions and no memory reviews` with an empty `memory_reviews` list.
  - Add `test_main_denies_on_memory_reviews` — a form with one question and one memory review; the FakeSearch keys the question's query and the memory review's query (`title summary rule`); the reason equals the pinned lines.
  - `test_main_caps_reason`: change the expected trailers from `more questions cut` to `more items cut`.
- `relay/tests/test_relay.py`: add `"memory_reviews": []` to `ROUND_NOT_STARTED`. `test_a_failed_start_returns_needs_manual_open_carrying_its_reason` then covers the key.
- Run each suite from its folder: `python3 -m unittest discover` in `look-checks`, `recall` and `relay`.

Done when: the three suites above pass. Runtime checks (a live `ask_round` with a memory review through the look-checks hook) are in "11-final-verification.md".
Commit:    one commit for the group

## Proof

Commit 2d67e5737 · proof: diff read: ITEM_FIELDS pinned tuple, _field_texts, Memory review section line and ITEMS_CUT, relay memory_reviews [] present; Python, no compile; tests wait for the gate · concerns: recall sections now (label, title, hits); non-dict questions skipped in recall (was fail-open); test_relay.py ~377 asserts findings only, fixture covers memory_reviews
