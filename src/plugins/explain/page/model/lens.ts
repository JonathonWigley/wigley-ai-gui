import { membersOf } from '../../../../shared/members-of';
import type { FieldError, ParseResult } from './parse-result';
import {
  type ExplainText,
  fieldPath,
  parseBody,
  type Read,
  readAsOf,
  readFlag,
  readList,
  readObject,
  readOptional,
  readOptionalList,
  readOptionalMember,
  readPlain,
  readRequiredVisual,
  readSources,
  readText,
  readTracked,
  readVisual,
  type Source,
  type Visual,
  type VisualField,
} from './shared';

// `take-theirs` adopts another owner's version as it is; `lift-default` is the
// same plan with one of the lens's `defaults` lifted.
export type OptionKind = 'option' | 'take-theirs' | 'lift-default';

export interface LensOwner {
  who: ExplainText;
  owns: ExplainText;
}

// One constraint or one default, with where it comes from.
export interface LensFact {
  text: ExplainText;
  source: ExplainText;
}

// One setting an approval writes; `reset` marks a value put back to a default.
export interface SettingChange {
  setting: string;
  before: string;
  after: string;
  reset: boolean;
}

export interface LensToday {
  summary: ExplainText;
  visual: Visual | null;
  caption: ExplainText | null;
}

export interface LensOption {
  title: ExplainText;
  summary: ExplainText;
  gets: ExplainText[];
  costs: ExplainText[];
  why: ExplainText;
  recommended: boolean;
  kind: OptionKind;
  visual: Visual;
  caption: ExplainText | null;
  changes: SettingChange[];
}

export interface LensModel {
  eyebrow: ExplainText;
  title: ExplainText;
  problem: ExplainText;
  why: ExplainText;
  owners: LensOwner[];
  constraints: LensFact[];
  defaults: LensFact[];
  today: LensToday | null;
  options: LensOption[];
  sources: Source[];
  asOf: string;
}

const OPTION_KINDS = membersOf({
  option: true,
  'take-theirs': true,
  'lift-default': true,
} satisfies Record<OptionKind, true>);

const LENS_FIELDS = membersOf({
  eyebrow: true,
  title: true,
  problem: true,
  why: true,
  owners: true,
  constraints: true,
  defaults: true,
  today: true,
  options: true,
  sources: true,
  asOf: true,
} satisfies Record<keyof LensModel, true>);

const OWNER_FIELDS = membersOf({
  who: true,
  owns: true,
} satisfies Record<keyof LensOwner, true>);

const FACT_FIELDS = membersOf({
  text: true,
  source: true,
} satisfies Record<keyof LensFact, true>);

const CHANGE_FIELDS = membersOf({
  setting: true,
  before: true,
  after: true,
  reset: true,
} satisfies Record<keyof SettingChange, true>);

const TODAY_FIELDS = membersOf({
  summary: true,
  caption: true,
  diagram: true,
  image: true,
} satisfies Record<Exclude<keyof LensToday, 'visual'> | VisualField, true>);

const OPTION_FIELDS = membersOf({
  title: true,
  summary: true,
  gets: true,
  costs: true,
  why: true,
  recommended: true,
  kind: true,
  caption: true,
  changes: true,
  diagram: true,
  image: true,
} satisfies Record<Exclude<keyof LensOption, 'visual'> | VisualField, true>);

// The lists an option's `kind` names: each null when it did not read clean,
// so its own errors stand alone.
interface OptionTargets {
  owners: LensOwner[] | null;
  defaults: LensFact[] | null;
}

// An `explain-lens` block's body.
export function parseLens(source: string): ParseResult<LensModel> {
  return parseBody(source, readLens);
}

const readLens: Read<LensModel | null> = (value, path, errors) => {
  const body = readObject(value, path, LENS_FIELDS, errors);
  if (body === null) {
    return null;
  }
  const at = (key: string) => fieldPath(path, key);
  const owners = readTracked(errors, () =>
    readOptionalList(body.owners, at('owners'), errors, readOwner),
  );
  const constraints = readOptionalList(
    body.constraints,
    at('constraints'),
    errors,
    readFact,
  );
  const defaults = readTracked(errors, () =>
    readOptionalList(body.defaults, at('defaults'), errors, readFact),
  );
  const targets: OptionTargets = {
    owners: owners.isClean ? owners.value : null,
    defaults: defaults.isClean ? defaults.value : null,
  };
  return {
    eyebrow: readText(body.eyebrow, at('eyebrow'), errors),
    title: readText(body.title, at('title'), errors),
    problem: readText(body.problem, at('problem'), errors),
    why: readText(body.why, at('why'), errors),
    owners: owners.value,
    constraints,
    defaults: defaults.value,
    today: readOptional(body.today, at('today'), errors, readToday),
    options: readOptions(body.options, at('options'), errors, targets),
    sources: readSources(body.sources, at('sources'), errors),
    asOf: readAsOf(body.asOf, at('asOf'), errors),
  };
};

const readOwner: Read<LensOwner | null> = (value, path, errors) => {
  const object = readObject(value, path, OWNER_FIELDS, errors);
  if (object === null) {
    return null;
  }
  return {
    who: readText(object.who, fieldPath(path, 'who'), errors),
    owns: readText(object.owns, fieldPath(path, 'owns'), errors),
  };
};

const readFact: Read<LensFact | null> = (value, path, errors) => {
  const object = readObject(value, path, FACT_FIELDS, errors);
  if (object === null) {
    return null;
  }
  return {
    text: readText(object.text, fieldPath(path, 'text'), errors),
    source: readText(object.source, fieldPath(path, 'source'), errors),
  };
};

const readToday: Read<LensToday | null> = (value, path, errors) => {
  const object = readObject(value, path, TODAY_FIELDS, errors);
  if (object === null) {
    return null;
  }
  return {
    summary: readText(object.summary, fieldPath(path, 'summary'), errors),
    visual: readVisual(object, path, errors),
    caption: readOptional(
      object.caption,
      fieldPath(path, 'caption'),
      errors,
      readText,
    ),
  };
};

// Two or more options, exactly one of them recommended.
function readOptions(
  value: unknown,
  path: string,
  errors: FieldError[],
  targets: OptionTargets,
): LensOption[] {
  const options = readList(value, path, errors, 2, (item, itemAt) =>
    readOption(item, itemAt, errors, targets),
  );
  const recommendedCount = options.filter(
    (option) => option.recommended,
  ).length;
  if (Array.isArray(value) && recommendedCount !== 1) {
    errors.push({
      path,
      message: `must recommend exactly one option, not ${recommendedCount}`,
    });
  }
  return options;
}

function readOption(
  value: unknown,
  path: string,
  errors: FieldError[],
  targets: OptionTargets,
): LensOption | null {
  const object = readObject(value, path, OPTION_FIELDS, errors);
  if (object === null) {
    return null;
  }
  const at = (key: string) => fieldPath(path, key);
  const kind = readOptionalMember(OPTION_KINDS, 'option')(
    object.kind,
    at('kind'),
    errors,
  );
  requireKindTarget(kind, targets, at('kind'), errors);
  return {
    title: readText(object.title, at('title'), errors),
    summary: readText(object.summary, at('summary'), errors),
    gets: readList(object.gets, at('gets'), errors, 0, readText),
    costs: readList(object.costs, at('costs'), errors, 0, readText),
    why: readText(object.why, at('why'), errors),
    recommended: readFlag(object.recommended, at('recommended'), errors),
    kind,
    visual: readRequiredVisual(object, path, errors),
    caption: readOptional(object.caption, at('caption'), errors, readText),
    changes: readOptionalList(
      object.changes,
      at('changes'),
      errors,
      readChange,
    ),
  };
}

// Adds an error at `path` when `kind` names a list the lens leaves empty: a
// `take-theirs` option needs `owners`, a `lift-default` one `defaults`.
function requireKindTarget(
  kind: OptionKind,
  targets: OptionTargets,
  path: string,
  errors: FieldError[],
) {
  const isTakeTheirsWithNoOwners =
    kind === 'take-theirs' && targets.owners?.length === 0;
  const isLiftDefaultWithNoDefaults =
    kind === 'lift-default' && targets.defaults?.length === 0;
  if (isTakeTheirsWithNoOwners) {
    errors.push({ path, message: 'take-theirs needs owners' });
  }
  if (isLiftDefaultWithNoDefaults) {
    errors.push({ path, message: 'lift-default needs defaults' });
  }
}

const readChange: Read<SettingChange | null> = (value, path, errors) => {
  const object = readObject(value, path, CHANGE_FIELDS, errors);
  if (object === null) {
    return null;
  }
  return {
    setting: readPlain(object.setting, fieldPath(path, 'setting'), errors),
    before: readPlain(object.before, fieldPath(path, 'before'), errors),
    after: readPlain(object.after, fieldPath(path, 'after'), errors),
    reset: readFlag(object.reset, fieldPath(path, 'reset'), errors),
  };
};
