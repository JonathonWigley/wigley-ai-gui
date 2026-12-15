# 09 — Final verification

Status: done
Type: Task
Wave: 5 · Depends on: 01, 02, 07
Plan: [plan.md](plan.md)

`wigley:make` walks these in its live session after its test gate. Risk tier: the change rewires every app write to
the board and a stored ledger format; the suite pins each rule, so the live run covers only the hook-up the suite
cannot see.

Setup: a scratch domains root with one domain whose charter's `manager_session` is `managers seed boss` (the drive
app's manager title, `DRIVE_MANAGER_TITLE` in `main/drive-actions.ts`), and a scratch `bin` folder holding a link
named `intake` to the ai worktree's `wigley-agents/tools/intake/intake`. Every drive `start` and `restart` takes the
prefix `MANAGERS_DRIVE_REAL_INTAKE=1 DECISION_DOMAINS_ROOT=<scratch root> PATH=<scratch bin>:$PATH` (`start.ts`
around lines 168 and 258-268: without the switch a drive run uses the fixture's stand-in intake), so the app runs the
branch's tool against scratch ledgers, never the user's. Drive the app with the `drive` skill
(`.agents/skills/drive/SKILL.md`); before check 1, confirm the app's log holds `drive: real intake on <scratch root>`.
When the drive app cannot take that environment, each check below that needs it goes under `Not checked:` in the
result.

Checks:

1. **Expected — a worker's link lands while the read lags (the reported bug).** In the drive app, a manager routes a
   captured card with `intake update … --route worker` and starts a worker on it at once (`managers.seed` or the
   drive actions); `intake show <domain> --json` then names the worker's row in the card's `rows`, written by the
   app's `link` run. Low-confidence: wired across three modules with no live test before.
2. **Expected — Needs you shows two reasons on one card.** The app clears an `answer`, `review` or `input` mark no
   source of its own wants, so set one reason by hand as a kind the app does not hold (`intake update … --waits
   install "Auri x.y.z" --actor app`) and the other through an app source: a worker linked to the card with a form
   open (`answer`). The manager's hub draws both tags and both quiet lines as signed off in 06. Capture the group cropped tight at the live
   window size.
3. **Low-confidence — a refused move reaches the manager.** Drop a scratch card a worker is linked to (`intake drop`),
   then end that worker with a pushed result (or call the close path the drive actions expose): the manager's
   Messages section shows one `card-refused` message naming the card and the reason, and no Finished notice posts.
4. **Low-confidence — the board survives an app restart mid-want.** With a worker's form open on a card (`answer`
   wanted), quit and relaunch the drive app: the card still waits on `answer` after the first read, and closing the
   form clears it.

Dropped (a test pins each): repeat writes unchanged (01 `test_unchanged_writes_print_and_commit_nothing`), renumber
mapping (01 `test_since_renumber_maps_the_id_forward`, 07 `a failed turn start, then a read renumbering its card`), legacy waits fold (02),
not-yet retry (04, 07), the completion notice order (05), the reset list's fresh read (05, 07).

## Proof

Commit 97f3495d4 · proof: Live drive run on the real intake over a scratch domain: check 1 passed (a launched worker's link landed, card in progress with its row); check 2 passed (Answer and Install tags on one card, 3 workers sharing it); check 3 partial (a dropped card gets no Finished line and no close; the refused path was not reached live); check 4 not checked (the fake harness drops forms across a restart) · concerns: none
