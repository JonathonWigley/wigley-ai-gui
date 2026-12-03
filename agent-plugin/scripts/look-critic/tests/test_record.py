"""record.py: report classifies the user's answer in each saved round by the question's look field, and counts how often
the critic and the user agreed."""

import io
import json
import os
import tempfile
import unittest

import record

LOOK = "Overlay look"
CHOICES = ["Looks right", "Needs work", "Other"]


def saved_round(answer=None, outcome="submitted", title=LOOK, sign_off=1, **extra):
    """A saved round file's fields with one question titled `title`, carrying `look: {sign_off}` unless `sign_off` is
    None; `answer` is its body entry, index 2."""
    question = {"title": title, "kind": "design", "choices": CHOICES, "recommend": 1}
    if sign_off is not None:
        question["look"] = {"sign_off": sign_off}
    answers = [] if answer is None else [dict({"index": 2, "choice": 1, "not_applicable": False, "notes": "",
                                               "dont_ask": False, "dont_ask_reason": ""}, **answer)]
    saved = {"args": {"heading": "Look sign-off", "questions": [
                 {"title": "Another question", "kind": "design", "choices": ["Yes", "No"], "recommend": 1},
                 question]},
             "body": {"note": "", "answers": [{"index": 1, "choice": 1, "not_applicable": False, "notes": ""}]
                      + answers,
                      "finding_answers": [], "notice_comments": []},
             "outcome": outcome, "auto_answered": False, "sent_back": []}
    saved.update(extra)
    return saved


def round_with_earlier_question_sharing_the_title():
    """A round whose first, non-look question has the look question's title."""
    saved = saved_round({"choice": 1})
    saved["args"]["questions"][0]["title"] = LOOK
    return saved


def rework_round():
    """A round the manager sent back: answered by the reviewer, with no body."""
    return saved_round(outcome="rework", answered_by="reviewer", body=None)


class RecordTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = os.path.join(folder.name, "forms", "look-verdicts.jsonl")
        self.rounds = os.path.join(folder.name, "rounds")
        os.makedirs(self.rounds)
        os.makedirs(os.path.dirname(self.store))

    def report(self):
        stdout = io.StringIO()
        self.assertEqual(record.main(["report", "--store", self.store, "--rounds", self.rounds], stdout), 0)
        return stdout.getvalue().splitlines()

    def write_line(self, round_id, verdict, worker="Worker A", look=LOOK, **extra):
        line = dict({"at": 1.0, "round": round_id, "worker": worker, "worker_row": "row-a", "look": look,
                     "verdict": verdict, "regions": "4 present, 0 wrong"}, **extra)
        with open(self.store, "a", encoding="utf-8") as file:
            file.write(json.dumps(line) + "\n")

    def write_round(self, round_id, content):
        with open(os.path.join(self.rounds, f"{round_id}.json"), "w", encoding="utf-8") as file:
            file.write(content if isinstance(content, str) else json.dumps(content))

    def test_report_classifies_answers(self):
        rows = [
            ("sign-off choice", saved_round({"choice": 1}), "approved"),
            ("other choice", saved_round({"choice": 2}), "changes asked"),
            ("no choice with notes", saved_round({"choice": 0, "notes": "this is a mess"}), "changes asked"),
            ("no choice and empty notes", saved_round({"choice": 0}), "open"),
            ("auto answered", saved_round({"choice": 1}, auto_answered=True), "reviewer"),
            ("no look field with a reviewer answer", saved_round({"choice": 1}, sign_off=None, answered_by="reviewer"),
             "reviewer"),
            ("no look field with a user answer", saved_round({"choice": 1}, sign_off=None), "open"),
            ("sent back by the manager", rework_round(), "rework"),
            ("second choice signs off", saved_round({"choice": 2}, sign_off=2), "approved"),
            ("first choice when second signs off", saved_round({"choice": 1}, sign_off=2), "changes asked"),
            ("open draft", saved_round({"choice": 2}, outcome="open"), "open"),
            ("cancelled draft", saved_round({"choice": 2}, outcome="cancelled"), "open"),
            ("not applicable", saved_round({"choice": 0, "not_applicable": True}), "open"),
            ("no round file", None, "open"),
            ("broken round file", "{not json", "open"),
            ("earlier non-look question with the look's title", round_with_earlier_question_sharing_the_title(),
             "approved"),
            ("title mismatch", saved_round({"choice": 2}, title="Some other look"), "open"),
        ]
        for name, content, expected in rows:
            with self.subTest(name):
                round_id = name.replace(" ", "-")
                if content is not None:
                    self.write_round(round_id, content)
                self.write_line(round_id, "pass", worker=f"Worker {round_id}")
                self.assertIn(f"{round_id} · Worker {round_id} · {LOOK} · critic pass · user {expected}",
                              self.report())

    def test_report_agreement_total(self):
        rows = [
            ("approved-pass", saved_round({"choice": 1}), "pass"),
            ("approved-fail", saved_round({"choice": 1}), "fail"),
            ("changes-fail", saved_round({"choice": 2}), "fail"),
            ("changes-pass", saved_round({"choice": 2}), "pass"),
            ("notes-fail", saved_round({"choice": 0, "notes": "off"}), "fail"),
            ("notes-pass", saved_round({"choice": 0, "notes": "off"}), "pass"),
            ("reviewer", saved_round({"choice": 1}, auto_answered=True), "pass"),
            ("open", None, "fail"),
            ("rework-fail", rework_round(), "fail"),
        ]
        for round_id, content, verdict in rows:
            if content is not None:
                self.write_round(round_id, content)
            self.write_line(round_id, verdict)
        self.assertEqual(self.report()[-1], "agreed 3 of 6 answered · open 1 · reviewer 1 · rework 1 · skipped lines 0")

    def test_report_last_line_per_round(self):
        self.write_round("r1", saved_round({"choice": 1}))
        self.write_line("r1", "fail", action="send_back")
        self.write_line("r1", "pass", action="pass")
        self.assertEqual(self.report(), [f"r1 · Worker A · {LOOK} · critic pass · user approved",
                                         "agreed 1 of 1 answered · open 0 · reviewer 0 · rework 0 · skipped lines 0"])

    def test_report_skips_bad_lines(self):
        self.write_line("r1", "pass")
        with open(self.store, "a", encoding="utf-8") as file:
            file.write('{"round": "r2", "worker"\n')
        self.write_line("r3", "fail")
        self.assertEqual(self.report()[-1],
                         "agreed 0 of 0 answered · open 2 · reviewer 0 · rework 0 · skipped lines 1")

    def test_report_missing_store(self):
        self.assertEqual(self.report(), ["agreed 0 of 0 answered · open 0 · reviewer 0 · rework 0 · skipped lines 0"])


if __name__ == "__main__":
    unittest.main()
