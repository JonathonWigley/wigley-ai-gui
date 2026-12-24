import type { Clock, Timers } from '../../../contracts/ambient';
import type { PluginLog } from '../../../contracts/log';
import { appNoteBlock } from '../../../shared/app-note';
import { errorText } from '../../../shared/error-text';
import { formatTokens } from '../../../shared/format-tokens';
import type {
  CarriedStart,
  ChatMainExports,
  NoteOutcome,
  SendGateInput,
  SwapOutcome,
  WaitOutcome,
  WaitVerdict,
} from '../../chat/contract';
import type {
  CarryOver,
  CarryRole,
  DecideFacts,
  LiveFacts,
  Verdict,
} from './carry-over';
import {
  type DecideInput,
  decideFacts,
  type LiveInput,
  liveFacts,
} from './facts';
import type { NoteFailure, NoteStates } from './note-state';

export const GO_ON_TEXT = appNoteBlock(
  'own-restart',
  'Go on with the work from where the text above ends.',
);

const LEAST_TIMER_MS = 1_000;

const SEND: WaitOutcome = { action: 'send' };
const NEXT: WaitOutcome = { action: 'next' };
const TAKEN: WaitOutcome = { action: 'taken' };

export type DecideAsk = Pick<DecideInput, 'event' | 'text'>;

const REST_ASK: DecideAsk = { event: 'rest', text: null };
const RESTART_ASK: DecideAsk = { event: 'restart', text: null };

export interface RowRunsDeps {
  carryOver: CarryOver;
  chat: Pick<ChatMainExports, 'writeNote' | 'swapConversation' | 'compact'>;
  notes: Promise<NoteStates>;
  clock: Clock;
  timers: Timers;
  log: PluginLog;
  isCovered(rowId: string): boolean;
  hasQueued(rowId: string): boolean;
  clearsNext(rowId: string): boolean;
  hostOf(rowId: string): string | null;
  contextTokensOf(hostSessionId: string): number | null;
  decideInput(rowId: string, ask: DecideAsk): Promise<DecideInput>;
  liveInput(rowId: string): Promise<LiveInput>;
}

export interface RowRuns {
  rest(rowId: string): void;
  sendGate(input: SendGateInput): WaitVerdict | null;
  restartGate(row: {
    rowId: string;
    hostSessionId: string;
  }): WaitVerdict | null;
  turnStarted(rowId: string): void;
  messageSent(rowId: string): void;
  turnLost(rowId: string): void;
  compacted(rowId: string): void;
  compactedWhileClosed(rowId: string, at: number): void;
  compactionStarted(rowId: string): void;
  compactionFailed(rowId: string): void;
  processEnded(rowId: string): void;
  gone(rowId: string): void;
  carried(rowId: string, toHostSessionId: string): void;
  stop(): void;
}

interface RowState {
  newest: Run | null;
  timer: number | null;
  noteSettled: Promise<void> | null;
  // A compaction failed or was stopped, and since then no turn has started and
  // no message has gone out.
  compactionFailed: boolean;
  // Whether a message went out since the running compaction was asked for or
  // started; null when none runs.
  sentInCompaction: boolean | null;
  isGone: boolean;
}

interface Run {
  kind: 'rest' | 'gate';
  rowId: string;
  hostSessionId: string;
  row: RowState;
  openChatCall: 'note' | 'swap' | null;
  sawTurnInSwap: boolean;
  whyFailed: string | null;
}

interface Decision {
  facts: DecideFacts;
  verdict: Verdict;
}

type NoteChange = (
  notes: NoteStates,
  rowId: string,
  hostSessionId: string,
) => void;

export function createRowRuns(deps: RowRunsDeps): RowRuns {
  const rows = new Map<string, RowState>();
  let isStopped = false;

  function openRun(
    rowId: string,
    hostSessionId: string,
    kind: Run['kind'],
  ): Run {
    const row = rows.get(rowId) ?? {
      newest: null,
      timer: null,
      noteSettled: null,
      compactionFailed: false,
      sentInCompaction: null,
      isGone: false,
    };
    rows.set(rowId, row);
    const run: Run = {
      kind,
      rowId,
      hostSessionId,
      row,
      openChatCall: null,
      sawTurnInSwap: false,
      whyFailed: null,
    };
    row.newest = run;
    return run;
  }

  function closeRun(run: Run) {
    if (run.row.newest === run) {
      run.row.newest = null;
    }
  }

  function isNewest(run: Run): boolean {
    return !isStopped && run.row.newest === run;
  }

  function mayStore(run: Run): boolean {
    return !isStopped && !run.row.isGone;
  }

  function haltedAnswer(): WaitOutcome {
    return isStopped ? NEXT : SEND;
  }

  function clearTimer(row: RowState) {
    if (row.timer !== null) {
      deps.timers.clear(row.timer);
      row.timer = null;
    }
  }

  function setTimer({ rowId, row }: Run, checkAt: number | null) {
    clearTimer(row);
    if (checkAt === null) {
      return;
    }
    const ms = Math.max(LEAST_TIMER_MS, checkAt - deps.clock.now());
    row.timer = deps.timers.set(() => {
      row.timer = null;
      rest(rowId);
    }, ms);
  }

  // The first reason is the cause: a later one only follows from it.
  function whyKeeper(run: Run, step: 'note' | 'swap'): (why: string) => void {
    return (why) => {
      run.whyFailed ??= `${step}: ${why}`;
    };
  }

  async function gathered<T>(
    run: Run,
    script: string,
    gather: () => Promise<T>,
  ): Promise<T | null> {
    try {
      return await gather();
    } catch (error) {
      const why = `facts of ${run.rowId} for ${script} not gathered: ${errorText(error)}`;
      deps.log(why);
      run.whyFailed ??= why;
      return null;
    }
  }

  function gatheredLive(run: Run, script: string): Promise<LiveFacts | null> {
    return gathered(run, script, async () =>
      liveFacts(await deps.liveInput(run.rowId)),
    );
  }

  async function decide(run: Run, ask: DecideAsk): Promise<Decision | null> {
    const facts = await gathered(run, 'decide', async () =>
      decideFacts(await deps.decideInput(run.rowId, ask)),
    );
    if (facts === null || !isNewest(run)) {
      return null;
    }
    const verdict = await deps.carryOver.decide(facts);
    if (verdict === null || !isNewest(run)) {
      return null;
    }
    setTimer(run, verdict.checkAt);
    return { facts, verdict };
  }

  function countFailure(run: Run, notes: NoteStates) {
    if (!mayStore(run)) {
      return;
    }
    const { rowId, hostSessionId } = run;
    const failures = notes.of(rowId, hostSessionId)?.failures ?? 0;
    void notes.save(rowId, {
      hostSessionId,
      isReady: false,
      reason: '',
      failures: failures + 1,
      lastFailure: failureOf(run),
    });
  }

  function markRestartFailed(run: Run, notes: NoteStates) {
    changeNoteOf(run, notes, (states, rowId, hostSessionId) => {
      void states.save(rowId, {
        hostSessionId,
        isReady: false,
        reason: '',
        failures: states.of(rowId, hostSessionId)?.failures ?? 0,
        restartFailed: true,
        lastFailure: failureOf(run),
      });
    });
  }

  function hasRestartFailed(run: Run, notes: NoteStates): boolean {
    return notes.of(run.rowId, run.hostSessionId)?.restartFailed === true;
  }

  function failureOf(run: Run): NoteFailure {
    return {
      at: deps.clock.now(),
      why: run.whyFailed ?? 'no reason given',
    };
  }

  function changeNoteOf(run: Run, notes: NoteStates, change: NoteChange) {
    if (mayStore(run)) {
      change(notes, run.rowId, run.hostSessionId);
    }
  }

  function changeNoteNow(rowId: string, change: NoteChange) {
    const hostSessionId = deps.hostOf(rowId);
    if (hostSessionId === null) {
      return;
    }
    void deps.notes.then((notes) => {
      if (!isStopped) {
        change(notes, rowId, hostSessionId);
      }
    });
  }

  async function saveNote(
    run: Run,
    notes: NoteStates,
    reason: string,
    text: string,
  ): Promise<boolean> {
    if (!mayStore(run)) {
      return false;
    }
    const live = await gatheredLive(run, 'note');
    if (live === null || !mayStore(run)) {
      return false;
    }
    const isAccepted = await deps.carryOver.checkNote(
      live,
      text,
      whyKeeper(run, 'note'),
    );
    if (!isAccepted || !mayStore(run)) {
      return false;
    }
    const { rowId, hostSessionId } = run;
    await notes.save(rowId, {
      failures: 0,
      ...notes.of(rowId, hostSessionId),
      hostSessionId,
      isReady: true,
      reason,
    });
    return mayStore(run);
  }

  function settleNote(run: Run, notes: NoteStates, outcome: NoteOutcome) {
    switch (outcome) {
      case 'saved':
      case 'busy':
        return;
      case 'failed':
        countFailure(run, notes);
        return;
      case 'stopped':
        changeNoteOf(run, notes, dropReadyNote);
        return;
    }
  }

  async function takeNote(
    run: Run,
    notes: NoteStates,
    role: CarryRole,
    reason: string,
  ): Promise<NoteOutcome | 'uncovered'> {
    const prompt = await deps.carryOver.notePrompt(
      role,
      whyKeeper(run, 'note'),
    );
    if (!isNewest(run)) {
      return 'stopped';
    }
    if (prompt === null) {
      countFailure(run, notes);
      return 'failed';
    }
    if (!deps.isCovered(run.rowId)) {
      return 'uncovered';
    }
    const settled = Promise.withResolvers<void>();
    run.row.noteSettled = settled.promise;
    run.openChatCall = 'note';
    try {
      const outcome = await deps.chat.writeNote(run.rowId, {
        prompt,
        save: (text) => saveNote(run, notes, reason, text),
        onFailed: whyKeeper(run, 'note'),
      });
      settleNote(run, notes, outcome);
      return outcome;
    } finally {
      run.openChatCall = null;
      run.row.noteSettled = null;
      settled.resolve();
    }
  }

  async function buildStart(run: Run): Promise<CarriedStart | null> {
    if (isStopped) {
      return null;
    }
    const live = await gatheredLive(run, 'build');
    if (live === null || isStopped) {
      return null;
    }
    const built = await deps.carryOver.build(live, whyKeeper(run, 'swap'));
    if (built === null || isStopped) {
      return null;
    }
    const { text, path, approvals } = built;
    return { text, path, approvals };
  }

  function settleSwap(
    run: Run,
    notes: NoteStates,
    outcome: SwapOutcome,
    hasBuildFailed: boolean,
  ) {
    switch (outcome) {
      case 'swapped':
        changeNoteOf(run, notes, forgetNote);
        return;
      case 'undone':
        markRestartFailed(run, notes);
        return;
      case 'refused':
        if (hasBuildFailed) {
          markRestartFailed(run, notes);
          return;
        }
        changeNoteOf(run, notes, (states, rowId, hostSessionId) => {
          const note = states.of(rowId, hostSessionId);
          if (note !== null) {
            void states.save(rowId, {
              ...note,
              restartFailed: true,
              lastFailure: failureOf(run),
            });
          }
        });
        if (run.sawTurnInSwap) {
          changeNoteOf(run, notes, dropReadyNote);
        }
        return;
      case 'stopped':
        changeNoteOf(run, notes, dropReadyNote);
        return;
    }
  }

  async function swap(
    run: Run,
    notes: NoteStates,
    reason: string,
  ): Promise<WaitOutcome> {
    if (!deps.isCovered(run.rowId)) {
      return NEXT;
    }
    let hasBuildFailed = false;
    run.openChatCall = 'swap';
    try {
      const outcome = await deps.chat.swapConversation(run.rowId, {
        build: async () => {
          const start = await buildStart(run);
          hasBuildFailed = start === null;
          return start;
        },
        reason,
        beforeTokens: () => deps.contextTokensOf(run.hostSessionId),
        goOnText: GO_ON_TEXT,
        onFailed: whyKeeper(run, 'swap'),
      });
      settleSwap(run, notes, outcome, hasBuildFailed);
      const isDelivered = outcome === 'swapped' || outcome === 'undone';
      return isDelivered && !isStopped ? TAKEN : haltedAnswer();
    } finally {
      run.openChatCall = null;
    }
  }

  async function runGate(run: Run, ask: DecideAsk): Promise<WaitOutcome> {
    await run.row.noteSettled;
    const notes = await deps.notes;
    if (!isNewest(run)) {
      return haltedAnswer();
    }
    const isSlash = ask.text === 'slash';
    const note = notes.of(run.rowId, run.hostSessionId);
    if (note !== null && note.isReady) {
      return isSlash ? NEXT : swap(run, notes, note.reason);
    }
    const decision = await decide(run, ask);
    if (!isNewest(run)) {
      return haltedAnswer();
    }
    if (decision === null || !deps.isCovered(run.rowId)) {
      return NEXT;
    }
    const { facts, verdict } = decision;
    switch (verdict.action) {
      case 'none':
        return isBusyOrScheduled(facts) ? NEXT : SEND;
      case 'compact':
        if (!hasRestartFailed(run, notes)) {
          changeNoteOf(run, notes, forgetNote);
        }
        return { action: 'compact', reason: compactReason(decision) };
      case 'note': {
        if (isSlash || hasRestartFailed(run, notes)) {
          return NEXT;
        }
        const { reason } = verdict;
        const outcome = await takeNote(run, notes, facts.role, reason);
        if (outcome === 'saved' && isNewest(run)) {
          return swap(run, notes, reason);
        }
        return outcome === 'uncovered' ? NEXT : haltedAnswer();
      }
    }
  }

  async function runRest(run: Run): Promise<void> {
    await run.row.noteSettled;
    const notes = await deps.notes;
    if (!isNewest(run) || deps.hasQueued(run.rowId)) {
      return;
    }
    const decision = await decide(run, REST_ASK);
    const mayAct =
      isNewest(run) && deps.isCovered(run.rowId) && !deps.hasQueued(run.rowId);
    if (decision === null || !mayAct) {
      return;
    }
    const { facts, verdict } = decision;
    switch (verdict.action) {
      case 'none':
        return;
      case 'note':
        if (deps.clearsNext(run.rowId)) {
          return;
        }
        if (hasRestartFailed(run, notes)) {
          compactAfterFailure(run, decision);
          return;
        }
        await takeNote(run, notes, facts.role, verdict.reason);
        return;
      case 'compact':
        if (hasRestartFailed(run, notes)) {
          compactAfterFailure(run, decision);
          return;
        }
        if (deps.chat.compact(run.rowId, compactReason(decision))) {
          changeNoteOf(run, notes, forgetNote);
        }
        return;
    }
  }

  // The end of a failed compaction is itself a rest, so a second try waits for a
  // turn or a message: without that a compaction that keeps failing would run
  // for ever.
  function compactAfterFailure(run: Run, decision: Decision) {
    const { row } = run;
    if (row.compactionFailed) {
      return;
    }
    const beforeTheAsk = row.sentInCompaction;
    // Counted from the ask: the agent tells the start a moment later, or never.
    row.sentInCompaction = false;
    if (!deps.chat.compact(run.rowId, compactReason(decision))) {
      row.sentInCompaction = beforeTheAsk;
    }
  }

  function rest(rowId: string) {
    if (isStopped || !deps.isCovered(rowId)) {
      return;
    }
    const hostSessionId = deps.hostOf(rowId);
    const isGateRunning = rows.get(rowId)?.newest?.kind === 'gate';
    if (hostSessionId === null || isGateRunning) {
      return;
    }
    const run = openRun(rowId, hostSessionId, 'rest');
    void runRest(run)
      .catch((error: unknown) =>
        deps.log(`rest of ${rowId} failed: ${errorText(error)}`),
      )
      .finally(() => closeRun(run));
  }

  function gate(
    rowId: string,
    hostSessionId: string,
    ask: DecideAsk,
  ): WaitVerdict | null {
    if (isStopped || !deps.isCovered(rowId)) {
      return null;
    }
    return {
      action: 'wait',
      async run() {
        if (isStopped) {
          return NEXT;
        }
        const run = openRun(rowId, hostSessionId, 'gate');
        clearTimer(run.row);
        try {
          return await runGate(run, ask);
        } finally {
          closeRun(run);
        }
      },
    };
  }

  function allowNextTry(rowId: string) {
    const row = rows.get(rowId);
    if (row !== undefined) {
      row.compactionFailed = false;
    }
  }

  function endRun(rowId: string) {
    const row = rows.get(rowId);
    if (row === undefined) {
      return;
    }
    clearTimer(row);
    if (row.newest?.openChatCall === null) {
      row.newest = null;
    }
  }

  return {
    rest,
    sendGate: ({ sessionId, hostSessionId, text }) =>
      gate(sessionId, hostSessionId, {
        event: 'send',
        text: text.trimStart().startsWith('/') ? 'slash' : 'plain',
      }),
    restartGate: ({ rowId, hostSessionId }) =>
      gate(rowId, hostSessionId, RESTART_ASK),
    turnStarted(rowId) {
      if (isStopped) {
        return;
      }
      endRun(rowId);
      allowNextTry(rowId);
      const run = rows.get(rowId)?.newest;
      if (run?.openChatCall === 'swap') {
        run.sawTurnInSwap = true;
        return;
      }
      changeNoteNow(rowId, dropReadyNote);
    },
    // Chat tells no turn start for a message that goes out as a compaction ends,
    // or, with send-now, while it runs.
    messageSent(rowId) {
      allowNextTry(rowId);
      const row = rows.get(rowId);
      if (row !== undefined && row.sentInCompaction !== null) {
        row.sentInCompaction = true;
      }
    },
    turnLost(rowId) {
      changeNoteNow(rowId, dropReadyNote);
    },
    compacted(rowId) {
      const row = rows.get(rowId);
      if (row !== undefined) {
        row.sentInCompaction = null;
      }
      changeNoteNow(rowId, forgetNote);
    },
    compactedWhileClosed(rowId, at) {
      changeNoteNow(rowId, (notes, row, hostSessionId) => {
        const note = notes.of(row, hostSessionId);
        const isLaterThanTheFailure =
          note?.lastFailure !== undefined && note.lastFailure.at < at;
        if (note?.restartFailed === true && isLaterThanTheFailure) {
          forgetNote(notes, row, hostSessionId);
        }
      });
    },
    compactionStarted(rowId) {
      const row = rows.get(rowId);
      if (row !== undefined) {
        row.sentInCompaction ??= false;
      }
    },
    compactionFailed(rowId) {
      const row = rows.get(rowId);
      if (row !== undefined) {
        row.compactionFailed = row.sentInCompaction !== true;
        row.sentInCompaction = null;
      }
    },
    processEnded: endRun,
    gone(rowId) {
      const row = rows.get(rowId);
      if (row !== undefined) {
        clearTimer(row);
        row.isGone = true;
        row.newest = null;
        rows.delete(rowId);
      }
      void deps.notes.then((notes) =>
        isStopped ? undefined : notes.drop(rowId),
      );
    },
    carried(rowId, toHostSessionId) {
      void deps.notes.then((notes) => {
        if (!isStopped && notes.of(rowId, toHostSessionId) === null) {
          void notes.drop(rowId);
        }
      });
    },
    stop() {
      isStopped = true;
      for (const row of rows.values()) {
        clearTimer(row);
      }
    },
  };
}

function dropReadyNote(
  notes: NoteStates,
  rowId: string,
  hostSessionId: string,
) {
  const note = notes.of(rowId, hostSessionId);
  if (note === null || !note.isReady) {
    return;
  }
  void (note.failures === 0 && note.lastFailure === undefined
    ? notes.drop(rowId)
    : notes.save(rowId, { ...note, isReady: false }));
}

function forgetNote(notes: NoteStates, rowId: string, hostSessionId: string) {
  const note = notes.of(rowId, hostSessionId);
  if (note === null) {
    return;
  }
  const { lastFailure } = note;
  void (lastFailure === undefined
    ? notes.drop(rowId)
    : notes.save(rowId, {
        hostSessionId,
        isReady: false,
        reason: '',
        failures: 0,
        lastFailure,
      }));
}

function isBusyOrScheduled({ busy, scheduledRun }: DecideFacts): boolean {
  return (
    scheduledRun ||
    busy.turn ||
    busy.subagents > 0 ||
    busy.background > 0 ||
    busy.pendingPrompt
  );
}

function compactReason({ facts, verdict }: Decision): string {
  return facts.contextTokens === null
    ? verdict.reason
    : `${verdict.reason} · ${formatTokens(facts.contextTokens)}`;
}
