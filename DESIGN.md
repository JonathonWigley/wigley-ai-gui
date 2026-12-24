# DESIGN.md — wigley-ai-gui

**Contents**

- **Intent** — what the app should feel like, and the three qualities every screen is judged by.
- **Layers** — the four layers, the material each one takes, and the rules between them.
- **Tokens and themes** — where every value comes from, and how to add one.
- **Colour** — the roles, the one accent, and status colours.
- **Type** — fonts, the scale, weights, sentence case, prose.
- **Space, size and shape** — the spacing scale, row heights, radii, separation, breakpoints.
- **Motion** — durations, easing, what may move, reduced motion.
- **Keys and focus** — the key rule, the keyboard cursor, the mouse.
- **Primitives** — the shared building blocks, and how a new one joins.
- **Surfaces** — how each kind of screen is built.
- **Icons and copy** — one icon set; plain, sentence-case words.
- **Checks** — what proves a screen follows this file.

The standard every view in this app follows. Read it before any UI change: a view, its CSS, a
theme, a primitive, a layout, or a key. When a change needs a value or a pattern this file does
not cover, add it here first, with its reason, and then build it. Where code and this file
disagree, fix the code, or change this file on purpose. The reasons behind these choices are in
`docs/features/ui-design/design.md`.

## Intent

A desktop workbench for driving coding agents: agent sessions, review forms, chat, and a docs
browser and editor. It is a calm professional tool in the lineage of VS Code and JetBrains Fleet,
with the transcript model of the Codex, Claude Code and Gemini GUIs, wearing Catppuccin Mocha with
a light Apple-style glass on the chrome.

**Solid, quiet content sheets inside a softly translucent chrome.**

Every screen is judged by three qualities, in this order:

1. **Legible and dense.** The user lives in this app for hours. Density beats whitespace;
   readability beats effect.
2. **Calm.** The chrome recedes, so the content carries the colour and the attention.
3. **Crafted.** Glass, hairlines and motion are quiet enough that the user notices the quality, not
   the effect.

When a choice is unclear, take the quieter one: remove styling before adding it.

A row or card is designed from a table of every state it can be in and every value each field can
show, so no fact shows twice and no state is missed. What the user must act on is the row's one
strong mark; what the user does not act on — peers' traffic, finished or answered states, the same
wait said twice, a log of what happened — stays off the row, in the view the user opens.

The user works with a manager through its chat. Manager and worker cards show state and carry no
controls beyond opening and folding, and manager state a card does not already show gets no new tag,
badge or banner: the manager says it in chat, or it goes in the manager's Tags in the session hub,
beside `Domain:`. A manager's notice is a
plain chat message, not a new card or system notification, and a manager action the user runs is a
chat command, with no card menu, palette entry or agent tool unless the user asks for one.

## Layers

Everything on screen belongs to exactly one layer, and the layer decides its material.

```
┌──────────────────────────────────────────────────────────────┐
│ L1 title bar (glass)          mode context                   │
│ ┌────┬──────────────┬──────────────────────────────────────┐ │
│ │ L1 │ L1 side bar  │ L1 tab strip (sits on the sheet top) │ │
│ │act.│ (glass,      │ ┌──────────────────────────────────┐ │ │
│ │bar │  dense)      │ │ L2 CONTENT SHEET (solid)         │ │ │
│ │    │ sessions /   │ │ form, chat, doc, editor          │ │ │
│ │    │ docs tree    │ │        ┌ L3 floating (glass) ┐   │ │ │
│ │    │              │ │        │ composer, picker    │   │ │ │
│ │    │              │ └────────┴─────────────────────┴───┘ │ │
│ └────┴──────────────┴──────────────────────────────────────┘ │
│ L1 left bar (glass, dense) sits between the activity bar and │
│   the side bar, hidden while empty (the Demo panel)          │
│ L1 right bar (glass, dense) sits beside the sheet, hidden    │
│   while empty (usage details, the unity pool panel)          │
│ L1 status bar (glass; only while a plugin contributes to it) │
└──────────────────────────────────────────────────────────────┘
  L0 backdrop: crust with two faint washes, seen only through L1
```

| Layer       | What lives here                                                                              | Material                                                                                              |
| ----------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| L0 backdrop | The window itself                                                                            | `--wg-window-background` with `--wg-window-ambient`                                                   |
| L1 chrome   | Title bar, activity bar, left bar, side bar, right bar, tab strips, status bar, panel header | The `material-chrome` class (`material-chrome--dense` for the left, side and right bars)              |
| L2 content  | the session popup (forms, primer), chat transcript, docs, editors, the forms rail, diffs     | Solid `--wg-sheet-background`, as inset sheets with a `--wg-sheet-gutter` gutter and `--wg-radius-lg` |
| L3 floating | Composer, pickers, which-key, help, dialogs, menus, toasts                                   | The `material-floating` class                                                                         |

- **Content is solid.** Glass in L2 makes text compete with whatever scrolls behind it, so cards,
  code blocks and inputs inside a sheet tint with alpha over the solid sheet and never show through.
- **Glass sits on what is behind it, never on glass.** A control on a glass bar is a plain
  hover-fill control.
- **Glass needs something behind it,** which is why L0 carries the ambient wash.
- **`backdrop-filter` appears only in `src/shared/page/ui/materials.css`**, which holds the three
  classes `material-chrome`, `material-chrome--dense` and `material-floating`, so the
  reduced-transparency mode turns every glass surface opaque in one place.
- **The layers stack** by the `number` tokens `z-chrome` (L1), `z-floating` (L3), `z-dialog` and
  `z-toast`, in that order (`10`, `100`, `200`, `300` in Mocha).
- **Every screen looks intentional under reduced transparency**: the `transparency` setting
  (`system`, `full`, `reduced`) and the OS preference under `system` both make materials opaque
  through the theme's `reduced` block.

## Tokens and themes

Every colour, length, duration, shadow and font a view uses is a token, read as a CSS variable
`--wg-<name>`. The value lives in the theme file, so the user reworks the look by editing a theme,
and a broken value is caught by the theme loader instead of shipping in a stylesheet.

- The built-in theme `src/config/themes/catppuccin-mocha.json` holds a value for every core token;
  it is the reference for every number this file names by role.
- A user theme in `~/.config/wigley-ai-gui/themes/` sets `extends` to a base theme and lists only
  the tokens it changes.
- Core tokens are design-system roles (`fg-secondary`, `accent-tint`, `material-chrome-bg`,
  `space-2`, `radius-md`, `duration-fast`). A plugin's own tokens (`forms.origin-caused`, read as
  `--wg-forms-origin-caused`) are declared in its manifest's `themeTokens` with defaults.
- Views name roles, never palette entries: a view reads `--wg-status-error`, and only the theme
  maps that role to `red`.
- **Adding a token:** add it to this file's matching section with its role and reason, declare it
  as below, then use it. A core token: declare its kind in the core token registry and give every
  built-in base theme (Mocha) its value. A plugin token: declare its kind and default in the
  plugin's `themeTokens`. A one-off value in a stylesheet is a token not yet named.
- **Raw values** live only in theme files. CSS may still write `0`, `1px` hairlines, percentages,
  `fr` tracks, viewport units, unitless numbers, and breakpoints inside `@media` and `@container`
  (CSS reads no variable there; see **Breakpoints**). Code may write a unitless custom property on an element
  (`--ui-row-depth`, `--ui-split-start`) through `style.setProperty`, which the style check does not
  judge.

## Colour

Catppuccin Mocha by role. At rest a screen is neutral with one accent; colour appears where it
means something.

| Role                   | Tokens                                                                  | Use                                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Backdrop               | `window-background` (crust)                                             | L0 only                                                                                                             |
| Chrome                 | `material-chrome-bg` (translucent mantle)                               | L1                                                                                                                  |
| Sheet                  | `sheet-background`, `editor-background`, `transcript-background` (base) | L2, solid                                                                                                           |
| Raised in content      | `card-background`, `input-background`, `block-background`               | Cards, inputs, code blocks: a tint over the sheet                                                                   |
| Lines                  | `border-subtle`, `border-default`, `border-strong`                      | Hairlines on L1 edges; gutters elsewhere                                                                            |
| Text                   | `fg`, `fg-secondary`, `fg-tertiary`, `fg-disabled`                      | Primary, labels and metadata, hints, disabled and placeholder                                                       |
| **Accent (the one)**   | `accent`, `accent-tint`, `accent-tint-strong`, `focus-border`           | Focus ring, selection, the primary button, the active tab and activity mark, the active row, the recommended choice |
| Links and info         | `fg-link`, `status-info`, `status-info-tint`                            | Links; an informational Tag (the `info` tone: docs' `on-demand` load state)                                         |
| Running                | `status-running` (sapphire)                                             | An agent working, a tool running                                                                                    |
| Success / added        | `status-success`                                                        |                                                                                                                     |
| Warning                | `status-warning`                                                        |                                                                                                                     |
| Needs you              | `status-attention` (peach)                                              | A permission prompt, an open round, a run paused short of its end: "your turn", apart from warning                  |
| Error / removed        | `status-error`                                                          |                                                                                                                     |
| Text selection, cursor | `selection-background`, `cursor`, `editor-active-line`                  | Catppuccin convention; the active line's band in a focused document editor                                          |
| Changed sections       | `diff-inserted-mark`, `diff-removed-mark`, `diff-changed-mark` (peach)  | The mark on an inserted, removed or changed section in rendered markdown                                            |
| Data series            | a plugin's `series-<n>` tokens (`context-sources.series-1` … `-10`)     | One series of a chart, named in its legend; never the accent's, a link's or a status's hue                          |

- **One accent does brand work.** Any other colour on screen at rest must mean a status, or name a data series
  its legend labels.
- **Status colours only where status exists**, and as small marks at full strength (dots, icons,
  2px indicators, text). A larger area takes the `*-tint` token (10–18% alpha). A pastel as a large
  fill is too loud.
- **Code colours** come from the official Catppuccin Mocha highlight style, in editors and in
  rendered markdown alike.

## Type

- **UI font:** the system stack (`font-ui`). **Mono** (`font-mono`, JetBrains Mono): only for
  code-like content — code, paths, commands, tool names and arguments, terminal output, key chords
  inside a Kbd (the label beside a Kbd stays in the UI font). A label is never mono for
  decoration. `font-mono` is JetBrains Mono from `@fontsource/jetbrains-mono`, weights 400, 500 and
  600, bundled into the app.
- **Scale:** `text-11`, `text-12`, `text-13`, `text-14`, `text-16`, `text-20`. Nothing
  larger inside the app. `text-ui` is the UI base size, `text-mono` the code size and `text-prose`
  the prose size (14px in every theme); the UI default, code and prose read these three, and
  `text-13` and `text-14` stay fixed steps of the scale.
- **Weights:** `weight-regular` (400), `weight-medium` (500) for labels and active items,
  `weight-semibold` (600) for headings. Nothing heavier.
- **Sentence case everywhere.** A section header is `text-12`, semibold, `fg-secondary`. Capitals
  shout, and a calm tool does not shout.
- **Prose** (rendered markdown wherever it renders: chat, docs, forms cards): `text-prose`,
  `leading-prose`, each block at most `prose-measure` wide. A markdown `h3` is `text-prose` too. No
  surface overrides it; only a wide visual's block, and the forms or primer card holding it, takes
  its column's whole width (`docs/features/visuals/design.md` § Decisions). A table outside a forms
  or primer card may spread past the measure, up to its column's width.
- **Numbers that change** (counts, timers, costs, line numbers) use tabular numerals, so they do
  not jitter.
- The user's `fonts` settings, when set, override the theme's font families and base sizes:
  `fonts.ui` sets `font-ui`, `fonts.mono` `font-mono`, `fonts.uiSize` `text-ui`,
  `fonts.monoSize` `text-mono`, `fonts.proseSize` `text-prose`, and `fonts.terminal` and
  `fonts.terminalSize` the session terminal's `font-terminal` and `text-terminal`, which a theme
  sets apart from `font-mono` so a terminal can take a font with prompt glyphs (a Nerd Font).
- **The active-line band** (`editor-active-line`) shows only in the docs document editor and only
  while it has focus. A text box never draws it; a box's focused frame marks it.

## Space, size and shape

- **Spacing** is the `space-*` scale only (2, 4, 6, 8, 12, 16, 24, 32 in Mocha).
- **Density:** tree rows `row-tree`, list and menu rows `row-list`, tabs `tab-height`, the title
  bar `toolbar-height`, the status bar `statusbar-height`, the activity bar `activitybar-width` (`activitybar-expanded-width` while it peeks or is pinned),
  the side bar's opening width `sidebar-width`, the left bar's `leftbar-width` and the right bar's `rightbar-width` (until the user resizes them), icon buttons `icon-button-sm` and `icon-button`, icons
  `icon-size`, the docs page's right column `docs.aside-width`, the system stats panel's number columns `system-stats.column-width`, the body a session hub section keeps while a `shrinksLast` section takes the room `chat.side-section-floor`, the body a `shrinksLast` section itself keeps `chat.side-shrinks-last-floor`. The title bar leaves `traffic-light-inset` at its left for macOS's window
  buttons.
- **Radii by hierarchy:** `radius-sm` for rows, tags and inline code; `radius-md` for buttons,
  inputs, cards and code blocks; `radius-lg` for sheets, menus and pickers; `radius-xl` for
  dialogs and the composer. One radius on everything flattens the hierarchy.
- **Separation:** gutters between sheets, hairlines on L1 edges, and shadows only on L3. A shadow on
  content makes it float when it should sit.
- **Breakpoints** (raw in `@media` and `@container`): `950px` on the `docs-doc` container hides the docs page's right
  column; `800px` tightens content padding; `680px` lays the side bar
  over the sheet instead of beside it, drawn no wider than reaches the window's edge while the
  user's width is kept; `640px` stacks a sheet's split panes; `480px` on a findings card's own container stacks its
  paired blocks (FindingCard, under Primitives). Every split pane has a
  least width (the primer popup's card column `320px`, every other pane `160px` or more): a narrowing
  split gives up its start pane's width down to its least width first, then stacks at any window width.

## Motion

- **Durations:** `duration-fast` (hover, press), `duration-base` (small things opening and
  closing), `duration-slow` (panels, sheets, the composer), `duration-pulse` (one cycle of a looping
  agent-state pulse, such as a session row's running stage tag; slow enough to read as breathing, not flashing).
- **Easing:** `ease-out` entering, `ease-in` leaving. No bounce and no overshoot.
- **What moves:** motion answers a user action or reports agent state (the streaming indicator, a
  session row's pulsing running stage or running tag (`Working`, `Building`), a tool step settling from running to done). Content does not animate in, and nothing moves on its
  own.
- **Reduced motion:** under `prefers-reduced-motion` `duration-fast`, `duration-base` and
  `duration-slow` all take `duration-instant` (`1ms` in Mocha) and the streaming indicator and the
  pulsing stage and running tags are static.
- **A floating panel fades in on open** (`openFloatingPanel`) over `duration-base`; showing a page
  or mode that holds an open panel does not fade it again, and closing is instant.

## Keys and focus

The keyboard is first; the mouse works everywhere.

- **Raw keys act on the focused scope** (`c` clears the focused item's choice, `m` opens the chat's
  mode picker).
- **Chords navigate the visible scope** (`<A-o>` next tab, `<A-n>` next unanswered item, `<A-l>`
  focus the doc pane).
- **The leader changes scope or holds actions that need not be obvious** (`Space k s` Sessions,
  `Space z …` debug).
- **Inside a text box** raw keys belong to vim, so an action reachable from a box keeps a leader
  route there (`<Leader>a…` in a forms box), and navigation chords work there unchanged.
- **The keyboard cursor always shows:** the selected row, the focused box, the focused card, each
  drawn with the one focus ring (`focus-border`, 1px, inside: an inset ring on a row, the border
  colour on a card or an input frame). The user must always see where the keys go.
  - **Chat is the one exception.** While the chat's message box has focus, the caret is the
    cursor: the box draws no focused frame and no entry is marked. Once the box loses focus (Esc),
    the focused block shows a thin left bar (`indicator-width`, `focus-border`) in place of the
    ring, on the entry itself when it has no blocks. A range of blocks shows `accent-tint` across each one.
    The bar sits in a gutter left of the text and of a list item's marker, moving no text. It stays on
    screen: when the transcript scrolls away from it, it moves to the nearest block wholly in view; a
    block too tall for the view counts while any of it shows, and with no block wholly in view it moves to the nearest that shows.
- **Buttons never take focus**, so Enter and Space stay with the page keys; a click runs them.
- **Key hints** draw through the Kbd primitive, which prints chords through `formatChord` for the
  platform. On macOS the modifiers and Return, Tab, Esc, Backspace, Delete and the arrows print
  as glyphs (⌃ ⌥ ⇧ ⌘, ↩ ⇥ ⎋ ⌫ ⌦ ← ↑ → ↓), and every other named key by name, Space included, as
  macOS menus write it; elsewhere they print as words (`Ctrl+`, `Enter`, `Esc`). A view draws a hint only when its command has a bind.
- **A key shows where it acts,** the way a game puts a button prompt beside the thing it moves:
  the app has no bottom key list. Each hint is a KeyPrompt the core draws into an anchor
  the view places (AGENTS.md § Architecture, Key hints), in one of four placement kinds:
  - **Edge prompt:** a navigation chord at the edges of what it moves through, with a chevron
    toward its direction: `⌥I ‹` and `› ⌥O` at the tab strip's ends, `⌥⇧I ▲ ▼ ⌥⇧O` on the session
    list's header, `⌃H ‹ F1 of 6 › ⌃L` on a card's header, `⌥L doc ›` at a split's edge. A pair
    hides when there is nothing else to move to. A split handle's resize prompt `⌥⇧H ◂ ▸ ⌥⇧L`
    (`⌥⇧K ▴ ▾ ⌥⇧J` on a divider between stacked panes) shows only on hover, during a drag and for a moment after a keyboard resize (Split, below).
  - **Cursor prompt:** an action on the selected row, with its label, on the cursor row only
    (`s star  r rename  d trash`): at the row's end in Docs, and in Settings and Backlog, where it
    wraps when the row has no room (a Keybindings row keeps one line: its dim parts give way instead, and
    a recording's prompt takes the cursor prompt's place); on a line of its own under the label in Primer and in the Sessions list's card; in a column of
    its own in Notes. Out of scope it hides in place, keeping its space.
  - **Control hint:** the key inside the button, toggle or box label it presses (Accept ↩,
    Not applicable x, Notes a).
  - **Box hint:** a key that acts on a box or a pane, on the focused box's frame (`⇧⇥ ⇥`) or in
    the pane's header (`/ filter`, `a new`). The chat composer's status line holds the transcript's
    keys as box hints with no labels (`J K V y`), after the box's labelled `i` and `a`.
- **Hints show for the scope in force:** a hint whose scope is not the one keys fire in hides and
  keeps its space, so moving between panes never shifts the layout; a hint for a bind in every
  scope (tabs, sessions) always shows. In a chat pane's tab bar a key with no target takes no
  space, so unfocused panes' bars stay short, and a session holding one tab shows no tab strip.
  The keys plugin's `showHints` setting removes them all, their space included (`"keys": { "showHints": false }` in `settings.json`).
- **Vim's own keys show in help only:** `j`/`k`, `gg`/`G`, `h`/`l` on a tree, Enter on a row, Esc,
  and the `⌃J`/`⌃K` scroll keys work the same on every list and pane, so a hint for them is
  noise. Leader sequences show in which-key.
- **Every new bind** is checked against this rule, against `docs/keymap.md` (which modifier and
  which leader group it takes), and against every bind in its scope.

## Primitives

The shared building blocks live in `src/shared/page/ui/`, one builder per primitive with its CSS
beside it. Every surface is built from them and from tokens, so a change to a primitive restyles
every screen at once, and every owner's layout kit hands the same primitives to user layouts, through the
shared `BaseKit`.

- A primitive exists because a surface uses it. A new feature that needs one adds it to
  `src/shared/page/ui/`, to the gallery, and to this section.
- The gallery (`Space z g`) shows every primitive in every state (default, hover, active, focus,
  disabled). Raw `t` in it switches transparency in place until the page reloads, and writes
  nothing to `settings.json`.
- **Icon** is the one module naming the icon font. **Kbd** is the one place a key hint is drawn.

The primitives, each a builder in `src/shared/page/ui/`:

- **Kbd** (`kbd`): a key hint, chords in `font-mono`.
- **KeyPrompt** (`keyPrompt`): a Kbd with an optional label after it in `fg-tertiary`; the one
  thing the core draws into an anchor. A view places a chevron (`keyChevron`, `‹ › ▲ ▼ ◂ ▸`)
  beside the anchor element when the prompt points a direction; the chevron hides and shows with its
  anchor. The parts around anchors are builders in `key-anchors.ts`: an edge prompt (`keyEdge`),
  which `is-no-target` hides keeping its space; a box hint (`boxHint`); and a stack of one
  command's anchors in several scopes in one cell (`keyStack`). The core marks each anchor
  element `ui-key-anchor`; an anchor, box hint or stack holding no KeyPrompt (its commands unbound, or hints off)
  takes no space, and a box hint whose prompts are all hidden paints nothing.
- **Button** (`textButton`): a labelled button, variants primary, secondary, ghost, danger.
- **IconButton** (`iconButton`): a square Codicon button, sizes `sm` and `md`.
- **Chip** (`chip`): a session control's label and value; a button when given a click handler.
- **Tag** (`tag`): a small static label in a tone (`neutral`, `accent`, `accent-outline`, `info`, `running`,
  `success`, `warning`, `attention`, `error`). `accent-outline` is an outlined accent label: 1px `accent` border,
  `accent` text, no fill; a row's standing role tag. The workflow strip's Headless chip is the one Tag drawn as a toggle button
  (`button.ui-tag`, its `data-state` and `aria-pressed` carrying on or off).
- **File chip**: a file's path drawn inside a vim box as a pill: `block-background`, `radius-sm`, `space-1` padding
  on the sides only so the box keeps its line height, `font-mono`, a file Codicon in `fg-secondary`, then the file's
  name. The CodeMirror adapter draws it; it is not a builder
  (`docs/features/file-drop/design.md`).
- **ToggleMark** (`toggleMark`): a small square on/off mark beside a row's label, such as an included item, with a check
  when on; a click calls the view's handler and the view sets the new state with `setToggleMark`, and the key that
  toggles it belongs to the view.
- **StatusDot** (`statusDot`): a static dot for idle, running, success, warning, attention or error.
- **Meter** (`meter`): a small bar filled to a percent in a status tone (`normal`, `warning`, `critical`); `setMeter`
  changes it.
- **Sparkline** (`sparkline`): an SVG line of recent values from 0 to 100, in the tone of the Meter beside it; a fixed
  height and no axes. A layout draws one with `kit.sparkline(parent, values, tone)` and redraws it by calling that again
  in a fresh parent part.
- **Waveform** (`waveform`): an SVG bar per peak (each 0 to 1), centred on its box's middle, in `fg-tertiary`; a fixed
  size, `space-4` high and twice `space-8` wide, and a line for silence. It is empty, with `is-loading`, until its
  peaks arrive. The audio picker's candidate row draws one through its kit's `waveform`, which turns it `accent` on the
  cursor row.
- **InputFrame** (`inputFrame`): the frame around a text box.
- **Row** (`row`): a list or tree row, density `list` or `tree`.
- **Tabs** (`tabStrip`, `tab`): the strip on a sheet's top edge, and one tab. The `ui-tabs--scroll` strip scrolls
  sideways with no scroll bar when too narrow for its tabs, each tab keeping its full width.
- **Sheet** (`sheet`): the solid L2 content sheet.
- **Split** (`createSplit`): two panes with a drag handle, each pane with a least width and no most
  width, side by side or, with `axis: 'column'`, one above the other; the sized pane's width (or height) lives in
  `uiState`, written when a drag ends and on each keyboard resize; every split over the same key follows a width
  any of them writes. The sized pane is the start pane unless
  `sizedPane: 'end'` names the end one, and either pane can be hidden. The
  shell's side bar resizes through the same split core. Three columns are two nested splits, the
  outer end pane's least width the sum of the inner two. Each handle draws the resize prompt
  `⌥⇧H ◂ ▸ ⌥⇧L` (`⌥⇧K ▴ ▾ ⌥⇧J` on a column split), centred on it and taking no space, while the pointer is over it,
  while a drag runs and for a moment after each keyboard resize. A view that drops a split calls its `dispose`.
- **HScroller** (`createHScroller`): a row that scrolls sideways, with a `sheet-background` IconButton chevron lying over
  each end, taking no space so overflow moves no item, that scrolls by one item and hides while nothing lies further
  that way, and a `reveal(item)` that scrolls an item into view.
- **Card** (`card`, with an `attention` or `error` edge) and the collapsible card
  (`createCollapsibleCard`), whose `plain` variant is a one-line row with no card chrome that opens
  its body in place under it.
- **FindingCard** (`findingCard`, `kit.findingCard` in every layout): one
  finding a factory or hill-climb track offers the user, in the shape `wigley:factory` `card.md` § Card settles, so a
  finding reads the same in every view. It opens on the headline in `text-13` `fg`, then stacks blocks `space-3`
  apart, each a `card-background` box with `radius-md` and `space-3` padding under a `text-12` semibold `fg-secondary`
  head:
  - **What changes**, with an `accent` left border at `indicator-width`: a Today panel and an After panel side by side,
    `space-3` apart with a `→` in `fg-tertiary` between them, each its `text-12` `fg-secondary` label over one line
    per file or place; a new line opens on `+` in `status-success`.
  - **Why**, with a `status-info` left border at `indicator-width`: the problem in `fg`, then where it was seen or
    approved in `fg-secondary`.
  - **Performance** (the wider, two thirds) beside **Confidence**, `space-3` apart. Performance is a table in
    `text-12` tabular numerals: Case (a neutral `hold` Tag after a case that must hold), Model only when the rows
    name more than one model, Before and After as `<k>/<n>`; an After above its Before is `status-success`, below it
    `status-error`, and a missing arm `no result` in `fg-tertiary`. A stale result adds a `warning` `stale result`
    Tag. An untested finding draws its line, then what would show it working in `fg-secondary`; a pairwise track
    draws its line over Case, Won, Tied and Runs. Confidence is a Tag, `low` in `warning`, `medium` in `info`,
    `high` in `success`, then its reasons.
  - **Risk and revert**: its one line.
  - **Sources**: a `<details>` folded shut, its summary `Sources` in `text-12` `fg-secondary`; open, a list of the
    decision line, each edit's path in `font-mono` `fg-tertiary` over its old lines as `-` and new lines as `+` in a
    `pre.md-diff` (the markdown diff colours) on `block-background` with `radius-md`, scrolling sideways, then the
    occurrences as `YYYY-MM-DD: note` (`YYYY-MM-DD (new): note` for one since the last review), the claims not
    checked, the disprove pass and the counts; with edits set, the draft's text follows them. The summary never
    takes focus.

  That is the `whole` shape, a hill-climb track's. The `slim` shape, every other factory's, draws What changes, Why
  and Proof, and its `size` sets how much of each shows. What changes adds, under its panels, a `warning` `stale
  draft` Tag and line on a stale draft and the build lines (what kind of build, then the build) in `fg-secondary` and
  `fg`. Each exact edit is its `Exact edit · <path> § <section>` head in `font-mono` `text-12` `fg-tertiary` over its
  diff in `text-12`, its lines wrapping. **Proof**, with a `status-success` left border at `indicator-width`, is a
  `text-12` table of Challenge and Note, each challenge on one line after its mark: `✓` in `status-success` for a
  row passed, `!` in `status-warning` for one failed. With no challenges it reads `Not checked yet against the edit
  challenges.` in `fg-tertiary`.
  - A `small` card shows each exact edit under the panels and only Proof's failed rows; with none failed it draws no
    Proof.
  - A `large` card heads What changes `What changes · overview (<n> places)`, the edits' distinct path and section
    pairs, and leaves its edits out; Proof shows every row; then a `<details>` block folded shut, a `card-background`
    box with `radius-md`, its summary `Exact lines · <n> places` in `text-12` semibold `fg-secondary`, holds each
    exact edit. Its summary never takes focus.

  A slim card's Sources leave out the decision line, the edits and the counts.

  A missing confidence or risk reads `not assessed yet` in `fg-tertiary`. The fixed empty-state texts are `None` (an
  empty Today or After), `No cases ran.` (a trial or pairwise with no rows) and `No sources recorded.`. In a container narrower than `480px` the
  Today and After panels stack, the arrow turning down, and Confidence drops under Performance.

- **MemoryReviewCard** (`memoryReviewCard`, `kit.memoryReviewCard` in every layout): one recorded rule up for review,
  drawn in the FindingCard's blocks, for a forms Memory Review item and a Factory proposal alike. It draws no
  answer controls: each caller places its own under it. It opens on the title in `text-16` semibold (`Memory Review:
  <name>`), the summary, and the intro in `fg-secondary`; then stacked blocks, each a `card-background` box:
  - **The rule**: the rule in the user's own words.
  - **Why it looks stale**, with a `status-info` left border at `indicator-width`: the evidence as a bullet list,
    each item opening on its lead in bold.
  - **Proposed wording**, only when given, with a `status-success` left border.
  - **If discarded**, with a `status-attention` left border, beside **Record** (a
    `warning` `Possibly stale` Tag): a side-by-side row that stacks when the container is narrow.
  - **Sources**: folded shut, as the FindingCard's.

- **StepLine** (`createStepLine`, `kit.stepLine` in every layout): a run of an agent's steps as one dim line,
  `div.ui-step-line` holding `div.ui-step-line-summary` in `text-ui` tabular numerals, `fg-tertiary`, its pieces
  `space-1` apart and wrapping: `span.ui-step-line-steps` (`1 step` or `<n> steps`, then `· <name>` per tool, most
  used first, ties in order of first use, a tool used once named alone, else `<name> <count>`), then
  `span.ui-step-line-failed` `· <k> failed` in `status-error` when a step failed, then `span.ui-step-line-time`
  `· <time>` (`8s`, `1m 05s`, `1h 02m`) when the time is known: `7 steps · Read 2 · Grep · Edit · Bash · 1 failed ·
  12s`. A step that is no tool call counts in the step count alone. Given its calls, the line is
  `ui-step-line--foldable` and its summary a button that toggles it: open, it carries `is-open` and holds
  `div.ui-step-line-calls`, a ToolRow per call, built on the first open and kept. `kit.stepCount` is its count wording,
  for any other line naming a step count (Chat's turn break), and `kit.toolCounts(names)` its tool ordering (name and
  count, most used first, ties in order of first use), for any line or dock counting tools (Chat's activity dock).
- **ToolRow** (`createToolRow`, `kit.toolRow` in every layout): one tool call as the plain collapsible row, also
  `ui-tool-row`: a StatusDot (`running`, `success`, `error`) as its leading part, the mono summary `<name> · <target>`
  (the name alone with no target), then `span.ui-tool-row-time` `· <time>` in `fg-tertiary` tabular numerals, hidden
  while unknown. Open, `div.ui-tool-row-body` holds `Input` over the input as JSON, `Running…` in `fg-tertiary` while
  it runs, then `Result` (`Error` for a failed call) over its output, each block (`pre.ui-tool-row-input`,
  `pre.ui-tool-row-result`) on `block-background` with `radius-md` in `font-mono` `text-12`, scrolling in its own box
  up to twelve `space-8` high; the body is built on the first open and refilled in place. A call with no input, no
  result and not running has nothing to open: it draws flat, `div.ui-tool-row.is-flat`, its head
  (`div.ui-tool-row-head`) keeping the chevron's width empty, taking no click, and turns openable in place when an
  update gives it something to open. Chat's tool rows are its entry's expanders, so Enter toggles them.
- **QuestionCard** (`questionCard`, `kit.questionCard` in every layout): a forms question, read-only, in forms' own
  values: `div.ui-card.ui-question-card` holding a head with a neutral `Question` Tag, the headline (inline markdown,
  `text-16` semibold), the context (markdown, live fences off), then under a hairline the choices, `ol` of
  `li.ui-question-card-choice` split by hairlines, each its number in a `font-mono` ring, its text and, on the
  recommended one (`is-recommended`, the ring in `accent`), an `accent` `Recommended` Tag. A choice's reason sits under
  its text in `fg-secondary` after a semibold `Why —`; the question's rationale, unlabelled, under the recommended
  choice's reason, or after the list with no recommended choice. A finding's choices draw in a
  `section.ui-question-card-group` per action (`data-action`), in order of each action's first choice, then each
  action only its recommendation or a reason names, then the choices with no action, headerless: a SectionHeader
  (`Fix now`, `Follow-up`, `Leave it`), the action's reason, then its choices, numbered on across groups; the
  recommended action's group carries `is-recommended` and an `accent` `Recommended` Tag in its header. No hover fill, selected state or key hint.

- **FloatingPanel** (`floatingPanel`, opened with `openFloatingPanel`): the L3 glass panel.
- **Dialog** (`createDialog`): a modal over the `scrim`, its panel, title and actions row drawn by the opener's
  layout (`drawFrame`, each owner's `dialogFrame` part); `restoreFocusAfterDialog` gives focus back to its opener on
  close.
- **EmptyState** (`emptyState`): one line saying what to do, then the key that does it.
- **SectionHeader** (`sectionHeader`): a section's heading with a trailing slot.
- **DragReorder** (`createDragReorder`): drag to reorder over one or more drop zones, each a list of keyed items
  (`ui-drag-reorder-item`, dragged by a source element inside it); the item where the drop would land carries
  `is-drop-before` or `is-drop-after`, an unordered zone (`ui-drag-reorder-zone`), or an ordered one holding no other
  item, carries `is-drop-target`, and the dragged item `is-dragging`; an ordered zone whose only item is the dragged
  one takes no mark, since a drop there moves nothing. A before or after mark also draws the drop line,
  its own element (`ui-drag-reorder-line`) in the zone across the marked item, so an item's own `::before` and
  `::after` stay free. An item may carry followers drawn under it (a row's nested rows): they fade with it, and a drop
  after it lines up under the last of them. A drop reports the item's key, the zone and the index it lands at among the zone's
  other items (0 in an unordered zone), so the view, not the primitive, changes the order. It acts only on drags it started, so file drops
  pass by. A view that drops it calls its `dispose`.

Icon stays the Codicon builder `icon`.

Conventions every primitive follows:

- A builder returning an element is a noun (`chip`); one returning a handle is `create<Name>`.
- Root class `ui-<name>`, parts `ui-<name>-<part>`, variants `ui-<name>--<variant>`.
- A composite primitive's element can carry another primitive's class (the dialog panel carries
  `ui-floating`, the collapsible card carries `ui-card`). Its overriding rules use the compound
  selector (`.ui-floating.ui-dialog`, `.ui-card.ui-collapsible`), which outranks either class
  alone, so they win whatever order the stylesheets load in.
- States are classes `is-selected`, `is-active`, `is-cursor`, `is-disabled` (a button's
  `disabled` attribute), `is-no-target` (an edge prompt or anchor with nothing to act on) and DragReorder's
  `is-dragging`, `is-drop-before`, `is-drop-after` and `is-drop-target`; an
  enumerated value is `data-<name>`; `is-hover` and `is-pressed` exist only so the gallery can show
  those states.
- Buttons never take focus.
- A hint is an anchor element handed in, which the core fills.

## Surfaces

Each surface below is the look of its owner's built-in `default` layout (`docs/features/layouts/design.md` lists
each owner's parts); a user layout redraws any part, and a part keeps these rules.

- **Title bar:** L1, `toolbar-height`, draggable; the shown mode's context centred; actions on the
  right as `icon-button` buttons when a feature contributes one: the Keys button with its
  `Space ?` prompt inside it (hidden at 640px window width and narrower, where the bar's end track is too
  narrow for it), and while a config file is broken an error-tone Tag badge naming it; in the dev
  app, a neutral Dev tag at the start. The OS window buttons stay native.
- **Activity bar:** L1, icons in groups split by a `border-default` hairline, the last group against the bar's bottom; the shown mode carries a 2px accent mark on its window-side edge, and a mode with a count above zero an `accent` dot on its icon. Resting the pointer for `activitybar-peek-delay` peeks the bar out over the content at `activitybar-expanded-width` with the floating shadow, each item then showing its title, its count as an accent pill and its key, and the Pin button at the bar's end; pinned, the bar keeps that width beside the content (`docs/features/activity-bar/design.md`).
- **Side bar:** L1 dense glass. Sessions mode's rows sit first under each section a plugin registers at the top, as plain cards, then in project groups under Favorites and Recent sections, then flat under each other section a plugin registers (Retro), whose rows draw muted with a dashed accent edge. A plugin section's row may nest under a parent row of its section: the nested row is indented behind a `border-strong` vertical rule, and the parent's title line opens with a fold chevron (`chevron-down` open, `chevron-right` folded) that folds its nested rows away. A section may draw its nested rows slim: no card, a status dot, the title in regular weight, the row's Tags, other plugins' slim parts (the workflow chip, compact) and a Needs you Tag on the first line, and one `text-12` `fg-tertiary` line under it, ellipsized (the Managers section's workers). A section may draw its top rows brief: a card whose first line, the fold chevron's height with or without one, holds the title, the row's Tags and a Needs you Tag at the end, over a foot lined up with the title, after the fold chevron, its third line `space-2` further down, holding only the row parts' brief builds (the Managers section's managers: one row of the title with Headless, profile, Error and Needs you Tags; folded, a small `block-background` card per hidden worker with its title and workflow chip). A row Tag with an emphasis in a status tone draws as an activity's Tag does, solid when urgent, with the status edge in its tone; in any other tone it draws plain. Rows are `row-tree` or `row-list`; hover fills with
  `list-hover-background`; the selected row takes `list-active-background` and `fg`; the keyboard
  cursor adds the focus ring. In a split whose panes each keep a selection (Settings mode, the docs
  tree, the primer popup's tasks and items columns), the pane without focus marks itself `is-pane-inactive` and its selected
  row takes `list-inactive-selection-background` instead, so the pane the keys act on reads at a glance.
  Sessions mode's rows are compact cards, `card-background` under a `card-border` hairline with `radius-md`,
  `space-1` apart within a group: the title, the Tags other plugins put on the row, then the activity's label on the first line (a Tag for Needs you and Error, `fg-tertiary` text for Done, and nothing for Working, which the workflow chip's tag says; an activity with an emphasis takes a Tag and a status edge at `indicator-width` on the card's start: `urgent`, Needs you, fills its Tag with the status colour over `fg-on-accent`, the one solid status fill, `raised`, Ready to make, Limit reached and Closed, keeps the tint, and a success Tag opens on a check), and a second line holding other
  plugins' row parts ordered below 2 (the profile, then the workflow chip with its `Working` and `Headless` tags beside it, the chip's stage tag ellipsizing in the line's room), and a third, `space-0_5` under it, always holding the end group, the parts ordered 2 and later: the context bar filling the free room, then the run time and the cache mark in slots of fixed least width, so the bars line up from row to row. Every card keeps these lines whatever its parts' widths; a line with no parts takes no height. Hover
  strengthens the border to `border-strong`, and the selected card takes `list-active-background` with an
  `accent-tint-strong` border.
- **Left bar:** L1 dense glass between the activity bar and the side bar in every mode, belonging to no mode,
  opening at `leftbar-width` and then the user's width (by drag on its end edge; it carries no resize keys); hidden
  while no plugin contributes to it. Its hairline is on its end edge. With too little room for its least width and the
  sheet's beside a side bar at its least width, the side bar gives way as in a narrow window (hidden, or opened over
  the sheet), so the left bar never covers a side bar beside it. With too little room even then, it lies over the
  sheet's start at its least width, still against the activity bar, with a side bar opened over the sheet laid past
  it. It stays between the activity bar and the side bar in every width. Rows and hover follow the side bar.
- **Right bar:** L1 dense glass beside the content sheet in every mode, opening at `rightbar-width` and then the
  user's width (by drag; it carries no resize keys); hidden while no plugin contributes to it. In a window too narrow
  for every bar, the side bar narrows to its least width first, then the left bar, then the right bar to its own; with
  too little room left for its least width and the sheet's, it lies over the sheet's end at its least width. Rows and
  hover follow the side bar.
- **Tabs:** sit on the top edge of their sheet. The active tab is solid sheet colour with a 2px
  accent top mark; others are transparent in `fg-secondary`.
- **Status bar:** L1, `statusbar-height`, `text-12`, shown only while a plugin contributes to it;
  the usage plugin does (below). Status colours only on status items. A status belongs on the surface it
  describes: a form's saved state on its rail header, a config problem on the title bar.
- **Usage:** the status-bar line is always on and aligned to the end, in `text-12`: every profile stacked, one
  line each, its name in semibold `fg-secondary` before its plan rows, each a label, a meter and its percent in the
  server's order, each limit in a column shared across the profiles so its meters line up. A Chat session's context bar and cache
  countdown draw in the context line above its box, and its spend in its Chat status line. With the
  optional `usage-tab-line` plugin on, each session's line also sits in its own tab bar,
  after the tabs and before the pane controls, in `text-12`: its context bar (`used/limit` against the autocompact
  limit), its cache countdown and its spend. In a narrow bar the line drops whole items from its end (spend, then cache,
  then the context text), never part of a number, keeping its context bar and a `space-2` gap before `⌘W`. A session
  with no usage yet draws a zero line, its context `0k`. While the session compacts, the line opens with a
  `compacting` chip (`compacting · auto`) in `accent-tint`, which ellipsizes when too narrow to fit beside the context
  bar; in a tab bar the slot keeps room for the bar and a few of the chip's characters, and the strip scrolls instead.
  Its context bar pulses at `duration-pulse`, unbroken across redraws, static under reduced motion. A meter takes the existing status colours by the server's severity (`normal`,
  `warning`, `critical`); the context bar by its share of the limit
  (`warning` from 70 %, `critical` from 90 %, of the share rounded to a whole percent). The context bar carries no label; a stale profile's rows and a note
  (`plan loading`, `plan unavailable`) draw in `fg-tertiary`. The details bar
  (right bar, `Space v u`) is a card per profile, each a header (the name, its muted `text-12` freshness beside it —
  `updated <ago>` from the poll's time, or `stale, last good <ago>` — and the default profile's tag at the end) over
  its rows with reset times, extra usage as `spent / limit` in its currency, and the poll's error in `status-error`;
  with no profile it holds a muted `No profiles` line. After the profiles comes a card per extra spend line, its header
  and error as a profile's, over a Today row and a Last 7 days row, each with its dollars at the end; a row's tooltip
  says what the dollars leave out. A meter's percent is never narrower than `100%`, so the meters
  line up from row to row. In the status line and the details, the 5h and Week rows always show; any other row (a
  model-scoped limit) shows only while used, and extra usage only while on and spent.
- **Profile:** every session row whose harness the app runs opens its row parts' line with a neutral Tag naming its
  profile: the name chat's profiles setting gives the session's config folder (`work`, `personal`), else the folder's
  last segment. A session with no config folder of its own counts as its harness's default folder.
- **Unity pool** (the `unity-pool` plugin, off in the default settings): a session row holding a pool clone carries a neutral Tag, `Unity 3`, in its row parts' line, and
  one waiting in a pool's queue an `attention` Tag, `Unity: queued 2nd`; one Tag per pool. While the shown session is
  in a pool, the right bar holds the pool panel after the usage details: a section header `Unity pool · <pool>`, a
  `text-12` `fg-tertiary` summary of the counts (`3 free · 1 held`: free always, the rest while not zero), then a
  two-column grid of `card-background` `radius-md` tiles, one per clone. A tile's head holds its StatusDot (`success`
  free, `running` a session's or an unheld clone's under a reset, `idle` the user's hold, `warning` stranded or dirty
  with no holder), its title, and at its end the Hold button (`ghost`) or Release button (`secondary`), disabled while
  its run is in flight. Under the head in `text-12`: the branch in `font-mono`, wrapping anywhere; the editor's state in
  `fg-tertiary` with a `warning` `dirty` Tag while the tree is dirty; then `Free` in `status-success`, `Resetting` in
  `status-running` in its place while a reset runs, or `Stranded` in `status-warning` and the holder (a session's row
  label in `fg-link`, a click selecting its row; `Held by you` or `session <id>` in `fg-secondary`). Each only while it
  applies, the tile then shows an open handoff's time left, a stranded mark's reason in `status-warning`, a warm-up in
  `status-running` while it runs or a `warning` icon and `not warmed` in `status-warning` once it failed, its error in
  the tooltip because a failed warm-up blocks no claim, and the last Hold or Release's result (`status-error` for a
  failure). While a queue ticket waits long, each clone that blocks the queue takes the `status-attention-tint` fill and
  edge and shows `idle <time>`. The queue follows under a `Queue` section header, one row per ticket: its position, the
  waiting session, its branch in mono and `waited <time>`; no queue draws no header.
- **Builds** (`docs/features/builds/design.md`): in Builds mode the side bar holds an All row, then one group per
  backend under its `SectionHeader` (a backend's problem under it in `status-error` `text-12`), its games as `row-list`
  rows each ending in a StatusDot for its newest build. The sheet opens on a game head, the game's name in `fg` with
  the backend's label and the queue key hint in `fg-tertiary`, over one button per kind and per set (a set that can
  launch an agent adds a `ghost` "with agent" button); All opens three `ghost` filter chips instead, the shown one on
  `list-active-background`. One `row-list` row per build: its kind, number and version, then branch, short revision
  and the commit's subject as the detail; at the row's end the state (a meter and time left while it runs, `starts in
  <time>` or `Queued`, a result Tag: `success` Succeeded, `error` Failed, `warning` Cancelled) and who queued it in
  `fg-tertiary`. A set run's rows sit under a `text-12` head, the set's label in medium weight and its short revision in
  mono. The list sits in a Split beside the detail pane, which shows the list cursor's build; a narrow window stacks
  the list above the pane. The pane opens on the build's head: kind, number and version, then branch, short revision
  and subject, the state, a button per file the build has (its label and `↓`) and the backend's link (`<backend> ↗`).
  Under it the job graph: one `radius-md` `border-subtle` box per job (label in medium weight, the state as the row's,
  `ran <duration>` in `fg-tertiary` once finished), in columns left to right by how long a chain of jobs each waits on,
  joined by curved arrows in `border-strong` from each job to the jobs that wait on it directly. Boxes keep their
  width, and the graph scrolls sideways in a narrow pane. The selected box takes `list-active-background`, and the focus
  ring while the graph holds the keys. Under the graph the selected job's panel: its label, state and how long it ran,
  its step text in `fg-tertiary`, then a `secondary` `Log ↓` button and a `ghost` `<backend> ↗` link. While its log
  saves, `Saving…` in `fg-tertiary`; once saved, a `success` Tag `Saved` and the file's name; on a failure,
  `Failed: <problem>` in `status-error`. A build that lists no jobs draws
  no graph, and the panel shows the build itself. A session row's builds part is one `text-12` line, the newest build's
  game, kind and number with its state; the hub's Builds section lists every build the session queued, newest first:
  that line without the meter, the branch and short revision in mono under it, a line per job, a button per link and a
  `ghost` Open in Builds. The offer card sits above the composer: `Build <game> <choice>?`, the branch, short revision and
  subject under it in `fg-tertiary`, then Queue and a `ghost` Dismiss; while its keys hold the cursor it takes
  `focus-border`. Empty states are one line each.
- **Messages:** a section of every session's hub, titled `Messages`, its summary the count of messages the agent has
  not taken in, in `accent`, empty at 0; it starts folded. It draws as a conversation: oldest at the
  top, the newest five with a `Show <n> earlier` link above them, a day line (`Today`, `Yesterday`, else `Dec 1`)
  above each day's first message, and a `not taken in` divider above the oldest one not taken in. Each message is a
  head line (the sender, or `<sender> → <recipient>` for a copy of a workers' exchange; the kind word, `question` and
  `blocker` in `warning` while unanswered; the local `HH:MM` at its end) over a bubble holding the subject. Received
  bubbles sit on the left, the session's own sends on the right; one not taken in draws its text in full colour with
  an accent border. An app event (`from app:<plugin>`) and a `progress` message draw in `fg-tertiary`. A click on a
  bubble opens its body as prose and its refs as neutral Tags; a click on a sender that is a session selects its row.
  Under a message, the session's reply in a turn mail alone started goes as a line set in from the left: the title
  in `fg-tertiary` and the reply, three lines at most. A session row shows no message mark: messages show in the chat
  and in this section only.
- **System stats:** the right bar holds the system stats panel while it is shown (`Space v y`): a section header
  with the sort key's hint at its end, then five meter rows (CPU, GPU, RAM, Network, Disk), each its label, a Meter,
  its value in tabular numerals and a Sparkline of the last 60 seconds in the meter's tone (`warning` from 70 %,
  `critical` from 90 % of the percent rounded to a whole percent, as the context bar; RAM by memory pressure where the
  OS reports it); RAM's pressure and swap are its row's
  tooltip. The process list follows under a heading row naming the columns, the sorted one
  marked: one row per group or process, its name, then CPU, RAM and GPU columns in tabular numerals, sorted by one of
  them; the keyboard cursor's row takes `is-cursor`. A group row (an app, or `Claude Code` holding one `claude · <session title>` row per Chat
  session) opens to show its rows under it. A process with no GPU reading shows a dash in its GPU column. An `Other (exited processes,
  system)` row holds the CPU no other row does, sorts with them, never opens, and shows dashes for RAM and GPU. Under a 360px container query
  each meter keeps one line, its Meter filling the room between label and value and its Sparkline hidden, and a row's
  cells drop under its name.
- **Popup:** a session's form (round, primer or audio picker) is an L2 content sheet raised over the session's tabs,
  with no shadow (§ Separation): `sheet-background`, `radius-lg` on its top corners, its top edge at the
  `sessions.popup-top` token
  (`15%` of the frame's body), the tab under it dimmed by the `scrim`. It slides up on open and down on hide over
  `duration-slow`; hidden, a slim bar at the frame's bottom names it (`docs/features/session-popups/design.md`).
- **Forms:** the rail is the start pane of a split in the session popup's sheet, on the sheet colour with no fill of its own. Its header holds the
  open count, the saved state and the `⌥P ◂ ▸ ⌥N` edge prompt. Cards are `card-background` with
  `radius-md`. The recommended choice carries the accent, since Enter accepts it.
- **Primer:** the primer popup is three columns, tasks | items | card: tasks and items open `240px` wide and the card takes the rest. The
  tasks column holds the feature row and the tasks, grouped under section headers (Primer, Every feature, Extra
  tasks), each task row carrying its need as a Tag and its included items as a count. The items column lists the
  selected task's items as rows with a ToggleMark, or an empty state on the feature row and on a task with no items.
  The card column shows one card for the focused column's selection: a task card (context, add-item and task
  comment) or the feature card while the tasks column has focus, an item card (the item, its ToggleMark and its
  comment box) while the items column has focus. A review pane of every answer opens before it sends.
- **Audio picker** (`docs/features/audio-picker/design.md`): a popup sheet as the Popup entry describes. It holds one
  list of moment sections: each section's title in the section-header style, the agent's reason under it in
  `fg-tertiary`. A candidate row holds a play IconButton, a small waveform in `fg-tertiary` that turns `accent` on the
  cursor row, the name in `font-mono`, the library as text, the length and loudness in tabular numerals, and a neutral
  Tag for the play format. The chosen row takes `accent-tint`, and the recommended row carries the accent mark, since
  Cmd+Enter accepts it. A playing row shows a `status-running` mark. Each section ends in a None of these row and a
  notes box in an InputFrame.
- **Chat:** user turns are a `card-background` block, not a bubble. A mailbox message draws as one collapsed row: a
  neutral Tag `from <sender>`, the kind and the subject, opened to the body on click; an app event draws in
  `fg-tertiary`, and a pending row shows the Tag between the order label and the subject. Assistant prose is
  markdown on the sheet. The transcript shows the messages, permission prompts, mailbox rows,
  turn dividers and pending rows only: the agent's steps (tool calls, thinking, raw events) show in the **session
  hub**'s **activity dock**. The hub is a `264px` column beside the transcript, on `block-background` with a left `border-default` line, hidden in a Chat tab
  under `640px` and by `Space b h`. It stacks titled sections: each a `text-12` semibold `fg-tertiary` title with a
  chevron and a tabular-numeral summary at its end (`fg-tertiary`, or `accent` when its part sets the accent tone, as the Messages count does), over its content; a click on the title collapses it, and a
  `border-subtle` line parts the sections. The hub opens on the Session header, which has no title or chevron: the
  repo in `text-14` semibold with the branch beside it (a `git-branch` icon, the name in `text-11` mono, `fg-secondary`),
  the folder under them in `text-11` mono `fg-tertiary`, then Tags for each worktree (`accent`), the harness and the
  model · effort (neutral), then the Tags other plugins set (the manager's `Answers forms` and `Domain: <names>`, which reads `Domain: none yet` in the `warning` tone while the manager has no domain), each ellipsized at the hub's width. Main agent holds the dock, Live the Game View the agent streams (its video at the hub's width, shrinking last, with a `text-12` `fg-secondary` line above it when something needs saying), Plan the workflow side pane,
  Skills a chip per skill (the name in `text-11` mono on `card-background` under a `border-subtle` hairline, `radius-sm`)
  grouped under each namespace in `text-11` `fg-tertiary`, and Context the breakdown, its rows the largest five until
  its `fg-link` `+ 3 more` line shows them all. While the hub is not visible, the composer's **activity line** shows the dock's header on one line,
  or its finished line; while the hub is visible and the turn runs, the transcript's **turn line** shows that header
  under the last entry in `fg-tertiary`. While the session
  works on a turn, the dock shows a header (the turn's time as `m:ss` in tabular numerals and a state word,
  `1:05 Working…`), a `radius-md` card listing the main agent's latest three tool calls in mono (the newest in `fg`,
  the older ones in `fg-tertiary`, a failed one in `status-error`), and the main agent's tool counts as chips, each
  the tool's name in `fg-secondary` and its count in semibold `fg` tabular numerals on `card-background`, `radius-sm`,
  `text-11`. When the turn ends, the dock shrinks to one dim `fg-tertiary` line, such as `Done · 1m 05s · $0.57`, its
  time compact in tabular numerals, over the same chips, and keeps them until the user sends the next message; the
  composer's activity line adds the counts to its line instead (`Done · 1m 05s · $0.57 · Bash 6 · Read 2`); with no finished turn to show it takes no space. While the session compacts, the dock's header
  reads `0:06 Compacting…` with the trigger after it in `fg-secondary`, ellipsized when narrow (`auto · cache cold · 182k`, `/compact`,
  `autocompact`), over a thin indeterminate bar in `status-running`, and no tool card. A message held for a compaction is
  a pending row reading `sends after compaction · ⌃C skips`. A finished compaction leaves a divider in the
  transcript: a centred dim `text-12` line between two `border-default` rules, `Compacted 182k → 24k · auto · 9s`
  (`Compacted 182k` until the after-size is known). While a session restarts as a fresh conversation, the header reads
  `0:06 Restarting…` with the reason after it, over the same bar, a chat-only row's empty box reads `Restarting… 0:06`,
  and a message held for it is a pending row reading `sends after restart`; while the note before it is written, the
  row reads as in any turn. A finished restart leaves a line like the
  divider, `▸ Restarted 202k → 29k · auto · 9s` (`▾` open), a plain collapsible that opens on the carried text as
  markdown in a `block-background` box (`border-subtle` hairline, `radius-sm`, `fg-secondary`, bold in `fg`), or on
  `The carried text is no longer kept` or `The carried text could not be read`. A turn's result leaves the same divider with `space-3` above and
  below, `Turn ended · 14m 22s · 31 steps`: the stop reason replaces the words unless the turn finished normally, and
  the time and the steps show when known. A chat layout that sets `activityInTranscript`
  draws the steps in the transcript again, each run between two other entries as one **activity line** (a StepLine): one dim
  `fg-tertiary` line, live or finished: the step count and the tools used, such as
  `6 steps · Read 3 · Bash 2 · Edit · 42s`, with `· 1 failed` in `status-error` before the time when a step failed.
  The time is compact in tabular numerals (`8s`, `1m 05s`, `1h 02m`) and dim; a live line's ticks once a second. An
  opened activity line lists one plain row per step (the plain collapsible: a ToolRow's status dot and its mono
  summary, `Thinking`, `Raw event`; under a layout that sets `activityInTranscript`, each tool and thinking row ending
  with its time, dim, in tabular numerals), and a step row opens its input and result in place under it,
  with no card. Permission prompts are cards with a
  `status-attention` edge and plain verbs (Allow once, Deny). A card's head is the tool name and its target line in
  the mono font, with the full call folded under a closed Full call expander, wrapping rather than scrolling sideways;
  the permission review's verdict sits above the head: `Reviewing…`, then `Approve · low risk` or `Deny · high risk`
  with its summary, coloured by risk (low success, medium warning, high error). The composer floats (L3,
  `radius-xl`, inset `space-3`) with the transcript scrolling beneath it, and holds, top to bottom: other plugins'
  composer parts (the build offer, the agent strip, the context line, the workflow strip), `space-2` apart, the activity line, the strip of attached images' thumbnails, the box (no mode
  label: the cursor's shape shows the vim mode), and the status line, drawn in this order: repo and branch in `fg-secondary`, the `i`/`a`
  type hint (then `J`, `K`, `V` and `y` with no labels), one model · effort chip, every other control's chip, the status parts other plugins add (usage: spend),
  then the running indicator, which ends the line on whichever row it wraps to. The **context line** is a Meter that fills the composer's width, then `58k/300k` and
  `cache 59m` in `text-12` tabular numerals.
  The **agent strip** holds its subagents as an HScroller of cards, each a `card-background` Card with `radius-md`,
  heading with a running StatusDot, its name, a kind Tag and its elapsed time, then its description, `model · effort` in
  `fg-tertiary`, its latest three tool calls in mono on `block-background`, the older two fading, and a context Meter
  (`status-warning` at 80% or more), `84k/200k` and its cost. Its tasks stack under the cards as rows, one `text-12` line
  each: a running StatusDot, the Shell Tag (Task with no command), the command or else the description in mono, ellipsized (wrapped whole while open), and its elapsed
  time; past four rows they scroll. A box leaves when its subagent or task ends; the selected box takes the focus ring.
  A user turn shows its sent images
  as thumbnails under its text.
- **Visuals:** an agent's html block in any markdown. While it streams it is a Card holding a running StatusDot and
  `drawing visual…` in `text-12` `fg-secondary`. Once closed it is the inline box: the frame at the reading width, or
  its column's whole width when wide, in a `radius-md` box that clips it, over a bar holding the small widen and expand
  icon buttons at its end, their `w` and `v` hints on a chat entry's first visual only. The full-size overlay sits over the `scrim` with `space-8` padding: the overlay
  body fills it, a `radius-lg` sheet on `transcript-background` that scrolls a visual taller than the window, with the
  count (`2 of 3`, `text-12` `fg` in tabular numerals) under it, hidden for a single visual.
- **Docs:** in Docs mode the tree is the side bar; in the optional `docs-session-tab` plugin's session Docs tab it is the left pane of a
  split in the sheet. Rendered docs use the prose style; code blocks are solid `block-background`
  with `radius-md` and no border, and in every markdown surface a plain code block shows a small copy IconButton
  in its top-right corner while the pointer is over it. The page draws through a frame of article and right column; the column holds On this
  page and Linked from and sticks while the article scrolls.
- **Backlog** (`docs/features/backlog/design.md`): no side bar.
  The sheet holds three Splits: the table pane beside the review pane (the table `640px` at first), the chunk strip
  under both (`120px`), and the assistant pane at the end at full height (`380px`, hidden until shown); in a narrow window the assistant
  pane stacks under the Backlog area, which takes the larger share. The table pane
  stacks a header (its box hints and the edge prompt to the review pane), the status line, the filter bar, the filter
  box, a column head and the rows. The filter bar is a Button per filter, `primary` while on and `ghost` while off,
  then an accent `<n> marked` Tag while rows are marked. The column head and each row share one grid: repo `4` x `space-8`
  (a `check` Icon first while marked), task filling the rest, ready `2` x `space-8`, staleness `2.75` x `space-8`, chunk
  `4.5` x `space-8`; below `40rem` of table width the columns share the width in those proportions. A row is
  `row-list`: the title with its one line as detail; ready an accent `ready` Tag; staleness a Tag of the level, `fresh`
  in `success`, `moved` in `warning`, `stale` in `error`, `unknown` neutral and `…` neutral until read; the chunk's
  name, with a `link-external` Icon while started. A started chunk's rows draw in `fg-tertiary`. The review pane has
  a sticky head (the edge prompt to the table, the docs and commits hints) over the item: its title as
  a heading, a Tag per tag (`agent-ready` accent), the staleness note, the one line, the repo and file in
  `fg-tertiary`, `In chunk <name>`, the body, then while shown a `Commits since written` section header over one
  `row-list` row per commit (the subject, `<sha> · <date>` as detail). The strip is a `Chunks` section header and one
  scrolling row of Cards (`radius-md`, `space-2` apart, the cursor card with the focus ring): the name, the repo as a
  neutral Tag, the item count, an accent `headless` Tag while on, and a `running` StatusDot with `started` while
  started; the last card reads `New chunk`. An empty table shows one empty-state line saying why, and `Space v b` when
  nothing is left to show.
- **Factory** (`docs/features/factory/design.md`): no side bar. The activity item's count is the factory runs that
  finished while the mode was not showing. The sheet shows one of three views, each with the bottom bar at its foot:
  the bar's left text in `fg-tertiary` (`No decisions yet.`, `<N> decided, not
  applied yet` or `Applying <N> decisions…`) and at its end the `primary` Button `Apply <N> decisions` with its `⌘↩`
  control hint, disabled with no decision. The views:
  - **Overview:** plain prose at `text-13` in a sheet padded `space-4` by `space-6`. The `Factory` heading, one
    sentence on what the tab is, and `R refresh` as a box hint. Then a `Needs your attention` Card with the
    `attention` edge, drawn only when it holds an item: main's error, the undecided count in semibold, each blocker, each paused
    task and each missed run. Then four counts (scheduled, ran, paused, missed) in tabular numerals, and one line in
    `text-12` `fg-tertiary` on late or twice-started runs. Then one table of every scheduled task due this week:
    Task, Scheduled, Result (a StatusDot and its text, `warning` when the run left a note), To decide (semibold
    `status-warning` above 0, else `–` in `fg-tertiary`) and a `Review ›` Button on a task with findings, else a
    `Session ›` Button on a task whose run has a session. The cursor row takes the focus ring, and its cursor prompt
    holds `o report` while its factory has a report and `gs session` while its newest run has a session. No stage dots, funnel or jargon.
    Each empty state is one empty-state line: `Running the factory report…` in `fg-tertiary` in place of the counts
    and the table until the first report comes, `No scheduled tasks this week.` with the `Space k t schedule one in
    Scheduling` hint in place of a table with no row, and with no pick the pick problem under the heading.
  - **Walk:** a header (`‹ Factory` in `fg-link`, `/`, the task name in semibold, and the edge prompt `⌃H ‹ <n> of <m>
    › ⌃L`) over a Split: the findings mini-list at the start (`240px` at first, `160px` least) and the card at the end.
    A mini-list item is a mark then the title, the kind under it in `text-12` `fg-tertiary`; the marks are `●` for the
    cursor item (its title semibold), `✓` approved in `status-success`, `✕` rejected in
    `status-error`, `↻` kept watching in `fg-secondary`, `!` a failed apply in
    `status-error`, and `○` undecided in `fg-tertiary`. The card holds the title (`text-14` semibold), `<kind> · from
    <N> sessions` in `fg-tertiary`, then the FindingCard primitive (Primitives, above) drawing the finding's `card`. A
    failed apply draws an `error` Card above the decision area. The decision area sits over a `border-default` rule: `Your
    decision`, the Buttons `Approve`, `Reject` and `Keep watching` with their `a`, `x` and `w` control hints (the held
    decision `primary`, the rest `secondary`), the reason box in an InputFrame with its `i` box hint, and `Deciding
    opens the next finding` in `fg-tertiary`. A decisions-review
    proposal carries a `memory_review` and draws the MemoryReviewCard primitive (Primitives, above) in place of the
    FindingCard, under the kind line alone: no finding title, the card draws its own `Memory Review: <name>` heading;
    its decision area holds `Keep`, `Discard`, `Replace` (only with proposed wording) and `Later`, with `a`, `x`, `r`
    and `w` hints, and its mini-list marks are `✓` kept in `status-success`, `✕` discarded in `status-error`, `✎`
    replaced in `status-success` and `↻` later in `fg-secondary`.
  - **Summary:** the walk header with `<n> of <n> decided`, one line counting each decision (a Memory Review's `Later`
    counted as `later`, apart from `kept watching`), and a `secondary`
    `Next task ›` Button with its Enter hint.

  Apply moves through three sheets in turn: the confirm sheet (`Apply <N> decisions?`, one group per effect, a Memory
  Review's `Later` in its own `Later` group rather than `Keep watching`, each listing `<factory> · <title>` and the
  reason in `fg-tertiary`, then `Keep editing` and `Apply <N> decisions`), the running sheet (`Applying <N> decisions`, a row per decision with a StatusDot, its decision as a neutral Tag and its
  detail in `fg-tertiary`, a failed detail in `status-error`, and a `ghost` `Open session` Button), and the done sheet
  (`Applied <d> of <N> decisions`, the same rows, and a `primary` `Done` Button).

- **Labels** (`docs/features/grader-labels/design.md`): no side bar. The sheet holds two nested Splits, three panes side
  by side: criteria (`320px` at first), examples (`420px` at first) and the judge view taking the rest; in a narrow
  window they stack. The criteria pane is a header (its box hints and the edge prompt to the examples), the Read row
  (`Read`, then `<read> of <target>` as `fg-tertiary` detail once the queue was read), the status line, then one
  `row-list` row per criterion: the id, an `accent` `draft` or a neutral `parked` Tag from its status, two Meters in
  the `normal` tone for the test half (`yes <n>/<need>`, `no <n>/<need>`), the `n/a · bad · re-confirm · stale ·
  dropped` counts above 0 as `fg-tertiary` detail, a second `fg-tertiary` line `bad <total>: <code> <n>, …` while bad
  answers exist, a `success` `calibrated` Tag when calibrated, a `warning` `pool short <n>` Tag while the pool is
  short, and `<n> to go` (or `ready`) at the row's end.
  The examples pane is a header (box hints, edge prompts), the filter bar, the filter box and the rows. The filter bar
  holds two chip groups, home (All, Private, Public) and state (To label, Labelled, Stale, Dropped, All), each a Button
  per value, `primary` while on and `ghost` while off, with its key as a control hint on the group's label. An example
  row is `row-list`: a `lock` Icon while private (an empty cell of its width otherwise), the id in `font-mono`, the
  split as a neutral Tag, the answer as a Tag (`yes` `success`, `no` `error`, `n/a` neutral, `bad` `attention`, the
  old answer beside a `warning` `stale` or `re-confirm` Tag, `dropped` neutral, `—` in `fg-tertiary` for none), a
  `warning` `override` Tag and a neutral `no moment` Tag when flagged, the task's first line clipped in
  `fg-secondary`, and the cursor prompt on the cursor row. The judge view scrolls five parts, each drawn again only
  when its own input changed. A sticky head: the id, the `lock` Icon and a neutral `private` Tag while private, the
  split and answer Tags. The grading block, in the FindingCard's own block look and classes (`card-background`,
  `radius-md`, an `accent` left edge): `What you're grading` with the criterion id in `font-mono` `fg-tertiary`, the
  criterion's question in `text-16` semibold, Yes and No looks like panels side by side (stacking under `480px`),
  Where to look (the `Look at:` line in `fg-secondary`, up to 8 `accent` pins and `+<k> more`, and the moment edge
  prompts `‹ <i> of <m>` and `›`), the `no moment` and `override` flag lines, and while re-confirm waits, `Wording
  changed` over the old body against the new, removed words struck in `status-error` and added ones in
  `status-success`. The conversation in Chat's look, through the kit's step line, tool row and question card: a user
  item as a Card headed `You · turn <t>`, messages as prose, each run of other calls as one step line, a focus call as
  its own tool row, a form as read-only question cards, and `Turn ended · <S> steps` before the final message; a
  moment carries the `accent` inset edge and an `accent` `look here` Tag, an item the judge does not read draws in
  `fg-tertiary` with a neutral `judge doesn't read` Tag (the opening task, turn 1's prompt, counts as judged, since the judge
  reads it in its own task slot), and the moment `Ctrl+h`/`Ctrl+l` or a pin went to carries the
  cursor ring. The answers, in the forms' choice-row look under `Your answer`: Yes, No, Doesn't apply and Bad example,
  each its key, its label and its one-line meaning, the current answer selected (`Bad example · <reason>` on a bad
  answer, the `keep` hint while it waits to be re-confirmed); under them the bad-example reason pick (four numbered
  rows), the note, drop-reason and bad-note boxes in their InputFrames, `Dropped: <reason>` in `status-warning`, the
  note line (`fg-tertiary` for `No note.`) and the key row of KeyPrompts. Last, What the judge reads: a fold, closed at
  first, its header the chevron, the section header and the `za` hint, open showing the judge's text as preformatted
  `font-mono` text that wraps (never markdown). In Read mode, while the Read row holds the cursor, the examples pane
  holds the Read queue: in place of the filter bar its header, the `R` hint and neutral Tags `<read> of <target>`,
  `<n> kinds` and `<n> added in the last 10`; each row the example row's grid, with the `lock` Icon and a neutral
  `private` Tag while private, the read as a Tag (`wrong` `error`, `fine` `success`, `—` for none), the task's first
  line for a public example only, and the cursor prompt. The judge view becomes the read view: the head and the
  conversation with no moment edge and nothing dimmed, no grading block and no judge text, then `Your read` in the
  choice-row look (`w` Something went wrong, `f` Fine, the current read selected), the note box, the note line and the
  key row. Each empty pane shows one empty-state line.
- **Inbox** (`docs/features/work-inbox/design.md`): the section nav is the side bar, under an `Inbox` SectionHeader and
  the `sweep` key hint: a `row-list` row per section with its unseen open count at the end, in `fg-tertiary`, under two
  group headings in `text-11` semibold capitals in `fg-tertiary`: Threads (Needs you, You promised, Waiting on others,
  My threads) and Digest (Around Slack, Worth knowing), then a `border-subtle` hairline and All. Needs you draws its
  count in a `warning` Tag while it is over 0, and All counts every item. The sheet is one pane: one head line over a
  `border-subtle` rule (the shown list's name as a heading, the update status in `fg-tertiary` reading `Updated 7m
  ago`, `Updating…`, `Update queued`, `Update failed <age> ago` or `Not updated yet` with a StatusDot only while running or failed, a
  `log` key hint for `gs` while the last job has a transcript, the ticket filter chip as a `secondary` Button reading
  `<key> ✕` while a filter is set, the `sweep` hint at the end), then the rows, which scroll. A row is a compact
  mail-style row with a `border-subtle` rule under it, edge to edge: an `accent` dot in its own column while the item is
  unseen, a meta line (`channel · author`, an `info` `digest` Tag on an Around Slack or Worth knowing item, a neutral
  Tag for its section under All and a ticket filter, a Tag for `cleared`, `dismissed` or `snoozed until <date>`, a
  `sending` Tag while a reply sends, the age at the end), the title on one line (semibold while unseen), one line of the
  latest reply, or a digest item's why in italics, then the cursor row's key prompts and a failed Send's note last. The
  cursor row draws in `accent-tint` with an `accent` edge at `indicator-width`, the selected row in the list's inactive
  selection colour. Under All and a ticket filter the rows group under Threads and Digest headings, threads first. The
  sheet is a split (the split primitive, pane at the end and hideable): rows left and the cursor row's detail pane
  right, opened and closed by `Enter`. The pane heads with the title, the meta line and `Fetched <age> ago` (`Fetched
  just now` under a minute), then `With <participants>`, a ghost Button per ticket key, `Why:` while the worker gave
  one (a `status-info` edge), the summary (a `border-default` edge, in `fg-secondary`), the thread as a chat
  (root message then replies, markdown: other people's messages in `block-background` bubbles at `radius-lg` on the
  left beside a `space-6` round icon of their initials, in one of five status tints picked by their name; the user's
  own in `accent-tint` bubbles on the right with no icon; a run of one person's messages shares one icon and one
  `Name · age` line in `text-12` `fg-secondary`; bubbles at most 85% of the pane wide), the reply box in its vim box with the box's hints on an open thread (read-only on a sending
  item; none on a digest item) and the Buttons in this order: Open in Slack (`ghost`), then Send (`primary`, threads
  only), Snooze 1 day, Dismiss (`ghost`), Start session and Add to Board, or Restore alone on an item that is not
  open, with a failed Send's note last (`docs/features/work-inbox/design.md` § Detail pane). An empty list shows one
  empty-state line saying why, with the `sweep` hint when nothing was ever gathered.
- **Board** (`docs/features/work-inbox/design.md`): no side bar. The sheet is one pane: a head (the `Board` heading, the
  update status as in Inbox with a `ghost` Show transcript Button while the last job has a transcript, the `sweep`
  hint) over one row of columns that scrolls sideways, each column `9 × space-8`
  wide and scrolling its own cards; a column head is its name and card count, and the Other column shows only while it
  holds a card. A card is a Card in `space-2` rows, the cursor card with the focus ring and the card another view just
  showed (an Inbox ticket chip or key) flashed in `accent-tint`; a card being dragged is half transparent and a column
  it can drop on takes the focus outline. A Jira card's head is its key, a link, with its priority as a Tag; a local
  task's is a `Local task` Tag; the title follows. A `1 thread` or `N threads` secondary Button follows while open Inbox
  threads hold its ticket. A suggested move is a block of its reason with Accept (`primary`) and Not yet (`secondary`);
  a move Jira already made is a `done` `success` Tag with the reason and no buttons. A moving card shows `Moving to
  <column> in Jira…`, and a failed job's note follows. The buttons close the card: ◀ and ▶ (`ghost`, disabled at an
  end), Session (`secondary`) and, on a local task, Delete (`danger`); the cursor card's key hints draw inside them. An
  empty board shows one empty-state line with the `sweep` hint in place of the columns. The sheet is a split (the split
  primitive, pane at the end and hideable), columns left and the cursor card's detail pane right, opened and closed by
  `Enter`, the pane holding the ticket's fields, description, comments, subtasks, linked issues, open Inbox threads and
  a comment box, or a local task's source thread and a reply box (`docs/features/work-inbox/design.md` § Detail pane).
- **Settings:** in Settings mode the sections are the side bar; the open section is one sheet of `row-list` rows, each a
  label in `fg`, its description in `fg-secondary`, and its value or binds at the end, Kbd for keys. A row the user set
  carries a neutral "Set" Tag and the default in `fg-tertiary`; a box opens in place inside an InputFrame, its check
  message under it in `status-error`. A Plugins row ends, in this order, in an error Tag `failed` (only
  when the row has a problem), a neutral origin Tag (`user`, or `replaces built-in`; none for a built-in plugin), a
  neutral Tag with the reason when running plugins need the plugin or it is Settings itself (ellipsized when the row is
  too narrow and whole in its tooltip), and the plugin's state, `true` or `false`, which says whether a version of the
  plugin runs. The problem shows under the description as a `status-error` line, wrapped whole. A plugin that failed its
  first load has a row labelled with its id and no description. A file that fails its check shows an error Card at the section's top.
- **Schedules** (`docs/features/scheduled-tasks/design.md`): in Schedules mode the task list is the side bar, `row-list`
  rows: a task's name in `fg`, then inline after it the schedule and next run (the schedule alone while paused) as the
  row's detail in `fg-tertiary`, the kit row-list look; `Paused` as a neutral Tag at the row's end; the
  "+ New task" row first, its label in `fg-link`. The cursor row shows its keys' prompts at its end. The details pane is
  one sheet: notices as one-line Cards in their tone, the task's name as a heading, its fields as label (`fg-secondary`)
  and value (`fg`) pairs, the prompt in `font-mono` wrapped, the Edit, Pause or Resume, Run now and Remove buttons in
  one row (Remove `danger`), then the `History` SectionHeader over `row-list` rows: the time in tabular numerals, the
  outcome in `status-success` for Finished, `status-warning` for Skipped, `status-error` for Failed and
  `status-running` for Running, a row whose run row is open also in `fg-link`; no runs reads `No runs yet.` in
  `fg-tertiary`. The editor takes the details' place and follows Settings' rows: each a label and its value or box in an
  InputFrame, the hint under it in `fg-tertiary`, the problem in `status-error`, the environment note last in
  `fg-tertiary`.
- **Workflow:** three parts, each drawn by the `workflow` plugin's `default` layout for every workflow: the built-in Checklist flow
  and each workflow an agent plugin's `auri.json` declares (`docs/features/workflow/design.md`). The chip is one line under a session row: the
  workflow's badge, a short code (`C` on the Checklist flow, `Mg` on the Manager flow) in the workflow's `badgeColor`, a CSS colour or theme token (default `accent`), then the stage's word as a Tag in its status's tone (`running`, pulsing at
  `duration-pulse`, while running; `success`, opening on a check, when done; neutral while paused or ready), unless the
  row's label says it, and the countdown; an idle session draws no stage, and on a row too narrow for the chip the row's usage bar shrinks away first, then the chip's tag ellipsizes (on a footer narrow enough that the bar moves to the line below, the tag ellipsizes alone); a session on a base flow draws the base's badge and stage tag, then the claimed run's badge, in that run's own workflow's `badgeColor`, and stage tag as a second tag one step smaller (`text-11`, regular weight); a session that finished a turn with no
  workflow started draws one error Tag, `No workflow`, in `status-error`, and while the session's row holds a running
  activity (chat's working: a turn, subagent or background task running) the chip ends on a running `Working` Tag,
  pulsing, unless its stage tag is already running; while the session is headless the chip ends on an `accent` `Headless`
  Tag in every stage, idle and no workflow included. The strip sits above the Chat composer: the stepper, the countdown,
  the main action as a button, and last the Headless chip, a toggle Tag reading `Headless` in `accent` while on and in
  `fg-tertiary` with a `border-default` outline and no fill while off. The stepper is a
  trail of step words with no marks, a `›` in `border-strong` between them, wrapping on a narrow pane: pending in
  `fg-tertiary`, done in `fg-secondary`, running in `accent` semibold with its word pulsing at `duration-pulse` (still
  under reduced motion), paused in `fg` semibold, ready in `accent` semibold. A stage outside the stepper draws its status
  mark and line instead, and so does a base with no claimed stage, which draws no stepper. Every stage's strip keeps the height of a line
  holding the action and starts on the composer's left edge; an idle session draws no strip. The side
  pane sits beside the transcript from the first read of a plan (a plan pane) or the agent's first checklist: the status mark and line (pending in `fg-tertiary`,
  running in `status-running`, ready in `accent`, paused in `status-warning`, done in `status-success`), the stage's
  detail, a progress meter, the checklist and every action as buttons. A plan pane (`sidePane.kind` `plan`, titled `Plan` in Build) folds finished waves into one
  toggle row, shows the current wave under its header with a mark per task (filled once done), and lists each later wave
  in full under its own header, all on the pane's left edge. A checklist pane (`sidePane.kind` `checklist`, titled `Checklist` in the Checklist flow and Spike) draws the status
  mark and line, a `<checked>/<total>` line, the progress meter and one flat list with a mark per item, and no actions. An idle session, a session with no plan or checklist and a hidden pane draw no pane. A
  disabled action draws disabled.
- **Floating:** pickers (the leader search's rows included), help and dialogs use the floating material with `row-list` rows
  and key hints right-aligned in `fg-tertiary`; which-key is a full-width glass shelf on the window's bottom edge, its
  entries not `row-list` rows; dialogs, chat's full-size image viewer and the full-size visual
  overlay sit over the `scrim`. A `/` completion row's description is `fg-tertiary`, one line, in the UI font inside
  the mono list. A toast is a glass panel of its tone's dot and its text; a toast with an action ends in a `secondary`
  Button with the action's label and its command's key hint, and a click on it runs the command and closes the
  toast. A toast shows for 4 s, or 10 s with an action.
- **Empty states:** one line saying what to do, and the key or action that does it. No
  illustrations.
- **Splits** resize by drag and by `Alt+Shift+h`/`Alt+Shift+l` (`docs/keymap.md`), the side bar too, and
  stacked chat panes by `Alt+Shift+j`/`Alt+Shift+k`; the right bar by drag alone, and the session hub by drag and, while it has the keys, by
  `Alt+Shift+h`/`Alt+Shift+l`; the app keeps the sizes.

## Icons and copy

- **Codicons**, one family, `icon-size`, `fg-secondary` at rest and `fg` on hover or when active.
- **Copy is sentence case with plain verbs.** A button says what happens ("Run agent", "Save
  file"); the toast echoes it ("Agent started", "Saved"). An error says what happened and what to
  do next, without apology. A button label stands alone, with no trailing arrow, except three: a button that saves a
  file to disk ends in `↓` ("Log ↓"), one that opens a page outside the app ends in `↗` ("TeamCity ↗"), and Factory's
  `Review ›`, `Session ›` and `Next task ›` end in `›`, since each steps into a nested view, as a breadcrumb does.

## Checks

- `npm run lint` runs `scripts/check-styles.mts`: no raw colour, length, duration or font stack in
  CSS or inline styles under `src/`, and `backdrop-filter` only in `materials.css`. Inline styles
  are judged through the TypeScript AST. The script judges every file under `src/` and takes no
  argument.
- A self-test step's `screenshot` field saves a PNG of the window to
  `.selftest/screenshots/<plugin>-<name>.png`. The self-test saves the gallery's pages
  (`forms-gallery-full-0` for the opening page, `forms-gallery-full-1` onward for each page press,
  `forms-gallery-reduced-0`, `forms-gallery-reduced-1` onward), Sessions (`forms-sessions-*`) and
  Docs (`docs-docs-*`) in both transparency settings, the docs kind picker, completion list and
  session Docs tab (`docs-kind-picker`, `docs-completion`, `docs-session-tab`), the shell layout
  swap (`forms-shell-layout-*`) and the layout previews (`forms-preview-*`, `primer-preview*`,
  `chat-chat-preview`), chat's visuals (`chat-visuals`) and the workflow strip and side pane (`workflow-strip-*`, `workflow-side-pane-hidden`, `workflow-spike-*` and `workflow-build-*`). The
  gallery's and the keys plugin's main parts hand no self-test script, so forms' script saves the gallery's pages and
  the shell swap, and no screenshot shows keys' overlays. The agent checks them against
  this file — density, the one accent, each surface on its layer
  and material, sentence case — before handing a UI change to the user.
- Text meets WCAG AA contrast against its opaque fallback background, in both transparency
  settings.
- Scrolling the transcript beneath the composer stays smooth; when blur is expensive, lower the
  blur radius before the opacity.
- The user runs the final visual check in a visible `npm start`.
