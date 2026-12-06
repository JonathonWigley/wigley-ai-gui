# 03 — Factory ledger, report and decisions-review prompt

Status: done
Type: Task
Rung: hard · adds the `memory_review` report field that 08 consumes, and a new subprocess seam in `report.py`
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

All paths are in the `ai` repo (`/Users/jonathonwigley/Documents/ai`).

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/README.md` (§ Commands `card-fields` and § Report only)
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_ledger.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_report.py`
- modify `wigley-agents/factories/decisions-review/prompt.md`
- modify `wigley-ai-marketplace/plugins/wigley/skills/factory/apply.md`
- modify `wigley-ai-marketplace/plugins/wigley/skills/factory/card.md`

Consumes: none. The `decision` command on `PATH` (`/Users/jonathonwigley/.local/bin/decision`) already prints
`decision show <domain> --own --json` (`wigley-agents/tools/decision/README.md` § Output, `show --json`).

Produces:
- `CARD_KEYS` in `ledger.py` ends with `"rule_name", "intro", "evidence", "if_discarded"`, after `"counts"` (15
  keys). `replacement` is no card key: the report derives it from the draft (below).
- `def decision_records(domain: str) -> tuple` in `report.py`: `(problem, records)`. `problem` is `""` and `records`
  is the JSON list when `decision show <domain> --own --json` works. Else `problem` names the failure and `records`
  is `[]`.
- Each candidate in `report.py report` output holds the key `memory_review`: an object
  `{"title", "summary", "intro", "rule", "evidence": [{"lead", "text"}], "if_discarded", "record", "replacement":
  str | null, "sources": str | null}`, or `null`. The shape is plan.md § File Structure › Factory wire, word for word.
- The decisions `rule_keep`, `rule_discard`, `rule_replace` in `apply.md` and in the prompt's § On approve, mapped
  exactly as plan.md § File Structure › Factory wire › Apply mapping gives.

## Decisions

- The rule's words come from the decision ledger when the report runs. The factory never copies them (plan D-g).
- A candidate gets a `memory_review` object when its `## Card` holds `rule_name`. The trigger is the field, not the
  factory name. Only decisions-review writes `rule_name` today.
- The key `memory_review` is on every candidate, `null` when the card is not a Memory Review. This follows the
  report's rule that every field is present and `null` means none (`notice_reason`, `commit`).
- `report.py card` (the review form path) is out of scope (plan § Out of scope). Build `memory_review` in
  `candidate_entry`, not in `candidate_card`, so that `queued_card` never runs `decision`.
- When the `memory_review` cannot be built, the report gives `null` and the general card draws. The report also adds
  one blocker line (below), so the user sees why. This follows the `pairwise.json unreadable in <slug>` blocker.
- `card-fields` stores every text as one line (`one_line_refusal`). So `intro`, `if_discarded` and each evidence
  `text` are one-line inline markdown. `rule` (from the ledger), `replacement` (from the draft) and `sources` (lines
  the report joins) can run to several lines, and the card draws them as markdown.
- `replacement` is derived from the draft, never authored: the text the user approves is the text `rule_replace`
  runs, and Replace is offered only on a draft apply can run.
- One shared deadline covers every `decision show` call in one report, so a slow ledger never pushes the report past
  the app's 60-second kill (`src/plugins/factory/main/report-run.ts` `REPORT_TIMEOUT_MS`).
- The subprocess seam follows `trial.py` `read_doc_trial` (`trial.py:292-300`): check `shutil.which` first, then
  `subprocess.run` with the stdout piped. Tests replace the seam with `unittest.mock.patch.object(report,
  "decision_records", …)`, and test the real seam with `PATH` set by `unittest.mock.patch.dict(os.environ, …)`, as
  `test_trial.py:1750` does.

## ledger.py

- Add `"rule_name"`, `"intro"` and `"if_discarded"` to `CARD_TEXT_KEYS`. They take the one-line
  string rule that `_card_text_problem` holds now.
- Add an `evidence` branch to `_card_value_problem`, and a new `_card_evidence_problem(key, value)`, beside
  `_card_after_problem`. Its refusals, checked in this order, with these exact texts:
  - not a list: `evidence is not a list`
  - fewer than 1 or more than 9 items: `evidence holds <n> items; it holds 1 to 9`
  - an item that is not a dict whose keys are exactly `lead` and `text`:
    `evidence[<i>] is not an object of exactly lead and text`
  - `lead` and `text` each through `_card_text_problem` with the names `evidence[<i>].lead` and `evidence[<i>].text`
  - a `lead` longer than 32 characters: `evidence[<i>].lead is longer than 32 characters`
- The 1-to-9 and 32-character limits are the forms kind's limits (plan.md § Kind wire). Keep them equal.
- The `card-fields` help text names `CARD_KEYS` already (`ledger.py:1790`). It needs no change.

## report.py

Pinned values:
- `MEMORY_REVIEW_KEYS = ("rule_name", "intro", "evidence", "if_discarded")`: the card keys a Memory Review needs.
- `DECISION_BUDGET_SECONDS = 40`: the total for every `decision show` call in one report. Each call gets the time
  left as its timeout. When no time is left, the call is not made and gives the timeout problem at once.
- `RECORD_ID = re.compile(r"^[a-z0-9][a-z0-9-]*/D[1-9][0-9]*$")`, the kind's `record` rule.
- The blocker text: `memory review unreadable in <slug>: <reason>`. It goes after that candidate's other blockers.

`decision_records(domain, timeout)`:
- No `decision` on `PATH`: `("decision is not on PATH", [])`.
- `timeout` at or below 0: `(f"decision show {domain} timed out", [])`, with no call.
- Run `["decision", "show", domain, "--own", "--json"]`, stdout piped, stderr piped, `encoding="utf-8"`, timeout
  `timeout`.
- A timeout: `(f"decision show {domain} timed out", [])`.
- A non-zero exit: `(f"decision show {domain} exited {code}: {first stderr line}", [])`.
- Stdout that is not a JSON list: `(f"decision show {domain} printed no JSON list", [])`.
- Else `("", the list)`.

Run `decision show` once per domain per report. `build_report` makes one cache dict, keyed by domain, and one
deadline (`time.monotonic() + DECISION_BUDGET_SECONDS`), and passes both down to `candidate_entry`. Each call passes
`deadline - time.monotonic()` as `timeout`.

`memory_review_of(candidate, authored, records_of) -> tuple` returns `(object or None, reason or "")`. Its steps,
in this order; the first one that fails gives `None` and its reason:
1. `authored` has no `rule_name`: `(None, "")`. No blocker.
2. A key of `MEMORY_REVIEW_KEYS` is absent: reason `card has no <key>`.
3. The draft is `json.loads(ledger.draft_edits_text(candidate["draft"] or []))`. It must be a dict with string
   `domain` and `record`. Else reason `draft names no domain and record`. A `None` draft and text that is not JSON
   (`json.JSONDecodeError`) give the same reason; nothing raises.
4. The id is `f"{domain}/{record}"` (the draft's `record` is the bare `D<n>`, as `F/prompt.md` § Decide step 2
   writes it). It must match `RECORD_ID`. Else reason `record <id> is not <domain>/D<n>`.
5. `records_of(domain)` gives a problem: that problem is the reason.
6. No record in the list has `id == record`: reason `<id> is not active or open`. An element that is not a dict, or
   has no `id`, is no match and raises nothing.
7. Build the object:

| Field | Value |
|---|---|
| `title` | authored `rule_name` |
| `summary` | authored `problem`, else the candidate's `summary` frontmatter field |
| `intro` | authored `intro` |
| `rule` | the record's `words` when it is a non-blank string, else its `decision` |
| `evidence` | authored `evidence`, as stored |
| `if_discarded` | authored `if_discarded` |
| `record` | the id from step 4 |
| `replacement` | the draft's `argv` value after `--decision` when the draft's `action` is `supersede`, else `null` |
| `sources` | the lines `- <date>: <note>` for each occurrence, then `- Not checked: <item>` for each authored `not_checked` item, then `- Disprove: <disprove>` when authored, joined with `\n`; `null` when there is no line |

Update the module docstring and its "It reads only the factories' own files" sentence: the report also runs
`decision show <domain> --own --json` for a Memory Review card. It still writes nothing.

## README.md

Change these parts only:
- § Commands, `card-fields`: name the four new keys, and point at both `card.md` § Fields and § Memory Review card
  for the authored keys. `rule_name`, `intro` and `if_discarded` are one-line strings. `evidence` is a list of 1 to 9 `{"lead": <one-line string of 1 to 32 characters>, "text":
  <one-line string>}`.
- § Report, first paragraph: the report also runs `decision show`, as the docstring says.
- § Report, the candidate key list and its table: add `memory_review`, with the source rules of the
  `memory_review_of` table and steps above, and the new blocker line in the `blockers` bullet.

Task 10 re-reads these parts. Do not change other sections.

## prompt.md (`wigley-agents/factories/decisions-review/prompt.md`)

§ Decide step 4: keep the eight keys. Add these keys to the same JSON object:
- `rule_name`: the rule's short name in plain words, for the title `Memory Review: <rule_name>`.
- `intro`: what the rule is about and where the user meets it. One line.
- `evidence`: one item per fact the check found, 1 to 9. `lead` names the fact in a few words (`Built`, `Gone`,
  `Untrue now`); `text` says what the evidence showed. One line each.
- `if_discarded`: what changes for the user when the record goes. One line.

Do not add the rule's words or the proposed wording: the report reads the words from the ledger, and the proposed
wording from a `supersede` draft's `--decision`.

§ On approve: keep steps 1, 3 and 4. They apply to every decision below. Step 2 picks the command by the decision:
- `approve`: as today (a card that drew without a Memory Review still offers Approve).
- `rule_keep`: `decision review <domain> <id> --result pass --note "<reason, else: kept in the Factory tab>"`.
- `rule_discard`: `decision withdraw <domain> <id> --why "<reason, else: discarded in the Factory tab>" --words
  "<reason, else: discard>" --source "Factory tab <date>, decisions-review card <slug>"`.
- `rule_replace`: the draft's supersede `argv`, with `--words` and `--source` added as `approve` adds them. A draft
  whose `action` is not `supersede` gives no write: report the decision failed with the detail
  `rule_replace needs a supersede draft`, and run nothing for it.
- Step 2's single-quoting covers the three commands above: each argument, the user's reason included, is
  single-quoted, and a single quote inside it is written `'\''`.

Update the end of § Decide ("an approved one runs § On approve below") to name Keep, Discard and Replace too.

## apply.md

- Step 1: the decision list gains `rule_keep`, `rule_discard` and `rule_replace`.
- Step 3: add one line. `rule_keep`, `rule_discard` or `rule_replace` on a card: the watch prompt's § On approve,
  which names the command for each. The same three on a notice: report failed with the detail
  `<decision> does not apply to a notice`. A factory whose § On approve names no route for the decision: report
  failed with the detail `<decision> has no route in <factory>'s prompt`.
- `keep` on a Memory Review card is the tab's Later. It is Keep watching, as today.
- Step 5: an applied `rule_keep`, `rule_discard` or `rule_replace` counts in `approved.card`, since each carries out
  the card's action. A failed one counts as `approve` failures do.

## card.md

- Change the sentence "none keeps a card shape of its own" (`card.md:10`). The one exception is the decisions-review
  watch: a candidate whose report holds `memory_review` draws the Memory Review card in the Factory tab.
- Add a section `## Memory Review card` after § Card, and a line for it in the contents list. It says:
  - The card's parts and the field behind each: title `Memory Review: <rule_name>`, summary, intro, The rule (from
    the ledger), Why it looks stale (evidence rows), If discarded, Proposed wording (`replacement`, from a `supersede` draft), Record, Sources.
  - Who writes each authored key: the decisions-review run, at § Decide step 4.
  - The choices: Keep (`rule_keep`), Discard (`rule_discard`), Replace (`rule_replace`, only with `replacement`),
    and Later (`keep`, Keep watching). There is no Approve or Reject on this card.
  - `report.py card` and the review form keep the general card for these candidates.

## Behaviour

- GIVEN a candidate whose `## Card` holds the four new keys and whose draft names `managers` and `D7` WHEN the report
  runs and `managers/D7` is active THEN the candidate's `memory_review` holds `record` `managers/D7` and the
  record's `words` as `rule`.
- GIVEN the record's `words` is empty WHEN the report runs THEN `rule` is the record's `decision`.
- GIVEN `decision` is not on `PATH` WHEN the report runs THEN `memory_review` is `null`, the `card` object is the
  general card, and `blockers` holds `memory review unreadable in <slug>: decision is not on PATH`.
- GIVEN a candidate with no `rule_name` WHEN the report runs THEN `memory_review` is `null` and no blocker names it.
- GIVEN two candidates of one domain WHEN the report runs THEN `decision show` runs once for that domain.
- GIVEN an evidence list of 10 items WHEN `card-fields` runs THEN it exits 1, names `evidence holds 10 items`, and
  writes nothing.

## Tests

`tests/test_ledger.py`:
- Add a row to `test_card_fields_writes_merges_and_places_the_card_section`: `"memory review keys stored in
  CARD_KEYS order"`. Write `{"if_discarded": "D", "evidence": [{"lead": "Built", "text": "T"}], "rule_name": "N",
  "intro": "I"}`. The stored object is in the order `rule_name, intro, evidence, if_discarded`.
- Add rows to `test_card_fields_refuses_and_writes_nothing`, each with the message it expects:
  - `evidence` a string: `evidence is not a list`
  - `evidence` `[]`: `evidence holds 0 items`
  - 10 items: `evidence holds 10 items`
  - an item with an extra key `"why"`: `evidence[0] is not an object of exactly lead and text`
  - a blank lead: `evidence[0].lead is empty`
  - a 33-character lead: `evidence[0].lead is longer than 32 characters`
  - `intro` with a line break: `intro holds a line break`

`tests/test_report.py`, in a new class `MemoryReviewTests(ReportFixture)`. Fake `decision_records` with
`unittest.mock.patch.object(report, "decision_records", side_effect=…)`. Use a watch factory named
`decisions-review` and a draft fenced `json` block `{"domain": "managers", "record": "D7", "action": "withdraw",
"argv": […]}`.
- `test_a_rule_name_card_carries_its_memory_review`: every field of the table, with `replacement` `null` for the
  `withdraw` draft and then the `--decision` text of a `supersede` draft, `sources` with an occurrence, a `not_checked` item and a `disprove` line.
- `test_rule_is_the_records_words_else_its_decision`: a table of `words` `"verbatim"` → `"verbatim"`, `words` `""`
  → the `decision` text.
- `test_memory_review_is_null_and_a_blocker_names_why`: a table, one row per failing step 2 to 6, each with its
  exact blocker line. Step 3 has three rows: a wrong shape, text that is not JSON, and a `None` draft. Step 6 has a
  row whose list holds a non-dict and a dict with no `id`. A row with no `rule_name` expects `null` and no blocker.
- `test_decision_show_runs_once_per_domain`: two candidates of `managers`, one of `auri-engine`. The fake records
  the calls: `["auri-engine", "managers"]` in any order, each once.
- `test_decision_records_reads_the_command`: the real seam. A table: `PATH` `""` → `("decision is not on PATH",
  [])`; a temp folder on `PATH` holding an executable `decision` shell script that prints
  `[{"id": "D7", "decision": "d", "words": "w"}]` → `("", that list)`; a script that exits 1 with stderr `boom` →
  the problem `decision show managers exited 1: boom`; a script that prints `{}` → `decision show managers printed no
  JSON list`; `timeout` 0 → `decision show managers timed out` with no call; `subprocess.run` patched to raise
  `subprocess.TimeoutExpired` → `decision show managers timed out`. Write the scripts with `Path.write_text` and `chmod 0o755`. Install nothing.
- Change `test_the_report_is_schema_2_and_lists_exactly_the_candidate_keys`: the key set gains `memory_review`.
- `test_card_command_renders_the_card_and_refuses_what_it_cannot_find` stays as it is. Add one row there: a
  candidate with `rule_name` prints the general card, and `decision_records` is not called.

Done when: `(cd plugins/wigley/scripts/factory && python3 -m unittest discover)`, run from
`wigley-ai-marketplace/`, passes (`wigley-ai-marketplace/AGENTS.md` § Done); the test gate runs it. The Factory tab render defers to
"11-final-verification.md".

Commit: one commit for the group: "factory: Memory Review card fields, report field and decisions-review apply".

## Proof

Commit 52225a072 · proof: diff read: CARD_KEYS gain rule_name, intro, evidence, if_discarded; report memory_review field, decision_records, supersede_wording; prompt.md On approve mapping present; Python, no compile; tests wait for the gate · concerns: rule may be null on a malformed record (task 08 may block); failures cached per report; card.md § Fields does not list the new keys; decision_records PATH test relies on /bin/sh shebang scripts
