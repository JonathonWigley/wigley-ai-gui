# 05 — The cards block in a worker's note

Status: done
Type: Task
Rung: standard · default
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/cards-block.ts` · modify `src/plugins/managers/main/worker-note.ts` ·
           `src/plugins/managers/main/worker-decisions.ts` · `src/plugins/managers/main/start.ts` ·
           test `src/plugins/managers/main/cards-block.test.ts` · `src/plugins/managers/main/worker-note.test.ts` ·
           `src/plugins/managers/main/worker-decisions.test.ts` · `src/plugins/managers/main/link-notes.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `goal`, `doneWhen`, `plan`, `DoneLine` ← 01 · `WorkerPacket`, `createWorkerPackets`' `labelOf` (in the tree)
Produces:  `export function cardsBlockOf(cards: readonly CardDetail[]): string | null` and
           `export type CardDetail = Pick<Initiative, 'id' | 'title' | 'text' | 'goal' | 'doneWhen' | 'plan'>` in `src/plugins/managers/main/cards-block.ts`
           `details: string | null` on `WorkerPacket` in `src/plugins/managers/main/worker-note.ts`

Decisions:
- The block, one per note, blank line between cards, each part left out when the card has none:

  ```
  Your cards in full:
  <id> — <title>
  Request: <text>
  Goal: <goal>
  Done when:
  - L1 (met): <text>
  - L2: <text>
  Plan: <folder>
  ```

  A dropped line is left out. A request over 1500 code points is cut and ends `… (intake show <ledger> <id> for the rest)`.
  Null when no card is listed.
- `workerNote` puts it right after its first block, before the research index.
- `isSamePacket` in `link-notes.ts` compares `cards` and `decisions` only, so `details` never causes a `link-changed`. Its
  comment on `Told` says so; the code there does not change.
- `createWorkerPackets`' `labelOf` returns the card's whole `CardDetail` in place of title and text; its one caller in
  `start.ts` already returns the `Initiative`, so only that comment changes there.
- The note names no workflow skill.

GIVEN a card with a goal, one met, one open and one dropped line WHEN the note is built THEN the block holds the first two with `(met)` on the met one
GIVEN a card with neither goal nor lines nor plan THEN its entry is the id, title and request
GIVEN a running worker WHEN a line of its card becomes met THEN no `link-changed` goes out
GIVEN a card no list holds THEN the block leaves it out and the cards line still names it

Tests:     `cardsBlockOf` table · the block's place in `worker-note.test.ts` · `a card's goal change sends nothing` in `link-notes.test.ts`
Done when: `npm run typecheck` exits 0
Commit:    one commit for the group

## Proof

Commit e11dae7d4 · proof: diff read; typecheck, lint and src/plugins/managers tests (1875) pass on the wave · concerns: a request or goal holding blank lines can look like a break between cards
