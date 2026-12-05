# 01 — Decision: until, kind filter, milestone recheck, rebind

Status: not started
Type: Batch
Rung: hard · adds the `until` field, the `--kind` filter and the process brief line that 04 and 05 consume
Wave: 1
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-agents/tools/decision/decision`
- test `wigley-agents/tools/decision/tests/test_decision.py`
- modify `wigley-agents/tools/decision/README.md` (drop each "planned in `manager-handoff`" mark this task builds)
- modify `wigley-agents/tools/store-git/README.md` (§ Callers: the `rebind` row)

Read first: `wigley-agents/tools/decision/README.md` as committed in `1e38e7084` (the docs written
ahead). It states every behaviour below in user terms. Where this task and the README differ, report
the difference as a concern; do not pick one silently.

Consumes: nothing. `store_git.write_and_commit(work_folder, lock_root, paths, message, write, *, tool, file_label, append_only=(), staged_ok=None, staged_deletions=(), commit=True, wait_seconds, git_timeout)` is in the tree (`wigley-agents/tools/store-git/store_git.py`).

Produces (all in `wigley-agents/tools/decision/decision`):
- `decide` flag `--until <text>`; decide event field `"until"` (string, trimmed, or null). Old events without it read null.
- `Record.status` can return `"expired"`.
- `show` flag `--kind {direction,design,process,priority}`, combinable with `--scope`, `--anchor`, `--brief`, `--json`.
- `show --json`: every record carries `"until"`.
- Brief line, `process` record: `<id> [<key>] <decision> — why: <why> — <decider> <date>`; open: `<id> [<key>] OPEN <decision> — why: <why> — open since <date>`. Any record with `until`: the line ends ` (until <until>)`.
- Command `decision rebind <domain> --manager "<title>"`; prints `rebind <domain>: "<old>" → "<new>"`.

Decisions:
- **until parse.** A trimmed `--until` text that matches `^\d{4}-\d{2}-\d{2}$` is a date; its end is `00:00:00Z` of the next UTC day (the record holds through that date). A text that matches `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z$` is a UTC time; its end is that time. A text of either shape that is no real date or time (`2026-13-40`) is an `InputError` (exit 2). Every other text is an event condition: it never ends the record. An empty text, or a text holding a newline, is an `InputError`. The text is stored as given, trimmed; the end is computed on each read, never stored.
- **expired status.** `Record.status` order: `superseded`, `withdrawn`, `expired` (current time ≥ end), then `open` / `active`. `status` needs the current time: pass `now` in (a method or a property fed from the reader), following how `is_due(now)` takes it. `LIVE` stays `("active", "open")`, so every existing `live_records` reader (`show`, `due`, `domains`, `ACTIVE.md`, overlap, `status_refusal`) drops an expired record with no other change. `history` prints ` (expired)`.
- **ACTIVE.md and show block.** A record with `until` gets `Until: <text>` in the bullet that holds `Kind:` (both the open and the decided shape). ACTIVE.md drops an expired record at the next write only.
- **--kind filter** in `run_show`, applied with the `--scope` and `--anchor` filters, before the output shape.
- **Milestone recheck** in `decide_events`: when `args.kind` is `direction` or `priority`, every record of status `active` and kind `process` (not `open`) overlaps, with the reason text `standing instruction`. It joins the reasons `overlap_reasons` gives, so one refusal line per record lists every reason: `D3 [k] overlaps on standing instruction; answer it with --supersedes, --coexists or --flag` (with other reasons, comma-joined, in the existing order and `standing instruction` last). A record named in `--supersedes`, `--coexists` or `--flag` passes, as today.
- **Brief line**: `brief_line` adds ` — why: <one_line(why)>` after the decision for `kind == "process"` only, and ` (until <one_line(until)>)` at the end for any record with `until`. `due` and `history` reuse `brief_line`, so their lines change the same way; that is intended.
- **rebind**: `run_rebind` writes through `store_git.write_and_commit` with `work_folder` and `lock_root` the domains root, `paths` `(<domain>/domain.json, README.md)`, or `(<domain>/domain.json,)` when `<root>/README.md` does not exist. `tool="decision"`, `file_label` `domain.json and README.md` (or `domain.json`), no `append_only`, no `staged_ok`, the same wait and timeout settings as `run_write`. Commit message `decision <domain>: rebind "<new title>"`.
  - `domain.json` is loaded, `manager_session` set, and written back with `json.dump(..., indent=2, ensure_ascii=False)` plus a trailing newline, key order kept.
  - `README.md`: the line of the Domains table whose first cell is `` `<domain>` `` has its second cell replaced by the new title; nothing else in the file changes. No such line: write `domain.json` only, print `decision: README.md has no row for <domain>; rewrote domain.json only` on stderr, exit 0.
  - Refusals (exit 1): the title equals the current `manager_session`; another domain's `manager_session` equals the title. Input errors (exit 2): empty title after trimming, a newline in the title, an unknown domain. The title is stored trimmed. A charter with no `manager_session` prints the old title as `""`.
- `README.md` of decision: drop each "planned in `manager-handoff`, not built yet" mark for what this task builds, and fix any line the built code contradicts. `store-git/README.md` § Callers: add the `rebind` row (work folder the domains root; paths `<domain>/domain.json` and `README.md`; no `append_only`, no `staged_ok`; `DECISION_COMMIT_WAIT`, `DECISION_GIT_TIMEOUT`).

GIVEN a decide with `--until 2026-12-04` WHEN `show` runs at `2026-12-04T23:59:59Z` THEN the record is listed; WHEN it runs at `2026-12-05T00:00:00Z` THEN it is not listed, `history` shows it ` (expired)`, `due` never lists it, and a new decide on its key needs no `--supersedes`.
GIVEN a decide with `--until "the game goes live"` WHEN `show` runs a year later THEN the record is still listed and its brief line ends ` (until the game goes live)`.
GIVEN an active `process` record WHEN a `direction` or `priority` decide on an unrelated key runs THEN it refuses with the `standing instruction` overlap line, exit 1; WHEN the decide names the record in `--coexists` or `--flag` THEN it is written.
GIVEN an active `process` record WHEN a `design` or `process` decide on an unrelated key runs THEN it is written.
GIVEN records of each kind WHEN `show --kind process --brief` runs THEN only the process records print, each line carrying ` — why: <why>`.
GIVEN a domain `harness` with manager session `Work Harness` and a root `README.md` with its Domains row WHEN `rebind harness --manager "Harness"` runs THEN `domain.json` and the row both read `Harness`, one commit holds both files, and `decision domain --session Harness` prints `harness`.

Tests (add to `wigley-agents/tools/decision/tests/test_decision.py`; one test per behaviour, cases as table rows):
- `Reading.test_until_ends_a_record_by_date_or_time` — rows: (`--until 2026-12-04`, now `2026-12-04T23:59:59Z`, listed) · (`2026-12-04`, `2026-12-05T00:00:00Z`, not listed) · (`2026-12-04T23:05:00Z`, `2026-12-04T23:04:59Z`, listed) · (`2026-12-04T23:05Z`, `2026-12-04T23:05:00Z`, not listed) · (`the game goes live`, `2027-12-01T00:00:00Z`, listed). Each case asserts `shown_ids`, and for the expired cases `history` ends ` (expired)`, `due` lists nothing at a time past the review interval, `show --json` holds nothing, and a decide on the same key with no `--supersedes` succeeds.
- `Writing.test_until_input_errors` — rows: empty text · `"a\nb"` · `2026-13-40` · `2026-12-04T25:00Z`; each exits 2 and writes no ledger line.
- `Reading.test_until_shown_in_brief_json_and_active_md` — one design record with `--until "the plan ships"`: brief line ends ` (until the plan ships)`; `show --json` `until` is `"the plan ships"`, and a record without it has `until: null`; the `ACTIVE.md` block's Kind bullet holds `Until: the plan ships`. Add a row to `test_active_md_matches_show` only if its comparison covers the new bullet without change.
- `Reading.test_show_kind_filter` — rows: (`--kind process`, the process id) · (`--kind direction --brief`, the direction id) · (`--kind design --scope s`, the scoped design id plus the unscoped design id) · (`--kind priority --json`, the priority id). A bad kind exits 2 (add the row to `Writing.test_required_flags_and_bad_input`).
- `Reading.test_process_brief_line_carries_why` — exact lines: a decided process record `D1 [one] Decision on one. — why: Because. — agent 2026-12-01`; an open process record `D2 [two] OPEN Decision on two. — why: Because. — open since 2026-12-01`; a design record keeps today's line with no why.
- `Overlap.test_milestone_recheck_answers_standing_instructions` — rows by new kind: `direction` refused · `priority` refused · `design` written · `process` written; for the refused kinds, the refusal line is exactly `D1 [rules.one] overlaps on standing instruction; answer it with --supersedes, --coexists or --flag`, and the same decide with `--coexists D1` succeeds and with `--flag D1` succeeds and makes `D1` due. A withdrawn or expired process record does not overlap (one row each). An open process record does not overlap (one row).
- `Committing.test_rebind_rewrites_charter_and_domains_row` — in `repo_root(with_origin=True)` with a root `README.md` holding a Domains table: exact stdout `rebind harness: "Harness" → "Work Harness"`; `domain.json` `manager_session` is the new title; the README row's second cell is the new title and every other line is unchanged; `git log -1 --format=%s` is `decision harness: rebind "Work Harness"`; origin holds the commit.
- `Writing.test_rebind_refusals` — rows: same title (exit 1) · title held by another domain (exit 1) · empty title (exit 2) · title with a newline (exit 2) · unknown domain (exit 2); each leaves `domain.json` byte-identical.
- `Writing.test_rebind_without_readme_row` — rows: no `README.md` · `README.md` without the domain's row; both exit 0, rewrite `domain.json`, and print the stderr line `decision: README.md has no row for harness; rewrote domain.json only`.

Run: `python3 -m unittest discover -s /Users/jonathonwigley/Documents/.worktrees/ai-manager-handoff/wigley-agents/tools/decision/tests` (the README's Tests line, pointed at the worktree), and `python3 -m unittest discover -s /Users/jonathonwigley/Documents/.worktrees/ai-manager-handoff/wigley-agents/tools/store-git/tests` since `rebind` is a new `store_git` caller.

Done when: both suites pass in the worktree; `decision show --help`, `decision decide --help` and `decision rebind --help` list the new flags; the decision README has no "planned in `manager-handoff`" mark for what this task built.
Commit: one commit for the group, by pathspec, in the ai worktree.

## Proof

