# recall

**Contents**

- **What it does** — the `ask_round` hook that shows research findings before a form opens.
- **When it stops a form** — the search per question and memory review, the filter, and the once-per-session rule.
- **Failing open** — every case that lets the form through with nothing added.
- **What it reads from `research`** — the command line and the JSON fields the hook depends on.

The user researches so that a question the research already answers is not asked again. This hook puts the findings
that bear on a form's questions and memory reviews in front of the asking agent before the form opens, so the agent can cite the
findings and move its recommendation, or settle a small question they answer, before the user or a manager sees the
form. A finding it shows is older research unless the task's brief or plan names its report as task research, or
this run filed that report for one of its own questions; older research informs a big question and does not settle
it (the forms skill § Questions, The settle test).

## What it does

The hook is not wired: `hooks/hooks.json` has no entry for it, and its recall step is off (`RECALL_ENABLED = False`
in `hook.py`). Measured on 27 real forms, its relevance gate denied every form, and no query build tried separated
forms that research answers from unrelated ones (the ai repo's `wigley-agents/docs/features/research-recall/benchmark/`).
It waits on the ai repo's follow-up **research: recall retrieval**. The rest of this file describes the behaviour once it
is wired and on.

`hook.py` is written to run on `PreToolUse` for the `auri` server's `ask_round` tool. It searches the research
store once per question and once per memory review in the form, the questions first. When current findings match and this
session has not been shown them yet, it denies the call once. The deny reason is short: one line naming what to do,
then each matching item's label (`Question <n>` or `Memory review <n>`) and title with its cite lines.
The agent weighs them by § Research before a question reaches the user in the pinned manager rules
(`agent-plugin/rules/manager.md`), revises the
form, and sends it again. The hook never denies one form twice.

It runs in every session that loads the `auri` plugin, workers and managers alike, and in no subagent, since a
subagent does not send forms.

## When it stops a form

1. A form whose `heading` this session's hook already denied passes at once, with no search: the resend of a denied
   form never stops again, however its questions changed. A form with no `heading`, or an empty one, is never
   recorded as denied; its resend passes only because the findings already shown are dropped (step 5).
2. For each question, the query is its `title`, `summary` and `choices` joined into one argument. The long `context`
   is left out: it matches too much. For each memory review, the query is its `title`, `summary` and `rule`. An item
   with an empty query is skipped.
3. The hook runs `research search --json --limit 10` (`SEARCH_LIMIT`) with that query. Each search may take
   `SEARCH_DEADLINE_SECONDS` (3); all of a form's searches share `TOTAL_BUDGET_SECONDS` (7), inside the hook's
   10-second timeout, and the items after the budget runs out are not searched.
4. It keeps a finding only when its `status` is `current` and its `matched` list holds at least `MIN_MATCHED` (2)
   distinct words. It keeps the first `PER_QUESTION` (3) such findings per item, in search order. Both constants
   are set in `hook.py` from runs against past forms.
5. It drops the findings whose ids are in this session's shown set. When no item keeps a new finding, it prints
   nothing and the form goes out.
6. Otherwise it prints the deny line, then adds the ids it printed and the form's `heading` to the session's state.
   The reason keeps under Claude Code's 10,000-character cap on hook text (`CONTEXT_CAP`): it drops whole items
   from the end and ends on `… <k> more items cut`. When the first item alone passes the cap, it drops that
   item's last findings and ends on `… <j> more findings cut`, and also on `… <k> more items cut` when
   other items were dropped, both after a blank line, the findings line first. A finding cut from the reason is
   not marked shown.

The session's state is a JSON file per session id in the system temp folder (`<tempdir>/auri-recall/<session id>.json`)
holding `shown`, the finding ids shown, and `denied`, the headings denied. A lost or unreadable file reads as empty
and only means a form may stop once more. A hook input whose `session_id` is missing or is not a plain file name
(letters, digits, `_`, `-`) keeps no state, so the hook never denies it: a denial that cannot be remembered would repeat
on every resend. The state file is written to a temporary file in the same folder and renamed into place.

## Failing open

The hook always exits 0, and prints nothing when:

- the `research` command is not on PATH
- every item's search runs past `SEARCH_DEADLINE_SECONDS`, exits non-zero, or prints JSON the hook cannot read:
  one such search only leaves its item without hits
- every item's hits are already shown, or none is `current` with `MIN_MATCHED` words
- the hook input is not JSON, or is not the `ask_round` call it expects, or has neither a `questions` nor a
  `memory_reviews` list holding an item
- the call comes from a subagent (the input holds an `agent_id`)
- any other error occurs, a failed write of the state file included, with one line on stderr

## What it reads from `research`

`research` is the research store's command-line tool: its `README.md` holds the full contract. The hook depends on
these parts of it:

- `research search <words>… --json --limit <n>` prints one JSON array: finding objects, then report objects. Only
  objects whose `id` holds a `.` (`R30.4`) are findings; the hook skips the rest.
- A finding object's `id`, `status`, `matched` (the query words it hit) and `cite` (the finding's cite line, as
  `research cite` prints it). The hook prints `cite` as it comes, so the cite line has one home: the tool.
