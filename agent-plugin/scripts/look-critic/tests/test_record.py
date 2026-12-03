"""record.py: verdicts are counted per worker session and look, and report classifies the user's answer in each saved
round."""

import contextlib
import io
import json
import os
import tempfile
import unittest

import record

LOOK = "Overlay look"
CHOICES = ["Signed off: the look stands as rendered.", "Send back: render again", "Make the bar narrower.",
           "Sign off: the look stands."]


def saved_round(answer=None, outcome="submitted", title=LOOK, **extra):
    """A saved round file's fields with one question titled `title`; `answer` is its body entry, index 1."""
    answers = [] if answer is None else [dict({"index": 1, "choice": 1, "not_applicable": False, "notes": "",
                                               "dont_ask": False, "dont_ask_reason": ""}, **answer)]
    saved = {"args": {"heading": "Look sign-off", "questions": [
                 {"title": "Another question", "kind": "design", "choices": ["Yes", "No"], "recommend": 1},
                 {"title": title, "kind": "design", "choices": CHOICES, "recommend": 1}]},
             "body": {"note": "", "answers": [{"index": 1, "choice": 1, "not_applicable": False, "notes": ""}]
                      + [dict(entry, index=2) for entry in answers],
                      "finding_answers": [], "notice_comments": []},
             "outcome": outcome, "auto_answered": False, "sent_back": []}
    saved.update(extra)
    return saved


class RecordTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = os.path.join(folder.name, "forms", "look-verdicts.jsonl")
        self.rounds = os.path.join(folder.name, "rounds")
        os.makedirs(self.rounds)

    def run_record(self, *argv):
        stdout = io.StringIO()
        self.assertEqual(record.main(list(argv), stdout), 0)
        return stdout.getvalue()

    def verdict(self, round_id, verdict, worker="Worker A", look=LOOK, worker_row="row-a"):
        return self.run_record("verdict", "--store", self.store, "--round", round_id, "--worker", worker,
                               "--worker-row", worker_row, "--look", look, "--verdict", verdict,
                               "--regions", "4 present, 0 wrong")

    def report(self):
        return self.run_record("report", "--store", self.store, "--rounds", self.rounds).splitlines()

    def write_round(self, round_id, content):
        with open(os.path.join(self.rounds, f"{round_id}.json"), "w", encoding="utf-8") as file:
            file.write(content if isinstance(content, str) else json.dumps(content))

    def test_verdict_counts_attempts(self):
        # Each row records its earlier verdicts as (round, worker row, look), then one more, and expects its attempt.
        rows = [
            ("first verdict", [], ("r1", "row-a", "X"), 1),
            ("three distinct rounds", [("r1", "row-a", "X"), ("r2", "row-a", "X")], ("r3", "row-a", "X"), 3),
            ("same round twice", [("r1", "row-a", "X"), ("r2", "row-a", "X")], ("r2", "row-a", "X"), 2),
            ("reused title in another session", [("r1", "row-a", "X"), ("r2", "row-a", "X")], ("r3", "row-b", "X"),
             1),
            ("other look", [("r1", "row-a", "X")], ("r2", "row-a", "Y"), 1),
        ]
        for name, earlier, (round_id, worker_row, look), expected in rows:
            with self.subTest(name):
                if os.path.exists(self.store):
                    os.remove(self.store)
                for earlier_round, earlier_row, earlier_look in earlier:
                    self.verdict(earlier_round, "fail", look=earlier_look, worker_row=earlier_row)
                output = self.verdict(round_id, "fail", look=look, worker_row=worker_row)
                self.assertEqual(output, f'attempt {expected} of look "{look}" from "Worker A"\n')
                with open(self.store, encoding="utf-8") as file:
                    self.assertEqual(len(file.read().splitlines()), len(earlier) + 1)

    def test_report_classifies_answers(self):
        rows = [
            ("sign-off choice", saved_round({"choice": 1}), "approved"),
            ("sign off choice", saved_round({"choice": 4}), "approved"),
            ("send-back choice", saved_round({"choice": 2}), "rejected"),
            ("other choice", saved_round({"choice": 3}), "changes asked"),
            ("no choice with notes", saved_round({"choice": 0, "notes": "this is a mess"}), "changes asked"),
            ("sent back", saved_round({"choice": 1}, sent_back=[{"index": 2}]), "approved"),
            ("reviewer answer", saved_round({"choice": 1}, answered_by="reviewer", sent_back=[{"index": 2}]),
             "reviewer"),
            ("auto answered", saved_round({"choice": 1}, auto_answered=True), "reviewer"),
            ("open draft", saved_round({"choice": 3}, outcome="open"), "open"),
            ("cancelled draft", saved_round({"choice": 3}, outcome="cancelled"), "open"),
            ("not applicable", saved_round({"choice": 0, "not_applicable": True}), "open"),
            ("no round file", None, "open"),
            ("broken round file", "{not json", "open"),
            ("title mismatch", saved_round({"choice": 3}, title="Some other look"), "open"),
        ]
        for name, content, expected in rows:
            with self.subTest(name):
                round_id = name.replace(" ", "-")
                if content is not None:
                    self.write_round(round_id, content)
                self.verdict(round_id, "pass", worker=f"Worker {round_id}")
                self.assertIn(f"{round_id} · Worker {round_id} · {LOOK} · critic pass · user {expected}",
                              self.report())

    def test_report_agreement_total(self):
        verdicts = [
            ("approved-pass", {"choice": 1}, "pass"),
            ("approved-fail", {"choice": 1}, "fail"),
            ("rejected-fail", {"choice": 2}, "fail"),
            ("rejected-pass", {"choice": 2}, "pass"),
            ("changes-fail", {"choice": 3}, "fail"),
            ("changes-pass", {"choice": 3}, "pass"),
        ]
        for round_id, answer, verdict in verdicts:
            self.write_round(round_id, saved_round(answer))
            self.verdict(round_id, verdict)
        self.write_round("reviewer", saved_round({"choice": 1}, auto_answered=True))
        self.verdict("open", "fail")
        self.verdict("reviewer", "pass")
        self.assertEqual(self.report()[-1], "agreed 3 of 6 answered · open 1 · reviewer 1 · skipped lines 0")

    def test_report_last_line_per_round(self):
        self.write_round("r1", saved_round({"choice": 1}))
        self.verdict("r1", "fail")
        self.verdict("r1", "pass")
        self.assertEqual(self.report(), [f"r1 · Worker A · {LOOK} · critic pass · user approved",
                                         "agreed 1 of 1 answered · open 0 · reviewer 0 · skipped lines 0"])

    def test_report_skips_bad_lines(self):
        self.verdict("r1", "pass")
        with open(self.store, "a", encoding="utf-8") as file:
            file.write('{"round": "r2", "worker"\n')
        self.verdict("r3", "fail")
        self.assertEqual(self.report()[-1], "agreed 0 of 0 answered · open 2 · reviewer 0 · skipped lines 1")

    def test_report_missing_store(self):
        self.assertEqual(self.report(), ["agreed 0 of 0 answered · open 0 · reviewer 0 · skipped lines 0"])

    def test_verdict_rejects_other_values(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as raised:
            self.verdict("r1", "maybe")
        self.assertEqual(raised.exception.code, 2)
        self.assertFalse(os.path.exists(self.store))


if __name__ == "__main__":
    unittest.main()
