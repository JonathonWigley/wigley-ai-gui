# 02 — Queue and request for batches

Status: not started
Type: Batch
Rung: deep · changes the persisted `queue.json` shape and the request file format the retro skill reads
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/auto-retro/main/retro-queue.ts` · modify `src/plugins/auto-retro/main/request-file.ts` · test `src/plugins/auto-retro/main/retro-queue.test.ts` · test `src/plugins/auto-retro/main/request-file.test.ts`
Consumes:  none (the tree's `RetroItem`, `RetroQueue`, `RowMail`)
Produces:  in `src/plugins/auto-retro/main/retro-queue.ts`:
           `RetroQueue.running: { items: RetroItem[]; hostSessionId: string | null } | null` (was `item: RetroItem`)
           `RetroQueue.served: string | null` (ISO 8601 UTC; `EMPTY_QUEUE.served` is null)
           `QueueEvent` member `{ kind: 'launching'; batchDue: boolean }` (was `{ kind: 'launching' }`)
           `QueueEvent` member `{ kind: 'served'; at: number }` (epoch ms; sets `served` to its ISO text)
           `export function hasBatchable(queue: RetroQueue): boolean` — true when `queued` holds an item whose trigger is not `asked`
           in `src/plugins/auto-retro/main/request-file.ts`:
           `requestFilePath(items: readonly RetroItem[]): string` — named by `items[0].hostIds[0]`, as today
           `retroRequest(items: readonly RetroItem[], mail: readonly (readonly RowMail[])[]): RetroRequest` — `mail[i]` is `items[i]`'s
           `RequestFiles.write(items: readonly RetroItem[], mail: readonly (readonly RowMail[])[]): Promise<boolean>` and `RequestFiles.remove(items: readonly RetroItem[]): Promise<void>`

Decisions:
- `afterLaunching(queue, batchDue)`: with a run already running, or nothing queued, the queue is unchanged. Else the first queued item whose trigger is `asked` runs alone (`running.items = [it]`), batch due or not. Else, when `batchDue`, every queued item whose trigger is not `asked` and whose `profile` equals the first such item's profile runs together, oldest first, and leaves `queued`; the other items keep their order. Else unchanged.
- An item with no trigger (an earlier build's) reads as `close`, so it batches.
- `afterLaunched`, `afterStart`, `afterRestoreMissed`, `withoutRun` and every other reader of `running.item` move to `running.items`. `afterStart`'s cut-short launch puts every item of `running.items` back at the head of `queued`, in order.
- `served` passes through every event unchanged but `served`.
- `parseQueue`: a running entry with `items` (a non-empty `RetroItem[]`) or with an earlier build's `item` (read as `[item]`) parses; a missing `served` reads null, a present one must be a string. The design's decision "An old `queue.json` still parses" is the rule.
- `retroRequest`: `sessions` is every item's `hostIds` entries in item order, each entry built from its own item exactly as today's one-item request builds it (until, trigger, note, manager, messages from that item's `mail[i]`).
- `version` stays 1: the request file's shape is unchanged; only the count of `sessions` grows (the skill already reads several).

GIVEN queued [close A (profile p), asked B (p), clear C (q), close D (p)] and batchDue false WHEN launching THEN running.items = [B]; queued = [A, C, D]
GIVEN queued [close A (p), clear C (q), close D (p)] and batchDue false WHEN launching THEN unchanged
GIVEN queued [close A (p), clear C (q), close D (p)] and batchDue true WHEN launching THEN running.items = [A, D]; queued = [C]
GIVEN a running batch [A, D] with hostSessionId null WHEN started THEN queued = [A, D, …rest], running null
GIVEN a queue.json whose running holds `item` and no `served` WHEN parseQueue THEN running.items = [item], served null
GIVEN two items with mail [m1], [m2] WHEN retroRequest THEN sessions[0] carries m1's messages and sessions[1] m2's

Tests:     `retro-queue.test.ts` — the launching rows above added as rows of the existing table test for `nextQueueStep` events (the file's current pattern), a `hasBatchable` case, the `served` event, and the two parse cases added to its `parseQueue` table; `request-file.test.ts` — a two-item `retroRequest` case added to its request table, and `requestFilePath` named by the first item's first host
Done when: compiles; the test gate runs the tests above. `start.ts` will not compile against the new shapes until 03 lands: 02's proof is its own files' tests plus `npm run typecheck` reporting errors only in `src/plugins/auto-retro/main/start.ts` and `start.test.ts`
Commit:    one commit for the group

## Proof
