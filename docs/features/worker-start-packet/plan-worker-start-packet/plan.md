# Worker start packet — plan

Feature: worker start packet · Implements: none · Ticket: none · Card: software-factory-work/I8
Target: wigley-ai-gui `main`, ai `main` · Written: 2026-12-20

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A manager's worker starts with everything it today spends its first turns fetching, so its first call is its size
skill. The app pins into the worker's note its card titles and the decisions in force for its cards' domains; the
common worker brief merges into the managers domain's worker rules, which the app already pins; a manager names the
worker's side-bar title on `start_session`; and each role declares the `auri` tools its sessions load up front, so no
session of that role spends a ToolSearch turn on them.

The workflow value audit priced worker start at $344 a week, with $196 of it on the calls this plan removes
(deferred-tool loading $95, the title call $52, `decision show` $21, the brief read untagged); its estimate is $100 to
$150 a week saved (`~/wigley-agents/metrics/2026-12-20-workflow-value-audit/report.md` § Ranking and redesigns, item
2). Turn count drives cost far more than output size (R106), so each removed turn saves a full-context call.

## Architecture

Systems touched:

- **chat** (`src/plugins/chat/`): the roles reader gains `role.json`; `start_session` and `LaunchRequest` gain
  `title`; the global name-yourself instruction skips a row titled at launch.
- **sessions** (`src/plugins/sessions/`): the MCP server's `tools/list` marks the session's role's preloaded tools
  through the session's harness.
- **claude-code harness** (`src/plugins/claude-code/`): supplies Claude Code's always-load tool mark. No other
  module names it (app `AGENTS.md` § Intent, Any agent harness).
- **managers** (`src/plugins/managers/`): the worker note gains a cards line and a decisions block, read per worker
  row from its linked cards.
- **agent docs**: the app's `agent-plugin/rules/` and `manager-handoff` skill; in `ai`, `wigley-agents/roles/`, the
  managers domain folder, `domains/README.md`, the `handoff` tool, and the marketplace's `check_roles.py`.

## Preconditions

Each was run at plan time; `wigley:make` re-runs each before the first subagent starts.

- App tip: `git -C ~/Documents/wigley-ai-gui rev-parse --short origin/main` → `266efb5e3`.
- ai tip: `git -C ~/Documents/ai rev-parse --short origin/main` → `787884dfa`.
- Claude Code honours the per-tool mark: `claude --version` → `2.1.327`; `command grep -a -c 'anthropic/alwaysLoad'
  ~/.local/share/claude/versions/2.1.327` prints a count above 0, and the binary's help text reads "anthropic/alwaysLoad
  set to false. Equivalent to setting defer_loading: false". The docs (code.claude.com MCP page, "Exempt a server
  from deferral") say `_meta: {"anthropic/alwaysLoad": true}` on a `tools/list` entry loads that tool up front.
- No `auri` tool carries `_meta` today: `grep -rn "_meta\|annotations" src/plugins/sessions/main/mcp/mcp-server.ts
  src/plugins/sessions/contract.ts` shows `_meta` only on tool calls.
- The app never reads the worker brief: `grep -rn "worker-brief" src` prints nothing.
- The managers domain's pinned worker rules are the file: `diff <(decision worker-rules managers --show)
  ~/wigley-agents/domains/managers/worker-rules.md` prints nothing.
- A card's ledger name is its domain: `decision show software-factory-work --brief --qualified | head -1` prints a
  record (measured at plan time, re-verify).
- Live references to `worker-brief.md` outside history files (measured at plan time, re-verify):
  `grep -rln "worker-brief" ~/Documents/ai/wigley-agents/tools ~/Documents/ai/wigley-agents/domains
  agent-plugin` → `tools/handoff/handoff`, `tools/handoff/README.md`, `tools/handoff/tests/test_handoff.py`,
  `domains/README.md`, `domains/managers/README.md`, `agent-plugin/rules/manager.md`,
  `agent-plugin/skills/manager-handoff/SKILL.md`. Brief files: `find ~/Documents/ai/wigley-agents/domains -name
  worker-brief.md` → `domains/managers/worker-brief.md`, `domains/hermes/worker-brief.md`. Fixtures under `doc-trials/`, `learning/` entries and
  `docs/features/followups.md` are history and stay.

## Docs written ahead

None. Every doc this plan changes drives live agent behaviour (the manager rules, the pinned worker rules, the roles
folder) and would mislead running managers before the app ships, so each is a task here, committed with the code it
describes. The merge of the common brief into the managers domain's worker rules rewords a rule, so it reaches the
user on a change card before it is committed (managers/D98; task 06).

## Mandatory Reads

- `~/Documents/wigley-ai-gui/AGENTS.md`, whole, and `~/Documents/wigley-ai-gui/.agents/skills/drive/SKILL.md` for
  the final verification
- `~/Documents/wigley-ai-gui/docs/features/managers/design.md` § Roles and links, § Card links and moves, § Worker
  rules and messages
- `~/Documents/wigley-ai-gui/docs/features/roles/design.md` § What a role is, § How a role reaches a session
- `~/wigley-agents/WigleyRepos.md` § Commit and push
- `~/Documents/ai/wigley-ai-marketplace/AGENTS.md` (task 02 changes `scripts/check_roles.py`)
- `~/wigley-agents/roles/README.md`
- `~/wigley-agents/domains/README.md`

## Design Overview

After-state of a manager's worker start:

```
manager: start_session(prompt, cards, title, model, effort)
   │
   ├─ chat: validates title (the title tool's rule) ─→ row titled at launch (source agent)
   │        name-yourself instruction skipped for that row
   │
   ├─ managers: worker note, at every process start
   │     head line · worker-of-manager.md · research index · Rules from <node>
   │     + Your cards: <ledger>/I<n> — <card title>          ← managers' ledger snapshot
   │     + Decisions in force (<domain>): one block per card domain,
   │       each record once across blocks                    ← decision show <domain> --brief --qualified
   │
   ├─ claude-code: spawn with --append-system-prompt <note>
   │
   └─ sessions MCP: tools/list for this session
         role.json preloadTools of the session's role
         → harness.preloadMeta() on each listed tool  (claude: {"anthropic/alwaysLoad": true})

worker first call: its size skill
```

Decisions (form 1, 2026-12-20; items 1, 2 and 4 settled by the reviewing manager on the user's intent, item 3 the
user's):

- **The common brief has one home**: `worker-brief.md` merges into `~/wigley-agents/domains/managers/worker-rules.md`
  and is deleted. The app already pins that file as `Rules from managers:`, so no new reader. (form 1, item 1)
- **Decisions come from the cards' domains**: one `Decisions in force (<domain>):` block per distinct ledger among the
  worker's cards, each record once across blocks, so a record two domains inherit from `managers` prints once.
  (form 1, item 2)
- **The manager titles the worker**: `start_session` takes `title`; with none, the worker names itself as today.
  (form 1, item 3)
- **Each role declares its preloaded tools** in the roles folder. (form 1, item 4)

Settled without asking (internal seams inside the app, following its patterns):

- The packet joins the existing worker note (system prompt), so it survives clears and compaction and reaches a
  running worker through the existing `link-changed` re-send, as the research index and domain rules do.
- The role file is a new harness-neutral `role.json` holding `{ "preloadTools": [<bare auri tool names>] }`:
  `claude.settings.json` is Claude Code's own file, and a third role file keeps room for later app-side role
  settings. A name the tool list lacks is ignored and logged once per read.
- Claude Code's mark lives in the claude-code harness behind a new optional `AgentHarness.preloadToolMeta()`; the
  sessions MCP server knows only "preload this tool". A harness with no such method preloads nothing.
- The decisions block is per worker row (its cards), unlike the research index and rules blocks, which are per
  manager domain. It is read with `--brief --qualified`, so every line opens on a `<domain>/D<n>` id and duplicates
  drop by that id. It has no size cap: decisions bind, and a cut list drops rules (the brief read today puts the same
  text in context).
- It refreshes when the decisions store changes and when the worker's cards change, through the same change path
  that re-sends the note today. A failed read keeps the last good block; with none, the note carries one line telling
  the worker to run `decision show <domain> --brief`.
- The cards line names each card `<ledger>/I<n> — <title>`, falling back to the card's request text cut to 80 code
  points when it has no title.
- The launch title takes the `agent` source, so a later `set_session_title` by the worker can still rename it and the
  user's own rename still wins.
- The starting preload lists: `worker` gets `ask_round`, `collect_last_round`, `send_message`, `read_messages`,
  `read_board`, `set_session_title`, `set_workflow_step`, `set_workflow_plan`; `manager` gets those plus
  `start_session`, `pass_round`, `send_back_round`, `answer_round`, `release_round`, `return_round`, `run_command`,
  `read_state`. They are the tools those sessions load in almost every run; the user edits either list freely.

Out of scope:

- Seeding the session task list (`intake task`, $28 a week of start calls): the worker writes its own items from its
  ask.
- Codex and the ACP adapter: they get no preload mark until their adapter names one.
- The cost check once live: a duty card reviews the saving on about five real worker starts after the release
  (software-factory/D58), opened by the manager from this run's result.

## File Structure

Existing files modified (app, `wigley-ai-gui`):

- `src/contracts/agent.ts` — `AgentHarness.preloadToolMeta?(): Record<string, unknown>`
- `src/plugins/claude-code/main/claude-code-harness.ts` — returns `{ "anthropic/alwaysLoad": true }`
- `src/plugins/chat/contract.ts` — `RoleEntry.preloadTools`, `LaunchRequest.title`, a chat export for a row's role's
  preload list
- `src/plugins/chat/main/roles.ts` — reads `role.json`
- `src/plugins/chat/main/start-session-tool.ts` — `title` argument
- `src/plugins/chat/main/chat-sessions.ts` — launch sets the title; instructions skip the name-yourself text for a row
  titled at launch
- `src/plugins/chat/main/start.ts` — registers the name-yourself instruction so it can be skipped per row
- `src/plugins/sessions/main/mcp/mcp-server.ts`, `src/plugins/sessions/main/start.ts` — per-session `_meta`
- `src/plugins/managers/main/worker-note.ts`, `src/plugins/managers/main/start.ts` — cards line, decisions block
- `agent-plugin/rules/manager.md`, `agent-plugin/rules/worker-of-manager.md`,
  `agent-plugin/skills/manager-handoff/SKILL.md`
- `docs/features/managers/design.md`, `docs/features/roles/design.md`

New files (app):

- `src/plugins/managers/main/worker-decisions.ts` — the per-row decisions block: reads, merges, dedupes; its own
  module because its key (a worker's cards) differs from the per-domain `DomainBlockSource` blocks

Existing files modified (`ai`):

- `wigley-agents/domains/managers/worker-rules.md`, `wigley-agents/domains/hermes/worker-rules.md`,
  `wigley-agents/domains/hermes/README.md` (the merges, on one change card), `wigley-agents/domains/README.md`,
  `wigley-agents/domains/managers/README.md`, `wigley-agents/roles/README.md`
- `wigley-agents/tools/handoff/handoff`, `tools/handoff/README.md`, `tools/handoff/tests/test_handoff.py`
- `wigley-ai-marketplace/scripts/check_roles.py`, `wigley-ai-marketplace/scripts/tests/` (its test)

New and removed files (`ai`):

- create `wigley-agents/roles/worker/role.json`, `wigley-agents/roles/manager/role.json`
- remove `wigley-agents/domains/managers/worker-brief.md`, `wigley-agents/domains/hermes/worker-brief.md`

Boundary rules: the `anthropic/alwaysLoad` key appears only under `src/plugins/claude-code/`. `role.json` names bare
tool names, never a host prefix.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 03 → 05 → 07, and 06 → 05 while 06's change card waits on the user

### Wave 1
- [ ] [Role preload seam](01-role-preload-seam.md)
- [ ] [Role files and their check](02-role-files.md)
- [ ] [Worker note packet](04-worker-note-packet.md)
- [ ] [Brief merge and agent docs](06-brief-merge.md)

### Wave 2
- [ ] [Launch title](03-launch-title.md) — after 01

### Wave 3
- [ ] [App docs](05-app-docs.md) — after 01, 03, 04, 06

### Wave 4
- [ ] [Doc re-read](07-doc-re-read.md) — after 02, 05, 06
- [ ] [Final verification](08-final-verification.md)

## Hand-off

The cold read (one watch reader, every task) found two gaps; both are fixed in the task documents.

1. **Reach, task 06**: the Hermes domain holds its own `worker-brief.md`, which `handoff` would silently stop
   listing and the Done-when grep could never clear. Fix: 06 merges it into the Hermes worker rules on the same change
   card, moving its one-worker sections (the threads worker, the workflow-iteration gates) to the Hermes README;
   Files, Preconditions and File Structure name both briefs.
2. **Order, task 06 → 05, 07**: 06 committed the `handoff` and README edits before the user approved the merged text.
   Fix: 06 commits steps 4 to 6 together only on approval; 05 now depends on 06, and 07 already did.

No other pattern fired. The reader also listed further brief mentions in `manager.md` and the `manager-handoff`
skill that 05 does not name; 07's line-by-line re-read of both files covers them.

## Run log

Review base:

### Groups
### Contract changes
### Rulings
### Review depth
### Review rounds
### Test gate
