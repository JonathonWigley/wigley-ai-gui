import { isJsonObject } from '../../../../shared/json';
import { membersOf } from '../../../../shared/members-of';
import type { FieldError, ParseResult } from './parse-result';
import {
  claimId,
  type Diagram,
  type ExplainText,
  fieldPath,
  parseBody,
  type Read,
  readAsOf,
  readDiagram,
  readList,
  readMember,
  readObject,
  readOptional,
  readPlain,
  readSources,
  readText,
  readTracked,
  type Source,
} from './shared';

// Whether the proposals agree on a stage, clash on it, or only one covers it.
export type Verdict = 'agree' | 'clash' | 'only-one';

export interface Proposal {
  id: string;
  who: ExplainText;
  label: ExplainText;
  source: ExplainText;
  diagram: Diagram | null;
}

// One row: a cell per proposal id, and the verdict across them.
export interface CompareStage {
  name: ExplainText;
  cells: Record<string, ExplainText>;
  verdict: Verdict;
  note: ExplainText | null;
}

export interface CompareModel {
  eyebrow: ExplainText;
  title: ExplainText;
  summary: ExplainText;
  proposals: Proposal[];
  stages: CompareStage[];
  sources: Source[];
  asOf: string;
}

const VERDICTS = membersOf({
  agree: true,
  clash: true,
  'only-one': true,
} satisfies Record<Verdict, true>);

const COMPARE_FIELDS = membersOf({
  eyebrow: true,
  title: true,
  summary: true,
  proposals: true,
  stages: true,
  sources: true,
  asOf: true,
} satisfies Record<keyof CompareModel, true>);

const PROPOSAL_FIELDS = membersOf({
  id: true,
  who: true,
  label: true,
  source: true,
  diagram: true,
} satisfies Record<keyof Proposal, true>);

const STAGE_FIELDS = membersOf({
  name: true,
  cells: true,
  verdict: true,
  note: true,
} satisfies Record<keyof CompareStage, true>);

// An `explain-compare` block's body.
export function parseCompare(source: string): ParseResult<CompareModel> {
  return parseBody(source, readCompare);
}

const readCompare: Read<CompareModel | null> = (value, path, errors) => {
  const body = readObject(value, path, COMPARE_FIELDS, errors);
  if (body === null) {
    return null;
  }
  const at = (key: string) => fieldPath(path, key);
  const seenIds = new Set<string>();
  const proposals = readTracked(errors, () =>
    readList(body.proposals, at('proposals'), errors, 2, (item, itemAt) =>
      readProposal(item, itemAt, errors, seenIds),
    ),
  );
  const proposalIds = proposals.isClean ? [...seenIds] : null;
  return {
    eyebrow: readText(body.eyebrow, at('eyebrow'), errors),
    title: readText(body.title, at('title'), errors),
    summary: readText(body.summary, at('summary'), errors),
    proposals: proposals.value,
    stages: readList(body.stages, at('stages'), errors, 1, (item, itemAt) =>
      readStage(item, itemAt, errors, proposalIds),
    ),
    sources: readSources(body.sources, at('sources'), errors),
    asOf: readAsOf(body.asOf, at('asOf'), errors),
  };
};

// A proposal, claiming its id in `seenIds`.
function readProposal(
  value: unknown,
  path: string,
  errors: FieldError[],
  seenIds: Set<string>,
): Proposal | null {
  const object = readObject(value, path, PROPOSAL_FIELDS, errors);
  if (object === null) {
    return null;
  }
  const idPath = fieldPath(path, 'id');
  const id = readPlain(object.id, idPath, errors);
  claimId(seenIds, id, idPath, errors);
  return {
    id,
    who: readText(object.who, fieldPath(path, 'who'), errors),
    label: readText(object.label, fieldPath(path, 'label'), errors),
    source: readText(object.source, fieldPath(path, 'source'), errors),
    diagram: readOptional(
      object.diagram,
      fieldPath(path, 'diagram'),
      errors,
      readDiagram,
    ),
  };
}

// A stage; its cells are checked against `proposalIds` unless that is null,
// when the proposals did not read clean.
function readStage(
  value: unknown,
  path: string,
  errors: FieldError[],
  proposalIds: readonly string[] | null,
): CompareStage | null {
  const object = readObject(value, path, STAGE_FIELDS, errors);
  if (object === null) {
    return null;
  }
  return {
    name: readText(object.name, fieldPath(path, 'name'), errors),
    cells: readCells(
      object.cells,
      fieldPath(path, 'cells'),
      errors,
      proposalIds,
    ),
    verdict: readMember(VERDICTS)(
      object.verdict,
      fieldPath(path, 'verdict'),
      errors,
    ),
    note: readOptional(object.note, fieldPath(path, 'note'), errors, readText),
  };
}

// A text cell per proposal id: a missing id is an error at the path its cell
// would have, and a key naming no proposal an error at its own path.
function readCells(
  value: unknown,
  path: string,
  errors: FieldError[],
  proposalIds: readonly string[] | null,
): Record<string, ExplainText> {
  if (!isJsonObject(value)) {
    errors.push({
      path,
      message: value === undefined ? 'is required' : 'must be an object',
    });
    return {};
  }
  const cells: Record<string, ExplainText> = {};
  for (const [key, cell] of Object.entries(value)) {
    const cellPath = fieldPath(path, key);
    if (proposalIds !== null && !proposalIds.includes(key)) {
      errors.push({ path: cellPath, message: 'names no proposal' });
      continue;
    }
    cells[key] = readText(cell, cellPath, errors);
  }
  for (const id of proposalIds ?? []) {
    if (!Object.hasOwn(value, id)) {
      errors.push({ path: fieldPath(path, id), message: 'is required' });
    }
  }
  return cells;
}
