"""hook.py: an ask_round call whose questions match new current findings is denied once with their cite lines."""

import io
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import hook

SESSION = "session-1"


def words(count: int) -> list[str]:
    return [f"word{index}" for index in range(count)]


def finding(finding_id: str, matched: list[str] | None = None, status: str = "current", cite: str | None = None):
    return {"id": finding_id, "status": status, "matched": words(hook.MIN_MATCHED) if matched is None else matched,
            "cite": cite or f"{finding_id} cite line"}


def form(*titles: str, heading: str | None = "Form", session: str = SESSION, agent_id: str | None = None) -> dict:
    tool_input = {"questions": [{"title": title, "context": "long context"} for title in titles]}
    if heading is not None:
        tool_input["heading"] = heading
    hook_input = {"session_id": session, "hook_event_name": "PreToolUse",
                  "tool_name": "mcp__plugin_auri_auri__ask_round", "tool_input": tool_input}
    if agent_id is not None:
        hook_input["agent_id"] = agent_id
    return hook_input


def deny_line(reason: str) -> str:
    return json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                                              "permissionDecisionReason": reason}}) + "\n"


def cite_lines(output: str) -> list[str]:
    reason = json.loads(output)["hookSpecificOutput"]["permissionDecisionReason"]
    return [line for line in reason.splitlines() if line.startswith("- ")]


class FakeClock:
    def __init__(self):
        self.now = 100.0

    def __call__(self) -> float:
        return self.now


class FakeSearch:
    """Answers each query from `outcomes`: a list of hits printed as JSON, a CompletedProcess, or an exception raised;
    a query it has no outcome for prints `[]`. Records every call and moves `clock` on by `seconds_per_call`."""

    def __init__(self, outcomes: dict, clock: FakeClock | None = None, seconds_per_call: float = 0):
        self.outcomes = outcomes
        self.clock = clock
        self.seconds_per_call = seconds_per_call
        self.calls = []

    def __call__(self, research_path: str, query: str, timeout: float):
        self.calls.append((query, timeout))
        if self.clock is not None:
            self.clock.now += self.seconds_per_call
        outcome = self.outcomes.get(query, [])
        if isinstance(outcome, Exception):
            raise outcome
        if isinstance(outcome, subprocess.CompletedProcess):
            return outcome
        return subprocess.CompletedProcess([research_path], 0, json.dumps(outcome), "")


class MainTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.bin = self.root / "bin"
        self.bin.mkdir()
        research = self.bin / "research"
        research.write_text("#!/bin/sh\n")
        research.chmod(0o755)
        self.state_dir = self.root / "state"
        self.env = {"PATH": str(self.bin)}

    def run_hook(self, hook_input: dict, search: FakeSearch, env: dict | None = None,
                 clock: FakeClock | None = None) -> str:
        stdout = io.StringIO()
        code = hook.main(io.StringIO(json.dumps(hook_input)), stdout, self.env if env is None else env,
                         run_search=search, state_dir=self.state_dir, clock=clock or FakeClock(),
                         recall_enabled=True)
        self.assertEqual(code, 0)
        return stdout.getvalue()

    def test_main_prints_nothing(self):
        empty_bin = self.root / "empty-bin"
        empty_bin.mkdir()
        hits = [finding("R1.1")]
        failed = subprocess.CompletedProcess(["research"], 1, json.dumps(hits), "error")
        bad_json = subprocess.CompletedProcess(["research"], 0, "not json", "")
        empty_query = form()
        empty_query["tool_input"]["questions"] = [{"title": "", "summary": "", "choices": []}]
        no_items = form()
        no_items["tool_input"]["memory_reviews"] = []
        not_dicts = form()
        not_dicts["tool_input"]["questions"] = ["q", 5, None]
        not_dicts["tool_input"]["memory_reviews"] = ["q", ["q"]]
        number_title = form()
        number_title["tool_input"]["questions"] = [{"title": 5}]
        rows = [
            ("subagent call", form("q", agent_id="agent-7"), {"q": hits}, None),
            ("no questions", form(), {}, None),
            ("no questions and no memory reviews", no_items, {}, None),
            ("research not on PATH", form("q"), {"q": hits}, {"PATH": str(empty_bin)}),
            ("search exits non-zero", form("q"), {"q": failed}, None),
            ("search prints bad JSON", form("q"), {"q": bad_json}, None),
            ("search times out", form("q"), {"q": subprocess.TimeoutExpired("research", 3)}, None),
            ("only non-current hits", form("q"), {"q": [finding("R1.1", status="stale")]}, None),
            ("hits under MIN_MATCHED", form("q"), {"q": [finding("R1.1", words(hook.MIN_MATCHED - 1))]}, None),
            ("one word matched twice counts once", form("q"),
             {"q": [finding("R1.1", ["word0"] * hook.MIN_MATCHED)]}, None),
            ("a report object", form("q"), {"q": [finding("R1")]}, None),
            ("a question with an empty query", empty_query, {"": hits}, None),
            ("questions and memory reviews that are not objects", not_dicts, {"q": hits}, None),
            ("a question with a non-string title", number_title, {"5": hits, "": hits}, None),
        ]
        for name, hook_input, outcomes, env in rows:
            with self.subTest(name):
                search = FakeSearch(outcomes)
                self.assertEqual(self.run_hook(hook_input, search, env), "")
                if name == "a question with an empty query":
                    self.assertEqual(search.calls, [])

    def test_main_ships_off(self):
        search = FakeSearch({"q": [finding("R1.1")]})
        stdout = io.StringIO()

        code = hook.main(io.StringIO(json.dumps(form("q"))), stdout, self.env, run_search=search,
                         state_dir=self.state_dir)

        self.assertFalse(hook.RECALL_ENABLED)
        self.assertEqual(code, 0)
        self.assertEqual(stdout.getvalue(), "")
        self.assertEqual(search.calls, [])
        self.assertFalse(os.path.exists(self.state_dir))

    def test_main_keeps_hits(self):
        many = [finding(f"R1.{index}") for index in range(1, hook.PER_ITEM + 2)]
        rows = [
            ("exactly MIN_MATCHED distinct words", [finding("R1.1", words(hook.MIN_MATCHED))], False,
             ["- R1.1 cite line"]),
            ("more kept hits than PER_ITEM", many, False,
             [f"- {hit['cite']}" for hit in many[:hook.PER_ITEM]]),
            ("unreadable state file", [finding("R1.1")], True, ["- R1.1 cite line"]),
        ]
        for name, hits, unreadable_state, expected in rows:
            with self.subTest(name):
                session = name.replace(" ", "-")
                if unreadable_state:
                    self.state_dir.mkdir(exist_ok=True)
                    (self.state_dir / f"{session}.json").write_text("{not json")
                output = self.run_hook(form("q", session=session), FakeSearch({"q": hits}))
                self.assertEqual(cite_lines(output), expected)

    def test_main_denies_with_cite_lines(self):
        hook_input = form("Which store?", "Which cap?")
        hook_input["tool_input"]["questions"][1].update(summary="the cap", choices=["ten", "twenty"])
        search = FakeSearch({
            "Which store?": [finding("R1.1")],
            "Which cap? the cap ten twenty": [finding("R2.1"), finding("R2.3", status="stale"), finding("R3.2")],
        })

        output = self.run_hook(hook_input, search)

        self.assertEqual(output, deny_line(
            "auri: research findings bear on this form. Cite them, settling only what the settle test allows "
            "(the manager rules in the auri plugin's "
            "rules/manager-reference/reviewing-forms.md, Researching each item), then send the form again; "
            "it will not stop twice.\n"
            "\n"
            "Question 1: Which store?\n"
            "- R1.1 cite line\n"
            "\n"
            "Question 2: Which cap?\n"
            "- R2.1 cite line\n"
            "- R3.2 cite line"))

    def test_main_denies_on_memory_reviews(self):
        hook_input = form("Which store?")
        hook_input["tool_input"]["memory_reviews"] = [
            {"title": "Keep tabs", "summary": "a habit", "rule": "Use tabs", "evidence": []}]
        search = FakeSearch({
            "Which store?": [finding("R1.1")],
            "Keep tabs a habit Use tabs": [finding("R4.2")],
        })

        output = self.run_hook(hook_input, search)

        self.assertEqual(output, deny_line(
            "auri: research findings bear on this form. Cite them, settling only what the settle test allows "
            "(the manager rules in the auri plugin's "
            "rules/manager-reference/reviewing-forms.md, Researching each item), then send the form again; it will not stop "
            "twice.\n"
            "\n"
            "Question 1: Which store?\n"
            "- R1.1 cite line\n"
            "\n"
            "Memory review 1: Keep tabs\n"
            "- R4.2 cite line"))

    def test_main_denies_once_per_hit_set(self):
        old = finding("R1.1")
        new = finding("R2.1")
        self.assertNotEqual(self.run_hook(form("q", heading="First"), FakeSearch({"q": [old]})), "")

        same_hits = self.run_hook(form("q", heading="Second"), FakeSearch({"q": [old]}))
        one_new_hit = self.run_hook(form("q", heading="Third"), FakeSearch({"q": [old, new]}))

        self.assertEqual(same_hits, "")
        self.assertEqual(cite_lines(one_new_hit), ["- R1.1 cite line", "- R2.1 cite line"])

    def test_main_never_denies_a_heading_twice(self):
        self.assertNotEqual(self.run_hook(form("q", heading="Form"), FakeSearch({"q": [finding("R1.1")]})), "")
        resend = FakeSearch({"q": [finding("R2.1")]})

        self.assertEqual(self.run_hook(form("q", heading="Form"), resend), "")
        self.assertEqual(resend.calls, [])
        for finding_id in ("R3.1", "R4.1"):
            with self.subTest(f"no heading, {finding_id}"):
                output = self.run_hook(form("q", heading=None), FakeSearch({"q": [finding(finding_id)]}))
                self.assertEqual(cite_lines(output), [f"- {finding_id} cite line"])

    def test_main_caps_reason(self):
        def long_hits(prefix: str, cite_length: int) -> list[dict]:
            return [finding(f"{prefix}.{index}", cite=f"{prefix}.{index} " + "x" * cite_length)
                    for index in range(1, hook.PER_ITEM + 1)]

        # One question fits under the cap and two do not.
        question_sized = hook.CONTEXT_CAP // (hook.PER_ITEM + 1)
        many_questions = {f"q{index}": long_hits(f"R{index}", question_sized) for index in range(1, 4)}
        # One cite line fits and two do not.
        one_question = {"q1": long_hits("R1", hook.CONTEXT_CAP // 2)}
        # The first question alone passes the cap and a second one follows.
        first_over_cap = {"q1": long_hits("R1", hook.CONTEXT_CAP // 2), "q2": [finding("R2.1")]}
        both_cut = f"… {hook.PER_ITEM - 1} more findings cut\n… 1 more items cut"
        rows = [
            ("questions pass the cap", many_questions, "… 2 more items cut", "q2"),
            ("first question and later questions pass the cap", first_over_cap, both_cut, "q2"),
            ("one question passes the cap", one_question, f"… {hook.PER_ITEM - 1} more findings cut", "q1"),
        ]
        for name, outcomes, trailer, cut_title in rows:
            with self.subTest(name):
                session = name.replace(" ", "-")
                output = self.run_hook(form(*outcomes, session=session), FakeSearch(outcomes))
                reason = json.loads(output)["hookSpecificOutput"]["permissionDecisionReason"]
                retry = self.run_hook(form(cut_title, heading="Later", session=session),
                                      FakeSearch({cut_title: outcomes[cut_title]}))

                self.assertTrue(reason.endswith(trailer), reason[-200:])
                self.assertLessEqual(len(reason), hook.CONTEXT_CAP)
                self.assertNotEqual(retry, "")

    def test_main_stops_at_budget(self):
        rows = [
            ("budget spent after question 1", hook.TOTAL_BUDGET_SECONDS, [("q1", hook.SEARCH_DEADLINE_SECONDS)]),
            ("one second of budget left", hook.TOTAL_BUDGET_SECONDS - 1,
             [("q1", hook.SEARCH_DEADLINE_SECONDS), ("q2", 1)]),
        ]
        for name, seconds_per_call, expected_calls in rows:
            with self.subTest(name):
                clock = FakeClock()
                search = FakeSearch({}, clock, seconds_per_call)
                self.run_hook(form("q1", "q2", session=name.replace(" ", "-")), search, clock=clock)
                self.assertEqual(search.calls, expected_calls)

    def test_main_without_a_usable_session_id_keeps_no_state_and_never_denies(self):
        for session in ("../escape", None, ""):
            with self.subTest(repr(session)):
                hook_input = form("q")
                if session is None:
                    del hook_input["session_id"]
                else:
                    hook_input["session_id"] = session
                output = self.run_hook(hook_input, FakeSearch({"q": [finding("R1.1")]}))

                self.assertEqual(output, "")
                self.assertEqual([path for path in self.root.rglob("*") if path.suffix == ".json"], [])
                self.assertFalse(os.path.exists(self.state_dir))


if __name__ == "__main__":
    unittest.main()
