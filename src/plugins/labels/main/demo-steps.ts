import type { Disposable } from '../../../contracts/disposable';
import type { MainServices } from '../../../contracts/plugin';
import type {
  LabelCounts,
  LabelsCriterion,
  LabelsExampleRow,
  LabelsExampleView,
  LabelValue,
} from '../contract';
import { type DocTrialCli, DocTrialRefusal } from './doc-trial-cli';
import {
  type LabelsSampleCriterion,
  type LabelsSampleExample,
  type LabelsSampleRow,
  type LabelsSampleState,
  labelsSampleState,
} from './selftest-fixture';

// `holdSample` makes main read and write through `cli` until its dispose.
export interface LabelsDemoMainDeps {
  holdSample(cli: DocTrialCli): Disposable;
}

// The Labels step's main half: main serves the sample from memory for the
// step's length, whatever binds Labels.
export function registerDemoSteps(
  services: MainServices,
  deps: LabelsDemoMainDeps,
): Disposable {
  return services.demoSteps.register({
    id: 'labels.mode',
    async enter() {
      const hold = deps.holdSample(sampleDocTrialCli());
      return { sessions: {}, dispose: () => hold.dispose() };
    },
  });
}

const SAMPLE_AT = '2026-12-01T10:00:00Z';

// A `DocTrialCli` over the fixture's sample suite in memory, with the fake
// doc-trial's rules: its writes change its memory only, and `criteria()`
// names no folder to watch.
export function sampleDocTrialCli(): DocTrialCli {
  const state = labelsSampleState();
  const criterionOf = (id: string): LabelsSampleCriterion => {
    const found = state.criteria.find((criterion) => criterion.id === id);
    if (found === undefined) {
      throw new DocTrialRefusal(`sample doc-trial: no criterion ${id}`);
    }
    return found;
  };
  const exampleOf = (id: string, criterion?: string): LabelsSampleExample => {
    const found = state.examples.find(
      (example) =>
        example.id === id &&
        (criterion === undefined || example.criterion === criterion),
    );
    if (found === undefined) {
      throw new DocTrialRefusal(`sample doc-trial: no example ${id}`);
    }
    return found;
  };
  return {
    async criteria() {
      return {
        watch: [],
        need: state.need,
        criteria: state.criteria.map((criterion) =>
          criterionSummary(state, criterion),
        ),
      };
    },
    async examples(criterion) {
      criterionOf(criterion);
      return state.examples
        .filter((example) => example.criterion === criterion)
        .map(exampleRow)
        .sort((a, b) => (a.id < b.id ? -1 : 1));
    },
    async show(criterion, example) {
      const { id, body } = criterionOf(criterion);
      return exampleView({ id, body }, exampleOf(example, criterion));
    },
    async label(criterion, example, value, note) {
      criterionOf(criterion);
      const target = exampleOf(example, criterion);
      if (value !== 'undo') {
        target.rows.push({ value, note, at: SAMPLE_AT, stale: false });
        return;
      }
      if (currentRow(target) === null) {
        throw new DocTrialRefusal(
          `sample doc-trial: nothing to undo for ${example}`,
        );
      }
      const before = target.rows.at(-2);
      target.rows.push(
        before === undefined
          ? { value: 'clear', note: '', at: SAMPLE_AT, stale: false }
          : { ...before, at: SAMPLE_AT },
      );
    },
    async setDropped(example, reason) {
      exampleOf(example).dropped = reason;
    },
  };
}

type CurrentRow = Omit<LabelsSampleRow, 'value'> & { value: LabelValue };

// The example's last row; null with none, or when it is `clear`.
function currentRow(example: LabelsSampleExample): CurrentRow | null {
  const last = example.rows.at(-1);
  if (last === undefined || last.value === 'clear') {
    return null;
  }
  return { ...last, value: last.value };
}

function criterionSummary(
  state: LabelsSampleState,
  criterion: LabelsSampleCriterion,
): LabelsCriterion {
  const { base } = criterion;
  const pool = { ...base.pool };
  const labels: { test: LabelCounts; dev: LabelCounts } = {
    test: { ...base.labels.test },
    dev: { ...base.labels.dev },
  };
  let { stale } = base;
  let dropped = 0;
  for (const example of state.examples) {
    if (example.criterion !== criterion.id) {
      continue;
    }
    if (example.dropped !== null) {
      dropped += 1;
      continue;
    }
    pool[example.split] += 1;
    const row = currentRow(example);
    if (row?.stale === true) {
      stale += 1;
    } else if (row !== null) {
      labels[example.split][row.value] += 1;
    }
  }
  return {
    id: criterion.id,
    pool,
    labels,
    stale,
    dropped,
    calibration: null,
  };
}

function exampleRow(example: LabelsSampleExample): LabelsExampleRow {
  const row = currentRow(example);
  return {
    id: example.id,
    private: example.private,
    split: example.split,
    label: row?.value ?? null,
    stale: row?.stale ?? false,
    dropped: example.dropped,
    task: example.task.split('\n')[0],
  };
}

function exampleView(
  criterion: { id: string; body: string },
  example: LabelsSampleExample,
): LabelsExampleView {
  const row = currentRow(example);
  return {
    criterion,
    example: {
      id: example.id,
      private: example.private,
      split: example.split,
      dropped: example.dropped,
      task: example.task,
    },
    text: `TASK:\n${example.task}\n\nRECORD:\n${example.record}`,
    label:
      row === null
        ? null
        : { value: row.value, note: row.note, at: row.at, stale: row.stale },
  };
}
