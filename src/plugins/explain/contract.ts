import type { ChannelShape } from '../../contracts/plugin';

// A change tour's stamp: the clone at `repo` (a full path), the local branch
// the work is on, and the `base` and `commit` the diff runs between.
export interface TourStatusRequest {
  repo: string;
  branch: string;
  base: string;
  commit: string;
}

// `no-branch`: `commit` and `base` resolve but the local branch does not, so
// the code shows and staleness is unknown. `commitsPast` counts the commits the
// branch holds that `commit` does not.
export type TourStatus =
  | { state: 'current'; size: DiffSize }
  | { state: 'behind'; commitsPast: number; size: DiffSize }
  | { state: 'no-branch'; size: DiffSize }
  | { state: 'unreachable'; reason: string };

// The diff from `base` to `commit`: files changed, lines added and removed.
export interface DiffSize {
  files: number;
  added: number;
  removed: number;
}

// One stop's lines: `start` to `end` of `path` at `commit`, 1-based and
// inclusive.
export interface TourLinesRequest {
  repo: string;
  commit: string;
  path: string;
  start: number;
  end: number;
}

// `sampleTour` stamps the app's own clone, for the preview and the demo; null
// when the app runs from no clone.
export interface ExplainChannel extends ChannelShape {
  invoke: {
    tourStatus(request: TourStatusRequest): Promise<TourStatus>;
    tourLines(request: TourLinesRequest): Promise<string[] | null>;
    sampleTour(): Promise<TourStatusRequest | null>;
  };
  messages: Record<string, never>;
}
