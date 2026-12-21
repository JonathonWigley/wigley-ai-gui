import type { PluginLog } from '../../../contracts/log';
import type { ProgramCandidate } from '../../../contracts/platform';
import type {
  HandOffItem,
  PresenterSection,
} from '../../../contracts/presenter-route';
import type {
  ProcessResult,
  ProcessRunner,
} from '../../../contracts/processes';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText, exitText, isStoppedRun } from '../../../shared/error-text';

const HEADING = 'Decisions:';
const RUN_TIMEOUT_MS = 4000;
const MAX_RUNS_IN_FLIGHT = 6;
const SEARCH_LIMIT = 3;
const MAX_SEARCH_WORDS = 40;
const DECISION_POINTS = 100;
const INPUT_ERROR_EXIT = 2;
// The stderr `decision search` prints, with exit 2, when every word is a stopword or a single letter.
const NO_SEARCH_WORDS = 'decision: no search words';
const CITED_ID = /^(?:([a-z0-9-]+)\/)?(D\d+)$/;
const UNREADABLE_OUTPUT = 'output is not a JSON array of decision records';

// The fields of a `decision show --json` record the section reads.
interface DecisionRecord {
  id: string;
  domain: string;
  key: string;
  decision: string;
}

// One `decision search --json` hit: its record and the score it ranks by.
interface SearchHit {
  record: DecisionRecord;
  score: number;
}

// A search hit placed in the merge: the root-first index of the domain whose run found it, and its rank in that run.
interface PlacedHit extends SearchHit {
  domainIndex: number;
  rank: number;
}

type DecisionVerb = 'show' | 'search';

// What one `decision` run read: its records, or a failure with the text to log, null for one logged as nothing.
type RunRead<T> =
  | { kind: 'read'; records: readonly T[] }
  | { kind: 'failed'; text: string | null };

export interface DecisionSectionDeps {
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  log: PluginLog;
  // The manager row's domains, root first; `[]` for a row with none, or a demo manager.
  domainsOf(rowId: string): readonly string[];
  // The domain's parent; null for a root or an unknown domain.
  parentOf(domain: string): string | null;
}

// The `Decisions:` section of a manager's form hand-off: per item, the decisions it cites, then its best search hits.
export function createDecisionSection(
  deps: DecisionSectionDeps,
): PresenterSection {
  const { processes, log } = deps;
  return {
    heading: HEADING,
    async lines(event, items, signal) {
      const domains = deps.domainsOf(event.presentIn);
      if (domains.length === 0) {
        return [];
      }
      const program = await processes.resolveProgram('decision');
      if (program === null) {
        return [];
      }
      const logged = new Set<string>();
      const pooled = createRunPool(MAX_RUNS_IN_FLIGHT);
      const read = <T>(
        verb: DecisionVerb,
        domain: string,
        args: readonly string[],
        recordOf: (value: unknown) => T | null,
      ): Promise<readonly T[]> =>
        pooled(() =>
          runDecision(processes, program, verb, args, signal, recordOf),
        ).then((run) => {
          if (run.kind === 'read') {
            return run.records;
          }
          const runName = `decision ${verb} ${domain}`;
          if (run.text !== null && !logged.has(runName)) {
            logged.add(runName);
            log(`${runName} failed: ${run.text}`);
          }
          return [];
        });
      const citesDecision = items.some((item) =>
        item.cited.some((citedId) => CITED_ID.test(citedId)),
      );
      // A domain whose parent is searched too needs only its own records: the parent's search finds the rest.
      const isParentSearched = (domain: string): boolean => {
        const parent = deps.parentOf(domain);
        return parent !== null && domains.includes(parent);
      };
      const shows = domains.map((domain) =>
        citesDecision
          ? read('show', domain, ['show', domain, '--json'], decisionRecordOf)
          : Promise.resolve([]),
      );
      const searches = items.map((item) => {
        const words = searchWordsOf(item);
        return domains.map((domain) =>
          words.length === 0
            ? Promise.resolve([])
            : read(
                'search',
                domain,
                [
                  'search',
                  domain,
                  ...(isParentSearched(domain) ? ['--own'] : []),
                  '--limit',
                  String(SEARCH_LIMIT),
                  '--json',
                  '--',
                  ...words,
                ],
                searchHitOf,
              ),
        );
      });
      const shown = await Promise.all(shows);
      const hits = await Promise.all(
        searches.map((itemSearches) => Promise.all(itemSearches)),
      );
      return items.flatMap((item, index) =>
        itemLines(
          item,
          citedRecords(item.cited, domains, shown),
          mergedHits(hits[index]),
        ),
      );
    },
  };
}

// Runs `task`s with at most `limit` in flight, the rest waiting in call order.
function createRunPool(
  limit: number,
): <T>(task: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= limit) {
      await new Promise<void>((start) => waiting.push(start));
    }
    running += 1;
    try {
      return await task();
    } finally {
      running -= 1;
      waiting.shift()?.();
    }
  };
}

// One `decision <args>` run read as a JSON array of records; a non-zero exit, a timeout, a failed run or unreadable
// output fails it, and a search of only stopwords or a run the signal stopped fails it with nothing to log.
async function runDecision<T>(
  processes: Pick<ProcessRunner, 'run'>,
  program: ProgramCandidate,
  verb: DecisionVerb,
  args: readonly string[],
  signal: AbortSignal,
  recordOf: (value: unknown) => T | null,
): Promise<RunRead<T>> {
  let result: ProcessResult;
  try {
    result = await processes.run(program.command, [...program.args, ...args], {
      timeoutMs: RUN_TIMEOUT_MS,
      signal,
    });
  } catch (error) {
    return {
      kind: 'failed',
      text: isStoppedRun(error) ? null : errorText(error),
    };
  }
  const isOnlyStopwords =
    verb === 'search' &&
    !result.timedOut &&
    result.code === INPUT_ERROR_EXIT &&
    result.stderr.startsWith(NO_SEARCH_WORDS);
  if (isOnlyStopwords) {
    return { kind: 'failed', text: null };
  }
  if (result.timedOut || result.code !== 0) {
    return { kind: 'failed', text: exitText(result) };
  }
  const records = recordsOf(result.stdout, recordOf);
  return records === null
    ? { kind: 'failed', text: UNREADABLE_OUTPUT }
    : { kind: 'read', records };
}

// Each element of the JSON array `stdout` holds, read by `recordOf`; null when `stdout` is not a JSON array or an
// element does not read.
function recordsOf<T>(
  stdout: string,
  recordOf: (value: unknown) => T | null,
): T[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) {
    return null;
  }
  const records: T[] = [];
  for (const value of parsed) {
    const record = recordOf(value);
    if (record === null) {
      return null;
    }
    records.push(record);
  }
  return records;
}

function decisionRecordOf(value: unknown): DecisionRecord | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const { id, domain, key, decision } = value as Record<string, unknown>;
  const hasFields =
    typeof id === 'string' &&
    typeof domain === 'string' &&
    typeof key === 'string' &&
    typeof decision === 'string';
  return hasFields ? { id, domain, key, decision } : null;
}

function searchHitOf(value: unknown): SearchHit | null {
  const record = decisionRecordOf(value);
  if (record === null) {
    return null;
  }
  const { score } = value as Record<string, unknown>;
  return typeof score === 'number' ? { record, score } : null;
}

function searchWordsOf(item: HandOffItem): string[] {
  return item.text
    .split(/\s+/)
    .filter((word) => word !== '')
    .slice(0, MAX_SEARCH_WORDS);
}

// The record each cited decision id names, in cited order: `<domain>/D<n>` the record of that domain in any `show`
// result, a bare `D<n>` the first domain's own record in root-first order; an id found nowhere, or not a decision id,
// is left out.
function citedRecords(
  cited: readonly string[],
  domains: readonly string[],
  shown: readonly (readonly DecisionRecord[])[],
): DecisionRecord[] {
  const records: DecisionRecord[] = [];
  for (const citedId of cited) {
    const match = CITED_ID.exec(citedId);
    if (match === null) {
      continue;
    }
    const [, qualifier, id] = match;
    const found =
      qualifier === undefined
        ? domains
            .map((domain, index) =>
              shown[index].find(
                (record) => record.domain === domain && record.id === id,
              ),
            )
            .find((record) => record !== undefined)
        : shown
            .flat()
            .find((record) => record.domain === qualifier && record.id === id);
    if (found !== undefined) {
      records.push(found);
    }
  }
  return records;
}

// Every domain's hits as one list: score descending, then root-first domain order, then each run's own rank.
function mergedHits(
  domainHits: readonly (readonly SearchHit[])[],
): PlacedHit[] {
  return domainHits
    .flatMap((hits, domainIndex) =>
      hits.map((hit, rank) => ({ ...hit, domainIndex, rank })),
    )
    .toSorted(
      (a, b) =>
        b.score - a.score || a.domainIndex - b.domainIndex || a.rank - b.rank,
    );
}

// The item's lines: each cited record, then search hits not yet shown until `SEARCH_LIMIT` of them; each record once.
function itemLines(
  item: HandOffItem,
  cited: readonly DecisionRecord[],
  hits: readonly PlacedHit[],
): string[] {
  const shownKeys = new Set<string>();
  const lines: string[] = [];
  const show = (record: DecisionRecord): boolean => {
    const recordKey = shownId(record);
    if (shownKeys.has(recordKey)) {
      return false;
    }
    shownKeys.add(recordKey);
    lines.push(decisionLine(item, record));
    return true;
  };
  for (const record of cited) {
    show(record);
  }
  let searchShown = 0;
  for (const hit of hits) {
    if (searchShown === SEARCH_LIMIT) {
      break;
    }
    if (show(hit.record)) {
      searchShown += 1;
    }
  }
  return lines;
}

function shownId(record: DecisionRecord): string {
  return `${record.domain}/${record.id}`;
}

function decisionLine(item: HandOffItem, record: DecisionRecord): string {
  const decision = cutToCodePoints(
    record.decision.replace(/\r\n|\r|\n/g, ' '),
    DECISION_POINTS,
  );
  return `- ${item.label}: ${shownId(record)} [${record.key}] ${decision}`;
}
