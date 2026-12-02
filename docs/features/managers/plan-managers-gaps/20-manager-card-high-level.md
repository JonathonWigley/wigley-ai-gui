# 20 — A manager's card in the sessions side bar is high level: title, Manager flow chip, Needs you and context

Status: done
Type: Task
Rung: hard · a new sessions seam (brief rows) through the contract, the parts host and the default layout, used by
usage, the workflow chip's slim build reused, and the managers foot and tag taken out
Wave: 7 · Depends on: 10 (same sessions files; `slimParts`), 11 (the chip the card shows), 13 (both list `src/plugins/managers/page/start.ts`), 14 (both list `src/plugins/managers/main/selftest-script.ts`)
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/sessions/contract.ts`
- modify `src/plugins/sessions/page/sidebar-view.ts`
- modify `src/plugins/sessions/page/layout/sessions-parts.ts`
- modify `src/plugins/sessions/layouts/layout.d.ts`
- modify `src/plugins/sessions/layouts/default/layout.js`
- modify `src/plugins/sessions/layouts/default/layout.css`
- modify `src/plugins/usage/page/start.ts`
- modify `src/plugins/managers/page/start.ts`
- delete `src/plugins/managers/page/manager-foot.ts` and `src/plugins/managers/page/manager-foot.test.ts`
- modify `src/plugins/managers/layouts/layout.d.ts`
- modify `src/plugins/managers/layouts/default/layout.js`
- modify `src/plugins/managers/layouts/default/layout.css`
- modify `src/plugins/managers/page/layout/read-managers-layout.ts`
- modify `src/plugins/managers/main/selftest-script.ts` (the tags line)
- modify `src/plugins/managers/manifest.ts` (the header comment, if it names the foot)
- modify `src/plugins/chat/contract.ts`
- modify `src/plugins/chat/page/session-part.ts`
- modify `src/plugins/chat/page/start.ts` (the export's wiring)
- modify `src/plugins/chat/layouts/layout.d.ts`
- modify `src/plugins/chat/layouts/default/layout.js`
- test `src/plugins/sessions/page/layout/sessions-parts.test.ts`
- test `src/plugins/sessions/page/sidebar-view.test.ts`
- test `src/plugins/sessions/layouts/default/layout.test.ts`
- test `src/plugins/usage/page/start.test.ts`
- test `src/plugins/managers/page/start.test.ts`
- test `src/plugins/chat/page/session-part.test.ts`
- test `src/plugins/chat/layouts/default/layout.test.ts`
Bookkeeping: `CHANGELOG.md` — under `## Unreleased` › `### Changed`: `A manager's card in the side bar is high level: its title, its Manager flow tag, Needs you and its context. Its run time, profile, chatroom badge, worker counts and Manager tag are gone, the Answers forms tag moves to its session's header, and a size run inside it shows only in its session.`. The main agent writes it when it commits the group, so groups of one wave never clash on the file.

Consumes:
- `SessionPart.slimBuild`, the kit's `slimParts` and the slim row path in `sessions-parts.ts` ← 10; workflow's chip
  `slimBuild` (badge and stage tag, the base's when the flow has one, no nested tag) ← 10
- the Manager flow base on each manager row ← 11

Produces:
- `SessionPart.briefBuild?(parent: HTMLElement, sessionId: string): { dispose?(): void }` in
  `src/plugins/sessions/contract.ts`.
- `SidebarSection.briefTopRows?: true` in `src/plugins/sessions/contract.ts`.
- `SessionRowInput.brief: boolean` in `src/plugins/sessions/layouts/layout.d.ts`.
- `ChatPageExports.setHeaderTag(sessionId: string, sourceId: string, tag: RowTag | null): void` in
  `src/plugins/chat/contract.ts` (`RowTag` from sessions' contract).
- `SessionFactsInput.tags: readonly RowTag[]` in `src/plugins/chat/layouts/layout.d.ts`.

The design is `docs/features/session-groups/design.md` (brief rows), `docs/features/workflow/design.md` § Where it
draws ("Slim row chip"), and `docs/features/managers/design.md` § The side bar.

## Decisions

**What draws on a manager's card today, and what stays.** The card's parts are other plugins' row parts:
`chat.rowClock` (the run time, `chat-row-clock`), `chat.rowProfile`, `chatroom.badge` (`3 new` / `@2`),
`workflow.chip` (with 09, `Mg Managing · 4 open` and the nested size tag), `usage.rowLine` (context), `usage.rowCache`,
`agent-lines`' working line, `unity-pool.badge`, builds' row parts, and managers' own `managers.foot`
(`3 workers · 3 working`). The title line holds the row tags (`Manager`, `Answers forms`) and the activity label. The
card keeps the title (with its fold chevron), the Manager flow chip without its nested tag, a Needs you Tag, and the
context line, and nothing else (the mock: chip on the title line, context under it).

**The seam: brief rows, owned by the section.** Managers already marks its rows through its `SidebarSection`
(`claims`, `parentOf`, `nestedLine`); a manager row is a top row of that section. The section sets `briefTopRows:
true`, and sessions draws every top row of such a section **brief**. Sessions, chat and the other plugins never learn
of managers: a brief row is a sessions idea, and each part says whether it has a brief form.
- A brief row is a card row (`slim` false, `brief` true). Its title line holds the fold chevron, the title, then the
  slim parts (`kit.slimParts`, which 10 allows only on slim rows, is allowed on brief rows too), then its tags and a
  Tag only for an activity that needs the user (tone `attention` or emphasis `urgent`), as a slim row does, with the
  status edge only with that Tag. No other activity label draws.
- Its foot holds `kit.contributedParts`, which on a brief row draws only the parts that have a `briefBuild`, in the
  parts' usual order, each through its `briefBuild`; a part with none draws nothing there. Logging, throwing and
  `dispose` follow `build`'s rules. The tooltip parts still join the row's tooltip.
- A brief row whose layout leaves `slimParts` out gets them appended to the title line as on a slim row; one that
  leaves `contributedParts` out gets the brief parts appended at its end.
- A section without `briefTopRows` draws as today; nested rows are never brief.

**Parts on a brief card.**
- The title line's chip is workflow's chip `slimBuild` from task 10, unchanged: the base's badge and stage tag
  (`Mg Managing · 4 open`) with no nested run tag, no running or Headless tag. So "a manager's card shows no size run"
  needs no rule of its own: the chip's slim form already leaves it out. Workflow is not touched.
- `usage.rowLine`: `briefBuild` is its `build` (the context line). `usage.rowCache` gets none.
- Nothing else: the run time, profile, chatroom badge, working line, pool badge and builds parts have no `briefBuild`
  and draw nothing on a brief card.

**Managers.**
- Its section sets `briefTopRows: true`.
- The `managers.foot` row part goes, with `managerFoot`, its input and its layout part, and `manager-foot.ts`.
  `workersText` (used by the end toast) moves into `start.ts` or a small file beside it; the toast text is unchanged.
- Managers sets no row tag. The `Manager` tag goes, because the `Mg` chip names the role. `Answers forms` moves to
  the manager session's hub header, beside its other tags (Harness #346, settled under the user's "no details in the
  card"). The page sets it with chat's `setHeaderTag(rowId, 'managers.answers', ANSWERS_TAG)` while the switch is on,
  and with null when it is off or the row is untagged. The page log line `tags <title>: …` is `tags <title>: Answers forms` while the switch is on and `tags <title>: none`
otherwise (the old `Manager` text is gone). `tagsText` returns `Answers forms` or `none` only; `followTags` keeps
whether a row is a tagged manager in a separate flag beside the logged text, so a manager with the switch off (text
`none`) is still known as one and logs nothing extra on tagging.

**Self-test script edits** (`src/plugins/managers/main/selftest-script.ts`), all of them:
- Group 1, the last step: remove the `foot <BOSS_TITLE>: 1 worker` expectation; reword that step's `why` to `The worker
draws slim with its line.`; reword the group's `why` to drop "with the manager's foot line".
- Group 2, the `[managers] tags` expectation: `^\[managers\] tags <BOSS_TITLE>: Answers forms$`.
- Group 2, the `answers-tag` screenshot: it shows the hub header now. Add a step before the `Space b f` step that
shows the hub on the boss row: step to the boss row, then press the key bound to chat's `chat.toggleSideParts` (the
"hide or show the session hub" command in `src/plugins/chat/manifest.ts`; the worker finds its key in the keymap and
expects `[chat] ...` the line that command logs, or adds one in chat's page if it logs none). Its `why`: `The hub
header carries the Answers forms tag.` If chat has no key for it, the managers page calls `showHubForNow` from the
chat page's exports (`ChatPageExports`) while the self-test runs, and the script expects the line that call logs;
report which route was taken.

**Chat's header tags.** `setHeaderTag` mirrors sessions' `setRowTag`:
- One tag per source on a session.
- Tags draw in the order each source first set a non-null tag in this page's life, and an equal tag draws nothing
  new.
- A tag set before the session's hub exists shows once it does. Every page load starts with none.
- The Session facts part (`chat.session`) passes them as `SessionFactsInput.tags`.
- The default layout draws them in `chat-session-tags` after the model and effort tag, each through `kit.tag` with
  its tone. The header redraws when they change.
- The managers layout comment at the head of `layout.d.ts` drops the foot.

**Demo.** The managers demo step shows the brief card (11 gives the demo manager its chip). No new beat.

GIVEN a manager row with a running Small run, 3 workers, a Needs you and 279k context WHEN the side bar draws THEN its
card shows the chevron, title, `Mg Managing · 4 open` without the `S` tag, a solid Needs you Tag and the context line,
and no run time, profile, chatroom badge, worker counts, `Manager` or `Answers forms` tag
GIVEN a manager whose answers switch is on WHEN its hub shows THEN its header's tags end with an `Answers forms` tag
GIVEN a worker or any other row WHEN the side bar draws THEN it draws as before, with its run time and badge
GIVEN a manager row with no activity that needs the user WHEN it is idle THEN its card draws no activity label

## Tests

- `briefRow_PartsWithBriefBuild ($case)` in `sessions-parts.test.ts`, an `it.each`: `brief draws only briefBuild`,
  `a part with no briefBuild draws nothing`, `slimParts allowed on a brief row`, `slimParts left out: appended to the
  title line`, `a full row still draws build`, `briefBuild throws: logged, others draw`. Breaks if the run time or the
  badge leaks onto a manager card, the chip falls off it, or a brief build replaces a full row's part.
- A `sidebar-view.test.ts` case: a top row of a section with `briefTopRows` gets `brief: true`, its nested rows and
  every row of a section without it `brief: false`. Breaks if a worker row or a Recent row goes brief.
- A default sessions layout case: a brief card draws the slim parts after the title, a needs-you Tag, and no `idle` or
  `Turn finished` label, over a foot of the brief parts. Breaks if the brief card keeps the activity label.
- A usage page case: `usage.rowLine` has a `briefBuild`, `usage.rowCache` none.
- Managers `page/start.test.ts`: the section registers `briefTopRows: true`; no `managers.foot` part is added; the
  page sets no row tag, and calls `setHeaderTag` with `Answers forms` while the switch is on and null when it is off
  or the row is untagged. Change the existing `managers.foot` rows and `MANAGER_TAG` cases.
- `headerTags ($case)` in `session-part.test.ts`, an `it.each`: `set shows`, `null removes`, `first-set order kept`,
  `equal tag draws nothing new`, `set before the hub exists shows once it does`. Breaks if Answers forms leaves the
  hub header or two sources' tags swap order.
- A default chat layout case: the header draws the tags after the model and effort tag, with their tones.

Done when: compiles; `npm run typecheck` and `npm run lint` pass; `grep -rn "managerFoot\|managers.foot" src` prints
nothing; the managers self-test script has every edit listed under Self-test script edits and `npm run selftest -- --plugin managers` passes; the test gate runs the tests above.

Commit: one commit for the group.

## Proof

Commit 6337882e · proof: diff read: Produces present (briefBuild, briefTopRows, brief, setHeaderTag, SessionFactsInput.tags); grep managerFoot|managers.foot in src prints nothing; npm run typecheck passes · concerns: self-test hub step uses l (listShow) since chat.toggleSideParts would hide the default-shown hub; chat never forgets a closed session's header tags; .session-row--brief CSS not checked against DESIGN.md; two new sessions-parts test assumptions unrun; design.md ~123 names a Manager tag in the hub header
