from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator, Mapping

from config import expand_home
from environment import Environment
from listing import listing_name
from model import UNLOADED_KINDS, Entry

AUTOMATIC = "automatic"
OPENED = "opened"
SHELL = "shell"

WORKER = "worker"
MANAGER = "manager"
DIRECT = "direct"
WORKER_NOTE = "You are a worker of the manager session"
MANAGER_HEADING = re.compile(r"^# Manager rules\r?$", re.MULTILINE)
FIRST_CARD = re.compile(r"^Your cards: ([\w.-]+)/I\d", re.MULTILINE)
RULES_AREA = re.compile(r"^Rules from ([\w.-]+):\r?$", re.MULTILINE)
SHARED_RULES_AREA = "managers"

FILE_ATTACHMENT_TYPES = ("file", "compact_file_reference")
AUTOMATIC_ATTACHMENT_TYPES = ("instructions", "nested_memory")
SNAPSHOT_ATTACHMENT_TYPE = "prompt_snapshot"
LOAD_ATTACHMENT_TYPES = frozenset(
    kind.encode() for kind in (*AUTOMATIC_ATTACHMENT_TYPES, *FILE_ATTACHMENT_TYPES, "invoked_skills"))
ATTACHMENT_TYPE_KEY = b'"attachment":{"type":"'
LOAD_MARKERS = (b'"name":"Read"', b'"name":"Agent"', b'"name":"Task"',
                b"Base directory for this skill", b"<command-name>")
SHELL_MARKER = b'"name":"Bash"'
CWD_MARKER = b'"cwd":"'
SNAPSHOT_MARKERS = (WORKER_NOTE.encode(), b"# Manager rules", b"Your cards: ")
SKILL_BASE_PREFIX = "Base directory for this skill: "
COMMAND_NAME = re.compile(r"<command-name>/([^<]+)</command-name>")
SHELL_MD = re.compile(r"(?<![\w/.~-])((?:~|/)[\w./~-]+\.md)\b")
CONTROL_CHARACTER = re.compile(r"[\x00-\x1f\x7f]")
SUBAGENT_KEY_PREFIX = "subagent:"
COMMAND_KEY_PREFIX = "command:"
NAME_KEY_PREFIXES = {"subagent": SUBAGENT_KEY_PREFIX, "command": COMMAND_KEY_PREFIX}
JOURNAL_NAME = "journal.jsonl"
SUBAGENT_TOOL_NAMES = ("Agent", "Task")


@dataclass
class LoadSpan:
    first: str
    last: str
    count: int = 1

    def add(self, time: str) -> None:
        self.first = min(self.first, time)
        self.last = max(self.last, time)
        self.count += 1


@dataclass
class RunLoads:
    loads: dict[tuple[str, str], LoadSpan] = field(default_factory=dict)
    cwd: str | None = None
    role: str = DIRECT
    area: str | None = None
    rules_area: str | None = None

    def add(self, path: str, way: str, time: str) -> None:
        span = self.loads.get((path, way))
        if span is None:
            self.loads[path, way] = LoadSpan(time, time)
        else:
            span.add(time)


def read_loads(transcript: Path, home: Path, offset: int = 0) -> tuple[RunLoads, int]:
    run = RunLoads()
    real_paths: dict[str, str | None] = {}
    with transcript.open("rb") as file:
        file.seek(offset)
        for line in file:
            if not line.endswith(b"\n"):
                break
            offset += len(line)
            if _may_hold_loads(line) or (run.cwd is None and CWD_MARKER in line):
                _add_row(run, line, home, real_paths)
    return run, offset


def _may_hold_loads(line: bytes) -> bool:
    type_start = line.find(ATTACHMENT_TYPE_KEY)
    if type_start < 0:
        return any(marker in line for marker in LOAD_MARKERS) or (SHELL_MARKER in line and b".md" in line)
    type_start += len(ATTACHMENT_TYPE_KEY)
    kind = line[type_start:line.find(b'"', type_start)]
    if kind == SNAPSHOT_ATTACHMENT_TYPE.encode():
        return any(marker in line for marker in SNAPSHOT_MARKERS)
    return kind in LOAD_ATTACHMENT_TYPES


def session_load_times(transcript: Path, home: Path) -> dict[str, str]:
    times: dict[str, str] = {}
    for file in [transcript, *subagent_transcripts(transcript)]:
        try:
            run, _ = read_loads(file, home)
        except OSError:
            continue
        for (path, way), span in run.loads.items():
            if way != SHELL:
                times[path] = max(times.get(path, span.last), span.last)
    return times


def subagent_transcripts(transcript: Path) -> list[Path]:
    """The subagent and workflow agent transcripts beside a main transcript,
    <id>/subagents/**/*.jsonl, in sorted path order, journal.jsonl left out."""
    return [path for path in sorted(transcript.with_suffix("").glob("subagents/**/*.jsonl"))
            if path.name != JOURNAL_NAME]


def last_loaded(env: Environment, entry: Entry, times: Mapping[str, str]) -> str | None:
    """The latest time among the entry's locations: each location's real
    path, and for a subagent or command its listing name there. None when no
    location has a time, and for a hook or plugin, which no row loads."""
    if entry.kind in UNLOADED_KINDS:
        return None
    name_prefix = NAME_KEY_PREFIXES.get(entry.kind)
    candidates: list[str | None] = []
    for location in entry.locations:
        candidates.append(times.get(os.path.realpath(location.path)))
        if name_prefix is not None:
            candidates.append(times.get(name_prefix + listing_name(env, entry, location)))
    return max((time for time in candidates if time is not None), default=None)


def utc_time(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value)
        if parsed.tzinfo is None:
            return None
        return format_time(parsed)
    except (ValueError, OverflowError):
        return None


def format_time(time: datetime) -> str:
    return time.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _add_row(run: RunLoads, line: bytes, home: Path, real_paths: dict[str, str | None]) -> None:
    try:
        row = json.loads(line)
    except (ValueError, RecursionError):
        return
    if not isinstance(row, dict):
        return
    if run.cwd is None and _is_plain(row.get("cwd")):
        run.cwd = row["cwd"]
    _add_snapshot(run, row)
    time = utc_time(row.get("timestamp"))
    if time is None:
        return
    for path, way in _row_paths(row):
        if isinstance(path, str) and is_loaded_path(path):
            _add_path(run, path, way, time, real_paths)
    for path in _shell_paths(row):
        _add_path(run, expand_home(path, home), SHELL, time, real_paths)
    for name in _row_names(row):
        run.add(name, OPENED, time)


def _add_path(run: RunLoads, path: str, way: str, time: str, real_paths: dict[str, str | None]) -> None:
    if path not in real_paths:
        real = os.path.realpath(path)
        real_paths[path] = real if _is_plain(real) else None
    real = real_paths[path]
    if real is not None:
        run.add(real, way, time)


def is_loaded_path(path: str) -> bool:
    name_prefix = next((prefix for prefix in NAME_KEY_PREFIXES.values() if path.startswith(prefix)), None)
    if name_prefix is None:
        return _is_plain(path) and os.path.isabs(path)
    name = path[len(name_prefix):]
    return _is_plain(name) and len(name.split()) == 1


def _is_plain(value: object) -> bool:
    if not isinstance(value, str) or not value or CONTROL_CHARACTER.search(value):
        return False
    try:
        value.encode("utf-8")
    except UnicodeEncodeError:
        return False
    return True


def _add_snapshot(run: RunLoads, row: dict) -> None:
    attachment = _as_dict(row.get("attachment"))
    if row.get("type") != "attachment" or attachment.get("type") != SNAPSHOT_ATTACHMENT_TYPE:
        return
    blocks = attachment.get("systemPrompt")
    prompt = "\n".join(block for block in blocks if isinstance(block, str)) if isinstance(blocks, list) else ""
    if WORKER_NOTE in prompt:
        run.role = WORKER
    elif run.role == DIRECT and MANAGER_HEADING.search(prompt):
        run.role = MANAGER
    if run.area is None and (card := FIRST_CARD.search(prompt)):
        run.area = card[1]
    if run.rules_area is None:
        run.rules_area = _rules_area(prompt)


def _rules_area(prompt: str) -> str | None:
    if WORKER_NOTE not in prompt:
        return None
    areas = set(RULES_AREA.findall(prompt)) - {SHARED_RULES_AREA}
    return areas.pop() if len(areas) == 1 else None


def _row_paths(row: dict) -> Iterator[tuple[object, str]]:
    kind = row.get("type")
    if kind == "attachment":
        attachment = _as_dict(row.get("attachment"))
        way = AUTOMATIC if attachment.get("type") in AUTOMATIC_ATTACHMENT_TYPES else OPENED
        for path in _attachment_paths(attachment):
            yield path, way
    elif kind == "user":
        content = _as_dict(row.get("message")).get("content")
        for item in _dicts(content):
            if item.get("type") == "text":
                for path in _skill_file(item.get("text")):
                    yield path, OPENED
    elif kind == "assistant":
        for tool_input in _tool_inputs(row, ("Read",)):
            yield tool_input.get("file_path"), OPENED


def _shell_paths(row: dict) -> Iterator[str]:
    if row.get("type") != "assistant":
        return
    for tool_input in _tool_inputs(row, ("Bash",)):
        command = tool_input.get("command")
        if isinstance(command, str):
            yield from (path for path in set(SHELL_MD.findall(command)) if path.startswith(("/", "~/")))


def _row_names(row: dict) -> Iterator[str]:
    kind = row.get("type")
    names: list[tuple[str, object]] = []
    if kind == "user":
        content = _as_dict(row.get("message")).get("content")
        if isinstance(content, str):
            names = [(COMMAND_KEY_PREFIX, name.strip()) for name in COMMAND_NAME.findall(content)]
    elif kind == "assistant":
        names = [(SUBAGENT_KEY_PREFIX, tool_input.get("subagent_type"))
                 for tool_input in _tool_inputs(row, SUBAGENT_TOOL_NAMES)]
    for prefix, name in names:
        if isinstance(name, str) and is_loaded_path(prefix + name):
            yield prefix + name


def _attachment_paths(attachment: dict) -> Iterator[object]:
    kind = attachment.get("type")
    if kind == "instructions":
        for file in _dicts(attachment.get("files")):
            yield file.get("path")
    elif kind == "nested_memory":
        yield attachment.get("path")
    elif kind in FILE_ATTACHMENT_TYPES:
        yield attachment.get("filename")
    elif kind == "invoked_skills":
        for skill in _dicts(attachment.get("skills")):
            yield from _skill_file(skill.get("content"))


def _skill_file(text: object) -> Iterator[str]:
    """<dir>/SKILL.md when text starts with the skill base-directory line."""
    if isinstance(text, str) and text.startswith(SKILL_BASE_PREFIX):
        skill_dir = text[len(SKILL_BASE_PREFIX):].split("\n", 1)[0]
        yield os.path.join(skill_dir, "SKILL.md")


def _tool_inputs(row: dict, tool_names: tuple[str, ...]) -> Iterator[dict]:
    """The input of each tool_use in the row's message named one of tool_names."""
    for item in _dicts(_as_dict(row.get("message")).get("content")):
        if item.get("type") == "tool_use" and item.get("name") in tool_names:
            yield _as_dict(item.get("input"))


def _as_dict(value: object) -> dict:
    return value if isinstance(value, dict) else {}


def _dicts(value: object) -> Iterator[dict]:
    if isinstance(value, list):
        yield from (item for item in value if isinstance(item, dict))
