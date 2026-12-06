# 10 — Docs and doc re-read

Status: done
Type: Batch
Rung: standard · doc-only task written against committed code
Wave: 5 · Depends on: 02 (docs describe its code), 03 (docs describe its code), 04 (docs describe its code), 05 (docs describe its code), 06 (docs describe its code), 08 (docs describe its code)
Plan: [plan.md](plan.md)

Files (app):
- `agent-plugin/skills/forms/SKILL.md`
- `agent-plugin/scripts/relay/README.md`
- `AGENTS.md`
- `DESIGN.md`
- `docs/features/plugin-framework/design.md`
- `docs/features/layouts/design.md`
- `docs/features/factory/design.md`
- `docs/features/followups.md`
- `docs/keymap.md`
- `CHANGELOG.md`
Files (ai):
- `wigley-agents/tools/decision/README.md`
- `wigley-ai-marketplace/plugins/wigley/scripts/factory/README.md` (the pick-key line, item 6)
Consumes:  the committed code of 01–06 and 08
Produces:  every doc names the `memory_review` kind and the Factory tab's Memory Review card as the code builds them
Decisions: docs are written after the code (plan.md § Docs written ahead) · the forms skill is the one home for how an agent writes a Memory Review item · each doc goes through `wigley:writing-for-agents`

Items:

1. **Forms skill** (`agent-plugin/skills/forms/SKILL.md`): add `memory_reviews` to the description, to "A form is one batch of …", to the list of item lists and to when to use each. Add a section `## Memory reviews` after `## Notices`: when to send one (a recorded rule that looks stale, one record per item), each field and its rule from plan.md's table, the fixed choices, and the result's `record` and `verdict`. The question-context rule in § Every item applies to `intro`. Add a line to the contents list.
2. **Relay README**: the item lists (~:56-61), the use-each guidance (~:183-193) and the result arrays (~:307-309) name `memory_reviews`; the needs_manual_open payload matches task 04's change; the line that lists the empty arrays `needs_manual_open` and `no_round` return (~:421) adds `memory_reviews`. Every round result now carries `memory_reviews: []` when the round has none; say so where the result shape is described.
3. **AGENTS.md**: "An item kind" (~:1182-1197) names `memory_review` as a forms kind outside `BuiltInItemKind`; "A forms layout" (~:1404-1422) says the kind draws through `cards.kinds.memory_review`; the forms and factory plugin maps name the new modules; the shared UI primitives name `memoryReviewCard`.
4. **DESIGN.md**: § Primitives gains `memoryReviewCard` beside `FindingCard`; the Factory look (~:670-700) names the Memory Review card for decisions-review proposals and its four decisions.
5. **plugin-framework design.md** (~:399-406) and **layouts design.md**: replace "three named cards" wording where the new kind makes it untrue.
6. **factory README** (ai, `wigley-ai-marketplace/plugins/wigley/scripts/factory/README.md` ~:774): the pick-key format `<q|f>` becomes `<q|f|m>` (task 06's `m` mark).
6b. **factory design.md**: the walk and card section (~:140-162) and apply (~:164-187) name the `memory_review` candidate field and the decisions `rule_keep`, `rule_discard`, `rule_replace`. Fix these sentences: "Approve, Reject and Keep watching save the decision…", "the findings card, the one shape every factory … takes", and "a card takes approve, reject and keep". § Keys (~:215-220) adds `r` Replace on a Memory Review card and the meaning of `a`/`x`/`w` there (Keep, Discard, Later).
6c. **keymap.md** (~:135-137): the Factory keys add `r` Replace on a Memory Review card, and `a`/`x`/`w` read Keep, Discard and Later on that card.
7. **followups.md**: remove the item "ask_round names three kinds" (~:472-474), closed by task 02.
8. **CHANGELOG.md**: one line under `## Unreleased` › Added: "Stale-rule reviews arrive as Memory Review cards, in forms and in the Factory tab, with Keep, Discard and Replace."
9. **decision README** § Review: the weekly review's proposals draw as Memory Review cards; the user's Keep, Discard and Replace map to `review --result pass`, `withdraw` and a superseding `decide`.
10. **Re-read**: read every doc this task and tasks 03 and 08 changed (in the ai repo: `wigley-ai-marketplace/plugins/wigley/scripts/factory/README.md`, `wigley-agents/factories/decisions-review/prompt.md`, `wigley-ai-marketplace/plugins/wigley/skills/factory/apply.md` and `wigley-ai-marketplace/plugins/wigley/skills/factory/card.md`) line by line against the committed code. Fix each stale line.

Tests:     none (docs)
Done when: each item above is written; `grep -rn --exclude-dir=memory-review "three named cards\|mix of the three" /Users/jonathonwigley/Documents/wigley-ai-gui/AGENTS.md /Users/jonathonwigley/Documents/wigley-ai-gui/docs/features /Users/jonathonwigley/Documents/wigley-ai-gui/agent-plugin` prints nothing. (layouts design.md holds no such line today; item 5's layouts half may find nothing to change.)
Commit:    one commit per repo: "Docs: Memory Review item kind and Factory card"

## Proof

Commit 43160d5ea · proof: diff read in both repos (app 43160d5ea, ai 71589ad20); done-when grep empty; tool-definitions no longer says 'mix of the three' · concerns: ai README now documents memory_review.rule as str|null while FactoryMemoryReview.rule is string (review); DESIGN.md says the Memory Review card draws 'under the same title and kind line' though layout.js draws no h2 for it
