# 12 — Delete the chatroom

Status: done
Type: Task
Rung: hard · a removal across keymap, registration, layer rules and a count pin three other tasks move, with a per-run data-destruction ask; no earlier plugin removal to copy (registration lines in `src/plugins/main.ts`, `page.ts`, `manifests.ts` undone in reverse)
Wave: 6 · Depends on: 10 (both edit `src/plugins/chat/main/start.test.ts`), 11 (its grep expects 11's chatroom hook stub and its removal of `chatroom.pre`/`chatroom.post` from `agent-plugin/`), 13 (auto-retro's `dependsOn.main` and `messagesOf` read the chatroom until 13 moves them to the mailbox), 06 (its grep expects 06's rewrite of the managers' worker note, move-on tool text and `start.test.ts` fixture, which name the chatroom), 21 (its grep expects 21's rewrite of `src/plugins/managers/page/demo-steps.ts` and `hub-sections.test.ts`, which name the chatroom), 09 (the Messages section is the chatroom's replacement on the page; 12 deletes the chatroom after it), 19 (the board's tools replace `chatroom_board`, `chatroom_claim` and `chatroom_release`, and 19 reads `chatroom-tools.ts` as its pattern), 20 (the mailbox's tools replace `chatroom_post` and `chatroom_read`, and 20 reads `chatroom-tools.ts` and `roster.ts` as its pattern)
Plan: [plan.md](plan.md)

The chatroom plugin is deleted whole, with every name of it outside the one-release hook stub. Nothing reads it any
more once 19, 20, 06, 21, 09, 10, 11, 13 and 14 are in: this task removes the plugin, its registration, keys, layer rule and the
fixtures and tests that use its names as sample text, then asks the user about its old data folder.

**Precondition, before any edit.** From the app worktree,
`grep -rnI chatroom src scripts agent-plugin --exclude-dir=__pycache__ | grep -v '^src/plugins/chatroom/'`
prints only the lines this task's Files name, plus the stub `agent-plugin/scripts/chatroom/hook.py` and the
`agent-plugin/scripts/relay/README.md` line naming it. A hit in `src/plugins/managers/` or `src/plugins/auto-retro/`
is a miss of 06, 21, 09 or 13, and one elsewhere in `agent-plugin/` or in `src/shared/agent-plugin.test.ts` is a miss of
11: stop and report it to the main agent rather than fixing it here.

Files:
- delete `src/plugins/chatroom/` (the whole folder: contract, manifest, main, page, layouts, tests)
- modify `src/plugins/main.ts` — the `chatroomMainPart` import (~18) and list entry (~77)
- modify `src/plugins/page.ts` — the `chatroomPagePart` import (~18) and list entry (~93)
- modify `src/plugins/manifests.ts` — the `chatroomManifest` import (~18) and list entry (~82)
- modify `scripts/check-layers.mts` — the `chatroom` entry of `PLUGIN_EXTRAS` and its comment (~111-112)
- modify `scripts/readme-coverage.test.mts` — `TOOL_COUNT` lowered by 5, the chatroom's five tools
- modify `src/plugins/keymap.ts` — the chatroom threads and log scopes of the Ctrl+N list (~299-300), the
  Leader kc key (~329), the Chatroom block (~1514-1531), the Leader zlr preview key (~1708-1712)
- modify `src/plugins/factory/main/selftest-fixture.ts`, `src/plugins/factory/main/selftest-script.ts`,
  `src/plugins/factory/main/start.test.ts` — the chatroom sample finding becomes neutral text (Decisions)
- modify `src/plugins/sessions/main/relay/hook-routes.test.ts`, `src/plugins/sessions/main/relay/relay-server.test.ts`
  — the sample hook names (chatroom pre and post) become the board's (board pre and post), and the logged sample
  error room store unavailable becomes board feed unavailable
- modify `src/plugins/workflow/main/turn-work.test.ts` — the tools chatroom_read and chatroom_post in ROLES and the
  cases become read_messages and send_message, and the case named 'an Edit, then ask_round, then chatroom_post'
  becomes 'an Edit, then ask_round, then send_message'
- modify `src/plugins/chat/main/start.test.ts` — the tool name mcp__plugin_auri_auri__chatroom_post (~863) becomes
  mcp__plugin_auri_auri__send_message
- modify any app doc the docs grep in Done when still finds outside the allowed set (none is expected: the docs were
  written ahead)

Consumes:
- hook names `board.pre`, `board.post` ← 03 (`src/plugins/board/contract.ts`)
- tool names `send_message`, `read_messages` ← 20
- `src/plugins/chat/main/start.test.ts` as 10 left it ← 10
- the one-release stub `agent-plugin/scripts/chatroom/hook.py`, and every other chatroom name in `agent-plugin/` and
  `src/shared/agent-plugin.test.ts` removed ← 11

Produces: nothing another task consumes; the tree holds no chatroom plugin.

Decisions:
- **No compatibility layer** (D55): no alias for the chatroom's commands, keys, settings or tools.
- **The factory self-test sample** keeps its shape and loses the chatroom: in `selftest-fixture.ts`,
  `CHATROOM_TARGET` becomes `NOTES_TARGET = '~/fixture/agent-plugin/skills/notes/SKILL.md'`; `chatroomFinding`
  becomes `notesFinding` = `'The notes skill says you read the whole log and tells agents to write blockers naming
  you. You said you never read the notes log.'`; `chatroomSession` becomes `notesSession` with the note `'An agent
  proposed sending the weekly review through the notes log.'` (id and date kept); the candidate's slug
  `chatroom-agent-only` becomes `notes-agent-only` and its title `'The notes log carries agent traffic only'`; its
  changes read `'notes/SKILL.md: entries go to every session'` today and `'notes/SKILL.md: a question for the user
  goes to the user only'` after; the `failures` key becomes `'retro/notes-agent-only'`. Every other value of the
  candidate (the edit's old and new text, the performance rows, confidence, risk, sources) is kept. In
  `selftest-script.ts` the three expectations follow: `finding 2 of 3 The notes log carries agent traffic only`,
  `reason saved notes-agent-only`, `decided notes-agent-only reject`. In `factory/main/start.test.ts` the
  `SAMPLE_DECISIONS` row becomes `['retro/notes-agent-only', 'reject']`.
- **The tool count pin** falls by exactly the chatroom's five tools (`chatroom_post`, `chatroom_read`,
  `chatroom_board`, `chatroom_claim`, `chatroom_release`): read `TOOL_COUNT` as the earlier tasks left it (19 adds the board's tools, 20 the mailbox's) and subtract 5.
- **README and docs** were written ahead (`README.md`, `AGENTS.md`, `DESIGN.md`, `docs/keymap.md`, the feature
  design docs, `CHANGELOG.md`'s `### Removed` line); this task edits a doc only when the Done-when docs grep finds a
  live chatroom name the docs written ahead missed, and names each such fix in its report.
- **The old chatroom data folder is the user's state** (`~/wigley-agents/AGENTS.md` § Hard gates): a per-run ask,
  below. The code change does not depend on its answer.

**Per-run ask: the old chatroom data folder.** `wigley:make` stops here and asks the user in a form; it deletes
nothing without a yes in this run.

- **What and where.** A plugin's data folder is `<data root>/<plugin id>` (`src/main/plugins/main-api.ts`
  `dataFolder`, ~99); a live run's data root is `<userData>/plugins` (`src/main/main.ts` `dataFolder`, ~701), and
  `userData` is `<appData>/<appInstance.id>` (`liveUserDataFolder`, ~730), the id being `wigley-ai-gui` for the stable
  app and `wigley-ai-gui-dev` for the dev app (`src/main/app-instance.ts`). On macOS that is:
  - stable: `~/Library/Application Support/wigley-ai-gui/plugins/chatroom/` — at plan time it held `rooms/`,
    `cursors.json`, `claims.json` and `user-cursors.json`, 5.4 MB
  - dev: `~/Library/Application Support/wigley-ai-gui-dev/plugins/chatroom/` — absent at plan time
  Self-test and drive runs keep their plugin data in their own temp home (`plugin-data`), which is not the user's
  state. Before asking, list what each folder holds now and its size (`du -sh`), and name only the folders that exist.
- **Why it matters.** The installed stable app still runs the chatroom until the user installs this build, and it
  reads and writes the stable folder until then; nothing reads either folder after that install. The rooms are the
  only record of past chatroom traffic (retro read them through `messagesOf`, which is gone with 13).
- **Choices** (one form question, recommendation first):
  1. Leave both in place (recommended): deleting the stable folder before the install takes the running chatroom's
     rooms, claims and cursors from under it, and after the install nothing reads it; the folder is small.
  2. Delete the dev folder now and leave the stable one.
  3. Delete both now, accepting that the installed stable app's chatroom loses its rooms, claims and cursors until
     the install.
- **On no** (choice 1), nothing is deleted and nothing is recorded as a follow-up: an unread folder harms nothing.
  On a delete, the agent removes exactly the named folder(s) and reports each path it removed.
- The approval rides the form's approving choice (`ClaudeCode.md` § Harness: tag it `approves`); in a session with no
  form, the agent asks in a one-line chat message and deletes on the user's reply.

GIVEN the app built from this branch WHEN it starts THEN no plugin named `chatroom` registers, the layer check and
the README coverage test pass, and no key, scope or command names the chatroom
GIVEN the factory self-test fixture WHEN its walk runs THEN its second finding is the notes sample

Tests: no new test; the existing suites that named the chatroom carry the renamed samples above
(`hook-routes.test.ts`, `relay-server.test.ts`, `turn-work.test.ts`, `chat/main/start.test.ts`,
`factory/main/start.test.ts`, `readme-coverage.test.mts`). Deleting the plugin deletes its own tests.

Deferred to 17 (live): the stable app built from this branch starting over a data folder that still holds
`chatroom/` and a settings file that still holds `chatroom.*` keys, with no plugin error and no Chatroom mode, and
`<Leader>kc` doing nothing; `npm run selftest -- --plugin factory` passing with the notes sample.

Done when:
- `npm run typecheck`, `npm run lint` and `npm test` pass
- `grep -rnI chatroom src scripts agent-plugin --exclude-dir=__pycache__` prints only
  `agent-plugin/scripts/chatroom/hook.py` (the one-release stub) and its mention in
  `agent-plugin/scripts/relay/README.md`
- `grep -rnIl chatroom README.md AGENTS.md DESIGN.md CHANGELOG.md docs .agents` lists only files whose mentions are history or
  design record: `CHANGELOG.md`, `docs/features/mailbox/`, `docs/features/board/design.md`, `docs/features/followups.md`
  (the follow-up "Retro drops its read of the chatroom-era frame and wake", which 14 names) and this plan folder; any
  other hit is fixed here and named in the report
- the per-run ask above was put to the user and its answer carried out
Commit:    one commit for the group (the data folder is outside the repo; its deletion, if any, is reported, not
committed)

## Proof

Commit ee45f3f74 82d9dd7bd · proof: diff read (removal, registration, keymap, TOOL_COUNT 42, test samples); wave-6 typecheck and lint clean; source grep clean after 82d9dd7bd fixed manager-handoff SKILL.md's two chatroom_board lines · concerns: task doc expected the hook.py stub and relay README to print in grep 1, neither names the chatroom; data-folder ask open as form 1796515891-4b88763e
