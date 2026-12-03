# 07 — Chat-only rows: the manager's composer

Status: not started
Type: Batch
Rung: hard · renames a chat contract seam across plugins and reshapes the composer's layout contract
Wave: 3 · Depends on: 04 (both modify `src/plugins/managers/main/start.test.ts` and `src/plugins/workflow/main/start.test.ts`)
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/chat-sessions.ts` · test
           `src/plugins/chat/main/chat-sessions.test.ts` · test `src/plugins/chat/main/chat-slots.test.ts` · modify
           `src/plugins/chat/main/start.ts` · modify `src/plugins/chat/main/preview/chat-preview.ts` · modify
           `src/plugins/chat/page/entry-list.ts` · test `src/plugins/chat/page/entry-list.test.ts` · modify
           `src/plugins/chat/page/chat-view.ts` · test `src/plugins/chat/page/chat-view.test.ts` · modify
           `src/plugins/chat/page/composer-kit.ts` · test `src/plugins/chat/page/composer-kit.test.ts` · modify
           `src/plugins/chat/page/composer-input.ts` · test `src/plugins/chat/page/composer-input.test.ts` · modify
           `src/plugins/chat/page/chat.css` · modify `src/plugins/chat/layouts/layout.d.ts` · modify
           `src/plugins/chat/layouts/default/layout.js` · test `src/plugins/chat/layouts/default/layout.test.ts` · test
           `src/plugins/chat/page/chat-commands.test.ts` · test `src/plugins/chat/page/start.test.ts` · modify
           `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/start.test.ts` · modify
           `src/plugins/agent-form-fakes.test-support.ts` · modify `src/plugins/chatroom/main/board.test-support.ts` · test
           `src/plugins/auto-retro/main/retro-done.test.ts` · test `src/plugins/auto-retro/main/start.test.ts` · test
           `src/plugins/permission-review/main/start.test.ts` · test `src/plugins/scheduling/main/start.test.ts` · test
           `src/plugins/work/main/job-runner.test.ts` · test `src/plugins/work/main/signals.test.ts` · test
           `src/plugins/workflow/main/start.test.ts` · test `src/plugins/workflow/page/start.test.ts`
           (the file list is `grep -rln "hidesNotices\|addNoticeHiding\|NoticeHiding\|setHidesNotices" src` measured at
           plan time, re-verify; tsc names any other)
Consumes:  `ChatSessionInfo.compaction: SessionCompaction | null` (exists, `src/plugins/chat/contract.ts`)
Produces:
- in `chat/contract.ts`: `addNoticeHiding` → `addChatOnly(read): ChatOnlyHandle`, `NoticeHidingHandle` →
  `ChatOnlyHandle`, `ChatSessionInfo.hidesNotices` → `chatOnly: boolean`; in `chat-sessions.ts`, `NoticeHidingReader` →
  `ChatOnlyReader`. Same shapes, new names.
- in `chat/layouts/layout.d.ts`: `ComposerInput.chatOnly: boolean`; `ComposerKit.compacting(parent: HTMLElement):
  HTMLElement`, an app-owned slot like `working`, mounted once per draw.
Decisions:
- One flag, one reader seam: a chat-only row hides notices (today's behaviour, unchanged) and draws the composer as
  the attachments and the box alone. Managers' existing registration (`managers/main/start.ts:208`, `isRealManager`)
  moves to `addChatOnly` with the same predicate; demo managers stay full rows. Every doc comment that says "hides
  notices" for the flag says "chat-only" and what it covers.
- `entry-list.ts`'s `setHidesNotices` → `setChatOnly`; behaviour unchanged.
- Chat enforces the bare composer in the kit, so a user layout cannot draw them back on a chat-only row:
  `kit.contributedParts` places no part (returns its empty wrapper), `kit.statusLine` places an empty slot and
  `drawStatusLinePart` draws nothing, `kit.working` places an empty slot, and the fallback that prepends contributed
  parts when a layout leaves them out is skipped. No composer part's `build` runs on such a row, so their stops are not
  offered.
- The default composer layout: on `input.chatOnly` it draws `kit.compacting(panel)`, `kit.attachments(panel)`,
  `kit.box(panel)`; otherwise as today. A composer that leaves out `compacting` gets it just above the box, as `working`.
- The compacting slot: chat fills it from `tab.state.compaction` on a chat-only row and leaves it empty otherwise
  (`:empty` takes no room). The look is the user's pick from the sign-off sent through Work Harness (message #5373);
  with option 1, as `docs/features/chat-bar/design.md` § The composer holds it: a `chat-compacting-line` row of an
  accent bar pulsing across the width (`duration-pulse`, static under reduced motion, as usage's meter) and the text
  `compacting · <m:ss>` at its right in `text-12` accent. If the pick is another option, Work Harness's answer
  replaces this paragraph before make starts. The time counts from `compaction.startedAt` and ticks each second
  through the clock the activity line already ticks on (find it in `activity-dock.ts` / `composer-kit.ts`'s working
  line); no second timer per tab.
- `chat-view.ts` `applyInfo`: when `chatOnly` changes, the tab's composer redraws (`drawComposer(tab)`), so a tag or
  untag shows at once. `showCompaction` redraws the compacting slot.
- The keys stay bound on a chat-only row (`m`/`e`/`o`/`c`, `<Leader>cm`/`ce`/`co`/`cc`, `<C-c>`, `<Leader>wh`); only
  their chips and anchors are not drawn. The placement check in `AGENTS.md` § Key hints still passes through worker
  tabs.
GIVEN a row a chat-only reader marks WHEN its composer draws THEN it holds the box and no composer part, working line
or status line, and no part's `build` ran
GIVEN that row compacting since 42 s ago WHEN its composer draws THEN the compacting line reads `compacting · 0:42`;
when the compaction ends THEN the line is empty
GIVEN a manager row untagged WHEN `chatOnly` turns false THEN the composer redraws with every part and the status line
Tests:
- `composer-kit.test.ts`: a chat-only row places no contributed part and draws no status line or working line, and no
  part's `build` is called; a full row as today (existing cases); `compacting` placed twice throws as the other slots.
- `layout.test.ts` (chat default): the composer on `chatOnly` holds the compacting slot, attachments and box in that
  order; `composer_Default_PlacesEachSlotOnce` gains the compacting slot.
- `chat-view.test.ts`: a `chatOnly` change redraws the composer; the compacting line's text from a compaction started
  42 s ago, and empty after `compactionEnded`.
- `chat-sessions.test.ts`: the existing notice-hiding reader cases, renamed to `addChatOnly` / `chatOnly`.
- `managers/main/start.test.ts`: the existing hiding registration case, renamed; a demo manager stays not chat-only.
- the other listed files: the rename only.
Done when: `npm run typecheck` passes; the test gate runs the tests above.
Commit:    one commit for the group.

## Proof

