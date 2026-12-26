from __future__ import annotations

import json
import os
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import cache
from pathlib import Path
from typing import Callable, Iterable

from config import expand_home
from load_store import LoadRecord, Run
from loads import AUTOMATIC, COMMAND_KEY_PREFIX, OPENED, SUBAGENT_KEY_PREFIX, format_time

USAGE_VERSION = 1
DOC_LIST_VERSION = 1
WILDCARD = re.compile(r"(\*|\{x\})")
FROM_FIRST_WILDCARD_FOLDER = re.compile(r"[^/]*[*{].*")


class DocListError(Exception):
    pass


@dataclass(frozen=True)
class Group:
    role: str
    area: str | None
    project: str | None


@dataclass(frozen=True)
class CopyRule:
    source: str
    under: str
    pattern: re.Pattern[str]

    def path_in_source(self, path: str) -> str | None:
        match = self.pattern.match(path)
        if match is None:
            return None
        return self.under.replace("{x}", match.groupdict().get("x") or "") + path[match.end():]


class DocList:
    def __init__(self, data: dict, home: Path) -> None:
        docs = data["docs"]
        self.ids: list[str] = [doc["id"] for doc in docs]
        self._rules = tuple(dict.fromkeys(_copy_rule(rule, home) for rule in data["copies"]))
        self._by_real_path = {os.path.realpath(doc["path"]): doc["id"] for doc in docs}
        self._by_name = _held_by_one((name, doc["id"]) for doc in docs for name in doc["loadsAs"])
        self._by_id = _held_by_one((older, doc["id"]) for doc in docs for older in doc["was"])
        self._by_id.update((id, id) for id in self.ids)

    def doc_of(self, path: str) -> str | None:
        found = self._by_real_path.get(path) or self._by_name.get(path)
        if found is not None:
            return found
        in_source = self._in_source(path)
        return None if in_source is None else self._by_id.get(":".join(in_source))

    def project_of(self, cwd: str) -> str:
        real = os.path.realpath(cwd)
        folder = _git_top(real) or real
        in_source = self._in_source(folder + "/")
        if in_source is not None:
            return in_source[0]
        return os.path.basename(folder) or folder

    def _in_source(self, path: str) -> tuple[str, str] | None:
        path = path.replace(os.sep, "/")
        found = [(rule.source, inside) for rule in self._rules
                 if (inside := rule.path_in_source(path)) is not None]
        return found[0] if len(found) == 1 else None


def read_doc_list(path: Path, home: Path) -> DocList:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise DocListError(f"the doc list does not read: {path}: {error}") from error
    if not isinstance(data, dict) or data.get("version") != DOC_LIST_VERSION:
        raise DocListError(f"the doc list does not read: {path} is not version {DOC_LIST_VERSION}")
    try:
        return DocList(data, home)
    except (AttributeError, KeyError, TypeError) as error:
        raise DocListError(f"the doc list does not read: {path} has another shape: {error!r}") from error


def usage(record: LoadRecord, doc_list: DocList, now: datetime, days: int) -> dict:
    since = format_time(now - timedelta(days=days))
    recorded = record.runs()
    group_of = _run_groups(recorded, doc_list)
    one_copy = _one_copy_of_each(recorded)
    doc_of = cache(doc_list.doc_of)
    runs = set()
    ways: dict[tuple[str, int], set[str]] = defaultdict(set)
    unmatched = set()
    unmatched_names = set()
    for transcript_run, path, way in record.loads_since(since):
        run = one_copy[transcript_run]
        runs.add(run)
        if (doc := doc_of(path)) is not None:
            ways[doc, run].add(way)
        elif path.endswith(".md"):
            unmatched.add((path, run))
        elif path.startswith((SUBAGENT_KEY_PREFIX, COMMAND_KEY_PREFIX)):
            unmatched_names.add((path, run))
    run_counts = Counter(map(group_of, runs))
    return {
        "version": USAGE_VERSION,
        "days": days,
        "since": since,
        "recordSince": record.oldest_time(),
        "runs": _group_rows({group: {"runs": count} for group, count in run_counts.items()}),
        "docs": _doc_rows(doc_list.ids, _last_times(record, doc_of), ways, group_of),
        "unmatched": {"paths": len({path for path, _ in unmatched}), "loads": len(unmatched),
                      "names": dict(sorted(Counter(name for name, _ in unmatched_names).items()))},
    }


def _one_copy_of_each(runs: dict[int, Run]) -> dict[int, int]:
    copies: dict[tuple[str, str | None], int] = {}
    return {id: copies.setdefault((run.session, run.parent), id) for id, run in runs.items()}


def _run_groups(runs: dict[int, Run], doc_list: DocList) -> Callable[[int], Group]:
    areas = {run.session: run.area for run in runs.values() if run.parent is None and run.area is not None}
    project_of = cache(doc_list.project_of)

    def group_of(run_id: int) -> Group:
        run = runs[run_id]
        area = run.area if run.parent is None else areas.get(run.parent)
        return Group(run.role, area, None if run.cwd is None else project_of(run.cwd))
    return cache(group_of)


def _last_times(record: LoadRecord, doc_of: Callable[[str], str | None]) -> dict[str, str]:
    times: dict[str, str] = {}
    for path, time in record.last_times().items():
        if (doc := doc_of(path)) is not None:
            times[doc] = max(times.get(doc, time), time)
    return times


def _doc_rows(ids: Iterable[str], last_times: dict[str, str], ways: dict[tuple[str, int], set[str]],
              group_of: Callable[[int], Group]) -> dict[str, dict]:
    counts: dict[str, dict[Group, Counter]] = {id: defaultdict(Counter) for id in ids}
    for (doc, run), run_ways in ways.items():
        counts[doc][group_of(run)].update(["runs", *run_ways])
    return {id: {"last": last_times.get(id),
                 "by": _group_rows({group: {name: count[name] for name in ("runs", AUTOMATIC, OPENED)}
                                    for group, count in groups.items()})}
            for id, groups in counts.items()}


def _group_rows(groups: dict[Group, dict[str, int]]) -> list[dict]:
    rows = [{"role": group.role, "area": group.area, "project": group.project, **counts}
            for group, counts in groups.items()]
    return sorted(rows, key=lambda row: (-row["runs"], row["role"], row["area"] or "", row["project"] or ""))


def _copy_rule(rule: dict, home: Path) -> CopyRule:
    written = expand_home(rule["from"], home).replace(os.sep, "/").rstrip("/")
    fixed = FROM_FIRST_WILDCARD_FOLDER.sub("", written)
    real = os.path.realpath(fixed).replace(os.sep, "/").rstrip("/") + "/"
    folders = "".join(map(_folder_pattern, WILDCARD.split(written[len(fixed):])))
    return CopyRule(rule["source"], rule["under"], re.compile(re.escape(real) + (folders + "/" if folders else "")))


def _folder_pattern(part: str) -> str:
    if part == "*":
        return "[^/]*"
    return "(?P<x>[^/]+)" if part == "{x}" else re.escape(part)


def _held_by_one(pairs: Iterable[tuple[str, str]]) -> dict[str, str]:
    holders: dict[str, set[str]] = defaultdict(set)
    for name, id in pairs:
        holders[name].add(id)
    return {name: min(ids) for name, ids in holders.items() if len(ids) == 1}


def _git_top(folder: str) -> str | None:
    return next((str(parent) for parent in (Path(folder), *Path(folder).parents)
                 if os.path.exists(parent / ".git")), None)
