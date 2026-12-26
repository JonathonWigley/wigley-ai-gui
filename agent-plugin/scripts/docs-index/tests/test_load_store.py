import io
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing, redirect_stderr
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

import load_store
from environment import Environment
from load_store import OLD_TIMES_PATH_PARTS, RECORD_PATH_PARTS, RecordTooNew, Run, machine_load_times, open_record

FIXED_NOW = datetime(2026, 10, 26, tzinfo=timezone.utc)
ALWAYS = "2000-01-01T00:00:00.000Z"
WORKER_PROMPT = "Intro.\nYou are a worker of the manager session \"M\".\nYour cards: auri/I7, managers/I2"
RULES_PROMPT = "You are a worker of the manager session \"M\".\nRules from managers:\nx\nRules from {}:\nx"
MANAGER_PROMPT = "Intro.\n# Manager rules\nMore."


def _time(n):
    return f"2026-10-01T00:00:0{n}.000Z"


def _tool_row(name, tool_input, timestamp):
    return {"type": "assistant", "timestamp": timestamp,
            "message": {"content": [{"type": "tool_use", "name": name, "input": tool_input}]}}


def _read_row(path, timestamp):
    return _tool_row("Read", {"file_path": str(path)}, timestamp)


def _snapshot_row(prompt):
    return {"type": "attachment", "attachment": {"type": "prompt_snapshot", "systemPrompt": [prompt]}}


def _write_rows(transcript, *rows, mode="a"):
    transcript.parent.mkdir(parents=True, exist_ok=True)
    with transcript.open(mode, encoding="utf-8", newline="\n") as file:
        for row in rows:
            file.write(json.dumps(row, separators=(",", ":")) + "\n")


class LoadRecordTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(os.path.realpath(tmp.name))
        self.env = Environment(home=self.home, now=lambda: FIXED_NOW,
                               claude_config_dirs=(self.home / ".claude", self.home / ".claude-personal"))
        self.db_path = self.home.joinpath(*RECORD_PATH_PARTS)
        self.old_times_path = self.home.joinpath(*OLD_TIMES_PATH_PARTS)
        self.project = self.home / ".claude" / "projects" / "-dev-a"
        self.s1 = self.project / "s1.jsonl"
        self.a, self.b, self.c = (str(self.home / name) for name in ("a.md", "b.md", "c.md"))

    def _read(self):
        with open_record(self.env) as record:
            record.read_new_rows()

    def _rows(self, sql):
        with closing(sqlite3.connect(self.db_path)) as db:
            return db.execute(sql).fetchall()

    def _loads(self):
        return self._rows("""SELECT session, paths.path, way, first, last, count FROM loads
                             JOIN runs ON runs.id = loads.run JOIN paths ON paths.id = loads.path
                             ORDER BY session, paths.path, way""")

    def _write_old_times(self, paths, names=None):
        self.old_times_path.parent.mkdir(parents=True, exist_ok=True)
        self.old_times_path.write_text(json.dumps(
            {"version": 1, "transcripts": {}, "paths": paths, "names": names or {}}), encoding="utf-8")

    def test_each_transcript_is_one_run_under_its_session_and_parent(self):
        personal = self.home / ".claude-personal" / "projects" / "-dev-b"
        workflow = personal / "s2" / "subagents" / "workflows" / "wf_1"
        _write_rows(self.s1, {"type": "user", "cwd": "/dev/a"}, _read_row(self.a, _time(0)))
        _write_rows(personal / "s2" / "subagents" / "agent-x.jsonl", _read_row(self.b, _time(1)))
        _write_rows(workflow / "agent-y.jsonl", _read_row(self.c, _time(2)))
        _write_rows(workflow / "journal.jsonl", _read_row(self.a, _time(3)))

        self._read()

        self.assertEqual(self._rows("SELECT session, parent, role, cwd, profile FROM runs ORDER BY session"), [
            ("agent-x", "s2", "helper", None, ".claude-personal"),
            ("agent-y", "s2", "helper", None, ".claude-personal"),
            ("s1", None, "direct", "/dev/a", ".claude")])
        self.assertEqual([(session, path) for session, path, *_ in self._loads()],
                         [("agent-x", self.b), ("agent-y", self.c), ("s1", self.a)])

    @unittest.skipIf(os.name == "nt", "a symlink needs a privilege on Windows")
    def test_a_transcript_under_a_linked_project_folder_is_one_run(self):
        _write_rows(self.s1, _read_row(self.a, _time(0)))
        (self.project.parent / "-dev-linked").symlink_to(self.project)

        self._read()

        self.assertEqual(self._loads(), [("s1", self.a, "opened", _time(0), _time(0), 1)])

    def test_rows_stay_when_their_transcript_is_deleted(self):
        _write_rows(self.s1, _read_row(self.a, _time(0)), _read_row(self.a, _time(1)))
        self._read()
        before = self._loads()
        self.s1.unlink()

        self._read()

        self.assertEqual(before, [("s1", self.a, "opened", _time(0), _time(1), 2)])
        self.assertEqual(self._loads(), before)

    def test_a_run_stopped_before_the_offset_is_written_leaves_neither_rows_nor_offset(self):
        _write_rows(self.s1, _read_row(self.a, _time(0)))
        self._read()
        rows, runs = self._loads(), self._rows("SELECT * FROM runs")
        _write_rows(self.s1, _read_row(self.a, _time(1)))
        _write_rows(self.project / "s2.jsonl", _read_row(self.b, _time(2)))
        with closing(sqlite3.connect(self.db_path)) as db:
            db.execute("""CREATE TRIGGER stop BEFORE UPDATE OF offset ON runs
                          BEGIN SELECT RAISE(ABORT, 'stopped before the offset'); END""")

        for _ in range(2):
            with self.assertRaisesRegex(sqlite3.IntegrityError, "stopped before the offset"):
                self._read()
            self.assertEqual((self._loads(), self._rows("SELECT * FROM runs")), (rows, runs))

        with closing(sqlite3.connect(self.db_path)) as db:
            db.execute("DROP TRIGGER stop")
        self._read()
        self.assertEqual(self._loads(), [("s1", self.a, "opened", _time(0), _time(1), 2),
                                         ("s2", self.b, "opened", _time(2), _time(2), 1)])

    def test_appended_rows_add_to_the_run(self):
        _write_rows(self.s1, _snapshot_row(MANAGER_PROMPT), {"type": "user", "cwd": "/dev/a"},
                    _read_row(self.a, _time(1)))
        self._read()
        _write_rows(self.s1, _read_row(self.a, _time(2)), _read_row(self.b, _time(3)),
                    _tool_row("Bash", {"command": f"cat {self.a}"}, _time(4)), {"type": "user", "cwd": "/dev/b"})

        self._read()

        self.assertEqual(self._loads(), [
            ("s1", self.a, "opened", _time(1), _time(2), 2),
            ("s1", self.a, "shell", _time(4), _time(4), 1),
            ("s1", self.b, "opened", _time(3), _time(3), 1)])
        self.assertEqual(self._rows("SELECT role, cwd FROM runs"), [("manager", "/dev/a")])

    def test_the_first_matching_role_wins_wherever_its_snapshot_is(self):
        cases = {
            "worker": ([WORKER_PROMPT, MANAGER_PROMPT], ("worker", "auri")),
            "worker later": ([MANAGER_PROMPT, WORKER_PROMPT], ("worker", "auri")),
            "manager": (["Intro.", MANAGER_PROMPT], ("manager", None)),
            "worker with no card": ([RULES_PROMPT.format("auri")], ("worker", "auri")),
            "worker with a card and rules": ([f"{RULES_PROMPT.format('auri')}\nYour cards: app/I7"], ("worker", "app")),
            "worker given a card after rules": ([RULES_PROMPT.format("app"), WORKER_PROMPT], ("worker", "auri")),
            "worker with a card before rules": ([WORKER_PROMPT, RULES_PROMPT.format("app")], ("worker", "auri")),
            "worker with rules of two areas": ([RULES_PROMPT.format("auri:\nx\nRules from app")], ("worker", None)),
            "worker with shared rules alone": ([RULES_PROMPT.format("managers")], ("worker", None)),
            "manager that quotes rules": ([MANAGER_PROMPT + "\nRules from auri:"], ("manager", None)),
            "heading in a line": (["Read # Manager rules first."], ("direct", None)),
            "none": ([], ("direct", None)),
        }
        for number, (label, (prompts, expected)) in enumerate(cases.items()):
            for is_split in (False, True):
                with self.subTest(label, is_split=is_split):
                    transcript = self.project / f"r{number}{is_split}.jsonl"
                    _write_rows(transcript, _read_row(self.a, _time(0)))
                    for prompt in prompts:
                        _write_rows(transcript, _snapshot_row(prompt))
                        if is_split:
                            self._read()
                    self._read()

                    with open_record(self.env) as record:
                        found = [(run.role, run.area) for run in record.runs().values()
                                 if run.session == transcript.stem]
                    self.assertEqual(found, [expected])

    def test_a_transcript_shorter_than_its_offset_keeps_its_rows_and_joins_the_new_ones(self):
        _write_rows(self.s1, _snapshot_row(WORKER_PROMPT), _read_row(self.a, _time(0)), _read_row(self.b, _time(1)),
                    _read_row(self.b, _time(3)))
        self._read()
        _write_rows(self.s1, _read_row(self.b, _time(3)), _read_row(self.c, _time(4)), mode="w")

        self._read()

        self.assertEqual(self._loads(), [("s1", self.a, "opened", _time(0), _time(0), 1),
                                         ("s1", self.b, "opened", _time(1), _time(3), 2),
                                         ("s1", self.c, "opened", _time(4), _time(4), 1)])
        self.assertEqual(self._rows("SELECT role, area FROM runs"), [("worker", "auri")])

    def test_two_runs_at_once_count_a_load_once(self):
        _write_rows(self.s1, _read_row(self.a, _time(0)))
        self._read()
        _write_rows(self.s1, _read_row(self.a, _time(1)))
        real_read = load_store.read_loads
        has_other_run = []

        def read(*args):
            if not has_other_run:
                has_other_run.append(True)
                self._read()
            return real_read(*args)

        with mock.patch("load_store.read_loads", side_effect=read):
            self._read()

        self.assertEqual(self._loads(), [("s1", self.a, "opened", _time(0), _time(1), 2)])

    def test_a_pool_of_processes_reads_what_one_process_reads(self):
        for number in range(3):
            _write_rows(self.project / f"s{number}.jsonl", _snapshot_row(WORKER_PROMPT),
                        _read_row(self.a, _time(number)))

        with mock.patch("load_store.POOL_FROM_BYTES", 0):
            self._read()

        self.assertEqual(self._loads(), [(f"s{number}", self.a, "opened", _time(number), _time(number), 1)
                                         for number in range(3)])
        self.assertEqual(self._rows("SELECT DISTINCT role, area FROM runs"), [("worker", "auri")])

    def test_a_transcript_that_cannot_be_read_is_skipped(self):
        refused = self.project / "refused.jsonl"
        _write_rows(self.s1, _read_row(self.a, _time(0)))
        _write_rows(refused, _read_row(self.b, _time(1)))
        real_read = load_store.read_loads

        def read(transcript, *args):
            if transcript == refused:
                raise PermissionError(f"refused: {transcript}")
            return real_read(transcript, *args)

        with mock.patch("load_store.read_loads", side_effect=read):
            self._read()

        self.assertEqual([load[0] for load in self._loads()], ["s1"])
        self.assertEqual(self._rows("SELECT session FROM runs"), [("s1",)])

    def test_a_shell_path_sets_no_last_time(self):
        _write_rows(self.s1, _read_row(self.a, _time(0)),
                    _tool_row("Bash", {"command": f"cat {self.a} {self.b}"}, _time(1)))

        self.assertEqual(machine_load_times(self.env), {self.a: _time(0)})

    def test_each_old_cache_gives_times_with_no_run_and_is_removed(self):
        _write_rows(self.s1, _read_row(self.a, _time(1)))
        rounds = [
            ({self.a: _time(0), self.b: _time(5)}, {self.a: _time(1), self.b: _time(5), "command:x": _time(4)}),
            ({self.a: _time(6), self.b: _time(2)}, {self.a: _time(6), self.b: _time(5), "command:x": _time(4)}),
        ]
        for paths, expected in rounds:
            self._write_old_times(paths, {"command:x": _time(4), "command:not one name": _time(4)})

            self.assertEqual(machine_load_times(self.env), expected)
            self.assertFalse(self.old_times_path.exists())

        with open_record(self.env) as record:
            self.assertEqual([path for _, path, _ in record.loads_since(ALWAYS)], [self.a])
            self.assertEqual(record.oldest_time(), _time(1))

    def test_an_old_cache_of_another_shape_is_kept_and_named(self):
        self.old_times_path.parent.mkdir(parents=True)
        self.old_times_path.write_text("not json", encoding="utf-8")
        err = io.StringIO()

        with redirect_stderr(err):
            self._read()

        kept = self.old_times_path.with_name("loads.json.unreadable-20261026T000000Z")
        self.assertEqual(kept.read_text(encoding="utf-8"), "not json")
        self.assertFalse(self.old_times_path.exists())
        self.assertIn(str(kept), err.getvalue())

    def test_a_damaged_record_is_kept_and_named_and_a_new_one_starts(self):
        def not_a_database(content):
            return b"not a database, " * 64

        def torn(content):
            return content[:4096] + b"\xff" * 4096 + content[8192:]

        for number, damage in enumerate((not_a_database, torn)):
            with self.subTest(damage.__name__):
                _write_rows(self.s1, _read_row(self.a, _time(0)))
                self._read()
                damaged = damage(self.db_path.read_bytes())
                self.db_path.write_bytes(damaged)
                self.env = Environment(home=self.home, now=lambda: FIXED_NOW.replace(hour=number),
                                       claude_config_dirs=self.env.claude_config_dirs)
                err = io.StringIO()

                with redirect_stderr(err):
                    self._read()
                    self._read()

                kept = self.db_path.with_name(f"loads.db.unreadable-20261026T0{number}0000Z")
                self.assertEqual(kept.read_bytes(), damaged)
                self.assertEqual(err.getvalue().count(str(kept)), 1)
                self.assertEqual([load[:2] for load in self._loads()], [("s1", self.a)])

    def test_runs_that_meet_a_damaged_record_at_once_move_it_aside_once(self):
        for number in range(8):
            _write_rows(self.project / f"s{number}.jsonl", _read_row(self.a, _time(0)))
        damaged = b"not a database, " * 64
        self.db_path.parent.mkdir(parents=True)
        self.db_path.write_bytes(damaged)
        script = """import sys
from datetime import datetime, timezone
from pathlib import Path
from environment import Environment
from load_store import machine_load_times
sys.stdin.readline()
machine_load_times(Environment(home=Path(sys.argv[1]), now=lambda: datetime.now(timezone.utc)))
"""
        runs = [subprocess.Popen([sys.executable, "-c", script, str(self.home)], cwd=Path(load_store.__file__).parent,
                                 stdin=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for _ in range(4)]
        for run in runs:
            run.stdin.write("\n")
            run.stdin.flush()
        errors = [run.communicate()[1] for run in runs]

        self.assertEqual([run.returncode for run in runs], [0] * 4, errors)
        self.assertEqual([file.read_bytes() for file in self.db_path.parent.glob("loads.db.unreadable-*")], [damaged])
        self.assertEqual(len(self._loads()), 8)

    def test_a_record_of_the_first_version_keeps_its_rows(self):
        self.db_path.parent.mkdir(parents=True)
        with closing(sqlite3.connect(self.db_path)) as db:
            for statement in load_store.MIGRATIONS[0]:
                db.execute(statement)
            db.execute("INSERT INTO runs VALUES (1, '/gone.jsonl', 9, 'gone', NULL, 'worker', 'auri', '/dev/a', '.claude')")
            db.execute("INSERT INTO paths VALUES (1, ?)", (self.a,))
            db.execute("INSERT INTO loads VALUES (1, 1, 'opened', ?, ?, 2)", (_time(0), _time(1)))
            db.execute("PRAGMA user_version = 1")
            db.commit()

        self._read()

        self.assertEqual(self._loads(), [("gone", self.a, "opened", _time(0), _time(1), 2)])
        with open_record(self.env) as record:
            self.assertEqual(record.runs(), {1: Run("gone", None, "worker", "auri", "/dev/a")})

    def test_a_record_of_a_newer_version_is_left_as_it_is(self):
        _write_rows(self.s1, _read_row(self.a, _time(0)))
        self._read()
        with closing(sqlite3.connect(self.db_path)) as db:
            db.execute("PRAGMA user_version = 99")
        before = self.db_path.read_bytes()

        with self.assertRaisesRegex(RecordTooNew, "version 99"):
            self._read()

        self.assertEqual(self.db_path.read_bytes(), before)


if __name__ == "__main__":
    unittest.main()
