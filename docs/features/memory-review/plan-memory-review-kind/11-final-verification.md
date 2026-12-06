# 11 — Final verification

Status: done
Type: Task
Wave: 5 · Depends on: every other task
Plan: [plan.md](plan.md)

`wigley:make` runs this task once, in its live session, after its test gate. Every check runs in a dev drive run
(`/Users/jonathonwigley/Documents/wigley-ai-gui/.agents/skills/drive/SKILL.md`), never an installed build. A new
item kind changes the `ask_round` schema, which a session reads at its start (AGENTS.md Dev quirk ~:1683), so each
agent-side check uses a session started after the build.

Risk tier: a new item kind on the shared forms path and a new Factory decision path. Checks:

1. **Form round trip** (expected): a drive-run session sends `ask_round` with two `memory_reviews` items (one with
   `replacement`) and one question. The look-checks and recall hooks run on it with no error (tasks 04's runtime
   check). The rail shows the Memory Review items between findings and questions with
   prefix `M`. Keys 1–3 pick; key 3 does nothing on the item without `replacement`. Submit. The result holds
   `memory_reviews` entries with `record`, `verdict` and `choice_text`.
2. **Bad item refused** (expected): an item with `recommend: 3` and no `replacement`, and an item with `record`
   `D7`, are each refused with an error that names the field.
3. **Manager review** (low-confidence: the settle path special-cases kinds by id): a worker form holding a Memory
   Review item reaches its manager; `pass_round` changes its `recommend`; a second form is settled by the reviewer;
   the user's view shows the Decided notice with the pick text.
4. **Factory tab** (expected): a decisions-review candidate fixture with `memory_review` draws the Memory Review
   card with Keep, Discard, Replace and Later; a candidate without `replace` wording shows no Replace; a general
   watch candidate still draws the general card. Reach the fixture through the Factory demo step (or the self-test
   session), where it is a held sample. Pick Discard with a reason and Apply: the run ends `apply done N of N` with
   `sample: nothing applied`. The decisions file entry (`rule_discard` and the reason) is pinned by task 08's
   `decisions.test.ts`; no drive run applies to a live ledger record.
5. **Look** (expected): the form card and the Factory card match the signed-off render of task 07.

Dropped: field validation cases pinned by task 02's parse tests; card block order pinned by task 01's tests.

## Proof

Commit a954c860e · proof: drive run mr-final at 59bf3dd2d: 1 round trip (rail F1 M1 M2 1, key 3 inert without replacement, result records/verdicts/choice_text; look-checks hook allow and deny; long word wraps) PASS; 2 bad recommend and record refused naming the field PASS; 3 live via relay as boss: answer_round refused up front, settle refused, pass_round recommend change shown, Next line drops answer_round PASS; 4 Factory demo: general card, D13 no Replace, D14 Replace, confirm Discard and Later groups, apply done 2 of 2 tagged discard rule / later PASS; 5 form cards match sign-off renders, Factory card matches in block order and accents PASS · concerns: Factory card shows a meta line where the reference had a kind chip, and the record chip and Possibly stale share a row at live width; apply log line for Later says keep
