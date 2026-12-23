# 10 — Final verification

Status: done
Type: Task
Wave: 6 · Depends on: 09 (it runs after every fix)
Plan: [plan.md](plan.md)

Run by `wigley:make` after its test gate. Typecheck, lint and the picked tests run plainly, with no pipe, so each exit code
shows.

**Setup.** A scratch ledger root made by `intake add` with `DECISION_DOMAINS_ROOT` set to a temp folder, and a drive run
with the same variable and `MANAGERS_DRIVE_REAL_INTAKE=1`. Check that the run's writer sees that root before the first
card write: `intake show scratch --json` from the drive's environment lists only the scratch cards. No live ledger is
read or written.

| # | Check | Tag |
|---|---|---|
| 1 | The self-test: `npm run selftest -- --plugin managers` | expected |
| 2 | A session with no manager reports a plan folder a scratch card names: the card shows In progress with that session | low-confidence: the first link of an unmanaged row, through the real workflow signal |
| 3 | Closing that session: the card moves to Next with its stopped line, and `intake show` gives the same `note` | low-confidence: close events, the mail read and the unlink meet only live |
| 4 | Resuming the session check 3 closed: the card is In progress again with the new row, and `intake show` lists that row | low-confidence: the closing row is gone before its close events, which a fake can hide |
| 5 | An ask card for two cards in different scratch ledgers shows its target and `For:` with both titles, from real reads | expected |
| 6 | The rendered list against the signed-off look: Needs you, In progress, Next, at 2292x1329 points, 2x | expected |

**Dropped**, each held by a test:

- order of the hand-off's writes: `start.test.ts`, task 08
- folder matching: `plan-folders.test.ts`
- install auto-close, which a drive run never does since `appBuild` is null there: `install-asks.test.ts`, `start.test.ts`
- the cards block's text: `cards-block.test.ts`

Not checked: an installed app closing a real install card. The first install after this lands shows it.

## Proof

Commit 5c7a86ba6 · proof: self-test passed; in a drive run on scratch ledgers: a reported plan folder linked a user-started session and the card went In progress; Cmd+W moved it to Next with the line intake show holds; Recently closed resumed it under the new row, in progress; one ask card named two cards of two ledgers; Needs you, In progress and Next match the mock text at 2292x1329, 1x pixels. Dropped: hand-over order, folder matching, install auto-close, cards block text, each held by a test · concerns: a card given its plan after the session reported links only on the next report, as task 07 records
