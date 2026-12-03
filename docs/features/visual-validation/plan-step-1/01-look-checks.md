# 01 — Look checks module for the ask_round hook

Status: not started
Type: Task
Rung: hard · a new module with several rules and the `denial` contract that 06 consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `agent-plugin/scripts/recall/looks.py` · test `agent-plugin/scripts/recall/tests/test_looks.py`
Consumes:  nothing. The folder `agent-plugin/scripts/recall/` and `tests/__init__.py` come from the research-recall
           branch (plan.md Preconditions).
Produces:  `looks.denial(hook_input: dict, state_dir: Path | None, budget_seconds: float, clock, thumbnail) -> str | None`
           in `agent-plugin/scripts/recall/looks.py`. It returns the deny reason, or None to let the call go on.
           `looks.sips_thumbnail(path: Path, out_dir: Path) -> Path | None` is the default `thumbnail` argument.

## What it does

`denial` reads the `ask_round` hook input (`tool_input` with `heading`, `questions`, `findings`, `notices`;
`session_id`; `transcript_path`). It finds every image in every item's markdown fields and runs two checks.

**Images.** An image is:

- a markdown image `![alt](/abs/path)` or `![alt](</abs/path with spaces>)`
- an html `<img ... src="/abs/path" ...>` inside the field, with its `alt` attribute when present

Only absolute paths count. Fields scanned: each question's `summary` and `context`, each finding's `finding`, each
notice's `context`. `~` at the start of a path expands to the home folder.

**Reference gate** (every `design` question, denies every time):

- A `design` question that holds at least one image needs a reference. A reference is an image whose alt text starts
  with `Reference` or `Mock` (case-insensitive, after leading spaces), or an html code block in the question whose
  text contains `<!-- Mock` (case-insensitive).
- With no reference, the reason line is: `"<question title>": a design question with images needs its reference
  beside the render: an image whose alt text starts with "Reference" or "Mock", or an html mock that opens with
  <!-- Mock -->. (auri:forms, Questions)`.

**Image sanity** (every image in every item):

| Check | Fails when | Applies to | Denies |
|---|---|---|---|
| missing | the path does not exist or is not a file | every image | every time |
| empty | the file size is 0 | every image | every time |
| tiny | the long edge is under 200 px | PNG (read from the IHDR chunk) | every time |
| blank | every thumbnail pixel is within 6 of the first pixel on each RGB channel | PNG with a thumbnail | every time |
| stale | the file's mtime is older than the session start | images that are not references | once per heading |
| uncropped | under 15% of thumbnail pixels differ from the background by more than 24 on any RGB channel | PNG with a thumbnail, not a reference | once per heading |

- **Session start** is the birth time of the file at `transcript_path` (`os.stat().st_birthtime`, else `st_ctime`).
  With no `transcript_path`, or a stat failure, the stale check is skipped.
- **Background** is the most common colour among the thumbnail's four corner pixels; a tie takes the top-left pixel.
- **Reference** in the sanity checks means an image whose alt starts with `Reference` or `Mock`, as in the gate.
- Each failing image adds one reason line: `<path>: <check> (<detail>)`. Detail: `no such file`, `0 bytes`,
  `<w>x<h> px, under 200 on its long edge`, `one colour`, `older than this session`, `<n>% of it differs from its
  background`.

**The deny reason.** It opens with `auri: fix the form's images before sending it again (forms skill, Questions):`,
then one line per failing question or image. A form that fails only once-per-heading checks adds the line `Sent
again unchanged, this form goes through: the stale and uncropped checks may be wrong.`

**Once-per-heading state.** The file is `<state_dir>/looks-<session id>.json`, `{"denied": [<heading>, ...]}`. The
default `state_dir` is `<tempfile.gettempdir()>/auri-recall`, the folder recall uses. A session id that does not
match `[A-Za-z0-9_-]+` gets no state file, and the once-per-heading checks are then skipped. When a heading is in
`denied`, the stale and uncropped checks are skipped for it. When a call is denied for a once-per-heading check, the
heading is added. A form with no heading is never denied for a once-per-heading check. A deny for an every-time check
writes no state.

**Thumbnails.** `sips_thumbnail` runs `sips -s format png -Z 64 <path> --out <out_dir>/<n>.png` with a 1-second
timeout, when `shutil.which("sips")` finds it, and returns the out path, or None on any failure. `denial` decodes the
thumbnail with a stdlib PNG reader in `looks.py` (zlib plus the five PNG row filters; colour types 0, 2, 3, 4 and 6
at bit depth 8; other depths return no pixels). The thumbnails go in a `tempfile.TemporaryDirectory`.

**Budget.** `denial` stops starting pixel checks once `clock()` passes `budget_seconds` after its start; the images
left get only the non-pixel checks. The 06 caller passes `budget_seconds=2`.

**Failing open.** `denial` returns None when the input has no `questions`, `findings` or `notices` list. An
exception inside one image's checks skips that image. The caller (06) catches anything else.

## Decisions

- Pure stdlib Python 3.9+, matching `hook.py`. No third-party package.
- The tiny check reads PNG dimensions from bytes 16–24 of the file. A non-PNG image gets the missing, empty and stale
  checks only.
- The order of reason lines follows the items' order: questions, then findings, then notices; images in field order.

## Tests

`test_looks.py` builds its PNGs in a temp folder with a small stdlib PNG writer in the test (no fixture files), and
passes a fake `thumbnail` that returns the PNG itself (the test PNGs are already small) and a fake `clock`.

- `test_reference_gate`, one table: a design question with a render and no reference → denied, naming the title; with
  a `![Reference: x](…)` image → passes; with `![mock 1](…)` → passes; with an html block holding `<!-- Mock: grid -->`
  → passes; an `architecture` question with a render and no reference → passes; a design question with no image →
  passes; a second identical call is denied again.
- `test_image_checks`, one table, one row per check: a missing path, a 0-byte file, a 120x300 PNG (tiny), a 300x600
  one-colour PNG (blank), a PNG with mtime set before the transcript file's birth (stale), a 600x600 PNG with a 20x20
  coloured square on a white field (uncropped), and a clean 600x600 PNG with a full-frame pattern (passes). Each row
  asserts the check's name in the reason, or None.
- `test_once_per_heading`: a stale image is denied on the first call and passes on the second call with the same
  heading; a missing image is denied on both.
- `test_reference_images_skip_heuristics`: a stale, uncropped image whose alt starts with `Reference` passes.
- `test_budget`: with the clock past the budget, a blank PNG passes (pixel check skipped) and a missing path is still
  denied.
- `test_paths`: `![a](</tmp/x y/a.png>)`, `<img alt="Reference" src="/abs/a.png">` and a relative `![a](a.png)`
  (ignored) are read as written.

Done when: the six tests pass under `(cd agent-plugin/scripts/recall && python3 -m unittest discover -s tests)`.
Commit: one commit for the group.

## Proof

