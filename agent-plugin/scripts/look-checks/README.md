# look-checks

**Contents**

- **What it does** — the `ask_round` hook that refuses a `design` question's render with no reference beside it, or a bad image.
- **The checks** — the reference gate and the six image checks, which deny every time and which once per heading.
- **State, thumbnail and budget** — the state file, the `sips` thumbnail and its fallback, the 2-second budget.
- **Failing open** — every case that lets the form through with nothing added.

A look is judged on sight, so a form that asks the user to judge one must show it: the render, beside its reference.
This hook stops a form whose images cannot be judged before the form opens, so the agent fixes them first.

## What it does

`hook.py` runs on `PreToolUse` for the `auri` server's `ask_round` tool. It reads the markdown fields of the form's
questions (`summary`, `context`), findings (`finding`), memory reviews (`summary`, `intro`, `rule`, `evidence`,
`if_discarded`, `replacement`, `sources`) for images, markdown `![alt](path)` and `<img>` alike, whose path is absolute
after `~` expansion. A page file an html block names by its full path is read as if the block held it, so its images get
the same checks; a file over 5 MB or that cannot be read is passed over. A field that holds a list, such as a memory
review's `evidence`, is read through the `text` of each of its items. When a check fails, it denies the call with one
line per failure under a short opening line, and the agent fixes the images and sends the form again. The checks live in
`looks.py`.

It runs for every caller, subagents included.

## The checks

- **Reference gate** (every time, on questions only): a question with `kind` `design` that shows an image needs its reference beside the
  render: an image whose alt text starts with `Reference` or `Mock`, or an html mock: an html comment starting
  `<!-- Mock` or `<!-- Reference`, in any case, anywhere in the item's text or in a page file an html block of it names.
- **Missing** (every time): no file at the path.
- **Empty** (every time): a zero-byte file.
- **Tiny** (every time): a PNG under 64 px on its long edge.
- **Blank** (every time): a thumbnail whose pixels are all one colour.
- **Stale** (once per heading): the file is older than the session's transcript.
- **Uncropped** (once per heading): under 15% of the thumbnail differs from its background colour, so the image is
  mostly margin. It skips an image whose item shows another, non-reference image (its crops).

An image whose alt text starts with `Reference` or `Mock` gets only the missing and empty checks. Failures list in
form order: questions, then findings, then memory reviews. A once-per-heading check denies a heading once: the resend of the
same form passes, since the stale and uncropped checks may be wrong, and the reason says so when only those fired.
The reason keeps under Claude Code's 10,000-character cap on hook text: whole failure lines past it are dropped and
counted as `… <k> more`.

## State, thumbnail and budget

- The state file is `looks-<session id>.json` in `<tempdir>/auri-look-checks/`, holding `denied`, the headings the
  once-per-heading checks denied. A lost or unreadable file reads as empty and only means a form may stop once more.
  A form with no `heading`, or a hook input whose `session_id` is missing or not a plain file name (letters, digits,
  `_`, `-`), keeps no state, so the stale and uncropped checks do not run on it.
- The blank, stale and uncropped checks read a thumbnail that macOS `sips` writes as a PNG at most 64 px on its long
  edge. `sips` has 1 second per image. Where `sips` is missing, fails or runs out of time, the checks that need pixels
  are skipped for that image, and the file-level checks still run.
- The pixel checks share a 2-second budget (`LOOKS_BUDGET_SECONDS`); an image reached after it runs out gets no pixel
  check. The hook's timeout is 5 seconds: the budget, a 1-second `sips` overrun and Python start-up.

## Failing open

The hook always exits 0, and prints nothing when:

- the form passes every check
- the hook input is not JSON, or its `tool_input` holds no `questions`, `findings` or `memory_reviews` list
- a check cannot read an image: that image is skipped
- any other error occurs, with one line on stderr
