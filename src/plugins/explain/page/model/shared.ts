import { errorText } from '../../../../shared/error-text';
import { isJsonObject, type JsonObject } from '../../../../shared/json';
import type { FieldError, ParseResult } from './parse-result';

// A text's mark: a value nobody stated, one the agent inferred, or a claim not
// checked at its source.
export type TextTag = 'not stated' | 'guessed' | 'unchecked';

// A text field, its string as written and its mark, if any.
export interface ExplainText {
  text: string;
  tag: TextTag | null;
}

export type BoxKind = 'new' | 'changed' | 'removed' | 'theirs' | 'same';
export type ArrowKind = 'new' | 'removed' | 'same';

// A box on a diagram's grid, at whole-number `row` and `col` from 0.
export interface DiagramBox {
  id: string;
  label: ExplainText;
  sub: ExplainText | null;
  row: number;
  col: number;
  kind: BoxKind;
}

// An arrow between two different boxes, named by their ids.
export interface DiagramArrow {
  from: string;
  to: string;
  label: ExplainText | null;
  kind: ArrowKind;
}

// Boxes on a grid, no two in one cell, and arrows between them.
export interface Diagram {
  boxes: DiagramBox[];
  arrows: DiagramArrow[];
}

// What an option or a today tab shows: a diagram, or an image on disk by its
// absolute path.
export type Visual =
  | { kind: 'diagram'; diagram: Diagram }
  | { kind: 'image'; path: string };

export interface Source {
  label: ExplainText;
  path: string | null;
}

// Reads `value`, found at `path`, adding each field at fault to `errors`.
export type Read<T> = (value: unknown, path: string, errors: FieldError[]) => T;

// The keys of `members`, which names each member of a union once.
export function membersOf<K extends string>(
  members: Record<K, true>,
): readonly K[] {
  return Object.keys(members) as K[];
}

const TEXT_TAGS = membersOf({
  'not stated': true,
  guessed: true,
  unchecked: true,
} satisfies Record<TextTag, true>);

const TEXT_FIELDS = membersOf({
  text: true,
  tag: true,
} satisfies Record<keyof ExplainText, true>);

const BOX_KINDS = membersOf({
  new: true,
  changed: true,
  removed: true,
  theirs: true,
  same: true,
} satisfies Record<BoxKind, true>);

const ARROW_KINDS = membersOf({
  new: true,
  removed: true,
  same: true,
} satisfies Record<ArrowKind, true>);

const DIAGRAM_FIELDS = membersOf({
  boxes: true,
  arrows: true,
} satisfies Record<keyof Diagram, true>);

const BOX_FIELDS = membersOf({
  id: true,
  label: true,
  sub: true,
  row: true,
  col: true,
  kind: true,
} satisfies Record<keyof DiagramBox, true>);

const ARROW_FIELDS = membersOf({
  from: true,
  to: true,
  label: true,
  kind: true,
} satisfies Record<keyof DiagramArrow, true>);

const SOURCE_FIELDS = membersOf({
  label: true,
  path: true,
} satisfies Record<keyof Source, true>);

// The raw fields an owner of a `Visual` holds it in, one of them at most.
export type VisualField = 'diagram' | 'image';

const AS_OF = /^\d{4}-\d{2}-\d{2}$/;
const WINDOWS_ABSOLUTE = /^[A-Za-z]:[\\/]/;

// Stands in for a required visual that failed to read; a model holding it is
// never returned, since its errors are.
const UNREAD_VISUAL: Visual = { kind: 'image', path: '' };

// The path of field `key` of the value at `path`; a root field has no dot.
export function fieldPath(path: string, key: string): string {
  return path === '' ? key : `${path}.${key}`;
}

export function itemPath(path: string, index: number): string {
  return `${path}[${index}]`;
}

// `source` read as JSON by `read`, or every field at fault in it. A body that
// is not JSON is one error at path `''`, carrying the `JSON.parse` message.
export function parseBody<T>(
  source: string,
  read: Read<T | null>,
): ParseResult<T> {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch (error) {
    return { ok: false, errors: [{ path: '', message: errorText(error) }] };
  }
  const errors: FieldError[] = [];
  const model = read(value, '', errors);
  if (model === null || errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, model };
}

// `read`'s value, and whether it added no error: a cross-reference check runs
// only against a list that read clean, so one slip reports once.
export function readTracked<T>(
  errors: FieldError[],
  read: () => T,
): { value: T; isClean: boolean } {
  const before = errors.length;
  const value = read();
  return { value, isClean: errors.length === before };
}

// `value` as an object holding only `fields`, each other key an error at its
// own path; null, with one error at `path`, when it is missing or no object.
export function readObject(
  value: unknown,
  path: string,
  fields: readonly string[],
  errors: FieldError[],
): JsonObject | null {
  if (value === undefined) {
    errors.push({ path, message: 'is required' });
    return null;
  }
  if (!isJsonObject(value)) {
    errors.push({ path, message: 'must be an object' });
    return null;
  }
  for (const key of Object.keys(value)) {
    if (!fields.includes(key)) {
      errors.push({ path: fieldPath(path, key), message: 'is not a field' });
    }
  }
  return value;
}

// `read`'s value of an optional field: null when `value` is absent.
export function readOptional<T>(
  value: unknown,
  path: string,
  errors: FieldError[],
  read: Read<T>,
): T | null {
  return value === undefined ? null : read(value, path, errors);
}

// Whether `value` is a string with a character other than whitespace.
function isFilledString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

// A plain string: non-empty after trim, kept as written. `''` when it fails.
export const readPlain: Read<string> = (value, path, errors) => {
  if (value === undefined) {
    errors.push({ path, message: 'is required' });
    return '';
  }
  if (!isFilledString(value)) {
    errors.push({ path, message: 'must be a non-empty string' });
    return '';
  }
  return value;
};

// A text: a plain string, or `{ text, tag }` with a `TextTag`.
export const readText: Read<ExplainText> = (value, path, errors) => {
  if (!isJsonObject(value)) {
    return { text: readPlain(value, path, errors), tag: null };
  }
  readObject(value, path, TEXT_FIELDS, errors);
  return {
    text: readPlain(value.text, fieldPath(path, 'text'), errors),
    tag: readMember(TEXT_TAGS)(value.tag, fieldPath(path, 'tag'), errors),
  };
};

// One of `members`; `members[0]` when it fails.
export function readMember<T extends string>(members: readonly T[]): Read<T> {
  return (value, path, errors) => {
    const member = members.find((each) => each === value);
    if (member === undefined) {
      errors.push({
        path,
        message:
          value === undefined
            ? 'is required'
            : `must be one of ${members.join(', ')}`,
      });
      return members[0];
    }
    return member;
  };
}

// One of `members`, or `fallback` when absent.
export function readOptionalMember<T extends string>(
  members: readonly T[],
  fallback: T,
): Read<T> {
  return (value, path, errors) =>
    readOptional(value, path, errors, readMember(members)) ?? fallback;
}

// A plain string matching `pattern`; `''` when it fails.
export function readMatch(pattern: RegExp): Read<string> {
  return (value, path, errors) => {
    const text = readPlain(value, path, errors);
    if (text !== '' && !pattern.test(text)) {
      errors.push({ path, message: `must match ${pattern.source}` });
      return '';
    }
    return text;
  };
}

// A date as `YYYY-MM-DD`, with no calendar check.
export const readAsOf: Read<string> = readMatch(AS_OF);

// Whether `path` is absolute on a Unix or a Windows file system.
export function isAbsolutePath(path: string): boolean {
  return path.startsWith('/') || WINDOWS_ABSOLUTE.test(path);
}

// A plain string naming an absolute path.
export const readAbsolutePath: Read<string> = (value, path, errors) => {
  const text = readPlain(value, path, errors);
  if (text !== '' && !isAbsolutePath(text)) {
    errors.push({ path, message: 'must be an absolute path' });
  }
  return text;
};

// A whole number of 0 or more; 0 when it fails.
export const readWholeNumber: Read<number> = (value, path, errors) => {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }
  errors.push({
    path,
    message:
      value === undefined ? 'is required' : 'must be a whole number from 0',
  });
  return 0;
};

// An optional boolean, `false` when absent.
export const readFlag: Read<boolean> = (value, path, errors) => {
  if (value === undefined || typeof value === 'boolean') {
    return value === true;
  }
  errors.push({ path, message: 'must be true or false' });
  return false;
};

// A list of at least `min` items, each read by `readItem`; an item that reads
// as null is left out, its errors kept.
export function readList<T>(
  value: unknown,
  path: string,
  errors: FieldError[],
  min: number,
  readItem: Read<T | null>,
): T[] {
  if (!Array.isArray(value)) {
    errors.push({
      path,
      message: value === undefined ? 'is required' : 'must be an array',
    });
    return [];
  }
  if (value.length < min) {
    errors.push({ path, message: `must hold at least ${min}` });
  }
  const items: T[] = [];
  value.forEach((item, index) => {
    const read = readItem(item, itemPath(path, index), errors);
    if (read !== null) {
      items.push(read);
    }
  });
  return items;
}

// An optional list: `[]` when absent, and at least one item when present.
export function readOptionalList<T>(
  value: unknown,
  path: string,
  errors: FieldError[],
  readItem: Read<T | null>,
): T[] {
  return value === undefined ? [] : readList(value, path, errors, 1, readItem);
}

// Adds an error at `path` when `id` is already in `seen`, then records it. An
// id that failed to read (`''`) is skipped, since its own error stands.
export function claimId(
  seen: Set<string>,
  id: string,
  path: string,
  errors: FieldError[],
) {
  if (id === '') {
    return;
  }
  if (seen.has(id)) {
    errors.push({ path, message: `repeats the id "${id}"` });
  }
  seen.add(id);
}

// Adds an error at `path` when `id` is read and not in `known`.
export function requireKnownId(
  known: ReadonlySet<string>,
  id: string,
  path: string,
  errors: FieldError[],
) {
  if (id !== '' && !known.has(id)) {
    errors.push({ path, message: `names no id "${id}"` });
  }
}

export const readDiagram: Read<Diagram | null> = (value, path, errors) => {
  const object = readObject(value, path, DIAGRAM_FIELDS, errors);
  if (object === null) {
    return null;
  }
  const boxesPath = fieldPath(path, 'boxes');
  const seenIds = new Set<string>();
  const seenCells = new Set<string>();
  const boxes = readTracked(errors, () =>
    readList(object.boxes, boxesPath, errors, 1, (item, itemAt) =>
      readBox(item, itemAt, errors, seenIds, seenCells),
    ),
  );
  const boxIds = boxes.isClean ? seenIds : null;
  const arrows = readList(
    object.arrows,
    fieldPath(path, 'arrows'),
    errors,
    0,
    (item, itemAt) => readArrow(item, itemAt, errors, boxIds),
  );
  return { boxes: boxes.value, arrows };
};

// A box, claiming its id in `seenIds` and its cell in `seenCells`.
function readBox(
  value: unknown,
  path: string,
  errors: FieldError[],
  seenIds: Set<string>,
  seenCells: Set<string>,
): DiagramBox | null {
  const object = readObject(value, path, BOX_FIELDS, errors);
  if (object === null) {
    return null;
  }
  const id = readPlain(object.id, fieldPath(path, 'id'), errors);
  claimId(seenIds, id, fieldPath(path, 'id'), errors);
  const position = readTracked(errors, () => ({
    row: readWholeNumber(object.row, fieldPath(path, 'row'), errors),
    col: readWholeNumber(object.col, fieldPath(path, 'col'), errors),
  }));
  if (position.isClean) {
    const cell = `${position.value.row},${position.value.col}`;
    if (seenCells.has(cell)) {
      errors.push({ path, message: `shares the cell ${cell}` });
    }
    seenCells.add(cell);
  }
  return {
    id,
    label: readText(object.label, fieldPath(path, 'label'), errors),
    sub: readOptional(object.sub, fieldPath(path, 'sub'), errors, readText),
    ...position.value,
    kind: readMember(BOX_KINDS)(object.kind, fieldPath(path, 'kind'), errors),
  };
}

// An arrow; its ends are checked against `boxIds` unless that is null, when
// the boxes did not read clean.
function readArrow(
  value: unknown,
  path: string,
  errors: FieldError[],
  boxIds: ReadonlySet<string> | null,
): DiagramArrow | null {
  const object = readObject(value, path, ARROW_FIELDS, errors);
  if (object === null) {
    return null;
  }
  const fromPath = fieldPath(path, 'from');
  const toPath = fieldPath(path, 'to');
  const from = readPlain(object.from, fromPath, errors);
  const to = readPlain(object.to, toPath, errors);
  if (boxIds !== null) {
    requireKnownId(boxIds, from, fromPath, errors);
    requireKnownId(boxIds, to, toPath, errors);
  }
  const pointsAtItself = from !== '' && from === to;
  if (pointsAtItself && (boxIds === null || boxIds.has(to))) {
    errors.push({ path: toPath, message: 'names the box it starts from' });
  }
  return {
    from,
    to,
    label: readOptional(
      object.label,
      fieldPath(path, 'label'),
      errors,
      readText,
    ),
    kind: readOptionalMember(ARROW_KINDS, 'same')(
      object.kind,
      fieldPath(path, 'kind'),
      errors,
    ),
  };
}

// The visual of `owner`, at `path`: its `diagram` or its `image`, never both
// (an error at `.image`); null when it holds neither or the diagram is no
// object.
export function readVisual(
  owner: JsonObject,
  path: string,
  errors: FieldError[],
): Visual | null {
  const imagePath = fieldPath(path, 'image');
  if (owner.diagram !== undefined) {
    if (owner.image !== undefined) {
      errors.push({ path: imagePath, message: 'is set beside a diagram' });
    }
    const diagram = readDiagram(
      owner.diagram,
      fieldPath(path, 'diagram'),
      errors,
    );
    return diagram === null ? null : { kind: 'diagram', diagram };
  }
  if (owner.image !== undefined) {
    return {
      kind: 'image',
      path: readAbsolutePath(owner.image, imagePath, errors),
    };
  }
  return null;
}

// The visual of `owner`, which must hold a diagram or an image: neither is an
// error at `.diagram`.
export function readRequiredVisual(
  owner: JsonObject,
  path: string,
  errors: FieldError[],
): Visual {
  const hasNeither = owner.diagram === undefined && owner.image === undefined;
  if (hasNeither) {
    errors.push({
      path: fieldPath(path, 'diagram'),
      message: 'is required, or an image',
    });
  }
  return readVisual(owner, path, errors) ?? UNREAD_VISUAL;
}

const readSource: Read<Source | null> = (value, path, errors) => {
  const object = readObject(value, path, SOURCE_FIELDS, errors);
  if (object === null) {
    return null;
  }
  return {
    label: readText(object.label, fieldPath(path, 'label'), errors),
    path: readOptional(object.path, fieldPath(path, 'path'), errors, readPlain),
  };
};

// A `sources` list, which may be empty.
export const readSources: Read<Source[]> = (value, path, errors) =>
  readList(value, path, errors, 0, readSource);

// A diagram block's body, as the skill's diagram example writes one.
export function parseDiagram(source: string): ParseResult<Diagram> {
  return parseBody(source, readDiagram);
}
