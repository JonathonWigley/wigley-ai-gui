# 03 — Agent guard refuses a manager's repo work

Status: done
Type: Task
Rung: hard · changes the `createAgentGuard` signature and the initiatives snapshot other code reads, and adds the file-system work-tree check
Wave: 3 · Depends on: 02 (both edit `agent-plugin/hooks/hooks.json`, `src/shared/agent-plugin.test.ts` and `agent-plugin/scripts/relay/README.md`)
Plan: [plan.md](plan.md)

Files:
- modify `agent-plugin/scripts/agent-guard/hook.py`
- test `agent-plugin/scripts/agent-guard/tests/test_hook.py`
- modify `agent-plugin/hooks/hooks.json`
- test `src/shared/agent-plugin.test.ts`
- modify `src/plugins/managers/main/agent-guard.ts`
- test `src/plugins/managers/main/agent-guard.test.ts` (create)
- modify `src/plugins/managers/main/initiatives-watch.ts`
- test `src/plugins/managers/main/initiatives-watch.test.ts`
- modify `src/plugins/managers/main/start.ts`
- test `src/plugins/managers/main/start.test.ts`
- modify `CHANGELOG.md` (this build's `### Changed` line under `## Unreleased`, pinned in 07's Decisions)
- modify `agent-plugin/scripts/relay/README.md`
- modify `docs/features/managers/design.md`
- modify `agent-plugin/rules/manager.md`

Consumes:
- `matchAllCommands(command, patterns)` (exists; `src/shared/command-match.ts`), `CommandPattern` (exists;
  `src/contracts/contributions.ts`)
- `Files.stat`, `Files.realPath` (exist; `src/contracts/files.ts`), `Paths` (exists; `src/contracts/paths.ts`)
- `isRealManager`, `realDomainsOf`, `listedInitiatives` (exist in managers `start.ts`)
- `IntakeLedger.path` (exists; `src/plugins/managers/main/intake-state.ts`)
- `_deny` shape of `agent-plugin/scripts/checklist/hook.py` (exists)

Produces:
- In `src/plugins/managers/main/agent-guard.ts`:
  - `export interface AgentGuardDeps { isManager(rowId: string): boolean; domainFoldersOf(rowId: string): readonly string[]; files: Pick<Files, 'stat' | 'realPath'>; paths: Paths }`
  - `export function createAgentGuard(deps: AgentGuardDeps): HookHandler`
  - `export const GIT_REFUSAL`, `export const WRITE_REFUSAL` (template strings below, as exported functions or
    constants with `{…}` filled by the handler; the worker picks the form)
- Wire: `managers.agentGuard` requests `{mode:'agent'}` (unchanged), `{mode:'bash', command, cwd}`,
  `{mode:'write', path}`; replies `{background:boolean}` for `agent`, `{refuse?: string}` for `bash` and `write`.
- `InitiativesSnapshot.folders: Readonly<Record<string, string>>` in `initiatives-watch.ts`: each listed domain
  ledger's name to its folder, `paths.parent(entry.path)`.

Decisions:
- **Shared-name difference.** plan.md names `AgentGuardDeps { isManager; domainFoldersOf }`. The work-tree check needs
  the file system, which a `HookHandler` cannot reach otherwise, so `AgentGuardDeps` adds `files` and `paths`
  (wired from `services.files` and `services.paths`). Only this task consumes it.
- **The snapshot keeps folders.** `InitiativesSnapshot` today keeps `parents` and `managerSessions` but drops each
  ledger's `path`. Add `folders` beside them, filled for every domain ledger `intake ledgers` lists (as `parents` is),
  and add `folders` to `takeLedgers`' publish comparison (`isSameJson`). Every literal snapshot (managers `start.ts`
  near L372 and the `initiatives-watch.test.ts` fixtures) gains `folders`.
- **`domainFoldersOf`** in `start.ts`: `realDomainsOf(rowId)` mapped through `listedInitiatives.folders`, names with no
  folder dropped. A manager with no domain gets `[]`, so every write inside a work tree is refused.
- **Hook routing (Python).** One script, no mode argument. By `tool_name`: `Agent` keeps today's path unchanged;
  `Bash` sends `{"mode": "bash", "command": <tool_input.command>, "cwd": <hook_input cwd>}`; `Edit`, `Write`,
  `MultiEdit` send `{"mode": "write", "path": <tool_input.file_path>}` and `NotebookEdit` sends `tool_input.notebook_path`.
  A relative path is joined onto the input's `cwd` before it is sent. Any tool asks only for an app session's main
  agent (`WIGLEY_SESSION_ROW` set, no `agent_id`), unchanged. A missing or non-string command or path asks no app.
- **Bash pre-filter (Python).** A Bash call asks the app only when its command holds `git`, `wigley-push` or
  `transport` as a whole word (`\b(git|wigley-push|transport)\b`), so most of an app session's Bash calls cost no app
  round trip. The app's matcher decides.
- **Refusal output (Python).** A reply whose `refuse` is a non-blank string prints
  `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": <refuse>}}`,
  the shape of `checklist/hook.py` `_deny`. Any other reply, and no reply, prints nothing.
- **Bash refusals (app).** For a real manager, `matchAllCommands(command, GUARDED_COMMANDS)` with patterns
  `{program:'git', words:[<sub>], valueFlags:['-C','-c','--git-dir','--work-tree']}`, one pattern for each `<sub>` of
  `commit`, `push`, `merge`, `rebase`, `pull`, `cherry-pick`, `reset`, `revert`, `am`, `checkout` and `switch` (eleven
  patterns: every git subcommand that writes history or moves a tree's branch; the brief's four were examples), `{program:'wigley-push', words:[]}` and `{program:'transport', words:[]}`. Any match refuses, with the
  first match's program and words (`git push`, `wigley-push`) as `{command}`. These commands are refused in every
  folder, with one exception (next bullet).
- **Domain-file commits pass (cold read).** manager.md § The worker brief has the manager commit `worker-brief.md`
  and its worker rules in the repo that holds its domain folder. A matched `git commit` is exempt when it names
  pathspecs after `--` and every one of them, resolved against the `-C` folder or else the request's `cwd` and then
  through `files.realPath` (as the write check does), lies inside one of the manager's domain folders. A `git commit`
  with no `--` pathspecs, or with any pathspec outside them, is refused. Every other guarded subcommand is refused
  even in a domain folder, `push` included. This is why the `bash` request carries `cwd`.
- **Write refusals (app).** For a real manager: resolve the path through `files.realPath` of its nearest existing
  ancestor (the file itself when it exists), with the missing tail joined back. Walk up from the resolved path's
  folder to the nearest folder holding `.git` (a file or a folder, `files.stat` not null). No such folder → `{}`
  (scratch outside any repo passes). Inside one: pass when the resolved path is inside (`paths.isInside`) any
  domain folder, itself resolved through `realPath`; otherwise refuse. Resolving both sides matters: `~/wigley-agents`
  is a symlink into the `ai` clone, so the same file has two spellings.
- **Fail open.** A failing `stat` or `realPath`, or a malformed request, answers `{}` for `bash`/`write` and keeps
  `{background:false}` for anything but a real manager's `agent`. A non-manager row, a demo manager and a worker
  get `{}` for `bash` and `write`.
- **Who it covers.** The main agent of a real manager only (plan.md Decisions, Q5 note and manager #2626). Demo
  managers and workers are unchanged.
- **Pinned refusal texts** (addressed to the manager agent; `{command}` and `{path}` filled in):
  - Git: `` A manager does no repo work, so `{command}` is refused here. Hand the change to a worker: a new one on the `worker` route, or a running worker that passes the amend test (Intake). When the user approved a push, forward that approval to the worker (Forwarding an approval), and the worker runs it and resolves any conflict itself. ``
  - Write: `` A manager does no repo work, so this edit of {path} is refused: it lies in a git working tree outside your domains' folders. Hand the change to a worker: a new one on the `worker` route, or a running worker that passes the amend test (Intake), a one-line docs or follow-ups fix included. ``
- **hooks.json.** Two new PreToolUse entries after the `Agent` one, each running
  `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/agent-guard/hook.py" || true`, timeout 5: matcher `Bash`, and matcher
  `Edit|Write|MultiEdit|NotebookEdit`. The file's `description` changes "a manager's Agent calls moved to the
  background" to "a manager's Agent calls moved to the background and its git and repo edits refused".
- **Last step: the prose deletion.** In `agent-plugin/rules/manager.md` § Intent, the paragraph "**Never block on a
  worker or a subagent, and do no repo work**", delete only the sentences the guard now enforces: from "So does every
  commit, merge and push of a worker's work" through "and the worker pushes and resolves any conflict itself." Keep
  "Workers do the repo work: … through their tools." and "Every change to a repo goes to a worker, … a one-line docs
  or follow-ups fix included.", since the guard does not catch a repo change made through a shell write (`sed -i`, a
  redirect, `cp`). Put in the deleted sentences' place exactly:
  `` When the user approves a worker's push, forward the approval (Forwarding an approval). The app's agent guard refuses your own git runs that write history or switch a branch (commit, push, merge, rebase and the like), `wigley-push` and transport, and your edits inside a repo outside your domains' folders. ``
  The sentences before and after stay. The peer "Enforced Board" edits other sections of manager.md; touch only this
  paragraph.

GIVEN a real manager's main agent WHEN it runs `git -C /x push` or `cd /x && git commit -m y` THEN the call is denied
with the git refusal naming `git push` or `git commit`.
GIVEN a real manager WHEN it runs `git status`, `git log` or `ls` THEN the call runs.
GIVEN a real manager WHEN it edits a file inside a git work tree outside its domain folders THEN the edit is denied
with the write refusal naming the path.
GIVEN a real manager WHEN it writes inside one of its domain folders, reached by either spelling of a symlinked path,
or a scratch file in no work tree THEN the write runs.
GIVEN a worker, a demo manager, an unlinked session or a subagent WHEN it runs any of those calls THEN nothing is
refused.

Tests:
- `src/plugins/managers/main/agent-guard.test.ts` (new), one table test `agentGuard_RefusesManagerRepoWork` over
  `createAgentGuard` with `createMemoryFiles` (`src/shared/memory-files.ts`), posix `Paths`, a fake `isManager` and
  `domainFoldersOf`, and a `realPath` override for one symlinked prefix. Rows (manager unless named), each with the
  expected reply:
  1. bash `git push` → refuse, git text with `` `git push` ``
  2. bash `git -C /r commit -m x` → refuse, `` `git commit` ``
  3. bash `cd /r && git rebase main` → refuse
  4. bash `git merge feature` → refuse
  5. bash `wigley-push /r` → refuse, `` `wigley-push` ``
  6. bash `.agents/skills/branch-merges/scripts/transport merge` → refuse, `` `transport` ``
  7. bash `git status && git log` → `{}`
  7a. bash `git checkout feature` → refuse; bash `git cherry-pick abc` → refuse; bash `git show main:a.ts` → `{}`
  7b. bash `git --git-dir=/x commit -m y` → refuse (pins the joined flag form)
  7c. bash `git -C /r/domains/d commit -m y -- worker-rules.md`, domain folder `/r/domains/d` → `{}`; the same with
      `-- worker-rules.md ../../src/a.ts` → refuse; `git -C /r/domains/d commit -m y` (no pathspecs) → refuse;
      `git -C /r/domains/d push` → refuse
  8. bash `echo "git push"` → `{}`
  9. write `/r/src/a.ts` (`/r/.git` a folder) → refuse, write text naming the path
  10. write `/wt/a.ts` (`/wt/.git` a file, a worktree) → refuse
  11. write `/r/domains/d/worker-rules.md`, domain folder `/r/domains/d` → `{}`
  12. write through the symlinked spelling of row 11's file → `{}`
  13. write a new file `/r/domains/d/new/x.md` whose folder does not exist yet → `{}`
  14. write `/tmp/scratch/a.md` (no `.git` above) → `{}`
  15. manager with no domain, write `/r/src/a.ts` → refuse
  16. a worker, bash `git push` → `{}`; 17. a worker, write `/r/src/a.ts` → `{}`
  18. `{ mode: 'agent' }` for the manager → `{ background: true }` (kept); for a worker → `{ background: false }`
  Rows 1 and 9 assert the whole pinned text.
- `src/plugins/managers/main/start.test.ts`: extend `agentGuard_MovesOnlyManagers` with rows that prove the wiring:
  real manager `m`, `{mode:'bash', command:'git push', cwd:'/x'}` → `refuse` set; worker `w` and demo `d1` same request
  → no `refuse`; manager `m`, its domain scripted with the file's `scriptTree` helper (ledger path
  `/domains/<ledger>/intake.jsonl`, so the folder is `/domains/<ledger>`), writing `/domains/<ledger>/README.md` with a
  `.git` folder at `/` in the harness files → no `refuse`, and writing `/repo/a.ts` with `/repo/.git` → `refuse` set. Rename it
  `agentGuard_GuardsOnlyManagers` and widen the row type to carry the request and the expected reply.
- `src/plugins/managers/main/initiatives-watch.test.ts`: add `folders` to each snapshot expectation, and one row in
  the existing snapshot test asserting `folders` maps a ledger to its path's folder.
- `src/shared/agent-plugin.test.ts`: add two `HOOK_ROWS` rows: `{ event: 'PreToolUse', matcher: 'Bash', script:
  'scripts/agent-guard/hook.py', mode: '', timeout: 5 }` and `{ event: 'PreToolUse', matcher:
  'Edit|Write|MultiEdit|NotebookEdit', script: 'scripts/agent-guard/hook.py', mode: '', timeout: 5 }`.
- `agent-plugin/scripts/agent-guard/tests/test_hook.py`:
  - `test_output_for_the_app_reply`: add rows: Bash call with reply `{"refuse": "no"}` → the deny shape with reason
    `no`; Edit call with the same → deny; `{"refuse": ""}` and `{}` → nothing.
  - new `test_request_for_each_tool`: table: Bash → `{"mode": "bash", "command": …, "cwd": …}`; Edit, Write,
    MultiEdit → `{"mode": "write", "path": file_path}`; NotebookEdit → `notebook_path`; a relative `file_path` →
    joined onto `cwd`.
  - `test_calls_that_ask_no_app`: add rows: a Bash call holding none of the three words; a subagent's Bash and
    Edit; Bash and Edit with no `WIGLEY_SESSION_ROW`; an Edit with no `file_path`.

Done when: compiles and lints (`npm run lint`, the boundary scan included); the test gate runs the tests above. The
live refusal of a real manager's `git push` and repo Edit is deferred to "08 Final verification".

Docs (same commit):
- `agent-plugin/scripts/relay/README.md`, the agent-guard bullet in § The relay, Hook calls: add the `bash` and
  `write` requests, the `{ "refuse"?: str }` reply and the deny it prints, the Bash pre-filter words, and the tools
  each request covers.
- `docs/features/managers/design.md` § The agent guard bullet (near L627): add that the same hook, on Bash and on
  Edit, Write, MultiEdit and NotebookEdit, asks for a real manager's main agent and is refused git commit, push,
  merge and rebase, `wigley-push` and transport, and writes inside a git work tree outside the manager's domain
  folders (resolved through symlinks), failing open; that the domain folders come from `intake ledgers`' paths kept
  in the snapshot's `folders`; and name `AgentGuardDeps`.
- `agent-plugin/rules/manager.md` § Intent: the deletion above, as the group's last edit.

Commit: one commit for the group.

## Proof

Commit 65c88174e · proof: diff read: AgentGuardDeps, createAgentGuard, GIT_REFUSAL, WRITE_REFUSAL, 11 git subcommands + wigley-push + transport, domain-file commit exemption, InitiativesSnapshot.folders, hook.py routing, hooks.json Bash and edit matchers, manager.md Intent; typecheck, lint, managers vitest (256) and agent-guard unittest pass · concerns: CHANGELOG line worded differently from the plan's pinned text (07 reconciles); start.test runs scriptTree after enterDemo, assumed unscripted runs only log; README hook table rows added (AGENTS.md README rule)
