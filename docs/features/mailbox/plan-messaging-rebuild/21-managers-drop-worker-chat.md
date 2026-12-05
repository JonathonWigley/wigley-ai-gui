# 21 — The managers page drops Worker chat

Status: done
Type: Task
Rung: standard · a removal that leaves the hub's Initiatives part (`src/plugins/managers/page/hub-sections.ts`, `initiativesKind`) as the one section, adding no interface
Wave: 4 · Depends on: 06
Plan: [plan.md](plan.md)

The manager hub's Worker chat goes, with its model, layout part, command, demo sample and the `managers.notifications`
types: 06 stopped publishing them, and the mailbox's Messages section (09) takes their place in every side pane. The
Initiatives section is left as it is.

Files:
- modify `src/plugins/managers/page/hub-sections.ts`
- modify `src/plugins/managers/page/start.ts`
- modify `src/plugins/managers/page/demo-steps.ts`
- modify `src/plugins/managers/layouts/layout.d.ts`
- modify `src/plugins/managers/page/layout/read-managers-layout.ts` (drops `workerChat: true` from `LAYOUT_PARTS`)
- modify `src/plugins/managers/layouts/default/layout.js`
- modify `src/plugins/managers/layouts/default/layout.css`
- modify `src/plugins/managers/manifest.ts`
- modify `src/plugins/managers/contract.ts`
- delete `src/plugins/managers/page/worker-chat-model.ts`, `src/plugins/managers/page/worker-chat-model.test.ts`
- test `src/plugins/managers/page/hub-sections.test.ts`
- test `src/plugins/managers/page/demo-steps.test.ts`
- test `src/plugins/managers/layouts/default/layout.test.ts`

Consumes: `src/plugins/managers/manifest.ts` and `src/plugins/managers/page/start.ts` as 06 leaves them (06 adds
`'mailbox'` to `dependsOn.main` and `reads.page`, and moves the card's waiting count to `mailbox.views`); main no longer
publishes `managers.notifications` ← 06

Produces:
- `HubSections` in `src/plugins/managers/page/hub-sections.ts` without `workerChat` and `showAllWorkerChat`;
  `HubSectionsDeps` without `notificationsOf` and `now`
- `ManagersPageDemoDeps` in `src/plugins/managers/page/demo-steps.ts` without `showNotifications`
- `managersManifest.commands` in `src/plugins/managers/manifest.ts` without `showAllWorkerChat`

Decisions:
- **Hub sections** (`hub-sections.ts`): `workerChatKind`, the `workerChat` side part (`managers.workerChat`, order 22),
  `wholeChats`, `SHOW_ALL_WORKER_CHAT`, `showAllWorkerChat`, the `notificationsOf` and `now` deps and the
  `workerChatModel` import go. `SectionKind.summaryTone` goes with its only user. The section-holding machinery stays
  for Initiatives.
- **Page start** (`page/start.ts`): the `managersNotificationsSlot` read, `sampleNotifications`, `notifications.on`,
  `chat.addSidePart(hub.workerChat)`, the `showAllWorkerChat` command handler, the demo's `showNotifications` dep and
  the `ManagerNotification` import go; the part's header comment drops Worker chat, `managers.notifications`,
  `showAllWorkerChat` and the sample notifications.
- **Demo step** (`page/demo-steps.ts`, `managers.section`): `SAMPLE_NOTIFICATIONS`, `sampleNotifications` (with its
  `chatroom` fallback sender), `WORKER_CHAT_SECTION`, its `showHubForNow` hold and the `showNotifications` dep go;
  `worker-chat-model.ts` leaves its `files`. Caption pinned: `Manager sessions hold their workers in the Managers
  section, each worker nested under its manager with its workflow chip, and a manager's hub lists the initiatives that
  need you, with the workers that have them.` The step's own comment drops the Worker chat and notifications.
- **Layout** (`layout.d.ts`, `default/layout.js`, `default/layout.css`): `WorkerChatMessage`, `WorkerChatInput`,
  `WorkerChatKit` and the `workerChat` part go, with the header comment's Worker chat lines; the default layout's
  `workerChat` and every `.managers-worker-chat*` rule go.
- **Manifest**: the `showAllWorkerChat` command goes; the header comment drops the Worker chat hub section and the
  `showAllWorkerChat` sentences (`toggleHubFold` alone acts on its run's target, else the focused pane's session); the
  `layout` setting's description reads `… and a manager hub's Initiatives draw in: …`. No keymap entry names the
  command (checked: none in `src` or `docs/keymap.md`).
- **Contract**: `ManagerNotification`, `managersNotificationsSlot` and the `NoticeKind` import go.

GIVEN a tagged manager's session WHEN its hub draws THEN it holds the Initiatives section and no Worker chat section

GIVEN the `managers.section` demo step WHEN it enters THEN it holds the Managers section and the Initiatives hub
section, shows each worker's sample flow and the first manager's sample initiatives, and shows no sample notifications

Tests:
- `hub-sections.test.ts`: the Worker chat cases and the `managers.showAllWorkerChat` runner branch go; the
  Initiatives cases stay as they are.
- `demo-steps.test.ts`: `enter_HoldsTheSectionAndShowsEachWorkersSample` drops its notifications expectations and the
  Worker chat hub hold; the fake loses `showNotifications`.
- `layout.test.ts`: the `workerChat` cases go.

Live checks deferred to `17-final-verification.md`: a manager's side pane shows Initiatives and the Messages section,
with no Worker chat (expected); the `managers.section` demo step plays with no Worker chat (expected).

Done when: `npm run typecheck` passes; `grep -rnE "workerChat|WorkerChat|showAllWorkerChat|ManagerNotification|managersNotificationsSlot|managers\.notifications|managers-worker-chat|chatroom" src/plugins/managers` prints nothing; the test gate runs the tests above.
Commit:    one commit for the group

## Proof

Commit 65ec5404d · proof: diff read; wave-4 typecheck and lint clean (e509dede4 fixed the manifest's doubled word) · concerns: a comment in managers page/start.ts wraps oddly
