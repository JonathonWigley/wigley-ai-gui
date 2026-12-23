# 03 — The two tools

Status: not started
Type: Task
Rung: standard · default
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/card-tools.ts` · test `src/plugins/managers/main/card-tools.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `refine`, `settle`, `CardRefinement`, `SettleWrite`, `WriteOutcome` ← 01 · `BoardWriter.write`, the `verdict` `CardMove`, `CardVerdict`, `SessionCommits` in `src/plugins/checks/contract.ts`,
           `ToolDefinition`, `ToolSession`, `ToolCallContext` in `src/plugins/sessions/contract.ts` (in the tree)
Produces:  `export const CARD_TOOLS: ToolDefinition[]`, `export const SET_CARD_GOAL = 'set_card_goal'`, `export const SETTLE_CARD = 'settle_card'` and
           `export function createCardTools(deps: CardToolsDeps): (session: AgentSession) => ToolSession` in `src/plugins/managers/main/card-tools.ts`
           `export interface CardToolsDeps { cardsOf(row: string): readonly CardId[]; cardOf(card: CardId): Promise<Initiative | null>; commitsOf(row: string, named: readonly string[]): Promise<SessionCommits>; writer: Pick<BoardWriter, 'refine' | 'settle' | 'write'>; settled(row: string, card: CardId, owes: readonly CardId[]): void; timers: Timers; newKey(): string; log: PluginLog }`

Decisions:
- `set_card_goal`: `card`, and at least one of `goal`, `add_lines`, `reword_lines [{line, text}]`, `drop_lines [{line, why}]`; `source`. Its description says to
  put the whole refinement in one call, since the first change alone needs no source.
- `settle_card`: `card`, `not_checked` (required, `none` for nothing), `met [{line, evidence}]`, `stopped`, `owes [{kind, target}]` with kind `install`,
  `push`, `send` or `do`, `commits [{repo, hash}]`, `decided`, `follow_ups`, `paths`,
  `judged {verdict, measured, source}`.
- A malformed call answers with every field at fault. A card the session is not linked to answers with the cards it is linked to, before any write.
- **Commits**: one `commitsOf(row, hashes)`. `pushed` goes as pushed; `unpushed` and `lost` as not pushed; `unknown` refuses the call, naming the
  hash. A read that fails refuses too, with its reason: a settle that says pushed must be true.
- **`judged`** is this card's verdict, when the work checked the claim the card carries. It is written with `writer.write`, after the commit
  check and before the settle, since the settle may close the card and a closed card takes no verdict. A verdict not `written` or
  `unchanged` stops the call before the settle, with the tool's reason. Its description says to give the verdict here, not only in the result.
- **Key**: `context.toolUseId`, else `newKey()`.
- **`not-yet`** (the link is still on its way): try again after 1 s, 2 s and 4 s, then answer `not-yet` with its reasons. No other outcome is tried again.
- **Answer**: after a write, read the card fresh and say whether it closed, each line left with its text, and each ask card with its
  target. A failed fresh read says the settle is written and the rest unread. A refusal comes back as the tool printed it.
- `settled` runs once for a `written` settle, never for an `unchanged` one.

GIVEN a settle that meets the last line THEN the answer says the card is done
GIVEN a line left open and no `stopped` THEN the tool's refusal comes back naming it
GIVEN one pushed and one unpushed hash THEN each goes as its own kind; an unknown one refuses the call with no write
GIVEN a `judged` and the last line met THEN the verdict is written before the settle; a refused verdict writes no settle
GIVEN two `not-yet` answers then `written` THEN one answer, `written`
GIVEN a card of another session THEN an error naming this session's cards, and no write

Tests:     `card-tools.test.ts`, a table per tool over a fake writer
Done when: `npm run typecheck` exits 0
Commit:    one commit for the group

## Proof
