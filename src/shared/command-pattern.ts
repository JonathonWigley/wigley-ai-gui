import type { CommandPattern } from '../contracts/contributions';
import { isNonEmptyString, type JsonObject } from './json';

// The `program`, `words` and `valueFlags` of an `auri.json` command pattern
// at `at`, `valueFlags` filled with `[]`, with a reason in `reasons` for each
// field that is not a program name, a non-empty list of words, or a list of
// flags. A reader adds its own fields on top.
export function commandPatternOf(
  record: JsonObject,
  at: string,
  reasons: string[],
): CommandPattern {
  const { program, words, valueFlags } = record;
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
  return {
    program: String(program),
    words: isWordList ? (words as string[]) : [],
    valueFlags: isFlagList ? ((valueFlags as string[] | undefined) ?? []) : [],
  };
}

export function isFlag(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('-');
}
