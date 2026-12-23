import type { Clock } from '../../../contracts/ambient';
import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import type { KeyedSlotWriter } from '../../../contracts/state';
import { errorText } from '../../../shared/error-text';
import { isJsonObject, isStringArray } from '../../../shared/json';
import {
  CHECKLIST_WORKFLOW_ID,
  type ChecklistItem,
  type DeclaredWorkflow,
  isBusy,
  type RunStart,
  type SessionFlow,
  type StageReview,
  type WorkflowId,
} from '../contract';
import { newFlow } from '../flow';

export const FLOWS_FILE = 'flows.json';

// The open sessions' flows, and every flow saved in `flows.json`, keyed by
// host session id (a restored row may open under a new row id). `load` reads the file
// once; a flow read from it runs no turn and no subagent, has `turnCut` set
// when it was saved with it or with either running, holds no task ledger
// read (the file never holds one), no step report and no fact of a turn (the
// file holds neither), takes the new flow's value for each field it
// lacks, holds no `runStart` when the saved one is of another shape, and sits
// on the Checklist flow, keeping only its checklist, its `runStart` and running
// state, when it was saved with no workflow or on a retired level id.
// A flow saved on any other workflow keeps it, registered or not, until
// `retire` moves every saved flow whose workflow id it says yes for to the
// Checklist flow the same way, under the save time it has. No flow's
// base is saved: every flow opens with none, and its setter sets it again.
// `put`, `putKeepingSavedAt`, `rekey`, `carry`, `drop`, `open`, `forgetFlows`, a
// `retire` that moves a flow and a `dropCopies` that deleted an entry each write
// the whole file, one write after another in call order; a write that
// fails is logged and the next change writes again. `flushed` resolves once
// every write asked so far has settled, so a store stopped before a restart
// leaves the file current for the next store's `load`. `rekey`, `carry`,
// `put`, `putKeepingSavedAt`, `drop` and `dropCopies` ignore a session the
// store does not hold. A saved entry no open session took stays in the file,
// apart from the copies of an open session that `carry` left. An open session's flow
// sits in the `flows` slot, keyed by session id, and only there: each change sets
// or deletes that session's key. The file is the truth across a restart, so
// creating a store deletes every key the slot still holds.
export interface FlowStore {
  load(): Promise<void>;
  retire(isRetired: (workflowId: string) => boolean): void;
  // Open sessions only.
  get(sessionId: string): SessionFlow | null;
  // The host session id the session's flow is held under now; null for a
  // session the store does not hold.
  hostIdOf(sessionId: string): string | null;
  // When `put` last stamped the session's flow, epoch ms: a replayed event at
  // or before it is already in the flow. 0 for a flow never stamped or a session
  // the store does not hold. An entry saved without the time reads as the load's.
  savedAtOf(sessionId: string): number;
  // Open sessions' flows, in `open` order.
  all(): SessionFlow[];
  // The saved flow for `hostSessionId` with the call's `sessionId` and
  // `projectDir`, or a new flow when none is saved.
  open(
    sessionId: string,
    hostSessionId: string,
    projectDir: string,
  ): SessionFlow;
  // Moves the session's saved key to its new host session id (a clear).
  rekey(sessionId: string, hostSessionId: string): void;
  carry(
    sessionId: string,
    hostSessionId: string,
  ): { restoredReloadsDue: readonly string[] | null };
  dropCopies(sessionId: string): void;
  // Holds the flow and stamps its save time.
  put(flow: SessionFlow): void;
  // Holds the flow under the save time it has: a change that says nothing of
  // what the session's log has reached.
  putKeepingSavedAt(flow: SessionFlow): void;
  // Forgets the session's flow and its saved entries.
  drop(sessionId: string): void;
  // Forgets every flow in `projectDir`, open and saved alike; returns the
  // session ids of the open ones forgotten.
  forgetFlows(projectDir: string): string[];
  // Resolves once every write asked so far has settled, written or logged.
  flushed(): Promise<void>;
}

interface SavedFlow {
  flow: SessionFlow;
  savedAt: number;
}

// A flow as `flows.json` holds it, with no base and none of the turn's step
// report and facts: a file written before the Checklist flow saves a flow of no
// workflow as null, and `runStart` is checked only as the flow loads.
type FileFlow = Omit<
  SessionFlow,
  'workflow' | 'base' | 'runStart' | 'stepReportedInTurn' | 'turnFacts'
> & {
  workflow: WorkflowId | null;
  runStart?: unknown;
};

// `savedAt` is left out of a file written before the field.
interface SavedEntry {
  hostSessionId: string;
  flow: FileFlow;
  savedAt?: number;
}

// `files` is workflow's data folder.
export function createFlowStore(deps: {
  flows: KeyedSlotWriter<SessionFlow>;
  files: Files;
  log: PluginLog;
  paths: Paths;
  clock: Clock;
}): FlowStore {
  const { flows, files, log, paths, clock } = deps;
  // Every entry `flows.json` holds, open sessions' included, by host id.
  const saved = new Map<string, SavedFlow>();
  // Each open session's host session id, in `open` order.
  const opened = new Map<string, string>();
  let lastWrite: Promise<void> = Promise.resolve();

  for (const sessionId of flows.all().keys()) {
    flows.delete(sessionId);
  }

  const write = () => {
    const entries: SavedEntry[] = [...saved].map(
      ([hostSessionId, { flow, savedAt }]) => ({
        hostSessionId,
        flow: fileFlowOf(flow),
        savedAt,
      }),
    );
    const text = JSON.stringify({ flows: entries }, null, 2);
    lastWrite = lastWrite
      .then(() => files.write(FLOWS_FILE, text))
      .catch((error: unknown) => {
        log(`${FLOWS_FILE} not written: ${errorText(error)}`);
      });
  };

  const hold = (
    sessionId: string,
    hostSessionId: string,
    flow: SessionFlow,
    savedAt: number,
  ) => {
    opened.set(sessionId, hostSessionId);
    saved.set(hostSessionId, { flow, savedAt });
    flows.set(sessionId, flow);
  };

  const savedAtOfHost = (hostSessionId: string) =>
    saved.get(hostSessionId)?.savedAt ?? 0;

  const copyHostsOf = (sessionId: string): string[] => {
    const heldHostId = opened.get(sessionId);
    return [...saved].flatMap(([hostSessionId, { flow }]) =>
      hostSessionId !== heldHostId && flow.sessionId === sessionId
        ? [hostSessionId]
        : [],
    );
  };

  const deleteCopies = (sessionId: string): boolean => {
    const copyHosts = copyHostsOf(sessionId);
    for (const hostSessionId of copyHosts) {
      saved.delete(hostSessionId);
    }
    return copyHosts.length > 0;
  };

  const putAt = (
    flow: SessionFlow,
    savedAt: (hostSessionId: string) => number,
  ) => {
    const hostSessionId = opened.get(flow.sessionId);
    if (hostSessionId === undefined) {
      return;
    }
    hold(flow.sessionId, hostSessionId, flow, savedAt(hostSessionId));
    write();
  };

  return {
    async load() {
      const text = await readIfPresent(files, FLOWS_FILE);
      if (text === null) {
        return;
      }
      const entries = parseFlowsFile(text);
      if (entries === null) {
        log(`${FLOWS_FILE} unreadable; starting with no flows`);
        return;
      }
      for (const { hostSessionId, flow, savedAt } of entries) {
        const loaded = loadedFlow(flow);
        saved.set(hostSessionId, {
          flow: {
            ...loaded,
            turnCut: loaded.turnCut || isBusy(loaded),
            turnRunning: false,
            turnStartedAt: null,
            runningSubagents: [],
            stepReportedInTurn: false,
            turnFacts: [],
          },
          savedAt: savedAt ?? clock.now(),
        });
      }
    },
    retire(isRetired) {
      let isMoved = false;
      for (const [hostSessionId, { flow, savedAt }] of saved) {
        if (isRetired(flow.workflow)) {
          saved.set(hostSessionId, { flow: onChecklistFlow(flow), savedAt });
          isMoved = true;
        }
      }
      if (isMoved) {
        write();
      }
    },
    get: (sessionId) =>
      opened.has(sessionId) ? (flows.get(sessionId) ?? null) : null,
    hostIdOf: (sessionId) => opened.get(sessionId) ?? null,
    savedAtOf(sessionId) {
      const hostSessionId = opened.get(sessionId);
      return hostSessionId === undefined ? 0 : savedAtOfHost(hostSessionId);
    },
    all: () => [...opened.keys()].flatMap((id) => flows.get(id) ?? []),
    open(sessionId, hostSessionId, projectDir) {
      const savedFlow = saved.get(hostSessionId)?.flow;
      const flow =
        savedFlow === undefined
          ? newFlow(sessionId, projectDir)
          : { ...savedFlow, sessionId, projectDir, base: null };
      hold(sessionId, hostSessionId, flow, savedAtOfHost(hostSessionId));
      write();
      return flow;
    },
    rekey(sessionId, hostSessionId) {
      const heldHostId = opened.get(sessionId);
      const flow = flows.get(sessionId);
      if (heldHostId === undefined || flow === undefined) {
        return;
      }
      const savedAt = savedAtOfHost(heldHostId);
      saved.delete(heldHostId);
      hold(sessionId, hostSessionId, flow, savedAt);
      write();
    },
    carry(sessionId, hostSessionId) {
      const heldHostId = opened.get(sessionId);
      const flow = flows.get(sessionId);
      if (heldHostId === undefined || flow === undefined) {
        return { restoredReloadsDue: null };
      }
      const savedAt = savedAtOfHost(heldHostId);
      const isUndo = copyHostsOf(sessionId).includes(hostSessionId);
      const copy = isUndo ? saved.get(hostSessionId) : undefined;
      if (isUndo) {
        saved.delete(heldHostId);
      }
      hold(sessionId, hostSessionId, flow, savedAt);
      write();
      return { restoredReloadsDue: copy?.flow.reloadsDue ?? null };
    },
    dropCopies(sessionId) {
      if (opened.has(sessionId) && deleteCopies(sessionId)) {
        write();
      }
    },
    put: (flow) => putAt(flow, () => clock.now()),
    putKeepingSavedAt: (flow) => putAt(flow, savedAtOfHost),
    drop(sessionId) {
      const hostSessionId = opened.get(sessionId);
      if (hostSessionId === undefined) {
        return;
      }
      deleteCopies(sessionId);
      opened.delete(sessionId);
      saved.delete(hostSessionId);
      flows.delete(sessionId);
      write();
    },
    forgetFlows(projectDir) {
      const inFolder = (flow: SessionFlow) =>
        paths.samePath(flow.projectDir, projectDir);
      const forgotten: string[] = [];
      for (const [sessionId, hostSessionId] of opened) {
        const flow = flows.get(sessionId);
        if (flow !== undefined && inFolder(flow)) {
          opened.delete(sessionId);
          saved.delete(hostSessionId);
          flows.delete(sessionId);
          forgotten.push(sessionId);
        }
      }
      for (const [hostSessionId, { flow }] of saved) {
        if (inFolder(flow)) {
          saved.delete(hostSessionId);
        }
      }
      write();
      return forgotten;
    },
    flushed: () => lastWrite,
  };
}

function fileFlowOf(flow: SessionFlow): FileFlow {
  const {
    base: _base,
    stepReportedInTurn: _stepReportedInTurn,
    turnFacts: _turnFacts,
    ...fields
  } = flow;
  return { ...fields, taskLedger: null };
}

// A saved flow with the new flow's value for each field a file written before
// that field lacks, without the `state`, `missedLevel` and `settledTaskIds`
// fields a file written before their removal holds or a `base` a file may
// carry, with a `runStart` of another shape as null (its switch is not
// written), and a flow saved with no workflow or on an id of
// `RETIRED_WORKFLOW_IDS` on the Checklist flow.
function loadedFlow(saved: FileFlow): SessionFlow {
  const {
    state: _removedState,
    missedLevel: _removedMissedLevel,
    settledTaskIds: _removedSettledTaskIds,
    base: _base,
    workflow,
    runStart,
    ...fields
  } = saved as FileFlow & {
    state?: unknown;
    missedLevel?: unknown;
    settledTaskIds?: unknown;
    base?: unknown;
  };
  const flow: SessionFlow = {
    ...newFlow(saved.sessionId, saved.projectDir),
    ...fields,
    workflow: workflow ?? CHECKLIST_WORKFLOW_ID,
    taskLedger: null,
    runStart: isRunStart(runStart) ? runStart : null,
  };
  return workflow === null || RETIRED_WORKFLOW_IDS.has(workflow)
    ? onChecklistFlow(flow)
    : flow;
}

// The level plugins' ids from before declared workflows: no installed plugin
// can hold them, so their runs start over. Any other unregistered id may come
// back (a refused `auri.json`, a plugin reinstalled, a late `addWorkflow`)
// unless `isDroppedWorkflow` says its plugin dropped it.
// A one-release bridge: remove once saved flows have moved off them.
const RETIRED_WORKFLOW_IDS: ReadonlySet<string> = new Set([
  'workflow-spike',
  'workflow-small',
  'workflow-medium',
  'workflow-large',
]);

export function isDroppedWorkflow(
  workflowId: string,
  declared: readonly Pick<DeclaredWorkflow, 'id' | 'pluginName'>[],
): boolean {
  const colon = workflowId.indexOf(':');
  if (colon === -1) {
    return false;
  }
  const pluginName = workflowId.slice(0, colon);
  return (
    declared.some((entry) => entry.pluginName === pluginName) &&
    !declared.some((entry) => entry.id === workflowId)
  );
}

// A new Checklist flow with `flow`'s checklist, `runStart` and running state:
// an unwritten switch still needs writing.
function onChecklistFlow(flow: SessionFlow): SessionFlow {
  return {
    ...newFlow(flow.sessionId, flow.projectDir),
    checklist: flow.checklist,
    runStart: flow.runStart,
    checklistReported: flow.checklistReported,
    turnRunning: flow.turnRunning,
    runningSubagents: flow.runningSubagents,
    turnCut: flow.turnCut,
  };
}

// The entries of a `flows.json`, checked field by field; null when the text
// is not JSON or not that shape. A field added after the file was written may
// be missing; one present must hold its type.
function parseFlowsFile(text: string): SavedEntry[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isJsonObject(parsed) || !Array.isArray(parsed.flows)) {
    return null;
  }
  const entries: SavedEntry[] = [];
  for (const entry of parsed.flows as unknown[]) {
    const isEntry =
      isJsonObject(entry) &&
      typeof entry.hostSessionId === 'string' &&
      isFileFlow(entry.flow) &&
      (entry.savedAt === undefined || typeof entry.savedAt === 'number');
    if (!isEntry) {
      return null;
    }
    entries.push(entry as unknown as SavedEntry);
  }
  return entries;
}

function isFileFlow(value: unknown): value is FileFlow {
  return (
    isJsonObject(value) &&
    typeof value.sessionId === 'string' &&
    typeof value.projectDir === 'string' &&
    typeof value.stage === 'string' &&
    isStringOrNull(value.workflow) &&
    isStringOrNull(value.movedUpFrom) &&
    (value.checklist === null || isChecklist(value.checklist)) &&
    typeof value.turnRunning === 'boolean' &&
    isStringArray(value.runningSubagents) &&
    isMissingOr(value.turnCut, isBoolean) &&
    isMissingOr(value.unclaimedWork, isBoolean) &&
    isMissingOr(value.turnStartedAt, isNumberOrNull) &&
    isMissingOr(value.checklistReported, isBoolean) &&
    isMissingOr(value.claimedSkills, isStringArray) &&
    isMissingOr(value.reloadsDue, isStringArray) &&
    isMissingOr(value.plan, isObjectOrNull) &&
    isMissingOr(value.counters, isCounters) &&
    isMissingOr(value.enteredFrom, isStringOrNull) &&
    isMissingOr(value.countdownEndsAt, isNumberOrNull) &&
    isMissingOr(value.review, isStageReviewOrNull) &&
    isMissingOr(value.reviewSendBacks, isCounters)
  );
}

function isMissingOr(
  value: unknown,
  check: (value: unknown) => boolean,
): boolean {
  return value === undefined || check(value);
}

function isBoolean(value: unknown): boolean {
  return typeof value === 'boolean';
}

function isObjectOrNull(value: unknown): boolean {
  return value === null || isJsonObject(value);
}

function isNumberOrNull(value: unknown): boolean {
  return value === null || typeof value === 'number';
}

function isRunStart(value: unknown): value is RunStart {
  return (
    isJsonObject(value) &&
    typeof value.seq === 'number' &&
    typeof value.label === 'string' &&
    (value.kind === 'clear' || value.kind === 'workflow') &&
    typeof value.carrySince === 'number' &&
    typeof value.written === 'boolean'
  );
}

// Every flow saves `review: null` until it is held.
function isStageReviewOrNull(value: unknown): boolean {
  return value === null || isStageReview(value);
}

function isStageReview(value: unknown): value is StageReview {
  return (
    isJsonObject(value) &&
    typeof value.stage === 'string' &&
    (value.state === 'held' ||
      value.state === 'revising' ||
      value.state === 'released') &&
    isStringOrNull(value.reviewer) &&
    typeof value.subject === 'string' &&
    typeof value.heldAt === 'number' &&
    (value.handOff === null || isHandOff(value.handOff))
  );
}

function isHandOff(value: unknown): boolean {
  return (
    isJsonObject(value) &&
    typeof value.messageId === 'number' &&
    isNumberOrNull(value.takenInTurn)
  );
}

function isCounters(value: unknown): boolean {
  return (
    isJsonObject(value) &&
    Object.values(value).every((count) => typeof count === 'number')
  );
}

function isChecklist(value: unknown): boolean {
  return Array.isArray(value) && (value as unknown[]).every(isChecklistItem);
}

export function isChecklistItem(value: unknown): value is ChecklistItem {
  return (
    isJsonObject(value) &&
    typeof value.text === 'string' &&
    typeof value.done === 'boolean' &&
    isMissingOr(value.running, isBoolean) &&
    isMissingOr(value.id, isString) &&
    isMissingOr(value.note, isString)
  );
}

function isString(value: unknown): boolean {
  return typeof value === 'string';
}

function isStringOrNull(value: unknown): boolean {
  return value === null || typeof value === 'string';
}
