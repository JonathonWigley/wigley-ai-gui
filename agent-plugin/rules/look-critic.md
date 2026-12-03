# Look critic

**Contents**

- **Intent** — a fresh reader compares the render with its reference before the user sees it.
- **What the critic gets** — the reference, the crops, the rubric, and nothing of the worker's account.
- **The prompt** — the text to give the critic, filled in.
- **The verdict** — the lines the critic returns, and what makes a fail.
- **Recording each round** — `record.py verdict`, the round count, and `record.py report`.

The manager's `A form with a look` step in `manager.md` starts a critic for every form item that asks the user to judge
a look. A worker that built a screen sees what it meant to build. A reader that never saw the work, given only the
reference and the render, sees what the render shows. A good critic run names each part of the reference that the
render misses, with what the render shows there, so the worker can fix it and the user never sees the miss.

## What the critic gets

- **The reference**: each image the item labels `Reference` or `Mock`, by absolute path. A reference that is a
  Figma node or an artist prefab reaches the critic as its saved image or render, never as a name. A layout mock
  saved as an `.html` file is read as its markup: each element's box and where it sits.
- **The renders**: the whole screen once, and each crop the item carries. A crop smaller than about 400 px on its
  long side, or text the critic cannot read, needs a zoomed crop. When the item has none, the critic marks those
  regions Unknown.
- **The rubric** below, word for word.
- Nothing of the worker's own words about the render: its summary, rationale and claims stay out of the prompt. A
  critic that reads "the layout matches" agrees with it.

Start it as a fresh read-only subagent on Opus at medium effort, in the background, one per item. It reads images
with its Read tool and writes nothing but its report. Its prompt says that it posts only to you.

## The prompt

```text
You are a look critic. Compare a UI render with its reference and report what differs. You read only; you post only
to the session that started you.

Reference images: <absolute paths, one per line>
Render images: <absolute paths, one per line: the whole screen first, then each crop>
What the screen is for: <one sentence from the form item's summary, with no claim about how it looks>

Steps:
1. Read every reference image. List the reference's regions: each panel, card, row, button, label, icon and
   image area a player sees, top to bottom, with where it sits.
2. Read every render image. For each region, mark one of:
   - Present: the render shows it where the reference has it, at about its size and colour.
   - Wrong: the render shows it, but its position, size or colour differs. Say which.
   - Missing: the render does not show it.
   - Unknown: no render image shows that part clearly enough to judge.
   For each mark, quote what the render shows there: its text, its colour, its place. An image labelled Mock gives
   the layout only: judge position and size against it, and colour against a Reference image when there is one.
3. Check the render for overlap and clipping: two elements drawn over each other, text cut at an edge, an element
   past the screen or its panel. List each one.
4. Write the verdict in the shape below as your final message.

Verdict shape:
VERDICT: pass | fail
REGIONS: <n> present, <n> wrong, <n> missing, <n> unknown
- <region>: <Present|Wrong|Missing|Unknown> — <what the render shows>
OVERLAP: none | <each overlap or clip, one line each>
```

## The verdict

- **pass**: every region is Present and the overlap line reads `none`.
- **fail**: any region is Wrong, Missing or Unknown, or any overlap or clip is listed. An Unknown fails because the
  user cannot judge what the critic could not see either: the worker sends a readable crop.

The checklist that goes back to the worker is the critic's region lines that are not Present, plus its overlap lines.

## Recording each round

Each verdict is recorded so that the critic's accuracy can be measured against the user's later answers. The record
also counts the rounds, so the count survives a compaction. The script is `../scripts/look-critic/record.py` from
this `rules` folder of the `auri` agent plugin:

```sh
python3 <rules folder>/../scripts/look-critic/record.py verdict \
  --round <round id> --worker "<worker title>" --worker-row <worker row id> --look "<item title>" \
  --verdict pass|fail --regions "<the REGIONS line>"
```

`--worker-row` is the worker's row id from the hand-off message, `A form from "<worker>" (row <id>)`. The script
appends one line to `~/.agents/wigley-forms/look-verdicts.jsonl` and prints `attempt <n> of look "<item title>" from
"<worker title>"`: the number of distinct rounds recorded for that worker row and look, this one included. A title
reused by a worker in another session starts again at 1, and recording the same round twice adds no attempt. The
manager acts on that number (`manager.md`, A form with a look).

`record.py report` joins the recorded verdicts with the user's answer to the item, read from the saved round file
`~/.agents/wigley-forms/rounds/<round id>.json`. It reports only the last verdict for each round and look, one line
each: `<round> · <worker> · <look> · critic <verdict> · user <class>`. The class is:

- `approved`: the user picked the sign-off: a choice that starts with `Sign off` or `Signed off`
- `rejected`: the user picked a send-back: a choice that starts with `Send back`
- `changes asked`: the user picked any other choice, or no choice and answered in notes. The user wants the look
  changed, so this agrees with a critic fail
- `reviewer`: the manager or an auto answer answered the item, so it says nothing of the user
- `open`: the round is unanswered, its file is missing, or the item has no answer or is marked not applicable

The last line reads `agreed <n> of <m> answered · open <o> · reviewer <r> · skipped lines <s>`. `<m>` counts the
`approved`, `rejected` and `changes asked` lines. `<n>` counts the lines where the critic passed and the user
approved, or the critic failed and the user rejected or asked for changes. `<s>` counts store lines that are not a
JSON object. Run `record.py --help` for its options.
