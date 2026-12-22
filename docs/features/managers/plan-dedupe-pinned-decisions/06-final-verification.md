# 06 — Final verification

Status: done
Type: Task
Wave: 3 · Depends on: 05
Plan: [plan.md](plan.md)

Checks (run by `wigley:make` after its test gate):

1. Expected — the measured saving, for the final result: for each domain, bytes of `decision show <d> --brief
   --qualified` (today's post-compaction pin) against `decision show <d> --own --not-kind process --brief --qualified`
   summed over its chain's nodes with `--passed-down` on ancestors (the new pin); and `decision show <d>` against
   `decision show <d> --not-kind process` (a manager's start run). Plan-time figures, re-verify: post-compaction pin
   hermes 35.7 KB → ~7.7 KB, software-factory-work 30.0 KB → ~0.6 KB, auri-engine 30.4 KB → ~9.4 KB; start run hermes
   74 KB → ~20 KB, software-factory-work 57 KB → ~2 KB, auri-engine 71 KB → ~31 KB.
2. Expected — the mirror: 04's GIVEN, re-run once after 05.
3. Low-confidence (needs the installed build) — a worker started after install shows per-node `Decisions in force`
   blocks, and a manager's next compaction shows a `decisions-pinned` event without process records. Not checked by
   the run: needs `install` of the new Auri build, named on the result's `You need to:` line.

Dropped: the per-node event body and note block order — 02's and 03's tests pin them.

## Proof

Commit none · proof: pin bytes per domain re-measured (software-factory-work 30.3 KB to 0.6 KB after compaction, 57.2 KB to 1.9 KB start run; hermes 36.0 to 7.6, start 74.0 to 20.3; auri-engine 30.6 to 9.5, start 71.1 to 31.1); 04 GIVEN re-run after 05: 320 ids, 0 missing, 0 duplicates; installed-build check not run (needs install) · concerns: none
