# Retro builds — plan

Feature: five retro builds the user approved on 2026-12-06 (managers intake I20) · Implements: none · Ticket: none
Target: `main` of wigley-ai-gui (worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-retro-builds`,
branch `retro-builds`), plus `main` of the `ai` repo for task 06 · Written: 2026-12-14

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

Turn five rules that agents keep breaking into checks the app runs. Each build then deletes the prose rule it
replaces. The briefs are the five `docs/features/followups.md` items filed by the Agent Learning manager (retro
review queue batch 1). They are listed here in the order the user ranked them, by what each saves the user:

1. `ask_round` sends back an approval question that has no `approves` choice (task 01). The user stops approving
   twice.
2. A Stop check sends back a turn whose gated call the auto-mode classifier denied and that ends with no form open
   (task 02). The user stops answering approvals in chat.
3. The agent guard refuses a manager main agent's repo work (task 03). The manager stays free for the user, and new
   work keeps its spec.
4. `ask_round` sends back a Defect finding shaped like a determined fix, unless the finding names the `deciding.md`
   line that keeps it in the form (task 04). Fewer items reach the user's forms.
5. `pass_round`, `answer_round` and `send_back_round` carry a research entry per item in place of the hand-written
   `Research check:` line, and the retro audit reads the saved entries (tasks 05, 06).

## Architecture

- **forms plugin** (`src/plugins/forms/main/`): a new `ask_round` rules wrapper beside `withResearchRequired`
  (tasks 01, 04); question and finding kinds (`kinds/question/`, `kinds/finding/`); the review tools
  (`review-tools.ts`, `tool-definitions.ts`) and the saved review (`src/contracts/agent-forms.ts`,
  `src/shared/agent-forms/form-store.ts`) (task 05).
- **workflow plugin** (`src/plugins/workflow/main/`): it already answers the checklist Stop hook and reads the
  forms plugin's `hasOpenForm`, so the approval Stop check lives here (task 02).
- **managers plugin** (`src/plugins/managers/main/agent-guard.ts`, `start.ts`): the agent guard (task 03).
- **agent plugin** (`agent-plugin/`): `hooks/hooks.json`, the hook scripts under `scripts/`, the relay README
  (`scripts/relay/README.md`, the tool and hook contract, changed in the same commit as the code), the manager rules
  (`rules/manager.md`) and the forms skill (`skills/forms/SKILL.md`).
- **ai repo** (`/Users/jonathonwigley/Documents/ai`): `wigley-agents/ClaudeCode.md`, the `wigley:review` skill's
  `triage.md`, and the retro's manager audit `manager_checks/research.py` (task 06).

## Preconditions

Re-run each before the first group:

- `git -C /Users/jonathonwigley/Documents/wigley-ai-gui rev-parse --short origin/main` printed `19a744a6e`
  (Release auri 1.77.0) at plan time. The plan branch starts there. Since then it holds only the follow-ups commit
  and this plan folder.
- `grep -n "approvesAnyChoice" src/plugins/forms/main/round.ts` finds the predicate (measured at plan time near
  L1134, re-verify).
- `grep -n "withResearchRequired" src/plugins/forms/main/start.ts` finds the wiring (near L319, re-verify).
- `grep -n "addHookHandler\|hasOpenForm" src/plugins/workflow/main/start.ts` finds both, so the workflow plugin can
  register a hook handler and read `hasOpenForm`.
- `grep -n "AGENT_GUARD_HOOK" src/plugins/managers/main/start.ts` finds the guard's registration (near L1346).
- `grep -n "Research check" agent-plugin/rules/manager.md` finds the index line, the example and the bullets.
- `grep -n "A lane's \`open\` mark is re-judged first" /Users/jonathonwigley/Documents/ai/wigley-ai-marketplace/plugins/wigley/skills/review/triage.md`
  finds one line (L79 at plan time).
- `grep -n "In a session the app started, a turn that" /Users/jonathonwigley/Documents/ai/wigley-agents/ClaudeCode.md`
  finds the sentence.
- `grep -n "RESEARCH_LINE" /Users/jonathonwigley/Documents/ai/wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/research.py`
  finds the audit's line parser.
- Claude Code documents a `PermissionDenied` hook event that fires only when the auto-mode classifier denies a call.
  It does not fire for a denied dialog, a deny rule or a `PreToolUse` hook block. Its input carries `tool_name`,
  `tool_input`, `tool_use_id` and `reason`, and the Stop input carries `stop_hook_active` (code.claude.com/docs/en/hooks,
  read 2026-12-13). Task 02 rests on this, and task 08 checks it live.

## Docs written ahead

- `8843f3e23`: removed the dropped follow-up "No standing or worker-rules re-send after an app restart" from
  `docs/features/followups.md`.

Every other doc change rides with its code, since the app repo's `AGENTS.md` requires that the relay README change
in the same commit as the tool. Each task names its own doc edits.

## Mandatory Reads

- `AGENTS.md` (repo root), through its last line, for every task. § README, changelog and boundary covers the relay
  README in the same commit, the `CHANGELOG.md` `## Unreleased` lines, the README naming new hooks, and the boundary
  lint, which bars app code from naming `~/wigley-agents` or a `wigley:` skill.
- `~/wigley-agents/WigleyRepos.md` for task 06 (ai repo worktree and `wigley-push`).
- `~/Documents/ai/wigley-ai-marketplace/AGENTS.md` (the ai repo has no root `AGENTS.md`), for task 06.

## Design Overview

```text
ask_round(args) ──► withResearchRequired ──► withAskRoundRules ──► FormsService.open
                                               │ rules, in order:
                                               │   approvalWithoutApproves (01): refuse once per
                                               │     question fingerprint, per session; an
                                               │     unchanged resend passes
                                               │   determinedFixFinding (04): refuse while the
                                               │     finding has no `kept_in_form`; stateless
                                               └─ refusal = RoundError at the item ► isError text

PermissionDenied hook ─► approval-stop/hook.py denied ─► workflow `workflow.approvalStop` {mode:'denied'}
                                                           marks this session's turn as denied
Stop hook ────────────► approval-stop/hook.py stop ────► {mode:'stop'}: denied this turn AND no open
                                                           form AND not yet sent back this turn
                                                           ► {"decision":"block","reason":…}
chat.turnStarted / turnFinished / session closed ─► clear the turn's mark

PreToolUse Agent|Bash|Edit|Write|MultiEdit|NotebookEdit ─► agent-guard/hook.py (main agent only)
   ─► managers.agentGuard {mode:'agent'} ─► {background}          (unchanged)
   ─► {mode:'bash', command, cwd}      ─► {refuse?: text}  git commit|push|merge|rebase|pull|
                                                           cherry-pick|reset|revert|am|checkout|switch,
                                                           wigley-push, transport
   ─► {mode:'write', path}             ─► {refuse?: text}  path inside a git work tree and
                                                           outside every domain folder of the
                                                           manager

pass_round / answer_round / send_back_round: every item carries `research`
   {searches, findings, outcome} ─► refused when any item lacks it ─► saved in review record
   ─► ai repo retro audit reads review.items[].research / review.answers[].research
```

**Out of scope:**
- The "research hits in the hand-off" half of brief 5. It stays with its own follow-up, "Research hits in a
  worker's form hand-off".
- Any block on a manager's subagents. The user declined it. The notify idea from the user's note (a hook that
  tells the domain's manager about outside work) is a separate follow-up the manager recorded.
- Version bumps. `wigley-push` bumps the version at landing (`changelog:release`), never the run.

**Decisions** (forms 1797226521-1b8d2ad7, and the manager's notes #2624 and #2626):
- Research entries cover all three review calls, on every item (Q1, settled by the reviewer).
- The ai repo's retro audit is updated in this plan (Q2, settled by the reviewer).
- A determined-fix finding is kept in a form by a new optional finding field `kept_in_form`, which names the
  `deciding.md` line. Without it the finding is refused; with it, it passes on any send. The rule keeps no state
  (Q3, settled by the reviewer).
- The guard refuses a manager's Edit and Write only inside a git working tree outside the manager's domain folders;
  scratch writes outside a repo pass (Q4, the user).
- The guard covers the manager's main agent only (Q5 note; manager #2626).
- The approval send-back refuses once per question per session; an unchanged resend passes. The memory is in
  memory and is cleared when the forms session ends (Decided notice).
- Both `ask_round` rules apply to every session, not only reviewed forms (Decided notice).
- The gated-action words are `push`, `install`, `deploy`, `paid run`, `schedule` and `settings`, kept as one
  constant in the question kind (Decided notice).
- The Stop check covers the main agent of every session the app started, at most once per turn (Decided notice).
- The guard's hook sends the raw command or path to the app, which matches it with `matchAllCommands` from
  `src/shared/command-match.ts` (Decided notice).
- Each build deletes the prose it replaces as its last step (Decided notice).

## File Structure

Names used by more than one task:

- `src/plugins/forms/main/ask-round-rules.ts` (create, 01; extended by 04): the `ask_round` rules wrapper.
  - `export interface AskRoundRule { readonly name: string; refusals(round: Round, memory: RuleMemory): readonly RoundError[] }`
    `Round` comes from `src/plugins/forms/contract.ts`, the type `parseRound` returns.
  - `export function itemKey<Item>(kind: Pick<MainItemKind<Item>, 'spec' | 'fingerprintContent'>, item: Item): string`
  - `export interface RuleMemory { has(key: string): boolean; add(key: string): void }`: per forms session, created
    in `startSession` and dropped at `end()`.
  - `export function withAskRoundRules(service: FormsService, kinds: () => readonly MainItemKind[], rules: readonly AskRoundRule[]): FormsService`.
    It is wired in `start.ts` inside the `withResearchRequired` wrapping, so a call missing research is refused for
    that first.
  - `export const approvalWithoutApproves: AskRoundRule` (01) and `export const determinedFixFinding: AskRoundRule` (04).
- `GATED_ACTION_WORDS` (01), in `src/plugins/forms/main/kinds/question/question-format.ts`:
  `['push', 'install', 'deploy', 'paid run', 'schedule', 'settings']`.
- `kept_in_form` (04): an optional finding field (string, non-blank, one line), parsed in
  `kinds/finding/finding-format.ts` and saved on the parsed `Finding` as `keptInForm?: string`. It joins the
  finding's fingerprint.
- `workflow.approvalStop` (02): hook name, `APPROVAL_STOP_HOOK` in `src/plugins/workflow/main/approval-stop.ts`;
  requests `{mode:'denied', tool?: string}` and `{mode:'stop'}`; replies `{}` or `{remind:true, text}`.
- `agent-plugin/scripts/approval-stop/hook.py` (02): modes `denied` (PermissionDenied) and `stop` (Stop).
- `managers.agentGuard` (03): requests `{mode:'agent'}` (unchanged), `{mode:'bash', command, cwd}` and
  `{mode:'write', path}`; replies `{background:boolean}` for `agent`, and `{refuse?: string}` for `bash` and `write`.
  `createAgentGuard(deps: AgentGuardDeps)` with
  `AgentGuardDeps { isManager(rowId): boolean; domainFoldersOf(rowId): readonly string[]; files: Pick<Files, 'stat' | 'realPath'>; paths: Paths }`.
  The guarded git subcommands are every one that writes history or moves a tree's branch: `commit`, `push`, `merge`,
  `rebase`, `pull`, `cherry-pick`, `reset`, `revert`, `am`, `checkout` and `switch`. The brief named the first four as
  examples of that category.
- `ReviewResearch` (05), in `src/contracts/agent-forms.ts`:
  `{ searches: string[]; findings: string[]; outcome: 'settled' | 'forked' | 'send_back' | 'no_hits' }`. It is saved
  as `research` on `AgentFormReviewItem` and `AgentFormReviewAnswer`. `send_back_round` takes it per item too, and the
  send-back is saved as a review whose `items` hold it. Task 06's audit reads these fields from the saved round
  files.

Files several tasks edit (hence the sequential waves): `agent-plugin/scripts/relay/README.md` (all of 01–05),
`agent-plugin/hooks/hooks.json` and `src/shared/agent-plugin.test.ts` (02, 03),
`src/plugins/forms/main/forms-tools.golden.txt` (01, 04, 05), `agent-plugin/skills/forms/SKILL.md` (01, 04),
`agent-plugin/rules/manager.md` (03, 05), `src/plugins/forms/main/ask-round-rules.ts` (01, 04).
`CHANGELOG.md` (01–05): each of those tasks adds its own `## Unreleased` line, pinned in 07's Decisions, in its own
commit, so `npm run lint` (which runs `lint:changelog`) passes at every task; 07 checks the five lines. `README.md`
is edited only by task 02, which adds the new hook event and script that `scripts/readme-coverage.test.mts` requires
it to name.

**Landing order (cold read).** The app branch `retro-builds` lands first, through `wigley:make`'s close
(`wigley-push` of the app worktree). Task 06 commits in its ai worktree and does not push; 07's ai-repo fixes ride
that same unpushed commit series and its one PATCH bump; 08's last step runs `wigley-push` on the ai worktree after
the app branch has landed. The ai repo's prose deletions therefore never go live before the checks that replace
them are on the app's `main`. They are live in the user's app only after an install, which the run's result names.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 02 → 03 → 04 → 05 → 06 → 07

### Wave 1
- [x] [Approval question without approves is sent back](01-approves-send-back.md)

### Wave 2
- [x] [Stop check on a classifier-denied turn](02-approval-stop.md) — after 01

### Wave 3
- [x] [Agent guard refuses a manager's repo work](03-agent-guard-refusals.md) — after 02

### Wave 4
- [x] [Determined-fix finding is sent back](04-determined-fix-send-back.md) — after 01, 03

### Wave 5
- [x] [Research entries on the review calls](05-review-research.md) — after 04

### Wave 6
- [x] [ai repo: prose deletions and the research audit](06-ai-repo.md) — after 01, 02, 04, 05

### Wave 7
- [x] [Changelog, README and doc re-read](07-doc-re-read.md) — after 06
- [ ] [Final verification](08-final-verification.md)

## Run log

Review base: ec8206be4

### Groups
- 01 · hard · 1a0b4116e · diff read: every Produces present; typecheck, lint, oxfmt pass; golden regenerated (approves description only) · concerns: fixture check grep-based; after-end() test row cannot catch a missing memory clear
- 02 · deep · 0af9deff8 · diff read: approval-stop.ts (APPROVAL_STOP_HOOK, createApprovalStop, approvalReminderText, note/forget/handler), hook.py denied/stop, hooks.json PermissionDenied + 4th Stop hook, start.ts wiring after CHECKLIST_HOOK; typecheck and lint pass · concerns: PermissionDenied tool_name field unchecked live (08 checks); note ignores event type (both clear the mark); README hooks table re-padded
- 03 · hard · 65c88174e · diff read: AgentGuardDeps, createAgentGuard, GIT_REFUSAL, WRITE_REFUSAL, 11 git subcommands + wigley-push + transport, domain-file commit exemption, InitiativesSnapshot.folders, hook.py routing, hooks.json Bash and edit matchers, manager.md Intent; typecheck, lint, managers vitest (256) and agent-guard unittest pass · concerns: CHANGELOG line worded differently from the plan's pinned text (07 reconciles); start.test runs scriptTree after enterDemo, assumed unscripted runs only log; README hook table rows added (AGENTS.md README rule)
- 04 · hard · 30560e680 · diff read: determinedFixFinding appended to ASK_ROUND_RULES, keptInForm on Finding, kept_in_form known field/schema/parse (one line)/fingerprint when present; golden diff is kept_in_form only; typecheck, lint, forms vitest (1799) pass · concerns: None beyond the worker's: oxfmt re-wrap only
- 05 · deep · 4fe8f994a 252cbb9d3 · diff read: ReviewResearch in agent-forms.ts, shared reviewResearchSchema, three review calls refuse missing research naming each item, review.items[]/answers[] research saved, store drops malformed; golden regenerated; typecheck, lint, forms+managers+agent-forms vitest (3191) pass after the order fix · concerns: round.ts refusal still ends 'send the settle alone.' (outside files); research-required.ts researchError lists kinds in registration order; hand-off texts mention research only for pass_round; followups.md still names Research check: line
- 06 · hard · ai:511bc81ba · diff read: ClaudeCode.md approves paragraph cut, triage.md sentence deleted, M34 judges four tools by saved review research, Research check: parser gone (grep clean in marketplace); retro unittests (408) pass · concerns: M34 may report a false miss on a pass_round entry for an exempt item (look sign-off, repeat question) saved with no research; candidate manager-research-check-line-full-ids is moot (Agent Learning manager to reject)
- 07 · standard · 62f90cea3 · diff read: five pinned CHANGELOG lines, managers design research bullets; bookkeeping removed five follow-ups; lint passes · concerns: review.ts hand-off Next line names research only on the pass_round branch (outside files)
### Contract changes
### Rulings
- Gated-word boundary uses Unicode letter/digit classes (\p{L}\p{N}_) — spec did not say ASCII — a non-ASCII letter beside a gated word stops a match · group 01
- forms SKILL.md approves bullet sits under § Questions, rewritten there; new send-back bullet under § The form · group 01
- AGENTS.md relay paragraph names workflow.approvalStop so the hook-handler list stays true · group 02
- No manifest edit: workflow main already depends on chat and sessions · group 02
- Refusal names the first guarded command that is not an exempt commit · group 03
- Commit exemption reads the line's cd folder too, withheld for ~, $, : pathspecs, --git-dir/--work-tree/GIT_* · group 03
- A bash request with missing or relative cwd is malformed and passes · group 03
- Determined-fix origins are the literal pair caused and pre_existing; plugin origins are not sent back · group 04
- One research schema object shared by all three review tools · group 05
- Exempt send-back entries save with no research field · group 05
- Lacking-research refusal names items in form order (questions first), fixed by a standard fix worker after the diff read's test run · group 05
- wigley plugin bumped 3.34.0 -> 3.34.1 against origin · group 06
### Review rounds
### Test gate
