import type {
  BaseKit,
  DialogFrameInput,
  DialogFramePart,
  DotStatus,
  PromptActionInput,
  TagTone,
} from '../../../shared/page/layout-host/kit';

// The sessions layout contract: what a layout in `layouts/sessions/<name>/layout.js` draws Sessions mode's side bar,
// its chat panes, each session's tab bar and each session's popups and drawer with. A layout defines only the parts it changes; every part it leaves out, and every part that throws,
// returns no element appended to `parent`, or appends any other node to `parent`, is drawn by `default` instead. The
// app sets `data-layout-owner="sessions"` and `data-layout="<name>"` on the element each part returns, `<name>` being
// the layout that drew it, so `[data-layout-owner="sessions"][data-layout="<name>"] …` in a layout's CSS selects only
// its own parts.
//
// Panes. `sideBar` draws once per layout set, and `tabBar` once per session per layout set and again whenever another
// plugin adds or removes a bar part. The app fills the side bar's `rows` with the `section`s: each section another
// plugin registers with `placement: 'top'` that claims a row, Favorites, Recent, then each other section another plugin
// registers that claims a row, each group of plugin sections by its order. Favorites and Recent always draw. The app
// fills a Favorites or Recent `section`'s `groups` with one `group` per project and a `group`'s `rows` with that
// project's `row`s; a plugin section's `groups` holds its `row`s directly, with no `group`, and is no drop zone: a
// nested row (`depth` 1) comes right after its parent or the parent's other nested rows, and the rows of a folded
// parent are left out. It fills each tab
// bar's `strip` with one `tab` per tab of its session, replacing their children on each draw. A `row` places other plugins'
// row parts and a `tabBar` their bar parts, each through its kit's `contributedParts`; a slim `row` (`slim`) places its
// section's line through `slimLine` and the row parts' slim builds through `slimParts` instead; a brief `row` (`brief`)
// places only the parts' brief builds through `contributedParts`, and no slim builds. The side bar's rows
// are the Sessions list, which holds the keys in scope `sessions.sidebar` once Alt+h moves past the leftmost pane; the row
// under its cursor ends in the cursor prompt, which its input's `prompt` lists. A part whose `rows`, `groups`,
// `header` or `strip` is not a child of its `element` is drawn by `default` instead.
//
// Chat panes. Sessions mode splits into panes, each showing one session. `pane` draws each pane's frame, again
// whenever its input changes; the app fills its `body` with the session's tab bar over its tabs, or with the empty
// text, and the pane tree draws the focused pane's border. A `pane` whose `body` is not a child of its `element` is
// drawn by `default` instead.
//
// The app keeps:
// - the click on each row (activate its session) and each tab (select it), set on the element the part returns with
//   `ui-row--action` and a mousedown that takes no focus, and dropped while that element is `is-disabled`;
// - `is-selected` and `aria-current="true"` on the selected row, `is-active` and `aria-current` on the active tab;
// - `is-cursor` on the list cursor's row while the Sessions list holds the keys (scope `sessions.sidebar`);
// - the `title` tooltip on each row (`title · label · activity · each row part's tooltip`, each only when present) and
//   each tab (`title`),
//   and each tab's `aria-label` (`title`), so a tab that draws only its icon keeps its accessible name;
// - `is-no-target` on the elements `sessionEdge`, `prevTabEdge`, `nextTabEdge`, `closeHint`, `splitRightHint` and
//   `splitDownHint` return, which hides each while it has nothing to act on, and on the key inside `closePaneHint`;
//   every tab bar's prompts and those keys take `is-no-target` outside the focused pane, since the
//   keys act on the focused pane only;
// - whether the empty text shows: `emptyText` draws only while the tab area shows no tab;
// - the click on the star `favoriteToggle` places, which favorites or unfavorites the group's project;
// - the click on the fold toggle `foldToggle` places, which folds or unfolds the row's nested rows and never activates
//   the row;
// - the `title` tooltip (`project`) on each group's `header` and the drag on it, the whole header being the drag source;
// - `is-empty` on the element of a `section` with no groups;
// - the plugin's own content in the header part `headerPart` places, which its plugin draws;
// - `has-favorites` on the side bar's `rows` while Favorites holds a group, and `is-reordering` there while a group is
//   dragged;
// - `is-open` on the root of the popup that shows, the top open popup of its session, and `inert` on every other
//   popup's root; `is-entering` on a popup's root from its add until its first transition on that root ends or the
//   popup hides, so a slide up on add keyed on it runs once; the click on each `popupBar` entry, which opens its popup,
//   set as on a tab, and the entry's `aria-label` (its popup's `title`);
// - the drag and the resize prompt on the drawer's `handle`, and whether the drawer shows;
// - the list picker sets `title`, `is-selected`, `is-cursor` and the click on a `pickerRow` root, and appends
//   `trailing` when the row leaves it out.
// The tab bodies, the sheet that holds them, the popup layer over them, the drawer host under them and the elements
// other plugins add stay the app's.
// Every key prompt here has no scope, so it shows in every scope, except the row's cursor prompt, whose keys fire in
// `sessions.sidebar`; a layout that leaves a kit prompt out leaves that key unprompted.
//
// Popups. A session's popup slides up over its tabs while a plugin has something for the user. `popup` draws each
// popup's frame once when the popup is added and again on each layout set; the app fills its `body` with the plugin's
// element. `popupBar` draws the bar at the bottom of a session's frame while the session holds a hidden popup, again on
// each change to its popups, with one entry per hidden popup, newest hidden first. A `popup` whose `body`, or a
// `popupBar` whose entries, are not children of its `element` are drawn by `default` instead, and so is a `popupBar`
// returning another count of entries than its input holds.
//
// Drawers. A session's drawer is a strip under its tabs that a plugin fills (the terminal). `drawer` draws its frame
// once when the drawer is added and again on each layout set; the app fills `body` with the plugin's element and owns
// the drag on `handle` and the drawer's height, one height for every drawer. A `drawer` whose `body` or `handle` is not
// inside its `element` is drawn by `default` instead.
//
// Dialogs. The app keeps the rename dialog's scrim, keys and focus; `dialogFrame` draws its panel and title, and
// `renameDialog` draws its body.
// `renameDialog` draws the rename dialog's body each time the dialog opens and again whenever its input or the layouts
// change. `pickerRow` draws each row of the split picker each time the picker draws its rows, and again when the
// layouts change while it is open.

// What a session is doing: its word, its tone and its emphasis.
export interface ActivityInput {
  word: string;
  tone: DotStatus;
  emphasis: 'raised' | 'urgent' | null;
}

// A tag a plugin puts on a session row: its text, its tone and its emphasis, left out for none. `default` draws a tag
// with an emphasis as an activity's Tag with that emphasis: solid for `urgent`, and a status edge in its tone on the row.
export interface RowTag {
  text: string;
  tone: TagTone;
  emphasis?: 'raised' | 'urgent';
}

// One session row. `title` is the session's title as the row shows it (the user's, else the agent's, else the first
// message cut to the title length), null for none, which `default` draws as `New Chat`; `section` is the id of the
// plugin section that claimed the row, null for a row in a project group, and `default` draws a row a section placed
// at the end claimed muted with a dashed accent edge, and a top section's rows as plain cards; `depth` is 1 for a row
// nested under its parent, 0 for every other row, and `default` indents a nested row behind a vertical rule; `fold`
// is `open` or `folded` on a row with nested rows, null on every other row, and `default` starts its title line with
// the fold toggle (`chevron-down` open, `chevron-right` folded); `tags` are the tags plugins put on the row, in order,
// which `default` draws on the title line before the activity label; `label` is the session's folder label
// (`gamma 2`); `harness` is
// the harness's name, '' for none; `marked` is true while something marked the row waits unviewed, and never on the selected row; `activity` is what the session is
// doing, its word, its tone and its emphasis, null for none; `default` draws the word as a label, a Tag for attention, warning and
// error or any emphasis, solid for `urgent`, gives a row with an emphasis a status edge in its tone,
// and draws a needs you label for `marked` only while no activity is set; `needsYou` is true while the row needs the user, its activity of tone `attention` or emphasis `urgent`, or marked with no activity (sessions' `rowNeedsYou`), and `default` draws a slim or brief row's Needs you Tag by it; the contributed parts fill the row's second line, where `default` puts the parts ordered 2 and later on a third line of their own; `onScreen` is true while the session shows in a pane other than
// the focused one; `isPrompted` is true on the list cursor's row while the list holds the keys; no row is prompted while
// the list does not hold the keys. `prompt` is the cursor prompt's actions, in order, empty on every row but the
// prompted one: `s favorite  r rename  d close`, with `K up  J down` after the favorite key on a favorite project's row,
// the favorite key then reading `unfavorite`, and `za fold` first on a row with nested rows (`za unfold` on a folded
// one). `default` draws them in a `span.session-row-actions` at the row's end,
// one `kit.keyHint(parent, action.command, { label: action.label })` per action; a row that draws none shows no prompt.
// The hints fire in `sessions.sidebar` and hide, keeping their space, in every other scope. `slim` is true on a nested
// row whose section sets `nestedLine`, false on every other row; `default` draws a slim row with no card and no status
// edge: a status dot in its activity's tone (`attention` for a marked row with no activity, `idle` with neither), the
// title in regular weight, its tags, the slim parts `slimParts` places, and a Tag only for an activity that needs the
// user (tone `attention` or emphasis `urgent`), over the line `slimLine` places. A slim row draws no contributed parts:
// `contributedParts` throws on it, and a slim row that leaves `slimLine` out gets the line appended at its element's
// end instead of the parts. `brief` is true on a top row of a section that sets `briefTopRows`, false on every other
// row; `default` draws a brief row as a card whose title line holds the title, its tags and a Tag only for an activity
// that needs the user, at the line's end, with a status edge only with that Tag and no other activity label, over a foot
// lined up with the title of the contributed parts, which on a brief row are only the parts' brief builds.
// `reorderable` is true on a top row of a section that sets `reorderTopRows`, false on every other row: the whole row
// drags to reorder its section's top rows, and `default` ends its title line in the grip (`RowKit.dragHandle`), shown
// while the row is hovered.
export interface SessionRowInput {
  sessionId: string;
  title: string | null;
  label: string;
  harness: string;
  marked: boolean;
  activity: ActivityInput | null;
  needsYou: boolean;
  onScreen: boolean;
  section: string | null;
  depth: number;
  fold: 'open' | 'folded' | null;
  tags: readonly RowTag[];
  isPrompted: boolean;
  prompt: readonly PromptActionInput[];
  slim: boolean;
  brief: boolean;
  reorderable: boolean;
}

// One side bar section: each plugin section placed at the top that claims a row, Favorites and Recent, which always
// draw, then each other plugin section that claims a row. `kind` is `plugin` for a section another plugin registered;
// `id` is the kind for Favorites and Recent, the registration's id for a plugin section; `label` is its name
// (`Favorites`, `Recent`, the registration's label); `dropHint` says what dropping a group into it does, shown while it
// is empty and a group is dragged, '' for a plugin section; `isEmpty` is true while it holds no groups, and never for a
// plugin section; `placement` is `top` or `end` for a plugin section, null for Favorites and Recent.
export interface SectionInput {
  kind: 'favorites' | 'recent' | 'plugin';
  id: string;
  label: string;
  dropHint: string;
  isEmpty: boolean;
  placement: 'top' | 'end' | null;
}

// One project's group. `project` is its name; `count` is how many rows it holds; `isFavorite` is true for a favorite
// project.
export interface GroupInput {
  project: string;
  count: number;
  isFavorite: boolean;
}

// A way out of a pane, as the core's pane keys name it.
export type PaneDirection = 'left' | 'right' | 'up' | 'down';

// One chat pane. `isFocused` is true for the focused pane while two panes or more show; `edges` lists the directions
// in which the focused pane has a neighbour, and is empty on every other pane.
export interface PaneInput {
  isFocused: boolean;
  edges: PaneDirection[];
}

// One tab of a session. `icon` is a Codicon name.
export interface SessionTabInput {
  title: string;
  icon: string;
}

// Why the tab area shows no tab. `hasHint` is true when the text asks for a session to be picked; `kit.pickHint`
// then draws the key that picks the next one.
export interface EmptyTextInput {
  text: string;
  hasHint: boolean;
}

// One session popup. `title` is what the popup is (a form's round, the primer); `icon` is a Codicon name.
export interface PopupInput {
  title: string;
  icon: string;
}

// The bar listing a session's hidden popups, newest hidden first. Each entry's `status` is the popup's status, '' for
// none, which `default` draws as its `title` instead.
export interface PopupBarInput {
  entries: { title: string; icon: string; status: string }[];
}

// One session's drawer. `id` is the id of the drawer view its plugin added.
export interface DrawerInput {
  id: string;
}

// The rename dialog's body, scope `sessions.rename`. `problem` is why the typed title was refused, null for none;
// `hint` says what an empty box does.
export interface RenameDialogInput {
  problem: string | null;
  hint: string;
}

// One choice of the split picker (`Show session`): a session no pane shows, with what its side-bar row shows (`title`
// as the row shows it, null for none; `label` the folder label; `project`; `harness`, '' for none; `activity` its top
// activity, null for none), or `new`, the New session row, listed last when chat can start a session.
export type PickerItemInput =
  | {
      kind: 'session';
      sessionId: string;
      title: string | null;
      label: string;
      project: string;
      harness: string;
      activity: ActivityInput | null;
    }
  | { kind: 'new' };

// One split picker row. `label` is the line the picker filters on and the row's tooltip shows: the session's folder
// label, or `New session`.
export interface PickerRowInput {
  item: PickerItemInput;
  label: string;
}

// A part's root, appended to `parent`.
export interface SessionsPart {
  element: HTMLElement;
}

// `rows` is the box the app fills with the `section`s: each plugin section placed at the top that claims a row,
// Favorites, Recent, then each other plugin section that claims a row, each group of plugin sections by its order; a
// child of `element`.
export interface SideBarPane extends SessionsPart {
  rows: HTMLElement;
}

// `groups` is the box the app fills with one `group` per project, and a drop zone while a group is dragged; a plugin
// section's `groups` holds its `row`s directly, with no `group`, each nested row right after its parent, and is no
// drop zone. A child of `element`.
export interface SectionPane extends SessionsPart {
  groups: HTMLElement;
}

// `header` is the group's drag source; `rows` is the box the app fills with the project's `row`s. Each a child of
// `element`.
export interface GroupPane extends SessionsPart {
  header: HTMLElement;
  rows: HTMLElement;
}

// `strip` is the strip the app fills with its session's tabs; a child of `element`. A strip that should scroll its tabs
// in a narrow bar carries `ui-tabs ui-tabs--scroll`, as the default layout's does.
export interface TabBarPane extends SessionsPart {
  strip: HTMLElement;
}

// `body` is the box the app fills with the pane's session or empty text; a child of `element`.
// What `pane` returns: its root, appended to `parent`, its body, and an optional `update` the app runs with the pane's
// new input in place of drawing the pane again, so the click of a release that focuses the pane reaches what it landed
// on. Without `update`, or when it throws (logged), the app draws the pane again and that click is lost.
export interface PanePart extends SessionsPart {
  body: HTMLElement;
  update?(input: PaneInput): void;
}

// `body` is the box the app fills with the plugin's element, which takes `height: 100%`; a child of `element`.
export interface PopupPart extends SessionsPart {
  body: HTMLElement;
}

// `entries` holds one element per input entry, in order, each a child of `element`; the app sets each one's click.
export interface PopupBarPart extends SessionsPart {
  entries: HTMLElement[];
}

// `body` is the box the app fills with the plugin's element and `handle` the strip the app drags the height by; each
// inside `element`.
export interface DrawerPart extends SessionsPart {
  body: HTMLElement;
  handle: HTMLElement;
}

export interface SessionsKit extends BaseKit {}

export interface PaneKit extends SessionsKit {
  // `‹ ⌥H ⌃⌥H swap` on a pane's left edge, and the same toward each other `direction`: the keys that focus the pane
  // that way and swap with it, the chevron toward it.
  focusEdge(parent: HTMLElement, direction: PaneDirection): HTMLElement;
}

export interface RowKit extends SessionsKit {
  // `div.session-row-parts`, holding one `div.session-row-part` (`data-part="<id>"`) per part other plugins added
  // for every row, in the order they were added; returns the `div.session-row-parts`. Call it once, where the parts
  // go: a row that leaves it out gets the parts appended at the end of its element. A part that throws is logged and
  // draws nothing. A second call throws `row placed contributed parts twice`, and a call on a slim row throws
  // `contributedParts on a slim row`, so the row draws with `default`; a slim row that leaves it out gets no parts. On
  // a brief row it holds one wrapper per part that has a `briefBuild` (`SessionPart.briefBuild`), each built with it, a
  // part with none drawing nothing there; a brief row that leaves it out, while any part has one, gets them appended at
  // the end of its element. The holder lays its parts on one line, each part keeping its content's width.
  contributedParts(parent: HTMLElement): HTMLElement;
  // `div.session-row-line` (`data-part="<part id>"`) appended to `parent`, holding the line the row's section draws
  // (`SidebarSection.nestedLine`); returns it. A slim row that leaves it out gets it appended at the end of its
  // element. A part that throws is logged, and the div returned is empty and outside the tree. A second call throws
  // `slimLine placed twice`, and a call on a row that is not slim throws `slimLine on a row that is not slim`, so the
  // row draws with `default`.
  slimLine(parent: HTMLElement): HTMLElement;
  // `div.session-row-slim-parts`, holding one `div.session-row-slim-part` (`data-part="<id>"`) per row part that has a
  // `slimBuild` (`SessionPart.slimBuild`), in the row parts' order, each built with it, appended to `parent`; returns
  // the holder. A part with no `slimBuild` draws nothing on a slim row. A slim row that leaves it out, while any part
  // has a `slimBuild`, gets the holder just before its `slimLine` element. A part that throws is logged and draws
  // nothing. A second call throws `slimParts placed twice`, and a call on a row that is not slim (a brief row
  // included) throws `slimParts on a row that is not slim`, so the row draws with `default`.
  slimParts(parent: HTMLElement): HTMLElement;
  // `button.session-row-fold`: the fold toggle, `chevron-down` labelled `Fold` on an open row, `chevron-right` labelled
  // `Unfold` on a folded one, appended to `parent`. A row that leaves it out has no chevron to click. A second call
  // throws `foldToggle placed twice`, and a call on a row whose `fold` is null throws `foldToggle on a row with no
  // nested rows`, so the row draws with `default`.
  foldToggle(parent: HTMLElement): HTMLElement;
  // `span.session-row-grip` holding the `gripper` icon, appended to `parent`: a visual cue, since the whole row drags.
  // A reorderable row that leaves it out still drags. A second call throws `dragHandle placed twice`, and a call on a
  // row whose `reorderable` is false throws `dragHandle on a row that is not reorderable`, so the row draws with
  // `default`.
  dragHandle(parent: HTMLElement): HTMLElement;
}

export interface SectionKit extends SessionsKit {
  // `div.session-section-part` (`data-part="<section id>"`) at the end of `parent`, holding the plugin section's header
  // part; returns the div, empty for a section with no header part and for Favorites and Recent. A section that leaves
  // it out draws no header part. A part that throws is logged, and the div returned is empty and outside the tree. A
  // second call throws `headerPart placed twice`, so the section draws with `default`.
  headerPart(parent: HTMLElement): HTMLElement;
}

export interface SideBarKit extends SessionsKit {
  // `⌥⇧I ▲ ▼ ⌥⇧O`: the previous and next session prompts, each chevron on its inner side.
  sessionEdge(parent: HTMLElement): HTMLElement;
}

export interface GroupKit extends SessionsKit {
  // `button.session-group-star`: the star, `star-full` labelled `Unfavorite` with `is-active` on a favorite, else
  // `star-empty` labelled `Favorite`. A group that leaves it out has no star to click. A second call throws
  // `favoriteToggle placed twice`, so the group draws with `default`.
  favoriteToggle(parent: HTMLElement): HTMLElement;
  // `span.session-group-grip` holding the `gripper` icon, a visual cue: the drag belongs to the `header`. A second
  // call throws `dragHandle placed twice`, so the group draws with `default`.
  dragHandle(parent: HTMLElement): HTMLElement;
}

export interface TabBarKit extends SessionsKit {
  // `⌥I ‹`: the previous tab prompt.
  prevTabEdge(parent: HTMLElement): HTMLElement;
  // `› ⌥O`: the next tab prompt.
  nextTabEdge(parent: HTMLElement): HTMLElement;
  // `⌘W`: the close prompt, its key alone.
  closeHint(parent: HTMLElement): HTMLElement;
  // `div.session-bar-parts`, holding one `div.session-bar-part` (`data-part="<id>"`) per part other plugins added
  // for every tab bar, in the order they were added, each drawn for the bar's session; returns the
  // `div.session-bar-parts`. Call it once, where the parts go: a bar that leaves it out gets the parts appended at the
  // end of its element. A part that throws is logged and draws nothing. A second call throws
  // `tabBar placed contributed parts twice`, so the bar draws with `default`.
  contributedParts(parent: HTMLElement): HTMLElement;
  // `⌥;`: the split right prompt, its key alone, titled `Split right`; it splits the pane with the new pane right.
  splitRightHint(parent: HTMLElement): HTMLElement;
  // `⌥'`: the split down prompt, its key alone, titled `Split down`; it splits the pane with the new pane below.
  splitDownHint(parent: HTMLElement): HTMLElement;
  // The `chrome-close` button holding `⌥W`, which closes the pane.
  closePaneHint(parent: HTMLElement): HTMLElement;
}

export interface PopupBarKit extends SessionsKit {
  // The keys of `sessions.togglePopup`, which hides and shows the session's popup. A layout may call it more than once.
  toggleHint(parent: HTMLElement): void;
}

export interface EmptyTextKit extends SessionsKit {
  // The key that picks the next session, `span.sessions-pick-hint`; the app makes it once, so each draw moves it. A
  // second call throws `pickHint placed twice`, so the part draws with `default`.
  pickHint(parent: HTMLElement): HTMLElement;
}

export interface RenameDialogKit extends SessionsKit {
  // The InputFrame holding the app's title box; appended first when left out. A second call throws
  // `textBox placed twice`, so the part draws with `default`.
  textBox(parent: HTMLElement): HTMLElement;
}

export interface PickerRowKit extends SessionsKit {
  // The app's element for the end of the cursor row, or null; pass it as `KitRowOptions.trailing`.
  trailing(): HTMLElement | null;
}

export interface Layout {
  // The side bar: a header over the sections.
  sideBar?(parent: HTMLElement, kit: SideBarKit): SideBarPane;
  // One section: its label and drop hint over the box of its groups, or a plugin section's label and header part over
  // the box of its rows.
  section?(
    parent: HTMLElement,
    input: SectionInput,
    kit: SectionKit,
  ): SectionPane;
  // One project's group: its header over the box of its rows.
  group?(parent: HTMLElement, input: GroupInput, kit: GroupKit): GroupPane;
  row?(parent: HTMLElement, input: SessionRowInput, kit: RowKit): SessionsPart;
  // One chat pane's frame around its body.
  pane?(parent: HTMLElement, input: PaneInput, kit: PaneKit): PanePart;
  // The bar over a session's tabs: the tab strip between its prompts, other plugins' bar parts, then the pane
  // controls.
  tabBar?(parent: HTMLElement, kit: TabBarKit): TabBarPane;
  tab?(
    parent: HTMLElement,
    input: SessionTabInput,
    kit: SessionsKit,
  ): SessionsPart;
  // The text saying why the tab area shows no tab.
  emptyText?(
    parent: HTMLElement,
    input: EmptyTextInput,
    kit: EmptyTextKit,
  ): SessionsPart;
  // One session popup's frame around its body.
  popup?(parent: HTMLElement, input: PopupInput, kit: SessionsKit): PopupPart;
  // The bar at a session frame's bottom naming its hidden popups.
  popupBar?(
    parent: HTMLElement,
    input: PopupBarInput,
    kit: PopupBarKit,
  ): PopupBarPart;
  // One session drawer's frame: its handle and its body.
  drawer?(
    parent: HTMLElement,
    input: DrawerInput,
    kit: SessionsKit,
  ): DrawerPart;
  // The rename dialog's body: the title box, why a title was refused, then the hint.
  renameDialog?(
    parent: HTMLElement,
    input: RenameDialogInput,
    kit: RenameDialogKit,
  ): SessionsPart;
  // One row of the split picker, drawn through `kit.row(parent, { density: 'list', tag: 'li', … })`.
  pickerRow?(
    parent: HTMLElement,
    input: PickerRowInput,
    kit: PickerRowKit,
  ): SessionsPart;
  // The frame of the rename dialog: the panel, its title (`input.title`) and, when `input.hasActions`, its actions
  // row. Return the panel, appended to `parent`, with `body` and `actions` inside it; the app fills them. The app
  // keeps the scrim, showing and hiding, keys and focus. A frame whose `body` or `actions` is not inside its panel,
  // or whose `actions` is not null exactly when `hasActions` is false, draws with `default`.
  dialogFrame?(
    parent: HTMLElement,
    input: DialogFrameInput,
    kit: SessionsKit,
  ): DialogFramePart;
}

// A layout with every part defined, as `default` is.
export interface CompleteLayout extends Required<Layout> {}
