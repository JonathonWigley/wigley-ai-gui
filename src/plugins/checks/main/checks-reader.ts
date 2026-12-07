import type {
  CheckCommand,
  ChecksContribution,
  TestFiles,
} from '../../../contracts/contributions';
import {
  isJsonObject,
  isNonEmptyString,
  type JsonObject,
} from '../../../shared/json';
import type { FeatureReader, Strategy } from '../../contributions/contract';

// The `checks` section's reader: a `commands` and a `testFiles` list, each
// `[]` when absent, each command's `valueFlags` filled with `[]`. Fields
// neither list reads, `projectPathFlag` and `projectPathVariable` among them,
// are dropped.
export const checksReader: FeatureReader<ChecksContribution> = {
  label: 'Checks',
  read(section) {
    if (!isJsonObject(section)) {
      return { ok: false, reasons: ['"checks" is not an object'] };
    }
    const reasons: string[] = [];
    const commands = recordsOf(
      section.commands,
      'commands',
      'command patterns',
      reasons,
    ).map((record, index) =>
      checkCommandOf(record, `commands[${index}]`, reasons),
    );
    const testFiles = recordsOf(
      section.testFiles,
      'testFiles',
      'test files',
      reasons,
    ).map((record, index) =>
      testFilesOf(record, `testFiles[${index}]`, reasons),
    );
    if (reasons.length > 0) {
      return { ok: false, reasons };
    }
    return { ok: true, value: { commands, testFiles } };
  },
};

// Every strategy's `commands` and `testFiles`, concatenated in source order.
export function mergedChecks(
  strategies: readonly Strategy<ChecksContribution>[],
): ChecksContribution {
  return {
    commands: strategies.flatMap(({ value }) => value.commands),
    testFiles: strategies.flatMap(({ value }) => value.testFiles),
  };
}

// The objects of an optional list; `[]` when absent.
function recordsOf(
  value: unknown,
  list: string,
  itemsName: string,
  reasons: string[],
): JsonObject[] {
  if (value === undefined) {
    return [];
  }
  const isRecordList = Array.isArray(value) && value.every(isJsonObject);
  if (!isRecordList) {
    reasons.push(`${list}: not a list of ${itemsName}`);
    return [];
  }
  return value as JsonObject[];
}

function checkCommandOf(
  record: JsonObject,
  at: string,
  reasons: string[],
): CheckCommand {
  const { kind, repo, paths, whole, program, words, valueFlags } = record;
  if (!isNonEmptyString(kind)) {
    reasons.push(`${at}.kind: not a non-empty string`);
  }
  if (repo !== undefined && !isNonEmptyString(repo)) {
    reasons.push(`${at}.repo: not a non-empty string`);
  }
  const checkedPaths =
    paths === undefined
      ? undefined
      : nonEmptyStringsOf(paths, `${at}.paths`, reasons);
  if (whole !== undefined && typeof whole !== 'boolean') {
    reasons.push(`${at}.whole: not a boolean`);
  }
  const isProgramName = isNonEmptyString(program) && !program.includes('/');
  if (!isProgramName) {
    reasons.push(`${at}.program: not a program name`);
  }
  const isWordList =
    Array.isArray(words) && words.length > 0 && words.every(isNonEmptyString);
  if (!isWordList) {
    reasons.push(`${at}.words: not a list of words`);
  }
  const isFlagList =
    valueFlags === undefined ||
    (Array.isArray(valueFlags) && valueFlags.every(isFlag));
  if (!isFlagList) {
    reasons.push(`${at}.valueFlags: not a list of flags`);
  }
  const command: CheckCommand = {
    kind: String(kind),
    program: String(program),
    words: isWordList ? (words as string[]) : [],
    valueFlags: isFlagList ? ((valueFlags as string[] | undefined) ?? []) : [],
  };
  if (typeof repo === 'string') {
    command.repo = repo;
  }
  if (checkedPaths !== undefined) {
    command.paths = checkedPaths;
  }
  if (typeof whole === 'boolean') {
    command.whole = whole;
  }
  return command;
}

function testFilesOf(
  record: JsonObject,
  at: string,
  reasons: string[],
): TestFiles {
  const { repo, files, skipMarkers } = record;
  if (repo !== undefined && !isNonEmptyString(repo)) {
    reasons.push(`${at}.repo: not a non-empty string`);
  }
  const isFileList = Array.isArray(files) && files.length > 0;
  if (!isFileList) {
    reasons.push(`${at}.files: not a non-empty array`);
  }
  const entry: TestFiles = {
    files: isFileList ? nonEmptyStringsOf(files, `${at}.files`, reasons) : [],
    skipMarkers: nonEmptyStringsOf(skipMarkers, `${at}.skipMarkers`, reasons),
  };
  if (typeof repo === 'string') {
    entry.repo = repo;
  }
  return entry;
}

// The items of `value`, with a reason for `value` when it is not an array and
// one for each item that is not a non-empty string.
function nonEmptyStringsOf(
  value: unknown,
  at: string,
  reasons: string[],
): string[] {
  if (!Array.isArray(value)) {
    reasons.push(`${at}: not an array`);
    return [];
  }
  value.forEach((item, index) => {
    if (!isNonEmptyString(item)) {
      reasons.push(`${at}[${index}]: not a non-empty string`);
    }
  });
  return value.filter(isNonEmptyString);
}

function isFlag(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('-');
}
