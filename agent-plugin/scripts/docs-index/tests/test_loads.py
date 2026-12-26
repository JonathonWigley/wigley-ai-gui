"""read_loads, the session scan and last_loaded on transcripts each test writes
in its own temp home, some from the real rows in fixtures/attachment-rows."""

import json
import os
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

import loads
from environment import Environment
from loads import (AUTOMATIC, OPENED, SHELL, SKILL_BASE_PREFIX, LoadSpan, _may_hold_loads, last_loaded, read_loads,
                   session_load_times)
from model import Entry, Installed, Location, Owner

FIXED_NOW = datetime(2026, 10, 26, tzinfo=timezone.utc)
# One real Claude Code attachment row per load type, its strings trimmed and its paths moved under /home/user.
ATTACHMENT_ROWS = Path(__file__).parent / "fixtures" / "attachment-rows"


def _time(n):
    return f"2026-10-01T00:00:0{n}.000Z"


def _read_row(path, timestamp):
    return {"type": "assistant", "timestamp": timestamp,
            "message": {"content": [{"type": "tool_use", "name": "Read", "input": {"file_path": str(path)}}]}}


def _tool_row(name, tool_input, timestamp):
    return {"type": "assistant", "timestamp": timestamp,
            "message": {"content": [{"type": "tool_use", "name": name, "input": tool_input}]}}


def _attachment_row(attachment, timestamp):
    return {"type": "attachment", "timestamp": timestamp, "attachment": attachment}


def _user_row(content, timestamp):
    return {"type": "user", "timestamp": timestamp, "message": {"role": "user", "content": content}}


def _write_rows(transcript, *rows, mode="a"):
    transcript.parent.mkdir(parents=True, exist_ok=True)
    with transcript.open(mode, encoding="utf-8") as file:
        for row in rows:
            file.write(json.dumps(row, separators=(",", ":")) + "\n")


def _refusing_read(refused):
    """A read_loads stand-in that raises PermissionError for refused and reads every other transcript."""
    real_read = loads.read_loads

    def read(transcript, *args):
        if transcript == refused:
            raise PermissionError(f"refused: {transcript}")
        return real_read(transcript, *args)
    return read


def _entry(path, kind, source="repo", root=None, plugin=None, meta=None, walked=(), installed=()):
    """An entry at path; walked holds (linked path, Owner of the walk) pairs."""
    return Entry(id=str(path), kind=kind, source=source, repo=None, root=str(root) if root else None,
                 plugin=plugin, path=str(path), line=None, title=Path(path).name, meta=meta or {},
                 walked=tuple(Location(str(linked), owner) for linked, owner in walked), installed=tuple(installed))


class _TempHomeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(os.path.realpath(tmp.name))
        self.env = Environment(home=self.home, now=lambda: FIXED_NOW,
                               claude_config_dirs=(self.home / ".claude", self.home / ".claude-personal"))

    def _path(self, name):
        return str(self.home / name)


class ReadLoadsTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(os.path.realpath(tmp.name))
        self.transcript = self.home / "session.jsonl"

    def _append(self, *rows):
        with self.transcript.open("a", encoding="utf-8") as file:
            for row in rows:
                file.write(json.dumps(row, separators=(",", ":")) + "\n")

    def _path(self, name):
        return str(self.home / name)

    def _last_times(self):
        run, _ = read_loads(self.transcript, self.home)
        return {load: span.last for load, span in run.loads.items()}

    def test_each_load_row_counts_at_its_timestamp(self):
        skill_k = self.home / "skills" / "k"
        skill_r = self.home / "skills" / "r"
        self._append(
            _attachment_row({"type": "instructions", "files": [{"path": self._path("a.md")},
                                                               {"path": self._path("b.md")}]}, _time(0)),
            _attachment_row({"type": "nested_memory", "path": self._path("c.md")}, _time(1)),
            _attachment_row({"type": "file", "filename": self._path("d.md")}, _time(2)),
            _attachment_row({"type": "compact_file_reference", "filename": self._path("e.md")}, _time(3)),
            _user_row([{"type": "text", "text": f"Base directory for this skill: {skill_k}\n\nbody"}], _time(4)),
            _attachment_row({"type": "invoked_skills", "skills": [
                {"name": "wigley:r", "path": "plugin:wigley:r",
                 "content": f"Base directory for this skill: {skill_r}\n\nbody"}]}, _time(5)),
            _read_row(self._path("f.md"), _time(6)),
            _tool_row("Agent", {"subagent_type": "wigley:haiku"}, _time(7)),
            _tool_row("Task", {"subagent_type": "scout"}, _time(8)),
            _user_row("<command-message>wigley:make</command-message>\n<command-name>/wigley:make</command-name>\n"
                      "<command-args></command-args>", _time(9)),
        )

        self.assertEqual(self._last_times(), {
            (self._path("a.md"), AUTOMATIC): _time(0),
            (self._path("b.md"), AUTOMATIC): _time(0),
            (self._path("c.md"), AUTOMATIC): _time(1),
            (self._path("d.md"), OPENED): _time(2),
            (self._path("e.md"), OPENED): _time(3),
            (str(skill_k / "SKILL.md"), OPENED): _time(4),
            (str(skill_r / "SKILL.md"), OPENED): _time(5),
            (self._path("f.md"), OPENED): _time(6),
            ("subagent:wigley:haiku", OPENED): _time(7),
            ("subagent:scout", OPENED): _time(8),
            ("command:wigley:make", OPENED): _time(9),
        })

    def test_a_shell_command_names_each_absolute_or_home_markdown_path_once(self):
        cases = {
            "absolute": (f"cat {self._path('a.md')} && wc {self._path('a.md')}", [self._path("a.md")]),
            "home": ("head -5 ~/notes/b.md", [self._path("notes/b.md")]),
            "quoted": (f'cat "{self._path("a.md")}"', [self._path("a.md")]),
            "relative": ("cat docs/a.md ./b.md ../c.md", []),
            "another user's home": ("cat ~other/a.md", []),
            "another file type": (f"cat {self._path('a.txt')} {self._path('a.mdx')}", []),
        }
        for label, (command, paths) in cases.items():
            with self.subTest(label):
                self.transcript.unlink(missing_ok=True)
                self._append(_tool_row("Bash", {"command": command}, _time(0)))

                run, _ = read_loads(self.transcript, self.home)

                self.assertEqual(run.loads, {(path, SHELL): LoadSpan(_time(0), _time(0), 1) for path in paths})

    def test_text_where_a_path_or_name_belongs_is_not_recorded(self):
        self._append(
            _read_row("/a line\nand another", _time(0)),
            _attachment_row({"type": "nested_memory", "path": "/half \ud800 pair"}, _time(1)),
            _tool_row("Agent", {"subagent_type": "find the bug"}, _time(2)),
            _user_row("<command-name>/explain this to me</command-name>", _time(3)),
        )

        self.assertEqual(self._last_times(), {})

    def test_each_real_attachment_row_holds_its_load(self):
        def skill_files(attachment):
            return [os.path.join(skill["content"].split("\n", 1)[0].removeprefix(SKILL_BASE_PREFIX), "SKILL.md")
                    for skill in attachment["skills"]]
        cases = {
            "instructions.jsonl": lambda attachment: [file["path"] for file in attachment["files"]],
            "nested_memory.jsonl": lambda attachment: [attachment["path"]],
            "file.jsonl": lambda attachment: [attachment["filename"]],
            "compact_file_reference.jsonl": lambda attachment: [attachment["filename"]],
            "invoked_skills.jsonl": skill_files,
        }

        for name, recorded_paths in cases.items():
            with self.subTest(name):
                line = (ATTACHMENT_ROWS / name).read_bytes()
                row = json.loads(line)
                transcript = self.home / name
                transcript.write_bytes(line)

                run, _ = read_loads(transcript, self.home)

                self.assertTrue(_may_hold_loads(line))
                self.assertEqual({path: span.last for (path, _), span in run.loads.items()},
                                 {os.path.realpath(path): row["timestamp"]
                                  for path in recorded_paths(row["attachment"])})

    def test_rows_that_are_not_loads_add_nothing(self):
        self._append(
            _attachment_row({"type": "edited_text_file", "filename": self._path("a.md")}, _time(0)),
            _attachment_row({"type": "skill_mention", "name": "wigley:make"}, _time(1)),
            _attachment_row({"type": "dynamic_skill", "path": self._path("skills/k")}, _time(2)),
            _attachment_row({"type": "skill_listing", "content": "- wigley:make"}, _time(3)),
            _attachment_row({"type": "agent_listing_delta", "content": "- scout"}, _time(4)),
            _tool_row("Skill", {"skill": "wigley:make"}, _time(5)),
            _user_row([{"type": "tool_result",
                        "content": f"Base directory for this skill: {self.home / 'skills' / 'k'}"}], _time(6)),
            {"type": "api-request-shape", "timestamp": _time(7), "shape": "<command-name>/x</command-name>"},
        )

        self.assertEqual(self._last_times(), {})

    def test_a_non_load_attachment_row_is_never_parsed(self):
        self._append(
            _attachment_row({"type": "skill_listing", "content": "- wigley:make"}, _time(0)),
            _read_row(self._path("f.md"), _time(1)),
        )

        with mock.patch.object(loads.json, "loads", wraps=json.loads) as parse:
            times = self._last_times()

        self.assertEqual(parse.call_count, 1)
        self.assertEqual(times, {(self._path("f.md"), OPENED): _time(1)})

    def test_a_row_with_no_timestamp_is_skipped(self):
        read = _read_row(self._path("f.md"), "unused")
        no_timestamp = {"type": "assistant", "message": read["message"]}
        self._append(
            {"type": "api-request-blob", "message": read["message"]},
            no_timestamp,
            {**no_timestamp, "timestamp": "2026-10-26"},
        )

        self.assertEqual(self._last_times(), {})

    def test_the_first_and_last_time_of_a_load_are_kept_in_utc(self):
        self._append(
            _read_row(self._path("f.md"), "2026-10-26T21:01:32.174Z"),
            _read_row(self._path("f.md"), "2026-10-26T09:00:00-13:00"),
            _read_row(self._path("f.md"), "2026-10-26T08:00:00.000Z"),
        )

        run, _ = read_loads(self.transcript, self.home)

        self.assertEqual(run.loads, {(self._path("f.md"), OPENED): LoadSpan(
            "2026-10-26T08:00:00.000Z", "2026-10-26T22:00:00.000Z", 3)})

    def test_a_line_that_is_not_json_is_skipped(self):
        self._append(_read_row(self._path("a.md"), _time(0)))
        with self.transcript.open("a", encoding="utf-8") as file:
            file.write('not json "name":"Read"\n')
        self._append(_read_row(self._path("b.md"), _time(1)))

        self.assertEqual(self._last_times(), {(self._path("a.md"), OPENED): _time(0),
                                              (self._path("b.md"), OPENED): _time(1)})

    def test_resume_reads_only_appended_lines_and_stops_before_a_partial_line(self):
        self._append(_read_row(self._path("a.md"), _time(0)), _read_row(self._path("b.md"), _time(1)))
        _, offset = read_loads(self.transcript, self.home)
        self.assertEqual(offset, self.transcript.stat().st_size)

        self._append(_read_row(self._path("c.md"), _time(2)))
        size_before_partial = self.transcript.stat().st_size
        with self.transcript.open("a", encoding="utf-8") as file:
            file.write(json.dumps(_read_row(self._path("d.md"), _time(3)), separators=(",", ":")))
        run, new_offset = read_loads(self.transcript, self.home, offset)
        self.assertEqual(list(run.loads), [(self._path("c.md"), OPENED)])
        self.assertEqual(new_offset, size_before_partial)

        with self.transcript.open("a", encoding="utf-8") as file:
            file.write("\n")
        run, _ = read_loads(self.transcript, self.home, new_offset)
        self.assertEqual(list(run.loads), [(self._path("d.md"), OPENED)])

    def test_a_path_is_stored_under_its_real_path(self):
        (self.home / "real").mkdir()
        (self.home / "real" / "x.md").write_text("# x\n", encoding="utf-8")
        (self.home / "link").symlink_to(self.home / "real")
        self._append(_read_row(self.home / "link" / "x.md", _time(0)))

        self.assertEqual(self._last_times(), {(str(self.home / "real" / "x.md"), OPENED): _time(0)})

    def test_a_relative_path_is_skipped(self):
        self._append(_read_row("x.md", _time(0)))

        self.assertEqual(self._last_times(), {})


class SessionLoadTimesTests(_TempHomeTests):
    def test_reads_its_transcript_and_its_subagents_only(self):
        project = self.home / ".claude" / "projects" / "-dev-a"
        s1 = project / "s1.jsonl"
        _write_rows(s1, _read_row(self._path("a.md"), _time(0)),
                    _tool_row("Bash", {"command": f"cat {self._path('a.md')}"}, _time(4)))
        _write_rows(project / "s1" / "subagents" / "agent-x.jsonl", _read_row(self._path("b.md"), _time(1)))
        _write_rows(project / "s1" / "subagents" / "workflows" / "wf_1" / "journal.jsonl",
                    _read_row(self._path("c.md"), _time(2)))
        _write_rows(project / "s2.jsonl", _read_row(self._path("d.md"), _time(3)))

        times = session_load_times(s1, self.home)

        self.assertEqual(times, {self._path("a.md"): _time(0), self._path("b.md"): _time(1)})

    def test_a_subagent_transcript_that_cannot_be_read_is_skipped(self):
        project = self.home / ".claude" / "projects" / "-dev-a"
        s1 = project / "s1.jsonl"
        refused = project / "s1" / "subagents" / "agent-x.jsonl"
        _write_rows(s1, _read_row(self._path("a.md"), _time(0)))
        _write_rows(refused, _read_row(self._path("b.md"), _time(1)))

        with mock.patch("loads.read_loads", side_effect=_refusing_read(refused)):
            times = session_load_times(s1, self.home)

        self.assertEqual(times, {self._path("a.md"): _time(0)})


class LastLoadedTests(_TempHomeTests):
    def test_a_load_through_a_symlink_matches_the_real_path(self):
        agents_md = self.home / "dev" / "app" / "AGENTS.md"
        agents_md.parent.mkdir(parents=True)
        agents_md.write_text("# Agents\n", encoding="utf-8")
        link = self.home / ".claude" / "CLAUDE.md"
        link.parent.mkdir()
        link.symlink_to(agents_md)
        transcript = self.home / "session.jsonl"
        _write_rows(transcript, _read_row(link, _time(0)))
        times = session_load_times(transcript, self.home)
        entry = _entry(agents_md, "instructions", walked=((link, Owner("global")),))

        self.assertEqual(last_loaded(self.env, entry, times), _time(0))

    def test_an_installed_copy_gives_its_time_when_it_is_later(self):
        clone_skill = self.home / "dev" / "m" / "plugins" / "p" / "skills" / "k" / "SKILL.md"
        install = self.home / ".claude" / "plugins" / "cache" / "m" / "p" / "1.0.0"
        installed_skill = install / "skills" / "k" / "SKILL.md"
        for path in (clone_skill, installed_skill):
            path.parent.mkdir(parents=True)
            path.write_text("# k\n", encoding="utf-8")
        installed = Installed(Location(str(installed_skill), Owner("plugin", root=str(install), plugin="p@m")),
                              "claude", "1.0.0")
        entry = _entry(clone_skill, "skill", root=self.home / "dev" / "m", plugin="p@m", installed=(installed,))
        times = {str(clone_skill): _time(1), str(installed_skill): _time(2)}

        self.assertEqual(last_loaded(self.env, entry, times), _time(2))

    def test_a_subagent_and_a_command_match_by_listing_name(self):
        cache = self.home / "cache" / "wigley"
        subagent = _entry(cache / "agents" / "haiku.md", "subagent", source="plugin", root=cache,
                          plugin="wigley@m", meta={"name": "haiku"})
        command = _entry(self.home / ".claude" / "commands" / "sub" / "make.md", "command", source="global")
        plugin_command = _entry(cache / "commands" / "ship.md", "command", source="plugin", root=cache,
                                plugin="wigley@m")
        plain_subagent = _entry(self.home / ".claude" / "agents" / "haiku.md", "subagent", source="global",
                                meta={"name": "haiku"})
        times = {"subagent:wigley:haiku": _time(1), "command:make": _time(2), "command:wigley:ship": _time(3)}

        self.assertEqual(last_loaded(self.env, subagent, times), _time(1))
        self.assertEqual(last_loaded(self.env, command, times), _time(2))
        self.assertEqual(last_loaded(self.env, plugin_command, times), _time(3))
        self.assertIsNone(last_loaded(self.env, plain_subagent, times))

    def test_a_hook_or_plugin_has_no_time_though_its_file_was_read(self):
        settings = self.home / ".claude" / "settings.json"
        install = self.home / ".claude" / "plugins" / "cache" / "m" / "p" / "1.0.0"
        times = {str(settings): _time(0), str(install): _time(1)}

        self.assertIsNone(last_loaded(self.env, _entry(settings, "hook", source="global"), times))
        self.assertIsNone(last_loaded(self.env, _entry(install, "plugin", source="plugin", root=install,
                                                       plugin="p@m"), times))

    def test_an_entry_with_no_load_is_none(self):
        self.assertIsNone(last_loaded(self.env, _entry(self.home / "a.md", "instructions"), {}))

    def test_an_item_takes_its_files_time(self):
        followups = self.home / "f.md"
        item = Entry(id=f"{followups}#L10", kind="followup", source="features", repo=None, root=None, plugin=None,
                     path=str(followups), line=10, title="item", meta={})

        self.assertEqual(last_loaded(self.env, item, {str(followups): _time(0)}), _time(0))


if __name__ == "__main__":
    unittest.main()
