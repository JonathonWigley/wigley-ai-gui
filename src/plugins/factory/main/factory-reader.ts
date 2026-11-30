import type { FactoryContribution } from '../../../contracts/contributions';
import { isJsonObject, isNonEmptyString } from '../../../shared/json';
import type { FeatureReader } from '../../contributions/contract';

// The text in a strategy's `apply` that the decisions file's absolute path replaces.
export const DECISIONS_PLACEHOLDER = '{decisions}';

// A Windows drive (`C:`) or a leading separator.
const ABSOLUTE_PATH = /^([\\/]|[A-Za-z]:)/;

function reportReasons(report: unknown): string[] {
  if (!isNonEmptyString(report)) {
    return ['report: not a non-empty string'];
  }
  const isAbsolute = ABSOLUTE_PATH.test(report);
  const isFromHome = report.startsWith('~');
  const climbsOut = report.split(/[\\/]/).includes('..');
  return isAbsolute || isFromHome || climbsOut
    ? ['report: not a path inside the plugin']
    : [];
}

function applyReasons(apply: unknown): string[] {
  if (!isNonEmptyString(apply)) {
    return ['apply: not a non-empty string'];
  }
  const parts = apply.split(DECISIONS_PLACEHOLDER);
  const placeholderCount = parts.length - 1;
  const reasons =
    placeholderCount === 1
      ? []
      : [
          `apply: holds ${DECISIONS_PLACEHOLDER} ${placeholderCount} times, not once`,
        ];
  const hasTextBefore = parts[0].trim() !== '';
  if (placeholderCount > 0 && !hasTextBefore) {
    reasons.push(`apply: has no text before ${DECISIONS_PLACEHOLDER}`);
  }
  return reasons;
}

// The `factory` section of `auri.json`: its `label`, `report`, `apply` and `folder`, with every other key dropped.
export const factoryReader: FeatureReader<FactoryContribution> = {
  label: 'Factory',
  read(section) {
    if (!isJsonObject(section)) {
      return { ok: false, reasons: ['"factory" is not an object'] };
    }
    const { label, report, apply, folder } = section;
    const reasons = [...reportReasons(report), ...applyReasons(apply)];
    if (!isNonEmptyString(folder)) {
      reasons.push('folder: not a non-empty string');
    }
    if (label !== undefined && typeof label !== 'string') {
      reasons.push('label: not a string');
    }
    if (reasons.length > 0) {
      return { ok: false, reasons };
    }
    // Every reason above is empty, so each field holds the type its check read.
    const value: FactoryContribution = {
      report: report as string,
      apply: apply as string,
      folder: folder as string,
    };
    return {
      ok: true,
      value: typeof label === 'string' ? { label, ...value } : value,
    };
  },
};
