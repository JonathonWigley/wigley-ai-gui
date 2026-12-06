# Session groups

**Contents**

- **Status** — what is built.
- **Projects** — what puts two sessions in one group.
- **Order** — the Favorites and Recent sections, recency, and the step keys.
- **Favorites** — what is favorited, how, and where it is saved.
- **Drawing** — the layout parts and what the app keeps.
- **Decisions** — choices a future change would otherwise reopen.
- **Out of scope**

The Sessions side bar groups its rows by project under a header per project, so every clone of one repo — the
user keeps several clones of `new-games-prototypes`, one per Unity editor — reads as one project.

## Status

Built, in `src/plugins/sessions/` (the project name in `main/`; the order, recency and favorites modules, the side
bar view, the layout parts and the fold store `row-folds.ts` in `page/`; the
layout contract in `layouts/`; the presenter routes in `main/presenter-routes.ts`), the row tag store
`src/shared/page/session-tags.ts`, `src/main/git/` and
`src/contracts/git.ts` (`originRepoName`), `src/shared/page/ui/drag-reorder.ts` and `src/plugins/keymap.ts`.

## Projects

A session's project is first the name a registered namer gives its folder: chat registers one for the projects in its
settings (`addProjectNamer`, `docs/features/projects/design.md` § Membership), so a folder a project covers takes
that project's name, read again at each change to the setting (the handle's `changed()`).
Otherwise it is the repo name its folder's git
`origin` URL ends in, with `.git` dropped
(`git@github-personal:JonathonWigley/ai.git` → `ai`), read through `Git.originRepoName`.
A folder in no clone or with no origin takes its folder name, and a session with no folder takes its row's
no-folder label: `<harness label> session` (`Claude Code session`, `Codex session`), or `session` for a session that
names no harness. Main resolves the name once per folder for the app's life and sets
it on the session's row as `project`; until the lookup lands the row carries the folder-name fallback, so a
clone's first session can move groups once.

The row's `label` (`new-games-prototypes-3 2`) stays per folder: it names the clone, which the user needs to tell
the Unity editors apart, and other plugins and log lines use it.

## Order

The side bar holds each section a plugin registers (`addSection`) at the top that claims a row, then **Favorites**
then **Recent**, each a list of project groups, each group a header over its rows, then each other section a plugin
registers that claims a row. A plugin section's rows have no groups; a row may nest one level under a parent row. The
default layout draws the Favorites and Recent labels only while a favorite project has an open session or a group is
dragged; otherwise the groups sit directly under the Sessions header. A plugin section draws only while it claims a
row, and always with its label, unless a plugin holds `showOnly` on it.

- **`showOnly`** holds the side bar to one registered section: its label over the rows its own `claims` takes, even
  over no rows, with no Favorites, Recent or other section. The list cursor, the session step keys and main's
  selection after a close move only among those rows. The latest hold wins; disposing it shows what the hold below
  asked for, or every section.

- **Plugin sections** come after Recent, by their `order`, a tie in registration order; a section registered with
  `placement: 'top'` comes before Favorites instead (the Managers section, `docs/features/managers/design.md`). A
  section's `nestedLine` part draws its nested rows slim: two lines and no card, the second line the part, built for
  the row on each side bar draw. Another plugin's row part draws on a slim row only through its `slimBuild`, on the
  title line after the tags (the workflow chip, compact); a part with none draws nothing there. A section that sets
  `briefTopRows` draws its top rows **brief**: a card whose title line, the fold chevron's height with or without one,
  holds the title, its tags and a Tag only for an activity that needs the user (sessions' `rowNeedsYou`, the layout's
  `needsYou` input), and no slim parts, over a foot lined up with the title holding only the row parts with a
  `briefBuild` (the managers card line), each handed the rows a folded card's fold hides (`BriefRow.folded`, empty
  while open); the Managers section keeps a manager's card to one row this way. A row tag with an `emphasis` draws as
  an activity's Tag with it, on any row: solid for `urgent`, and the row's status edge in its tone. A section's `parentOf` nests a claimed row under another row of the same section that is
  a top row of it, newest first under its parent; a chain draws one level deep and a cycle draws both rows at the top.
  A section that sets `reorderTopRows` lets the user order its top rows by dragging them with the mouse (DragReorder,
  `DESIGN.md`), each taking its nested rows along: the whole row drags, a grip (`RowKit.dragHandle`) shows at its title
  line's end while no drag runs and it is hovered, and a row drops only among its own section's top rows; mid-drag the
  row under the pointer keeps its look at rest, so only the drop line marks the drop. The order sits in the sessions
  page's `uiState` (`section-orders`, by section id; `section-order.ts`), pruned of rows main no longer holds as the
  folds are; a top row it holds no place for draws after the placed ones, newest first, and the id of a row not drawn
  now keeps its place, so a row that comes back returns to it. The Managers section sets it.
  A parent row folds: its fold state sits in the sessions page's `uiState` (`folded`), pruned of rows main no longer
  holds, `za` on the list cursor (on a nested row, its parent) or a click on its chevron toggles it, and a folded
  parent's rows leave the drawn order, the step keys and the list cursor, except the focused pane's session, which
  keeps its place for the step keys; a fold that hides the focused pane's session leaves the pane on it. A claimed row leaves its
  project group and sits in its section, newest arrival first; a row two sections claim goes to the lower `order`.
  A claimed row is not a drop target and has no project group, so it takes no part in favorites.

- **Favorites** are in the user's own order, set by drag and by `<Leader>pk` / `<Leader>pj`.
- **Recent** groups sort by the time each project's group arrived, most recent first, and the rows inside every group,
  favorites included, sort by the time each row arrived. A new session enters at the top of its group, and its group
  holds its place; a session in a project with no open group enters in a new group at the top of Recent. Picking a
  row, sending a message and any activity, needs you included, leave every row in place, so the list holds still
  while the user reads it and steps through it. Ties keep main's row order.
- A group's stamp sits in the sessions page's `uiState` (`projectRecency`). A project with no stamp takes its newest
  row's, and the stamp goes when a state ends the project's last row, so the project comes back at the top.
- A row's stamp sits in `uiState` too
  (`recency`), under its row's host session id, else its app session id, so a page reload and a relaunch both
  keep the order. A stamp follows its row's host id change and goes when the row leaves. A row merely absent keeps
  its stamp, since main resumes rows one at a time after a relaunch; a stamp whose session never comes back goes
  once 200 newer ones push it out.
- The previous and next session keys, and the side bar's edge prompts, step through rows in drawn order.

## Favorites

A favorite is a project name. A favorite with no open session draws nothing, and comes back in its place when a
session in it opens. Favorites and their order sit in the sessions page's `uiState` (`favorites`, an array of
project names), so they last across restarts.

- The star on a group header toggles it; it shows lit on a favorite and on hover on any other group.
- `<Leader>pf` toggles the focused pane's session's project; `<Leader>pk` / `<Leader>pj` move it up or down among
  the favorites, and log and do nothing on a project that is not one.
- Dragging a group header reorders the favorites; dropping a Recent group into Favorites favorites it at the drop
  point, and dropping a favorite into Recent unfavorites it. Recent has no hand order, so a drop there marks the
  whole section. While a drag runs, an empty section shows as a drop box, so the first favorite can come from a
  drag, and the side bar holds its redraws until the drag ends.
- The layout preview (`Space z l s`) draws with its own sample favorites and never changes the user's favorites, by
  star, drop or key: while it shows, the star and drops do nothing, and the `<Leader>p` keys log that the preview
  shows and do nothing.

## Drawing

The sessions layout gains two parts: `section` (a Favorites or Recent label over the box the app fills with
groups, both always asked for, though the default layout hides an empty one outside a drag; or a plugin section's
label and header part over its rows, asked for only while it claims a row) and `group` (a project header over the box
the app fills with rows), with a `GroupKit` that draws the star (`favoriteToggle`) and the grip (`dragHandle`, a
visual cue: the whole header drags). The app keeps the star's click and the drag on each header, through the
DragReorder primitive (`DESIGN.md` § Primitives).

A section's input carries its `placement` (`top` or `end` for a plugin section, null for Favorites and Recent), and
`default` draws a top section's rows as plain cards rather than the muted claimed look. A row's input carries its
`depth` (1 for a nested row, else 0), its `fold` (`open` or `folded` on a row with nested rows, else null), the
`tags` other plugins put on it (`setRowTag`) and `slim` (true on a nested row whose section sets `nestedLine`). The row
kit's `foldToggle` places the fold chevron, whose click the app keeps: it runs `sessions.foldRowAt` and never activates
the row. Its `slimLine` places a slim row's line, which the app appends at the row's end when the layout leaves it
out; `contributedParts` throws on a slim row, so a layout that does not know slim rows draws them with `default`.
Its `slimParts` places the row parts that have a `slimBuild`, which the app appends to the row's element before the
line when the layout leaves it out.
`default` starts a foldable row's title line with the chevron, indents a nested row behind a vertical rule, and draws
the tags before the activity label; it draws a slim row with no card and no status edge: a status dot, the title in
regular weight, its tags, its slim parts and a Tag only for an activity that needs the user, over the line. A row's
`brief` input is true on a brief card; there `slimParts` throws, since no part builds a slim form, `contributedParts`
places only the parts' brief builds, and `default` draws no activity label but a Tag at the end of the title line for
one that needs the user.

## Decisions

- **Origin name over folder name**: the clones' folders are named by hand (`new-games-prototypes-2`); the origin
  is the one name every clone shares, and the features home rule and the docs index already name a repo by it.
- **Projects favorited, not sessions**: a session lasts one agent run; a project comes back daily.
- **Recency from arrival only**: a row moving on the user's pick would move under the step keys, and one moving on
  its activity would shift the list while the user reads it. A group has its own stamp for the same reason: a group
  following its newest row would move every time a session opened in it.
- **Hand order only in Favorites**: one rule — favorites are what the user orders, the rest orders itself — over
  pinned groups that silently stop following recency.

## Out of scope

- Folding a project group: the header can take a chevron later without moving anything else. Rows nested in a
  plugin section fold (Plugin sections, above).
- Dragging rows: a row's hand order would last only as long as its session.
