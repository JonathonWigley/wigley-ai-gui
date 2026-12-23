"""The ask_round recall hook: denies a form once when its questions or memory reviews match new research findings;
see README.md."""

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
PER_ITEM = 3
SEARCH_LIMIT = 10
# Claude Code's cap on one hook's text.
CONTEXT_CAP = 10_000
# Off and unwired: the gate denied every form in measurement on 27 real forms (see README.md).
RECALL_ENABLED = False
SESSION_ID = re.compile(r"[A-Za-z0-9_-]+")

OPENING = (
    "auri: research findings bear on this form. Cite them, settling only what the settle test allows "
    "(the manager rules in the auri plugin's "
    "rules/manager-reference/reviewing-forms.md, Researching each item), then send the form again; it will not stop "
    "twice."
)
ITEMS_CUT = "… {count} more items cut"
FINDINGS_CUT = "… {count} more findings cut"


def run_research_search(research_path: str, query: str, timeout: float) -> subprocess.CompletedProcess:
    """Runs `research search --json` for `query`; raises subprocess.TimeoutExpired past `timeout` seconds."""
    return subprocess.run([research_path, "search", "--json", "--limit", str(SEARCH_LIMIT), query],
                          capture_output=True, text=True, timeout=timeout)


def main(stdin, stdout, env, run_search=run_research_search, state_dir: Path | None = None,
         clock=time.monotonic, recall_enabled: bool = RECALL_ENABLED) -> int:
    """Prints the deny line for an `ask_round` call whose questions or memory reviews match new current findings, and
    nothing otherwise; always returns 0, an exception reported on stderr only. With `recall_enabled` false it prints
    nothing, reading no state and running no search."""
    if not recall_enabled:
        return 0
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
    items = _form_items(tool_input)
    if not items:
        return None
    research_path = shutil.which("research", path=env.get("PATH"))
    if research_path is None:
        return None
    state_file = _state_file(state_dir, hook_input.get("session_id"))
    if state_file is None:
        return None
    state = _read_state(state_file)
    heading = tool_input.get("heading")
    heading_already_denied = bool(heading) and heading in state["denied"]
    if heading_already_denied:
        return None

    sections = _sections_with_new_hits(items, research_path, run_search, set(state["shown"]), start, clock)
    if not sections:
        return None
    reason, printed_ids = _reason(sections)
    state["shown"].extend(hit_id for hit_id in printed_ids if hit_id not in state["shown"])
    if heading:
        state["denied"].append(heading)
    _write_state(state_file, state)
    return {"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                                   "permissionDecisionReason": reason}}


def _form_items(tool_input: dict) -> list[tuple[str, str, str]]:
    """`(label, title, query)` for each question, then each memory review, in form order; labels number each kind
    from 1."""
    items = []
    for key, label, build_query in (("questions", "Question", _query),
                                    ("memory_reviews", "Memory review", _memory_review_query)):
        entries = tool_input.get(key)
        if not isinstance(entries, list):
            continue
        for number, entry in enumerate(entries, 1):
            if isinstance(entry, dict):
                title = entry.get("title")
                items.append((f"{label} {number}", title if isinstance(title, str) else "", build_query(entry)))
    return items


def _sections_with_new_hits(items: list[tuple[str, str, str]], research_path: str, run_search, shown: set[str],
                            start: float, clock) -> list[tuple[str, str, list[dict]]]:
    """`(label, title, kept hits)` for each question and memory review, in form order, whose kept hits hold one not in
    `shown`; stops searching once TOTAL_BUDGET_SECONDS have passed since `start`."""
    sections = []
    for label, title, query in items:
        if not query:
            continue
        timeout = min(SEARCH_DEADLINE_SECONDS, TOTAL_BUDGET_SECONDS - (clock() - start))
        if timeout <= 0:
            break
        kept = _kept_hits(_search(run_search, research_path, query, timeout))
        if any(hit["id"] not in shown for hit in kept):
            sections.append((label, title, kept))
    return sections


def _query(question: dict) -> str:
    choices = [choice for choice in question.get("choices") or [] if isinstance(choice, str)]
    parts = [question.get("title"), question.get("summary"), *choices]
    return " ".join(part for part in parts if isinstance(part, str) and part).strip()


def _memory_review_query(memory_review: dict) -> str:
    parts = [memory_review.get("title"), memory_review.get("summary"), memory_review.get("rule")]
    return " ".join(part for part in parts if isinstance(part, str) and part).strip()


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
    """The first PER_ITEM current findings, in search order, that matched at least MIN_MATCHED distinct words."""
    kept = []
    for hit in hits:
        is_finding = isinstance(hit, dict) and "." in str(hit.get("id", ""))
        if not is_finding:
            continue
        is_current = hit.get("status") == "current"
        matched_enough = len(set(hit.get("matched") or [])) >= MIN_MATCHED
        if is_current and matched_enough:
            kept.append(hit)
        if len(kept) == PER_ITEM:
            break
    return kept


def _reason(sections: list[tuple[str, str, list[dict]]]) -> tuple[str, list[str]]:
    """The deny reason within CONTEXT_CAP and the finding ids its cite lines print."""
    for kept_count in range(len(sections), 0, -1):
        kept = sections[:kept_count]
        reason = _render(kept, items_cut=len(sections) - kept_count, findings_cut=0)
        if len(reason) <= CONTEXT_CAP:
            return reason, [hit["id"] for _, _, hits in kept for hit in hits]
    label, title, hits = sections[0]
    hit_count = len(hits) - 1
    while hit_count > 0 and _first_item_over_cap(label, title, hits, hit_count, len(sections) - 1):
        hit_count -= 1
    reason = _render([(label, title, hits[:hit_count])], len(sections) - 1, len(hits) - hit_count)
    return reason, [hit["id"] for hit in hits[:hit_count]]


def _first_item_over_cap(label: str, title: str, hits: list[dict], hit_count: int, items_cut: int) -> bool:
    reason = _render([(label, title, hits[:hit_count])], items_cut, len(hits) - hit_count)
    return len(reason) > CONTEXT_CAP


def _render(sections: list[tuple[str, str, list[dict]]], items_cut: int, findings_cut: int) -> str:
    lines = [OPENING]
    for label, title, hits in sections:
        lines += ["", f"{label}: {title}", *(f"- {hit['cite']}" for hit in hits)]
    cut_lines = []
    if findings_cut:
        cut_lines.append(FINDINGS_CUT.format(count=findings_cut))
    if items_cut:
        cut_lines.append(ITEMS_CUT.format(count=items_cut))
    if cut_lines:
        lines += ["", *cut_lines]
    return "\n".join(lines)


def _state_file(state_dir: Path | None, session_id) -> Path | None:
    """`<state_dir>/<session id>.json`, or None for a missing session id or one that is not a plain file name."""
    if not isinstance(session_id, str) or not SESSION_ID.fullmatch(session_id):
        return None
    folder = state_dir if state_dir is not None else Path(tempfile.gettempdir()) / "auri-recall"
    return folder / f"{session_id}.json"


def _read_state(state_file: Path) -> dict:
    """The session's shown finding ids and denied headings; empty when there is no file or it cannot be read."""
    try:
        state = json.loads(state_file.read_text(encoding="utf-8"))
        return {"shown": list(state["shown"]), "denied": list(state["denied"])}
    except (OSError, ValueError, KeyError, TypeError):
        return {"shown": [], "denied": []}


def _write_state(state_file: Path, state: dict) -> None:
    state_file.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=state_file.parent, suffix=".tmp",
                                     delete=False) as temp:
        temp.write(json.dumps(state))
    os.replace(temp.name, state_file)


if __name__ == "__main__":
    sys.exit(main(sys.stdin.buffer, sys.stdout, os.environ))
