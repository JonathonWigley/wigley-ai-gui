# recall

**Contents**

- **What it does** — the `ask_round` hook that shows research findings before a form opens.
- **When it stops a form** — the search per question, the filter, and the once-per-session rule.
- **Failing open** — every case that lets the form through with nothing added.
- **What it reads from `research`** — the command line and the JSON fields the hook depends on.

The user researches so that a question the research already answers is not asked again. This hook puts the findings
that bear on a form's questions in front of the asking agent before the form opens, so the agent can settle a fact
the research answers, or cite the findings and move its recommendation, before the user or a manager sees the form.

## What it does

`hook.py` runs on `PreToolUse` for the `auri` server's `ask_round` tool (`hooks/hooks.json`). It searches the research
store once per question in the form. When current findings match and this session has not been shown them yet, it
denies the call once. The deny reason lists each matching question with the cite lines of its findings, and the steps
of the `managing-workers` skill's Research before a question reaches the user: settle a fact a finding answers
exactly as a Decided notice citing it, cite the others in the rationale and move the recommendation, and keep design,
scope and preference questions asked. The agent then sends the form again, and the same findings do not stop it a
second time.

It runs in every session that loads the `auri` plugin, workers and managers alike, and in no subagent, since a
subagent does not send forms.

## When it stops a form

1. For each question, the query is its `title`, `summary` and `choices` joined. The long `context` is left out: it
   matches too much.
2. The hook runs `research search --json --limit <n>` with that query.
3. It keeps a finding only when its `status` is `current` and its `matched` list holds at least `MIN_MATCHED` words.
   It keeps at most `PER_QUESTION` findings per question. Both constants are set in `hook.py` from runs against past
   forms.
4. It drops the findings whose ids are in this session's shown set. When no question keeps a new finding, it prints
   nothing and the form goes out.
5. Otherwise it adds every kept id to the shown set and prints the deny line. The reason keeps under Claude Code's
   10,000-character cap on hook text: it cuts the last questions' lines and says how many it cut.

The shown set is a JSON file per session id in the system temp folder (`auri-recall/<session id>.json`). It holds
finding ids only, and a lost file only means a set of findings may stop one more form.

## Failing open

The hook always exits 0, and prints nothing when:

- the `research` command is not on PATH
- the search runs past `SEARCH_DEADLINE_SECONDS`, exits non-zero, or prints JSON the hook cannot read
- the hook input is not the `ask_round` call it expects, or has no questions
- the call comes from a subagent (the input holds an `agent_id`)
- any other error occurs

## What it reads from `research`

`research` is the research store's command-line tool: its `README.md` holds the full contract. The hook depends on
these parts of it:

- `research search <words>… --json --limit <n>` prints one JSON array: finding objects, then report objects. Only
  objects whose `id` holds a `.` (`R30.4`) are findings; the hook skips the rest.
- A finding object's `id`, `heading`, `evidence`, `status`, `matched` (the query words it hit) and `sources` (each
  with a `read` date). The hook builds the cite line from them in the tool's own shape:
  `<id> <heading> — <evidence>, read <latest read date> (<status>)`.
