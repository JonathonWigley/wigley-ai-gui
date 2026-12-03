"""The ask_round recall hook: searches the research store once per form question with `research search` and denies the
call once when current findings match that this session has not been shown, listing each question's cite lines, so the
agent settles or cites them before the form opens. It never denies one form heading twice, and keeps the finding ids
shown and the headings denied in a JSON file per session id under the system temp folder. It prints one JSON line or
nothing, and always exits 0; a subagent's call, a form with no questions, a session with no `research` on PATH, a
search that fails or runs late, and any error get nothing. Standard library only.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

SEARCH_DEADLINE_SECONDS = 3
# Spent across all of a form's searches, inside the hook's 10-second timeout.
TOTAL_BUDGET_SECONDS = 7
MIN_MATCHED = 2
PER_QUESTION = 3
SEARCH_LIMIT = 10
# Claude Code's cap on one hook's text.
CONTEXT_CAP = 10_000
SESSION_ID = re.compile(r"[A-Za-z0-9_-]+")

OPENING = (
    "auri: research findings bear on this form. Settle or cite them (managing-workers skill, Research before a "
    "question reaches the user), then send the form again; it will not stop twice."
)
QUESTIONS_CUT = "… {count} more questions cut"
FINDINGS_CUT = "… {count} more findings cut"


def run_research_search(research_path: str, query: str, timeout: float) -> subprocess.CompletedProcess:
    """Runs `research search --json` for `query`; raises subprocess.TimeoutExpired past `timeout` seconds."""
    return subprocess.run([research_path, "search", "--json", "--limit", str(SEARCH_LIMIT), query],
                          capture_output=True, text=True, timeout=timeout)


def main(stdin, stdout, env, run_search=run_research_search, state_dir: Path | None = None,
         clock=time.monotonic) -> int:
    """Prints the deny line for an `ask_round` call whose questions match new current findings, and nothing otherwise;
    always returns 0, an exception reported on stderr only."""
    try:
        output = _hook_output(stdin, env, run_search, state_dir, clock)
    except Exception as error:
        print(f"recall hook: {error!r}", file=sys.stderr)
        return 0
    if output is not None:
        stdout.write(json.dumps(output) + "\n")
    return 0


def _hook_output(stdin, env, run_search, state_dir: Path | None, clock) -> dict | None:
    start = clock()
    hook_input = json.loads(stdin.read())
    if hook_input.get("agent_id"):
        return None
    tool_input = hook_input.get("tool_input") or {}
    questions = tool_input.get("questions")
    if not isinstance(questions, list) or not questions:
        return None
    research_path = shutil.which("research", path=env.get("PATH"))
    if research_path is None:
        return None
    state_file = _state_file(state_dir, hook_input.get("session_id"))
    state = _read_state(state_file)
    heading = tool_input.get("heading")
    if heading and heading in state["denied"]:
        return None

    sections = _sections_with_new_hits(questions, research_path, run_search, set(state["shown"]), start, clock)
    if not sections:
        return None
    reason, printed_ids = _reason(sections)
    state["shown"].extend(hit_id for hit_id in printed_ids if hit_id not in state["shown"])
    if heading:
        state["denied"].append(heading)
    _write_state(state_file, state)
    return {"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                                   "permissionDecisionReason": reason}}


def _sections_with_new_hits(questions: list, research_path: str, run_search, shown: set[str], start: float,
                            clock) -> list[tuple[int, str, list[dict]]]:
    """`(number, title, kept hits)` for each question, in form order, whose kept hits hold one not in `shown`; stops
    searching once TOTAL_BUDGET_SECONDS have passed since `start`."""
    sections = []
    for number, question in enumerate(questions, 1):
        query = _query(question)
        if not query:
            continue
        timeout = min(SEARCH_DEADLINE_SECONDS, TOTAL_BUDGET_SECONDS - (clock() - start))
        if timeout <= 0:
            break
        kept = _kept_hits(_search(run_search, research_path, query, timeout))
        if any(hit["id"] not in shown for hit in kept):
            sections.append((number, question.get("title") or "", kept))
    return sections


def _query(question: dict) -> str:
    choices = [choice for choice in question.get("choices") or [] if isinstance(choice, str)]
    parts = [question.get("title") or "", question.get("summary") or "", *choices]
    return " ".join(part for part in parts if part).strip()


def _search(run_search, research_path: str, query: str, timeout: float) -> list:
    """The hits `research search` prints for `query`; empty when it times out, fails or prints unreadable JSON."""
    try:
        result = run_search(research_path, query, timeout)
    except subprocess.TimeoutExpired:
        return []
    if result.returncode != 0:
        return []
    try:
        hits = json.loads(result.stdout)
    except ValueError:
        return []
    return hits if isinstance(hits, list) else []


def _kept_hits(hits: list) -> list[dict]:
    """The first PER_QUESTION current findings, in search order, that matched at least MIN_MATCHED distinct words."""
    kept = []
    for hit in hits:
        is_finding = isinstance(hit, dict) and "." in str(hit.get("id", ""))
        if not is_finding:
            continue
        is_current = hit.get("status") == "current"
        matched_enough = len(set(hit.get("matched") or [])) >= MIN_MATCHED
        if is_current and matched_enough:
            kept.append(hit)
        if len(kept) == PER_QUESTION:
            break
    return kept


def _reason(sections: list[tuple[int, str, list[dict]]]) -> tuple[str, list[str]]:
    """The deny reason within CONTEXT_CAP and the finding ids its cite lines print: whole questions dropped from the
    end when the reason would pass the cap, then the first question's cite lines when it alone still does."""
    for kept_count in range(len(sections), 0, -1):
        kept = sections[:kept_count]
        reason = _render(kept, questions_cut=len(sections) - kept_count, findings_cut=0)
        if len(reason) <= CONTEXT_CAP:
            return reason, [hit["id"] for _, _, hits in kept for hit in hits]
    number, title, hits = sections[0]
    hit_count = len(hits) - 1
    while hit_count > 0 and len(_render([(number, title, hits[:hit_count])], len(sections) - 1,
                                        len(hits) - hit_count)) > CONTEXT_CAP:
        hit_count -= 1
    reason = _render([(number, title, hits[:hit_count])], len(sections) - 1, len(hits) - hit_count)
    return reason, [hit["id"] for hit in hits[:hit_count]]


def _render(sections: list[tuple[int, str, list[dict]]], questions_cut: int, findings_cut: int) -> str:
    lines = [OPENING]
    for number, title, hits in sections:
        lines += ["", f"Question {number}: {title}", *(f"- {hit['cite']}" for hit in hits)]
    cut_lines = []
    if findings_cut:
        cut_lines.append(FINDINGS_CUT.format(count=findings_cut))
    if questions_cut:
        cut_lines.append(QUESTIONS_CUT.format(count=questions_cut))
    if cut_lines:
        lines += ["", *cut_lines]
    return "\n".join(lines)


def _state_file(state_dir: Path | None, session_id) -> Path | None:
    """`<state_dir>/<session id>.json`, or None for a session id that is not a plain file name."""
    if not isinstance(session_id, str) or not SESSION_ID.fullmatch(session_id):
        return None
    folder = state_dir if state_dir is not None else Path(tempfile.gettempdir()) / "auri-recall"
    return folder / f"{session_id}.json"


def _read_state(state_file: Path | None) -> dict:
    """The session's shown finding ids and denied headings; empty when there is no file or it cannot be read."""
    if state_file is None:
        return {"shown": [], "denied": []}
    try:
        state = json.loads(state_file.read_text(encoding="utf-8"))
        return {"shown": list(state["shown"]), "denied": list(state["denied"])}
    except (OSError, ValueError, KeyError, TypeError):
        return {"shown": [], "denied": []}


def _write_state(state_file: Path | None, state: dict) -> None:
    if state_file is None:
        return
    state_file.parent.mkdir(parents=True, exist_ok=True)
    state_file.write_text(json.dumps(state), encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main(sys.stdin.buffer, sys.stdout, os.environ))
