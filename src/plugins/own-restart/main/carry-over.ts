import type { ModelTierName } from '../../../contracts/agent';
import type { RandomUuid } from '../../../contracts/ambient';
import type { Files } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import type { ProgramCandidate } from '../../../contracts/platform';
import type { ProcessRunner } from '../../../contracts/processes';
import { errorText, exitText } from '../../../shared/error-text';
import {
  isJsonObject,
  isStringArray,
  type JsonObject,
  parsedObject,
} from '../../../shared/json';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import type { RowForm } from '../../forms/contract';

const CONTRACT_VERSION = 1;
const DECIDE_TIMEOUT_MS = 2_000;
const NOTE_PROMPT_TIMEOUT_MS = 2_000;
const NOTE_TIMEOUT_MS = 5_000;
const BUILD_TIMEOUT_MS = 60_000;

export type CarryRole = 'worker' | 'manager' | 'none';

export interface Verdict {
  action: 'none' | 'note' | 'compact';
  reason: string;
  checkAt: number | null;
}

export interface CarriedApproval {
  roundId: string | null;
  action: string;
}

export interface BuiltText {
  text: string;
  path: string;
  number: number;
  tokens: number;
  unread: readonly string[];
  approvals: readonly CarriedApproval[];
}

export interface DecideFacts {
  version: 1;
  event: 'rest' | 'send' | 'restart';
  now: number;
  row: string;
  role: CarryRole;
  tier: ModelTierName | 'unplaced';
  contextTokens: number | null;
  startTokens: number | null;
  cacheExpiresAt: number | null;
  cacheLifetimeSeconds: number | null;
  sizes: Readonly<Record<ModelTierName | 'unplaced', number>>;
  coldSendTokens: number;
  busy: {
    turn: boolean;
    subagents: number;
    background: number;
    pendingPrompt: boolean;
  };
  workflow: { flow: string; step: string } | null;
  openForms: number;
  scheduledRun: boolean;
  noteReady: boolean;
  noteFailures: number;
  text: 'slash' | 'plain' | null;
}

export interface LiveFacts {
  version: 1;
  row: string;
  role: CarryRole;
  ledgers: readonly string[];
  workflow: {
    flow: string;
    step: string;
    planFolder: string | null;
    heldFor: string | null;
  } | null;
  forms: readonly RowForm[];
  approvals: readonly CarriedApproval[];
  claims: readonly string[];
  workers: readonly {
    title: string;
    step: string | null;
    tasksDone: number;
    tasksTotal: number;
    state: string;
  }[];
  needsUser: readonly string[];
  hosts: readonly { id: string; transcript: string }[];
  configDir: string;
  cwd: string;
}

export type OnFailed = (why: string) => void;

export interface CarryOver {
  decide(facts: DecideFacts): Promise<Verdict | null>;
  notePrompt(role: CarryRole, onFailed: OnFailed): Promise<string | null>;
  checkNote(
    live: LiveFacts,
    note: string,
    onFailed: OnFailed,
  ): Promise<boolean>;
  build(live: LiveFacts, onFailed: OnFailed): Promise<BuiltText | null>;
  isMissing(): boolean;
}

export interface CarryOverDeps {
  processes: Pick<ProcessRunner, 'resolveProgram' | 'run'>;
  files: Pick<Files, 'makeFolder' | 'writePrivate' | 'removeFolder'>;
  tempFolders: readonly string[];
  dataFolder: string;
  paths: Paths;
  randomUuid: RandomUuid;
  log: PluginLog;
}

type Subcommand = 'decide' | 'note-prompt' | 'note' | 'build';

export function createCarryOver(deps: CarryOverDeps): CarryOver {
  let isProgramMissing = false;

  const findProgram = async (): Promise<ProgramCandidate | null> => {
    if (isProgramMissing) {
      return null;
    }
    const program = await deps.processes.resolveProgram('carry-over');
    if (program === null && !isProgramMissing) {
      isProgramMissing = true;
      deps.log(
        `${programNotFoundMessage('carry-over')}; own restart is off until the app starts again`,
      );
    }
    return program;
  };

  const attempt = async <T>(
    subcommand: Subcommand,
    onFailed: OnFailed | null,
    work: (program: ProgramCandidate) => Promise<T>,
  ): Promise<T | null> => {
    try {
      const program = await findProgram();
      if (program === null) {
        onFailed?.(programNotFoundMessage('carry-over'));
        return null;
      }
      return await work(program);
    } catch (error) {
      const why = `carry-over ${subcommand} failed: ${errorText(error)}`;
      deps.log(why);
      onFailed?.(why);
      return null;
    }
  };

  const withLiveFile = async <T>(
    live: LiveFacts,
    work: (livePath: string) => Promise<T>,
  ): Promise<T> => {
    const folder = deps.paths.join(
      deps.tempFolders.at(0) ?? deps.dataFolder,
      `own-restart-${deps.randomUuid()}`,
    );
    const livePath = deps.paths.join(folder, 'live.json');
    try {
      await deps.files.makeFolder(folder);
      await deps.files.writePrivate(livePath, JSON.stringify(live));
      return await work(livePath);
    } finally {
      await removeLiveFolder(deps, folder);
    }
  };

  return {
    decide: (facts) =>
      attempt('decide', null, async (program) =>
        verdictOf(
          await outputOf(deps.processes, program, ['decide'], {
            timeoutMs: DECIDE_TIMEOUT_MS,
            input: JSON.stringify(facts),
          }),
        ),
      ),
    notePrompt: (role, onFailed) =>
      attempt('note-prompt', onFailed, async (program) => {
        const prompt = await outputOf(
          deps.processes,
          program,
          ['note-prompt', '--role', role],
          { timeoutMs: NOTE_PROMPT_TIMEOUT_MS },
        );
        if (prompt.trim() === '') {
          throw new Error('its answer is blank');
        }
        return prompt;
      }),
    async checkNote(live, note, onFailed) {
      const isAccepted = await attempt('note', onFailed, (program) =>
        withLiveFile(live, async (livePath) => {
          await outputOf(
            deps.processes,
            program,
            ['note', '--live', livePath],
            { timeoutMs: NOTE_TIMEOUT_MS, input: note },
          );
          return true;
        }),
      );
      return isAccepted === true;
    },
    async build(live, onFailed) {
      const built = await attempt('build', onFailed, (program) =>
        withLiveFile(live, async (livePath) =>
          builtTextOf(
            await outputOf(
              deps.processes,
              program,
              ['build', '--live', livePath],
              { timeoutMs: BUILD_TIMEOUT_MS },
            ),
          ),
        ),
      );
      if (built !== null && built.unread.length > 0) {
        deps.log(`carry-over build could not read: ${built.unread.join('; ')}`);
      }
      return built;
    },
    isMissing: () => isProgramMissing,
  };
}

async function removeLiveFolder(
  deps: Pick<CarryOverDeps, 'files' | 'log'>,
  folder: string,
): Promise<void> {
  try {
    await deps.files.removeFolder(folder);
  } catch (error) {
    deps.log(`${folder} not removed: ${errorText(error)}`);
  }
}

async function outputOf(
  processes: Pick<ProcessRunner, 'run'>,
  program: ProgramCandidate,
  args: readonly string[],
  options: { timeoutMs: number; input?: string },
): Promise<string> {
  const result = await processes.run(
    program.command,
    [...program.args, ...args],
    options,
  );
  if (result.timedOut || result.code !== 0) {
    throw new Error(exitText(result));
  }
  return result.stdout;
}

function requireField(isGood: boolean, field: string): asserts isGood {
  if (!isGood) {
    throw new Error(`its answer has a wrong ${field}`);
  }
}

function answerOf(stdout: string): JsonObject {
  const answer = parsedObject(stdout);
  if (answer === null) {
    throw new Error('its answer is not a JSON object');
  }
  requireField(answer.version === CONTRACT_VERSION, 'version');
  return answer;
}

function verdictOf(stdout: string): Verdict {
  const { action, reason, checkAt } = answerOf(stdout);
  requireField(isVerdictAction(action), 'action');
  requireField(typeof reason === 'string', 'reason');
  requireField(checkAt === null || isFiniteNumber(checkAt), 'checkAt');
  return { action, reason, checkAt };
}

function builtTextOf(stdout: string): BuiltText {
  const { text, path, number, tokens, unread, approvals } = answerOf(stdout);
  requireField(isFilledString(text), 'text');
  requireField(isFilledString(path), 'path');
  requireField(isFiniteNumber(number), 'number');
  requireField(isFiniteNumber(tokens), 'tokens');
  requireField(isStringArray(unread), 'unread');
  requireField(isCarriedApprovals(approvals), 'approvals');
  return {
    text,
    path,
    number,
    tokens,
    unread,
    approvals: approvals.map(({ roundId, action }) => ({ roundId, action })),
  };
}

function isVerdictAction(value: unknown): value is Verdict['action'] {
  return value === 'none' || value === 'note' || value === 'compact';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isFilledString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isCarriedApprovals(value: unknown): value is CarriedApproval[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        isJsonObject(item) &&
        (item.roundId === null || typeof item.roundId === 'string') &&
        typeof item.action === 'string',
    )
  );
}
