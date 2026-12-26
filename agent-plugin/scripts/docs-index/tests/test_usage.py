import json
import os
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

from environment import Environment
from load_store import OLD_TIMES_PATH_PARTS, open_record
from usage import read_doc_list, usage

FIXED_NOW = datetime(2026, 10, 26, tzinfo=timezone.utc)
IN_WINDOW = "2026-10-20T00:00:00.000Z"
LATER_IN_WINDOW = "2026-10-21T00:00:00.000Z"
BEFORE_WINDOW = "2026-10-15T00:00:00.000Z"
DAYS = 10
RULES = "ai:rules/a.md"
SKILL = "ai:plugins/p/skills/k/SKILL.md"
AGENT = "ai:agents/scout.md"


def _read_row(path, timestamp=IN_WINDOW):
    return {"type": "assistant", "timestamp": timestamp,
            "message": {"content": [{"type": "tool_use", "name": "Read", "input": {"file_path": str(path)}}]}}


def _tool_row(name, tool_input):
    return {"type": "assistant", "timestamp": IN_WINDOW,
            "message": {"content": [{"type": "tool_use", "name": name, "input": tool_input}]}}


def _instructions_row(path):
    return {"type": "attachment", "timestamp": IN_WINDOW,
            "attachment": {"type": "instructions", "files": [{"path": str(path)}]}}


def _snapshot_row(prompt):
    return {"type": "attachment", "attachment": {"type": "prompt_snapshot", "systemPrompt": [prompt]}}


def _by(role, area=None, project=None, runs=1, automatic=0, opened=0):
    return {"role": role, "area": area, "project": project, "runs": runs, "automatic": automatic, "opened": opened}


class UsageTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(os.path.realpath(tmp.name))
        self.env = Environment(home=self.home, now=lambda: FIXED_NOW)
        self.projects = self.home / ".claude" / "projects" / "-dev-a"
        self.source = self.home / "dev" / "ai"
        self.trees = self.home / "trees"
        self.cache = self.home / ".claude" / "plugins" / "cache" / "market"
        self.copies = [
            {"from": "~/dev/ai/", "source": "ai", "under": ""},
            {"from": "~/dev/ai-*/", "source": "ai", "under": ""},
            {"from": "~/trees/ai-*/", "source": "ai", "under": ""},
            {"from": "~/trees/app-ai-*/", "source": "ai", "under": ""},
            {"from": "~/trees/app*/", "source": "app", "under": ""},
            {"from": "~/.claude/plugins/cache/market/{x}/*/", "source": "ai", "under": "plugins/{x}/"},
        ]

    def _doc(self, id, was=(), loads_as=()):
        path = self.source / id.partition(":")[2]
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("# doc\n", encoding="utf-8")
        return {"id": id, "path": str(path), "was": list(was), "loadsAs": list(loads_as)}

    def _write_run(self, name, *rows):
        transcript = self.projects / f"{name}.jsonl"
        transcript.parent.mkdir(parents=True, exist_ok=True)
        with transcript.open("a", encoding="utf-8", newline="\n") as file:
            for row in rows:
                file.write(json.dumps(row, separators=(",", ":")) + "\n")

    def _usage(self, *docs):
        doc_list_path = self.home / "docs.json"
        doc_list_path.write_text(json.dumps({"version": 1, "docs": docs, "copies": self.copies}), encoding="utf-8")
        with open_record(self.env) as record:
            record.read_new_rows()
            return usage(record, read_doc_list(doc_list_path, self.home), FIXED_NOW, DAYS)

    def test_each_role_counts_its_run_once_in_its_own_group(self):
        rules = self.source / "rules" / "a.md"
        worker_prompt = "You are a worker of the manager session \"M\".\nYour cards: auri/I7"
        runs = {
            "direct": ((), _by("direct", opened=1)),
            "manager": ((_snapshot_row("# Manager rules\nMore."),), _by("manager", opened=1)),
            "worker": ((_snapshot_row(worker_prompt),), _by("worker", "auri", opened=1)),
            "worker/subagents/agent-1": ((_snapshot_row(worker_prompt.replace("auri", "other")),),
                                         _by("helper", "auri", opened=1)),
            "direct/subagents/agent-2": ((), _by("helper", opened=1)),
        }
        for name, (prompt_rows, _) in runs.items():
            self._write_run(name, *prompt_rows, _read_row(rules), _read_row(rules, LATER_IN_WINDOW))

        found = self._usage(self._doc(RULES))

        expected = [group for _, group in runs.values()]
        self.assertCountEqual(found["docs"][RULES]["by"], expected)
        self.assertCountEqual(found["runs"], [
            {key: group[key] for key in ("role", "area", "project", "runs")} for group in expected])

    def test_a_run_that_loaded_several_copies_of_a_doc_counts_once_on_the_source_doc(self):
        in_plugin = Path("skills") / "k" / "SKILL.md"
        self._write_run("s1", _read_row(self.trees / "ai-one" / "plugins" / "p" / in_plugin),
                        _instructions_row(self.cache / "p" / "1.0.0" / in_plugin),
                        _read_row(self.cache / "p" / "2.0.0" / in_plugin))

        found = self._usage(self._doc(SKILL))

        self.assertEqual(found["docs"], {SKILL: {"last": IN_WINDOW, "by": [_by("direct", automatic=1, opened=1)]}})
        self.assertEqual(found["unmatched"], {"paths": 0, "loads": 0, "names": {}})

    @unittest.skipIf(os.name == "nt", "a symlink needs a privilege on Windows")
    def test_two_rules_that_lead_to_one_folder_are_one_rule(self):
        self.cache.mkdir(parents=True)
        (self.home / "linked").symlink_to(self.home / ".claude")
        self.copies.append(
            {"from": "~/linked/plugins/cache/market/{x}/*/", "source": "ai", "under": "plugins/{x}/"})
        self._write_run("s1", _read_row(self.cache / "p" / "1.0.0" / "skills" / "k" / "SKILL.md"))

        self.assertEqual(self._usage(self._doc(SKILL))["docs"][SKILL]["by"], [_by("direct", opened=1)])

    def test_a_name_no_one_doc_holds_is_listed_with_its_runs(self):
        for name in ("s1", "s2"):
            self._write_run(name, *[_tool_row("Agent", {"subagent_type": type}) for type in ("p:old", "p:scout", "p:two")])

        found = self._usage(self._doc(AGENT, loads_as=["subagent:p:scout", "subagent:p:two"]),
                            self._doc(RULES, loads_as=["subagent:p:two"]))

        self.assertEqual(found["unmatched"],
                         {"paths": 0, "loads": 0, "names": {"subagent:p:old": 2, "subagent:p:two": 2}})

    def test_a_transcript_copied_to_another_project_folder_is_one_run(self):
        row = _read_row(self.source / "rules" / "a.md")
        for name in ("s1", "s1/subagents/agent-1", "../-dev-b/s1", "../-dev-b/s1/subagents/agent-1",
                     "s2/subagents/agent-1"):
            self._write_run(name, row)

        found = self._usage(self._doc(RULES))

        self.assertEqual(found["docs"][RULES]["by"], [_by("helper", runs=2, opened=2), _by("direct", opened=1)])

    def test_a_loaded_path_maps_to_its_doc_or_to_none(self):
        docs = (self._doc(RULES, was=["ai:old/a.md", "ai:old/both.md"]),
                self._doc(SKILL, was=["ai:old/both.md"]),
                self._doc(AGENT, loads_as=["subagent:p:scout", "command:scout"]))
        cases = {
            "the doc itself": (_read_row(self.source / "rules" / "a.md"), RULES),
            "a worktree": (_read_row(self.trees / "ai-one" / "rules" / "a.md"), RULES),
            "a worktree, by an older id": (_read_row(self.trees / "ai-one" / "old" / "a.md"), RULES),
            "the source, by an older id": (_read_row(self.source / "old" / "a.md"), RULES),
            "an older id of two docs": (_read_row(self.source / "old" / "both.md"), None),
            "a plugin cache": (_read_row(self.cache / "p" / "1.0.0" / "skills" / "k" / "SKILL.md"), SKILL),
            "another plugin's cache": (_read_row(self.cache / "q" / "1.0.0" / "skills" / "k" / "SKILL.md"), None),
            "a star is one folder": (_read_row(self.trees / "ai-one" / "deeper" / "rules" / "a.md"), None),
            "two rules": (_read_row(self.trees / "app-ai-one" / "rules" / "a.md"), None),
            "no rule": (_read_row(self.home / "elsewhere" / "rules" / "a.md"), None),
            "a subagent": (_tool_row("Agent", {"subagent_type": "p:scout"}), AGENT),
            "a command": ({"type": "user", "timestamp": IN_WINDOW,
                           "message": {"content": "<command-name>/scout</command-name>"}}, AGENT),
        }
        for number, (label, (row, expected)) in enumerate(cases.items()):
            with self.subTest(label):
                self.env = Environment(home=self.home, now=lambda: FIXED_NOW,
                                       claude_config_dirs=(self.home / f"config{number}",))
                self.projects = self.home / f"config{number}" / "projects" / "-dev-a"
                self.home.joinpath(".agents", "wigley-docs", "loads.db").unlink(missing_ok=True)
                self._write_run("s1", row)

                found = self._usage(*docs)

                self.assertEqual([id for id, doc in found["docs"].items() if doc["by"]],
                                 [] if expected is None else [expected])
                self.assertEqual(found["unmatched"], {"paths": int(expected is None), "loads": int(expected is None),
                                                      "names": {}})

    def test_only_a_load_inside_the_window_counts(self):
        old_skill = str(self.source / "plugins" / "p" / "skills" / "k" / "SKILL.md")
        old_times = self.home.joinpath(*OLD_TIMES_PATH_PARTS)
        old_times.parent.mkdir(parents=True)
        old_times.write_text(json.dumps({"version": 1, "transcripts": {}, "names": {},
                                         "paths": {old_skill: IN_WINDOW}}), encoding="utf-8")
        self._write_run("s1", _read_row(self.source / "rules" / "a.md", BEFORE_WINDOW),
                        _tool_row("Bash", {"command": f"cat {self.source / 'agents' / 'scout.md'}"}))

        found = self._usage(self._doc(RULES), self._doc(SKILL), self._doc(AGENT))

        self.assertEqual(found["docs"], {RULES: {"last": BEFORE_WINDOW, "by": []}, SKILL: {"last": IN_WINDOW, "by": []},
                                         AGENT: {"last": None, "by": []}})
        self.assertEqual((found["runs"], found["since"], found["recordSince"]),
                         ([], "2026-10-16T00:00:00.000Z", BEFORE_WINDOW))

    def test_an_unmatched_path_counts_once_per_run_and_only_for_a_markdown_file(self):
        elsewhere = self.home / "elsewhere"
        self._write_run("s1", _read_row(elsewhere / "a.md"), _read_row(elsewhere / "a.md"),
                        _read_row(elsewhere / "b.md"), _read_row(elsewhere / "code.py"))
        self._write_run("s2", _read_row(elsewhere / "a.md"))

        self.assertEqual(self._usage()["unmatched"], {"paths": 2, "loads": 3, "names": {}})

    def test_a_run_counts_under_the_project_its_first_folder_belongs_to(self):
        repo = self.home / "code" / "tool"
        for folder in (repo / ".git", repo / "src", self.source / ".git", self.source / "rules"):
            folder.mkdir(parents=True)
        cases = {
            "a folder in a repo": (repo / "src", "tool"),
            "a folder in a source": (self.source / "rules", "ai"),
            "a worktree that is gone": (self.trees / "ai-gone" / "rules", "ai"),
            "a numbered clone": (self.home / "dev" / "ai-2", "ai"),
            "a gone folder of no source": (self.home / "gone" / "place", "place"),
            "a folder under two rules": (self.trees / "app-ai-one", "app-ai-one"),
            "no folder": (None, None),
        }
        for number, (cwd, _) in enumerate(cases.values()):
            cwd_rows = [] if cwd is None else [{"type": "user", "cwd": str(cwd)}, {"type": "user", "cwd": "/later"}]
            self._write_run(f"s{number}", *cwd_rows, _read_row(self.home / f"{number}.txt"))

        found = {(run["project"], run["runs"]) for run in self._usage()["runs"]}

        self.assertEqual(found, {("tool", 1), ("ai", 3), ("place", 1), ("app-ai-one", 1), (None, 1)})


if __name__ == "__main__":
    unittest.main()
