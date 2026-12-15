# 02 — intake: one waits entry per kind

Status: done
Type: Task
Rung: deep · changes a stored data format whose old events must replay identically, and two readers in other tools
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files (ai):    modify `wigley-agents/tools/intake/intake` · test `wigley-agents/tools/intake/tests/test_intake.py` ·
           modify `wigley-agents/tools/handoff/handoff` · test `wigley-agents/tools/handoff/tests/test_handoff.py` ·
           modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/sources.py` · test
           `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_intake.py` · modify the
           `wigley` plugin's `plugin.json` and `.codex-plugin/plugin.json` (`wigley-ai-marketplace/AGENTS.md` § Changing
           a plugin: both manifests, in the last commit of the pushed series that changes the plugin; a patch bump)
Trees:     ai@board-card-link
Consumes:  `--json` outcome and the `unchanged` compare in `update_events` ← 01
Produces:  item `waits` as a list of `{"kind","text"}` in kind order (`answer`, `review`, `input`, `install`, `pick`),
           `[]` for none · `update --waits <kind> [<text>]` sets one kind · `update --clear-waits <kind>` · events
           `waits_set` / `waits_clear` · `show`/`due --json` version 3
Decisions: the contract is README a80e2011b plus its fix-up commit on ai@board-card-link (§ Items `waits`; § Commands
           `update`; refusal bullets; § Output Waits cell, history, version 3; § Ledger file `update` row and the fold
           paragraph) — build exactly that · `--waits none` goes: `none` becomes an unknown kind (refusal) · a new
           `add` (`add`, `capture`, `move`'s copy) writes `waits` as a list, `[]` for none; `add --waits <kind>
           [<text>]` writes a one-entry list · the retro's fold mirrors intake's waits handling in full
Done when: the tests below pass; the intake and handoff suites green (`python3 -m unittest discover -s <tool>/tests`);
           the retro suite green (`cd <worktree>/wigley-ai-marketplace/plugins/wigley/scripts/retro && python3 -m
           unittest discover -s tests -t .`); the marketplace checks `wigley-ai-marketplace/AGENTS.md` names for a plugin
           change pass: the five checks of its § Done (`check_manifests.py`, `check_manifests.py --against origin/main`,
           `check_pointers.py`, `check_roles.py`, `claude plugin validate .`)
Commit:    one commit for the group

## What changes

**Fold.** One normaliser, `waits_list(value)`, used wherever an event's `waits` is read (`added_item`, `apply_change`
for a legacy `update`, the `move` add, `history_value`): a list passes through; a dict with a `kind` key becomes
`[that dict]`; null becomes `[]`. A legacy `update` holding `waits` replaces the whole list (old writes replaced
whatever the card waited on). A new `update` applies `waits_set` (replace that kind's entry or insert it in kind order)
then `waits_clear` (drop that kind). Every clear site that sets `waits = None` today sets `[]`. Replaying any ledger
written before this task must give the same cards with `waits` as a list: a row of the fold test proves it on legacy
events.

**Writes.** `update --waits K [T]` writes `waits_set: {"kind": K, "text": T or null}`; `--clear-waits K` writes
`waits_clear: K`; both in one call for two different kinds (one `update` event holding both fields), refused for the
same kind. `waits_refusals` and `waits_writer_refusals` cover `--clear-waits` the same way (`--actor app` required,
`pick` refused from any actor, kinds `answer`/`review`/`input`/`install`). The parked-waits refusal applies to
`--waits` only.

- **Order against refusals.** 01's `unchanged` compare runs only after every refusal check passed. So: `--clear-waits
  K` on an offered card is `not-yet` (the offered refusal, even though the card holds no `K`); `--waits K T` repeated
  without `--actor app` is `refused`; `--clear-waits K` on a parked card is `unchanged` (parked cards hold no waits).
- **The unchanged compare.** `--waits K T` is unchanged when the card's `K` entry already has text `T`;
  `--clear-waits K` when the card holds no `K` entry.
- **A captured card.** `update_card_refusals` lets a captured card take an update whose changes are only `waits_set`
  and/or `waits_clear` (the app's unrouted mark is set and cleared this way); any other flag with them still needs
  `--route`.
- `relay` writes the new card's `waits` as `[{"kind": "pick", "text": null}]`; `move`'s add copies the list.

**Output.** `JSON_VERSION = 3` (`show` and `due`). Waits cell: the entries in order, joined by ` · `, each `<kind>` or
`<kind>: <text>`. `history_value`: `waits` through the normaliser as the cell or `none`, `waits_set` as one entry's
label, `waits_clear` as its kind.

**handoff** (`waits_suffix`, about line 276): read `waits` as a list (a dict from an older intake still accepted as one
entry); one `waits` word, then the entries joined by `, `, each in today's `<kind>` or `<kind>: <text>` shape:
` — waits answer: which look, review`. handoff reads `show --json` without a version check, so version 3 needs no
change there.

**retro `fold_intake`** (`sources.py`, about line 351): mirror intake's waits handling in full, so its replay of raw
events gives intake's cards: the normaliser on `add`/`move` adds and legacy `update`s; `waits_set`/`waits_clear`
applied and kept out of the `update` event's field copy (no stray keys on the item); `waits` set to `[]` on `close`,
`drop`, `move`, `relay`, `pick`, `park` and an `add`/`update` ending `parked`. No retro check reads `waits` today; the
fold keeps the item true for the next one that does.

**README.** The fix-up commit on ai@board-card-link already aligned the refusal lines (`none`, the captured waits-only
update, the offered `--clear-waits`) and relay's list. Re-read § refusals against the code at the end and fix any
line that still differs.

## Tests

Rewrites of tests 01 or earlier work left on the single shape:

- 01's unchanged rows: `update --waits none on a card with none` becomes `--clear-waits answer` on a card with no
  `answer` (unchanged); the repeat `--waits` row stays.
- `test_event_fields`: the `--waits none` call (about line 643) becomes `--clear-waits`; event field sets become
  `{"title","waits_set","actor"}` / `{"waits_clear","actor"}`; `events[2]["waits_set"]` a dict; the clear event holds
  `waits_clear`; a new `add` writes `waits: []`.
- `test_refusals` rows on `--waits none` (about lines 325–336), and the offered `--waits none` row (about line 1205),
  and line 1168: `none` is now an unknown kind; the offered row becomes `--clear-waits answer` (not-yet).
- `test_capture_is_hidden_until_routed`: the mark is cleared with `--clear-waits input`; add a row where
  `--clear-waits input` with `--owner x` on a captured card is refused.

Rule rows:

- `test_title_and_waits_round_trip`: set review; set answer (held before review: kind order, not append); replace
  answer's text; one call with `--waits input x --clear-waits answer` (one event, both applied); clear answer (review
  stays); clear an absent kind (unchanged, no commit); clear on a parked card (unchanged); close clears all; park clears
  all.
- `test_refusals`: rows for `--clear-waits` without `--actor app`, `--clear-waits pick`, `--clear-waits later`,
  `--waits none` (unknown kind), the same kind on both flags, a repeat `--waits K T` without `--actor app` (refused).
- new `test_legacy_waits_events_fold_as_a_whole_list`: `write_ledger` with an `add` holding a `{"kind":"answer"}` dict,
  an `add` with `waits: null` (`[]`), new-form `waits_set` updates giving two entries then a legacy `update` holding a
  review dict (list becomes `[review]`), a legacy `update` with `waits: null` (`[]`), a `move`'s add holding a dict;
  assert `show --json` items' `waits`.
- the show-JSON, `due --json` and history tests: version 3, list values, a two-entry Waits cell `answer: x · review`,
  `waits_set=review: plan ready`, `waits_clear=answer`, the legacy history rows (about lines 902–918) unchanged.
- `test_waits_belongs_to_the_app` and the offered/relay rows: `pick` entry as a list.
- handoff: a row with two entries asserting the full line `… — waits answer: which look, review`.
- retro (`test_manager_checks_intake.py`): its relay fixture (about line 485) as a list; a fixture with `waits_set`,
  `waits_clear`, then a close, and one with a park after a set, folding to the lists intake gives.

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `wigley-agents/tools/intake/intake` exists | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` at 528fff9e1 |
| `wigley-agents/tools/intake/tests/test_intake.py` exists | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` at 528fff9e1 |
| `wigley-agents/tools/handoff/handoff` and its `tests/test_handoff.py` exist | ai@board-card-link | tree | holds | `wigley-agents/tools/handoff/handoff`, `wigley-agents/tools/handoff/tests/test_handoff.py` |
| retro `manager_checks/sources.py` and `tests/test_manager_checks_intake.py` exist | ai@board-card-link | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/sources.py`, `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_intake.py` |
| the `wigley` plugin has `plugin.json` and `.codex-plugin/plugin.json` | ai@board-card-link | tree | holds | `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json` and `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json`, both 3.38.0 |
| `wigley-ai-marketplace/AGENTS.md` § Changing a plugin: bump both manifests, in the last commit of the pushed series that changes the plugin | ai@board-card-link | tree | holds | `wigley-ai-marketplace/AGENTS.md` 87–89 (the patch level is the task's own call) |
| the marketplace checks AGENTS.md names for a plugin change are `check_manifests.py`, `check_pointers.py`, `check_roles.py` | ai@board-card-link | tree | holds | Fixed in the task after the re-check, which found it false: `wigley-ai-marketplace/AGENTS.md` 97–108: § Done names five checks on every change: both `check_manifests.py` lines (plain and `--against origin/main`), `check_pointers.py`, `check_roles.py` and `claude plugin validate .`; the task's Done when omits `--against origin/main` and `claude plugin validate .` |
| the three check scripts exist | ai@board-card-link | tree | holds | `wigley-ai-marketplace/scripts/check_manifests.py`, `wigley-ai-marketplace/scripts/check_pointers.py`, `wigley-ai-marketplace/scripts/check_roles.py` |
| retro suite command `cd …/scripts/retro && python3 -m unittest discover -s tests -t .` | ai@board-card-link | tree | holds | `wigley-ai-marketplace/AGENTS.md` 108 |
| intake and handoff each have a `tests/` folder for `unittest discover -s <tool>/tests` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py`, `wigley-agents/tools/handoff/tests/test_handoff.py` |
| Consumes: `--json` outcome and the `unchanged` compare in `update_events` ← 01 | plan | sibling | holds | `01-intake-write-outcomes.md` Produces (`--json` on `update`, `unchanged` for a repeat `update`) and What changes › Unchanged writes (`update_events`, after every refusal check) |
| 01's `unchanged` compare runs only after every refusal passed | plan | sibling | holds | `01-intake-write-outcomes.md` Unchanged writes: "`NoChange` is raised only when no refusal fires" |
| 01's unchanged rows include `update --waits none on a card with none` and a repeat `--waits` row | plan | sibling | holds | `01-intake-write-outcomes.md` Tests, `test_unchanged_writes_print_and_commit_nothing` rows |
| the contract is README a80e2011b plus its fix-up commit on ai@board-card-link | ai@board-card-link | tree | holds | `git log`: a80e2011b "Docs ahead…", 528fff9e1 "intake README: align refusal lines with the per-kind waits contract" |
| README § Items `waits`: a list of `{"kind","text"}` in kind order answer, review, input, install, pick, `[]` for none | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 79 |
| README § Commands `update`: `--waits <kind> [<text>]` and `--clear-waits <kind>`, kinds answer/review/input/install | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 135 |
| README refusals: `--clear-waits` without `--actor app`, `pick` from any actor, the same kind on both flags | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 180–182 |
| README: a captured card takes a waits-only update (`--waits`/`--clear-waits`) without `--route` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 183–184 |
| README: an offered card refuses `update --clear-waits` with the offered line (so `not-yet`) | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 190–191, 285 |
| README: `none` is an unknown kind (`--waits none` goes) | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 204–205: kinds other than answer, review, input, install are refused |
| README: the parked refusal applies to a `--waits` kind only | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 206–207, 285 |
| README: `unchanged` for a same-text `--waits` and a `--clear-waits` of a kind the card lacks | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 284 |
| README: relay writes `waits` `[{"kind": "pick", "text": null}]` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 253–254 |
| README § Output: Waits cell joined by ` · `, `<kind>` or `<kind>: <text>`; history `waits` as cell or `none`, `waits_set` as one entry, `waits_clear` as its kind | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 311, 313 |
| README: `show` and `due --json` print version 3 | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 325, 335, 346–347 |
| README § Ledger file `update` row: `waits_set` / `waits_clear` fields, both in one event | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 363 |
| README fold paragraph: legacy `waits` value read as the whole list (`add`, move/relay add, `update`); new `add` writes a list; clears on close/drop/move/relay/pick/park/parked | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 373–386 |
| intake's `waits` is single-valued today, read in `added_item`, `apply_change` (`update`), the `move` add and `history_value` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 330, 341, 796 (`MOVED_FIELDS` 57–59 holds `waits`), 644–646 |
| the clear sites set `waits = None` today | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 315, 343, 345, 347, 356, 358 |
| `waits_refusals` and `waits_writer_refusals` exist, with the actor rule and the `pick` refusal | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 474–497 |
| `parked_waits_refusals` exists | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 459–463 |
| `update_card_refusals` exempts a waits-only update of a captured card | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 442–448 (`is_waits_only`) |
| a parked card is updatable (so `--clear-waits` on it reaches the compare) | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 46 (`NOT_CLOSED` holds `parked`), 895 |
| relay writes the new card's `waits` as a single `pick` dict today | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 821 |
| `JSON_VERSION` is 2 and used by `show` and `due` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 77, 1289, 1345 |
| handoff `waits_suffix` about line 276, in `<kind>` / `<kind>: <text>` shape | ai@board-card-link | tree | holds | `wigley-agents/tools/handoff/handoff` 276–282 |
| handoff reads `show --json` without a version check | ai@board-card-link | tree | holds | `wigley-agents/tools/handoff/handoff` 247–255: reads `["items"]` only |
| retro `fold_intake` about line 351; `update` copies every event key but `event`/`at`/`id` | ai@board-card-link | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/sources.py` 351–390, 367 |
| no retro check reads `waits` today | ai@board-card-link | tree | holds | `git grep waits` over `wigley-ai-marketplace/plugins/wigley/scripts/retro/`: `sources.py` has none; `manager_checks/outcomes.py` 422–428 is a local stall-seconds dict, not the item field |
| `test_event_fields`: `--waits none` call about line 643, field-set assertions on `waits` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 639–699 (643; 683–684) |
| `test_refusals` `--waits none` rows about lines 325–336 | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 279, 324–336 |
| offered `--waits none` row about line 1205, and line 1168 | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 1205–1207, 1168 |
| `test_capture_is_hidden_until_routed`'s mark is an `input` kind | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 1149, 1167 |
| `test_title_and_waits_round_trip`, `test_waits_belongs_to_the_app` exist | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 416, 1190 |
| `write_ledger` helper exists | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 156 |
| show-JSON, `due --json` and history tests exist; legacy history rows about 902–918 | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 751, 874, 897, 902–918 |
| retro relay fixture about line 485 holds a single `pick` dict | ai@board-card-link | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_intake.py` 485 |
| per-kind waits (a list, each part sets and clears its own kind) was decided in a form | plan | sibling | holds | round `1797349114-aca3f4ff` question 1, choice 1 (recommended), answered by the user, no notes |

## Proof

Commit ai d6c04a64e · proof: Diff read: waits list in kind order, --waits sets one kind, --clear-waits, waits_set/waits_clear event fields, show/due --json version 3 present; handoff and retro folds match; every changed Python file parses; tests and marketplace checks run at the test gate · concerns: handoff full_domain fixture lacked --actor app (likely failing before); retro copies intake's waits fold (two homes); an unknown kind in a hand-edited ledger raises ValueError in WAITS_ORDER.index
