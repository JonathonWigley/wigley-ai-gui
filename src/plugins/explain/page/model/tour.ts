import { membersOf } from '../../../../shared/members-of';
import type { FieldError, ParseResult } from './parse-result';
import {
  type ExplainText,
  fieldPath,
  isAbsolutePath,
  parseBody,
  type Read,
  readAbsolutePath,
  readList,
  readMatch,
  readMember,
  readObject,
  readPlain,
  readText,
} from './shared';

// A `removed` stop's lines number the file at the tour's `base`; every other
// stop's number it at `commit`.
export type StopKind = 'new' | 'changed' | 'removed';

// One stop in reading order: lines `start` to `end` of `path`, both from 1.
export interface TourStop {
  path: string;
  start: number;
  end: number;
  title: ExplainText;
  note: ExplainText;
  kind: StopKind;
}

export interface TourModel {
  title: ExplainText;
  why: ExplainText;
  what: ExplainText;
  repo: string;
  branch: string;
  base: string;
  commit: string;
  at: string;
  stops: TourStop[];
}

const STOP_KINDS = membersOf({
  new: true,
  changed: true,
  removed: true,
} satisfies Record<StopKind, true>);

const TOUR_FIELDS = membersOf({
  title: true,
  why: true,
  what: true,
  repo: true,
  branch: true,
  base: true,
  commit: true,
  at: true,
  stops: true,
} satisfies Record<keyof TourModel, true>);

const STOP_FIELDS = membersOf({
  path: true,
  lines: true,
  title: true,
  note: true,
  kind: true,
} satisfies Record<Exclude<keyof TourStop, 'start' | 'end'> | 'lines', true>);

const COMMIT = /^[0-9a-fA-F]{4,40}$/;
const TIMESTAMP =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const LINES = /^(\d+)-(\d+)$/;

const readCommit = readMatch(COMMIT);

// An `explain-tour` block's body.
export function parseTour(source: string): ParseResult<TourModel> {
  return parseBody(source, readTour);
}

const readTour: Read<TourModel | null> = (value, path, errors) => {
  const body = readObject(value, path, TOUR_FIELDS, errors);
  if (body === null) {
    return null;
  }
  const at = (key: string) => fieldPath(path, key);
  return {
    title: readText(body.title, at('title'), errors),
    why: readText(body.why, at('why'), errors),
    what: readText(body.what, at('what'), errors),
    repo: readAbsolutePath(body.repo, at('repo'), errors),
    branch: readPlain(body.branch, at('branch'), errors),
    base: readCommit(body.base, at('base'), errors),
    commit: readCommit(body.commit, at('commit'), errors),
    at: readMatch(TIMESTAMP)(body.at, at('at'), errors),
    stops: readList(body.stops, at('stops'), errors, 1, readStop),
  };
};

const readStop: Read<TourStop | null> = (value, path, errors) => {
  const object = readObject(value, path, STOP_FIELDS, errors);
  if (object === null) {
    return null;
  }
  return {
    path: readRelativePath(object.path, fieldPath(path, 'path'), errors),
    ...readLines(object.lines, fieldPath(path, 'lines'), errors),
    title: readText(object.title, fieldPath(path, 'title'), errors),
    note: readText(object.note, fieldPath(path, 'note'), errors),
    kind: readMember(STOP_KINDS)(object.kind, fieldPath(path, 'kind'), errors),
  };
};

// A plain string naming a path inside the repo.
const readRelativePath: Read<string> = (value, path, errors) => {
  const text = readPlain(value, path, errors);
  if (isAbsolutePath(text)) {
    errors.push({ path, message: 'must be relative to the repo' });
  }
  return text;
};

// `start-end`, with `1 <= start <= end`; both 0 when it fails.
function readLines(
  value: unknown,
  path: string,
  errors: FieldError[],
): { start: number; end: number } {
  const text = readPlain(value, path, errors);
  const match = LINES.exec(text);
  const start = Number(match?.[1]);
  const end = Number(match?.[2]);
  const isRange = match !== null && start >= 1 && start <= end;
  if (text !== '' && !isRange) {
    errors.push({ path, message: 'must be start-end, from line 1' });
  }
  return isRange ? { start, end } : { start: 0, end: 0 };
}
