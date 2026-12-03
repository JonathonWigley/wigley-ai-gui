# 05 — capture.py crop

Status: done
Type: Task
Rung: standard · follows `still_argv` and `Media.extract_still` in `capturelib/media.py` and the `render-prefab` subcommand wiring in `capture.py`
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Paths below are under `wigley-ai-marketplace/plugins/wigley/` in the ai repo, branch `plan/visual-validation`.

Files (ai):  modify `skills/unity-playtest/capture.py` · modify `skills/unity-playtest/capturelib/media.py` · modify `skills/unity-playtest/capturelib/commands.py` · test `skills/unity-playtest/tests/test_capture.py` · modify `.claude-plugin/plugin.json` · modify `.codex-plugin/plugin.json`
Consumes:  nothing
Produces:  the subcommand `capture.py crop <png> --rect X,Y,W,H --out <png> [--scale N]`, as `skills/unity-playtest/capture.md` § Subcommands describes it (docs written ahead)

## What it does

Cuts a rect out of a PNG and scales it, so a region of a render is large enough to read in a sign-off form.

- `--rect X,Y,W,H`: integers, top-left pixel origin of the image, the same space as a `findings.json` rect. W and H
  must be ≥ 1.
- `--scale N`: an integer from 1 to 8, default 1.
- `--out`: the output PNG path; its folder must exist.
- Needs no editor and no run: `crop` does not read the run state and takes no `--project-path`.

Flow:

1. Read the input's width and height from its PNG IHDR chunk (bytes 16–24). A missing file, or a file that is not a
   PNG, raises `CaptureError("crop reads PNG files only: <path>")` or `CaptureError("no such file: <path>")`.
   A PNG is a file of at least 24 bytes that starts with the 8-byte PNG signature. The missing-file check comes first.
   An `--out` that resolves to the input path raises `CaptureError("crop writes a new file: --out is the input")`.
2. When `X + W` > width or `Y + H` > height, or X or Y is negative, raise
   `CaptureError("rect <X>,<Y>,<W>,<H> falls outside the <width>x<height> image")`, with the parsed values
   (`rect 90,0,20,10 falls outside the 100x50 image`).
3. Run ffmpeg through `Media` with `crop_argv(png, rect, scale, out)`:
   `["ffmpeg", "-y", "-loglevel", "error", "-i", <png>, "-vf", "crop=W:H:X:Y,scale=iw*N:ih*N:flags=lanczos", <out>]`.
   A failure raises the `CaptureError` that `Media._ffmpeg` already raises.
4. Reply `{"ok": true, "png": <absolute out path>, "width": W*N, "height": H*N}`.

## Decisions

- `crop_argv` is a module-level function in `media.py` beside `still_argv`, and `Media.crop(png, rect, scale, out)`
  calls `self._ffmpeg(crop_argv(...))`, the shape of `extract_still`.
- The rect parse is an argparse `type` function beside `size` and `names` in `capture.py`. It takes four integers of
  any sign and refuses only a wrong part count, a non-integer part, or W or H below 1: an argparse error, the shape
  `test_render_prefab_size_without_a_height_is_refused` pins. A negative X or Y reaches Flow step 2 (written
  `--rect=-5,0,10,10`, since argparse reads a bare `-5,…` as an option).
- `Capture.crop` lives in `capturelib/commands.py` beside `render_prefab`, and `dispatch` routes `crop` to it.
- The wigley plugin version: bump MINOR in both manifests (a new subcommand), read from `origin/main` after a fetch.
  This is the series' one bump (`wigley-ai-marketplace/AGENTS.md` § Changing a plugin).

## Tests

In `test_capture.py`:

- `ArgumentParsingTests.test_crop_reads_rect_out_and_scale` and a row-table test
  `test_crop_rect_and_scale_are_validated`: `1,2,3` → refused, `1,2,3,4,5` → refused, `1.5,2,3,4` → refused,
  `1,2,0,4` → refused, `--scale 9` → refused, `--scale 0` → refused, `10,20,30,40 --scale 2` → parsed,
  `--rect=-5,0,10,10` → parsed.
- `MediaTests.test_crop_argv`: `crop_argv(Path("a.png"), (10, 20, 30, 40), 2, Path("b.png"))` equals the argv above
  with `crop=30:40:10:20,scale=iw*2:ih*2:flags=lanczos`.
- `CaptureTests.test_crop_refuses_bad_input`, one row table on a 100x50 PNG the test writes, with a fake runner
  passed as `Capture(media=Media(runner=…))` (the `MediaTests` seam). Each row asserts the whole error text:
  `90,0,20,10` → `rect 90,0,20,10 falls outside the 100x50 image`; `0,45,10,10` → outside; `-5,0,10,10` → outside;
  a missing path → `no such file`; a text file named `a.png` → `crop reads PNG files only`; `--out` equal to the
  input → `crop writes a new file`; a runner that exits 1 → the `CaptureError` `Media._ffmpeg` raises.
- `CaptureTests.test_crop_replies_with_the_scaled_size`: `80,0,20,10` (the exact fit) passes; `10,10,20,10 --scale 3`
  → width 60, height 30, and the runner got `crop=20:10:10:10,scale=iw*3:ih*3:flags=lanczos`.

Done when: `(cd wigley-ai-marketplace/plugins/wigley/skills/unity-playtest && python3 -m unittest discover -s tests)`
passes, and the four checks in `wigley-ai-marketplace/AGENTS.md` § Done pass.
Commit: one commit for the group.

## Proof

Commit ca437f48a · proof: diff read: Produces present; wave 1 compile (py_compile, tsc, boundary) passed (ai) · concerns: none
