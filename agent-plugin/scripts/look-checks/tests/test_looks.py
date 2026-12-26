"""looks.py: the reference gate on design questions and the image sanity checks that deny an ask_round form."""

from __future__ import annotations

import os
import struct
import tempfile
import unittest
import zlib
from pathlib import Path

import looks

OPENING = "auri: fix the form's images before sending it again (forms skill, Questions):"
RESEND_NOTE = ("Sent again unchanged, the look checks will not stop it again: the stale and uncropped checks may be "
               "wrong.")
WHITE = (255, 255, 255)
BLACK = (0, 0, 0)


def write_png(path: Path, rows: list[bytes], width: int, colour_type: int = 2, filter_type: int = 0,
              palette: bytes = b"") -> Path:
    """An 8-bit PNG of `rows` of raw samples, each row stored with `filter_type`, written independently of looks.py."""
    def chunk(chunk_type: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + chunk_type + body + struct.pack(">I", zlib.crc32(chunk_type + body))

    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[colour_type]
    stored, previous = [], bytes(len(rows[0]))
    for row in rows:
        stored.append(bytes([filter_type]) + filter_row(row, previous, filter_type, channels))
        previous = row
    header = struct.pack(">IIBBBBB", width, len(rows), 8, colour_type, 0, 0, 0)
    plte = chunk(b"PLTE", palette) if palette else b""
    pixels = zlib.compress(b"".join(stored))
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + plte + chunk(b"IDAT", pixels)
                     + chunk(b"IEND", b""))
    return path


def filter_row(row: bytes, previous: bytes, filter_type: int, step: int) -> bytes:
    """`row` encoded with PNG row filter `filter_type`; `step` is the bytes per pixel."""
    def paeth(left: int, up: int, upper_left: int) -> int:
        estimate = left + up - upper_left
        distances = [(abs(estimate - value), value) for value in (left, up, upper_left)]
        return min(distances, key=lambda pair: pair[0])[1]  # min keeps the first of a tie: left, up, upper-left

    out = bytearray()
    for index, value in enumerate(row):
        left = row[index - step] if index >= step else 0
        up = previous[index]
        upper_left = previous[index - step] if index >= step else 0
        predictor = [0, left, up, (left + up) // 2, paeth(left, up, upper_left)][filter_type]
        out.append((value - predictor) & 0xFF)
    return bytes(out)


def flat_rows(width: int, height: int, colour: tuple = WHITE) -> list[bytes]:
    return [bytes(colour) * width] * height


def box_rows(width: int, height: int, box_width: int, box_height: int) -> list[bytes]:
    """A black box of `box_width` x `box_height` centred on white."""
    left, top = (width - box_width) // 2, (height - box_height) // 2
    plain = bytes(WHITE) * width
    boxed = bytes(WHITE) * left + bytes(BLACK) * box_width + bytes(WHITE) * (width - left - box_width)
    return [boxed if top <= y < top + box_height else plain for y in range(height)]


def stripe_rows(width: int, height: int) -> list[bytes]:
    """Black and white stripes four pixels wide across the whole frame."""
    row = b"".join(bytes(BLACK if (x // 4) % 2 == 0 else WHITE) for x in range(width))
    return [row] * height


def same_file(path: Path, out_dir: Path) -> Path:
    return path


def fixed_clock() -> float:
    return 0.0


class LooksTestCase(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.transcript = self.folder / "transcript.jsonl"
        self.transcript.write_text("{}\n", encoding="utf-8")
        self.state_dir = self.folder / "state"
        self.state_dir.mkdir()
        transcript_stat = os.stat(self.transcript)
        self.session_start = getattr(transcript_stat, "st_birthtime", transcript_stat.st_ctime)

    def png(self, name: str, rows: list[bytes], width: int) -> Path:
        return write_png(self.folder / name, rows, width)

    def clean(self, name: str = "clean.png") -> Path:
        return self.png(name, stripe_rows(100, 100), 100)

    def stale(self, path: Path) -> Path:
        older = self.session_start - 1000
        os.utime(path, (older, older))
        return path

    def form(self, questions=None, findings=None, heading="Look check", memory_reviews=None) -> dict:
        tool_input = {"heading": heading}
        for key, items in (("questions", questions), ("findings", findings), ("memory_reviews", memory_reviews)):
            if items is not None:
                tool_input[key] = items
        return {"session_id": "session-1", "transcript_path": str(self.transcript), "tool_input": tool_input}

    def deny(self, hook_input: dict, state_dir: Path | None = None, clock=fixed_clock, thumbnail=same_file):
        return looks.denial(hook_input, state_dir or self.state_dir, 2, clock, thumbnail)


def question(summary: str, kind: str | None = None, title: str = "Pick a layout") -> dict:
    item = {"title": title, "summary": summary, "choices": ["A", "B"]}
    if kind is not None:
        item["kind"] = kind
    return item


class ReferenceGateTests(LooksTestCase):
    def test_reference_gate(self):
        render = self.clean("render.png")
        reference = self.clean("reference.png")
        mock_page = self.folder / "mock.html"
        mock_page.write_text("<!-- Mock: grid -->\n<div></div>\n", encoding="utf-8")
        plain_page = self.folder / "plain.html"
        plain_page.write_text("<div></div>\n", encoding="utf-8")
        rows = [
            ("html mock in a page file", question(f"![render]({render})\n```html\n{mock_page}\n```", "design"), False),
            ("page file under a numbered item",
             question(f"![render]({render})\n1. ```html\n   {mock_page}\n   ```", "design"), False),
            ("page file after an unclosed fence",
             question(f"![render]({render})\n- ```ts\n  let a;\n\n```html\n{mock_page}\n```", "design"), False),
            ("page file in a quote",
             question(f"![render]({render})\n> ```html\n> {mock_page}\n> ```", "design"), False),
            ("page file on a network path",
             question(f"![render]({render})\n```html\n/{mock_page}\n```", "design"), True),
            ("page file, no mock", question(f"![render]({render})\n```html\n{plain_page}\n```", "design"), True),
            ("missing page file",
             question(f"![render]({render})\n```html\n{self.folder / 'gone.html'}\n```", "design"), True),
            ("render, no reference", question(f"![render]({render})", "design"), True),
            ("Reference image", question(f"![render]({render}) ![Reference: x]({reference})", "design"), False),
            ("mock image", question(f"![render]({render}) ![mock 1]({reference})", "design"), False),
            ("html mock", question(f"![render]({render})\n```html\n<!-- Mock: grid -->\n<div></div>\n```", "design"),
             False),
            ("html reference", question(f"![render]({render})\n```html\n<!--Reference: grid-->\n<div></div>\n```", "design"),
             False),
            ("html render alone", question(f"![render]({render})\n```html\n<!-- Render -->\n<div></div>\n```", "design"),
             True),
            ("render page that mentions a mock",
             question(f"![render]({render})\n```html\n<!-- Render: shop --><!-- Mock data -->\n<div></div>\n```",
                      "design"), True),
            ("architecture question", question(f"![render]({render})", "architecture"), False),
            ("no kind", question(f"![render]({render})"), False),
            ("design, no image", question("Which layout?", "design"), False),
        ]
        for name, item, denied in rows:
            with self.subTest(name):
                reason = self.deny(self.form(questions=[item]))
                if denied:
                    self.assertIn('"Pick a layout": a design question with images needs its reference', reason)
                else:
                    self.assertIsNone(reason)

        hook_input = self.form(questions=[question(f"![render]({render})", "design")])
        self.assertIsNotNone(self.deny(hook_input))
        self.assertIsNotNone(self.deny(hook_input), "the gate denies every time")


class PngDecodeTests(LooksTestCase):
    def test_png_decode(self):
        palette = bytes([10, 20, 30, 200, 150, 100, 0, 255, 128, 7, 8, 9])
        grey = [(10, 10, 10), (200, 200, 200), (30, 30, 30), (60, 60, 60), (5, 5, 5), (250, 250, 250), (90, 90, 90), (91, 91, 91), (1, 1, 1)]
        rgb = [(1, 2, 3), (250, 100, 5), (9, 8, 7), (40, 50, 60), (3, 2, 1), (255, 0, 128), (0, 0, 0), (77, 66, 55), (12, 34, 56)]
        samples = {
            0: ([bytes([10, 200, 30]), bytes([60, 5, 250]), bytes([90, 91, 1])], grey),
            2: ([bytes([1, 2, 3, 250, 100, 5, 9, 8, 7]), bytes([40, 50, 60, 3, 2, 1, 255, 0, 128]),
                 bytes([0, 0, 0, 77, 66, 55, 12, 34, 56])], rgb),
            3: ([bytes([0, 1, 2]), bytes([3, 2, 1]), bytes([1, 1, 0])],
                [(10, 20, 30), (200, 150, 100), (0, 255, 128), (7, 8, 9), (0, 255, 128), (200, 150, 100),
                 (200, 150, 100), (200, 150, 100), (10, 20, 30)]),
            4: ([bytes([10, 255, 200, 128, 30, 0]), bytes([60, 255, 5, 1, 250, 9]),
                 bytes([90, 7, 91, 255, 1, 3])], grey),
            6: ([bytes([1, 2, 3, 255, 250, 100, 5, 0, 9, 8, 7, 128]),
                 bytes([40, 50, 60, 255, 3, 2, 1, 7, 255, 0, 128, 255]),
                 bytes([0, 0, 0, 0, 77, 66, 55, 66, 12, 34, 56, 99])], rgb),
        }
        for colour_type, (rows, expected) in samples.items():
            for filter_type in (1, 2, 3, 4):
                with self.subTest(colour_type=colour_type, filter_type=filter_type):
                    path = write_png(self.folder / f"decode-{colour_type}-{filter_type}.png", rows, 3,
                                     colour_type, filter_type, palette if colour_type == 3 else b"")
                    pixels = looks._read_png_pixels(path)
                    self.assertEqual((pixels.width, pixels.height), (3, 3))
                    self.assertEqual([tuple(pixel) for pixel in pixels.rgb], expected)


class ImageCheckTests(LooksTestCase):
    def test_image_checks(self):
        rows = [
            ("missing", lambda: self.folder / "nowhere.png", "render", "missing"),
            ("empty", lambda: self.folder / "empty.png", "render", "empty"),
            ("tiny", lambda: self.png("tiny.png", stripe_rows(40, 50), 40), "render", "tiny"),
            ("blank", lambda: self.png("blank.png", flat_rows(50, 100), 50), "render", "blank"),
            ("stale", lambda: self.stale(self.clean("stale.png")), "render", "stale"),
            ("uncropped 14%", lambda: self.png("box14.png", box_rows(100, 100, 37, 38), 100), "render", "uncropped"),
            ("cropped 16%", lambda: self.png("box16.png", box_rows(100, 100, 40, 40), 100), "render", None),
            ("full-frame pattern", lambda: self.clean("pattern.png"), "render", None),
            ("small crop", lambda: self.png("button.png", stripe_rows(180, 60), 180), "render", None),
            ("one-colour reference icon", lambda: self.png("icon.png", flat_rows(32, 32), 32), "Reference", None),
            ("uncropped beside a crop", lambda: self.png("whole.png", box_rows(100, 100, 37, 38), 100), "render", None,
             lambda: f"![crop]({self.clean('crop.png')})"),
            ("uncropped beside only a reference", lambda: self.png("whole-2.png", box_rows(100, 100, 37, 38), 100),
             "render", "uncropped", lambda: f"![Reference: x]({self.clean('ref.png')})"),
        ]
        (self.folder / "empty.png").write_bytes(b"")
        for name, make_path, alt, check, *beside in rows:
            with self.subTest(name):
                path = make_path()
                state_dir = self.folder / f"state-{name}"
                context = " ".join([f"![{alt}]({path})", *(make_beside() for make_beside in beside)])
                reason = self.deny(self.form(findings=[{"title": "n", "finding": context}]), state_dir)
                if check is None:
                    self.assertIsNone(reason)
                else:
                    self.assertTrue(reason.splitlines()[1].startswith(f"{path}: {check} ("), reason)

    def test_images_inside_a_page(self):
        icon = self.stale(self.png("icon.png", flat_rows(32, 32), 32))
        page_file = self.folder / "render.html"
        page_file.write_text(f'<!-- Render: shop --><img src="{icon}">\n', encoding="utf-8")
        gone = self.folder / "gone.png"
        whole = self.png("whole.png", box_rows(100, 100, 37, 38), 100)
        rows = [
            ("labelled page", f'```html\n<!-- Mock: shop -->\n<img src="{icon}">\n```', None),
            ("labelled page file", f"```html\n{page_file}\n```", None),
            ("missing in a labelled page", f'```html\n<!-- Mock: shop -->\n<img src="{gone}">\n```', f"{gone}: missing"),
            ("page with no label", f'```html\n<img src="{icon}">\n```', f"{icon}: tiny"),
            ("no crop of a render beside it", f"![render]({whole})\n```html\n{page_file}\n```", f"{whole}: uncropped"),
        ]
        for name, context, expected in rows:
            with self.subTest(name):
                reason = self.deny(self.form(questions=[question(context)]), self.folder / f"state-page-{name}")
                if expected is None:
                    self.assertIsNone(reason)
                else:
                    self.assertTrue(reason.splitlines()[1].startswith(expected), reason)

    def test_deny_reason_shape(self):
        missing = [self.folder / f"{name}.png" for name in ("question", "finding", "memory-review")]
        reason = self.deny(self.form(questions=[question(f"![a]({missing[0]})")],
                                     findings=[{"title": "f", "finding": f"![a]({missing[1]})"}],
                                     memory_reviews=[{"title": "m", "summary": f"![a]({missing[2]})"}]))
        lines = reason.splitlines()
        self.assertEqual(lines[0], OPENING)
        self.assertEqual([line.split(": ")[0] for line in lines[1:]], [str(path) for path in missing])

        stale = self.stale(self.clean("stale.png"))
        rows = [
            ("only stale", f"![a]({stale})", True),
            ("stale beside missing", f"![a]({stale}) ![b]({missing[0]})", False),
        ]
        for name, summary, has_note in rows:
            with self.subTest(name):
                reason = self.deny(self.form(questions=[question(summary)]), self.folder / f"state-{name}")
                self.assertEqual(reason.splitlines()[-1] == RESEND_NOTE, has_note, reason)
                self.assertEqual(RESEND_NOTE in reason, has_note)

    def test_memory_review_fields_are_scanned(self):
        fields = ["summary", "intro", "rule", "evidence", "if_discarded", "replacement", "sources"]
        for field in fields:
            with self.subTest(field):
                missing = self.folder / f"{field}.png"
                markdown = f"![a]({missing})"
                value = [{"text": markdown}] if field == "evidence" else markdown
                reason = self.deny(self.form(memory_reviews=[{"title": "m", field: value}]))
                self.assertEqual(reason.splitlines()[1:], [f"{missing}: missing (no such file)"])

    def test_field_texts(self):
        missing = self.folder / "nowhere.png"
        markdown = f"![a]({missing})"
        rows = [
            ("evidence not a list", {"evidence": 5}, None),
            ("evidence element not a dict", {"evidence": ["x", {"text": markdown}]}, [str(missing)]),
            ("evidence element without text", {"evidence": [{"quote": markdown}, {"text": markdown}]}, [str(missing)]),
            ("evidence element with a non-string text", {"evidence": [{"text": 3}, {"text": markdown}]},
             [str(missing)]),
            ("replacement None", {"replacement": None}, None),
        ]
        for name, fields, expected in rows:
            with self.subTest(name):
                reason = self.deny(self.form(memory_reviews=[{"title": "m", **fields}]))
                paths = [line.split(": ")[0] for line in reason.splitlines()[1:]] if reason else None
                self.assertEqual(paths, expected)

    def test_deny_reason_cap(self):
        missing = [self.folder / f"missing-{number}.png" for number in range(300)]
        summary = " ".join(f"![a]({path})" for path in missing)
        reason = self.deny(self.form(questions=[question(summary)]))
        lines = reason.splitlines()
        self.assertLessEqual(len(reason), looks.CONTEXT_CAP)
        self.assertRegex(lines[-1], r"^… \d+ more$")
        kept = lines[1:-1]
        self.assertGreater(len(kept), 0)
        self.assertEqual(int(lines[-1].split()[1]), len(missing) - len(kept))

    def test_once_per_heading(self):
        stale_form = self.form(questions=[question(f"![a]({self.stale(self.clean('stale.png'))})")])
        self.assertIn("stale", self.deny(stale_form))
        self.assertIsNone(self.deny(stale_form))

        missing_dir = self.folder / "state-missing"
        missing_form = self.form(questions=[question(f"![a]({self.folder / 'nowhere.png'})")])
        self.assertIsNotNone(self.deny(missing_form, missing_dir))
        self.assertIsNotNone(self.deny(missing_form, missing_dir))
        self.assertFalse((missing_dir / "looks-session-1.json").exists())

        no_heading = self.form(questions=[question(f"![a]({self.stale(self.clean('stale-2.png'))})")], heading="")
        self.assertIsNone(self.deny(no_heading, self.folder / "state-no-heading"))

    def test_reference_images_skip_heuristics(self):
        path = self.stale(self.png("box14.png", box_rows(100, 100, 37, 38), 100))
        self.assertIsNone(self.deny(self.form(questions=[question(f"![Reference: target]({path})")])))

    def test_budget(self):
        blank = self.png("blank.png", flat_rows(50, 100), 50)
        missing = self.folder / "nowhere.png"

        def clock_past_budget():
            times = iter([0.0])
            return lambda: next(times, 5.0)

        self.assertIsNone(self.deny(self.form(questions=[question(f"![a]({blank})")]), clock=clock_past_budget()))
        reason = self.deny(self.form(questions=[question(f"![a]({blank}) ![b]({missing})")]),
                           clock=clock_past_budget())
        self.assertEqual(reason.splitlines()[1:], [f"{missing}: missing (no such file)"])

    def test_fails_open(self):
        self.assertIsNone(self.deny({"session_id": "session-1", "tool_input": {"heading": "h"}}))

        blank = self.png("blank.png", flat_rows(50, 100), 50)
        missing = self.folder / "nowhere.png"

        def thumbnail_raising_for_blank(path: Path, out_dir: Path) -> Path:
            if path == blank:
                raise OSError("sips crashed")
            return path

        reason = self.deny(self.form(questions=[question(f"![a]({blank}) ![b]({missing})")]),
                           thumbnail=thumbnail_raising_for_blank)
        self.assertEqual(reason.splitlines()[1:], [f"{missing}: missing (no such file)"])

    def test_paths(self):
        rows = [
            ("angle brackets", "![a](</tmp/x y/a.png>)", None, ["/tmp/x y/a.png: missing (no such file)"]),
            ("title dropped", '![a](/abs/a.png "title")', None, ["/abs/a.png: missing (no such file)"]),
            ("img alt first", '<img alt="Reference" src="/abs/a.png">', "design",
             ["/abs/a.png: missing (no such file)"]),
            ("img src first", "<img src='/abs/b.png' alt='Mock'>", "design", ["/abs/b.png: missing (no such file)"]),
            ("relative path", "![a](a.png)", "design", None),
        ]
        for name, summary, kind, expected in rows:
            with self.subTest(name):
                reason = self.deny(self.form(questions=[question(summary, kind)]))
                self.assertEqual(reason.splitlines()[1:] if reason else None, expected)


if __name__ == "__main__":
    unittest.main()
