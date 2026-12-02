# 16 — Final verification

Status: in progress
Type: Task
Run by: the main agent, in its own session: it drives the app and reads every capture itself
Wave: 9 · Depends on: 15 (it runs after the doc re-read, on the finished code and docs)
Plan: [plan.md](plan.md)

Files: none. A defect a step finds is fixed in the task that owns the file, and this task then runs again from step 1.

Consumes: the committed code of every other task.

Produces: the Proof below: each check's result, with the capture paths.

## Decisions

- The checks are the live checks every drafter named. A promise a unit test holds has no step here.
- Drive runs follow the project skill `drive`: read `.agents/skills/drive/SKILL.md` through its last line first.
  Start one run (`npm run drive -- start`), pass its `--run <id>` on every command, and capture each still with
  `npm run drive -- screenshot <name>`. Read every PNG.
- Settle each colour, gap or indent claim with `query` against its token. A `chat.start` row's composer opens in vim
  NORMAL mode, so press `i` before you `type`.
- The fixture is `managers.seed` (task 14) wherever a step needs a manager and workers. Posts between sessions go
  through `chatroom.post {"from":<row id>,"to":[<title>],"kind":<kind>,"body":<text>}` and a main agent's read
  through `chatroom.read {"row":<row id>}` (task 07). A manager's worker rules change through `managers.setRules
  {"manager":<row id>,"text":<rules>}` (task 14). The fake harness calls no tool of the app's.
- **Intake ledgers stay in a scratch root.** Every `intake` write commits and pushes `main` when its root sits in a
  git work tree, so the run never touches `~/wigley-agents/domains/`. Export `DECISION_DOMAINS_ROOT=<scratchpad>/
  drive-domains` (a folder outside any git work tree, so `store-git` neither commits nor pushes) in the shell that
  runs `npm run drive -- start` and every `restart`, and in every `intake` call. Check the app's log shows its
  `intake ledgers` run listing the scratch ledger before step 14's checks.
- **Look sign-offs.** The `chatroom N` mark's tone (08), the manager card (20), the Initiatives section (13) and the
  Updates section (21, if it was built) are new looks. Their stills go to the user in the hand-off for sign-off, as
  `~/wigley-agents/deciding.md` § Asking › The user decides asks. A rejected look goes back to its task.
- **When 21 was cut**, step 15 is skipped and listed as cut in the Proof.

## Steps

**A. Checks with no app**

1. `npm run typecheck` passes.
2. `npm run lint` passes (layers, styles, changelog, boundary, oxlint, oxfmt).
3. `npm test -- src/plugins/chat src/plugins/forms src/shared/agent-forms src/plugins/managers src/plugins/chatroom
   src/plugins/workflow src/plugins/sessions src/shared` passes.
4. `npm run selftest -- --plugin managers`, `npm run selftest -- --plugin forms`, `npm run selftest -- --plugin
   workflow`, `npm run selftest -- --plugin sessions` and `npm run selftest -- --plugin demo` pass. The managers run
   includes 14's connected-row attach group.

**B. Drive run with the fake harness**

Set up: `managers.seed {"owned":2,"connected":1}`. Keep the returned row ids.

5. **The Allow prompt keeps an open form (02).** On a plain row that reports to no manager (`chat.start`, so its
   form is not held for review): `forms.openRound` with its `hostSessionId`, and type an answer into the form. Then
   `chat.askPermission` with its chat row id. The Allow prompt leads the popup. Answer it, and the form comes back
   with the typed answer intact. Capture `allow-over-form`.
6. **A turn end releases only its own forms (03).** Seeded workers are attached, so their rounds are held for the
   manager. Send the manager `fake: hold` so its turn stays open, then `forms.openRound` on `managers seed worker 1`:
   its hand-off goes into that turn. Stop the turn with the chat's stop key (the drive skill names it). Worker 1's
   form now shows on the manager row's popup for the user. Then, with the manager idle, stop its process
   (`Space b` menu, or the drive's stop route) and `forms.openRound` on `managers seed worker 2`: no turn takes that
   hand-off in, so it stays held and the popup does not show it. Capture `per-form-release`. When the fake harness
   cannot hold this order, the Proof says so and names 03's release tests as the cover.
7. **A link note leads the first message (06).** With `managers seed worker 2` idle, run `managers.setRules` on its
   manager. Send the worker a message: its first written text opens with the agent frame line and the link note before
   the typed text. Read it from the drive log or the transcript.
8. **The chatroom row mark (08).** `chatroom.post` a `question` from the manager to `managers seed worker 1`. The
   worker's row shows the `chatroom 1` mark. Capture `chatroom-mark`. After `chatroom.read` as the worker, the mark
   clears.
9. **The wake of a resting manager (07).** Stop the manager's process. `chatroom.post` a `result` from worker 1 to the
   manager: it starts the manager, and its first message carries the owed delivery. Stop it again from the user's
   side (`userStopped`): a second `result` does not start it, and the owed text leads its next turn.
10. **The manager's chat stays clean (17, 18).** `chatroom.post` a `question` from worker 1 to the manager. The
    manager's chat shows no line for the delivery, while worker 1's own chat is unchanged. Capture
    `manager-chat-clean`. Restart the app (`npm run drive -- restart`): the rebuilt transcript still shows none.
11. **The Manager flow chip (09, 11).** The manager row reads `Mg Managing · N open`, with N its open initiatives.
    Hand it a form: the chip reads Reviewing. With a form waiting on the user, it reads Waiting.
12. **The manager card (20).** Capture `manager-card`. It shows only the chevron, the title, `Mg Managing · N open`,
    Needs you while one waits, and the context line. No `Manager` or `Answers forms` tag, runtime, `N new`, size letter
    or worker count. Open the manager's hub: its header shows `Answers forms` while the switch is on, and not after it
    is switched off. Capture `hub-header`.
13. **Worker entries (10).** Each worker under the manager keeps its two-line entry, in today's order, with no
    project, and with its size letter and stage chip. A click on one opens its row. Capture `worker-entries`.
14. **Initiatives in the manager's side pane (12, 13).** In the scratch root, write
    `<root>/drive-seed/domain.json` with `manager_session` `managers seed boss` (the shape `~/wigley-agents/domains/
    README.md` gives), then `intake add` four items to `drive-seed`: one owned by `managers seed worker 1`, one with no
    owner, one `--state parked`, and one closed with `intake close`. The hub's
    Initiatives section shows the small-caps label, the worker line with its dot and chip, the `not started` line,
    and Parked · 1 and Done · 1 folded. Capture `hub-initiatives`. Change an item's state with `intake`: the section
    redraws without a restart. A non-manager's hub has no Initiatives section.
15. **Updates in the manager's side pane (21, if built).** After step 10, the newest update shows ◦ until the
    manager's turn takes it in, then ✓. Five show, then `N more`. Capture `hub-updates`.
16. **Untag (11, 18).** Untag the manager (`Space b m`). Its chip, card, sections and notice hiding go, and a later
    `chatroom.post` to it shows in its chat again.

**C. Restart and seed again (14)**

17. `managers.seed {"owned":1,"connected":1}`, then `npm run drive -- restart`. The log holds
    `dropped 1 links of rows gone since the last run`. The owned link holds.

## Proof
