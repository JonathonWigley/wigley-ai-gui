import { membersOf } from '../../../../shared/members-of';
import type { FieldError, ParseResult } from './parse-result';
import {
  claimId,
  type ExplainText,
  fieldPath,
  parseBody,
  type Read,
  readAsOf,
  readList,
  readObject,
  readOptionalList,
  readPlain,
  readSources,
  readText,
  readTracked,
  requireKnownId,
  type Source,
} from './shared';

// A part drawn as a lane across the top.
export interface WalkPart {
  id: string;
  label: ExplainText;
}

// A part holding something from a step on.
export interface WalkHold {
  part: string;
  label: ExplainText;
}

// A message from one part to another; `from` equals `to` for work inside one
// part.
export interface WalkStep {
  from: string;
  to: string;
  message: ExplainText;
  note: ExplainText;
  holds: WalkHold[];
}

export interface WalkScenario {
  name: ExplainText;
  steps: WalkStep[];
}

export interface WalkModel {
  eyebrow: ExplainText;
  title: ExplainText;
  summary: ExplainText;
  parts: WalkPart[];
  scenarios: WalkScenario[];
  sources: Source[];
  asOf: string;
}

const WALK_FIELDS = membersOf({
  eyebrow: true,
  title: true,
  summary: true,
  parts: true,
  scenarios: true,
  sources: true,
  asOf: true,
} satisfies Record<keyof WalkModel, true>);

const PART_FIELDS = membersOf({
  id: true,
  label: true,
} satisfies Record<keyof WalkPart, true>);

const SCENARIO_FIELDS = membersOf({
  name: true,
  steps: true,
} satisfies Record<keyof WalkScenario, true>);

const STEP_FIELDS = membersOf({
  from: true,
  to: true,
  message: true,
  note: true,
  holds: true,
} satisfies Record<keyof WalkStep, true>);

const HOLD_FIELDS = membersOf({
  part: true,
  label: true,
} satisfies Record<keyof WalkHold, true>);

// An `explain-walk` block's body.
export function parseWalk(source: string): ParseResult<WalkModel> {
  return parseBody(source, readWalk);
}

const readWalk: Read<WalkModel | null> = (value, path, errors) => {
  const body = readObject(value, path, WALK_FIELDS, errors);
  if (body === null) {
    return null;
  }
  const at = (key: string) => fieldPath(path, key);
  const seenIds = new Set<string>();
  const parts = readTracked(errors, () =>
    readList(body.parts, at('parts'), errors, 1, (item, itemAt) =>
      readPart(item, itemAt, errors, seenIds),
    ),
  );
  const partIds = parts.isClean ? seenIds : null;
  return {
    eyebrow: readText(body.eyebrow, at('eyebrow'), errors),
    title: readText(body.title, at('title'), errors),
    summary: readText(body.summary, at('summary'), errors),
    parts: parts.value,
    scenarios: readList(
      body.scenarios,
      at('scenarios'),
      errors,
      1,
      (item, itemAt) => readScenario(item, itemAt, errors, partIds),
    ),
    sources: readSources(body.sources, at('sources'), errors),
    asOf: readAsOf(body.asOf, at('asOf'), errors),
  };
};

// A part, claiming its id in `seenIds`.
function readPart(
  value: unknown,
  path: string,
  errors: FieldError[],
  seenIds: Set<string>,
): WalkPart | null {
  const object = readObject(value, path, PART_FIELDS, errors);
  if (object === null) {
    return null;
  }
  const idPath = fieldPath(path, 'id');
  const id = readPlain(object.id, idPath, errors);
  claimId(seenIds, id, idPath, errors);
  return {
    id,
    label: readText(object.label, fieldPath(path, 'label'), errors),
  };
}

// A scenario; each part id in its steps is checked against `partIds` unless
// that is null, when the parts did not read clean.
function readScenario(
  value: unknown,
  path: string,
  errors: FieldError[],
  partIds: ReadonlySet<string> | null,
): WalkScenario | null {
  const object = readObject(value, path, SCENARIO_FIELDS, errors);
  if (object === null) {
    return null;
  }
  return {
    name: readText(object.name, fieldPath(path, 'name'), errors),
    steps: readList(
      object.steps,
      fieldPath(path, 'steps'),
      errors,
      1,
      (item, itemAt) => readStep(item, itemAt, errors, partIds),
    ),
  };
}

function readStep(
  value: unknown,
  path: string,
  errors: FieldError[],
  partIds: ReadonlySet<string> | null,
): WalkStep | null {
  const object = readObject(value, path, STEP_FIELDS, errors);
  if (object === null) {
    return null;
  }
  return {
    from: readPartId(object.from, fieldPath(path, 'from'), errors, partIds),
    to: readPartId(object.to, fieldPath(path, 'to'), errors, partIds),
    message: readText(object.message, fieldPath(path, 'message'), errors),
    note: readText(object.note, fieldPath(path, 'note'), errors),
    holds: readOptionalList(
      object.holds,
      fieldPath(path, 'holds'),
      errors,
      (item, itemAt) => readHold(item, itemAt, errors, partIds),
    ),
  };
}

function readHold(
  value: unknown,
  path: string,
  errors: FieldError[],
  partIds: ReadonlySet<string> | null,
): WalkHold | null {
  const object = readObject(value, path, HOLD_FIELDS, errors);
  if (object === null) {
    return null;
  }
  return {
    part: readPartId(object.part, fieldPath(path, 'part'), errors, partIds),
    label: readText(object.label, fieldPath(path, 'label'), errors),
  };
}

// A plain string naming a part, checked against `partIds` unless it is null.
function readPartId(
  value: unknown,
  path: string,
  errors: FieldError[],
  partIds: ReadonlySet<string> | null,
): string {
  const id = readPlain(value, path, errors);
  if (partIds !== null) {
    requireKnownId(partIds, id, path, errors);
  }
  return id;
}
