# 09 — Final verification

Status: not started
Type: Task
Wave: 6 · Depends on: 08 (it runs after every fix)
Plan: [plan.md](plan.md)

Run by `wigley:make` after its test gate. Typecheck, lint and the picked tests run plainly, with no pipe, so each exit code
shows.

**Setup.** As `plan-card-links` task 10: a scratch ledger root in `DECISION_DOMAINS_ROOT`, and `MANAGERS_DRIVE_REAL_INTAKE=1`. The run's writer
is checked to see that root before the first settle. No live ledger is read or written.

| # | Check | Tag |
|---|---|---|
| 1 | The self-test: `npm run selftest -- --plugin managers` and `-- --plugin mailbox` | expected |
| 2 | A call of `settle_card` through the drive's tool endpoint meets one of two lines: the card keeps the other, Needs you shows the ask with `For:` | low-confidence: the first direct writer call from a tool, against the real program |
| 3 | A second card's settle owing the same install: Needs you still shows one card, its `For:` with both titles | expected |

**Dropped**, each held by a test:

- the refusals of a closing result: `result-cards.test.ts`, `start.test.ts`, task 06
- the joined text: `settles.test.ts`
- a repeated key: `board-writer.test.ts`

## Proof
