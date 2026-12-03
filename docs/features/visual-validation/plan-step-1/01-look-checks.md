# 01 — Look checks module for the ask_round hook

Status: done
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
notice's `context`. `~` at the start of a path expands to the home folder. The parser is one regex per form:

- markdown: an optional angle-bracketed path, and an optional `"title"` after the path, which is dropped
- `<img`: `src` and `alt` in either order, each in single or double quotes; an `<img>` with no `alt` has alt `""`

**Reference gate** (every `design` question, denies every time):

- A `design` question is a question whose `kind` field equals `design`. A question with no `kind`, and every finding
  and notice, is not gated.
- A `design` question that holds at least one image needs a reference. A reference is an image whose alt text starts
  with `Reference` or `Mock` (case-insensitive, after leading spaces), or the substring `<!-- Mock`
  (case-insensitive) anywhere in that question's own `summary` or `context`.
- With no reference, the reason line is: `"<question title>": a design question with images needs its reference
  beside the render: an image whose alt text starts with "Reference" or "Mock", or an html mock that opens with
  <!-- Mock -->. (auri:forms, Questions)`.

**Image sanity** (every image in every item). A reference never gets tiny, blank, stale or uncropped: a reference can
be a small icon or a flat swatch, and it is the user's own file.

| Check | Fails when | Applies to | Denies |
|---|---|---|---|
| missing | the path does not exist or is not a file | every image | every time |
| empty | the file size is 0 | every image | every time |
| tiny | the long edge is under 64 px | PNG that is not a reference (size from the IHDR chunk) | every time |
| blank | every thumbnail pixel is within 6 of the first pixel on each RGB channel | an image `thumbnail` returns a path for, not a reference | every time |
| stale | the file's mtime is older than the session start | an image that is not a reference | once per heading |
| uncropped | under 15% of thumbnail pixels differ from the background by more than 24 on any RGB channel | an image `thumbnail` returns a path for, not a reference | once per heading |

- The tiny bound is 64 px so a tight crop of one app element (a 180x60 button) passes; it catches a broken or
  placeholder render.
- Pixel checks read RGB only. A transparent pixel counts by its RGB values; alpha is ignored.
- One image reports one check: the first that fails, in table order. So a one-colour render reports `blank` only.

- **Session start** is the birth time of the file at `transcript_path` (`os.stat().st_birthtime`, else `st_ctime`).
  With no `transcript_path`, or a stat failure, the stale check is skipped.
- **Background** is the most common colour among the thumbnail's four corner pixels; a tie takes the top-left pixel.
- **Reference** in the sanity checks means an image whose alt starts with `Reference` or `Mock`, as in the gate.
- Each failing image adds one reason line: `<path>: <check> (<detail>)`. Detail: `no such file`, `0 bytes`,
  `<w>x<h> px, under 200 on its long edge`, `one colour`, `older than this session`, `<n>% of it differs from its
  background`.

**The deny reason.** It opens with `auri: fix the form's images before sending it again (forms skill, Questions):`,
then one line per failing question or image. When every line comes from a once-per-heading check, the reason ends
with the line `Sent again unchanged, the look checks will not stop it again: the stale and uncropped checks may be
wrong.` When any every-time check or the gate fired, that line is absent. The reason is cut at 10,000 characters
(Claude Code's cap on hook text): whole lines past the cap are dropped, and a last line `… <n> more` counts them.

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
- The tiny check reads PNG dimensions from bytes 16–24 of the file. A non-PNG image gets no tiny check; it gets the
  pixel checks when `thumbnail` converts it.
- The order of reason lines follows the items' order: questions, then findings, then notices; images in field order.

## Tests

`test_looks.py` builds its PNGs in a temp folder with a small stdlib PNG writer in the test (no fixture files), and
passes a fake `thumbnail` that returns the PNG itself (the test PNGs are already small) and a fake `clock`.

- `test_reference_gate`, one table: a design question with a render and no reference → denied, naming the title; with
  a `![Reference: x](…)` image → passes; with `![mock 1](…)` → passes; with an html block holding `<!-- Mock: grid -->`
  → passes; an `architecture` question with a render and no reference → passes; a question with no `kind` and a
  render → passes; a design question with no image → passes; a second identical call is denied again.
- `test_image_checks`, one table, one row per check: a missing path, a 0-byte file, a 40x50 PNG (tiny), a 300x600
  one-colour PNG (blank, and only blank), a PNG with mtime set before the transcript file's birth (stale), a 600x600
  PNG whose content covers 14% (uncropped) and one covering 16% (passes), a clean 600x600 PNG with a full-frame pattern
  (passes), a 180x60 non-reference crop with a pattern (passes), and a 32x32 one-colour reference (passes). Each row
  asserts the check's name in the reason, or None.
- `test_deny_reason_shape`: the reason opens with the pinned first line; lines follow question, finding, notice order
  (one failing image in each); the `Sent again unchanged` line is present when only a stale image fails and absent
  when a missing image fails beside it.
- `test_once_per_heading`: a stale image is denied on the first call and passes on the second call with the same
  heading; a missing image is denied on both and writes no state file; a form with no heading and a stale image
  passes.
- `test_reference_images_skip_heuristics`: a stale, uncropped image whose alt starts with `Reference` passes.
- `test_budget`: with the clock past the budget, a blank PNG passes (pixel check skipped) and a missing path is still
  denied.
- `test_fails_open`: input with no lists → None; a `thumbnail` that raises for one image skips that image while a
  missing image in the same form is still denied.
- `test_paths`: `![a](</tmp/x y/a.png>)`, `![a](/abs/a.png "title")`, `<img alt="Reference" src="/abs/a.png">`,
  `<img src='/abs/b.png' alt='Mock'>` and a relative `![a](a.png)` (ignored) are read as written.

Done when: the eight tests pass under `(cd agent-plugin/scripts/recall && python3 -m unittest discover -s tests)`.
Commit: one commit for the group.

## Proof

Commit e6d96512 · proof: diff read: Produces present; wave 1 compile (py_compile, tsc, boundary) passed · concerns: state-file helpers duplicate recall hook.py (locality, for review); pure-Python decode of 600px test PNGs slows the suite
