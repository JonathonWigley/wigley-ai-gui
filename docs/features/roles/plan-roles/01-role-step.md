# 01 — Role step and roles catalog, with the look signed off

Status: done
Type: Task
Rung: hard · adds the roles catalog and the request fields 04 and 05 consume, and a new start-prompt step
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/chat/main/roles.ts`
- test `src/plugins/chat/main/roles.test.ts`
- modify `src/plugins/chat/contract.ts`
- modify `src/plugins/chat/manifest.ts`
- modify `src/plugins/chat/main/start.ts`
- test `src/plugins/chat/main/start.test.ts`
- modify `src/plugins/chat/page/start-prompt.ts`
- test `src/plugins/chat/page/start-prompt.test.ts`
- modify `src/plugins/chat/page/picker-row.ts`
- test `src/plugins/chat/page/picker-row.test.ts`
- modify `src/plugins/chat/layouts/layout.d.ts`
- modify `src/plugins/chat/layouts/default/layout.js`
- modify `src/plugins/chat/layouts/default/layout.css`
- test `src/plugins/chat/layouts/default/layout.test.ts`
- modify `README.md`
- modify `CHANGELOG.md`
Consumes:  `checkProfile`, `openStep`, `isStale` and `readProjects`'s rejection pattern in `start-prompt.ts` (the tree) · `profileRowInput` as the row pattern (the tree) · the injected `Files` (`src/contracts/files.ts`: `list`, `stat`, `read`) and `Paths.expandTilde` (the tree)
Produces:
- `export interface RoleEntry { name: string; description: string | null }` in `src/plugins/chat/contract.ts`
- `StartRequest = StartTarget & { harness: string; profile: string; role: string | null }`, `LaunchRequest.role?: string`
  and `ResumeRequest.role?: string` in `src/plugins/chat/contract.ts` (`AdoptRequest.role` is 04's)
- in `src/plugins/chat/main/roles.ts`:
  - `export interface ResolvedRole { name: string; folder: string; rules: string | null }`
  - `export interface RoleCatalog` and `export function createRoleCatalog(deps: RoleCatalogDeps): RoleCatalog`, the
    members as plan.md § File Structure names them
  - `export function parseRulesFile(text: string): { description: string | null; body: string | null }`
- the chat channel `roles`, which answers `RoleEntry[]` (in `src/plugins/chat/main/start.ts`)
- `export function roleRowInput(role: RoleEntry): PickerItemInput` in `src/plugins/chat/page/picker-row.ts`
- the `PickerItemInput` member `{ list: 'role'; name: string }` in `src/plugins/chat/layouts/layout.d.ts`
Decisions:
- **Spec.** `docs/features/roles/design.md` § What a role is and § Picking a role is the spec. Follow it exactly.
- **Settings.** Chat settings `rolesFolder: ''` and `defaultRole: 'worker'`, each with a `settingInfo` label and
  description.
  - `rolesFolder` label `Roles folder`: "The folder of role folders, each a role a new session can start as (its
    rules.md and harness settings files). `~` expands. Empty, sessions start with no role and the start prompt shows
    no Role step."
  - `defaultRole` label `Default role`: "The role a session takes when
    nothing picks one."
- **The catalog reads through `Files`, never `node:fs`.** Chat's `startProcess` is synchronous, and plugin main code
  reads disk only through the injected `Files`, whose calls are async. So `RoleCatalog` reads the folder in
  `refresh()` and keeps the result; `list()` and `resolve()` answer synchronously from the last refresh. Who refreshes
  when is plan.md § File Structure's list; 01 wires the ones in `start.ts` it owns (chat start, the settings change,
  the `roles` channel), and 04 wires the request paths.
- **`refresh()`**:
  - The folder is `settings().rolesFolder` through `paths.expandTilde(folder, homeDir)`; `folder()` answers that
    expanded path, `''` when the setting is empty.
  - A role is an entry of the folder whose name does not start with `.` and whose `stat` is a folder (links followed).
  - Its `rules.md`, when present, goes through `parseRulesFile`.
  - An empty setting or a missing folder leaves no roles. Any other read error is logged
    (`roles not read from <folder>: <error>`) and leaves no roles; `refresh()` never rejects.
- **`list()`**: the roles by name, so `manager` lists before `worker`.
- **`resolve(name)`**: null for a null name, a name that is not one plain folder name (holds `/`, `\`, or is `.` or
  `..`), or a name that is not a role at the last refresh. Otherwise `{ name, folder: <expanded folder>/<name>,
  rules: <body> }`.
- **`parseRulesFile`**:
  - A frontmatter block is a first line `---` and a later line `---`, CRLF read as LF. An unclosed block is body text.
  - `description` is the first `description:` line inside the block, trimmed, with one pair of surrounding `"` or `'`
    removed; empty → null.
  - `body` is the text after the block, trimmed of blank lines at both ends; null when nothing is left.
- **The Role step.**
  - `checkProfile` asks the `roles` channel. A rejection is logged and goes on as no roles, as `readProjects` does;
    after the await, `isStale(context.isCurrent, …)` ends a superseded prompt as `checkAccount` does.
  - With one or more roles it opens a step titled `Role` (the `openStep` pattern the Profile step uses), before
    `checkAccount`. With none it goes on as today, role null.
  - The cursor starts on row 0, the first role by name. `defaultRole` does not order the list; when it is not among
    the roles the main side logs it at refresh
    (`defaultRole <name> not found in <folder>`).
  - Every path that reaches `checkProfile` gets the step, the `Ctrl+n` open included. A project's pinned profile does
    not skip it. A saved-session row picked at the top of the prompt (`resumeSectionRow`, which goes straight to
    `checkAccount`) gets no step: it resumes a row that has its role.
- **Where the pick goes.** `startSession` sends `role: <name> | null` in the `start` request. A past conversation
  picked in the Session step resumes with no `role` (the `resume` invoke near `start-prompt.ts:948` is unchanged), so
  a resumed row keeps its saved role and Enter-Enter never turns a saved manager into a worker.
- **The `start` handler** in `chat/main/start.ts` forwards `role` unchanged; 04 makes chat act on it.
- **Constructors.** Every `StartRequest` literal outside `contract.ts`, test builders included, gains `role: null`
  (measured at plan time: `start-prompt.test.ts` builds them; re-check with `grep -rn "StartRequest" src`).
- **The row look.** `roleRowInput` gives `{ list: 'role', name }`. The default layout's `pickerRow`
  draws a role row the way it draws a profile row: the title-cased name where the profile's name goes and no
  second column: the row draws no description (`RoleEntry.description` stays in the contract and catalog for agents).
  Title case: first letter upper-cased, `-` and `_` shown as spaces.
- **Release notes.** README's chat section names `chat.rolesFolder` and `chat.defaultRole` (the readme-coverage test
  fails without them, `AGENTS.md` § the README rule). CHANGELOG `## Unreleased` `### Added`: the Role step and the two
  settings.
- **Sign-off render, before the commit.**
  - Point a driven run's `chat.rolesFolder` at a scratch folder holding `worker/rules.md` (description `Builds, fixes
    and plans work in one session.`) and `manager/rules.md` (description `Runs worker sessions and answers their
    forms.`).
  - Read the size of the user's running app window and `resize` the driven window to it (`.agents/skills/drive/SKILL.md`
    Loop).
  - Open the start prompt to the Role step. `screenshot role-step <the start prompt's element selector>` crops it.
  - Post the PNG's absolute path to Work Harness as a `question` (choices: `approve the look`, `change it: say how`).
  - Wait for the answer. A change is made and rendered again before the commit.
GIVEN a roles folder holding `worker/`, `manager/`, `.git/` and the file `notes.txt`, with defaultRole `worker` WHEN the catalog refreshes THEN `list()` answers manager then worker, with each one's description
GIVEN defaultRole `worker` WHEN the catalog refreshes THEN `list()` is by name, so manager comes before worker
GIVEN defaultRole `boss` that is no role WHEN the catalog refreshes THEN `list()` answers by name and the log names `boss`
GIVEN rolesFolder `~/roles` WHEN the catalog refreshes THEN it reads `<homeDir>/roles`
GIVEN a role name `../x` WHEN `resolve` runs THEN it answers null
GIVEN an empty rolesFolder WHEN the prompt passes the Profile step THEN no Role step opens and `start` carries role null
GIVEN roles WHEN the user takes the Role step's first row THEN `start` carries `role: 'worker'`
GIVEN a past conversation picked after the Role step WHEN it resumes THEN the `resume` invoke carries no `role`
GIVEN a project pinning a profile WHEN it is picked THEN the Role step still opens
GIVEN the `roles` channel rejects WHEN the prompt passes the Profile step THEN the prompt goes on with role null
Tests:
- `roles.test.ts`:
  - `parseRulesFile`, a table: frontmatter and body; frontmatter only (body null); quoted description; CRLF; no
    frontmatter; unclosed `---`; empty description.
  - The catalog over the memory `Files` the chat tests already use: the GIVEN rows above for listing, order, the
    absent default, `~`, a missing folder (no roles), a read error (logged, no roles), and `resolve` for a role, a
    missing role, `../x` and null.
- `start-prompt.test.ts`: rows added to the existing step tests:
  - no roles → no step
  - roles → the step opens after Profile, and the pick reaches the `start` invoke
  - a past conversation resumes with no `role`
  - a pinned profile still opens the step
  - a rejecting `roles` channel → no step, role null
- `picker-row.test.ts`: `roleRowInput` maps an entry to its name alone, with or without a description.
- `layout.test.ts`: a role row draws its title-cased name and no detail.
- `start.test.ts`: the `roles` channel refreshes then answers the catalog's list, a settings change refreshes, and
  `start` forwards role.
Done when:
- typecheck, lint and the tests above pass
- `npm test -- scripts/readme-coverage.test.mts` passes
- Work Harness relayed the user's approval of the render
Commit: one commit for the group.

## Proof

Commit 4997c3170 · proof: Diff read; typecheck 0, lint 0, chat tests 2953/2953. Look signed off by the user with a change (name-only rows, Manager first); re-rendered at 2x (.drive/roles-look2/screenshots/role-step.png) and checked against the Project step. · concerns: Role mapped at the launch sites with ?? null; roles list by name (code-unit order), not default-first
