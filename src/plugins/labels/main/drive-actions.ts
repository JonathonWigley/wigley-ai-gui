import type { DriveHost } from '../../../contracts/plugin';
import { argsObject, nullableStringOr } from '../../../shared/drive-args';

// `seed` writes the fixture's suite again in its first state, drops any
// `bindScript` override and reads it again; `bindScript` binds Labels to
// `script` for the run, or to the unbound state for null, and reads again.
export interface LabelsDriveDeps {
  seed(): Promise<void>;
  bindScript(script: string | null): void;
}

// `labels.seed` and `labels.bindScript`.
export function addDriveActions(drive: DriveHost, deps: LabelsDriveDeps): void {
  drive.add('seed', {
    description:
      "Writes the Labels fixture's suite again in its first state, drops any bindScript override and reads it again. Outside a live run only.",
    args: '{}',
    async run(rawArgs) {
      argsObject(rawArgs);
      await deps.seed();
      return null;
    },
  });
  drive.add('bindScript', {
    description:
      'Binds Labels to another doc-trial script for this run: a path (~ expanded), or null for the unbound state. labels.seed undoes it.',
    args: '{ "script": string | null }',
    async run(rawArgs) {
      const script = nullableStringOr(argsObject(rawArgs), 'script', null);
      deps.bindScript(script);
      return null;
    },
  });
}
