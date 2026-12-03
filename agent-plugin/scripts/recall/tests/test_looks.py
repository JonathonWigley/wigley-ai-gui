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


def write_png(path: Path, rows: list[bytes], width: int) -> Path:
    """An 8-bit RGB PNG of `rows`, each `width * 3` bytes, every row unfiltered."""
    def chunk(chunk_type: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + chunk_type + body + struct.pack(">I", zlib.crc32(chunk_type + body))

    header = struct.pack(">IIBBBBB", width, len(rows), 8, 2, 0, 0, 0)
    pixels = zlib.compress(b"".join(b"\x00" + row for row in rows))
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", pixels) + chunk(b"IEND", b""))
    return path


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
        return self.png(name, stripe_rows(600, 600), 600)

    def stale(self, path: Path) -> Path:
        older = self.session_start - 1000
        os.utime(path, (older, older))
        return path

    def form(self, questions=None, findings=None, notices=None, heading="Look check") -> dict:
        tool_input = {"heading": heading}
        for key, items in (("questions", questions), ("findings", findings), ("notices", notices)):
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
        rows = [
            ("render, no reference", question(f"![render]({render})", "design"), True),
            ("Reference image", question(f"![render]({render}) ![Reference: x]({reference})", "design"), False),
            ("mock image", question(f"![render]({render}) ![mock 1]({reference})", "design"), False),
            ("html mock", question(f"![render]({render})\n```html\n<!-- Mock: grid -->\n<div></div>\n```", "design"),
             False),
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


class ImageCheckTests(LooksTestCase):
    def test_image_checks(self):
        rows = [
            ("missing", lambda: self.folder / "nowhere.png", "render", "missing"),
            ("empty", lambda: self.folder / "empty.png", "render", "empty"),
            ("tiny", lambda: self.png("tiny.png", stripe_rows(40, 50), 40), "render", "tiny"),
            ("blank", lambda: self.png("blank.png", flat_rows(300, 600), 300), "render", "blank"),
            ("stale", lambda: self.stale(self.clean("stale.png")), "render", "stale"),
            ("uncropped 14%", lambda: self.png("box14.png", box_rows(600, 600, 224, 225), 600), "render", "uncropped"),
            ("cropped 16%", lambda: self.png("box16.png", box_rows(600, 600, 240, 240), 600), "render", None),
            ("full-frame pattern", lambda: self.clean("pattern.png"), "render", None),
            ("small crop", lambda: self.png("button.png", stripe_rows(180, 60), 180), "render", None),
            ("one-colour reference icon", lambda: self.png("icon.png", flat_rows(32, 32), 32), "Reference", None),
        ]
        (self.folder / "empty.png").write_bytes(b"")
        for name, make_path, alt, check in rows:
            with self.subTest(name):
                path = make_path()
                state_dir = self.folder / f"state-{name}"
                reason = self.deny(self.form(notices=[{"title": "n", "context": f"![{alt}]({path})"}]), state_dir)
                if check is None:
                    self.assertIsNone(reason)
                else:
                    self.assertTrue(reason.splitlines()[1].startswith(f"{path}: {check} ("), reason)

    def test_deny_reason_shape(self):
        missing = [self.folder / f"{name}.png" for name in ("question", "finding", "notice")]
        reason = self.deny(self.form(questions=[question(f"![a]({missing[0]})")],
                                     findings=[{"title": "f", "finding": f"![a]({missing[1]})"}],
                                     notices=[{"title": "n", "context": f"![a]({missing[2]})"}]))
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
        path = self.stale(self.png("box14.png", box_rows(600, 600, 224, 225), 600))
        self.assertIsNone(self.deny(self.form(questions=[question(f"![Reference: target]({path})")])))

    def test_budget(self):
        blank = self.png("blank.png", flat_rows(300, 600), 300)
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

        blank = self.png("blank.png", flat_rows(300, 600), 300)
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
