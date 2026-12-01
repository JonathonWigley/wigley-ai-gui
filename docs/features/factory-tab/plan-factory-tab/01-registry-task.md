# 01 — Registry `task` field and every factory's `task`

Status: done
Type: Batch
Rung: hard · adds `Factory.task`, which 04 consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/registry.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_registry.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_retro_manifest.py`
- modify `wigley-agents/factories/retro/factory.json`
- modify `wigley-agents/factories/agent-eval-watch/factory.json`
- modify `wigley-agents/factories/agent-learning-watch/factory.json`
- modify `wigley-agents/factories/best-practices-watch/factory.json`
- modify `wigley-agents/factories/context-memory-watch/factory.json`
- modify `wigley-agents/factories/harness-watch/factory.json`
- modify `wigley-agents/factories/planning-execution-watch/factory.json`
- modify `wigley-agents/factories/software-factory-watch/factory.json`

Consumes:  nothing
Produces:
- `OPTIONAL_KEYS = ("prompt", "task", "budgets")` in `registry.py`
- `task: str | None` on the `Factory` dataclass in `registry.py`, placed after `prompt`
- `"task"` in the object `listing(factory)` returns, after `"prompt"`

Decisions:
- `task` is optional (contract E). `manifest_problem` refuses a given `task` that is not a non-empty string with the
  message `task is not a non-empty string`. Put the check right after the `prompt` check, with `_is_text`, the same way.
- `load` sets `task=data.get("task")`. The value is kept as written, with no strip and no `~` expansion: it is a name,
  not a path.
- `listing` writes `"task": factory.task`, so an absent `task` prints `null`.
- Each manifest gets `"task": "<name>"` as its second key, right after `"name"`, on its own line, in the file's
  existing indent. Change no other line.
- The task names are pinned from `~/.config/wigley-ai-gui/scheduled-tasks.json` (each watch's task prompt reads its
  own `prompt.md`; the retro's is `/wigley:retro`). Write them verbatim:

  | Factory | `task` |
  |---|---|
  | `retro` | `Retro weekly` |
  | `agent-eval-watch` | `Agent-eval watch` |
  | `agent-learning-watch` | `Agent learning watch` |
  | `best-practices-watch` | `Agent best-practices watch` |
  | `context-memory-watch` | `Context & memory watch` |
  | `harness-watch` | `Harness & editor feature watch` |
  | `planning-execution-watch` | `Planning & execution watch` |
  | `software-factory-watch` | `Software-factory watch` |

- `Harness & editor feature watch (first run)`, `Factory review` and `Weekly agent-retro review` belong to no factory.
  `factories/review/` has no `factory.json`; do not add one.
- `README.md` beside the scripts and `skills/factory/manifest.md` were written ahead. Do not edit them.

GIVEN a manifest with `"task": "Retro weekly"` WHEN `registry.load` reads it THEN `Factory.task` is `"Retro weekly"`
and `registry.py list` prints `"task":"Retro weekly"`.
GIVEN a manifest with no `task` WHEN `registry.py list` runs THEN its object holds `"task":null`.
GIVEN a manifest with `"task": ""`, `"task": "  "` or `"task": 5` WHEN `registry.load` reads it THEN it raises
`ManifestError` naming the file and `task is not a non-empty string`.

Tests:
- `test_registry.py`: add rows for `"task": ""`, `"task": "  "` and `"task": 5` to
  `test_a_bad_manifest_raises_naming_its_file_and_problem`. That table's rows are `(case, content)` pairs and its loop
  checks only the `<path>: ` prefix, so give the rows an optional third element, the expected message, and assert
  `assertIn(expected, str(error))` when it is given; the three new rows each expect `task is not a non-empty string`. In
  `test_factories_reads_each_folders_manifest_in_name_order`, give `b-watch` `task="Weekly watch"` and assert
  `watch.task == "Weekly watch"` and `retro.task is None`. In `test_list_prints_one_json_object_per_factory`, add
  `"task"` to the expected object, `null` for a manifest without one.
- `test_retro_manifest.py`: in `test_the_retro_manifest_declares_its_kinds_backstop_and_budgets`, assert
  `retro.task == "Retro weekly"`. Add `test_every_factory_names_its_scheduled_task`: `registry.factories(FACTORIES)`
  maps each factory's name to its `task`, equal to the table above. It catches a renamed scheduled task that the app
  can no longer join.

Done when: `(cd wigley-ai-marketplace/plugins/wigley/scripts/factory && python3 -m unittest discover)` passes;
`python3 wigley-ai-marketplace/plugins/wigley/scripts/factory/registry.py list --root wigley-agents/factories`, run
from the `ai` worktree's root, prints 8 objects, each with its `task` from the table. Without `--root` it reads
`~/wigley-agents/factories`, the main clone, which gets the change only at merge.
Commit:    one commit for the group

## Proof

Commit ai 8423c0a02 · proof: diff read: OPTIONAL_KEYS task, Factory.task, listing task, eight factory.json task lines, both tests present; wave 1 py_compile clean · concerns: none
