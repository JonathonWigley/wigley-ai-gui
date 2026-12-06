# How a new form item kind travels through Auri's forms (for a built-in `memory_review`)

Repo: `/Users/jonathonwigley/Documents/wigley-ai-gui` (paths below are relative to it unless absolute). All line numbers as read on 2026-12-06.

## 0. What the layout does today

`/Users/jonathonwigley/.config/wigley-ai-gui/layouts/forms/memory-review-factory/layout.js`
- Overrides only `cards.question` (l.124). It treats a question as a Memory Review when `title` starts `Memory Review:` and `context` holds a `### The rule` section (`parseReview`, l.11-50). Any other question goes to `plainQuestion` (l.73-81).
- Parsed parts: `name` (from the title), `intro` (text before the first `###`), `rule` (`### The rule`, blockquote marks stripped), `stale` (`### Why it looks stale`), `kept` (`### If kept`, parsed but **never drawn**), `discarded` (`### If discarded`), `sources` / `sourcesInner` (the `:::details` block), and `records` (regex `managers\/D\d+` over the sources, l.35, so it only finds `managers/` ids).
- `evidence()` (l.55-67) splits bullets into `{lead, text}` (bold lead), but **nothing calls it**: the "Why it looks stale" block draws as plain markdown (l.137-141).
- Drawing: `kit.card` + `kit.itemHead(card,'Memory Review')` + `h2.mrx-title`, then an `article.ui-finding-card` assembled by hand from `kit.el` with the `ui-finding-card-*` classes (l.131-160). It reuses the finding card's CSS classes, **not** `kit.findingCard`. Choices come from `kit.choiceList(card,'recommended')` + `kit.answerControls` (l.161-162), which exist only on the built-in `QuestionKit`.
- `layout.css` (24 lines) styles `.mrx-*` and adds an attention left border on `.ui-finding-card-block--risk`.

## 1. `registerKind`: what a kind supplies, main side and page side

A kind is two registrations tied by one `ItemKindSpec.id` (AGENTS.md:1182-1197; design rationale docs/features/plugin-framework/design.md:399-406).

**Shared spec**: `ItemKindSpec` (src/plugins/forms/contract.ts:667-680): `id`, `argsKey` (its ask_round list), `bodyKey` (saved body entries), `resultKey` (tool result list), `fingerprintJoinsWhenEmpty`, `answerable`. The built-ins' specs: src/plugins/forms/item-kinds.ts:5-32 (`notice/notices/notice_comments/notices`, `finding/findings/finding_answers/findings`, `question/questions/answers/answers`); `isBuiltInItemKind` at l.34.

**Main side**: `MainItemKind<Item, Entry, Result>` (contract.ts:682-729):
- `noun` (error prefix and summary count)
- `describe()`: the JSON Schema of `ask_round.<argsKey>`, rebuilt on each call
- `parse(raw, at)`: validation, throwing `RoundError` (contract.ts:609-629)
- `layout(item)`
- `fingerprintContent(item)`: must round-trip through `parse`, which `pass_round` relies on (l.701-703)
- `readEntry`, `recommendedEntry` (used for headless auto-answer), optional `finishedEntry`
- `result(item, entry)`: the answer shape the agent gets
- `status(result)`: present exactly when answerable
- optional `approvedActions`, `reviewText` (hand-off line), `images`

Main's exports: contract.ts:871-875 (docs) and :911; implemented at src/plugins/forms/main/start.ts:689 (`registry.register`, tracked per consumer).

Registry checks (src/plugins/forms/main/kinds/registry.ts:41-87):
- unique id
- each wire key must be free of other kinds and of the round's own fields. Reserved: args `heading, overview, layout, wait, round_id`; body `note`; result `outcome, round_id, summary, next, note, earlier_heading, answered_by` (l.23-35).
- answerable ⇔ `status`
- `fingerprintJoinsWhenEmpty` only for an id in `BUILT_IN_KIND_SPECS` (l.64-69)

**Page side**: `PageKind<Item, Answer, Input>` (contract.ts:807-820):
- `restore: KindDraftCodec` (decode/encode saved entries, l.751-758)
- `reduce: KindReduce` (`untouched`, `text`, `withText`, and `pick: KindPick` exactly when answerable, l.760-787: choose/clear/recommended/isComplete/number/choice/choiceText/recommend/isRecommended)
- `boxes: KindBoxes` (text boxes such as notes/dontAskReason, l.741-749, 789-794)
- `cardInput: KindCardInput` (`railPrefix`, `title`, `layout`, `input(item,index,round)` → the layout's card input, l.796-805)
- `railOrder`: the rail entry. Question is 20 (src/plugins/forms/page/kinds/question/question-card.ts:109); only `notice` may be null (page-kinds.ts:80-84).

Page's exports: contract.ts:1062-1079; implemented at src/plugins/forms/page/start.ts:296. Page registry checks: src/plugins/forms/page/kinds/page-kinds.ts:67-91 (unique id, id ≠ `notices`, railOrder null only for notice, `reduce.pick` ⇔ answerable).

**Built-ins register through the same registries, from inside forms**:
- main: `BUILT_IN_KINDS = [noticeKind, findingKind, questionKind]` (src/plugins/forms/main/kinds/formats.ts:8-12), registered in start.ts:556-559
- page: `BUILT_IN_PAGE_KINDS` (src/plugins/forms/page/kinds/formats.ts:11-15), registered in page/start.ts:194-195

So forms itself can add a kind as a built-in by appending to those two arrays. No other plugin calls `registerKind` today: grep finds only forms and test support (`main/kinds/poll-kind.test-support.ts`, `page/kinds/plugin-page-kind.test-support.ts`). User-folder plugins get the types via `/Users/jonathonwigley/.config/wigley-ai-gui/plugins/_types/plugins/forms/contract.d.ts`.

**"Built-in" has two meanings in the code. This is the main fork:**
- **(a) Registered from forms but not in `BuiltInItemKind`.** `BuiltInItemKind = 'notice'|'finding'|'question'` (contract.ts:21). An id outside that union is treated as a *plugin kind* everywhere on the page:
  - `isBuiltInItemKind` false → it draws through `cards.kinds[id]` or `cards.other` (layout-resolver.ts:169-198)
  - it gets a `KindKit`: base kit plus `answerControls` only, with **no `choiceList`** (card-kit.ts:305-319; layout.d.ts:203-207)
  - `fingerprintJoinsWhenEmpty` must be false
- **(b) Added to `BuiltInItemKind`.** That forces entries in:
  - `BUILT_IN_KIND_SPECS` (item-kinds.ts:5, typed `Record<BuiltInItemKind,…>`)
  - `CardInputs`/`CardKits` (page/kinds/item-format.ts:44-55, derived from `LayoutCards[K]`)
  - a named `LayoutCards.memory_review` card in layout.d.ts:219-233, which `CompleteLayout.cards` then requires `default` to define (layout.d.ts:456)
  - `BUILT_IN_KITS` (page/layout/card-kit.ts:164-173)
  - the layout resolver's builtIn source (layout-resolver.ts:183)

## 2. The ask_round wire path

**Schema the agent sees**: built in the app, not the relay.
- `formsTools(kinds)` (src/plugins/forms/main/tool-definitions.ts:356-416) spreads `kinds.map(k => [k.spec.argsKey, k.describe()])` into `ask_round.inputSchema.properties` (l.385-387), beside `heading`, `overview`, `layout` and `wait`.
- The description is `askRoundDescription()` (l.35-~130). It hardcodes three kinds: "question, finding or notice, and may carry any mix of the three" (l.86) and "Answers to questions come back in 'answers'…" (l.93). Follow-up docs/features/followups.md:472-474 already records this.
- Main contributes the tools in start.ts:617-631 (`tools: () => formsTools(kinds())`, offline answer `ASK_ROUND_OFFLINE`, tool-definitions.ts:561-566, which is kind-neutral text), and re-contributes them on each registry change (contract.ts:874-875).
- Snapshot: src/plugins/forms/main/forms-tools.golden.txt, asserted in mcp-wording.test.ts:1199.

**Relay** (agent-plugin/scripts/relay/relay.py) holds no schema:
- `tools/list` is served from the app's `tools.json` in the endpoint folder (`_tools_list`, relay.py:551-557), falling back to `BUILT_IN_TOOLS`, whose `ask_round` stand-in is `{"type":"object"}` (l.53-57).
- `offline.json` is written by src/plugins/sessions/main/relay/endpoint.ts:38-69.
- The relay's README boundary says it holds no forms logic (README.md "Boundary rules", ~l.997).
- The one kind-aware spot: `not_started()` hardcodes `"answers": [], "findings": [], "notices": []` on a needs_manual_open payload (relay.py:174-185). That is the only place a new resultKey would need adding in the relay. Nothing else there needs a change for a new top-level field.

**A new kind gets its own top-level array.** Each registered kind owns one top-level `argsKey` list on `ask_round`, one `bodyKey` in the saved body and one `resultKey` in the result. Kinds never nest inside `questions`.

**Validation**: `parseRound(kinds, args)` (src/plugins/forms/main/round.ts:143-201):
- accepted fields are the round's own plus every `argsKey` (`roundFields`, l.84-86); unknown fields are refused (l.156-163)
- each kind's list is parsed through `kind.parse` (`parseItems`, l.88-100)
- the round needs at least one item, with the error naming each kind's `noun` (l.186-192)
- look-title uniqueness (l.118-140, questions only)
- `Round.items` and `Round.bodyKeys` are keyed by kind id

`createRoundType` (src/plugins/forms/main/round-type.ts:94-165) wraps parse, fingerprint, readBody, savedBody, shownBody, settledForm and the payloads over `kinds()`. Question-only probe and repeat logic lives in round-type.ts:199-530.

**Fingerprint**: round.ts:1357-1378. A kind's list joins only when non-empty unless `fingerprintJoinsWhenEmpty`. A new kind with false leaves saved rounds' fingerprints unchanged; true would change every one (registry.ts:64-69 refuses it for non-built-ins).

**Answers back** (also `collect_last_round`, same payload):
- `answersResult` (round.ts:595-640) builds `results[kind.id]` from `kind.result(item, entry)`.
- Special cases: question (repeat slice, blind probe) and notice (own notices only), l.620-630. Settled items are spliced back in (l.563-588).
- `roundPayload` (src/plugins/forms/main/mcp-wording.ts:281-310) writes each kind's results at its `resultKey`, in **reverse registration order**: the built-ins give `answers, findings, notices`. Then come `note`, `answered_by`, `earlier_heading` and `rework`.
- The result shapes are typed in contract.ts:511-583 (`AnswersPayload` has an index signature for registered keys, l.563-564).
- Shared helpers for a choice-based kind: src/plugins/forms/main/kinds/answer-results.ts (`readAnswerEntry`, `recommendedAnswerEntry`, `answerResult` → `{index,title,status,choice,choice_text,took_recommendation,notes?,dont_ask?…}`).

**Other ask_round input readers (outside the app) key on the built-in lists:**
- agent-plugin/scripts/look-checks/looks.py:44: `ITEM_FIELDS` scans `questions/findings/notices` markdown for images
- agent-plugin/scripts/recall/hook.py:65: the research recall deny reads `questions` only
- agent-plugin/scripts/look-critic/record.py:66-76: `questions` and `answers` only
- Marketplace retro reads saved rounds' `finding_answers` and `answers`: `/Users/jonathonwigley/Documents/ai/wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py`, `retro/manager_checks/turns.py`

A new kind is invisible to all of these unless they are taught its keys.

## 3. Manager review path

The review tools are mostly generic over `MainItemKind`. File: src/plugins/forms/main/review-tools.ts, description of the whole set at l.740-762.

- **Hold and hand-off**: `review.ts` uses `kind.status` (review.ts:278-283), `kind.noun` for callouts (l.379), and `reviewText` for the hand-off line (contract.ts:723-725). Research blocks (`research-required.ts`) and `Looks:` are question-only.
- **pass_round recommendation changes**:
  - `reviewedRound` (round.ts:1093-1121) re-parses the item from `fingerprintContent` + `layout`, with `REVIEW_FIELDS = recommend, rationale, recommend_action` overlaid (l.997, 1052-1091).
  - A new kind takes those overrides only if its `parse` accepts `recommend`/`rationale` and its `fingerprintContent` carries them.
  - The review schema's `kind` field is a free string, described as "questions are question, findings finding" (tool-definitions.ts:244-247).
  - `itemsNamed` (round.ts:1010-1050) resolves any registered kind id.
- **Settle-by-reviewer**: `settleEntryOf` (round.ts:1166-1225) has explicit kind checks:
  - `isQuestion` → settle refuses `action` (l.1187, 1205-1207)
  - `isFinding` → settle needs `action` (l.1208-1211)
  - `isRepeatQuestion` is question-only (l.1146-1157)
  - `lookOf` returns null for any non-question (kinds/question/question-look.ts:28-33)
  - `approvesAnyChoice` (l.1125-1141) probes `readEntry` with `{index, choice}` for choices 1..MAX_ENTRIES
  - A new kind falls through as "no action" and is settled like a question.
  - `settledRound` (l.1260-1330) builds the Decided notice title from `itemTitleOf` (an item's `title` field, l.1243-1251) and `settledPickText` (reads `result.choice_text` and `entry.action_label`, l.1227-1239). A new kind's result needs a `choice_text` for a readable notice.
  - `settledResult` (l.547-561) adds `settled_by`.
- **answer_round**: `answerEntries` (review-tools.ts:483-535) copies `ANSWER_ENTRY_FIELDS = choice, action, not_applicable, notes` (l.102-107) into an entry and reads it through `kind.readEntry`. It refuses non-answerable kinds, the repeat question, approving items, and entries whose status is untouched. Generic.
- **send_back_round**: `reworkOrder` sorts by kind registration order (review-tools.ts:599-609). `RoundReworkItem` carries `kind` (contract.ts:574-583). Generic.
- **Look critic**: `roundLooks` / `lookQuestions` cover only the built-in question kind (review-tools.ts:611-618; question-look.ts:36-54). A new kind never carries a look.

**Places that switch on a kind id** (each would need a decision for the new kind):
- main:
  - round.ts:420 (returned-round repeat index)
  - round.ts:534, 540, 733, 800, 1287, 1315 (notice)
  - round.ts:620-630 (answersResult)
  - round.ts:759, 816, 1318 (question probes)
  - round.ts:1154, 1187, 1208 (settle)
  - question-look.ts:29
  - round-type.ts:199-530 (questions only)
- page:
  - round-answers.ts:115 (`findingActionOf`, `item.kind === 'finding'`)
  - view-model.ts:97 (casts to `Finding` for `recommend_action`)
  - view-model.ts:211-220, boxes.ts:91, forms-commands.ts:671, layout-panes.ts:545-639, layout-resolver.ts:258 (notice stop)
  - round-model.ts:79-81 constants

None of these breaks for a new kind: each special-cases question, finding or notice and lets other kinds through.

## 4. Layouts

**How a card is drawn**: `buildLayoutCard` → `drawPart` (src/plugins/forms/page/layout/layout-cards.ts:74-106).
- The builder is picked by `cardBuilderOf` (layout-resolver.ts:156-198), in this order: item `layout`, round `layout`, the `forms.layout` setting, then `default` (layout.d.ts:388-394; AGENTS.md:1420-1422). A card that throws falls back to `default`.
- For a built-in (`isBuiltInItemKind`) the builder is `cards[kind]` with a built-in kit (`createCardKit`, card-kit.ts:293-303).
- Any other id gets `cards.kinds[id]`, else `cards.other`, with a `KindKit` (layout-cards.ts:232-259; card-kit.ts:305-319).
- `default` defines `cards.other` (src/plugins/forms/layouts/default/layout.js:77-89: item head with the kind id, the title, and `answerControls`). It defines **no `cards.kinds` entry**, so a new plugin-style kind draws as a bare title card until a layout gives it a builder.
- The input a `kinds[id]` builder receives is the kind's own `cardInput.input(...)` result, typed `unknown` (`KindCardBuilder`, layout.d.ts:209-214).

**Can a layout restyle a registered kind?** Yes. Any layout in the chain can define `cards.kinds['memory_review']` (or `cards.other`), and CSS can target `[data-layout-owner="forms"][data-layout="<name>"]` (layout.d.ts:216-218). A built-in named card (route b) is restyled through `cards.memory_review` the way `cards.question` is today.

**Kits:**
- `Kit` (layout.d.ts:122-147): `position`, `itemHead`, `textBox`, `contributedParts`, plus `FormsBaseKit`/`BaseKit` parts (`card`, `el`, `markdown`, `inlineMarkdown`, `tag`, `findingCard`, …).
- `AnswerKit` adds `answerControls` (l.148-152).
- `QuestionKit` adds `choiceList` (l.153-168, built in card-kit.ts:604-660).
- `FindingKit` adds `verdict`, `choiceGroups` (l.169-185).
- `KindKit` has optional `answerControls` only (l.203-207).
- A plugin-style kind with Keep/Discard choices therefore has no numbered choice-list part. Its layout would draw choices itself with `kit.command('forms.chooseAt', {item: kit.position, number})` and `kit.keyHint(parent,'choose',{arg:number})` (layout.d.ts:59-64, 125-130), and show the pick through `LayoutCard.update(answer)` (l.186-192).

**`kit.findingCard`:**
- Declared in src/shared/page/layout-host/kit.d.ts:343-345 as `findingCard(parent, input: FindingCardInput): HTMLElement`.
- Implemented in src/shared/page/layout-host/base-kit.ts:306 (`appended(parent, findingCard(input))`), from src/shared/page/ui/finding-card.ts (+ finding-card.css). Test: base-kit.test.ts:586.
- It is on the base kit, so every forms card kit, `KindKit` included, has it.

Input shape (kit.d.ts:118-185):
```
FindingCardInput { headline: string; changes: { today: string[]; after: {text,isNew}[] };
  why: { problem: string; seen: string };
  performance: {kind:'trial',stale,rows} | {kind:'untested',stale,line,wouldShow} | {kind:'pairwise',stale,line,rows};
  confidence: {level:'low'|'medium'|'high', why} | null; risk: string | null;
  sources: { decision: string|null; edits: {path,old,new}[]; draftText: string|null;
             occurrences: {date,note,isNew}[]; notChecked: string[]; disprove: string|null; counts: string[] } }
```
Its blocks (What changes, Why, Performance/Confidence, Risk and revert, Sources) are the factory findings card's. They do not map one-to-one onto Memory Review parts: there is no evidence-list or If-kept slot, and `performance` is required. That is why the current layout builds the article by hand from the `ui-finding-card-*` classes.

## 5. Tests and how they run

Run with `npm test` (`vitest run`) and `npm run typecheck` (`tsc --noEmit`), plus `npm run lint` (package.json scripts). Relay tests: `python3 -m unittest discover` from `agent-plugin/scripts/relay` (relay README.md:988-994, stdlib only). Self-test: `npm run selftest -- --plugin forms`, script src/plugins/forms/main/selftest-script.ts (AGENTS.md:64-89).

- Kind registries:
  - src/plugins/forms/main/kinds/registry.test.ts
  - src/plugins/forms/page/kinds/page-kinds.test.ts
  - plugin-kind fixtures: main/kinds/poll-kind.test-support.ts and page/kinds/plugin-page-kind.test-support.ts, used by round.test.ts:23,210,3448, tool-definitions.test.ts:4,175-178, start.test.ts:59,948, and the page tests round-model/view-model/round-draft/forms-events/round-kinds-watch/round-view/boxes/layout-panes/card-kit/layout-cards/start.test.ts
- Per-kind format tests: main/kinds/{question,notice,finding}/*-format.test.ts, main/kinds/fields.test.ts, page/kinds/card-input.test.ts, page/kinds/formats.test.ts, page/kinds/finding/verdict.test.ts
- Round validation and results: main/round.test.ts, main/round-type.test.ts, main/review.test.ts (review tools), main/look-verdicts.test.ts, main/form-send-backs.test.ts, main/research-required.test.ts, main/approved-actions.test.ts
- Tool schema: main/tool-definitions.test.ts, main/mcp-wording.test.ts (golden `forms-tools.golden.txt`, l.1199; a new built-in kind changes this snapshot), main/tool-contribution.test.ts
- Layout drawing: page/layout/layout-cards.test.ts, card-kit.test.ts, layout-resolver.test.ts, layout-panes.test.ts, card-answer.test.ts; main/preview/preview-round.test.ts (the preview sample "holding every card kind", preview-round.ts:3)
- Relay: agent-plugin/scripts/relay/tests/test_relay.py (tools.json passthrough l.330-348, needs_manual_open l.407)
- Hooks: agent-plugin/scripts/look-checks/tests/test_looks.py, recall/tests/test_hook.py, look-critic/tests/test_record.py

## 6. Docs naming the item types (would need the new kind)

- agent-plugin/skills/forms/SKILL.md: description l.3; "A form is one batch of questions, findings and notices" l.21; the lists l.30; when to use each l.46-47; per-kind sections from l.62 (`## Questions`).
- agent-plugin/scripts/relay/README.md: the full contract. Lists at l.56-61, the "Use findings… questions… notices" guidance l.183-193, the result arrays l.307-309.
- App tool text: tool-definitions.ts:35-130 (`askRoundDescription`, three kinds named at l.86, 93) and l.246 (review `kind` description).
- AGENTS.md: "An item kind" l.1182-1197; "A forms layout" l.1404-1422 ("the three named cards"); forms plugin map l.445-480; Dev quirk l.1683 (a session's `ask_round` schema is fixed at session start, so a new kind needs a fresh session to test).
- docs/features/plugin-framework/design.md:399-406 (item kinds register per process; the three named cards plus `cards.kinds`/`cards.other`).
- docs/features/followups.md:472-474 (ask_round names three kinds).
- src/plugins/forms/layouts/layout.d.ts header comments l.388-394, and default/layout.js header l.1-30.
- docs/features/layouts/design.md: not read in detail; check it for "three named cards" wording.
- Producer-side docs in the ai repo mention Memory Review: `/Users/jonathonwigley/Documents/ai/wigley-agents/domains/managers/ACTIVE.md`, `/Users/jonathonwigley/Documents/ai/wigley-agents/learning/candidates/stale-rule-question-keep-discard-card.md`.

## Open design choices the code leaves open

1. **Route (a) or (b).** Route (a) registers from forms' `BUILT_IN_KINDS`/`BUILT_IN_PAGE_KINDS` with a non-`BuiltInItemKind` id: it draws via `cards.kinds`, gets a `KindKit` without `choiceList`, and `default` needs a `cards.kinds.memory_review`. Route (b) adds `memory_review` to `BuiltInItemKind`: a named `LayoutCards` card, its own kit in `BUILT_IN_KITS` (which could expose `choiceList`), and `BUILT_IN_KIND_SPECS`. Route (b) touches the Layout contract every user layout types against.
2. **Owning plugin.** Forms itself (both arrays), or a separate plugin (managers?) through `formsMainKey`/`formsPageKey.registerKind`. No plugin registers a kind today.
3. **Wire keys.** The ids for `argsKey` / `bodyKey` / `resultKey` (e.g. `memory_reviews` / `memory_review_answers` / `memory_reviews`), which must miss the reserved keys. `fingerprintJoinsWhenEmpty` must be false so old fingerprints stay stable.
4. **Item fields.** The named parts, with required vs optional (If kept is optional in today's parse) and limits:
   - title or rule name
   - summary
   - intro
   - rule
   - evidence `[{lead, text}]`, and whether `lead` is free text or an enum (Built/Gone/Untrue now…)
   - if_kept
   - if_discarded
   - sources: markdown, or a structured list
   - records `["managers/D2", …]`
   - choices
   - recommend
   - rationale
   - `layout`, and whether `approves`/`research` carry over
5. **Choices.** Whether Keep/Discard are fixed by the kind or agent-sent. The answer and result shape: reuse `AnswerEntry`/`answerResult` (choice, choice_text, notes, dont_ask…), or a `keep|discard` verdict field. Whether results carry `records` back so the caller can act per record.
6. **Rail and number.** `railOrder` relative to findings and questions (question is 20), and the `railPrefix`.
7. **Review semantics.** Whether `pass_round` may change its recommend/rationale (its parse must accept them). Whether a reviewer may settle it (it is treated like a question unless the kind adds a refusal). Whether research-required applies (it applies to questions only today). Its `reviewText` line.
8. **Card drawing.** Reuse `kit.findingCard` (its input does not fit the parts; `performance` is required), keep the hand-built `ui-finding-card-*` article, or add a new shared UI part. Whether the evidence list draws as lead/text rows (today's layout parses but never draws it).
9. **Out-of-app readers.** Teach the new key to look-checks `ITEM_FIELDS`, the recall hook, the relay's `not_started` empty lists, and retro. Or leave them blind to it.
10. **Tool text.** Fixing `askRoundDescription` to list the registered kinds (the followup) versus adding a fourth hardcoded sentence. Also where the skill documents the new list.
11. **Migration.** What happens to the `memory-review-factory` layout and to producers still sending Memory Review as questions.
