import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { SendRequest, SendResult } from '../../mailbox/contract';
import type { BoardFeed } from './board-feed';
import type { Claims } from './claims';

const SENDER_PLUGIN = 'board';

// What an overlap rests on: another row's claim, or another row's uncommitted
// file, its path `/`-separated below `root`, the clone holding it.
export type ConflictSource =
  | { readonly claimId: string }
  | {
      readonly touch: {
        readonly rowId: string;
        readonly root: string;
        readonly path: string;
      };
    };

export interface ConflictSender {
  // Sends `claim-conflict` to the one manager both rows work for, once per
  // pair and source while the source lives. `rowIds` starts with the asking
  // row. Never rejects.
  overlap(
    rowIds: readonly [string, string],
    target: string,
    source: ConflictSource,
  ): Promise<void>;
}

// `workers` is `managers.everyRow`'s worker → manager map; `title` the board's
// title rule.
export interface ConflictSenderDeps {
  send(request: SendRequest): Promise<SendResult>;
  readonly claims: Pick<Claims, 'live'>;
  readonly feed: Pick<BoardFeed, 'uncommittedByOthers'>;
  workers(): Readonly<Record<string, string>>;
  title(rowId: string): string;
  readonly log: PluginLog;
}

// A conflict sent, or being sent, and the row whose view of the feed tells
// whether a touch source still lives.
interface SentConflict {
  readonly askerRowId: string;
  readonly source: ConflictSource;
}

export function createConflictSender(deps: ConflictSenderDeps): ConflictSender {
  // Set before the send starts, so a call during it finds the key.
  const sent = new Map<string, SentConflict>();

  const forgetEnded = async (): Promise<void> => {
    const liveClaimIds = new Set(
      (await deps.claims.live(null)).map((claim) => claim.id),
    );
    for (const [key, conflict] of sent) {
      if (!isSourceLive(conflict, liveClaimIds, deps.feed)) {
        sent.delete(key);
      }
    }
  };

  return {
    async overlap(rowIds, target, source) {
      const manager = commonManager(deps.workers(), rowIds);
      if (manager === null) {
        return;
      }
      const conflict: SentConflict = { askerRowId: rowIds[0], source };
      const key = conflictKey(rowIds, source);
      let failure: string | null = null;
      try {
        await forgetEnded();
        if (sent.has(key)) {
          return;
        }
        sent.set(key, conflict);
        const result = await deps.send(
          conflictRequest(manager, rowIds, target, deps.title),
        );
        failure = result.ok ? null : result.refusal;
      } catch (error) {
        failure = errorText(error);
      }
      if (failure !== null) {
        if (sent.get(key) === conflict) {
          sent.delete(key);
        }
        deps.log(`claim-conflict not sent to ${manager}: ${failure}`);
      }
    },
  };
}

// The manager both rows are workers of; null when either has none or they
// differ.
function commonManager(
  workers: Readonly<Record<string, string>>,
  [first, second]: readonly [string, string],
): string | null {
  const manager = workers[first];
  return manager !== undefined && workers[second] === manager ? manager : null;
}

function conflictKey(
  rowIds: readonly [string, string],
  source: ConflictSource,
): string {
  const pair = [...rowIds].toSorted().join('\n');
  const sourceText =
    'claimId' in source
      ? `claim:${source.claimId}`
      : `touch:${source.touch.root}\n${source.touch.path}`;
  return `${pair}\n${sourceText}`;
}

function isSourceLive(
  { askerRowId, source }: SentConflict,
  liveClaimIds: ReadonlySet<string>,
  feed: Pick<BoardFeed, 'uncommittedByOthers'>,
): boolean {
  if ('claimId' in source) {
    return liveClaimIds.has(source.claimId);
  }
  return feed
    .uncommittedByOthers(
      askerRowId,
      source.touch.root,
      [source.touch.path],
      'exact',
    )
    .some((touch) => touch.rowId === source.touch.rowId);
}

function conflictRequest(
  manager: string,
  rowIds: readonly [string, string],
  target: string,
  title: (rowId: string) => string,
): SendRequest {
  const [first, second] = rowIds;
  return {
    from: { app: SENDER_PLUGIN },
    to: [manager],
    kind: 'claim-conflict',
    body: `"${title(first)}" and "${title(second)}" overlap on ${target}.`,
    refs: [],
    important: false,
    replyTo: null,
    forwardOf: null,
    answerBy: null,
    onNoAnswer: null,
    key: null,
    data: { kind: 'claim-conflict', rowIds: [first, second], target },
  };
}
