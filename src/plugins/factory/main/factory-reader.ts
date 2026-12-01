import type { FactoryContribution } from '../../../contracts/contributions';
import { isJsonObject, isNonEmptyString } from '../../../shared/json';
import { placeholderReasons } from '../../../shared/placeholder-reasons';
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

// The `factory` section of `auri.json`: its `label`, `report`, `apply` and `folder`, with every other key dropped.
export const factoryReader: FeatureReader<FactoryContribution> = {
  label: 'Factory',
  read(section) {
    if (!isJsonObject(section)) {
      return { ok: false, reasons: ['"factory" is not an object'] };
    }
    const { label, report, apply, folder } = section;
    const reasons = [
      ...reportReasons(report),
      ...placeholderReasons('apply', apply, DECISIONS_PLACEHOLDER),
    ];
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
