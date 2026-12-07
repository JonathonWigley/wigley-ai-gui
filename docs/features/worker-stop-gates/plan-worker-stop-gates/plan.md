# Worker stop gates — plan

Feature: Worker stop gates · Implements: none · Ticket: none
Target: main (worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-worker-stop-gates`, branch `worker-stop-gates`; the `ai` repo for task 07) · Written: 2026-12-06

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A manager's worker cannot stop with an unreported change or a failing, stale or missing check: a Stop hook blocks
it at most twice, then lets it through marked. Each `worker-stopped` event carries facts the app read — each check's
state, the diff since base, deleted or skipped tests, commits with push state, the gate's outcome and a flagged
count — and the manager sends flagged work back by rule, at most twice, then asks the user. This builds the two
follow-ups "A worker's stop as a decision gate" (R33 G1) and "Result checks on a worker's stop" (R33 G2).

## Architecture

- **checks** (new plugin, main only): reads the `checks` section of `auri.json`, records each session's check runs
  from its Bash calls, and answers `factsOf(sessionId, since)` with each changed root's git facts and each check's
  state. One deep module: the managers plugin asks one question and gets every fact.
- **Shared command matching** (`src/shared/command-match.ts`): the segment parser and pattern matcher live-view uses
  for playtest commands, moved so checks matches with the same rules.
- **Git contract**: five reads added (content id of the working tree, merge base, default remote branch, name-status
  changes, added lines) plus commits-between with push state.
- **managers**: the `managers.stopGate` hook handler (`stop-gate.ts`), the `stop-gate` hook script, and the stop
  report's facts, body lines and flagged count (`stop-reports.ts`).
- **mailbox contract**: `StoppedWorker` gains `facts`, `gate` and `flagged`.
- **ai repo**: the wigley plugin's `auri.json` gains its `checks` section.

## Preconditions

Verified at plan time (2026-12-06) against `origin/main` a33f4dad3; re-run before the first group:

- `git -C <worktree> merge-base --is-ancestor a33f4dad3 HEAD` exits 0.
- `grep -n "export function parsePlaytestCommand" src/plugins/live-view/playtest-command.ts` finds it (line 415).
- `grep -n "diffStat(root: string, from: string, to: string)" src/contracts/git.ts` finds it.
- `grep -n "'liveView'" src/contracts/contributions.ts` finds the `FeatureKey` union and `FEATURE_KEYS`.
- `grep -n "COMPLETION_CHECK_HOOK, completionCheck.handler" src/plugins/managers/main/start.ts` finds the hook
  registration (line 1279) — the pattern the stop gate follows.
- `grep -n "TOOL_SUMMARY_LENGTH = 80" src/shared/tool-summary.ts`: a `toolStarted` summary is cut at 80
  characters, so a check's command is read from the chat tool entry's input (`bashCommandOf`), as
  `src/plugins/live-view/main/playtest-watch.ts` does, never from the summary.
- `docs/features/followups.md` holds the two bullets "**A worker's stop as a decision gate**" and "**Result checks
  on a worker's stop**" (lines 621–625 at plan time, re-verify).
- `git -C /Users/jonathonwigley/Documents/ai status --short -- wigley-ai-marketplace/plugins/wigley/auri.json` is
  empty (task 07 edits it).

## Docs written ahead

Commit 31e905e93 on `worker-stop-gates`:

- `docs/features/worker-stop-gates/design.md` — the whole design: check runs, the gate, worker facts, the
  send-back, and where it follows or differs from practice (R44). **Every task reads it; it is the spec.**
- `agent-plugin/rules/manager.md` § When a worker stops — the facts and the send-back rule.
- `agent-plugin/skills/writing-auri-json/SKILL.md` § checks — the section's fields.
- `.agents/skills/drive/SKILL.md` — the real-gesture rule.
- `README.md` § Hooks — the `stop-gate` row.

## Mandatory Reads

- `AGENTS.md` (the repo root's, through its last line): Intent, the Architecture entries for the plugins a task
  touches (managers, mailbox, live-view, contributions, sessions' hook handlers), Review, README and changelog,
  Running and testing.
- `docs/features/worker-stop-gates/design.md`.
- `docs/features/feature-contributions/design.md` for task 03.
- `docs/features/managers/design.md` § on stop reports, for tasks 05 and 06.

## Design Overview

```
Bash call (worker or its subagent) ──result──▶ checks: matches `checks.commands`? ──▶ CheckRun {kind, root,
                                                passed, at, contentId(root)}
Edit/Write (fileWritten) ─────────────────────▶ checks: root = topLevel(path) joins the session's roots

Claude Code Stop ─▶ stop-gate/hook.py ─▶ managers.stopGate(session)
                       worker of a manager? no ─▶ pass
                       facts = checks.factsOf(worker, {})   (2 s cap, else pass)
                       changed = written, or head/contentId ≠ baseline, since the last pass-through
                       missing = unreported change ∪ checks not passed (unless blocker/question sent)
                       missing empty ─▶ pass, nudges = 0, baselines recorded
                       nudges < 2 ─▶ block with one line per missing item, nudges += 1
                       else ─▶ pass, outcome {letThrough, nudges: 2, missing}
chat.turnFinished ─▶ stop-reports: facts = checks.factsOf(worker, heads at last event)
                       needsManager? (flagged? streak += 1 : streak = 0) : streak unchanged
                       worker-stopped {…, facts, gate, flagged} + body lines ─▶ manager
manager (manager.md): flagged, streak 1–2 ─▶ handoff naming the flags; streak 3 ─▶ own form to the user
```

**Decided in the interview** (form 1796590457-7df1a057): what blocks (Q1), failing tests block, from the worker's own
calls with commands in `auri.json` (Q2), two nudges then through, marked (Q3), all five facts (Q4), the manager sends
back by rule, twice, then the user (Q5), a live drive run is a check kind plus the real-gesture rule (Q6), workers of
a manager only (Q7).

**Decided by the agent** (task research R44 and the reviewer's settles on Q3/Q4, shown in the reply):

- No passing run since the change counts as stale, and a check kind names the files that need it (`paths`): R44.1,
  Hermes nudges when edited code has no fresh passing check.
- A turn that sent the manager a `blocker` or `question` is not blocked on checks: a worker asking for help may stop.
- Freshness is the working tree's content id, not time order (R44.2 names the time-order flaw).
- The `checks` section merges every plugin's, like `liveView`; entries scope to a clone by `repo`, its origin name.
- Facts and check states live in a new `checks` plugin behind one call (`factsOf`), so the gate and the stop
  report read the same facts (codebase-design: depth, one seam).
- Command matching moves to `src/shared/command-match.ts`, shared by live-view and checks (locality: one parser).
- The flagged count is the app's, carried on the event, so the manager's two-send-back cap is read, not remembered.
- `FeatureKey` stays a union with `checks` added, as every feature key is today; turning feature keys into a
  registration is out of scope.

**Out of scope:** `docs/features/worker-stop-gates/design.md` § Out of scope.

## File Structure

New:

- `src/shared/command-match.ts` (+ `.test.ts`) — `segmentsOf`, variable tracking and pattern matching moved from
  live-view, exported as `matchCommand`.
- `src/plugins/checks/manifest.ts`, `contract.ts`, `main/start.ts`, `main/checks-reader.ts` (+ test),
  `main/check-runs.ts` (+ test), `main/session-facts.ts` (+ test).
- `src/plugins/managers/main/stop-gate.ts` (+ test).
- `agent-plugin/scripts/stop-gate/hook.py` and `agent-plugin/scripts/stop-gate/tests/test_hook.py`.

Modified: `src/plugins/live-view/playtest-command.ts`, `src/contracts/git.ts`, `src/main/git/process-git.ts`,
`src/contracts/contributions.ts`, `src/shared/contributions-schema.ts`, `src/plugins/manifests.ts`,
`src/plugins/managers/main/start.ts`, `src/plugins/managers/main/stop-reports.ts`,
`src/plugins/managers/manifest.ts`, `src/plugins/mailbox/contract.ts`, `agent-plugin/hooks/hooks.json`,
`AGENTS.md`, `CHANGELOG.md`, `docs/features/followups.md`, and in the `ai` repo
`wigley-ai-marketplace/plugins/wigley/auri.json`.

Shared names (every task uses these word for word):

```ts
// src/shared/command-match.ts
export interface CommandMatch {
  pattern: CommandPattern;     // the matching pattern, from the list passed in
  words: readonly string[];    // the matching segment's words, quotes removed
  cdFolder: string | null;     // the folder the line `cd`s into before that segment, variables expanded; null for none or unreadable
  cdUnreadable: boolean;       // a `cd` ran before that segment but its folder could not be read
  positionals: readonly string[]; // the segment's positional args as written, the pattern's words included
  projectPath: string | null;  // the projectPathFlag value; else, for a pattern with projectPathVariable, that variable, else cdFolder; else null
  exit: 'own' | 'chain' | 'hidden'; // how far the line's exit code speaks for this segment: last segment / only && after / | ; || & after
}
export function matchCommand(command: string, patterns: readonly CommandPattern[]): CommandMatch | null;
export function matchAllCommands(command: string, patterns: readonly CommandPattern[]): CommandMatch[]; // one per matching segment, line order
// The last segment that matches any pattern wins; within a segment the first pattern in list order wins.

// src/contracts/contributions.ts
export interface CheckCommand extends CommandPattern { kind: string; repo?: string; paths?: string[]; whole?: boolean }
export interface TestFiles { repo?: string; files: string[]; skipMarkers: string[] }
export interface ChecksContribution { commands: CheckCommand[]; testFiles: TestFiles[] }

// src/contracts/git.ts (added to Git)
worktreeContentId(root: string): Promise<string>;
mergeBase(root: string, a: string, b: string): Promise<string | null>;
defaultRemoteBranch(root: string): Promise<string | null>;     // `origin/HEAD`'s target, else `origin/main` when it exists, else null
changes(root: string, from: string, to: string): Promise<GitChange[]>;
addedLines(root: string, from: string, to: string, paths: readonly string[]): Promise<GitAddedLine[]>;
commitsBetween(root: string, from: string | null, to: string): Promise<GitPushedCommit[]>;   // newest first, non-merge and merge alike; null from: every commit `to` reaches
emptyTree(root: string): Promise<string>;
export interface GitChange { path: string; status: 'added' | 'modified' | 'deleted' | 'renamed'; from: string | null }
export interface GitAddedLine { path: string; line: number; text: string }
export interface GitPushedCommit { sha: string; subject: string; pushed: boolean }

// src/plugins/checks/contract.ts
export type CheckStateKind = 'passed' | 'failed' | 'stale' | 'none';
export interface CheckState { kind: string; root: string; state: CheckStateKind; command: string | null; at: number | null; paths: string[] }
export interface RootFacts {
  root: string; branch: string | null; head: string | null; base: string | null; contentId: string | null;
  diff: DiffStat | null; deletedTests: string[]; skippedTests: string[]; commits: GitPushedCommit[];
  unknown: string | null;      // why a fact could not be read; the others are null or [] then
}
export interface SessionFacts { roots: RootFacts[]; checks: CheckState[] }
export interface ChecksMainExports {
  // `since`: root → the HEAD the caller last saw; commits are read from there (from `base` for a root it lacks).
  factsOf(sessionId: string, since: ReadonlyMap<string, string>): Promise<SessionFacts>;
}
export const checksMainKey: DependencyKey<ChecksMainExports, 'main', 'checks'>;

// src/shared/clock-text.ts (task 05; 05 and 06 format every time and root through these)
export function clockTime(at: number): string;   // local HH:MM, zero-padded (existing)
export function rootLabel(root: string): string; // the root folder's basename

// src/plugins/managers/main/stop-gate.ts
export const STOP_GATE_HOOK = 'managers.stopGate';

// src/plugins/mailbox/contract.ts (StoppedWorker gains; GateOutcome lives here)
export interface GateOutcome { nudges: number; letThrough: boolean; missing: string[] }
facts: SessionFacts | null;   // null when the read timed out or failed
gate: GateOutcome | null;     // null when the gate never blocked since the last sent event that needed the manager
flagged: number;              // events in a row that needed the manager and were flagged; a held or timed-out event carries the streak without counting itself
```

Boundary: app code names no plugin, repo or command; the wigley-ai-gui commands live only in the wigley plugin's
`auri.json` (task 07). `checks` may depend on contributions, chat and the Git service; managers depends on checks;
checks depends on nothing of managers.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 02 → 04 → 05 → 06 → 08

### Wave 1
- [x] [Shared command matching](01-shared-command-match.md)
- [x] [Git reads for worker facts](02-git-reads.md)
- [x] [The checks section of auri.json](03-checks-section.md)

### Wave 2
- [x] [The checks plugin: runs, roots and facts](04-checks-plugin.md) — after 01, 02, 03
- [x] [The wigley plugin's checks](07-wigley-checks.md) — after 03

### Wave 3
- [x] [The stop gate](05-stop-gate.md) — after 04

### Wave 4
- [x] [Facts on the worker-stopped event](06-stop-report-facts.md) — after 05

### Wave 5
- [x] [Doc re-read](08-doc-reread.md) — after 06, 07
- [x] [Final verification](09-final-verification.md)

## Run log

Review base: 6ba57f609

### Groups
- 01 · hard · 34ff54ff6 · diff read: CommandMatch, matchCommand, matchAllCommands present; wave typecheck passed · concerns: PWD and the projectPathVariable fallback now follow the chained cd folder (cd a && cd b gives a/b); AGENTS.md src/shared entry lacks command-match.ts (task 08)
- 02 · hard · dd157c0ca · diff read: six Git members and three types present; wave typecheck passed · concerns: scripts/check-layers.mts changed (outside list) so process-git.test.ts may import src/main/files; added-lines test file name q "t".ts cannot exist on Windows; AGENTS.md git/ entry lacks the new members (task 08)
- 03 · hard · 80a392ba4 · diff read: CheckCommand, TestFiles, ChecksContribution, checks key, checksReader, mergedChecks present; wave typecheck passed · concerns: program/words/valueFlags checks copied from liveView's private patternOf; docs/features/feature-contributions/design.md FeatureKey listing now stale
- 07 · standard · ai c9782f572 · diff read: checks section parses and matches the reader's shape; plugin 3.28.0 in both manifests · concerns: none
- 04 · deep · a3aff1934 · diff read: contract.ts types and matchesGlob present word for word; typecheck, layers, boundary pass; oxfmt applied by the main agent (tooling-only) · concerns: whole filter re-matches with an extra word, so it cannot expand variables set earlier on the line (clean fix: positionals on CommandMatch); null cdFolder is both no cd and unreadable cd; a clone with no origin and an unborn first HEAD never gets a base; a vanished since sha makes the whole root unknown; outside-list edits src/plugins/main.ts, scripts/check-layers.mts and a manifest demoSkip
- 05 · deep; follow-up fix worker deep for the 04 contract change and first-window baselines · f8411e80c 0030c3179 · diff read: STOP_GATE_HOOK, createStopGate, StopGate, rootLabel present; clockTime reused (contract change); typecheck and layers pass; oxfmt applied · concerns: a nudge may count after the hook script gave up at its 3 s deadline, so the next stop reads 2 of 2; a Bash edit before the window-start read settles goes unseen; start.test.ts fakes no checks dependency; relay README hook list, AGENTS.md entries and CHANGELOG left for 08; rootLabel has no unit row
- 06 · hard · c4c9e4480 · diff read: StoppedWorker facts, gate, flagged present; typecheck and layers pass; oxfmt applied · concerns: start.test.ts fakes no checksMainKey so stopReport tests may fail; withinFactsWait repeats stop-gate's withinDeadline; a deduped second stop during the facts read loses the gate outcome if the first send is refused; AGENTS.md stop-reports entry stale
- 08 · standard · 441612b28 · diff read: every listed doc edited; lint coverage runs at the test gate · concerns: AGENTS.md mailbox entry lacks StoppedWorker facts, gate, flagged and messagesOf
- 09 · opus-low walker · 86aa341f4 · Live under --harness claude: 1 PASS (scratch profile lists the ai worktree's wigley at 99.0.0, no config problem); 2 PASS (blocked 1 of 2, 2 of 2, then through); 3 PASS (event: tests failed, let through after 2 nudges, Flagged stops in a row: 1, roots[0].diff set); 4 PASS (through first stop, tests/typecheck/lint passed, no flag); 5 PASS (commit then docs-only edit stay passed) · concerns: skip-marker text inside test data shows as Skipped tests (follow-up filed); managers.seed needs a domain before attaching a worker
### Contract changes
- 05 clockText: as planned a new clockText in src/shared/clock-text.ts → as built the existing clockTime(at) (same local HH:MM); only rootLabel added · consumers: 06 imports clockTime
- 04 CheckState (main agent's ruling on 05's report): gains paths: string[], the root's changed paths matching the kind's paths, so 05's never-ran line keeps the spec's '<path> and more' wording · consumers: 05, 06
- Review fix: CommandMatch gains cdUnreadable and positionals (unreadable cd records no run; whole counts positionals) · consumers check-runs, playtest-command (unaffected)
- Review fix: Git gains emptyTree(root); commitsBetween takes a null from (every commit to reaches) · consumers session-facts, the two Git fakes
- Review fix: GateOutcome moves to mailbox/contract.ts; StopGate.eventSent(workerId, delivered) clears only the outcome the event carried; the gate acts on turnFinished · consumers stop-reports, start.ts, docs
### Rulings
- 01: exit is read per pipeline from the line's end; a trailing & makes the last segment hidden; relative cds chain without normalising · group 01
- 02: diffStat peels refs to ^{tree} rather than ^{commit} so it diffs a commit against a content id (task 04 relies on it) · group 02
- 02: addedLines puts --literal-pathspecs before diff and adds --no-ext-diff, --no-textconv and fixed a/ b/ prefixes; mergeBase runs with LC_ALL=C · group 02
- 03: whole, repo and paths stay absent when absent (no whole: false fill); skipMarkers is required · group 03
- 07: checks is { commands, testFiles } as the reader reads it, not a flat list · group 07
- 04: repo-scoped commands match in two passes so a same command scoped to another repo listed first does not hide this repo's run · group 04
- 04: one run per kind per root; a clear forgets the session and its folder's clone joins again · group 04
- 05: baselines are read by a factsOf at a window's first turnStarted, so a Bash-only change before a worker's first stop counts (spec GIVEN 1); built in a follow-up worker on 05's files
- 05: turnFinished is not fed to the gate; the window spans turns until a stop goes through · group 05
- 05: a pass with nothing missing leaves an earlier block's outcome for 06's event; forget clears window, nudges, baselines and outcome together · group 05
- 06: a held event (needsManager false) carries facts and the streak but moves no since-heads or reported tests and keeps the gate outcome · group 06
- 08: the flagged rule stays as built (a deleted or skipped test flags only when the last sent event did not name it): task 06's Decisions set it, refining design.md's plain wording; the docs now say so · group 08
- Rebased onto origin/main 7fa22aced (auri 1.69.0) on the manager's note before review; AGENTS.md managers entry and CHANGELOG Unreleased resolved by hand, manager.md merged clean; the stop-gate hook does not read last_assistant_message. Commit shas in the Groups lines predate the rebase; the review range is dc3336534..HEAD.
- Review cycle 1, wigley repo: every recommendation taken, open items on the review's pick (review-1beb71661.md). Deleted/skipped tests now flag on every event while they last, per the user's Q5 answer in form 1796590457-7df1a057; this replaces ruling 08's flag-once rule
- Main agent applied the one-line start.test cast (as unknown as MailMessage) inline after the worker's resumed edit did not land: compile-only fix, 230782047
### Review rounds
- Review 1 (head 1beb71661): NEEDS FIXES, 39 findings (12 Important), every recommendation taken. Fix range 683675d11 b8be49ae7 8fdbef99d 230782047 9e3c54283 + oxfmt: risk High (stop-gate turn-end handling, flag rule, command parsing, base resolution) -> correctness re-review
- Cycle 2 (536b8f469): Low — one widened guard in closeUnjudged with its rows, a typed reason threaded to one body line, doc wording; closed by commit and compile. R1#3 came back as a repeat (closeUnjudged skipped windows with no turn start); taken per the project's take-every-recommendation rule and listed for the user. Re-review git and matching: closed; its Minor applied in the same commit.
### Test gate
- Head 39f740459: typecheck 0, lint 0 (pre-existing warnings only); npm test 24152 passed, 10 failed — every failure took ~958 s (one machine stall) and all 9 files pass alone, 481/481; stop-gate pytests 3/3 OK run from agent-plugin/scripts/stop-gate; selftest --plugin checks exit 0.
