import type { LabelsContribution } from '../../../contracts/contributions';
import { isJsonObject, isNonEmptyString } from '../../../shared/json';
import type { FeatureReader } from '../../contributions/contract';

// A path from `~`, from the root, or from a drive letter and its separator;
// a drive-relative path (`C:x`) resolves against that drive's working folder,
// so it is not one.
const ROOTED_PATH = /^(~[\\/]|[\\/]|[A-Za-z]:[\\/])/;

// The `labels` section of `auri.json`: the `script` the app runs with Python,
// a path from `/` or `~` left unexpanded, with every other key dropped.
export const labelsReader: FeatureReader<LabelsContribution> = {
  label: 'Labels',
  read(section) {
    if (!isJsonObject(section)) {
      return { ok: false, reasons: ['"labels" is not an object'] };
    }
    const { script } = section;
    if (!(isNonEmptyString(script) && ROOTED_PATH.test(script))) {
      return { ok: false, reasons: ['script: not a path from / or ~'] };
    }
    return { ok: true, value: { script } };
  },
};
