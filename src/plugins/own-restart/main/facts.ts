import type { RestartPlan, UsageAgentEvent } from '../../../contracts/agent';
import {
  type BoardRow,
  type Claim,
  claimTargetText,
} from '../../board/contract';
import type { RestartFacts } from '../../chat/contract';
import type { RowForm } from '../../forms/contract';
import {
  type Initiative,
  type ManagersState,
  needsYou,
} from '../../managers/contract';
import type { SessionFlow } from '../../workflow/contract';
import type { CarryRole, DecideFacts, LiveFacts } from './carry-over';
import type { NoteState } from './note-state';

export interface DecideInput {
  event: DecideFacts['event'];
  text: DecideFacts['text'];
  now: number;
  row: string;
  facts: RestartFacts;
  plan: RestartPlan;
  usage: UsageAgentEvent | null;
  startTokens: number | null;
  coldSendTokens: number;
  flow: SessionFlow | null;
  forms: readonly RowForm[];
  managers: ManagersState;
  note: NoteState | null;
}

export interface LiveInput {
  row: string;
  facts: RestartFacts;
  forms: readonly RowForm[];
  managers: ManagersState;
  transcripts: ReadonlyMap<string, string | null>;
  configDir: string;
  extraFolders: readonly string[];
  flows: ReadonlyMap<string, SessionFlow>;
  initiatives: ReadonlyMap<string, readonly Initiative[]>;
  domains: readonly string[];
  board: readonly BoardRow[];
}

type BoardRowsById = ReadonlyMap<string, BoardRow>;

export function decideFacts(input: DecideInput): DecideFacts {
  const { facts, plan, usage, note } = input;
  return {
    version: 1,
    event: input.event,
    now: input.now,
    row: input.row,
    role: carryRoleOf(input.row, input.managers),
    tier: plan.tier,
    contextTokens: usage?.contextTokens ?? null,
    startTokens: input.startTokens,
    cacheExpiresAt: usage?.cacheExpiresAt ?? null,
    cacheLifetimeSeconds: usage?.cacheLifetimeSeconds ?? null,
    sizes: plan.sizes,
    coldSendTokens: input.coldSendTokens,
    busy: facts.busy,
    workflow: input.flow === null ? null : shownStepOf(input.flow),
    openForms: input.forms.filter(({ state }) => state !== 'finished').length,
    scheduledRun: facts.isUnattended,
    noteReady: note?.isReady ?? false,
    noteFailures: note?.failures ?? 0,
    text: input.text,
  };
}

export function liveFacts(input: LiveInput): LiveFacts {
  const { row, facts, managers } = input;
  const role = carryRoleOf(row, managers);
  const isManager = role === 'manager';
  const boardRows = new Map(input.board.map((each) => [each.rowId, each]));
  const flow = input.flows.get(row);
  const ownInitiatives = isManager ? (input.initiatives.get(row) ?? []) : [];
  return {
    version: 1,
    row,
    title: facts.title,
    role,
    manager: managerOf(row, managers, boardRows),
    cards: cardsLinkedTo(row, input.initiatives),
    ledgers: isManager ? input.domains : [],
    workflow: flow === undefined ? null : liveWorkflowOf(flow, boardRows),
    forms: input.forms,
    approvals: facts.approvals.map(({ roundId, action }) => ({
      roundId,
      action,
    })),
    claims: (boardRows.get(row)?.claims ?? []).map(claimLine),
    workers: workersOf(row, managers, input.flows, boardRows),
    needsUser: ownInitiatives
      .filter(needsYou)
      .map(({ id, title, text }) => `${id}: ${title ?? text}`),
    hosts: facts.hosts.map((id) => ({
      id,
      transcript: input.transcripts.get(id) ?? '',
    })),
    configDir: input.configDir,
    cwd: facts.projectDir,
    directories: [
      facts.projectDir,
      ...input.extraFolders.filter((folder) => folder !== facts.projectDir),
    ],
  };
}

export function carryRoleOf(rowId: string, managers: ManagersState): CarryRole {
  if (Object.hasOwn(managers.managers, rowId)) {
    return 'manager';
  }
  return Object.hasOwn(managers.workers, rowId) ? 'worker' : 'none';
}

function shownStepOf(flow: SessionFlow): { flow: string; step: string } {
  const { workflow, stage } = flow.base ?? flow;
  return { flow: workflow, step: stage };
}

function liveWorkflowOf(
  flow: SessionFlow,
  boardRows: BoardRowsById,
): LiveFacts['workflow'] {
  const reviewer = flow.review?.state === 'held' ? flow.review.reviewer : null;
  return {
    ...shownStepOf(flow),
    planFolder: flow.plan?.dir ?? null,
    heldFor: reviewer === null ? null : titleOf(reviewer, boardRows),
  };
}

function managerOf(
  row: string,
  managers: ManagersState,
  boardRows: BoardRowsById,
): LiveFacts['manager'] {
  if (!Object.hasOwn(managers.workers, row)) {
    return null;
  }
  const managerRow = managers.workers[row];
  return { title: titleOf(managerRow, boardRows), row: managerRow };
}

function cardsLinkedTo(
  row: string,
  initiatives: ReadonlyMap<string, readonly Initiative[]>,
): string[] {
  const linked = [...initiatives.values()]
    .flat()
    .filter(({ rows }) => rows.includes(row))
    .map(({ id }) => id);
  return [...new Set(linked)];
}

function workersOf(
  row: string,
  managers: ManagersState,
  flows: ReadonlyMap<string, SessionFlow>,
  boardRows: BoardRowsById,
): LiveFacts['workers'] {
  return Object.entries(managers.workers)
    .filter(([, managerRow]) => managerRow === row)
    .map(([worker]) => {
      const flow = flows.get(worker);
      const tasks = flow?.checklist ?? [];
      return {
        title: titleOf(worker, boardRows),
        row: worker,
        step: flow === undefined ? null : shownStepOf(flow).step,
        tasksDone: tasks.filter(({ done }) => done).length,
        tasksTotal: tasks.length,
        state: boardRows.get(worker)?.state ?? 'gone',
      };
    });
}

function titleOf(rowId: string, boardRows: BoardRowsById): string {
  return boardRows.get(rowId)?.title ?? rowId;
}

function claimLine({ target, reason }: Claim): string {
  const targetText = claimTargetText(target);
  return reason.trim() === '' ? targetText : `${targetText} — ${reason}`;
}
