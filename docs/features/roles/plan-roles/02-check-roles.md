# 02 — Role check script

Status: done
Type: Task
Rung: standard · a check script in the `check_pointers.py` pattern, every rule pinned below
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- create `wigley-ai-marketplace/scripts/check_roles.py`
- test `wigley-ai-marketplace/scripts/tests/test_check_roles.py`
- modify `wigley-ai-marketplace/AGENTS.md`
Consumes:  the role folder shape in `docs/features/roles/design.md` § What a role is (app repo, docs written ahead)
Produces:
- `wigley-ai-marketplace/scripts/check_roles.py`
  - flags: `--roles-root` (default `<the repo root holding the script>/wigley-agents/roles`, so a run in a worktree
    checks that worktree's roles) and `--config-dir` (default `~/.claude`)
  - exit 0 when clean; otherwise one line per problem and exit 1
Decisions:
- **Pattern.** Follow `scripts/check_pointers.py`: argparse, a pure `problems(...) -> list[str]` over loaded inputs,
  and `main()` that prints and exits.
- **Known plugin ids.**
  - From `<config-dir>/plugins/known_marketplaces.json`: for each marketplace `<m>`, read
    `<installLocation>/.claude-plugin/marketplace.json` and add `<plugin name>@<m>` for each entry.
  - From each folder under `<config-dir>/plugins/synced/*/`: add `<name>@synced`, where `<name>` is the folder name
    up to any `~` (`pf-data~g2` → `pf-data@synced`). Files beside the folders (`pf-data~g2.meta.json`,
    `manifest.json`, `.marketplaces.json`) are skipped.
  - A marketplace whose file cannot be read, and a missing or unreadable `known_marketplaces.json`, is a problem line
    naming it, not a crash.
- **Known loose skills.** The folder names under `<config-dir>/skills/` that hold a `SKILL.md`, symlinks followed.
- **Rules.** A missing `--roles-root` is clean, with no output, since a machine may have no roles. Each subfolder of
  `--roles-root` is a role. A role folder that has neither `rules.md` nor
  `claude.settings.json` is a problem. For each `claude.settings.json`:
  - it must parse as a JSON object (not JSON, or JSON of another type, is a problem line)
  - every top-level key must be one of `enableArtifact`, `deniedMcpServers`, `skillOverrides`, `enabledPlugins`: the
    keys plan.md P3 verified live
  - `enableArtifact` must be a boolean
  - `enabledPlugins` must be an object whose keys are known plugin ids and whose values are booleans
  - `skillOverrides` must be an object whose keys are known loose skills and whose values are `"off"` (the one
    value P3 verified)
  - `deniedMcpServers` must be a list, each entry an object with one string key `serverName`
  - a plugin id that every role sets `false` in `enabledPlugins` is a problem: "plugin <id> is off in every role".
    Every role counts, one with no settings file included, so with `worker` and `manager` it fires only when both
    turn the plugin off; with a single role, that role alone fires it
- **Problem lines** name the role folder, the key and the bad value, so the author can fix it from the line alone.
- **`AGENTS.md`.**
  - The layout block gets the line
    `scripts/check_roles.py               fails on a role in ~/wigley-agents/roles whose Claude settings use an unknown key, plugin or loose skill, or turn a plugin off in every role`.
  - The `scripts/tests/` layout line names `check_roles.py` among the scripts its tests cover.
  - § Done gets `python3 scripts/check_roles.py` after `python3 scripts/check_pointers.py`, and § Done's sentence
    naming the four checks that run on every change is rewritten to name all five, `check_roles.py` among them.
- **No version bump**: `scripts/` is outside every plugin.
GIVEN a role whose settings hold key `foo` WHEN the check runs THEN it prints a line naming the role and `foo`, and exits 1
GIVEN `enabledPlugins: {"nope@wigley-ai-marketplace": false}` WHEN the check runs THEN it names `nope@wigley-ai-marketplace` as unknown
GIVEN two roles that both set `wigley@wigley-ai-marketplace: false` WHEN the check runs THEN it reports the plugin is off in every role
GIVEN `pf-data~g2` under `plugins/synced/x/` WHEN a role sets `pf-data@synced: false` THEN no problem is reported
GIVEN a role with `skillOverrides: {"ghost": "off"}` and no `skills/ghost/SKILL.md` WHEN the check runs THEN it names `ghost`
Tests: `test_check_roles.py`, one table-driven test over a temp config dir and a temp roles root that the test
builds. Its rows: the five cases above, a clean pair of roles (exit 0), a `deniedMcpServers` entry `"x"` (not an
object), an empty role folder, an unreadable marketplace file, a missing `known_marketplaces.json`, a missing
`--roles-root` (exit 0, no output), a settings file that is not JSON and one that is a JSON list, `enabledPlugins`
value `"no"`, `skillOverrides` value `"on"`, a loose skill reached through a symlinked folder (known), a file beside
the synced folders (skipped), and a single role turning a plugin off.
Done when: `(cd wigley-ai-marketplace/scripts && python3 -m unittest discover -s tests)` and
`python3 wigley-ai-marketplace/scripts/check_pointers.py` pass. `check_roles.py` against the real roles runs in 09
once 03's files exist.
Commit: one commit for the group in the `ai` repo.

## Proof

Commit a7fce7dd1 · proof: diff read against every Decision and test row; py_compile clean; check_pointers' one failure is a pre-existing ~/wigley-agents/learning/candidates line outside this change; unit tests wait for the test gate · concerns: nothing run by the worker; the synced file-beside-folders row also fires the single-role off line, unasserted
