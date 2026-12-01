// The Labels plugin's slot, its channel between its parts, and the order rule
// both parts read. The `labels.state` slot holds criterion ids, counts, the
// status and the problem line, and never an example's text: any agent session
// can read a slot through `read_state` and sends what it reads to its model
// provider. Example rows and the judge's text travel only over `LabelsChannel`.

import type { ChannelShape } from '../../contracts/plugin';
import type { SlotKey } from '../../contracts/state';

// An answer: yes, no, or not applicable.
export type LabelValue = 'yes' | 'no' | 'na';

export interface LabelCounts {
  yes: number;
  no: number;
  na: number;
}

// One criterion of the suite: its pool of examples per split, its current
// labels per split, how many labels are stale and how many examples dropped,
// and its newest calibration, null before any.
export interface LabelsCriterion {
  id: string;
  pool: { test: number; dev: number };
  labels: { test: LabelCounts; dev: LabelCounts };
  stale: number;
  dropped: number;
  calibration: { decisive: boolean; judgeModel: string; at: string } | null;
}

// One example cut for a criterion, as the examples pane lists it: `label` is
// its current label, null for none; `dropped` the drop's reason, null when
// kept; `task` the first line of its task, redacted.
export interface LabelsExampleRow {
  id: string;
  private: boolean;
  split: 'test' | 'dev';
  label: LabelValue | null;
  stale: boolean;
  dropped: string | null;
  task: string;
}

// One example as the judge reads it for one criterion: the criterion's body,
// the example's whole task, the judge's `text`, and its current label.
export interface LabelsExampleView {
  criterion: { id: string; body: string };
  example: {
    id: string;
    private: boolean;
    split: 'test' | 'dev';
    dropped: string | null;
    task: string;
  };
  text: string;
  label: { value: LabelValue; note: string; at: string; stale: boolean } | null;
}

// `unbound` while no strategy is picked, with the pick's problem; `loading`
// until a binding's first read ends; `ready` after a read; `refused` after a
// read that failed, with its problem, keeping this binding's last ready
// `need` and `criteria`. `criteria` is in calibrating order, closest first.
export interface LabelsState {
  status: 'unbound' | 'loading' | 'ready' | 'refused';
  problem: string | null;
  need: number;
  criteria: LabelsCriterion[];
}

export const labelsStateSlot: SlotKey<LabelsState, 'main', 'labels'> = {
  id: 'labels.state',
  process: 'main',
  kind: 'value',
};

export type LabelsWriteResult = { ok: true } | { ok: false; problem: string };

// The page's calls into main, and main's `changed`, sent after a watched
// change or a write, on which the page asks again. The writes are channel
// calls only the page makes, never commands, so no session can write a label
// through `run_command`. `undo` names the example it stepped back, or the one
// it failed on, null when nothing was undone.
export interface LabelsChannel extends ChannelShape {
  invoke: {
    examples(criterion: string): Promise<LabelsExampleRow[]>;
    show(criterion: string, example: string): Promise<LabelsExampleView>;
    answer(
      criterion: string,
      example: string,
      value: LabelValue,
      note: string,
    ): Promise<LabelsWriteResult>;
    undo(): Promise<
      LabelsWriteResult & { criterion: string | null; example: string | null }
    >;
    drop(example: string, reason: string): Promise<LabelsWriteResult>;
    undrop(example: string): Promise<LabelsWriteResult>;
  };
  messages: { changed: Record<string, never> };
}

// How many test-split answers a criterion still lacks to calibrate: the yes
// and the no answers it is short of `need`, each counted down to 0.
export function distanceToCalibrate(
  criterion: LabelsCriterion,
  need: number,
): number {
  const { yes, no } = criterion.labels.test;
  return Math.max(0, need - yes) + Math.max(0, need - no);
}
