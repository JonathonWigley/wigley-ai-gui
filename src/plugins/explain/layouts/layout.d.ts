// The explain layout contract: the parts a layout in `layouts/explain/<name>/layout.js` draws an agent's explain
// blocks with. Each block draws `card` while its closing fence has not arrived, `error` when its body is at fault, and
// once it closes the part of its format: `lens`, `compare`, `walk` or `tour`. Those four draw their diagrams, images
// and sources through the kit's `diagram`, `image` and `sources`, and their text through its `text`, which draw the
// shared parts of those names, so a layout that changes `diagram` changes it in every format. Two kinds of text are
// drawn in place instead: a tab button's title, and a label inside an svg (a diagram's boxes and arrows, a walk's
// lanes, holds and messages). `sources` draws its labels through its own kit's `text`. `preview` draws the preview
// sheet the explain blocks draw under.
//
// The app keeps:
// - the parse of each block's body and its errors;
// - which lens tab, walk scenario and walk step shows, per block: a click reaches the app through the input's
//   callback (`LensInput.select`, `WalkInput.selectScenario`, `WalkInput.goTo`), and the app draws the part again;
// - the tour's git reads and their loading: the part draws what has arrived and is drawn again as the rest arrives;
// - no keys and no focus: the parts take neither.
//
// Every position in a diagram or walk input is in abstract units: a part draws them through an svg `viewBox` of
// `0 0 <width> <height>`.
import type { BaseKit } from '../../../shared/page/layout-host/kit';

// A text and its mark: a value nobody stated, one the agent guessed, or a claim not checked at its source; null for
// none.
export interface TextInput {
  text: string;
  tag: 'not stated' | 'guessed' | 'unchecked' | null;
}

export interface PointInput {
  x: number;
  y: number;
}

// A box; `x` and `y` are its top-left corner.
export interface DiagramBoxInput {
  label: TextInput;
  sub: TextInput | null;
  kind: 'new' | 'changed' | 'removed' | 'theirs' | 'same';
  x: number;
  y: number;
  width: number;
  height: number;
}

// An arrow through `points`, its head at the last one; its label centred at `labelAt`, at most `labelWidth` wide,
// both null when it has no label.
export interface DiagramArrowInput {
  label: TextInput | null;
  kind: 'new' | 'removed' | 'same';
  points: readonly PointInput[];
  labelAt: PointInput | null;
  labelWidth: number | null;
}

export interface DiagramInput {
  width: number;
  height: number;
  boxes: readonly DiagramBoxInput[];
  arrows: readonly DiagramArrowInput[];
}

// An image on disk at `path`; `url` serves it, null when the app will not serve the path or it names a video.
export interface ImageInput {
  url: string | null;
  path: string;
}

// Where a block's claims come from, and the date they held on.
export interface SourcesInput {
  sources: readonly { label: TextInput; path: string | null }[];
  asOf: string;
}

// One lens tab. `today` is the tab of how it works now: `number` null, its lists empty and `why` null. Each option's
// `number` counts from 1, the number of the form's choice. At most one of `diagram` and `image` is set. `changes` are
// the settings an approval writes; `reset` marks a value put back to its default.
export interface LensTabInput {
  title: TextInput;
  number: number | null;
  recommended: boolean;
  kind: 'today' | 'option' | 'take-theirs' | 'lift-default';
  summary: TextInput;
  gets: readonly TextInput[];
  costs: readonly TextInput[];
  why: TextInput | null;
  diagram: DiagramInput | null;
  image: ImageInput | null;
  caption: TextInput | null;
  changes: readonly {
    setting: string;
    before: string;
    after: string;
    reset: boolean;
  }[];
}

// A decision lens. `selected` is the index in `tabs` that shows; `select(index)` shows another.
export interface LensInput {
  eyebrow: TextInput;
  title: TextInput;
  problem: TextInput;
  why: TextInput;
  owners: readonly { who: TextInput; owns: TextInput }[];
  constraints: readonly { text: TextInput; source: TextInput }[];
  defaults: readonly { text: TextInput; source: TextInput }[];
  tabs: readonly LensTabInput[];
  selected: number;
  select(index: number): void;
  sources: SourcesInput;
}

// A proposal compare. Each stage's `cells` are in `proposals` order.
export interface CompareInput {
  eyebrow: TextInput;
  title: TextInput;
  summary: TextInput;
  proposals: readonly {
    who: TextInput;
    label: TextInput;
    source: TextInput;
    diagram: DiagramInput | null;
  }[];
  stages: readonly {
    name: TextInput;
    cells: readonly TextInput[];
    verdict: 'agree' | 'clash' | 'only-one';
    note: TextInput | null;
  }[];
  sources: SourcesInput;
}

// One step's message: an arrow through `points` (a loop when `isSelf`), its text at most `labelWidth` wide at
// `labelAt` (centred there for `middle`, starting there for `start`), and where it sits from the step that shows.
export interface WalkStepInput {
  message: TextInput;
  note: TextInput;
  y: number;
  isSelf: boolean;
  points: readonly PointInput[];
  labelAt: PointInput;
  labelAnchor: 'middle' | 'start';
  labelWidth: number;
  place: 'past' | 'current' | 'future';
}

// A hold's bar on its lane at `x`, `width` wide, set in by `depth`, from `y1` to `y2`; its label starts at `labelX`,
// clear of every bar open on its lane at `y1`, and takes at most `labelWidth`. Only the holds open by the step that
// shows.
export interface WalkHoldInput {
  label: TextInput;
  x: number;
  width: number;
  depth: number;
  y1: number;
  y2: number;
  labelX: number;
  labelWidth: number;
}

// A mechanism walkthrough on its scenario `scenario` (an index in `scenarios`) at its step `step` (from 0, of
// `stepCount`). Each lane's label sits in the top `headerHeight`, its line at `x`.
export interface WalkInput {
  eyebrow: TextInput;
  title: TextInput;
  summary: TextInput;
  scenarios: readonly TextInput[];
  scenario: number;
  selectScenario(index: number): void;
  width: number;
  height: number;
  headerHeight: number;
  lanes: readonly { label: TextInput; x: number }[];
  steps: readonly WalkStepInput[];
  holds: readonly WalkHoldInput[];
  step: number;
  stepCount: number;
  goTo(step: number): void;
  sources: SourcesInput;
}

// One stop of a change tour: `lines` reads `<start>-<end>`. `code` is the stop's lines from `start`, `loading` while
// git reads them, or null when they cannot show.
export interface TourStopInput {
  path: string;
  lines: string;
  title: TextInput;
  note: TextInput;
  kind: 'new' | 'changed' | 'removed';
  code: { start: number; lines: readonly string[] } | 'loading' | null;
}

// A change tour, stamped with its 7-character `commit`, `branch` and time `at`. `status` is `loading` while git reads
// it; `size` is set once read and the tour's code is reachable; `commitsPast` is set when `behind`, and `reason` when
// `unreachable`.
export interface TourInput {
  title: TextInput;
  why: TextInput;
  what: TextInput;
  commit: string;
  branch: string;
  at: string;
  status: 'loading' | 'current' | 'behind' | 'no-branch' | 'unreachable';
  size: { files: number; added: number; removed: number } | null;
  commitsPast: number | null;
  reason: string | null;
  stops: readonly TourStopInput[];
}

// The block whose closing fence has not arrived, by its fence language (`explain-lens`).
export interface CardInput {
  language: string;
}

// A block whose body is at fault: its source as written, and each field at fault, `path` naming it (`''` for the
// body itself).
export interface ErrorInput {
  language: string;
  source: string;
  errors: readonly { path: string; message: string }[];
}

// The preview's markdown, whose explain blocks draw in it.
export interface PreviewInput {
  markdown: string;
}

// The kit `sources` gets: the base kit, plus the `text` part drawn with the layouts in force.
export interface TextKit extends BaseKit {
  // Draws the `text` part; `className` is added to the element it returns.
  text(parent: HTMLElement, text: TextInput, className?: string): HTMLElement;
}

// The kit the four format parts get: the base kit, plus the shared parts drawn with the layouts in force.
export interface ExplainKit extends TextKit {
  // Draws the `diagram` part.
  diagram(parent: HTMLElement, input: DiagramInput): HTMLElement;
  // Draws the `image` part.
  image(parent: HTMLElement, input: ImageInput): HTMLElement;
  // Draws the `sources` part.
  sources(parent: HTMLElement, input: SourcesInput): HTMLElement;
}

// Each part, the shared ones included, comes from the first layout that defines it among the `explain.layout`
// setting and `default`; a part that throws, returns no element appended to `parent`, or appends other nodes beside
// it is drawn by `default` instead. Every part appends one element to `parent` and returns it.
export interface Layout {
  card?(parent: HTMLElement, input: CardInput, kit: BaseKit): HTMLElement;
  error?(parent: HTMLElement, input: ErrorInput, kit: BaseKit): HTMLElement;
  lens?(parent: HTMLElement, input: LensInput, kit: ExplainKit): HTMLElement;
  compare?(
    parent: HTMLElement,
    input: CompareInput,
    kit: ExplainKit,
  ): HTMLElement;
  walk?(parent: HTMLElement, input: WalkInput, kit: ExplainKit): HTMLElement;
  tour?(parent: HTMLElement, input: TourInput, kit: ExplainKit): HTMLElement;
  preview?(parent: HTMLElement, input: PreviewInput, kit: BaseKit): HTMLElement;
  text?(parent: HTMLElement, input: TextInput, kit: BaseKit): HTMLElement;
  diagram?(parent: HTMLElement, input: DiagramInput, kit: BaseKit): HTMLElement;
  image?(parent: HTMLElement, input: ImageInput, kit: BaseKit): HTMLElement;
  sources?(parent: HTMLElement, input: SourcesInput, kit: TextKit): HTMLElement;
}
// Every member of Layout, required: the built-in `default` defines them all.
export interface CompleteLayout extends Required<Layout> {}
