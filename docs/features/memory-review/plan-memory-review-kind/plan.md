# Memory Review item kind — plan

Feature: Memory Review card · Implements: none · Ticket: none (intake managers/I7, was auri-engine/I88)
Target: `main` of wigley-ai-gui and `main` of the `ai` repo · Written: 2026-12-06

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A stale recorded rule reaches the user as one **Memory Review card**, in a form and in the Factory tab. The card
shows the title `Memory Review: <short rule name>`, a summary, an intro that says what the rule is about, the rule
in the user's own words, a list of evidence (each item with a bold lead), an If discarded block, optional proposed
new wording, sources and the record id. Every card offers the same fixed answers: **Keep**, **Discard**, and
**Replace** (only when the card carries proposed wording). One card holds one record.

## Architecture

Systems touched:

- **Shared page UI** (wigley-ai-gui `src/shared/page/ui/`, `src/shared/page/layout-host/`): a new primitive
  `memoryReviewCard`, exposed on the base kit beside `findingCard`. Both the forms kind and the Factory tab call it.
- **Forms plugin** (wigley-ai-gui `src/plugins/forms/`): a new item kind `memory_review`, registered from forms'
  own `BUILT_IN_KINDS` and `BUILT_IN_PAGE_KINDS`, with an id outside `BuiltInItemKind` (route (a): it draws through
  `cards.kinds.memory_review`, so the `LayoutCards` contract every user layout types against does not change).
- **Out-of-app forms readers** (wigley-ai-gui `agent-plugin/scripts/`; `ai` repo marketplace retro): they learn
  the new `memory_reviews` / `memory_review_answers` keys.
- **Factory plugin** (wigley-ai-gui `src/plugins/factory/`): a candidate that carries a `memory_review` object
  draws in `memoryReviewCard`, with the decisions Keep, Discard, Replace and Later.
- **Factory scripts and the decisions-review factory** (`ai` repo: `wigley-ai-marketplace/plugins/wigley/scripts/factory/`,
  `wigley-ai-marketplace/plugins/wigley/skills/factory/`, `wigley-agents/factories/decisions-review/`): the
  ledger takes the Memory Review fields, the report reads the rule's words from the decision ledger, and the apply
  step maps the three new decisions to `decision` commands.

## Preconditions

Each is re-run by `wigley:make` at preflight.

- wigley-ai-gui `main` equals `origin/main`: `git -C /Users/jonathonwigley/Documents/wigley-ai-gui status -sb`
  shows `## main...origin/main` with no ahead/behind (checked 2026-12-06, tip `347a9fbcb`).
- No plugin outside forms calls `registerKind`: `grep -rn "registerKind" /Users/jonathonwigley/Documents/wigley-ai-gui/src --include=*.ts | grep -v "plugins/forms/"`
  prints only test support (checked 2026-12-06).
- `BuiltInItemKind` is `'notice' | 'finding' | 'question'`: `grep -n "BuiltInItemKind =" /Users/jonathonwigley/Documents/wigley-ai-gui/src/plugins/forms/contract.ts`.
- Rail orders today: finding 10, question 20, notice null:
  `grep -rn "railOrder:" /Users/jonathonwigley/Documents/wigley-ai-gui/src/plugins/forms/page/kinds/`.
- `CARD_KEYS` in `ledger.py` is the fixed tuple of 11 keys:
  `grep -n "CARD_KEYS" /Users/jonathonwigley/Documents/ai/wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py`.
- No decisions-review proposal exists yet: `/Users/jonathonwigley/wigley-agents/factories/decisions-review/ledger/candidates/`
  is absent or empty.
- `FactoryDecision` is `'approve' | 'reject' | 'keep' | 'revert'`:
  `grep -n "FactoryDecision" /Users/jonathonwigley/Documents/wigley-ai-gui/src/plugins/factory/contract.ts`.
- `decision show <domain> --own --json` prints a JSON array of records with `id`, `decision` and `words`:
  `decision show managers --own --json | python3 -c "import json,sys; r=json.load(sys.stdin)[0]; print(sorted(r))"`.

## Docs written ahead

None. Every doc this plan changes describes the new kind and card, and the user's wigley repos go live on `main` at
once, so the docs are written after the code, in task 10, and re-read there against the committed code
(`wigley:writing-for-agents` § Doctrine before code).

## Mandatory Reads

- `/Users/jonathonwigley/Documents/wigley-ai-gui/AGENTS.md` (read through its last line; sections "An item kind",
  "A forms layout", the forms and factory plugin maps)
- `/Users/jonathonwigley/Documents/ai/wigley-ai-marketplace/AGENTS.md`
- `/Users/jonathonwigley/wigley-agents/WigleyRepos.md` (commit and push route for both repos)
- `/Users/jonathonwigley/Documents/wigley-ai-gui/DESIGN.md` § Primitives and the Factory look (`:670-700`)
- The two code maps this plan rests on, in this folder: [`kind-map.md`](kind-map.md) (forms item kinds) and
  [`factory-card-map.md`](factory-card-map.md) (Factory tab cards and the decisions-review factory). Line numbers
  in them were read on 2026-12-06.

## Design Overview

After-state flow:

```
agent ── ask_round { memory_reviews: [ … ] } ──► forms main: memoryReviewKind.parse
                                                   │
                                                   ▼
                                    forms page: memoryReviewPageKind ──► default layout cards.kinds.memory_review
                                                                              │
                                                                              ▼
                                                              kit.memoryReviewCard(card, input)  + Keep/Discard/Replace
answers ◄── collect_last_round { memory_reviews: [ {record, verdict, choice, choice_text, …} ] }

decisions-review run ── ledger.py card-fields (rule_name, intro, evidence, if_discarded, replacement)
report.py report ── reads the record's words from `decision show <domain> --own --json`
     ──► factory.report/2 candidate.memory_review ──► Factory page cardOf ──► layout card part ──► kit.memoryReviewCard
user Keep / Discard / Replace / Later ──► decisions file (rule_keep | rule_discard | rule_replace | keep)
     ──► /wigley:factory apply ──► decisions-review § On approve ──► decision review | withdraw | decide --supersedes
```

**Decisions** (from the user's forms, rounds 1796578888-3df68482 and 1796579347-00d25b4f, and the Decided notices
shown in them):

- D-a. A built-in item kind with a field per part, not a layout that parses markdown headings (user, form 1).
- D-b. The weekly decisions review's Factory-tab proposals draw in the same card (user, form 1).
- D-c. Fixed answers on every card: Keep, Discard, and Replace with the proposed wording; one record per card
  (user, form 2).
- D-d. One shared drawing primitive, `memoryReviewCard`, beside `findingCard`; both callers use it (Decided:
  locality).
- D-e. Forms registers the kind from its own built-in arrays with an id outside `BuiltInItemKind` (Decided: the
  layout contract stays unchanged).
- D-f. The card shows the parts of the approved Factory style: rule, evidence, If discarded. There is **no If kept
  field** (Decided: the approved render never drew it, and the user's ask named only these). Evidence draws one row
  per item with its bold lead.
- D-g. The Factory report reads the rule's words and decision text from the decision ledger at report time; the
  factory never copies them (Decided: one truth).
- D-h. Managers review the kind like a question: `pass_round` may change `recommend` and `rationale`, a reviewer may
  settle it, and it carries the `research` field under the same rule as questions (Decided).
- D-i. Every forms reader learns the kind: look-checks, recall hook, relay `not_started`, retro (the look-critic record reads only look questions and needs no change);
  and `askRoundDescription` lists the registered kinds instead of naming three (Decided; closes the follow-up at
  `docs/features/followups.md` "ask_round names three kinds").
- D-j. The five trial layouts `memory-review-{finding,factory,callout,compare,hub}` in
  `/Users/jonathonwigley/.config/wigley-ai-gui/layouts/forms/` are deleted once the built card ships (Decided: run-made,
  nothing else uses them).
- D-k. The user signs off the look on the first real render (task 07), before the Factory tab work (task 08) and
  before review (Decided, per `deciding.md` new-look rule).

**Out of scope:**

- The `wigley:factory review` path for a host with no app (it sends a forms question whose context is
  `report.py card` html). It keeps its general card (Decided: no host without the app reviews decisions today).
- Stale-rule questions already sent as plain questions; nothing converts them.
- Proposals of other factories: only a candidate that carries `memory_review` draws the new card.

## File Structure

Shared names (more than one task uses them; written here verbatim):

**Kind wire** (task 02 produces; 03, 04, 05, 06, 10 consume):

- kind id `memory_review`; `argsKey` `memory_reviews`; `bodyKey` `memory_review_answers`; `resultKey`
  `memory_reviews`; `noun` `memory review`; `answerable` true; `fingerprintJoinsWhenEmpty` false.
- Item fields (snake_case on the wire):

  | Field | Type | Required | Rule |
  |---|---|---|---|
  | `title` | string | yes | the short rule name; the card heads it `Memory Review: <title>` |
  | `summary` | inline markdown | yes | one or two sentences: what is asked |
  | `intro` | markdown | yes | what the rule is about and where the user meets it |
  | `rule` | markdown | yes | the rule in the user's own words |
  | `evidence` | array of `{lead, text}` | yes, 1 to 9 items | `lead` plain string, 1 to 32 chars; `text` inline markdown |
  | `if_discarded` | markdown | yes | what changes for the user if the record goes |
  | `record` | string | yes | matches `^[a-z0-9][a-z0-9-]*/D[1-9][0-9]*$` (`managers/D7`) |
  | `replacement` | markdown | no | proposed new wording; present ⇔ choice 3 exists |
  | `sources` | markdown | no | drawn folded, like a finding card's Sources |
  | `recommend` | integer | yes | 1, 2, or 3 (3 only with `replacement`) |
  | `rationale` | string | yes | why the recommended choice |
  | `research` | object | as for questions | same shape and same required rule as a question's `research` |
  | `layout` | string | no | as for every item |

- Fixed choices, in this order: 1 `Keep`, 2 `Discard`, 3 `Replace` (only with `replacement`). Choice lines shown on
  the card: `Keep the rule as recorded.`, `Discard the rule.`, `Replace it with the proposed wording.`
- Result entry: the shared `answerResult` shape (`index, title, status, choice, choice_text, took_recommendation,
  notes?, dont_ask?, dont_ask_reason?`), plus `record` (the item's record) and `verdict`: `"keep" | "discard" |
  "replace"` when answered, absent otherwise. `choice_text` is the bare label (`Keep`, `Discard`, `Replace`).
- Page: `railOrder` 15 (between findings 10 and questions 20); `railPrefix` `M`.
- Shared kind file `src/plugins/forms/memory-review.ts` (forms root, beside `item-kinds.ts`, so main and page both
  import it; page code never imports `main/`). Task 02 creates it; 05 consumes it:
  - `MEMORY_REVIEW_KIND_SPEC: ItemKindSpec` (outside `BUILT_IN_KIND_SPECS`, which stays keyed by `BuiltInItemKind`)
  - `MemoryReviewVerdict`, `MemoryReviewEvidence`, `MemoryReviewChoice`
  - `interface MemoryReview`: the fields above in wire snake_case (`if_discarded`); an absent `replacement` or
    `sources` parses to `null`
  - `MEMORY_REVIEW_CHOICES` (the three rows: label, line, verdict) and `memoryReviewChoices(item)` (two rows when
    `replacement` is null, three otherwise)
  - `contract.ts` and `item-kinds.ts` do not change.
- Registration order, in main's `BUILT_IN_KINDS` and the page's `BUILT_IN_PAGE_KINDS`: notice, finding,
  memory_review, question.
- Every round payload gains `memory_reviews: []` when the round has none (`roundPayload` writes every registered
  kind).
- Preview: `src/plugins/forms/main/preview/preview-round.ts` gains one `memory_reviews` sample with `replacement`
  (task 05).

**Shared primitive** (task 01 produces; 05 and 08 consume):

- `export function memoryReviewCard(input: MemoryReviewCardInput, deps: MemoryReviewCardDeps): HTMLElement` in
  `src/shared/page/ui/memory-review-card.ts`, with `memory-review-card.css`. `MemoryReviewCardDeps { inlineMarkdown,
  markdown }` hands in the renderers, as `questionCard(input, deps)` does.
- `export interface MemoryReviewCardInput { name: string; summary: string; intro: string; rule: string;
  evidence: { lead: string; text: string }[]; ifDiscarded: string; replacement: string | null; record: string;
  sources: string | null }` in `src/shared/page/layout-host/kit.d.ts` (beside `FindingCardInput`).
- `memoryReviewCard(parent: HTMLElement, input: MemoryReviewCardInput): HTMLElement` on the base kit
  (`kit.d.ts` `BaseKit`, implemented in `base-kit.ts` beside `findingCard`).
- The card draws no choices: each caller draws its own answer controls under it.
- Look target, in this folder's `look-target/`: the approved render `style2-factory-d4.png`, the trial layout that
  drew it (`layout.js`, `layout.css`), and the Factory tab card it follows (`ref-factory.png`).

**Factory wire** (task 03 produces; 08 consumes):

- `factory.report/2` stays; a candidate gains an optional `memory_review` object:
  `{ title, summary, intro, rule, evidence: [{lead, text}], if_discarded, record, replacement: string | null,
  sources: string | null }` (snake_case, the same meaning as the kind's fields). It is on every candidate, `null` when
  absent. On this path `title`, `summary`, `intro`, `if_discarded` and each evidence `text` are one line of inline
  markdown (the ledger's `card-fields` refuses a line break); `rule`, `replacement` and `sources` can run to several
  lines. When report.py cannot build it, the report adds the blocker `memory review unreadable in <slug>: <reason>` and
  the general card draws.
- Factory keys on a Memory Review card: `a` saves `rule_keep`, `x` saves `rule_discard`, `w` saves `keep` (Later), and
  a new command `factory.replace` on key `r` saves `rule_replace`.
- New `CARD_KEYS` in `ledger.py`: `rule_name`, `intro`, `evidence`, `if_discarded`. `evidence` is a JSON array of
  `{lead, text}`; the others are strings. `replacement` is no card key: report.py derives it from a `supersede`
  draft's `--decision`, so Replace shows only the wording apply runs.
- `FactoryDecision` gains `rule_keep`, `rule_discard`, `rule_replace`. A Memory Review card offers exactly those
  three plus the existing `keep`, labelled **Later**. `rule_replace` is offered only when `replacement` is non-null.
- Apply mapping (decisions-review § On approve):
  - `rule_keep` → `decision review <domain> <id> --result pass --note "<reason, else: kept in the Factory tab>"`
  - `rule_discard` → `decision withdraw <domain> <id> --why "<reason, else: discarded in the Factory tab>" --words "<reason, else: discard>" --source "Factory tab <date>, decisions-review card <slug>"`
  - `rule_replace` → the draft's supersede `argv` with `--words` and `--source` added as today.

**Files:**

| Repo | Path | Change | Task |
|---|---|---|---|
| app | `src/shared/page/ui/memory-review-card.ts`, `.css`, `.test.ts` | create | 01 |
| app | `src/shared/page/layout-host/kit.d.ts`, `base-kit.ts`, `base-kit.test.ts` | modify | 01 |
| app | `src/shared/page/layout-host/memory-review-card.test-d.ts` | create | 01 |
| app | `src/plugins/forms/main/kinds/memory-review/` (format, tests) | create | 02 |
| app | `src/plugins/forms/memory-review.ts`, `main/kinds/research-field.ts` | create | 02 |
| app | `src/plugins/forms/main/kinds/formats.ts`, `kinds/fields.ts`, `kinds/question/question-format.ts`, `main/tool-definitions.ts`, `main/forms-tools.golden.txt`, `main/round.ts` (settle refuses `action` outside findings), `main/research-required.ts`, `main/review.ts`, tests incl. `review.test.ts`, `round-type.test.ts`, `confirm.test.ts`, `preview/layout-preview.test.ts` | modify | 02 |
| app | `src/plugins/forms/main/preview/preview-round.ts` | modify | 05 |
| app | `src/plugins/forms/page/kinds/memory-review/` (page kind, card input, tests) | create | 05 |
| app | `src/plugins/forms/page/kinds/formats.ts`, `src/plugins/forms/layouts/layout.d.ts`, `layouts/default/layout.js`, `.css` | modify | 05 |
| app | `agent-plugin/scripts/look-checks/looks.py`, `look-checks/README.md`, `recall/hook.py`, `recall/README.md`, `relay/relay.py`, their tests | modify | 04 |
| app | `src/plugins/factory/contract.ts`, `page/factory-model.ts`, `page/factory-view.ts`, `manifest.ts`, `keymap.ts`, `layouts/default/layout.js`, `layouts/layout.d.ts`, `main/decisions.ts`, `main/selftest-fixture.ts`, tests | modify | 08 |
| ai | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py`, `report.py`, `README.md`, `tests/test_ledger.py`, `tests/test_report.py` | modify | 03 |
| ai | `wigley-agents/factories/decisions-review/prompt.md`, `wigley-ai-marketplace/plugins/wigley/skills/factory/apply.md`, `card.md` | modify | 03 |
| ai | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py`, `retro/manager_checks/turns.py`, `retro/answers.py` (docstring), `factory/session_scrub.py`, `retro/tests/manager_fakes.py`, their tests | modify | 06 |
| app | docs: `agent-plugin/skills/forms/SKILL.md`, `agent-plugin/scripts/relay/README.md`, `AGENTS.md`, `DESIGN.md`, `docs/features/plugin-framework/design.md`, `docs/features/layouts/design.md`, `docs/features/factory/design.md`, `docs/features/followups.md`, `CHANGELOG.md` | modify | 10 |
| ai | docs: `wigley-ai-marketplace/plugins/wigley/scripts/factory/README.md` (report contract part is 03's), `wigley-agents/tools/decision/README.md` § Review | modify | 10 |

Boundary rules: the shared primitive knows nothing of forms or factory; forms and factory each map their own data to
`MemoryReviewCardInput`. The Factory page never imports forms code.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 05 → 07 → 08 → 10

### Wave 1
- [x] [Shared memoryReviewCard primitive](01-shared-card.md)
- [x] [Forms main kind memory_review](02-forms-main-kind.md)
- [x] [Factory ledger, report and decisions-review prompt](03-factory-scripts.md)
- [x] [Out-of-app forms readers in the app repo](04-app-readers.md)
- [x] [Retro readers in the ai repo](06-retro-readers.md)

### Wave 2
- [x] [Forms page kind and default card](05-forms-page-kind.md) — after 01, 02

### Wave 3
- [x] [Look sign-off on the first real render](07-look-sign-off.md) — after 05

### Wave 4
- [x] [Factory tab Memory Review card](08-factory-tab.md) — after 01, 03, 07

### Wave 5
- [x] [Remove the trial layouts](09-remove-trial-layouts.md) — after 05, 07
- [x] [Docs and doc re-read](10-docs.md) — after every code task
- [x] [Final verification](11-final-verification.md)

## Run log

Review base: d7ab3bce2

### Groups
- 06 · standard · e8ebdf983 · diff read: MEMORY_REVIEW, MEMORY_REVIEW_CHOICES and kind_of_item memory_review present in picks.py; pick_key m mark; Python, no compile; tests wait for the gate · concerns: fixed labels passed as a labels parameter to _choice_pick/_choice_label; extra test test_memory_reviews_count_toward_the_item_cap
- 04 · standard · 2d67e5737 · diff read: ITEM_FIELDS pinned tuple, _field_texts, Memory review section line and ITEMS_CUT, relay memory_reviews [] present; Python, no compile; tests wait for the gate · concerns: recall sections now (label, title, hits); non-dict questions skipped in recall (was fail-open); test_relay.py ~377 asserts findings only, fixture covers memory_reviews
- 03 · hard · 52225a072 · diff read: CARD_KEYS gain rule_name, intro, evidence, if_discarded; report memory_review field, decision_records, supersede_wording; prompt.md On approve mapping present; Python, no compile; tests wait for the gate · concerns: rule may be null on a malformed record (task 08 may block); failures cached per report; card.md § Fields does not list the new keys; decision_records PATH test relies on /bin/sh shebang scripts
- 01 · hard · a7dcfddf2 · diff read: memoryReviewCard(input, deps) in src/shared/page/ui/memory-review-card.ts, kit.memoryReviewCard and MemoryReviewCardInput in kit.d.ts; wave 1 typecheck passed · concerns: no base-kit test of markdown through the kit's one mount; AGENTS.md § Architecture and DESIGN.md § Primitives wait for task 10; test-d line 84 chars may need oxfmt
- 02 · hard · 141f87a5c · diff read: MEMORY_REVIEW_KIND_SPEC in src/plugins/forms/memory-review.ts with the pinned keys, memoryReviewKind registered between finding and question; wave 1 typecheck passed · concerns: golden regen ran the whole suite (8 failures in 2 files, mostly fixed, rerun denied): round.test.ts and memory-review-format.test.ts to watch at the gate; page fixtures lack memory_review_answers; docs say research is question-only (task 10)
- 05 · hard · 0950059a1 · diff read: memoryReviewPageKind, MemoryReviewItemCard in layout.d.ts, BUILT_IN_PAGE_KINDS holds it, cards.kinds.memory_review in default layout.js; wave 2 typecheck passed · concerns: pollPageKind test fixture shares railOrder 15; test-rounds BUILT_IN_BODY_KEYS excludes memory_review (tests pass bodyKeys themselves); main/demo-steps.test.ts edited outside the file list
- 07 · main agent (live look loop) · 3a2a19d59 · user signed off both cards (D13, D14) in round 1796583450-d887b7bc, attempt 6; fixes 576f48bf7, 70452d2e7, 3a2a19d59 · concerns: card markdown dep must render lists (check in 08); look rule 2292x1329 read as pixels at first, means points
- 09 · standard · 4ec4f6df1 · forms layouts folder holds only layout.d.ts; five folders copied to look-target/trial-layouts (diff -r identical); greps empty; pickLayout skips a missing name (pick.ts:17-26) · concerns: none
- 08 · hard · ec6aae17d · diff read: FactoryMemoryReview, memory_review?, FactoryDecision rule_*, CardInput union, DecisionInput.memoryReview present; factory markdown dep renders block markdown (base-kit.ts:241-243, 313-314); typecheck clean; tests wait for the gate · concerns: selftest-fixture.ts (shipped) imports untestedCard from factory-card.test-support.ts; design.md:219 walk keys lack r (task 10); fixture week note now 'Three runs started late'
- 10 · standard · 43160d5ea · diff read in both repos (app 43160d5ea, ai 71589ad20); done-when grep empty; tool-definitions no longer says 'mix of the three' · concerns: ai README now documents memory_review.rule as str|null while FactoryMemoryReview.rule is string (review); DESIGN.md says the Memory Review card draws 'under the same title and kind line' though layout.js draws no h2 for it
- 11 · hard · a954c860e · drive run mr-final at 59bf3dd2d: 1 round trip (rail F1 M1 M2 1, key 3 inert without replacement, result records/verdicts/choice_text; look-checks hook allow and deny; long word wraps) PASS; 2 bad recommend and record refused naming the field PASS; 3 live via relay as boss: answer_round refused up front, settle refused, pass_round recommend change shown, Next line drops answer_round PASS; 4 Factory demo: general card, D13 no Replace, D14 Replace, confirm Discard and Later groups, apply done 2 of 2 tagged discard rule / later PASS; 5 form cards match sign-off renders, Factory card matches in block order and accents PASS · concerns: Factory card shows a meta line where the reference had a kind chip, and the record chip and Possibly stale share a row at live width; apply log line for Later says keep
### Contract changes
### Rulings
- Two repos, two review bases: app d7ab3bce2, ai repo d8ee3a83d (worktree branch memory-review-kind in each) — the plan spans both repos — a single base would miss the ai range · main agent
- Task 06 commit e8ebdf983 sits in the ai repo (worktree branch memory-review-kind) — the plan spans both repos — main agent · group 06
- decision_records(domain) built as decision_records(domain, timeout) — the shared 40 s deadline passes the time left to each call — only report.py calls it · contract change, task 03 · group 03
- AnswersPayload.memory_reviews typed AnswerResult[], not MemoryReviewResult[] — contract.ts may not import main/ — consumers read record and verdict from the extra fields · contract change, task 02 · group 02
- settle.action now refused on every non-finding kind, not only questions — main agent accepts as task 02 ruling · group 02
- Task 07 look sign-off sent as round 1796582135-86238224 (attempt 1, held for the manager): renders .drive/mr-look/screenshots/memory-review-d13.png and memory-review-d14.png beside look-target/style2-factory-d4.png; drive run mr-look at 2292 wide with page zoom 2 (the live 1146-pt layout in real 2x), window made taller to fit each card · main agent
- Task 07 round 1796582135-86238224 came back unanswered (user note: tall narrow cards unreadable); attempt 2 sent as round 1796582337-4cd84f96 with section crops (d13-1..3, d14-1..4 beside ref-1..4 crops of style2-factory-d4.png) at 2292x1329, zoom 2, plus a pre_existing finding: choice text breaks mid-word (overflow-wrap anywhere) · main agent
- 07: sign-off attempt 2 sent back (choice label broke mid-word in the live-size card); fixed in forms.css 576f48bf7 (label keeps 8em per line, Recommended tag wraps below right-aligned); attempt 3 sent as round 1796582557-1b6ccb9b
- 07: attempt 3 sent back (Recommended tag had dropped below the label; reference keeps it on the first line); fixed 70452d2e7 (label shrinks only to its longest word, no row wrap); attempt 4 sent as round 1796582708-2409c206
- 07: attempt 4 answered untouched with the user's note that captures were too narrow (window was 1146x665 pt, half the live size); recaptured at 2292x1329 pt in real 2x (drive window 4584x2658, zoom 2), whole card plus whole window; attempt 5 sent as round 1796582977-301e7c34
- 07: attempt 5 answered untouched (user: no full window, no narrow bars; render fresh or crop from a 16:9 window). Reference re-drawn by the trial layout memory-review-factory with the same D13/D14 content in drive run mr-ref; full width showed two real gaps (If discarded beside Record; markdown evidence list), fixed 3a2a19d59; attempt 6 sent as round 1796583450-d887b7bc with card crops only
- 07: look signed off in round 1796583450-d887b7bc after 6 attempts; Proposed wording moved above the If discarded / Record pair row to match the trial · group 07
- 09: ten saved rounds name memory-review-* (mostly screenshot paths); a missing layout draws default, pick.ts pickLayout · group 09
- 08: contract.ts gains memoryReviewOf(candidate) so page and main share the card-and-not-notice test · group 08
- 08: self-test walks decisions-review after Harness with two new screenshots (memory-review, memory-review-replace) · group 08
- Task 11 check 3 adapts to userOnly memory reviews: the live check proves pass_round recommend changes and the refusals of settle and answer_round instead of a reviewer settle.
### Review rounds
- Fix pass 1 (app ce8cb57c9..26f79c91d, ai 71589ad20..34704fbe2): Medium — behaviour changes in the forms settle gate (userOnly), the shared choice-row kit builder, the Factory report shape check and report.py's decision lookup; re-review, correctness lane on the fix commits.
- Fix pass 2 (app 125fb8d4a..c5160b81b fix commits db91f07d9, c5160b81b; ai d9a06f78e): Medium — answer_round's new up-front refusal and the hand-off Next line, the Factory Later tag through markOf and the apply sheet, the choice-list scroll lookup; re-review, correctness lane on the fix commits (cycle 2 of 2).
- Cycle 2 re-review (correctness, app db91f07d9 c5160b81b, ai d9a06f78e): 2 Minor determined (DESIGN.md wrap, a branch in the card test) applied in 21e841c47; review-reminder and hooks texts now name memory reviews. Repeats of R1#9 (hand-off Next line) and R1#18 (rewraps) recorded as follow-ups.
### Test gate
- Full app suite at 59bf3dd2d: 23833 passed (1002 files); typecheck and lint (layers, styles, changelog, boundary, oxlint, oxfmt) clean after the formatter commit 59bf3dd2d. Failures fixed at the gate in 21e841c47: memory-review-card.test (renderer's data-md-lines marks), round-type.test (draft lacks memory_review_answers). node-files watch test timed out once in the full run and passed alone (flake, file untouched). Python: look-checks 14, recall 10, relay 117 (3 skipped), ai factory 355, retro 406, all OK.
