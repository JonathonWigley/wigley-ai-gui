import { errorText } from '../../../../shared/error-text';
import type {
  TourLinesRequest,
  TourStatus,
  TourStatusRequest,
} from '../../contract';
import type { FenceDrawn } from '../fence-view';
import type { ExplainParts } from '../layout/explain-parts';
import { type TourData, tourInput } from '../layout/inputs';
import type { TourModel } from '../model/tour';
import { drawView, type ViewDraw } from '../view-draw';

// The tour's git reads: its status against its branch, and one stop's lines.
export interface TourReads {
  status(request: TourStatusRequest): Promise<TourStatus>;
  lines(request: TourLinesRequest): Promise<string[] | null>;
}

// `reads` with a cache of `lines` answers for as long as the wrapper lives: a
// commit's file text never changes, so a request read once reads no git again.
// A null answer or a rejection is dropped from the cache once it settles, so
// the next request asks again. `status` is never cached: the branch moves.
export function createTourReads(reads: TourReads): TourReads {
  const lines = new Map<string, Promise<string[] | null>>();
  return {
    status: (request) => reads.status(request),
    lines(request) {
      const key = `${request.repo}|${request.commit}|${request.path}|${request.start}|${request.end}`;
      const cached = lines.get(key);
      if (cached !== undefined) {
        return cached;
      }
      const read = reads.lines(request);
      lines.set(key, read);
      void read.then(
        (answer) => {
          if (answer === null) {
            lines.delete(key);
          }
        },
        () => lines.delete(key),
      );
      return read;
    },
  };
}

// A change tour, drawn loading at once. It reads its status, then every stop's
// lines at once — a `removed` stop's at `base` — and draws again on the status
// and once every stop's lines have settled. A rejected status reads as
// unreachable, a rejected stop's lines as null; nothing reads or draws after
// the dispose.
export function createTourView(
  host: HTMLElement,
  model: TourModel,
  parts: Pick<ExplainParts, 'tour'>,
  reads: TourReads,
): FenceDrawn {
  let data: TourData = {
    status: 'loading',
    lines: model.stops.map(() => 'loading'),
  };
  const view = drawView(() => parts.tour(host, tourInput(model, data)));
  void readTour(model, reads, view, (next) => {
    data = next;
    view.redraw();
  });
  return view;
}

async function readTour(
  model: TourModel,
  reads: TourReads,
  view: ViewDraw,
  show: (data: TourData) => void,
): Promise<void> {
  const { repo, branch, base, commit, stops } = model;
  const status = await reads
    .status({ repo, branch, base, commit })
    .catch((error: unknown): TourStatus => ({
      state: 'unreachable',
      reason: `the app could not ask git: ${errorText(error)}`,
    }));
  if (view.isDisposed) {
    return;
  }
  if (status.state === 'unreachable') {
    show({ status, lines: stops.map(() => null) });
    return;
  }
  show({ status, lines: stops.map(() => 'loading') });
  const lines = await Promise.all(
    stops.map((stop) =>
      reads
        .lines({
          repo,
          commit: stop.kind === 'removed' ? base : commit,
          path: stop.path,
          start: stop.start,
          end: stop.end,
        })
        .catch(() => null),
    ),
  );
  if (view.isDisposed) {
    return;
  }
  show({ status, lines });
}
