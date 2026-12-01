import { localMediaOf } from '../../../../shared/visual-url';
import type { TourStatus } from '../../contract';
import type {
  CompareInput,
  DiagramInput,
  ImageInput,
  LensInput,
  LensTabInput,
  SourcesInput,
  TextInput,
  TourInput,
  TourStopInput,
  WalkInput,
} from '../../layouts/layout';
import { type DiagramGeometry, layoutDiagram } from '../geometry/grid';
import { HOLD_WIDTH, layoutWalk } from '../geometry/lanes';
import type { CompareModel } from '../model/compare';
import type { LensFact, LensModel, LensOption, LensToday } from '../model/lens';
import type { ExplainText, Source, Visual } from '../model/shared';
import type { TourModel, TourStop } from '../model/tour';
import type { WalkModel } from '../model/walk';

// What a walk's controls run: `selectScenario` shows another scenario,
// `goTo` another step.
export interface WalkActions {
  selectScenario(index: number): void;
  goTo(step: number): void;
}

// What git has answered for a tour: its status, or `loading`, and each stop's
// lines in stop order: the lines, null when git could not read them, or
// `loading`. A stop past the end of `lines` is still loading.
export interface TourData {
  status: TourStatus | 'loading';
  lines: readonly (string[] | null | 'loading')[];
}

const TODAY_TITLE: TextInput = { text: 'Today', tag: null };
const STAMP_COMMIT_LENGTH = 7;

export function textInput(text: ExplainText): TextInput {
  return { text: text.text, tag: text.tag };
}

export function diagramInput(geometry: DiagramGeometry): DiagramInput {
  return {
    width: geometry.width,
    height: geometry.height,
    boxes: geometry.boxes.map((rect) => ({
      label: textInput(rect.box.label),
      sub: optionalText(rect.box.sub),
      kind: rect.box.kind,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    })),
    arrows: geometry.arrows.map((path) => ({
      label: optionalText(path.arrow.label),
      kind: path.arrow.kind,
      points: path.points,
      labelAt: path.labelAt,
      labelWidth: path.labelWidth,
    })),
  };
}

// `url` is null when the app will not serve `path` or it names a video.
export function imageInput(path: string): ImageInput {
  const media = localMediaOf(path);
  return { url: media?.kind === 'image' ? media.url : null, path };
}

export function sourcesInput(
  sources: readonly Source[],
  asOf: string,
): SourcesInput {
  return {
    sources: sources.map((source) => ({
      label: textInput(source.label),
      path: source.path,
    })),
    asOf,
  };
}

// The lens's tabs: Today first when the lens has it, then each option
// numbered from 1, so tab N is the form's choice N.
export function lensInput(
  model: LensModel,
  selected: number,
  select: (index: number) => void,
): LensInput {
  const todayTabs = model.today === null ? [] : [todayTab(model.today)];
  return {
    eyebrow: textInput(model.eyebrow),
    title: textInput(model.title),
    problem: textInput(model.problem),
    why: textInput(model.why),
    owners: model.owners.map((owner) => ({
      who: textInput(owner.who),
      owns: textInput(owner.owns),
    })),
    constraints: model.constraints.map(factInput),
    defaults: model.defaults.map(factInput),
    tabs: [...todayTabs, ...model.options.map(optionTab)],
    selected,
    select,
    sources: sourcesInput(model.sources, model.asOf),
  };
}

// The tab of the recommended option, so the lens opens on the agent's pick.
export function lensFirstTab(model: LensModel): number {
  const todayCount = model.today === null ? 0 : 1;
  const recommended = model.options.findIndex((option) => option.recommended);
  return todayCount + Math.max(recommended, 0);
}

export function compareInput(model: CompareModel): CompareInput {
  return {
    eyebrow: textInput(model.eyebrow),
    title: textInput(model.title),
    summary: textInput(model.summary),
    proposals: model.proposals.map((proposal) => ({
      who: textInput(proposal.who),
      label: textInput(proposal.label),
      source: textInput(proposal.source),
      diagram:
        proposal.diagram === null
          ? null
          : diagramInput(layoutDiagram(proposal.diagram)),
    })),
    stages: model.stages.map((stage) => ({
      name: textInput(stage.name),
      cells: model.proposals.map((proposal) =>
        textInput(stage.cells[proposal.id]),
      ),
      verdict: stage.verdict,
      note: optionalText(stage.note),
    })),
    sources: sourcesInput(model.sources, model.asOf),
  };
}

// The walk on scenario `scenario` at step `step`: each step placed past,
// current or future, and only the holds opened by `step`, a hold still open
// past it ending at the current message.
export function walkInput(
  model: WalkModel,
  scenario: number,
  step: number,
  actions: WalkActions,
): WalkInput {
  const geometry = layoutWalk(model.parts, model.scenarios[scenario].steps);
  const currentY = geometry.messages[step].y;
  return {
    eyebrow: textInput(model.eyebrow),
    title: textInput(model.title),
    summary: textInput(model.summary),
    scenarios: model.scenarios.map((each) => textInput(each.name)),
    scenario,
    selectScenario: actions.selectScenario,
    width: geometry.width,
    height: geometry.height,
    headerHeight: geometry.headerHeight,
    lanes: geometry.lanes.map((lane) => ({
      label: textInput(lane.part.label),
      x: lane.x,
    })),
    steps: geometry.messages.map((message) => ({
      message: textInput(message.step.message),
      note: textInput(message.step.note),
      y: message.y,
      isSelf: message.isSelf,
      points: message.points,
      labelAt: message.labelAt,
      labelAnchor: message.labelAnchor,
      labelWidth: message.labelWidth,
      place: stepPlace(message.index, step),
    })),
    holds: geometry.holds
      .filter((span) => span.fromStep <= step)
      .map((span) => ({
        label: textInput(span.hold.label),
        x: span.x,
        width: HOLD_WIDTH,
        depth: span.depth,
        y1: span.y1,
        y2: span.toStep > step ? currentY : span.y2,
        labelX: span.labelX,
        labelWidth: span.labelWidth,
      })),
    step,
    stepCount: geometry.messages.length,
    goTo: actions.goTo,
    sources: sourcesInput(model.sources, model.asOf),
  };
}

// The tour with what git has answered: no stop shows code when the tour is
// unreachable.
export function tourInput(model: TourModel, data: TourData): TourInput {
  const { status } = data;
  const isUnreachable = status !== 'loading' && status.state === 'unreachable';
  return {
    title: textInput(model.title),
    why: textInput(model.why),
    what: textInput(model.what),
    commit: model.commit.slice(0, STAMP_COMMIT_LENGTH),
    branch: model.branch,
    at: model.at,
    status: status === 'loading' ? 'loading' : status.state,
    size:
      status === 'loading' || status.state === 'unreachable'
        ? null
        : status.size,
    commitsPast:
      status !== 'loading' && status.state === 'behind'
        ? status.commitsPast
        : null,
    reason:
      status !== 'loading' && status.state === 'unreachable'
        ? status.reason
        : null,
    stops: model.stops.map((stop, index) =>
      stopInput(stop, isUnreachable ? null : stopLines(data, index)),
    ),
  };
}

function stopLines(
  data: TourData,
  index: number,
): string[] | null | 'loading' {
  return index < data.lines.length ? data.lines[index] : 'loading';
}

function stopInput(
  stop: TourStop,
  lines: string[] | null | 'loading',
): TourStopInput {
  return {
    path: stop.path,
    lines: `${stop.start}-${stop.end}`,
    title: textInput(stop.title),
    note: textInput(stop.note),
    kind: stop.kind,
    code:
      lines === null || lines === 'loading'
        ? lines
        : { start: stop.start, lines },
  };
}

function todayTab(today: LensToday): LensTabInput {
  return {
    title: TODAY_TITLE,
    number: null,
    recommended: false,
    kind: 'today',
    summary: textInput(today.summary),
    gets: [],
    costs: [],
    why: null,
    ...visualInputs(today.visual),
    caption: optionalText(today.caption),
    changes: [],
  };
}

function optionTab(option: LensOption, index: number): LensTabInput {
  return {
    title: textInput(option.title),
    number: index + 1,
    recommended: option.recommended,
    kind: option.kind,
    summary: textInput(option.summary),
    gets: option.gets.map(textInput),
    costs: option.costs.map(textInput),
    why: textInput(option.why),
    ...visualInputs(option.visual),
    caption: optionalText(option.caption),
    changes: option.changes.map((change) => ({ ...change })),
  };
}

function visualInputs(
  visual: Visual | null,
): Pick<LensTabInput, 'diagram' | 'image'> {
  if (visual === null) {
    return { diagram: null, image: null };
  }
  return visual.kind === 'diagram'
    ? { diagram: diagramInput(layoutDiagram(visual.diagram)), image: null }
    : { diagram: null, image: imageInput(visual.path) };
}

function factInput(fact: LensFact) {
  return { text: textInput(fact.text), source: textInput(fact.source) };
}

function optionalText(text: ExplainText | null): TextInput | null {
  return text === null ? null : textInput(text);
}

function stepPlace(index: number, step: number): 'past' | 'current' | 'future' {
  if (index < step) {
    return 'past';
  }
  return index === step ? 'current' : 'future';
}
