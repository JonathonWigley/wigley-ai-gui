import { describe, expect, it } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import {
  OPEN_SESSIONS_FILE,
  type SavedSessions,
  createOpenSessions,
} from './open-sessions';
import { NO_PINS } from './row-pins';

const UNREADABLE = OPEN_SESSIONS_FILE;

const TWO_SESSIONS: SavedSessions = {
  sessions: [
    {
      hostSessionId: 's-alpha',
      projectDir: '/work/alpha',
      harness: 'claude',
      profile: 'personal',
      sent: true,
      busy: false,
      titles: { user: null, agent: 'Plan review', firstMessage: 'hi there' },
      processId: 's-alpha-1-1000',
      queued: [],
      returned: [],
      launchControls: { effort: 'high' },
      launchResume: true,
      launchHeadless: false,
      controls: [
        {
          id: 'effort',
          label: 'Effort',
          choices: [{ value: 'high', label: 'High' }],
          value: 'high',
        },
      ],
      confirmedPicks: { effort: 'high' },
      returnedDrops: [],
      activeMs: 42000,
      rowId: 'row-alpha',
      unattended: true,
      permissions: 'auto',
      isTitledAtLaunch: true,
      role: 'manager',
      headless: true,
      instructions: ['own note'],
      typed: ['yes'],
      owner: 'practice',
      unblockedAt: 5000,
      pins: { held: ['rules v1'], launch: ['rules v2'], due: true },
      pastHostSessionIds: ['s-alpha-0', 's-alpha-1'],
      approvals: [
        {
          roundId: 'round-1',
          action: 'push main',
          text: 'Approved: push main',
        },
        { roundId: null, action: 'install', text: 'Approved: install' },
      ],
      noteTurn: { from: 7000 },
      swap: {
        from: 's-alpha',
        to: 's-alpha-2',
        fromProcessId: 'process-1',
        toProcessId: 'process-2',
        message: {
          text: 'carry on',
          images: [{ mediaType: 'image/png', data: 'c3dhcA==' }],
          byUser: true,
          approvals: [
            { roundId: 'round-2', action: 'merge', text: 'Approved: merge' },
          ],
        },
        mailIds: [41, 42],
        pins: { held: ['rules v0'], launch: null, due: false },
        controls: { model: 'opus', effort: 'high' },
        path: '/data/carried/s-alpha.md',
        line: {
          beforeTokens: 210_000,
          reason: 'large and cold',
          startedAt: 6500,
        },
      },
    },
    {
      hostSessionId: 's-beta',
      projectDir: '/work/beta',
      harness: 'fake',
      profile: 'work',
      sent: false,
      busy: true,
      titles: { user: 'Mine', agent: null, firstMessage: null },
      processId: null,
      queued: [
        { text: 'next', images: [] },
        { text: 'mine', images: [], byUser: true },
      ],
      returned: [{ text: 'returned', images: [] }],
      launchControls: {},
      launchResume: false,
      launchHeadless: true,
      controls: [],
      confirmedPicks: {},
      returnedDrops: [],
      activeMs: 0,
      rowId: 'row-beta',
      unattended: false,
      permissions: 'default',
      isTitledAtLaunch: false,
      role: null,
      headless: false,
      instructions: [],
      typed: [],
      owner: null,
      unblockedAt: null,
      pins: NO_PINS,
      pastHostSessionIds: [],
      approvals: [],
      noteTurn: null,
      swap: null,
    },
  ],
  selectedHostSessionId: 's-beta',
};

const ONE_SESSION: SavedSessions = {
  sessions: [
    {
      hostSessionId: 's-gamma',
      projectDir: '/work/gamma',
      harness: 'fake',
      profile: 'work',
      sent: true,
      busy: true,
      titles: { user: null, agent: null, firstMessage: 'gamma work' },
      processId: null,
      queued: [],
      returned: [],
      launchControls: {},
      launchResume: false,
      launchHeadless: false,
      controls: [],
      confirmedPicks: {},
      returnedDrops: [],
      activeMs: 1500,
      rowId: null,
      unattended: false,
      permissions: 'default',
      isTitledAtLaunch: false,
      role: null,
      headless: false,
      instructions: [],
      typed: [],
      owner: null,
      unblockedAt: null,
      pins: NO_PINS,
      pastHostSessionIds: [],
      approvals: [],
      noteTurn: null,
      swap: null,
    },
  ],
  selectedHostSessionId: null,
};

function setUp() {
  const data = createMemoryFiles();
  const logged: string[] = [];
  return {
    data,
    logged,
    open: createOpenSessions(data, (line) => logged.push(line)),
    saved: async (): Promise<unknown> =>
      JSON.parse(await data.read(OPEN_SESSIONS_FILE)),
  };
}

function withSessions(sessions: unknown): string {
  return JSON.stringify({ sessions, selectedHostSessionId: null });
}

describe('createOpenSessions', () => {
  it.each([
    {
      file: 'missing',
      text: null,
      expected: { sessions: [], selectedHostSessionId: null },
    },
    {
      file: 'valid two-record',
      text: JSON.stringify(TWO_SESSIONS, null, 2),
      expected: TWO_SESSIONS,
    },
    {
      file: 'written before titles were saved',
      text: withSessions([
        {
          hostSessionId: 's-alpha',
          projectDir: '/work/alpha',
          profile: 'personal',
          sent: true,
          busy: false,
        },
      ]),
      expected: {
        sessions: [
          {
            hostSessionId: 's-alpha',
            projectDir: '/work/alpha',
            harness: 'claude',
            profile: 'personal',
            sent: true,
            busy: false,
            titles: { user: null, agent: null, firstMessage: null },
            processId: null,
            launchControls: {},
            launchResume: false,
            launchHeadless: false,
            queued: [],
            returned: [],
            controls: [],
            confirmedPicks: {},
            returnedDrops: [],
            activeMs: 0,
            rowId: null,
            unattended: false,
            permissions: 'default',
            isTitledAtLaunch: false,
            role: null,
            headless: false,
            instructions: [],
            typed: [],
            owner: null,
            unblockedAt: null,
            pins: NO_PINS,
            pastHostSessionIds: [],
            approvals: [],
            noteTurn: null,
            swap: null,
          },
        ],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session holding a key no longer saved',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], retiredField: ['stale'] },
      ]),
      expected: {
        sessions: [TWO_SESSIONS.sessions[0]],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a record with no harness',
      text: withSessions([{ ...TWO_SESSIONS.sessions[1], harness: undefined }]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[1], harness: 'claude' }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without activeMs',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], activeMs: undefined },
      ]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], activeMs: 0 }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without rowId',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], rowId: undefined }]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], rowId: null }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without headless',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], headless: undefined },
      ]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], headless: false }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without launchHeadless',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], launchHeadless: undefined },
      ]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], launchHeadless: true }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without instructions',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], instructions: undefined },
      ]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], instructions: [] }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without typed',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], typed: undefined }]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], typed: [] }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without owner',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], owner: undefined }]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], owner: null }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without pins',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], pins: undefined }]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], pins: NO_PINS }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without pastHostSessionIds',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], pastHostSessionIds: undefined },
      ]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], pastHostSessionIds: [] }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without approvals',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], approvals: undefined },
      ]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], approvals: [] }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without noteTurn',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], noteTurn: undefined },
      ]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], noteTurn: null }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without swap',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], swap: undefined }]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], swap: null }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a queued message holding an approval',
      text: withSessions([
        {
          ...TWO_SESSIONS.sessions[0],
          queued: [
            {
              text: 'Approved: push main',
              images: [],
              approvals: [
                {
                  roundId: 'round-2',
                  action: 'push main',
                  text: 'Approved: push main',
                },
              ],
            },
          ],
        },
      ]),
      expected: {
        sessions: [
          {
            ...TWO_SESSIONS.sessions[0],
            queued: [
              {
                text: 'Approved: push main',
                images: [],
                approvals: [
                  {
                    roundId: 'round-2',
                    action: 'push main',
                    text: 'Approved: push main',
                  },
                ],
              },
            ],
          },
        ],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without unblockedAt',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], unblockedAt: undefined },
      ]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], unblockedAt: null }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without permissions',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], permissions: undefined },
      ]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], permissions: 'default' }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without isTitledAtLaunch',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], isTitledAtLaunch: undefined },
      ]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], isTitledAtLaunch: false }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a session without role',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], role: undefined }]),
      expected: {
        sessions: [{ ...TWO_SESSIONS.sessions[0], role: null }],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a queued message holding an image',
      text: withSessions([
        {
          ...TWO_SESSIONS.sessions[0],
          queued: [
            {
              text: 'look',
              images: [{ mediaType: 'image/png', data: 'AAAA' }],
            },
          ],
        },
      ]),
      expected: {
        sessions: [
          {
            ...TWO_SESSIONS.sessions[0],
            queued: [
              {
                text: 'look',
                images: [{ mediaType: 'image/png', data: 'AAAA' }],
              },
            ],
          },
        ],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a record queuing mail and an old notice message',
      text: withSessions([
        {
          ...TWO_SESSIONS.sessions[1],
          queued: [
            { text: 'next', images: [] },
            {
              text: '[#7 question from "Worker b" at 14:02]\nwhich port?',
              images: [],
              mail: [
                {
                  id: 7,
                  from: 'Worker b',
                  kind: 'question',
                  subject: 'which port?',
                  copy: false,
                  event: false,
                },
              ],
            },
            {
              text: 'worker done',
              images: [],
              notice: { id: 'n-4', from: 'b', kind: 'result', summary: 'ok' },
            },
            { text: 'mine', images: [], byUser: true },
          ],
        },
      ]),
      expected: {
        sessions: [TWO_SESSIONS.sessions[1]],
        selectedHostSessionId: null,
      },
    },
    {
      file: 'a swap record of an older build, with no controls',
      text: withSessions([
        {
          ...TWO_SESSIONS.sessions[0],
          swap: { ...TWO_SESSIONS.sessions[0].swap, controls: undefined },
        },
      ]),
      expected: {
        sessions: [
          {
            ...TWO_SESSIONS.sessions[0],
            swap: { ...TWO_SESSIONS.sessions[0].swap, controls: undefined },
          },
        ],
        selectedHostSessionId: null,
      },
    },
  ])('load_FileShape_ReadsOrRejects: $file → snapshot', async (row) => {
    const test = setUp();
    if (row.text !== null) {
      await test.data.write(OPEN_SESSIONS_FILE, row.text);
    }

    expect(await test.open.load()).toEqual(row.expected);
  });

  it.each([
    {
      field: 'pastHostSessionIds',
      stored: { pastHostSessionIds: ['s-alpha-0', 7] },
      read: { pastHostSessionIds: [] },
    },
    {
      field: 'approvals',
      stored: { approvals: 'push main' },
      read: { approvals: [] },
    },
    {
      field: 'noteTurn',
      stored: { noteTurn: { from: '7000' } },
      read: { noteTurn: null },
    },
    {
      field: 'swap',
      stored: {
        swap: {
          ...TWO_SESSIONS.sessions[0].swap,
          line: { beforeTokens: null, reason: 'large and cold' },
        },
      },
      read: { swap: null },
    },
    {
      field: 'swap',
      stored: {
        swap: { ...TWO_SESSIONS.sessions[0].swap, controls: { model: 7 } },
      },
      read: { swap: null },
    },
    {
      field: 'message approvals',
      stored: {
        queued: [
          { text: 'next', images: [], approvals: [{ action: 'push main' }] },
          { text: 'after', images: [] },
        ],
      },
      read: {
        queued: [
          { text: 'next', images: [] },
          { text: 'after', images: [] },
        ],
      },
    },
  ])('load_NewFieldDoesNotParse_DropsTheFieldAlone: $field', async (row) => {
    const test = setUp();
    const [alpha, beta] = TWO_SESSIONS.sessions;
    await test.data.write(
      OPEN_SESSIONS_FILE,
      withSessions([{ ...alpha, ...row.stored }, beta]),
    );

    expect(await test.open.load()).toEqual({
      sessions: [{ ...alpha, ...row.read }, beta],
      selectedHostSessionId: null,
    });
    expect(test.logged).toHaveLength(1);
    expect(test.logged[0]).toContain(row.field);
    expect(test.logged[0]).toContain('s-alpha');
  });

  // Breaks if a saved mail message is delivered again by chat beside the
  // mailbox's own redelivery, or a dropped mail or old notice goes unlogged.
  it('logs how many saved mail and notice messages it dropped', async () => {
    const test = setUp();
    const mail = {
      text: 'm',
      images: [],
      mail: [
        {
          id: 7,
          from: 'Worker b',
          kind: 'note',
          subject: 'm',
          copy: false,
          event: false,
        },
      ],
    };
    const notice = {
      text: 'worker done',
      images: [],
      notice: { id: 'n-4', from: 'b', kind: 'result', summary: 'ok' },
    };
    await test.data.write(
      OPEN_SESSIONS_FILE,
      withSessions([
        {
          ...TWO_SESSIONS.sessions[1],
          queued: [mail, notice],
          returned: [mail],
        },
      ]),
    );

    await test.open.load();

    expect(test.logged).toEqual([
      '2 saved mail message(s) dropped: the mailbox owes them',
      '1 saved notice message(s) of an older build dropped: nothing delivers them again',
    ]);
  });

  it.each([
    { file: 'not JSON', text: '{oops' },
    { file: 'sessions not an array', text: withSessions('x') },
    {
      file: 'a record missing profile',
      text: withSessions([
        {
          hostSessionId: 's-alpha',
          projectDir: '/work/alpha',
          sent: true,
          busy: false,
        },
      ]),
    },
    {
      file: 'a title a number',
      text: withSessions([
        {
          ...TWO_SESSIONS.sessions[0],
          titles: { user: null, agent: 7, firstMessage: null },
        },
      ]),
    },
    {
      file: 'harness a number',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], harness: 7 }]),
    },
    {
      file: 'busy a string',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], busy: 'yes' }]),
    },
    {
      file: 'queued holding a message whose text is a number',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], queued: [{ text: 1 }] },
      ]),
    },
    {
      file: 'launchControls holding a number',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], launchControls: { effort: 1 } },
      ]),
    },
    {
      file: 'controls holding one with no id',
      text: withSessions([
        {
          ...TWO_SESSIONS.sessions[0],
          controls: [{ label: 'Mode', choices: [], value: null }],
        },
      ]),
    },
    {
      file: 'confirmedPicks holding a number',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], confirmedPicks: { effort: 1 } },
      ]),
    },
    {
      file: 'returned holding a message whose text is a number',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], returned: [{ text: 1 }] },
      ]),
    },
    {
      file: 'returnedDrops a string',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], returnedDrops: 'user-1' },
      ]),
    },
    {
      file: 'activeMs negative',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], activeMs: -1 }]),
    },
    {
      file: 'activeMs a string',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], activeMs: '42000' }]),
    },
    {
      file: 'rowId a number',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], rowId: 7 }]),
    },
    {
      file: 'launchResume a string',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], launchResume: 'yes' },
      ]),
    },
    {
      file: 'launchHeadless a string',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], launchHeadless: 'yes' },
      ]),
    },
    {
      file: 'unattended a string',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], unattended: 'yes' }]),
    },
    {
      file: 'permissions not a mode',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], permissions: 'yes' }]),
    },
    {
      file: 'isTitledAtLaunch a string',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], isTitledAtLaunch: 'yes' },
      ]),
    },
    {
      file: 'role a number',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], role: 7 }]),
    },
    {
      file: 'headless a string',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], headless: 'yes' }]),
    },
    {
      file: 'pins holding a number block',
      text: withSessions([
        {
          ...TWO_SESSIONS.sessions[0],
          pins: { held: [1], launch: null, due: false },
        },
      ]),
    },
    {
      file: 'unblockedAt a string',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], unblockedAt: 'now' }]),
    },
    {
      file: 'typed holding a number',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], typed: [1] }]),
    },
    {
      file: 'instructions a string',
      text: withSessions([
        { ...TWO_SESSIONS.sessions[0], instructions: 'own note' },
      ]),
    },
    {
      file: 'owner a number',
      text: withSessions([{ ...TWO_SESSIONS.sessions[0], owner: 7 }]),
    },
    {
      file: 'selectedHostSessionId a number',
      text: JSON.stringify({ ...TWO_SESSIONS, selectedHostSessionId: 7 }),
    },
  ])('load_FileShape_ReadsOrRejects: $file → rejects', async (row) => {
    const test = setUp();
    await test.data.write(OPEN_SESSIONS_FILE, row.text);

    await expect(test.open.load()).rejects.toThrow(UNREADABLE);
  });

  it('save_AfterUnreadableLoad_WritesNothing', async () => {
    const test = setUp();
    const text = '{"sessions": "x"}';
    await test.data.write(OPEN_SESSIONS_FILE, text);

    await expect(test.open.load()).rejects.toThrow(UNREADABLE);
    await expect(test.open.save(TWO_SESSIONS)).rejects.toThrow(UNREADABLE);
    expect(await test.data.read(OPEN_SESSIONS_FILE)).toBe(text);
  });

  it('save_HeadlessRow_RoundTrips', async () => {
    const test = setUp();

    await test.open.save(TWO_SESSIONS);

    const loaded = await test.open.load();
    expect(loaded.sessions.map((session) => session.headless)).toEqual([
      true,
      false,
    ]);
  });

  // Breaks if the file writes or reads back a row's permissions wrong.
  it('save_PermissiveRow_RoundTrips', async () => {
    const test = setUp();

    await test.open.save(TWO_SESSIONS);

    const loaded = await test.open.load();
    expect(loaded.sessions.map((session) => session.permissions)).toEqual([
      'auto',
      'default',
    ]);
  });

  it('save_TwoCallsInARow_FileHoldsTheSecond', async () => {
    const test = setUp();

    const first = test.open.save(TWO_SESSIONS);
    const second = test.open.save(ONE_SESSION);
    await Promise.all([first, second]);

    expect(await test.saved()).toEqual(ONE_SESSION);
  });
});
