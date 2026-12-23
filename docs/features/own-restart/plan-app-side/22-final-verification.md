# 22 — Final verification

Status: done
Type: Task
Wave: 8 · Depends on: 21 (it checks the whole committed run)
Plan: [plan.md](plan.md)

Files:
- none planned; a failing check is fixed in the file it names, as its own commit

Consumes:  the committed code of tasks 01–21
Produces:  nothing code reads

Decisions:
- Order: the whole-repo gates, the drive run on the fake harness, then the live swaps. A failing check is fixed at its
  cause, and the checks it could change run again.
- Drive runs follow `.agents/skills/drive/SKILL.md`. Each uses its own temp home, so the user's app, sessions and forms
  are never touched. `own-restart.on` is turned on inside the run's home only; the shipped default stays off.
- On the fake harness, call the drive action `own-restart.prepare` before each restart, after the row's first turn, and again
  after a drive `restart`. The failing-start check passes `failNextStart: true`.
- The live swaps run Claude with the user's login and spend tokens (`start --harness claude`), in the drive run's own
  sessions, never in a session of the user's. The size that triggers one is lowered through `claude-code.restartSizes`
  in the run's home, so a short conversation is enough: one swap per row below, repeated only after a fix.
- The live rows use the real `carry-over` when it is on `PATH`. When it is not, they use 19's stand-in, and the final
  result says `Not checked: the real carry-over command (not landed yet)`.
- Nothing here destroys the user's state.

GIVEN every task committed WHEN the gates and the runs below pass THEN the feature is ready to ship with its switch off.

Checks:
1. Gates: `npm run typecheck`, `npm run lint`, and
   `npm run selftest -- --plugin own-restart --plugin chat --plugin forms --plugin managers --plugin demo` — each exits
   0. A whole self-test run needs the user's word (`AGENTS.md` § Running and testing), so it stays filtered. Unit tests
   ran in `wigley:make`'s test gate.
2. Drive, fake harness, switch on, 19's stand-in:

   | Check | Kind | Why live |
   |---|---|---|
   | A row past its size takes a message: `Restarting…`, the message waits with `sends after restart`, then the line, then the message once and its reply | expected | the hook-up of six plugins on screen |
   | The line opens on a click and shows the carried text; after the drive's `restart` it is still there and still opens | expected | the look and the restore together |
   | A form left open before the swap shows on the same row after it, and its answer reaches the new conversation | expected | the popup's hook-up |
   | A swap whose new process fails: the old conversation answers the message and no line shows | low-confidence | the undo on screen |
   | The app is stopped in the middle of a swap and started again: one conversation, the message once | low-confidence | a real process and a real quit, which the tests fake |
   | The resume list after a swap: one entry, opened with the earlier chat above | expected | the user's own pick |

3. Drive, `--harness claude`, sizes lowered:

   | Check | Kind | Why live |
   |---|---|---|
   | A worker row restarts by size with a form open: the note turn leaves nothing in Chat, the old process ends inside its wait with no forced kill in the log, the new one answers knowing the last request | expected | Claude's real stream and exit |
   | A manager row restarts with a worker form held: its first turn holds the decisions once and names the form | expected | the pins and the prefix in a real conversation |
   | `/restart` typed on a row past its size swaps once and compacts nothing | low-confidence | two gates on one path |
   | During the note turn no tool runs and the interrupt after the reply does not show as a stop by the user | low-confidence | the timing of Claude's Stop hooks, which no fixture proves |

4. Switch off, fake harness: a row past its size takes a message as today, and the log holds no `carry-over` line.

Dropped, each pinned by a test and not repeated live: the sixteen form cases (20), each row of the Quit and recovery
table (16), a manager's seven first-turn cases (12), each listener (13), every failure of the four calls (14), the
triggers and the failure count (17).

Tests:     none new (verification only)
Done when: every check passes, or is named in the final result's `not checked` part with its reason
Commit:    only for a fix a check forced, one commit per fix

## Proof

Commit ce0324e3d · proof: fake harness and real Claude (tool 2451591c9, wigley 5.6.1): by size and by /restart, open form answered, manager with a worker form held, app restart and hard kill mid-swap, resume list, switch off; re-run after the fixes: Sonnet kept, go-on as an app note, pane kept after an app start, before size after a hard kill (79k to 37k). Dropped: none · concerns: a plain /restart under the size limit still loses a typed model, as on main
