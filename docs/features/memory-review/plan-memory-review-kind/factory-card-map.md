# How decisions-review proposals reach the Factory tab, and how the card is drawn

Paths, shortened:
- `F` = /Users/jonathonwigley/wigley-agents/factories/decisions-review
- `SK` = /Users/jonathonwigley/Documents/ai/wigley-ai-marketplace/plugins/wigley/skills/factory
- `SC` = /Users/jonathonwigley/Documents/ai/wigley-ai-marketplace/plugins/wigley/scripts/factory
- `APP` = /Users/jonathonwigley/Documents/wigley-ai-gui

Pipeline, as text:

```
decisions-review run (F/prompt.md § Decide)
  ledger.py add / draft / card / card-fields  ──► F/ledger/candidates/<slug>.md
      (frontmatter + ## Occurrences + ## Card JSON + ## Draft fenced json)
report.py report (SC/report.py) ──► factory.report/2 JSON, each candidate with an assembled `card` object
APP factory main (main/start.ts) ──► factory.state slot ──► page: cardOf() ──► layout `card` part ──► kit.findingCard
user Approve / Reject / Keep watching (+ reason) ──► store.json decisions ──► Apply ──► decisions-<stamp>.json
  ──► apply session `/wigley:factory apply <file>` (SK/apply.md) ──► F/prompt.md § On approve runs the draft's argv
```

## 1. The proposal data

**No decisions-review proposal exists yet.** `F/ledger/` holds only `INDEX.md`, every table empty (`F/ledger/INDEX.md:5-41`); `F/state.md:3` reads "Last run: none yet."; the git log for `F` has only the factory's creation and a doc re-read (commits 0e222d617, 37282ef10). No decisions-review fixture exists in the app either (a grep of `APP/src` and `APP/docs` finds none); the only mention in tests is `SC/tests/test_retro_manifest.py:42`.

**Where stored.** One Markdown file per proposal, `F/ledger/candidates/<slug>.md` (the manifest's `ledger`, `F/factory.json:4`). The slug is `<domain>-<id>` lowercase, or `<domain>-<id>-<other id>` for a contradiction (`F/prompt.md:46`).

**Kinds.** `supersede`, `withdraw`, `reaffirm`, each `needs` 1, tier `card` (`F/factory.json:6-10`). `report.py` classes this factory as a `watch`: it has a `prompt` and no `target` (`SC/report.py:142-144`).

**File format** (`SC/README.md:58-126`):
- Frontmatter fields, written by `ledger.py add` with the arguments the prompt names (`F/prompt.md:54`): `summary` (the report's item line), `kind`, `home` (the domain), `scope global`, `severity` (high for failed or contradiction, medium for unclear), `status` (`carded` after step 3). The factory fields (`signal`, `trial`, `commit`, …) are in `SC/README.md:74-98`.
- `## Occurrences`: `- <YYYY-MM-DD> · <session id> · <note>`, where the note is "the evidence in one line" (`F/prompt.md:54`; shape `SC/README.md:106`).
- `## Card`: one JSON object, written by `ledger.py card-fields` (`SC/README.md:109,118-121`). Allowed keys are fixed: `CARD_KEYS = ("problem", "seen", "today", "after", "case_labels", "would_show", "confidence", "risk", "not_checked", "disprove", "counts")` (`SC/ledger.py:91-92`). An unknown key is refused (`SC/ledger.py:937-939`).
- `## Draft`: prose, which the prompt fills with one fenced `json` block `{"domain", "record", "action", "argv"}` (`F/prompt.md:55-58`).

What the prompt asks for in `## Card` (`F/prompt.md:60`): `problem` (the finding in one sentence), `seen` (`due <date>` or `flagged: <reason>`), `today` (the record's brief line, then its criteria), `after` (the record as the action leaves it; a new record marked `"new": true`), `would_show`, `confidence`, `risk`, `not_checked`.

**Nearest real sample** (another watch, same file format, same tab):
`/Users/jonathonwigley/wigley-agents/factories/agent-eval-watch/ledger/candidates/doc-trial-cost-gate-in-decision.md:1-35`: frontmatter, one occurrence, and a `## Card` holding `problem`, `today`, `after`, `would_show`, `confidence`, `risk`.

**What the tab receives.** `report.py report` prints `factory.report/2` (`SC/README.md:493-567`; contract types in `APP/src/plugins/factory/contract.ts:12-129`). Each candidate is `{slug, title, kind, severity, status, queue, sessions, draft, commit, notice_reason, card}` (`SC/report.py:210-215`). The `card` object is assembled in `candidate_card` (`SC/report.py:235-264`), each field taking the authored `## Card` key else a fallback (`SC/README.md:551-567`). For decisions-review:
- `headline` = the `summary` (`SC/report.py:250`); `title` = its first sentence (`SC/report.py:219-222`)
- `changes.today` / `changes.after` = authored `today` / `after` (`SC/report.py:251-252`)
- `why.problem` / `why.seen` = authored `problem` / `seen` (`SC/report.py:253-254`)
- `performance` = `untested`, `would_show` from authored `would_show` else the ledger `signal` (`SC/report.py:337-339`)
- `sources.draft_text` = the `## Draft` text, so the argv JSON block shows under Sources as "Draft:" (`SC/report.py:280-283`)
- `sources.occurrences` = the occurrence lines; `not_checked` = authored (`SC/report.py:258-263`)

## 2. How the Factory tab reads and draws a proposal card

**Reading.** The wigley plugin binds the `factory` strategy (`report`, `apply`, `folder`) in `auri.json` (`APP/docs/features/factory/design.md:32-50`). Factory main runs `report.py report` at start, on refresh, after an apply and on watched-path changes (`design.md:55-73`; code `APP/src/plugins/factory/main/start.ts`, the run is near :419). The report goes into the `factory.state` slot (`contract.ts:191-224`).

**Page path.**
- The walk lists findings; each is a `FactoryFinding {key, factory, candidate}` (`APP/src/plugins/factory/page/factory-state.ts:64-68`).
- `drawCard` (`APP/src/plugins/factory/page/factory-view.ts:560-595`) calls `cardOf(finding.candidate)` and `decisionOf(finding, state.data)` (:562-563), then draws the layout's `card` part (:579-582) and `decision` part, with the app's reason box slotted in (:583-593).
- `cardOf` (`APP/src/plugins/factory/page/factory-model.ts:556-565`) returns `CardInput {title, kindLine, card}`: `title` = `candidate.title`, `kindLine` = `<Kind> · from <N> sessions`, `card` = `findingCardOf(candidate.card)`, which camel-cases the report's card (:524-553).
- The default layout's `card` part (`APP/src/plugins/factory/layouts/default/layout.js:224-230`) draws an `h2` title, a muted kind line, then `kit.findingCard(card, input.card)`.
- `kit.findingCard` is the shared primitive `findingCard` (`APP/src/shared/page/ui/finding-card.ts:104-118`), wired in the base kit (`APP/src/shared/page/layout-host/base-kit.ts:28,306`).

**Card sections, in order** (`finding-card.ts:104-118`; the settled look is `APP/DESIGN.md:687-698` and `design.md:146-155`):

| Section | Input field | Report field (decisions-review source) |
|---|---|---|
| Headline paragraph | `headline` | `summary` |
| What changes: Today → After | `changes.today`, `changes.after[{text,isNew}]` (:142-175) | authored `today`, `after` |
| Why | `why.problem`, `why.seen` (:177-182) | authored `problem`, `seen` |
| Performance | `performance` (untested line + would-show) (:190-216) | `untested · …` + `would_show` |
| Confidence | `confidence {level, why}`, a pill (:309-318) | authored `confidence` |
| Risk and revert | `risk` (:320-326) | authored `risk` |
| Sources (folded `details`) | `sources.decision`, `edits`, `draftText`, `occurrences`, `notChecked` ("Not checked: …"), `disprove`, `counts` (:333-362) | draft argv JSON, occurrence, `not_checked` |

**Actions.** The default layout's `decision` part (`layout.js:231-278`): for `queue === 'card'` three buttons from `CARD_DECISIONS` (`layout.js:18-22`): Approve (`factory.approve`), Reject (`factory.reject`), Keep watching (`factory.keep`); a notice draws Revert / Leave it applied (:249-265). A reason box (`kit.reasonBox`, :266-268) carries an optional reason. There is no separate "comment" action: the reason rides with the decision. `DecisionInput` is `{queue, held, canRevert, failure, noticeReason}` (`APP/src/plugins/factory/layouts/layout.d.ts:114-125`).

**Where the answer goes.**
1. Page: `withDecision` sets `decisions[key] = {decision, reason}` (`factory-state.ts:509-517`), then main's `decide` validates and stores it (`APP/src/plugins/factory/main/decisions.ts:65-101`; a card takes approve, reject and keep only, :79-81). The store persists in `store.json` (`start.ts:100`).
2. Apply: `decisionsFile` builds contract B `{schema: "factory.decisions/1", created, decisions:[{factory, slug, decision, reason}]}` (`decisions.ts:148-169`; type `contract.ts:150-160`). `launchApply` writes it to `<plugin data>/apply/decisions-<UTC stamp>.json` and launches one unattended session whose first message is the strategy's `apply` (`/wigley:factory apply {decisions}`) (`start.ts:565-597`).
3. That session follows `SK/apply.md:7-26`: `approve` on a watch card runs the watch prompt's § On approve (`apply.md:14`), which for decisions-review is `F/prompt.md:64-71`: it runs the draft's `argv`, adding `--words` (the user's reason verbatim, or `"approve"`) and `--source "Factory tab <date>, decisions-review card <slug>"` (:69), then `ledger.py promote` (:71); a refused write runs `ledger.py keep` (:70). `reject` becomes `ledger.py reject --reason` (`apply.md:15`); `keep` becomes Keep watching (`apply.md:16`). Each result goes back through `report_factory_step` (`apply.md:22`; `contract.ts:261-270`), and `withStepResult` clears or fails the key (`decisions.ts:209-229`).

## 3. Shared code and how a per-type card could be chosen today

**Factory card vs forms finding card: not shared.** Two unrelated things carry the name "finding card":
- Factory's **findings card** = `findingCard` in `APP/src/shared/page/ui/finding-card.ts`, exposed as `kit.findingCard` on every base kit (`APP/src/shared/page/layout-host/kit.d.ts:115-122,345`; `base-kit.ts:306`). Used by Factory's layout (`layout.js:228`) and the gallery sample (`APP/src/plugins/gallery/page/gallery-view.ts:28,271,851-868`). `SK/card.md:10` names it the default card for every factory.
- Forms' **`finding` item kind** is the code-review Defect / Decision / Nit card: `FindingCard {card, origin, severity, words, impact, finding, proof, choices, entries, actions…}` (`APP/src/plugins/forms/layouts/layout.d.ts:70-101`), drawn by `cards.finding` (:225) through `APP/src/plugins/forms/page/kinds/finding/finding-card.ts`. It does not use `kit.findingCard`.
- The `wigley:factory` review form (no app tab) uses neither: it sends a forms **question** whose `context` is the html that `report.py card` prints (`SK/card.md:34`; `SC/report.py:395-549`).

So today each card is drawn in up to three places: the shared TS primitive, forms' review-form question context (Python html), and the separate forms code-review `finding` kind.

**Choosing a card per factory or per proposal type: no hook today.**
- The report carries a per-factory `kind` (`retro | watch | track`, `contract.ts:32`) and a per-candidate ledger `kind` (`supersede` / `withdraw` / `reaffirm`, `contract.ts:55`), but no card type. `FactoryCard` has one fixed shape (`contract.ts:73-81`), and the schema is `factory.report/2` (`contract.ts:12`).
- `cardOf` reads only the candidate, not the factory (`factory-model.ts:556`, called at `factory-view.ts:562`), and always builds a `FindingCardInput`. `CardInput` passes the layout only `title`, `kindLine` and `card` (`layout.d.ts:109-113`), so a layout's `card` part cannot see the factory name or the candidate kind except as text in `kindLine`.
- Layout seam: the `factory.layout` setting picks one layout folder for the whole tab (`APP/src/plugins/factory/manifest.ts:139-155`). A layout may override any part (`read-layout.ts:6-23`), but one `card` part draws every card.
- Forms does have a per-kind seam: `LayoutCards.kinds?: Record<id, KindCardBuilder>` for plugin kinds, `cards.other` as fallback (`forms/layouts/layout.d.ts:203-233,388-393`). Built-in kinds are listed in `BUILT_IN_KIND_SPECS` (`APP/src/plugins/forms/item-kinds.ts:5-32`), `BUILT_IN_KINDS` (`forms/main/kinds/formats.ts:8-12`) and `BUILT_IN_PAGE_KINDS` (`forms/page/kinds/formats.ts:11-15`). Each built-in kind has a named card in `LayoutCards` (`BuiltInCard = BuiltInItemKind`, `forms/page/kinds/item-format.ts:44-55`). A new built-in kind needs an entry in each of these, plus a `cards.<kind>` member and a main and a page kind module (the pattern of `forms/main/kinds/notice/`, `forms/page/kinds/notice/`).

## 4. The decisions-review prompt today, and what Memory Review needs

**Today, per proposal** (`F/prompt.md:44-60`): the report line (slug in bold, id and key, the finding in plain words, the proposal); `ledger.py add` with `--note` (evidence in one line) and `--summary` (the item line); the draft `{domain, record, action, argv}`; a `--signal`; and the card fields `problem`, `seen`, `today` (brief line then criteria), `after`, `would_show`, `confidence`, `risk`, `not_checked`.

**Memory Review field → what exists → the gap:**

| Memory Review field | Today | Needed |
|---|---|---|
| Title "Memory Review: <short rule name>" | `summary`/`title` is the report item line, led by the slug (`F/prompt.md:44,54`) | a short rule name; no field holds one (the record `key` is a dotted slot, `decision/README.md:266`) |
| The rule in the user's words | not asked; `today` holds the brief line and criteria | the record's `words` (verbatim, `decision/README.md:269`) or `decision` text, from `decision show --json` (`decision/README.md:230-233`), which the run already reads (`F/prompt.md:21`) |
| Evidence list, each with a bold lead | one evidence line in `--note` and `problem`; `not_checked` is a list of plain strings | a list of `{lead, text}` items; no `CARD_KEYS` key holds a structured list (`SC/ledger.py:91-92`) |
| If kept | nothing direct; `risk` covers a wrong action generally | per-option consequence text |
| If discarded | same | per-option consequence text |
| Sources | `sources` = draft argv, occurrence line, `not_checked` | the check commands and anchors read, cited research ids (`cites`, `decision/README.md:274`) |
| Record ids | in the slug and the summary line only; `record` in the draft JSON (`F/prompt.md:55`) | an explicit list: the record id, plus the other id for a contradiction |
| Keep / Discard | three actions (supersede, withdraw, reaffirm) mapped to Approve / Reject / Keep watching (`layout.js:18-22`) | a two-way Keep (≈ reaffirm) / Discard (≈ withdraw) decision; supersede has no place in that pair |

Every new field needs `CARD_KEYS` and `card_fields_problem` in `SC/ledger.py` extended (unknown keys are refused, :937-939), `report.py` to pass the fields through (`SC/report.py:250-263`), the README contract (`SC/README.md:536-567`), `FactoryCard` (`contract.ts:73-81`), and the prompt's step 4 (`F/prompt.md:60`).

## 5. Tests and docs

**App tests**
- `APP/src/shared/page/ui/finding-card.test.ts` (`describe('findingCard')` :86; block order :251)
- `APP/src/shared/page/layout-host/finding-card.test-d.ts`, `base-kit.test.ts` (the kit's findingCard)
- `APP/src/plugins/factory/page/factory-model.test.ts` (`describe('cardOf')` :502; kind line :622)
- `APP/src/plugins/factory/page/factory-view.test.ts` (`describe('factory view card')` :371-372)
- `APP/src/plugins/factory/factory-card.test-support.ts` (the `untestedCard` fixture)
- `APP/src/plugins/factory/main/decisions.test.ts`, `report-run.test.ts`, `start.test.ts`, `selftest-fixture.ts` / `.test.ts`, `factory-state.test.ts`, `contract.test.ts`, `page/layout/read-layout.test.ts`
- Layout contracts across owners: `APP/src/shared/layouts/layout-contracts.test.ts`, `layout-registry.test.ts`
- Forms kinds (for a new built-in kind): `APP/src/plugins/forms/main/kinds/registry.test.ts`, `forms/page/kinds/page-kinds.test.ts`, `card-input.test.ts`, `formats.test.ts`, `forms/page/layout/layout-cards.test.ts`, `card-kit.test.ts`, `forms/main/tool-definitions.test.ts`

**Script tests**
- `SC/tests/test_report.py` (card fields and fallbacks :271; `render_card` :544; `card` command :620-652)
- `SC/tests/test_ledger.py` (`card-fields` :1061, :1131, :1173; `card` :1192, :1242; `queued` :1377; `keep` :1442)
- `SC/tests/test_retro_manifest.py:42` (registers decisions-review's task name)

**Docs**
- App: `APP/docs/features/factory/design.md` (binding :32-53, data flow :55-73, walk and card :140-162, apply :164-187, seams and contracts :222-234); `APP/DESIGN.md:670-700` (Factory look; FindingCard primitive under Primitives)
- Plugin: `SK/card.md` (card sections :12-63, fields :65-86, choices :101-113); `SK/apply.md`; `SK/manifest.md`; `SK/SKILL.md:97` (§ The Factory tab); `SC/README.md` (candidate fields :58-98, sections :100-126, report and card object :486-578)
- Factory: `F/prompt.md` (§ Decide :48-62, § On approve :64-71); `/Users/jonathonwigley/wigley-agents/tools/decision/README.md` § Review :309-336, record fields :253-294

## Open design choices

1. **Card selection seam in the Factory tab.** Nothing picks a card per factory or proposal type. Options: a card-type field on the report candidate (a new `factory.report/3`, or an optional field in /2), keyed per manifest kind in `factory.json`, or inferred from the factory name. Also needed: whether `cardOf` and `CardInput` carry a union of card shapes, and whether the layout gets a new part beside `card`.
2. **Shared drawing between forms and Factory.** Whether the Memory Review card is one primitive in `shared/page/ui` (like `findingCard`) that both the new forms kind's `cards.<kind>` and Factory's card part call, or whether Factory hosts the forms kind's card.
3. **Forms kind wiring.** The kind id and wire keys (`argsKey`/`bodyKey`/`resultKey`), whether it is answerable, its rail prefix, and its answer shape (Keep/Discard plus a reason).
4. **Decision vocabulary.** Whether Keep/Discard replace Approve/Reject/Keep watching for these cards. Factory's `FactoryDecision` is `approve|reject|keep|revert` (`contract.ts:139`), and `keep` already means "keep watching", so "Keep" collides. Also how Keep/Discard map to the three actions: Keep ≈ reaffirm, Discard ≈ withdraw, and supersede has no home. The apply contract (`apply.md:11-19`) and `F/prompt.md` § On approve would follow from that choice.
5. **Where the new fields live.** Options: new `CARD_KEYS` in the `## Card` section (rule name, rule words, evidence `[{lead, text}]`, if_kept, if_discarded, record_ids), a separate section, or fields the report derives from `decision show --json` at report time. The last would give one truth for the rule's words, but `report.py` reads only factory files today (`SC/README.md:488-491`).
6. **The review-form path.** Whether `report.py card` (the html for the forms question in `wigley:factory` review) also renders Memory Review, or whether that path sends the new forms kind instead.
7. **Supersede proposals.** Whether a supersede, which carries a new decision text, fits the Memory Review card or keeps the findings card.
