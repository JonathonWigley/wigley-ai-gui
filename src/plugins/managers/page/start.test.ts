import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandSessions } from '../../../contracts/commands';
import type {
  ListPicker,
  ListPickerRequest,
} from '../../../contracts/list-picker';
import {
  asFake,
  type FakeElement,
  findAll,
  installFakeDom,
} from '../../../shared/page/test-dom';
import {
  fakeDependency,
  noCounts,
  startPagePart,
} from '../../../shared/plugin-part-harness.test-support';
import { chatRow } from '../../agent-form-fakes.test-support';
import {
  type ChatPageExports,
  type ChatSidePart,
  chatControlsSlot,
  chatPageKey,
  chatSessionSlot,
} from '../../chat/contract';
import { formsHeldSlot } from '../../forms/contract';
import {
  NEEDS_YOU_ACTIVITY,
  type RowActivity,
  type RowTag,
  type SessionPart,
  type SessionsPageExports,
  type SidebarSection,
  sessionsActivitySlot,
  sessionsPageKey,
  sessionsRowsSlot,
} from '../../sessions/contract';
import { sessionRow } from '../../sessions/contract.test-support';
import { usageSnapshotSlot } from '../../usage/contract';
import {
  type WorkflowPageExports,
  workflowPageKey,
} from '../../workflow/contract';
import {
  type Initiative,
  type ManagersState,
  managersInitiativesSlot,
  managersStateSlot,
} from '../contract';
import { managersPagePart } from './start';

// The literal the part marks a worker with while its form waits on the manager.
const AT_MANAGER_ACTIVITY: RowActivity = {
  word: 'at manager',
  tone: 'idle',
  rank: 25,
};
const MANAGER_TAG: RowTag = { text: 'Manager', tone: 'accent-outline' };
const ANSWERS_TAG: RowTag = { text: 'Answers forms', tone: 'accent-outline' };

// Each row's user title.
const TITLES: Record<string, string> = {
  m1: 'Docs',
  m2: 'Alpha',
  w1: 'Fix login',
  w2: 'Gone boss work',
  p1: 'Plain',
};

function titledRow(sessionId: string) {
  return sessionRow(sessionId, {
    titles: {
      user: TITLES[sessionId] ?? null,
      agent: null,
      firstMessage: null,
    },
  });
}

const MANAGER_ENTRY = { answersForms: false, workerRules: '' };

function initiative(
  id: string,
  state: Initiative['state'],
  owner: string | null = null,
): Initiative {
  return {
    id,
    text: `ask ${id}`,
    state,
    owner,
    updated: '2026-12-02T10:00:00Z',
  };
}

// Manager `m1` with worker `w1`.
const LINKED: ManagersState = {
  managers: { m1: { answersForms: false, workerRules: '' } },
  workers: { w1: 'm1' },
};

// The part on the harness over a fake sessions that records each section added, each row tag and activity by
// `<row>|<source>`, each row part by id, and answers `rowInFocus` with `focus`; a fake chat that records each side
// part by id; a fake picker that records each request opened. `invoke` answers main's channel, each call recorded in
// `invoked`.
function startOnHarness(
  invoke: (method: string, ...args: unknown[]) => Promise<unknown> = () =>
    Promise.resolve(),
) {
  const sections: SidebarSection[] = [];
  const tags = new Map<string, RowTag | null>();
  const activities = new Map<string, RowActivity | null>();
  const parts = new Map<string, SessionPart>();
  const sideParts = new Map<string, ChatSidePart>();
  const opened: ListPickerRequest<unknown>[] = [];
  const invoked: unknown[][] = [];
  const fake = { focus: null as string | null };
  const picker = {
    open: (request: ListPickerRequest<unknown>) => opened.push(request),
  } as unknown as ListPicker;
  const harness = startPagePart(managersPagePart, {
    invoke: (method, ...args) => {
      invoked.push([method, ...args]);
      return invoke(method, ...args);
    },
    services: { picker: { create: () => picker } },
    dependencies: [
      fakeDependency(
        sessionsPageKey,
        (consumer) =>
          ({
            addSection(section: SidebarSection) {
              sections.push(section);
              return consumer.track({ dispose() {} });
            },
            addRowPart(part: SessionPart) {
              parts.set(part.id, part);
              return consumer.track({ dispose() {} });
            },
            setRowTag(sessionId: string, sourceId: string, tag: RowTag | null) {
              tags.set(`${sessionId}|${sourceId}`, tag);
            },
            setActivity(
              sessionId: string,
              sourceId: string,
              activity: RowActivity | null,
            ) {
              activities.set(`${sessionId}|${sourceId}`, activity);
            },
            rowInFocus: () => fake.focus,
            showOnly: () => consumer.track({ dispose() {} }),
            activate: () => undefined,
            drawSlimParts: () => ({ dispose() {} }),
          }) as unknown as SessionsPageExports,
      ),
      fakeDependency(
        chatPageKey,
        (consumer) =>
          ({
            addSidePart(part: ChatSidePart) {
              sideParts.set(part.id, part);
              return consumer.track({ dispose() {} });
            },
            showHubForNow: () => consumer.track({ dispose() {} }),
          }) as unknown as ChatPageExports,
      ),
      fakeDependency(
        workflowPageKey,
        (consumer) =>
          ({
            showSample: () => consumer.track({ dispose() {} }),
          }) as unknown as WorkflowPageExports,
      ),
    ],
  });
  const rows = harness.state.publish(sessionsRowsSlot);
  const state = harness.state.publish(managersStateSlot);
  const held = harness.state.publish(formsHeldSlot);
  const chatSessions = harness.state.publish(chatSessionSlot);
  const controls = harness.state.publish(chatControlsSlot);
  const usage = harness.state.publish(usageSnapshotSlot);
  const initiatives = harness.state.publish(managersInitiativesSlot);
  return {
    harness,
    sections,
    sideParts,
    initiatives,
    tags,
    activities,
    parts,
    opened,
    invoked,
    fake,
    rows,
    held,
    chatSessions,
    controls,
    usage,
    setRows: (rowIds: readonly string[]) => {
      for (const rowId of rowIds) {
        rows.set(rowId, titledRow(rowId));
      }
    },
    setState: (next: ManagersState) => state.set(next),
    lastSection: () => {
      const last = sections.at(-1);
      if (last === undefined) {
        throw new Error('managers added no section');
      }
      return last;
    },
    lines: () =>
      harness.logs
        .filter(({ source }) => source === 'managers')
        .map(({ message }) => message),
  };
}

type Test = ReturnType<typeof startOnHarness>;

// `w1`'s chat session with its clock at `activeTime`.
function publishClock(
  test: Test,
  activeTime: { totalMs: number; since: number | null },
) {
  test.chatSessions.set('w1', { ...chatRow('w1', true), activeTime });
}

// The line the section's `nestedLine` builds on `rowId`, in a fresh wrapper.
function buildLine(test: Test, rowId: string): HTMLElement {
  const line = test.lastSection().nestedLine;
  if (line === undefined) {
    throw new Error('the section has no nested line');
  }
  const wrapper = document.createElement('div');
  line.build(wrapper, rowId);
  return wrapper;
}

// The hub's Initiatives section built for `sessionId` in a fresh frame.
function buildHub(test: Test, sessionId: string): FakeElement {
  const part = test.sideParts.get('managers.initiatives');
  if (part === undefined) {
    throw new Error('managers added no Initiatives section');
  }
  const parent = document.createElement('div');
  part.build(parent, sessionId, { setSummary: () => undefined });
  return asFake(parent);
}

function foldedTexts(frame: FakeElement): string[] {
  return findAll(frame, 'managers-initiative-folded').map(
    (item) => item.textContent,
  );
}

describe('managersPagePart', () => {
  beforeEach(() => {
    installFakeDom(vi.stubGlobal);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stop_LeavesNoLiveRegistration', async () => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1']);
    test.setState({
      ...LINKED,
      managers: { m1: { answersForms: true, workerRules: '' } },
    });
    test.held.set('w1', [
      { roundId: 'r1', presentIn: 'm1', stop: 'before-user' },
    ]);
    publishClock(test, { totalMs: 0, since: 0 });
    buildLine(test, 'w1');
    const before = {
      manager: test.tags.get('m1|managers'),
      answers: test.tags.get('m1|managers.answers'),
      atManager: test.activities.get('w1|managers'),
    };

    await test.harness.stop();

    expect({
      before,
      after: {
        manager: test.tags.get('m1|managers'),
        answers: test.tags.get('m1|managers.answers'),
        atManager: test.activities.get('w1|managers'),
      },
      counts: test.harness.counts(),
    }).toEqual({
      before: {
        manager: MANAGER_TAG,
        answers: ANSWERS_TAG,
        atManager: AT_MANAGER_ACTIVITY,
      },
      after: { manager: null, answers: null, atManager: null },
      counts: noCounts,
    });
  });

  // Breaks on a part that draws an empty box on a row it does not serve, or draws nothing on the row it does.
  it.each([
    { part: 'managers.foot', rowId: 'p1', children: 0 },
    { part: 'managers.foot', rowId: 'w1', children: 0 },
    { part: 'managers.foot', rowId: 'm1', children: 1 },
  ])(
    'rowParts_DeclineOtherRows: $part on $rowId',
    ({ part, rowId, children }) => {
      const test = startOnHarness();
      test.setRows(['m1', 'w1', 'p1']);
      test.setState(LINKED);
      const wrapper = document.createElement('div');

      test.parts.get(part)?.build(wrapper, rowId);

      expect({
        children: wrapper.children.length,
        order: wrapper.style.order,
      }).toEqual({ children, order: '-2' });
    },
  );

  // Breaks on the line missing, drawn on a manager or a plain row, or a slot it reads left unwired.
  it.each([
    { rowId: 'w1', text: '3s · 126k · Opus · High' },
    { rowId: 'm1', text: null },
    { rowId: 'p1', text: null },
  ])('nestedLine_DrawsOnlyAWorkersLine: $rowId', ({ rowId, text }) => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1', 'p1']);
    test.setState(LINKED);
    for (const sessionId of ['m1', 'w1', 'p1']) {
      test.chatSessions.set(sessionId, {
        ...chatRow(sessionId, true),
        activeTime: { totalMs: 3000, since: 0 },
      });
      test.controls.set(sessionId, [
        {
          id: 'model',
          label: 'Model',
          choices: [{ value: 'opus', label: 'Opus' }],
          value: 'opus',
          role: 'model',
        },
        {
          id: 'effort',
          label: 'Effort',
          choices: [{ value: 'high', label: 'High' }],
          value: 'high',
          role: 'effort',
        },
      ]);
    }
    test.usage.set({
      plans: [],
      sessions: ['m1', 'w1', 'p1'].map((sessionId) => ({
        sessionId,
        profileDir: null,
        compaction: null,
        usage: {
          type: 'usage',
          agentId: 'main',
          at: 0,
          contextTokens: 126_000,
          contextWindow: null,
          autocompact: { configured: null, reported: null },
          cacheExpiresAt: null,
          spendUsd: 0.42,
        },
      })),
    });

    const wrapper = buildLine(test, rowId);

    expect(wrapper.children.length === 0 ? null : wrapper.textContent).toEqual(
      text,
    );
  });

  // Breaks on a tick that logs each second, or one that keeps running once the worker stops.
  it('workerLine_Running_TicksWithoutLogging', () => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1']);
    test.setState(LINKED);
    publishClock(test, { totalMs: 0, since: 0 });
    const wrapper = buildLine(test, 'w1');
    const lineLogs = () =>
      test.lines().filter((line) => line.startsWith('line Fix login: '));

    test.harness.advance(1000);
    const ticked = { text: wrapper.textContent, logs: lineLogs().length };
    publishClock(test, { totalMs: 1000, since: null });
    const paused = wrapper.textContent;
    test.harness.advance(1000);

    expect({
      ticked,
      paused,
      afterPause: wrapper.textContent,
      timers: test.harness.counts().timers,
    }).toEqual({
      ticked: { text: '1s', logs: 1 },
      paused: 'idle',
      afterPause: 'idle',
      timers: 0,
    });
  });

  it.each([
    { given: 'a manager', rowId: 'm1', claims: true, parentOf: null },
    {
      given: 'a worker with its manager present',
      rowId: 'w1',
      claims: true,
      parentOf: 'm1',
    },
    {
      given: 'a worker with its manager absent',
      rowId: 'w2',
      claims: false,
      parentOf: null,
    },
    { given: 'a plain row', rowId: 'p1', claims: false, parentOf: null },
  ])('section_ClaimsAndParents: $given', ({ rowId, claims, parentOf }) => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1', 'w2', 'p1']);
    test.setState({
      managers: {
        m1: { answersForms: false, workerRules: '' },
        gone: { answersForms: false, workerRules: '' },
      },
      workers: { w1: 'm1', w2: 'gone' },
    });
    const section = test.lastSection();
    const row = titledRow(rowId);

    expect({
      claims: section.claims(row),
      parentOf: section.parentOf?.(row),
      placement: section.placement,
    }).toEqual({ claims, parentOf, placement: 'top' });
  });

  it.each([
    {
      given: 'a link change',
      change: (test: Test) => test.setState({ ...LINKED, workers: {} }),
      adds: 1,
      workerClaimed: false,
    },
    {
      given: 'an answers switch flip',
      change: (test: Test) =>
        test.setState({
          ...LINKED,
          managers: { m1: { answersForms: true, workerRules: '' } },
        }),
      adds: 0,
      workerClaimed: true,
    },
    {
      given: 'a title change of a row',
      change: (test: Test) =>
        test.rows.set('w1', {
          ...titledRow('w1'),
          titles: { user: 'Renamed', agent: null, firstMessage: null },
        }),
      adds: 0,
      workerClaimed: true,
    },
    {
      given: 'a plain row added',
      change: (test: Test) => test.setRows(['p1']),
      adds: 0,
      workerClaimed: true,
    },
    {
      given: "the manager's row removed",
      change: (test: Test) => test.rows.delete('m1'),
      adds: 1,
      workerClaimed: false,
    },
  ])(
    'section_ReAddedOnShapeChangeOnly: $given',
    ({ change, adds, workerClaimed }) => {
      const test = startOnHarness();
      test.setRows(['m1', 'w1']);
      test.setState(LINKED);
      const before = test.sections.length;

      change(test);

      expect({
        adds: test.sections.length - before,
        workerClaimed: test.lastSection().claims(titledRow('w1')),
      }).toEqual({ adds, workerClaimed });
    },
  );

  it.each<{
    given: string;
    states: ManagersState[];
    manager: RowTag | null;
    answers: RowTag | null;
  }>([
    {
      given: 'switch off',
      states: [LINKED],
      manager: MANAGER_TAG,
      answers: null,
    },
    {
      given: 'switch on',
      states: [
        LINKED,
        {
          ...LINKED,
          managers: { m1: { answersForms: true, workerRules: '' } },
        },
      ],
      manager: MANAGER_TAG,
      answers: ANSWERS_TAG,
    },
    {
      given: 'untagged',
      states: [
        {
          ...LINKED,
          managers: { m1: { answersForms: true, workerRules: '' } },
        },
        { managers: {}, workers: {} },
      ],
      manager: null,
      answers: null,
    },
  ])('tags_FollowTheState: $given', ({ states, manager, answers }) => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1']);

    for (const next of states) {
      test.setState(next);
    }

    expect({
      manager: test.tags.get('m1|managers'),
      answers: test.tags.get('m1|managers.answers'),
    }).toEqual({ manager, answers });
  });

  // Breaks if the activity misses a form held at either stop.
  it.each([{ stop: 'before-user' as const }, { stop: 'after-user' as const }])(
    'atManager_FollowsHeldForms: $stop',
    ({ stop }) => {
      const test = startOnHarness();
      test.setRows(['m1', 'w1']);
      test.setState(LINKED);

      test.held.set('w1', [{ roundId: 'r1', presentIn: 'm1', stop }]);
      const whileHeld = test.activities.get('w1|managers');
      test.held.delete('w1');

      expect({
        whileHeld,
        afterwards: test.activities.get('w1|managers'),
      }).toEqual({ whileHeld: AT_MANAGER_ACTIVITY, afterwards: null });
    },
  );

  // Breaks if an agent's own run acts on the row the user has in focus.
  it.each([
    {
      given: 'target, caller and focus',
      run: { targetSessionId: 't1', callerSessionId: 'c1' },
      focus: 'f1',
      acted: 't1',
    },
    {
      given: 'caller and focus',
      run: { callerSessionId: 'c1' },
      focus: 'f1',
      acted: 'c1',
    },
    { given: 'focus only', run: {}, focus: 'f1', acted: 'f1' },
    {
      given: 'caller only',
      run: { callerSessionId: 'c1' },
      focus: null,
      acted: 'c1',
    },
    { given: 'none', run: {}, focus: null, acted: null },
  ])(
    'commands_ResolveTheirRow: $given',
    async ({
      run,
      focus,
      acted,
    }: {
      run: CommandSessions;
      focus: string | null;
      acted: string | null;
    }) => {
      const test = startOnHarness();
      test.fake.focus = focus;

      await test.harness.started().commands.toggleManager({
        ...run,
        arg: undefined,
      });

      expect({
        invoked: test.invoked,
        noRow: test.lines().includes('no session to act on'),
      }).toEqual({
        invoked: acted === null ? [] : [['toggleManager', acted]],
        noRow: acted === null,
      });
    },
  );

  it.each([
    {
      given: "'' opens the picker",
      rowId: 'w1',
      arg: '',
      invoked: [],
      picker: {
        title: 'Pick a manager',
        labels: ['Alpha', 'Docs', 'No manager'],
        selected: 1,
      },
      toasted: false,
    },
    {
      given: "'none' detaches",
      rowId: 'w1',
      arg: 'none',
      invoked: [['attach', 'w1', null]],
      picker: null,
      toasted: false,
    },
    {
      given: 'a row id attaches to it',
      rowId: 'w1',
      arg: 'm1',
      invoked: [['attach', 'w1', 'm1']],
      picker: null,
      toasted: false,
    },
    {
      given: "'' with no other manager",
      rowId: 'm2',
      arg: '',
      invoked: [],
      picker: null,
      toasted: true,
      onlyManager: true,
    },
  ])('attach_ArgOutcome: $given', async (test) => {
    const part = startOnHarness();
    part.setRows(['m1', 'm2', 'w1']);
    part.setState(
      test.onlyManager === true
        ? {
            managers: { m2: { answersForms: false, workerRules: '' } },
            workers: {},
          }
        : {
            managers: {
              m1: { answersForms: false, workerRules: '' },
              m2: { answersForms: false, workerRules: '' },
            },
            workers: { w1: 'm1' },
          },
    );

    await part.harness
      .started()
      .commands.attach({ arg: test.arg, targetSessionId: test.rowId });

    const request = part.opened.at(-1);
    expect({
      invoked: part.invoked.filter(([method]) => method !== 'waiting'),
      picker:
        request === undefined
          ? null
          : {
              title: request.title,
              labels: request.items.map((item) => request.label(item)),
              selected: request.selected,
            },
      toasted: part.lines().includes('toast info: No manager to attach to'),
    }).toEqual({
      invoked: test.invoked,
      picker: test.picker,
      toasted: test.toasted,
    });
  });

  // Breaks if a worker's Needs you moves the manager's stage, a manager is not told when its Needs you ends, or a
  // page start leaves a manager untold, so a reload keeps a stale `waiting` in main.
  it('waiting_ManagerRowsNeedsYouToldToMain', () => {
    const test = startOnHarness();
    const activities = test.harness.state.publish(sessionsActivitySlot);
    const needsYou = [{ sourceId: 'chat', activity: NEEDS_YOU_ACTIVITY }];
    test.setRows(['m1', 'm2', 'w1']);
    activities.set('m1', needsYou);
    activities.set('w1', needsYou);

    test.setState({
      managers: {
        m1: { answersForms: false, workerRules: '' },
        m2: { answersForms: false, workerRules: '' },
      },
      workers: { w1: 'm1' },
    });
    activities.delete('m1');
    activities.set('m2', needsYou);
    activities.delete('w1');

    expect(test.invoked).toEqual([
      ['waiting', 'm1', true],
      ['waiting', 'm2', false],
      ['waiting', 'm1', false],
      ['waiting', 'm2', true],
    ]);
  });

  // Breaks on a fold toggle that reaches another manager's session or none.
  it('toggleHubFold_WithATarget_FlipsOnlyThatSessionsFold', () => {
    const test = startOnHarness();
    test.setRows(['m1', 'm2']);
    test.setState({
      managers: { m1: MANAGER_ENTRY, m2: MANAGER_ENTRY },
      workers: {},
    });
    test.initiatives.set('m1', [initiative('d1', 'done')]);
    test.initiatives.set('m2', [initiative('d2', 'done')]);
    const m1 = buildHub(test, 'm1');
    const m2 = buildHub(test, 'm2');

    void test.harness
      .started()
      .commands.toggleHubFold({ arg: 'done', targetSessionId: 'm1' });

    expect({ m1: foldedTexts(m1), m2: foldedTexts(m2) }).toEqual({
      m1: ['ask d1'],
      m2: [],
    });
  });

  // Breaks on the hub matching a worker of another manager by its title, drawing on a session that is no manager, or
  // missing a change of `managers.initiatives`.
  it('initiativesHub_MatchesOnlyTheManagersWorkers', () => {
    const test = startOnHarness();
    test.setRows(['m1', 'm2', 'w1', 'w2', 'p1']);
    test.setState({
      managers: { m1: MANAGER_ENTRY, m2: MANAGER_ENTRY },
      workers: { w1: 'm1', w2: 'm2' },
    });
    const m1 = buildHub(test, 'm1');
    const p1 = buildHub(test, 'p1');

    test.initiatives.set('m1', [
      initiative('a', 'in progress', 'Fix login'),
      initiative('b', 'routed', 'Gone boss work'),
    ]);

    expect({
      m1: findAll(m1, 'managers-initiative-worker').map((line) =>
        line.classList.contains('is-dim')
          ? line.textContent
          : findAll(line, 'managers-initiative-worker-title')[0].textContent,
      ),
      p1: p1.children.length,
    }).toEqual({ m1: ['Fix login', 'not started'], p1: 0 });
  });

  it('refusal_ToastsAndRejects', async () => {
    const test = startOnHarness(() =>
      Promise.reject(new Error('Docs is not a manager')),
    );

    await expect(
      test.harness
        .started()
        .commands.toggleAnswers({ arg: undefined, targetSessionId: 'p1' }),
    ).rejects.toThrow('Docs is not a manager');
    expect(test.lines()).toContain('toast error: Docs is not a manager');
  });

  it.each([
    {
      workers: 2,
      toasts: [
        'toast info: Manager "Docs" ended: 2 workers back in their projects',
      ],
    },
    {
      workers: 1,
      toasts: [
        'toast info: Manager "Docs" ended: 1 worker back in their projects',
      ],
    },
    { workers: 0, toasts: [] },
  ])('released_Toasts: $workers workers', ({ workers, toasts }) => {
    const test = startOnHarness();

    test.harness.send('released', {
      managerId: 'm1',
      managerTitle: 'Docs',
      workers,
    });

    expect(
      test.lines().filter((line) => line.startsWith('toast info:')),
    ).toEqual(toasts);
  });
});
