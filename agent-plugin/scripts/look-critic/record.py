"""Reports the verdicts the app recorded for the look critic against the user's answers in the saved round files.

The app is the store's one writer: it appends a line for each look of a `pass_round` or `send_back_round` call. `report`
prints each recorded verdict beside the user's answer to the item, then how often the critic and the user agreed. Both
the store and the round files are only read. Standard library only.
"""

from __future__ import annotations

import argparse
import json
import os
import sys

DEFAULT_STORE = "~/.agents/wigley-forms/look-verdicts.jsonl"
DEFAULT_ROUNDS = "~/.agents/wigley-forms/rounds"


def read_store(store: str) -> tuple[list[dict], int]:
    """Returns the store's verdict lines in order and the count of lines skipped as not a JSON object."""
    try:
        with open(store, encoding="utf-8") as file:
            lines = file.read().splitlines()
    except FileNotFoundError:
        return [], 0
    entries = []
    skipped = 0
    for line in lines:
        if not line.strip():
            continue
        try:
            entry = json.loads(line)
        except ValueError:
            skipped += 1
            continue
        if isinstance(entry, dict):
            entries.append(entry)
        else:
            skipped += 1
    return entries, skipped


def last_per_round_and_look(entries: list[dict]) -> list[dict]:
    """Keeps only the last entry for each round and look, in the order of those last entries."""
    latest: dict[tuple, dict] = {}
    for entry in entries:
        key = (entry.get("round"), entry.get("look"))
        latest.pop(key, None)
        latest[key] = entry
    return list(latest.values())


def classify_answer(rounds: str, round_id: str, look: str) -> str:
    """Classifies the user's answer to the item titled `look` in a saved round: open, rework, reviewer, approved or
    changes asked."""
    try:
        with open(os.path.join(rounds, f"{round_id}.json"), encoding="utf-8") as file:
            saved = json.load(file)
    except (FileNotFoundError, ValueError):
        return "open"
    if saved.get("outcome") == "rework":
        return "rework"
    body = saved.get("body")
    if saved.get("outcome") != "submitted" or not body:
        return "open"
    questions = (saved.get("args") or {}).get("questions") or []
    titled = [(number, question) for number, question in enumerate(questions, start=1)
              if question.get("title") == look]
    position = next((number for number, question in titled if question.get("look")),
                    next((number for number, _ in titled), None))
    answer = next((entry for entry in body.get("answers") or [] if entry.get("index") == position), None)
    if position is None or answer is None or answer.get("not_applicable"):
        return "open"
    if saved.get("answered_by") == "reviewer" or saved.get("auto_answered"):
        return "reviewer"
    sign_off = (questions[position - 1].get("look") or {}).get("sign_off")
    if sign_off is None:
        return "open"
    choice = answer.get("choice") or 0
    if choice == sign_off:
        return "approved"
    if choice >= 1 or answer.get("notes"):
        return "changes asked"
    return "open"


def print_report(store: str, rounds: str, stdout) -> None:
    """Prints one line per reported verdict, then the agreement total."""
    entries, skipped = read_store(store)
    counts = {"approved": 0, "changes asked": 0, "open": 0, "reviewer": 0, "rework": 0}
    agreed = 0
    for entry in last_per_round_and_look(entries):
        answer_class = classify_answer(rounds, entry["round"], entry["look"])
        counts[answer_class] += 1
        critic_passed_and_approved = entry["verdict"] == "pass" and answer_class == "approved"
        critic_failed_and_user_wanted_change = entry["verdict"] == "fail" and answer_class == "changes asked"
        if critic_passed_and_approved or critic_failed_and_user_wanted_change:
            agreed += 1
        stdout.write(f"{entry['round']} · {entry['worker']} · {entry['look']} · critic {entry['verdict']} · "
                     f"user {answer_class}\n")
    answered = counts["approved"] + counts["changes asked"]
    stdout.write(f"agreed {agreed} of {answered} answered · open {counts['open']} · reviewer {counts['reviewer']} · "
                 f"rework {counts['rework']} · skipped lines {skipped}\n")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="record.py", description="Reports the app-recorded look critic verdicts "
                                     "against the user's answers.")
    commands = parser.add_subparsers(dest="command", required=True)

    report = commands.add_parser("report", help="Print each verdict beside the user's answer, then the agreement.")
    report.add_argument("--store", default=DEFAULT_STORE)
    report.add_argument("--rounds", default=DEFAULT_ROUNDS, help="The saved round files' folder.")
    return parser


def main(argv: list[str], stdout) -> int:
    """Runs the `report` subcommand; argparse exits 2 on bad arguments."""
    args = build_parser().parse_args(argv)
    print_report(os.path.expanduser(args.store), os.path.expanduser(args.rounds), stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], sys.stdout))
