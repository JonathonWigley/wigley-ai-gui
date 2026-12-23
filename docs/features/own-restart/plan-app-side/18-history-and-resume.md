# 18 — History and the resume list

Status: done
Type: Task
Rung: hard · one history built from several transcripts, read by two paths and three openers
Wave: 7 · Depends on: 01, 08, 16
Plan: [plan.md](plan.md)

Starts once the user has signed off 01's look.

Files:
- create `src/plugins/chat/main/chain-history.ts`
- modify `src/plugins/chat/main/chat-sessions.ts` · `src/plugins/chat/main/carried-conversations.ts`
- test `src/plugins/chat/main/chain-history.test.ts` (create) · `src/plugins/chat/main/carried-conversations.test.ts` · `src/plugins/chat/main/chat-sessions.test.ts`

Trees: wigley-ai-gui@main

Consumes:
- the `restart` entry kind, `withoutCarriedEntry`, `restartText` ← 01
- `carried.chainOf`, `noteSpansOf`, `isCarriedAway`, and `openRow`'s `pastHostSessionIds` ← 08
- the live line's id `restart:<to>`, and the replay that leaves note spans out ← 15, through 16
- the fake's `setHistory` ← 05, through 16

Produces:

```ts
// carried-conversations.ts
CarriedConversations.endOf(hostSessionId: string): string      // the id itself when it was not carried away

// chain-history.ts
export function restartEntryOf(swap: CarriedSwap): ChatEntry    // id `restart:<to>`
export function chainHistory(chain: readonly CarriedSwap[], hostSessionId: string, before: number | null,
  read: (hostSessionId: string, before: number | null) => Promise<ChatEntry[]>,
  spansOf: (hostSessionId: string) => readonly NoteSpan[]): Promise<ChatEntry[]>
```

15 builds its live line with its own code; this task moves it to `restartEntryOf`, so both have one shape.

## Decisions

**The chain's history.** `chainHistory` reads every conversation of the chain, oldest first, and puts each swap's line between
its two conversations. The reads run side by side.
- `before` goes to the last conversation alone. The earlier ones have ended, so each is read whole with null. An attached row
  passes its process's start there, and the replay gives the rest.
- The line comes even when the last conversation's own part is empty: after an attach its entries all come from the replay.
- An entry whose `at` is inside a note span of its own conversation is left out. Both ends count as inside.
- Each entry goes through `withoutCarriedEntry`, its `raw` left whole; a null leaves it out. The page draws what it gets.
- With an empty chain and no span the result is the read's own list, so a session that never restarted is as today.
- An entry id met in two conversations is kept for the first; the later one becomes `<conversation id>:<id>`, since the
  page keys its rows by id.

**A conversation whose transcript is gone** does not stop the others. `readHistory` answers one notice in its place, as
today, and the lines around it stay. Today's notice id, `history:unread`, would be the same for two, so an earlier
conversation's is `history:unread:<conversation id>`. The row's own keeps today's.

**Both readers use it**
- `prependHistory` calls `chainHistory` with `session.historyBefore` in place of one `readHistory`. Its checks after the read stay.
  Before it joins the lists it drops a shown `restart` entry that the history brings too: a swap finished during the attach (16)
  has already put its line.
- `resume` reads by itself and passes `entries` to `openAndStart`: its `readHistory` call becomes `chainHistory` with a null
  `before`.
- `runUnheldStep` and `resumeOnHarness` drop the shown chat and read it again through `historyReadOf`. They reach the chain
  through `prependHistory` and need no change; a test pins it.
- The saved usage is still read for the row's own conversation alone: the others' context is not in use.
- An opened line works after an app start with no more code: `restartText` finds the entry by id, and the entry holds the path.

**A resume takes the chain**
- `resume` first moves the asked id forward with `carried.endOf`, then goes on with that id everywhere: the open-row checks, the
  process search, the read and the start. A stash, a work item or a saved run can hold an id from before a restart; without
  this it would open the old half beside the row that went on.
- `endOf` follows `from` to `to`, takes the latest `at` when one conversation has two swaps, and stops at an id met twice.
- `openAndStart` and `openAndAttach` get `pastHostSessionIds`: each `from` of the chain, oldest first. So the row owns the
  chain's open forms. Recently closed, the stash, the start prompt, scoped agents and work all open through `resume`; none of
  them changes.
- A new conversation and an adopted run pass `[]`, as 08 left them.
- `adoptedRowOf` moves its id forward with `carried.endOf` too. A scheduled run the session host still lists after its row
  restarted then finds that row, and no second row opens on the old half.

**The lists**
- `pastSessions` leaves out an id that `isCarriedAway`, beside its two filters. It covers `projectPastSessions`, which calls it.
- `resumeSections`' `isResumable` answers false for such an id. Every section asks it, so no section changes.
- **Title** in `pastSessions`: the title the chain's oldest conversation has in the harness's whole list, read before the
  filters. With that one gone from the list, the next oldest that is there, the entry's own title last. `modified` stays the
  entry's own. A section's rows keep their titles: they come from the row, whose titles a swap does not change.
- `/clear` after a swap: the cleared conversation was not carried away, so it keeps its entry, and opening it brings its chain.
- An undone swap is not in the record, so its old conversation stays listed. Its unused id has no transcript, since no
  message was written to it, or one that a failed first write left: it is then listed under that text, cut of the carried
  part.

## Behaviour

GIVEN conversations A, B and C carried in turn WHEN C is opened again after its row closed THEN Chat shows A, a line, B, a line
and C, and the row's past ids are A and B

GIVEN an app start with C's process still running WHEN the row attaches THEN the same chat shows, with each line once

GIVEN B's transcript is deleted WHEN C opens THEN A and C show in full, with one notice between the two lines

GIVEN A in the session stash from before the restart WHEN it is opened THEN the row of C comes up, or C is resumed

GIVEN a folder with A, B and C saved WHEN its saved sessions are listed THEN there is one entry, C, under A's title

GIVEN a session that never restarted WHEN it opens THEN `history` is called once with today's arguments

## Tests

`chain-history.test.ts`
- `chainHistory_Chain_InOrderWithLines`: rows for none, one swap, two, an empty last part
- `chainHistory_Before_OnlyTheLast`
- `chainHistory_NoteSpan_LeftOut`: rows for before, at each end, inside, after, and a span of another conversation
- `chainHistory_CarriedText_Cut`: rows for text after it, nothing after it, nothing but an image; `raw` unchanged
- `chainHistory_SameEntryId_BothKept`

`carried-conversations.test.ts`
- `endOf_Conversation_WhereItWent`: rows for not carried, one, three in a chain, two swaps from one, a cycle

`chat-sessions.test.ts`
- `resume_Chain_WholeHistoryAndPastIds`: rows for the end's id, the oldest, a middle one; then with the end's row already open
- `resume_ProcessRunning_TakesPastIds`: the attach path
- `adopt_IdCarriedAway_AnswersTheRowThatWentOn`: no second row, no process started
- `restore_Chain_LinesOnce`: rows for attached, resting, and a swap that recovery finished
- `history_MemberUnreadable_OneNoticeEach`: two members gone; ids differ
- `unheldStep_Chain_ReadAgainWhole`
- `restartText_AfterRestore_ReadsTheFile`
- `pastSessions_Chain_OneEntryUnderTheOldestTitle`: rows for the oldest present, gone, and an undone swap
- `resumeSections_CarriedAway_NotResumable`; `resumeSections_ClearedAfterASwap_StillListed`

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/chat/main/chain-history.test.ts src/plugins/chat/main/carried-conversations.test.ts src/plugins/chat/main/chat-sessions.test.ts` passes
- `npm run lint` passes, except its changelog line

Commit: one commit for the group

## Proof

Commit d7137c793 · proof: chain-history 16, carried-conversations 21, chat-sessions 1,069, chat start 155 and conversation-swap 102 tests pass, each file alone; typecheck passes; the whole run follows · concerns: agent-chat/design.md, Taken in late, still says mailTakenInLate fires once and names no recovered mail (goes to 21); an unread-history notice made in the very millisecond a note span ends is left out; adopting a carried-away run with no open row opens the old half, as the plan says
