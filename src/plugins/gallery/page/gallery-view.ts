import './gallery.css';
import type { Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import type { ResizeTarget } from '../../../contracts/panes';
import type { OsName } from '../../../contracts/platform';
import type { ShownLayouts } from '../../../contracts/plugin';
import type { UiState } from '../../../contracts/ui-state';
import { capitalised } from '../../../shared/capitalised';
import { appended, element } from '../../../shared/page/dom';
import {
  createBaseKit,
  ownerBaseKitDeps,
} from '../../../shared/page/layout-host/base-kit';
import type { BaseKit } from '../../../shared/page/layout-host/kit';
import { type ButtonVariant, textButton } from '../../../shared/page/ui/button';
import { card, createCollapsibleCard } from '../../../shared/page/ui/card';
import { chip } from '../../../shared/page/ui/chip';
import {
  createDialog,
  type DrawDialogFrame,
} from '../../../shared/page/ui/dialog';
import {
  createDragReorder,
  type DragReorder,
} from '../../../shared/page/ui/drag-reorder';
import { emptyState } from '../../../shared/page/ui/empty-state';
import {
  type FindingChallenge,
  findingCard,
} from '../../../shared/page/ui/finding-card';
import { floatingPanel } from '../../../shared/page/ui/floating-panel';
import { createHScroller } from '../../../shared/page/ui/h-scroller';
import { icon } from '../../../shared/page/ui/icon';
import { iconButton } from '../../../shared/page/ui/icon-button';
import { inputFrame } from '../../../shared/page/ui/input-frame';
import { kbd } from '../../../shared/page/ui/kbd';
import {
  type AnchorNamer,
  boxHint,
  keyChevron,
  keyEdge,
  keyStack,
} from '../../../shared/page/ui/key-anchors';
import { keyPrompt } from '../../../shared/page/ui/key-prompt';
import { type MeterTone, meter } from '../../../shared/page/ui/meter';
import { keepFocusOnPress, row } from '../../../shared/page/ui/row';
import { sectionHeader } from '../../../shared/page/ui/section-header';
import { sheet } from '../../../shared/page/ui/sheet';
import { sparkline } from '../../../shared/page/ui/sparkline';
import { createSplit, type Split } from '../../../shared/page/ui/split';
import { type DotStatus, statusDot } from '../../../shared/page/ui/status-dot';
import { createStepLine } from '../../../shared/page/ui/step-line';
import { tab, tabStrip } from '../../../shared/page/ui/tabs';
import { tag, type TagTone } from '../../../shared/page/ui/tag';
import { setToggleMark, toggleMark } from '../../../shared/page/ui/toggle-mark';
import {
  createToolRow,
  type ToolRowCall,
} from '../../../shared/page/ui/tool-row';
import { waveform } from '../../../shared/page/ui/waveform';
import type { GalleryHeadInput, Layout } from '../layouts/layout';
import { galleryManifest } from '../manifest';
import {
  createGalleryParts,
  type GalleryPartsDeps,
  type SampleCell,
} from './layout/gallery-parts';
import { callEach } from '../../../shared/call-each';

// What the view reads: the sample primitives' platform, the split sample's
// saved width and the timers its resize prompt lingers on, and what the
// gallery's layout parts read.
export interface GalleryViewDeps extends GalleryPartsDeps {
  uiState: UiState;
  timers: Timers;
}

// What the split sample builds its split with.
interface SplitSampleDeps {
  uiState: UiState;
  anchor: AnchorNamer<never>;
  timers: Timers;
}

// The split the split sample made last; null until the first draw.
interface KeptSplit {
  split: Split | null;
}

// The HScroller samples' scrollers and state observers the last draw made.
interface KeptHScrollers {
  disposables: Disposable[];
}

// The drag the DragReorder sample made last; null until the first draw.
interface KeptDragReorder {
  reorder: DragReorder | null;
}

// `element` is the mode's root: the transparency status line (the layout's
// `head`), a one-tab strip and `sheet`, the scrolling sheet holding a section
// per primitive with each of its states. `showTransparency` draws the head
// again with the override in force, null for none. `setLayouts` draws the head
// and every section again in the new layouts, with fresh samples, at the same
// scroll position. `resizeTarget` is the split sample the last draw made,
// which the resize keys move while the mode shows; each `setLayouts` makes a
// new one, so the caller reads it again after. `dispose` disposes the head's,
// each section's and the Dialog sample frame's last draws, the HScroller
// samples' scrollers and observers, the question card samples' markdown, and
// the split and drag samples the last draw made; a second `dispose` does
// nothing.
export interface GalleryView {
  element: HTMLElement;
  sheet: HTMLElement;
  showTransparency(overridden: Transparency): void;
  setLayouts(shown: ShownLayouts<Layout>): void;
  resizeTarget(): ResizeTarget;
  dispose(): void;
}

// The transparency override in force, null when the setting decides.
type Transparency = GalleryHeadInput['transparency'];

// A primitive's block: its name, and either rows of state cells or one
// framed sample, built fresh on each draw.
type SectionSpec =
  | { kind: 'section'; name: string; cells(): SampleCell[][] }
  | { kind: 'framed'; name: string; isDialog: boolean; sample(): HTMLElement };

// A live sample takes clicks and does nothing with them.
const ignore = () => {};

// The view, its head drawn with `transparency`, the override in force at the
// start.
export function createGalleryView(
  deps: GalleryViewDeps,
  transparency: Transparency,
): GalleryView {
  const parts = createGalleryParts(deps);
  const root = element('div', 'gallery');
  // The head's slot draws no box, so the head lays out as the root's child.
  const headSlot = element('div');
  headSlot.style.display = 'contents';

  const strip = tabStrip([tab('Gallery', ignore)]);
  strip.firstElementChild?.classList.add('is-active');

  const gallerySheet = sheet();
  const sections = element('div', 'gallery-sections');
  gallerySheet.append(sections);
  root.append(headSlot, strip, gallerySheet);

  const kept: KeptSplit = { split: null };
  const keptHScrollers: KeptHScrollers = { disposables: [] };
  const keptDragReorder: KeptDragReorder = { reorder: null };
  // Draws the samples that need the kit's markdown; its mount lives as long
  // as the view.
  const sampleRecords: Disposable[] = [];
  const sampleKit = createBaseKit(
    ownerBaseKitDeps(galleryManifest, deps, 'gallery', {
      recordAnchor: (record) => sampleRecords.push(record),
    }),
  );
  const specs = sectionSpecs(
    deps.platform,
    sampleKit,
    (frameParent, input) => parts.dialogFrame(frameParent, input).built,
    {
      uiState: deps.uiState,
      anchor: deps.keys.anchor,
      timers: deps.timers,
    },
    kept,
    { log: deps.log, kept: keptHScrollers },
    keptDragReorder,
  );
  let headInput: GalleryHeadInput = { transparency };

  const drawHead = () => parts.drawHead(headSlot, headInput);
  const drawSections = () => {
    for (const spec of specs) {
      if (spec.kind === 'section') {
        parts.drawSection(sections, spec.name, spec.cells());
      } else {
        parts.drawFramedSection(
          sections,
          { name: spec.name, isDialog: spec.isDialog },
          spec.sample(),
        );
      }
    }
  };
  drawHead();
  drawSections();

  return {
    element: root,
    sheet: gallerySheet,
    showTransparency(overridden) {
      headInput = { transparency: overridden };
      drawHead();
    },
    setLayouts(next) {
      parts.setLayouts(next);
      const scrollTop = gallerySheet.scrollTop;
      drawHead();
      drawSections();
      gallerySheet.scrollTop = scrollTop;
    },
    resizeTarget() {
      // The view draws its sections as it is made, so a split is kept.
      if (kept.split === null) {
        throw new Error('the gallery drew no split sample');
      }
      return kept.split;
    },
    dispose() {
      const split = kept.split;
      const reorder = keptDragReorder.reorder;
      kept.split = null;
      keptDragReorder.reorder = null;
      callEach<() => void>(
        [
          () => disposeHScrollers(keptHScrollers),
          ...sampleRecords.splice(0).map((record) => () => record.dispose()),
          () => split?.dispose(),
          () => reorder?.dispose(),
          () => parts.dispose(),
        ],
        (step) => step(),
      );
    },
  };
}

// Every primitive's block, in the order the sheet shows them. `kit` draws the
// question card and Memory Review card samples, which need its markdown.
// `kept` holds the split the split sample made last; `hScrollers` what the
// HScroller samples log through and the scrollers they made last;
// `keptDragReorder` the drag the DragReorder sample made last.
function sectionSpecs(
  platform: OsName,
  kit: BaseKit,
  drawFrame: DrawDialogFrame,
  splitDeps: SplitSampleDeps,
  kept: KeptSplit,
  hScrollers: { log: PluginLog; kept: KeptHScrollers },
  keptDragReorder: KeptDragReorder,
): SectionSpec[] {
  return [
    section('Materials', materialsCells),
    section('Kbd', () => kbdCells(platform)),
    section('KeyPrompt', () => keyPromptCells(platform)),
    section('Key anchors', () => keyAnchorsCells(platform)),
    section('Button', () => buttonCells(platform)),
    section('IconButton', iconButtonCells),
    section('Chip', chipCells),
    section('Tag', tagCells),
    section('ToggleMark', toggleMarkCells),
    section('StatusDot', statusDotCells),
    section('Meter', meterCells),
    section('Sparkline', sparklineCells),
    section('Waveform', waveformCells),
    section('InputFrame', inputFrameCells),
    section('Row, list', listRowCells),
    section('Row, tree', treeRowCells),
    section('Tabs', tabsCells),
    framed('Split', () => splitSample(splitDeps, kept)),
    section('HScroller', () => hScrollerCells(hScrollers.log, hScrollers.kept)),
    section('Card', cardCells),
    section('Collapsible card', collapsibleCells),
    section('Step line and tool row', stepLineCells),
    framed('Findings card', findingCardSample),
    framed('Question card', () => questionCardSample(kit)),
    framed('Memory Review card', () => memoryReviewCardSample(kit)),
    framed('FloatingPanel', () => floatingPanelSample(platform)),
    framed('Dialog', () => dialogSample(drawFrame), true),
    section('EmptyState', () => emptyStateCells(platform)),
    section('SectionHeader', () => sectionHeaderCells(platform)),
    section('DragReorder', () => dragReorderCells(keptDragReorder)),
  ];
}

// A primitive's block of state cells.
function section(name: string, cells: () => SampleCell[][]): SectionSpec {
  return { kind: 'section', name, cells };
}

// A block spanning the whole grid row, its name over one framed sample.
function framed(
  name: string,
  sample: () => HTMLElement,
  isDialog = false,
): SectionSpec {
  return { kind: 'framed', name, isDialog, sample };
}

// One state: the sample over its caption. A wide cell gives a sample that
// fills its width, such as a row or a card, a fixed width.
function cell(
  sample: HTMLElement,
  caption: string,
  isWide = false,
): SampleCell {
  return { sample, caption, isWide };
}

function withClass<T extends HTMLElement>(node: T, ...classNames: string[]): T {
  node.classList.add(...classNames);
  return node;
}

function disabled<T extends HTMLButtonElement>(node: T): T {
  node.disabled = true;
  return node;
}

function materialsCells(): SampleCell[][] {
  const sample = (className: string, text: string) =>
    element('div', `gallery-material ${className}`, text);
  return [
    [
      cell(sample('material-chrome', 'Chrome'), 'Chrome', true),
      cell(
        sample('material-chrome material-chrome--dense', 'Chrome, dense'),
        'Chrome, dense',
        true,
      ),
      cell(sample('material-floating', 'Floating'), 'Floating', true),
    ],
  ];
}

function kbdCells(platform: OsName): SampleCell[][] {
  const hints = ['Space z g', '<A-o>', '<D-Enter>', 'j / k', '1–9'];
  return [hints.map((keys) => cell(kbd(keys, platform), keys))];
}

// `sample` between two words, so its kept or dropped space shows.
function between(sample: HTMLElement): HTMLElement {
  const node = element('span', 'gallery-hint-line');
  node.append('before', sample, 'after');
  return node;
}

function keyPromptCells(platform: OsName): SampleCell[][] {
  return [
    [
      cell(keyPrompt('<A-o>', platform), 'Keys'),
      cell(keyPrompt('s', platform, 'star'), 'Keys and label'),
      cell(
        between(withClass(keyPrompt('s', platform, 'star'), 'is-hint-hidden')),
        'Hidden, keeps its space',
      ),
    ],
  ];
}

// The parts views build around anchors. Each sample anchor is a span holding
// a KeyPrompt, as the core draws it; an unbound one is empty.
function keyAnchorsCells(platform: OsName): SampleCell[][] {
  const shown = (keys: string, label?: string) => {
    const node = element('span', 'ui-key-anchor');
    node.append(keyPrompt(keys, platform, label));
    return node;
  };
  const hidden = (keys: string, label?: string) =>
    withClass(shown(keys, label), 'is-hint-hidden');
  const unbound = () => element('span', 'ui-key-anchor');
  const sessionPair = () =>
    keyEdge('', [
      shown('<A-S-i>'),
      keyChevron('▲'),
      keyChevron('▼'),
      shown('<A-S-o>'),
    ]);
  const onFrame = (hint: HTMLElement) => {
    const node = inputFrame();
    node.classList.add('gallery-box-hint-frame');
    node.append(element('span', 'gallery-placeholder', 'Type a note'), hint);
    return node;
  };
  return [
    [
      cell(keyEdge('', [keyChevron('‹ tree'), shown('<A-h>')]), 'Chevron'),
      cell(
        between(keyEdge('', [keyChevron('‹ tree'), hidden('<A-h>')])),
        'Chevron, anchor hidden',
      ),
      cell(between(keyEdge('', [keyChevron('›'), unbound()])), 'Unbound'),
    ],
    [
      cell(sessionPair(), 'Edge prompt'),
      cell(
        between(withClass(sessionPair(), 'is-no-target')),
        'Edge, no target, keeps its space',
      ),
    ],
    [
      cell(
        onFrame(boxHint('', [shown('<S-Tab>'), shown('<Tab>')])),
        'Box hint',
        true,
      ),
      cell(
        onFrame(boxHint('', [hidden('<S-Tab>'), hidden('<Tab>')])),
        'Box hint, hidden, paints nothing',
        true,
      ),
    ],
    [
      cell(
        between(
          keyStack('', [hidden('<D-Enter>'), shown('<D-Enter>', 'send')]),
        ),
        'Stack, one scope in force',
      ),
      cell(
        between(
          keyStack('', [hidden('<D-Enter>'), hidden('<D-Enter>', 'send')]),
        ),
        'Stack, hidden, keeps its space',
      ),
      cell(between(keyStack('', [unbound(), unbound()])), 'Unbound, no space'),
    ],
  ];
}

function buttonCells(platform: OsName): SampleCell[][] {
  const variantRow = (
    variant: ButtonVariant,
    name: string,
    label: string,
    hasSelected: boolean,
  ): SampleCell[] => {
    const make = () =>
      textButton(label, ignore, {
        variant,
        hint: variant === 'primary' ? kbd('<D-Enter>', platform) : null,
      });
    return [
      cell(make(), `${name}, live`),
      cell(withClass(make(), 'is-hover'), `${name}, hover`),
      cell(withClass(make(), 'is-pressed'), `${name}, pressed`),
      ...(hasSelected
        ? [cell(withClass(make(), 'is-selected'), `${name}, selected`)]
        : []),
      cell(disabled(make()), `${name}, disabled`),
    ];
  };
  return [
    variantRow('primary', 'Primary', 'Submit', false),
    variantRow('secondary', 'Secondary', 'Cancel form', true),
    variantRow('ghost', 'Ghost', 'Close', true),
    variantRow('danger', 'Danger', 'Cancel the form', false),
  ];
}

function iconButtonCells(): SampleCell[][] {
  const states = (make: () => HTMLButtonElement, name: string) => [
    cell(make(), `${name}, live`),
    cell(withClass(make(), 'is-hover'), `${name}, hover`),
    cell(withClass(make(), 'is-pressed'), `${name}, pressed`),
    cell(withClass(make(), 'is-active'), `${name}, active`),
    cell(disabled(make()), `${name}, disabled`),
  ];
  return [
    states(() => iconButton('send', 'Send', ignore), 'Send'),
    states(() => iconButton('close', 'Close', ignore, 'sm'), 'Close, small'),
  ];
}

function chipCells(): SampleCell[][] {
  const make = () => chip('Mode', 'default', ignore) as HTMLButtonElement;
  return [
    [
      cell(make(), 'Live'),
      cell(withClass(make(), 'is-hover'), 'Hover'),
      cell(withClass(make(), 'is-active'), 'Active'),
      cell(disabled(make()), 'Disabled'),
      cell(chip('Effort', 'high', null), 'Static'),
    ],
  ];
}

function tagCells(): SampleCell[][] {
  const tags: [string, TagTone][] = [
    ['Nit', 'neutral'],
    ['Recommended', 'accent'],
    ['Lead', 'accent-outline'],
    ['On demand', 'info'],
    ['Running', 'running'],
    ['Applied', 'success'],
    ['Minor', 'warning'],
    ['Needs you', 'attention'],
    ['Critical', 'error'],
  ];
  return [tags.map(([text, tone]) => cell(tag(text, tone), capitalised(tone)))];
}

function toggleMarkCells(): SampleCell[][] {
  const make = (isOn: boolean) =>
    toggleMark({ isOn, label: 'Include the item', onToggle: ignore });
  let isLiveOn = false;
  const live = toggleMark({
    isOn: isLiveOn,
    label: 'Include the item',
    onToggle: () => {
      isLiveOn = !isLiveOn;
      setToggleMark(live, isLiveOn);
    },
  });
  return [
    [
      cell(make(false), 'Off'),
      cell(make(true), 'On'),
      cell(withClass(make(false), 'is-hover'), 'Off, hover'),
      cell(withClass(make(true), 'is-hover'), 'On, hover'),
      cell(withClass(make(false), 'is-pressed'), 'Off, pressed'),
      cell(disabled(make(false)), 'Off, disabled'),
      cell(disabled(make(true)), 'On, disabled'),
      cell(live, 'Live'),
    ],
    [
      cell(
        row({
          density: 'list',
          label: 'Write the store',
          leading: make(true),
        }),
        'Beside a row label',
        true,
      ),
    ],
  ];
}

function statusDotCells(): SampleCell[][] {
  const statuses: DotStatus[] = [
    'idle',
    'running',
    'success',
    'warning',
    'attention',
    'error',
  ];
  return [
    statuses.map((status) => cell(statusDot(status), capitalised(status))),
  ];
}

function meterCells(): SampleCell[][] {
  const samples: { percent: number; tone: MeterTone }[] = [
    { percent: 30, tone: 'normal' },
    { percent: 75, tone: 'warning' },
    { percent: 95, tone: 'critical' },
  ];
  return [
    samples.map(({ percent, tone }) =>
      cell(meter(percent, tone), `${capitalised(tone)}, ${percent}%`),
    ),
  ];
}

// Wide cells: the line fills its parent, and only a wide cell gives it a width.
function sparklineCells(): SampleCell[][] {
  const samples: { caption: string; values: number[]; tone: MeterTone }[] = [
    {
      caption: 'Normal',
      values: [12, 18, 15, 30, 26, 22, 35, 28, 31, 24],
      tone: 'normal',
    },
    {
      caption: 'Warning',
      values: [55, 62, 70, 68, 74, 80, 77, 72, 75, 78],
      tone: 'warning',
    },
    {
      caption: 'Critical',
      values: [70, 82, 88, 91, 95, 93, 97, 92, 96, 94],
      tone: 'critical',
    },
    { caption: 'Empty', values: [], tone: 'normal' },
  ];
  return [
    samples.map(({ caption, values, tone }) =>
      cell(sparkline(values, tone), caption, true),
    ),
  ];
}

// Not wide: the waveform has a fixed size.
function waveformCells(): SampleCell[][] {
  const peaks = Array.from(
    { length: 32 },
    (_, index) => 0.1 + 0.9 * Math.abs(Math.sin(index / 4)),
  );
  return [
    [
      cell(waveform(peaks), 'Peaks'),
      cell(waveform(Array.from({ length: 32 }, () => 0)), 'Silence'),
      cell(waveform(null), 'Loading'),
    ],
  ];
}

// The frame holds no editor, so no box takes the gallery's keys.
function inputFrameCells(): SampleCell[][] {
  const make = () => {
    const node = inputFrame();
    node.append(element('span', 'gallery-placeholder', 'Type a message'));
    return node;
  };
  return [
    [
      cell(make(), 'Default', true),
      cell(withClass(make(), 'is-hover'), 'Hover', true),
      cell(withClass(make(), 'is-cursor'), 'Focus', true),
    ],
  ];
}

function listRowCells(): SampleCell[][] {
  const make = () =>
    row({
      density: 'list',
      label: 'selftest',
      detail: 'Needs you',
      leading: statusDot('attention'),
      trailing: tag('claude'),
      onClick: ignore,
    });
  return [
    [
      cell(make(), 'Live', true),
      cell(withClass(make(), 'is-hover'), 'Hover', true),
      cell(withClass(make(), 'is-selected'), 'Selected', true),
      cell(withClass(make(), 'is-cursor'), 'Cursor', true),
      cell(
        withClass(make(), 'is-selected', 'is-cursor'),
        'Selected and cursor',
        true,
      ),
      cell(withClass(make(), 'is-disabled'), 'Disabled', true),
    ],
  ];
}

function treeRowCells(): SampleCell[][] {
  const tree = element('div', 'gallery-stack');
  const labels = ['Instructions', 'CLAUDE.md', 'style.md'];
  labels.forEach((label, depth) => {
    const node = row({
      density: 'tree',
      label,
      leading: icon('chevron-right'),
      depth,
    });
    node.classList.toggle('is-selected', depth === 1);
    tree.append(node);
  });
  return [[cell(tree, 'Depths 0 to 2, depth 1 selected', true)]];
}

// A click on a tab moves `is-active` to it and shows its name on the sheet.
function tabsCells(): SampleCell[][] {
  const content = element('p', 'gallery-tab-content', 'Form');
  const tabs: HTMLButtonElement[] = [];
  for (const label of ['Form', 'Chat', 'Docs']) {
    const node = tab(label, () => {
      for (const other of tabs) {
        other.classList.toggle('is-active', other === node);
      }
      content.textContent = label;
    });
    tabs.push(node);
  }
  tabs[0].classList.add('is-active');
  tabs[1].classList.add('is-hover');
  const tabSheet = sheet();
  tabSheet.append(content);
  const sample = element('div', 'gallery-tabs');
  sample.append(tabStrip(tabs), tabSheet);
  return [
    [cell(sample, 'Form active, Chat hover; a click moves active', true)],
  ];
}

// A fresh split sample; it disposes the split `kept` holds, and keeps its own
// there.
function splitSample(deps: SplitSampleDeps, kept: KeptSplit): HTMLElement {
  kept.split?.dispose();
  const split = createSplit({
    ...deps,
    stateKey: 'split',
    initial: 240,
    min: 160,
    endMin: 160,
  });
  kept.split = split;
  for (const label of ['First session', 'Second session', 'Third session']) {
    split.start.append(row({ density: 'list', label }));
  }
  split.end.append(
    element(
      'p',
      'gallery-split-text',
      'Drag the line to resize; the width is kept.',
    ),
  );
  return split.element;
}

function disposeHScrollers(kept: KeptHScrollers) {
  for (const disposable of kept.disposables) {
    disposable.dispose();
  }
  kept.disposables = [];
}

// Fresh HScroller samples of Tags; they dispose what `kept` holds and keep
// their own scrollers and observers there. Each sample, once it has a width,
// refreshes and logs its chevron state:
// `[gallery] hscroller <caption>: overflow <bool> back <bool> forward <bool>`.
function hScrollerCells(log: PluginLog, kept: KeptHScrollers): SampleCell[][] {
  disposeHScrollers(kept);
  // `revealed` is the 1-based item revealed before the sample has a layout.
  const sample = (caption: string, count: number, revealed?: number) => {
    const scroller = createHScroller();
    for (let item = 1; item <= count; item++) {
      scroller.track.append(tag(`Item ${item}`));
    }
    if (revealed !== undefined) {
      scroller.reveal(scroller.track.children[revealed - 1] as HTMLElement);
    }
    const observer = new ResizeObserver(([observed]) => {
      if (observed.contentRect.width === 0) {
        return;
      }
      observer.disconnect();
      scroller.refresh();
      log(`hscroller ${caption}: ${hScrollerState(scroller.element)}`);
    });
    observer.observe(scroller.element);
    kept.disposables.push(scroller, { dispose: () => observer.disconnect() });
    return cell(scroller.element, caption, true);
  };
  return [
    [
      sample('No overflow', 2),
      sample('At start', 12),
      sample('In the middle', 12, 6),
      sample('At end', 12, 12),
    ],
  ];
}

// `overflow <bool> back <bool> forward <bool>`, back and forward true while
// that chevron shows.
function hScrollerState(root: HTMLElement): string {
  const [back, forward] = Array.from(
    root.querySelectorAll('.ui-h-scroller-chevron'),
    (chevron) => !chevron.classList.contains('is-no-target'),
  );
  return `overflow ${root.dataset.overflow} back ${back} forward ${forward}`;
}

function cardCells(): SampleCell[][] {
  const attention = card('attention');
  const actions = element('div', 'gallery-actions');
  actions.append(
    textButton('Allow once', ignore, { variant: 'primary' }),
    textButton('Deny', ignore),
  );
  attention.append(element('p', 'gallery-card-text', 'Run npm test?'), actions);
  const withText = (node: HTMLElement, text: string) => {
    node.append(element('p', 'gallery-card-text', text));
    return node;
  };
  return [
    [
      cell(withText(card(), 'A card on the sheet.'), 'Default', true),
      cell(
        withText(withClass(card(), 'is-cursor'), 'A card on the sheet.'),
        'Cursor',
        true,
      ),
      cell(attention, 'Attention', true),
      cell(withText(card('error'), 'The agent stopped.'), 'Error', true),
    ],
  ];
}

function collapsibleCells(): SampleCell[][] {
  const body = () => element('p', 'gallery-card-text', 'Tests passed');
  return [
    [
      cell(
        createCollapsibleCard({
          summary: 'Bash  npm test',
          mono: true,
          leading: statusDot('running'),
          body,
        }).element,
        'Closed, mono',
        true,
      ),
      cell(
        createCollapsibleCard({
          summary: 'Bash  npm test',
          mono: true,
          leading: statusDot('success'),
          open: true,
          body,
        }).element,
        'Open',
        true,
      ),
      cell(
        createCollapsibleCard({ summary: 'Thinking', body }).element,
        'Closed',
        true,
      ),
    ],
    [
      cell(
        createCollapsibleCard({
          summary: 'Bash  npm test',
          mono: true,
          plain: true,
          leading: statusDot('success'),
          body,
        }).element,
        'Plain, closed',
        true,
      ),
      cell(
        createCollapsibleCard({
          summary: 'Bash  npm test',
          mono: true,
          plain: true,
          leading: statusDot('success'),
          open: true,
          body,
        }).element,
        'Plain, open',
        true,
      ),
    ],
  ];
}

// The findings card's three performance kinds, then a small slim card with a
// caution and a failed proof row and one not checked yet, each in its own
// frame.
function findingCardSample(): HTMLElement {
  const cards = element('div', 'gallery-finding-cards');
  const frame = (unframedCard: HTMLElement) => {
    const node = element('div', 'gallery-finding-card');
    node.append(unframedCard);
    return node;
  };
  cards.append(
    frame(trialFindingCard()),
    frame(untestedFindingCard()),
    frame(pairwiseFindingCard()),
    frame(
      smallFindingCard([
        { challenge: 'General', ok: true, note: 'Every push a session makes.' },
        {
          challenge: 'One home',
          ok: false,
          caution: true,
          note: 'The release checklist says it too; the two lines agree, so the edit still passes.',
        },
        {
          challenge: 'No clash',
          ok: false,
          note: 'The release checklist still pushes without asking; this card names the clash.',
        },
      ]),
    ),
    frame(smallFindingCard(null)),
  );
  return cards;
}

// A small slim card: one exact edit shown whole, then Proof's failed rows, or
// its not-checked line when `challenges` is null.
function smallFindingCard(
  challenges: readonly FindingChallenge[] | null,
): HTMLElement {
  return findingCard({
    shape: 'slim',
    headline: 'Ask the user before a push.',
    size: 'small',
    challenges,
    changes: {
      today: ['rules/git.md § Push: push when the work is done'],
      after: [
        {
          text: 'rules/git.md § Push: push only when the user asks',
          isNew: false,
        },
      ],
      build: null,
    },
    why: {
      problem: 'A session pushed finished work the user had not asked to push.',
      seen: '1 session',
    },
    performance: {
      kind: 'untested',
      stale: false,
      line: 'untested',
      wouldShow: null,
    },
    confidence: null,
    risk: null,
    sources: {
      decision: null,
      edits: [
        {
          path: 'rules/git.md',
          section: 'Push',
          old: 'Commit each piece of work when it is finished.\nPush when the work is done.\n',
          new: 'Commit each piece of work when it is finished.\nPush only when the user asks.\nFinished commits wait unpushed until then.\n',
        },
      ],
      draftText: null,
      occurrences: [
        { date: '2026-12-01', note: 'pushed unasked', isNew: true },
      ],
      notChecked: [],
      disprove: null,
      counts: [],
    },
  });
}

// Two models, a stale result and every Sources part.
function trialFindingCard(): HTMLElement {
  return findingCard({
    shape: 'whole',
    headline:
      'Ask the user before handing work to a peer, so a question the user owns never waits in another session.',
    size: 'small',
    challenges: null,
    changes: {
      build: null,
      today: [
        'rules: hand work to a peer when one is free',
        'forms: one question per item',
      ],
      after: [
        { text: 'rules: hand work to a peer when one is free', isNew: false },
        { text: 'forms: one question per item', isNew: false },
        {
          text: 'rules: ask the user first when the answer is theirs',
          isNew: true,
        },
      ],
    },
    why: {
      problem:
        'A session handed a question only the user could answer to a peer, which waited on it.',
      seen: '2 sessions, 1 (new)',
    },
    performance: {
      kind: 'trial',
      stale: true,
      rows: [
        {
          case: 'Needs an answer from the user',
          model: 'sonnet',
          role: 'improve',
          before: [1, 8],
          after: [8, 8],
        },
        {
          case: 'Hands work to a peer',
          model: 'sonnet',
          role: 'hold',
          before: [8, 8],
          after: [8, 8],
        },
        {
          case: 'Needs an answer from the user',
          model: 'opus',
          role: 'improve',
          before: [3, 4],
          after: null,
        },
        {
          case: 'Asks a peer first',
          model: 'opus',
          role: 'improve',
          before: [6, 8],
          after: [4, 8],
        },
      ],
    },
    confidence: {
      level: 'medium',
      why: 'Sonnet improves on every run; the opus arm is short and one case drops.',
    },
    risk: 'One added line; revert it to restore the old hand-off.',
    sources: {
      decision: 'Approved 2026-11-25 in the program review.',
      edits: [
        {
          path: 'rules/hand-off.md',
          section: 'Peers',
          old: 'Hand work to a peer when one is free.\nAsk the peer before the user.\n',
          new: 'Hand work to a peer when one is free.\nAsk the user first when the answer is theirs.\nAsk the peer before the user otherwise.\n',
        },
      ],
      draftText:
        'Watch the next three hand-offs for a question left with a peer.',
      occurrences: [
        {
          date: '2026-11-20',
          note: 'a question waited in a peer session',
          isNew: false,
        },
        { date: '2026-11-24', note: 'the same hand-off again', isNew: true },
      ],
      notChecked: ['a session with no peer running'],
      disprove: 'No session asked the user first after the change.',
      counts: ['14 sessions read', '2 matched'],
    },
  });
}

// A large slim card: a build beside two places, Why, every proof row, then
// the exact edits folded.
function untestedFindingCard(): HTMLElement {
  return findingCard({
    shape: 'slim',
    headline: 'Name the clone in every pool notice.',
    size: 'large',
    challenges: [
      { challenge: 'General', ok: true, note: 'Every notice the pool writes.' },
      {
        challenge: 'One home',
        ok: true,
        note: 'Distinct lines: one says what the notice holds, one what the session does with it.',
      },
      {
        challenge: 'No clash',
        ok: false,
        note: 'The pool README still says a notice names only the holder; this card names the clash.',
      },
    ],
    changes: {
      today: ['pool notice: names the holder'],
      after: [
        { text: 'pool notice: names the holder and the clone', isNew: false },
      ],
      build: 'The pool tool names the clone in each notice it writes.',
    },
    why: {
      problem:
        'A notice left the clone out, so the session wrote to the wrong one.',
      seen: '1 session',
    },
    performance: {
      kind: 'untested',
      stale: false,
      line: "untested · doc-trial isn't signed in to Claude.",
      wouldShow: 'A session that meets a held clone names it in its reply.',
    },
    confidence: null,
    risk: null,
    sources: {
      decision: null,
      edits: [
        {
          path: 'pool/README.md',
          section: 'Notices',
          old: 'A notice names the holder.',
          new: 'A notice names the holder and the clone.',
        },
        {
          path: 'rules/pool.md',
          section: 'Held clones',
          old: 'Name the holder in the reply.',
          new: 'Name the holder and the clone in the reply.',
        },
      ],
      draftText: null,
      occurrences: [
        { date: '2026-11-24', note: 'wrote to the wrong clone', isNew: true },
      ],
      notChecked: [],
      disprove: null,
      counts: [],
    },
  });
}

// A pairwise track: wins and ties over runs.
function pairwiseFindingCard(): HTMLElement {
  return findingCard({
    shape: 'whole',
    headline: 'Lead each reply with its answer.',
    size: 'small',
    challenges: null,
    changes: {
      build: null,
      today: ['reply rules: open on the substance'],
      after: [
        { text: 'reply rules: the answer in the first line', isNew: true },
      ],
    },
    why: {
      problem: 'Replies opened on narration before the answer.',
      seen: 'Approved 2026-11-25 in the program review',
    },
    performance: {
      kind: 'pairwise',
      stale: false,
      line: 'pairwise · 2 cases, 12 runs each',
      rows: [
        { case: 'A one-line question', wins: 9, ties: 2, n: 12 },
        { case: 'A review summary', wins: 7, ties: 3, n: 12 },
      ],
    },
    confidence: {
      level: 'high',
      why: 'Both cases win most runs and lose few.',
    },
    risk: 'A reply rule only; revert the line.',
    sources: {
      decision: null,
      edits: [],
      draftText: null,
      occurrences: [
        {
          date: '2026-11-22',
          note: 'a reply opened on narration',
          isNew: false,
        },
      ],
      notChecked: [],
      disprove: null,
      counts: ['24 runs'],
    },
  });
}

// A tool row openable with its body shown, or flat.
function toolRowSample(call: ToolRowCall, isOpen: boolean): HTMLElement {
  const toolRow = createToolRow(call, { collapsible: createCollapsibleCard });
  toolRow.setOpen(isOpen);
  return toolRow.element;
}

const SAMPLE_CALLS: readonly ToolRowCall[] = [
  {
    name: 'Read',
    summary: 'src/app.ts',
    status: 'success',
    durationMs: 400,
    input: { file_path: 'src/app.ts' },
    result: 'export const app = 1;',
  },
  {
    name: 'Bash',
    summary: 'false',
    status: 'error',
    durationMs: 1200,
    input: { command: 'false' },
    result: 'exit code 1',
  },
];

function stepLineCells(): SampleCell[][] {
  const steps = [
    { name: 'Read', status: 'success' },
    { name: 'Read', status: 'success' },
    { name: 'Grep', status: 'success' },
    { name: 'Edit', status: 'error' },
    { name: 'Bash', status: 'success' },
    { name: null, status: 'success' },
  ] as const;
  const toolRow = (parent: HTMLElement, call: ToolRowCall) => {
    const built = createToolRow(call, { collapsible: createCollapsibleCard });
    parent.append(built.element);
    return built;
  };
  return [
    [
      cell(
        toolRowSample(
          {
            name: 'Bash',
            summary: 'npm test',
            status: 'running',
            input: { command: 'npm test' },
          },
          true,
        ),
        'Tool row, running',
        true,
      ),
      cell(toolRowSample(SAMPLE_CALLS[0], true), 'Tool row, success', true),
      cell(toolRowSample(SAMPLE_CALLS[1], true), 'Tool row, error', true),
      cell(
        toolRowSample(
          {
            name: 'Grep',
            summary: 'TODO',
            status: 'success',
            durationMs: 300,
          },
          false,
        ),
        'Tool row, flat',
        true,
      ),
    ],
    [
      cell(
        createStepLine({ steps, durationMs: 12000 }, {}, { toolRow }).element,
        'Step line, a failed step',
        true,
      ),
      cell(
        createStepLine(
          { steps: SAMPLE_CALLS, durationMs: 1600 },
          { calls: SAMPLE_CALLS, open: true },
          { toolRow },
        ).element,
        'Step line, foldable, open',
        true,
      ),
    ],
  ];
}

// A question with a reason per choice, and a rationale, then a finding's
// Fix now and Follow-up groups, each in its own frame.
function questionCardSample(kit: BaseKit): HTMLElement {
  const cards = element('div', 'gallery-finding-cards');
  const frame = () => appended(cards, element('div', 'gallery-finding-card'));
  kit.questionCard(frame(), {
    headline: 'Where should the **step line** live?',
    context: 'Chat draws it today; Labels needs the same line.',
    rationale: 'One builder keeps the wording in one place.',
    recommendAction: null,
    actionReasons: null,
    choices: [
      {
        label: 'Keep it in Chat',
        recommended: false,
        reason: 'Labels copies it.',
        action: null,
      },
      {
        label: 'Move it to the shared kit',
        recommended: true,
        reason: 'Every layout draws it.',
        action: null,
      },
      {
        label: 'Draw it in Labels alone',
        recommended: false,
        reason: 'Chat keeps its own.',
        action: null,
      },
    ],
  });
  kit.questionCard(frame(), {
    headline: 'The tool row drops its time on update',
    context: '',
    rationale: null,
    recommendAction: 'follow_up',
    actionReasons: { follow_up: 'It shows only on a slow call.' },
    choices: [
      {
        label: 'Set the time in `update`',
        recommended: false,
        reason: 'A one-line fix.',
        action: 'fix_now',
      },
      {
        label: 'File a follow-up',
        recommended: true,
        reason: 'The next task touches the row.',
        action: 'follow_up',
      },
    ],
  });
  return cards;
}

// A rule with a replacement and sources, then one with neither, each in its
// own frame.
function memoryReviewCardSample(kit: BaseKit): HTMLElement {
  const cards = element('div', 'gallery-finding-cards');
  const frame = () => appended(cards, element('div', 'gallery-finding-card'));
  kit.memoryReviewCard(frame(), {
    name: 'Manager speaks for its workers',
    summary: 'A manager answers **for** its workers.',
    intro: 'Recorded when each manager ran one worker at a time.',
    rule: 'The manager relays every worker question to the user.',
    evidence: [
      { lead: 'Built', text: 'Workers now ask the user **directly**.' },
      { lead: 'Seen', text: 'Three sessions skipped the relay.' },
    ],
    ifDiscarded: 'Workers keep asking the user directly.',
    replacement: 'The manager relays only **approvals**.',
    sources:
      '- The decision on worker questions, 2026-10-02\n- Session `4f2a`, 2026-12-01',
  });
  kit.memoryReviewCard(frame(), {
    name: 'Plans live in the worktree',
    summary: 'A plan is written in its own worktree.',
    intro: 'Recorded before plans moved to the features folder.',
    rule: 'Write every plan in a fresh worktree.',
    evidence: [{ lead: 'Built', text: 'Plans now live in `docs/features/`.' }],
    ifDiscarded: 'Plans stay in the features folder.',
    replacement: null,
    sources: null,
  });
  return cards;
}

function floatingPanelSample(platform: OsName): HTMLElement {
  const panel = floatingPanel();
  panel.append(
    sectionHeader('Space z'),
    row({ density: 'list', label: 'Gallery', trailing: kbd('g', platform) }),
    row({ density: 'list', label: 'Layouts', trailing: kbd('l', platform) }),
  );
  return panel;
}

function dialogSample(drawFrame: DrawDialogFrame): HTMLElement {
  const dialog = createDialog('Cancel the form?', { drawFrame });
  dialog.body.append(element('p', '', 'The agent gets no answers.'));
  dialog.actions.append(
    textButton('Keep it', ignore),
    textButton('Cancel the form', ignore, { variant: 'danger' }),
  );
  dialog.show();
  return dialog.element;
}

function emptyStateCells(platform: OsName): SampleCell[][] {
  return [
    [
      cell(
        emptyState(
          'No sessions yet. Start one with',
          kbd('Space b n', platform),
        ),
        'Default',
      ),
    ],
  ];
}

function sectionHeaderCells(platform: OsName): SampleCell[][] {
  return [
    [
      cell(sectionHeader('Findings'), 'Plain', true),
      cell(
        sectionHeader('Keys', kbd('Space ?', platform)),
        'With a trailing hint',
        true,
      ),
    ],
  ];
}

// Fresh DragReorder samples: it disposes the drag `kept` holds and keeps its
// own there. A live ordered zone and a live unordered zone that reorder on
// drop, then each state held still.
function dragReorderCells(kept: KeptDragReorder): SampleCell[][] {
  kept.reorder?.dispose();
  const zones = [
    { id: 'Ordered', isOrdered: true, keys: ['First', 'Second', 'Third'] },
    { id: 'Unordered', isOrdered: false, keys: [] as string[] },
  ].map((zone) => ({ ...zone, element: withClass(card(), 'gallery-stack') }));
  const draw = () => {
    reorder.clear();
    for (const zone of zones) {
      reorder.zone(zone.element, zone.id, { ordered: zone.isOrdered });
      zone.element.replaceChildren(sectionHeader(zone.id));
      for (const key of zone.keys) {
        const item = row({ density: 'list', label: key });
        zone.element.append(item);
        reorder.item(item, item, key, zone.id);
        keepFocusOnPress(item);
      }
    }
  };
  const reorder = createDragReorder({
    dropped({ key, zone: zoneId, index }) {
      for (const zone of zones) {
        zone.keys = zone.keys.filter((held) => held !== key);
        if (zone.id === zoneId) {
          zone.keys.splice(index, 0, key);
        }
      }
      draw();
    },
    started: ignore,
    ended: ignore,
  });
  kept.reorder = reorder;
  draw();
  // A drop mark's line draws inside the item here, on its own edge, as a
  // drag draws it in the zone across the item.
  const stateRow = (state: string) => {
    const item = withClass(
      row({ density: 'list', label: 'Item' }),
      'ui-drag-reorder-item',
      state,
    );
    if (state === 'is-drop-before' || state === 'is-drop-after') {
      const line = document.createElement('div');
      line.className = 'ui-drag-reorder-line';
      line.classList.toggle('is-after', state === 'is-drop-after');
      item.append(line);
    }
    return item;
  };
  return [
    zones.map((zone) => cell(zone.element, `${zone.id}, live`, true)),
    [
      cell(stateRow('is-dragging'), 'Dragging', true),
      cell(stateRow('is-drop-before'), 'Drop before', true),
      cell(stateRow('is-drop-after'), 'Drop after', true),
      cell(
        withClass(
          withClass(card(), 'gallery-stack'),
          'ui-drag-reorder-zone',
          'is-drop-target',
        ),
        'Drop target',
        true,
      ),
    ],
  ];
}
