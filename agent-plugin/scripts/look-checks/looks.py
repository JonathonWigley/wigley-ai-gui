"""Look checks for the look-checks hook: denies a form whose images are missing, broken, blank, stale or uncropped, or
whose design question shows a render with no reference beside it. Standard library only."""

from __future__ import annotations

import json
import os
import re
import shutil
import struct
import subprocess
import tempfile
import time
import zlib
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, NamedTuple

# Claude Code's cap on one hook's text.
CONTEXT_CAP = 10_000
SESSION_ID = re.compile(r"[A-Za-z0-9_-]+")
TINY_LONG_EDGE = 64
BLANK_TOLERANCE = 6
CONTENT_DIFFERENCE = 24
MIN_CONTENT_PERCENT = 15
THUMBNAIL_EDGE = 64
THUMBNAIL_TIMEOUT_SECONDS = 1
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
# Samples per pixel for PNG colour types 0, 2, 3, 4 and 6.
PNG_CHANNELS = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}
REFERENCE_PREFIXES = ("reference", "mock")
# A live page's label, as the app's `pageLabelOf` (src/plugins/forms/main/images.ts) reads it.
PAGE_LABEL = re.compile(r"<!--\s*(?P<label>reference|mock|render(?![a-z])).*?-->", re.IGNORECASE | re.DOTALL)
# The app's own limit on a page file.
MAX_PAGE_BYTES = 5 * 1024 * 1024
# An html block that holds its page.
HTML_BLOCK = re.compile(
    r"^(?:[ \t]*(?:>|[-*+][ \t]|\d+[.)][ \t]))*[ \t]*(?P<fence>`{3,}|~{3,})[ \t]*html(?:[ \t][^\n]*)?\r?\n"
    r"(?P<page>.*?)^[ \t>]*(?P=fence)[`~]*[ \t]*\r?$", re.IGNORECASE | re.MULTILINE | re.DOTALL)
# An html block whose only line is a page file's full path, the path as the app's src/shared/page-block.ts takes it. One
# shown as an example matches too, as an html mock in one does.
PAGE_BLOCK = re.compile(
    r"^(?:[ \t]*(?:>|[-*+][ \t]|\d+[.)][ \t]))*[ \t]*(?P<fence>`{3,}|~{3,})[ \t]*html(?:[ \t][^\n]*)?\r?\n"
    r"(?:[ \t>]*\r?\n)*[ \t>]*"
    r"(?P<path>(?:/(?![\\/])|~[\\/]|[A-Za-z]:[\\/](?![\\/]))[^\r\n\t]*\.html?)[ \t]*\r?\n"
    r"(?:[ \t>]*\r?\n)*[ \t>]*(?P=fence)[`~]*[ \t]*\r?$", re.IGNORECASE | re.MULTILINE)

OPENING = "auri: fix the form's images before sending it again (forms skill, Questions):"
RESEND_NOTE = ("Sent again unchanged, the look checks will not stop it again: the stale and uncropped checks may be "
               "wrong.")
GATE_LINE = ('"{title}": a design question with images needs its reference beside the render: an image whose alt '
             'text starts with "Reference" or "Mock", or an html page holding a <!-- Mock --> comment. '
             '(auri:forms, Questions)')
CUT_LINE = "… {count} more"

# The markdown fields scanned for images, per item list, in the order the reason lists them.
ITEM_FIELDS = (
    ("questions", ("summary", "context")),
    ("findings", ("finding",)),
    ("memory_reviews", ("summary", "intro", "rule", "evidence", "if_discarded", "replacement", "sources")),
)

MARKDOWN_IMAGE = re.compile(
    r'!\[(?P<alt>[^\]]*)\]\(\s*(?:<(?P<angled>[^>]*)>|(?P<plain>[^\s)]+))(?:\s+"[^"]*")?\s*\)')
HTML_IMAGE = re.compile(
    r"<img\b"
    r"(?=[^>]*?(?<![\w-])src\s*=\s*(?P<src_quote>[\"'])(?P<src>[^>]*?)(?P=src_quote))"
    r"(?=(?:[^>]*?(?<![\w-])alt\s*=\s*(?P<alt_quote>[\"'])(?P<alt>[^>]*?)(?P=alt_quote))?)"
    r"[^>]*>",
    re.IGNORECASE)


class Image(NamedTuple):
    path: Path
    alt: str
    # Whether a page labelled as one side of a look holds it: that page is judged whole, and this is one part of it.
    is_page_part: bool = False

    @property
    def is_reference(self) -> bool:
        return self.alt.lstrip().lower().startswith(REFERENCE_PREFIXES)


class Pixels(NamedTuple):
    width: int
    height: int
    rgb: list


class Failure(NamedTuple):
    line: str
    once_per_heading: bool


def sips_thumbnail(path: Path, out_dir: Path) -> Path | None:
    """A PNG of `path` at most THUMBNAIL_EDGE px on its long edge, written by macOS `sips` into `out_dir`; None when
    `sips` is missing, fails or runs past THUMBNAIL_TIMEOUT_SECONDS."""
    sips = shutil.which("sips")
    if sips is None:
        return None
    try:
        out = out_dir / f"{sum(1 for _ in out_dir.iterdir())}.png"
        result = subprocess.run([sips, "-s", "format", "png", "-Z", str(THUMBNAIL_EDGE), str(path), "--out", str(out)],
                                capture_output=True, timeout=THUMBNAIL_TIMEOUT_SECONDS)
    except (OSError, subprocess.SubprocessError):
        return None
    return out if result.returncode == 0 and out.is_file() else None


def denial(hook_input: dict, state_dir: Path | None, budget_seconds: float, clock: Callable[[], float] = time.monotonic,
           thumbnail: Callable[[Path, Path], Path | None] = sips_thumbnail) -> str | None:
    """The deny reason for an `ask_round` call whose images fail a look check or whose design question lacks a
    reference, or None to let the call go on."""
    start = clock()
    tool_input = hook_input.get("tool_input") or {}
    has_an_item_list = any(isinstance(tool_input.get(key), list) for key, _ in ITEM_FIELDS)
    if not has_an_item_list:
        return None
    state_file = _state_file(state_dir, hook_input.get("session_id"))
    heading = tool_input.get("heading")
    denied = _read_denied(state_file) if state_file is not None else []
    once_checks_on = bool(heading) and state_file is not None and heading not in denied

    with tempfile.TemporaryDirectory() as thumbnail_dir:
        checks = _ImageChecks(thumbnail, Path(thumbnail_dir), clock, start + budget_seconds, once_checks_on,
                              _session_start(hook_input.get("transcript_path")))
        failures = _failures(tool_input, checks)
    if not failures:
        return None
    if any(failure.once_per_heading for failure in failures):
        _write_denied(state_file, [*denied, heading])
    return _reason(failures)


def _failures(tool_input: dict, checks: _ImageChecks) -> list[Failure]:
    """Every failing question and image, questions first, then findings, then memory reviews; images in field order."""
    failures = []
    for key, fields in ITEM_FIELDS:
        items = tool_input.get(key)
        if not isinstance(items, list):
            continue
        for item in items:
            if not isinstance(item, dict):
                continue
            texts = [text for field in fields for text in _field_texts(item.get(field))]
            images, labels = [], []
            for text in texts:
                rest, pages = _split_pages(text)
                images += _images(rest)
                for page in pages:
                    label = _page_label(page)
                    labels.append(label)
                    images += [image._replace(is_page_part=label is not None) for image in _images(page)]
            shown = [image for image in images if not image.is_page_part]
            has_crops = sum(1 for image in shown if not image.is_reference) > 1
            if key == "questions" and _lacks_reference(item, shown, labels):
                failures.append(Failure(GATE_LINE.format(title=item.get("title") or ""), False))
            for image in images:
                try:
                    failure = checks.failure(image, has_crops)
                except Exception:
                    continue
                if failure is not None:
                    failures.append(failure)
    return failures


def _field_texts(value) -> list[str]:
    """The markdown texts of one item field: a string is its own text; a list gives the `text` of each element that is a
    dict with a string `text`; any other value gives none."""
    if isinstance(value, str):
        return [value]
    if not isinstance(value, list):
        return []
    return [element["text"] for element in value if isinstance(element, dict) and isinstance(element.get("text"), str)]


def _images(text: str) -> list[Image]:
    """The markdown and `<img>` images in `text` whose path, after `~` expansion, is absolute, in text order."""
    found = []
    for match in MARKDOWN_IMAGE.finditer(text):
        raw_path = match.group("angled") if match.group("angled") is not None else match.group("plain")
        found.append((match.start(), raw_path, match.group("alt")))
    for match in HTML_IMAGE.finditer(text):
        found.append((match.start(), match.group("src"), match.group("alt") or ""))
    images = []
    for _, raw_path, alt in sorted(found, key=lambda entry: entry[0]):
        path = Path(os.path.expanduser(raw_path.strip()))
        if path.is_absolute():
            images.append(Image(path, alt))
    return images


def _lacks_reference(question: dict, images: list[Image], labels: list[str | None]) -> bool:
    is_design = question.get("kind") == "design"
    has_reference_image = any(image.is_reference for image in images)
    has_reference_page = any(label in REFERENCE_PREFIXES for label in labels)
    return is_design and bool(images) and not has_reference_image and not has_reference_page


def _page_label(page: str) -> str | None:
    """The side of a look `page` says it is, by its first label, in lower case; None for a page with no label, or one
    that holds a reference image and so counts by its images."""
    match = PAGE_LABEL.search(page)
    if match is None or any(image.is_reference for image in _images(page)):
        return None
    return match["label"].lower()


def _split_pages(text: str) -> tuple[str, list[str]]:
    """`text` without its html blocks, and the page each block holds or names."""
    pages = _named_pages(text)
    rest = PAGE_BLOCK.sub("", text)
    pages += [match["page"] for match in HTML_BLOCK.finditer(rest)]
    return HTML_BLOCK.sub("", rest), pages


def _named_pages(text: str) -> list[str]:
    """The text of each page file the html blocks in `text` name. A file the app would not show is left out: the app
    sends that form back itself."""
    pages = []
    for match in PAGE_BLOCK.finditer(text):
        page = Path(os.path.expanduser(match["path"]))
        try:
            if page.is_file() and page.stat().st_size <= MAX_PAGE_BYTES:
                pages.append(page.read_text(encoding="utf-8", errors="replace"))
        except OSError:
            continue
    return pages


@dataclass
class _ImageChecks:
    thumbnail: Callable[[Path, Path], Path | None]
    thumbnail_dir: Path
    clock: Callable[[], float]
    pixel_deadline: float
    once_checks_on: bool
    session_start: float | None

    def failure(self, image: Image, has_crops: bool = False) -> Failure | None:
        """The first check `image` fails, in the order missing, empty, tiny, blank, stale, uncropped; a reference
        and a part of a labelled page get only missing and empty. `has_crops` is true when the image's item shows
        another non-reference image: a whole screen beside its crops is mostly margin by nature, so it skips the
        uncropped check."""
        path = image.path
        if not path.is_file():
            return Failure(f"{path}: missing (no such file)", False)
        stat = path.stat()
        if stat.st_size == 0:
            return Failure(f"{path}: empty (0 bytes)", False)
        if image.is_reference or image.is_page_part:
            return None
        dimensions = _png_dimensions(path)
        if dimensions is not None and max(dimensions) < TINY_LONG_EDGE:
            width, height = dimensions
            return Failure(f"{path}: tiny ({width}x{height} px, under {TINY_LONG_EDGE} on its long edge)", False)
        pixels = self._thumbnail_pixels(path) if self.clock() <= self.pixel_deadline else None
        if pixels is not None and _is_one_colour(pixels):
            return Failure(f"{path}: blank (one colour)", False)
        if not self.once_checks_on:
            return None
        if self.session_start is not None and stat.st_mtime < self.session_start:
            return Failure(f"{path}: stale (older than this session)", True)
        if pixels is not None and not has_crops:
            percent = _content_percent(pixels)
            if percent < MIN_CONTENT_PERCENT:
                return Failure(f"{path}: uncropped ({percent}% of it differs from its background)", True)
        return None

    def _thumbnail_pixels(self, path: Path) -> Pixels | None:
        thumbnail_path = self.thumbnail(path, self.thumbnail_dir)
        return _read_png_pixels(thumbnail_path) if thumbnail_path is not None else None


def _png_dimensions(path: Path) -> tuple[int, int] | None:
    with path.open("rb") as file:
        head = file.read(24)
    if len(head) < 24 or not head.startswith(PNG_SIGNATURE):
        return None
    return struct.unpack(">II", head[16:24])


def _is_one_colour(pixels: Pixels) -> bool:
    first = pixels.rgb[0]
    return all(all(abs(pixel[channel] - first[channel]) <= BLANK_TOLERANCE for channel in range(3))
               for pixel in pixels.rgb)


def _content_percent(pixels: Pixels) -> int:
    """The whole percent of pixels that differ from the background by more than CONTENT_DIFFERENCE on any channel."""
    rgb = pixels.rgb
    background = _background(pixels)
    differing = sum(1 for pixel in rgb
                    if pixel != background
                    and max(abs(pixel[channel] - background[channel]) for channel in range(3)) > CONTENT_DIFFERENCE)
    return differing * 100 // len(rgb)


def _background(pixels: Pixels) -> tuple:
    """The most common colour among the four corner pixels; a tie takes the top-left pixel."""
    width, height, rgb = pixels
    corners = [rgb[0], rgb[width - 1], rgb[(height - 1) * width], rgb[-1]]
    counts = Counter(corners)
    top_count = max(counts.values())
    return corners[0] if counts[corners[0]] == top_count else counts.most_common(1)[0][0]


def _read_png_pixels(path: Path) -> Pixels | None:
    """The RGB pixels of an 8-bit, non-interlaced PNG of colour type 0, 2, 3, 4 or 6; None for any other file."""
    data = path.read_bytes()
    if not data.startswith(PNG_SIGNATURE):
        return None
    header, palette, compressed = None, b"", []
    offset = len(PNG_SIGNATURE)
    while offset + 8 <= len(data):
        length, chunk_type = struct.unpack(">I4s", data[offset:offset + 8])
        body = data[offset + 8:offset + 8 + length]
        offset += 12 + length
        if chunk_type == b"IHDR":
            header = body
        elif chunk_type == b"PLTE":
            palette = body
        elif chunk_type == b"IDAT":
            compressed.append(body)
        elif chunk_type == b"IEND":
            break
    if header is None or len(header) < 13:
        return None
    width, height, bit_depth, colour_type, _, _, interlace = struct.unpack(">IIBBBBB", header[:13])
    channels = PNG_CHANNELS.get(colour_type)
    if bit_depth != 8 or channels is None or interlace != 0 or width == 0 or height == 0:
        return None
    rows = _unfiltered_rows(zlib.decompress(b"".join(compressed)), width, height, channels)
    return Pixels(width, height, _rgb(rows, colour_type, palette))


def _unfiltered_rows(raw: bytes, width: int, height: int, channels: int) -> list[bytes]:
    stride = width * channels
    rows = []
    previous = bytes(stride)
    offset = 0
    for _ in range(height):
        filter_type = raw[offset]
        row = bytearray(raw[offset + 1:offset + 1 + stride])
        offset += 1 + stride
        _unfilter(row, previous, filter_type, channels)
        rows.append(bytes(row))
        previous = row
    return rows


def _unfilter(row: bytearray, previous: bytes, filter_type: int, bytes_per_pixel: int) -> None:
    """Reverses one of the five PNG row filters on `row` in place."""
    if filter_type == 0:
        return
    if filter_type not in (1, 2, 3, 4):
        raise ValueError(f"unknown PNG row filter {filter_type}")
    for index in range(len(row)):
        left = row[index - bytes_per_pixel] if index >= bytes_per_pixel else 0
        up = previous[index]
        upper_left = previous[index - bytes_per_pixel] if index >= bytes_per_pixel else 0
        if filter_type == 1:
            predictor = left
        elif filter_type == 2:
            predictor = up
        elif filter_type == 3:
            predictor = (left + up) // 2
        else:
            predictor = _paeth(left, up, upper_left)
        row[index] = (row[index] + predictor) & 0xFF


def _paeth(left: int, up: int, upper_left: int) -> int:
    estimate = left + up - upper_left
    left_distance, up_distance, upper_left_distance = (abs(estimate - left), abs(estimate - up),
                                                       abs(estimate - upper_left))
    if left_distance <= up_distance and left_distance <= upper_left_distance:
        return left
    if up_distance <= upper_left_distance:
        return up
    return upper_left


def _rgb(rows: list[bytes], colour_type: int, palette: bytes) -> list[tuple]:
    """Every pixel's (r, g, b) in row order; alpha is dropped."""
    rgb = []
    for row in rows:
        if colour_type == 2:
            rgb.extend(zip(row[0::3], row[1::3], row[2::3]))
        elif colour_type == 6:
            rgb.extend(zip(row[0::4], row[1::4], row[2::4]))
        elif colour_type == 0:
            rgb.extend((grey, grey, grey) for grey in row)
        elif colour_type == 4:
            rgb.extend((grey, grey, grey) for grey in row[0::2])
        else:
            rgb.extend(tuple(palette[index * 3:index * 3 + 3]) for index in row)
    return rgb


def _reason(failures: list[Failure]) -> str:
    """The deny reason within CONTEXT_CAP: whole failure lines past the cap are dropped and counted."""
    lines = [failure.line for failure in failures]
    tail = [RESEND_NOTE] if all(failure.once_per_heading for failure in failures) else []
    for kept in range(len(lines), -1, -1):
        cut = len(lines) - kept
        cut_lines = [CUT_LINE.format(count=cut)] if cut else []
        reason = "\n".join([OPENING, *lines[:kept], *cut_lines, *tail])
        if len(reason) <= CONTEXT_CAP:
            return reason
    return reason


def _session_start(transcript_path) -> float | None:
    """The birth time of the transcript file, else its ctime; None with no path or a stat failure."""
    if not isinstance(transcript_path, str) or not transcript_path:
        return None
    try:
        stat = os.stat(transcript_path)
    except OSError:
        return None
    return getattr(stat, "st_birthtime", stat.st_ctime)


def _state_file(state_dir: Path | None, session_id) -> Path | None:
    """`<state_dir>/looks-<session id>.json`, or None for a missing session id or one that is not a plain file name."""
    if not isinstance(session_id, str) or not SESSION_ID.fullmatch(session_id):
        return None
    folder = state_dir if state_dir is not None else Path(tempfile.gettempdir()) / "auri-look-checks"
    return folder / f"looks-{session_id}.json"


def _read_denied(state_file: Path) -> list:
    """The headings already denied for a once-per-heading check; empty when there is no file or it cannot be read."""
    try:
        return list(json.loads(state_file.read_text(encoding="utf-8"))["denied"])
    except (OSError, ValueError, KeyError, TypeError):
        return []


def _write_denied(state_file: Path, denied: list) -> None:
    state_file.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=state_file.parent, suffix=".tmp",
                                     delete=False) as temp:
        temp.write(json.dumps({"denied": denied}))
    os.replace(temp.name, state_file)
