"""Records the look critic's verdicts and joins them with the user's answers in the saved round files.

`verdict` appends one verdict to the store and prints its attempt number for that worker session and look. `report`
prints each recorded verdict beside the user's answer to the item, then how often the critic and the user agreed. The
store is append-only, and round files are only read. Standard library only.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time

DEFAULT_STORE = "~/.agents/wigley-forms/look-verdicts.jsonl"
DEFAULT_ROUNDS = "~/.agents/wigley-forms/rounds"
SIGN_OFF_PREFIXES = ("sign off", "signed off")
SEND_BACK_PREFIXES = ("send back",)


def record_verdict(store: str, round_id: str, worker: str, worker_row: str, look: str, verdict: str,
                   regions: str) -> int:
    """Appends one verdict line to the store and returns its attempt number: the count of distinct rounds recorded
    for this worker session and look, this one included."""
    line = {"at": time.time(), "round": round_id, "worker": worker, "worker_row": worker_row, "look": look,
            "verdict": verdict, "regions": regions}
    os.makedirs(os.path.dirname(store) or ".", exist_ok=True)
    with open(store, "a", encoding="utf-8") as file:
        file.write(json.dumps(line) + "\n")
    entries, _ = read_store(store)
    return len({entry.get("round") for entry in entries
                if entry.get("worker_row") == worker_row and entry.get("look") == look})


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
    """Classifies the user's answer to the item titled `look` in a saved round: open, reviewer, approved, rejected or
    changes asked."""
    try:
        with open(os.path.join(rounds, f"{round_id}.json"), encoding="utf-8") as file:
            saved = json.load(file)
    except (FileNotFoundError, ValueError):
        return "open"
    body = saved.get("body")
    if saved.get("outcome") != "submitted" or not body:
        return "open"
    questions = (saved.get("args") or {}).get("questions") or []
    position = next((number for number, question in enumerate(questions, start=1)
                     if question.get("title") == look), None)
    answer = next((entry for entry in body.get("answers") or [] if entry.get("index") == position), None)
    if position is None or answer is None or answer.get("not_applicable"):
        return "open"
    if saved.get("answered_by") == "reviewer" or saved.get("auto_answered"):
        return "reviewer"
    choice = answer.get("choice", 0)
    choices = questions[position - 1].get("choices") or []
    chosen_text = choices[choice - 1] if 1 <= choice <= len(choices) else ""
    chosen_text = chosen_text.lower()
    if chosen_text.startswith(SEND_BACK_PREFIXES):
        return "rejected"
    if chosen_text.startswith(SIGN_OFF_PREFIXES):
        return "approved"
    return "changes asked"


def print_report(store: str, rounds: str, stdout) -> None:
    """Prints one line per reported verdict, then the agreement total."""
    entries, skipped = read_store(store)
    counts = {"approved": 0, "rejected": 0, "changes asked": 0, "open": 0, "reviewer": 0}
    agreed = 0
    for entry in last_per_round_and_look(entries):
        answer_class = classify_answer(rounds, entry["round"], entry["look"])
        counts[answer_class] += 1
        critic_passed_and_approved = entry["verdict"] == "pass" and answer_class == "approved"
        critic_failed_and_user_wanted_change = entry["verdict"] == "fail" and answer_class in ("rejected",
                                                                                              "changes asked")
        if critic_passed_and_approved or critic_failed_and_user_wanted_change:
            agreed += 1
        stdout.write(f"{entry['round']} · {entry['worker']} · {entry['look']} · critic {entry['verdict']} · "
                     f"user {answer_class}\n")
    answered = counts["approved"] + counts["rejected"] + counts["changes asked"]
    stdout.write(f"agreed {agreed} of {answered} answered · open {counts['open']} · reviewer {counts['reviewer']} · "
                 f"skipped lines {skipped}\n")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="record.py", description="Records look critic verdicts and reports them "
                                     "against the user's answers.")
    commands = parser.add_subparsers(dest="command", required=True)

    verdict = commands.add_parser("verdict", help="Append one critic verdict and print its attempt number.")
    verdict.add_argument("--store", default=DEFAULT_STORE)
    verdict.add_argument("--round", required=True, help="The form round id the item was sent in.")
    verdict.add_argument("--worker", required=True, help="The worker session's title.")
    verdict.add_argument("--worker-row", required=True, help="The worker session's row id, from the form hand-off's "
                         "(row <id>). Attempts are counted per row id and look.")
    verdict.add_argument("--look", required=True, help="The form item's title.")
    verdict.add_argument("--verdict", required=True, choices=["pass", "fail"])
    verdict.add_argument("--regions", required=True, help="The critic's REGIONS line.")

    report = commands.add_parser("report", help="Print each verdict beside the user's answer, then the agreement.")
    report.add_argument("--store", default=DEFAULT_STORE)
    report.add_argument("--rounds", default=DEFAULT_ROUNDS, help="The saved round files' folder.")
    return parser


def main(argv: list[str], stdout) -> int:
    """Runs one subcommand; argparse exits 2 on bad arguments."""
    args = build_parser().parse_args(argv)
    store = os.path.expanduser(args.store)
    if args.command == "verdict":
        attempt = record_verdict(store, args.round, args.worker, args.worker_row, args.look, args.verdict,
                                 args.regions)
        stdout.write(f'attempt {attempt} of look "{args.look}" from "{args.worker}"\n')
    else:
        print_report(store, os.path.expanduser(args.rounds), stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], sys.stdout))
