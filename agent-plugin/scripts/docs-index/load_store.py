from __future__ import annotations

import json
import multiprocessing
import os
import sqlite3
import sys
import threading
from concurrent.futures import ProcessPoolExecutor
from contextlib import contextmanager, suppress
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Iterator, Sequence

from environment import Environment
from loads import (AUTOMATIC, DIRECT, JOURNAL_NAME, MANAGER, OPENED, SHELL, WORKER, RunLoads, is_loaded_path, read_loads,
                   utc_time)

RECORD_PATH_PARTS = (".agents", "wigley-docs", "loads.db")
OLD_TIMES_PATH_PARTS = (".agents", "wigley-docs", "loads.json")
OLD_TIMES_VERSION = 1
LOCK_NAME = "loads.lock"

HELPER = "helper"
ROLES_FIRST_WINS = (HELPER, WORKER, MANAGER, DIRECT)
SUBAGENTS_FOLDER = "subagents"

BUSY_TIMEOUT_SECONDS = 120
POOL_FROM_BYTES = 256 * 1024 * 1024
POOL_PROCESSES = 8

MIGRATIONS: tuple[tuple[str, ...], ...] = (
    (
        """CREATE TABLE runs (
            id INTEGER PRIMARY KEY,
            transcript TEXT NOT NULL UNIQUE,
            offset INTEGER NOT NULL,
            session TEXT NOT NULL,
            parent TEXT,
            role TEXT NOT NULL,
            area TEXT,
            cwd TEXT,
            profile TEXT NOT NULL
        )""",
        "CREATE TABLE paths (id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE)",
        """CREATE TABLE loads (
            run INTEGER NOT NULL REFERENCES runs (id),
            path INTEGER NOT NULL REFERENCES paths (id),
            way TEXT NOT NULL,
            first TEXT NOT NULL,
            last TEXT NOT NULL,
            count INTEGER NOT NULL,
            PRIMARY KEY (run, path, way)
        ) WITHOUT ROWID""",
        "CREATE TABLE imported_times (path TEXT PRIMARY KEY, last TEXT NOT NULL) WITHOUT ROWID",
    ),
    ("ALTER TABLE runs ADD COLUMN rules_area TEXT",),
)


class RecordTooNew(Exception):
    pass


@dataclass(frozen=True)
class Run:
    session: str
    parent: str | None
    role: str
    area: str | None
    cwd: str | None


@dataclass(frozen=True)
class _Transcript:
    path: Path
    profile: str
    session: str
    parent: str | None


@dataclass(frozen=True)
class _Read:
    transcript: _Transcript
    held_offset: int | None
    start: int
    size: int


def machine_load_times(env: Environment) -> dict[str, str]:
    with open_record(env) as record:
        record.read_new_rows()
        return record.last_times()


@contextmanager
def open_record(env: Environment) -> Iterator[LoadRecord]:
    path = env.home.joinpath(*RECORD_PATH_PARTS)
    path.parent.mkdir(parents=True, exist_ok=True)
    with _only_run_in(path.parent):
        try:
            db = _connect(path)
        except sqlite3.DatabaseError as error:
            if not _is_damage(error):
                raise
            _move_aside(path, env.now(), str(error))
            db = _connect(path)
    try:
        yield LoadRecord(db, env)
    finally:
        db.close()


class LoadRecord:
    def __init__(self, db: sqlite3.Connection, env: Environment) -> None:
        self._db = db
        self._env = env

    def read_new_rows(self) -> None:
        self._import_old_times()
        for read, result in _read_all(self._reads(), self._env.home):
            if result is not None:
                self._write(read, *result)

    def last_times(self) -> dict[str, str]:
        return dict(self._db.execute(
            """SELECT path, MAX(last) FROM (
                SELECT paths.path AS path, loaded.last AS last FROM (
                    SELECT path, MAX(last) AS last FROM loads WHERE way != ? GROUP BY path
                ) AS loaded JOIN paths ON paths.id = loaded.path
                UNION ALL SELECT path, last FROM imported_times
            ) GROUP BY path""", (SHELL,)))

    def oldest_time(self) -> str | None:
        return self._db.execute("SELECT MIN(first) FROM loads").fetchone()[0]

    def runs(self) -> dict[int, Run]:
        return {row[0]: Run(*row[1:])
                for row in self._db.execute(
                    "SELECT id, session, parent, role, COALESCE(area, rules_area), cwd FROM runs")}

    def loads_since(self, since: str) -> list[tuple[int, str, str]]:
        return self._db.execute(
            """SELECT loads.run, paths.path, loads.way FROM loads JOIN paths ON paths.id = loads.path
               WHERE loads.way IN (?, ?) AND loads.last >= ?""", (AUTOMATIC, OPENED, since)).fetchall()

    def _reads(self) -> list[_Read]:
        offsets = dict(self._db.execute("SELECT transcript, offset FROM runs"))
        reads = []
        for transcript in _machine_transcripts(self._env):
            try:
                size = transcript.path.stat().st_size
            except OSError:
                continue
            held_offset = offsets.get(str(transcript.path))
            if size != (held_offset or 0):
                start = held_offset if held_offset is not None and size > held_offset else 0
                reads.append(_Read(transcript, held_offset, start, size))
        return sorted(reads, key=lambda read: read.size - read.start, reverse=True)

    def _write(self, read: _Read, found: RunLoads, offset: int) -> None:
        if offset == read.start:
            return
        transcript = read.transcript
        with _transaction(self._db):
            row = self._db.execute("SELECT id, offset, role, area, rules_area, cwd FROM runs WHERE transcript = ?",
                                   (str(transcript.path),)).fetchone()
            run, held_offset, role, area, rules_area, cwd = row or (None, None, DIRECT, None, None, None)
            if held_offset != read.held_offset:
                return
            if run is None:
                run = self._db.execute(
                    """INSERT INTO runs (transcript, offset, session, parent, role, profile)
                       VALUES (?, 0, ?, ?, ?, ?)""",
                    (str(transcript.path), transcript.session, transcript.parent, DIRECT, transcript.profile)
                ).lastrowid
            self._add_loads(run, found, "MAX(count, excluded.count)" if read.start == 0 else "count + excluded.count")
            if transcript.parent is None:
                role = min(role, found.role, key=ROLES_FIRST_WINS.index)
                area = area or found.area
                rules_area = rules_area or found.rules_area
            else:
                role = HELPER
            self._db.execute("UPDATE runs SET offset = ?, role = ?, area = ?, rules_area = ?, cwd = ? WHERE id = ?",
                             (offset, role, area, rules_area, cwd or found.cwd, run))

    def _add_loads(self, run: int, found: RunLoads, joined_count: str) -> None:
        self._db.executemany("INSERT OR IGNORE INTO paths (path) VALUES (?)", [(path,) for path, _ in found.loads])
        self._db.executemany(
            f"""INSERT INTO loads (run, path, way, first, last, count)
                VALUES (?, (SELECT id FROM paths WHERE path = ?), ?, ?, ?, ?)
                ON CONFLICT (run, path, way) DO UPDATE SET
                    first = MIN(first, excluded.first), last = MAX(last, excluded.last), count = {joined_count}""",
            [(run, path, way, span.first, span.last, span.count) for (path, way), span in found.loads.items()])

    def _import_old_times(self) -> None:
        path = self._env.home.joinpath(*OLD_TIMES_PATH_PARTS)
        with _only_run_in(path.parent):
            try:
                text = path.read_bytes()
            except OSError:
                return
            times = _old_times(text)
            if times is None:
                _move_aside(path, self._env.now(), "not a load cache this script knows")
                return
            with _transaction(self._db):
                self._db.executemany(
                    """INSERT INTO imported_times (path, last) VALUES (?, ?)
                       ON CONFLICT (path) DO UPDATE SET last = MAX(last, excluded.last)""", times)
            with suppress(OSError):
                path.unlink()


@contextmanager
def _only_run_in(folder: Path) -> Iterator[None]:
    lock = sqlite3.connect(folder / LOCK_NAME, timeout=BUSY_TIMEOUT_SECONDS, isolation_level=None)
    try:
        lock.execute("BEGIN EXCLUSIVE")
        yield
    finally:
        lock.close()


def _connect(path: Path) -> sqlite3.Connection:
    db = sqlite3.connect(path, timeout=BUSY_TIMEOUT_SECONDS, isolation_level=None)
    try:
        _check(db)
        _migrate(db, path)
    except BaseException:
        db.close()
        raise
    return db


def _check(db: sqlite3.Connection) -> None:
    problem = db.execute("PRAGMA quick_check(1)").fetchone()[0]
    if problem != "ok":
        error = sqlite3.DatabaseError(problem)
        error.sqlite_errorcode = sqlite3.SQLITE_CORRUPT
        raise error


def _migrate(db: sqlite3.Connection, path: Path) -> None:
    if _version(db) == len(MIGRATIONS):
        return
    with _transaction(db):
        version = _version(db)
        if version > len(MIGRATIONS):
            raise RecordTooNew(f"{path} has version {version} and this script knows {len(MIGRATIONS)}: update the app")
        for statements in MIGRATIONS[version:]:
            for statement in statements:
                db.execute(statement)
        db.execute(f"PRAGMA user_version = {len(MIGRATIONS)}")


def _version(db: sqlite3.Connection) -> int:
    return db.execute("PRAGMA user_version").fetchone()[0]


@contextmanager
def _transaction(db: sqlite3.Connection) -> Iterator[None]:
    db.execute("BEGIN IMMEDIATE")
    try:
        yield
        db.execute("COMMIT")
    except BaseException:
        if db.in_transaction:
            db.execute("ROLLBACK")
        raise


def _is_damage(error: sqlite3.DatabaseError) -> bool:
    code = getattr(error, "sqlite_errorcode", 0) & 0xFF
    return code in (sqlite3.SQLITE_CORRUPT, sqlite3.SQLITE_NOTADB)


def _move_aside(path: Path, now: datetime, reason: str) -> None:
    kept = path.with_name(f"{path.name}.unreadable-{now.astimezone(timezone.utc):%Y%m%dT%H%M%SZ}")
    copy = 1
    while kept.exists():
        copy += 1
        kept = kept.with_name(f"{kept.name.split('~')[0]}~{copy}")
    os.rename(path, kept)
    journal = path.with_name(f"{path.name}-journal")
    if journal.exists():
        os.rename(journal, kept.with_name(f"{kept.name}-journal"))
    print(f"docs index: {path} is unreadable ({reason}); kept as {kept}, and a new record starts from the transcripts "
          "still on disk", file=sys.stderr)


def _old_times(text: bytes) -> list[tuple[str, str]] | None:
    try:
        cache = json.loads(text)
    except ValueError:
        return None
    if not isinstance(cache, dict) or cache.get("version") != OLD_TIMES_VERSION:
        return None
    paths, names = cache.get("paths"), cache.get("names")
    if not isinstance(paths, dict) or not isinstance(names, dict):
        return None
    times = [(path, utc_time(time)) for path, time in [*paths.items(), *names.items()]]
    return [(path, time) for path, time in times if time is not None and is_loaded_path(path)]


def _machine_transcripts(env: Environment) -> Iterator[_Transcript]:
    seen = set()
    for folder in env.claude_config_dirs:
        for listed in sorted(folder.glob("projects/*")):
            project = Path(os.path.realpath(listed))
            if project in seen:
                continue
            seen.add(project)
            for path in sorted(project.glob("*.jsonl")):
                if path.name != JOURNAL_NAME:
                    yield _Transcript(path, folder.name, path.stem, None)
            for path in sorted(project.glob(f"*/{SUBAGENTS_FOLDER}/**/*.jsonl")):
                if path.name != JOURNAL_NAME:
                    yield _Transcript(path, folder.name, path.stem, path.relative_to(project).parts[0])


def _read_all(reads: Sequence[_Read], home: Path) -> Iterator[tuple[_Read, tuple[RunLoads, int] | None]]:
    jobs = [(read.transcript.path, home, read.start) for read in reads]
    if sum(read.size - read.start for read in reads) < POOL_FROM_BYTES:
        yield from zip(reads, map(_read_job, jobs))
        return
    processes = min(POOL_PROCESSES, os.cpu_count() or 1)
    with ProcessPoolExecutor(processes, initializer=_exit_with_parent) as pool:
        yield from zip(reads, pool.map(_read_job, jobs))


def _read_job(job: tuple[Path, Path, int]) -> tuple[RunLoads, int] | None:
    try:
        return read_loads(*job)
    except OSError:
        return None


def _exit_with_parent() -> None:
    parent = multiprocessing.parent_process()
    if parent is not None:
        threading.Thread(target=_wait_and_exit, args=(parent.join,), daemon=True).start()


def _wait_and_exit(wait: Callable[[], None]) -> None:
    wait()
    os._exit(1)
