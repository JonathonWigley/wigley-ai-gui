# 07 — Chat-only rows: the manager's composer

Status: done
Type: Batch
Rung: hard · renames a chat contract seam across plugins and reshapes the composer's layout contract
Wave: 3 · Depends on: 03 (both modify `CHANGELOG.md`), 04 (both modify `src/plugins/managers/main/start.test.ts` and
`src/plugins/workflow/main/start.test.ts`)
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
           `src/plugins/workflow/main/start.test.ts` · test `src/plugins/workflow/page/start.test.ts` · modify
           `CHANGELOG.md`
           (the rename's file list is `grep -rln "hidesNotices\|addNoticeHiding\|NoticeHiding\|setHidesNotices" src`
           measured at plan time, re-verify; tsc names any other)
Consumes:  `ChatSessionInfo.compaction: SessionCompaction | null` (exists, `src/plugins/chat/contract.ts`)
Produces:
- in `chat/contract.ts`: `addNoticeHiding` → `addChatOnly(read): ChatOnlyHandle`, `NoticeHidingHandle` →
  `ChatOnlyHandle`, `ChatSessionInfo.hidesNotices` → `chatOnly: boolean`; in `chat-sessions.ts`, `NoticeHidingReader` →
  `ChatOnlyReader`. Same shapes, new names.
- in `chat/layouts/layout.d.ts`: `ComposerInput.chatOnly: boolean`, so a user layout can lay a chat-only composer out
  its own way. No new kit slot: the compacting mark lives on the box chat already owns.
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
- The default composer layout: on `input.chatOnly` it draws `kit.attachments(panel)`, `kit.box(panel)`; otherwise as
  today.
- The compacting mark is the user's pick (option 2, Work Harness #5386), on a chat-only row only, while
  `tab.state.compaction` is set:
  - the box (`boxElement`, `chat-view.ts` `createTab`, class `chat-box`) takes the class `chat-box--compacting`, whose
    `chat.css` rule sets `border-color: var(--wg-accent)`, also under `:focus-within` (the focus rule
    `.ui-input.chat-box:focus-within` must not win over it). The border is the mark that stays while the user types;
  - a hint element `chat-box-compacting-hint` inside the box, absolutely placed where the draft's first character
    sits, `pointer-events: none`, `text-13` in `accent`, text `Compacting… <m:ss>`, drawn only while the box's text
    is empty (`tab.box.text() === ''`). It hides on the first typed character and comes back when the draft is
    cleared or sent; read the box's change through its editor's update listener in `composer-input.ts` (add an
    `onTextChange` there if none exists). The box itself takes no placeholder API.
  - The time counts from `compaction.startedAt` and ticks each second through the clock the activity dock already
    ticks on while compacting (`activity-dock.ts`, `dock_Tick_CompactingWhileIdle_SendsNowEachSecond`); no second
    timer per tab. `<m:ss>` is `0:42`, `1:05`, as the working line formats its times.
  - When the compaction ends, the class and the hint go.
  - A full row (`chatOnly` false) draws neither; its compacting shows through the working line and usage's context
    line as today.
- `chat-view.ts` `applyInfo`: when `chatOnly` changes, the tab's composer redraws (`drawComposer(tab)`), so a tag or
  untag shows at once. `showCompaction` sets or clears the box mark.
- The keys stay bound on a chat-only row (`m`/`e`/`o`/`c`, `<Leader>cm`/`ce`/`co`/`cc`, `<C-c>`, `<Leader>wh`); only
  their chips and anchors are not drawn. The placement check in `AGENTS.md` § Key hints still passes through worker
  tabs.
- CHANGELOG (Unreleased, Changed), written before task 08's sentence in the same bullet: "A manager's composer is the
  chat box alone; its border turns accent and it reads `Compacting… 0:42` while empty as the session compacts. Its
  context line, workflow strip and status line are gone (the model and mode keys still work)."
GIVEN a row a chat-only reader marks WHEN its composer draws THEN it holds the box and no composer part, working line
or status line, and no part's `build` ran
GIVEN that row compacting since 42 s ago and an empty box WHEN its composer draws THEN the box has
`chat-box--compacting` and the hint reads `Compacting… 0:42`; WHEN the user types a character THEN the hint is gone
and the class stays; WHEN the compaction ends THEN both are gone
GIVEN a full row compacting WHEN its composer draws THEN the box has no `chat-box--compacting` and no hint
GIVEN a manager row untagged WHEN `chatOnly` turns false THEN the composer redraws with every part and the status line
Tests:
- `composer-kit.test.ts`: a chat-only row places no contributed part and draws no status line or working line, and no
  part's `build` is called; a full row as today (existing cases).
- `layout.test.ts` (chat default): the composer on `chatOnly` holds attachments and box in that order and no other
  slot.
- `chat-view.test.ts`: a `chatOnly` change redraws the composer; rows for the box mark — chat-only compacting 42 s
  with an empty box (class, hint `Compacting… 0:42`), the same with text typed (class, no hint), after
  `compactionEnded` (neither), a full row compacting (neither); the hint's time after one clock tick (`0:43`).
- `composer-input.test.ts`: the text-change callback fires on an edit, if task 07 adds it.
- `chat-sessions.test.ts`: the existing notice-hiding reader cases, renamed to `addChatOnly` / `chatOnly`.
- `managers/main/start.test.ts`: the existing hiding registration case, renamed; a demo manager stays not chat-only.
- the other listed files: the rename only.
Done when: `npm run typecheck` passes; the test gate runs the tests above.
Commit:    one commit for the group.

## Proof

Commit 3e53863ca · proof: diff read: addChatOnly/ChatOnlyHandle/ChatSessionInfo.chatOnly/ComposerInput.chatOnly present; typecheck pass; oxfmt fixed in follow-up commit · concerns: chat-view.test harness moved to fakeTimers + settable clock (unrun); hint offset adds CodeMirror default padding 4px/6px (live check 6); transcript turn line and hub activity dock still draw on chat-only rows
