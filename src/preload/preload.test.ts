import { describe, expect, it, vi } from 'vitest';
import {
  type Bridge,
  BRIDGE_CHANNELS,
  type PluginPartsRequest,
} from '../contracts/bridge';
import type { CommandHop, CommandOutcome } from '../contracts/commands';
import type { SlotChange } from '../contracts/state';
import { gateExternalLinks } from '../shared/external-links';
import './preload';

const electron = vi.hoisted(() => {
  const exposed: { wigley?: unknown } = {};
  const onCalls: [string, (...args: unknown[]) => void][] = [];
  const sends: unknown[][] = [];
  const handlers: Record<string, (...args: unknown[]) => unknown> = {};
  return {
    exposed,
    onCalls,
    sends,
    handlers,
    contextBridge: {
      exposeInMainWorld: (name: 'wigley', api: unknown) => {
        exposed[name] = api;
      },
    },
    ipcRenderer: {
      send: (channel: string, ...args: unknown[]) => {
        sends.push([channel, ...args]);
      },
      on: (channel: string, listener: (...args: unknown[]) => void) => {
        onCalls.push([channel, listener]);
      },
      // Rejects as Electron does: main's error under the channel's prefix.
      invoke: async (channel: string, ...args: unknown[]) => {
        try {
          return await handlers[channel](...args);
        } catch (error) {
          throw new Error(
            `Error invoking remote method '${channel}': ${String(error)}`,
            { cause: error },
          );
        }
      },
    },
    webUtils: {},
  };
});
vi.mock('electron', () => electron);

const bridge = (electron.exposed.wigley as { claim(): Bridge }).claim();

function sendFromMain(toPlugin: string, message: string, data: unknown) {
  for (const [channel, listener] of electron.onCalls) {
    if (channel === BRIDGE_CHANNELS.pluginMessage) {
      listener({}, toPlugin, message, data);
    }
  }
}

function pushFromMain(seq: number, change: SlotChange) {
  for (const [channel, listener] of electron.onCalls) {
    if (channel === BRIDGE_CHANNELS.stateChanged) {
      listener({}, seq, change);
    }
  }
}

describe('preload onStateChange', () => {
  it('delivers each push on one ipcRenderer listener until dispose', () => {
    const change: SlotChange = { id: 'p.v', kind: 'value', value: 1 };
    const first: [number, SlotChange][] = [];
    const second: [number, SlotChange][] = [];
    const firstHandle = bridge.onStateChange((seq, pushed) =>
      first.push([seq, pushed]),
    );
    bridge.onStateChange((seq, pushed) => second.push([seq, pushed]));

    pushFromMain(3, change);
    firstHandle.dispose();
    pushFromMain(5, change);

    expect(first).toEqual([[3, change]]);
    expect(second).toEqual([
      [3, change],
      [5, change],
    ]);
    expect(
      electron.onCalls.filter(
        ([channel]) => channel === BRIDGE_CHANNELS.stateChanged,
      ),
    ).toHaveLength(1);
  });
});

describe('preload onMessage', () => {
  it('hands a message only to its plugin and message name, in registration order', () => {
    const heard: string[] = [];
    const hearer = (name: string) => (data: unknown) => {
      heard.push(`${name} ${String(data)}`);
    };
    bridge.onMessage('routed', 'shown', hearer('first'));
    bridge.onMessage('routed', 'hidden', hearer('other message'));
    bridge.onMessage('routed-other', 'shown', hearer('other plugin'));
    bridge.onMessage('routed', 'shown', hearer('second'));

    sendFromMain('routed', 'shown', 1);

    expect(heard).toEqual(['first 1', 'second 1']);
  });

  it('keeps one ipcRenderer listener however many registrations it holds', () => {
    for (let count = 0; count < 20; count++) {
      bridge.onMessage(`counted-${count}`, 'shown', () => {});
    }

    const pluginMessageCalls = electron.onCalls.filter(
      ([channel]) => channel === BRIDGE_CHANNELS.pluginMessage,
    );
    expect(pluginMessageCalls).toHaveLength(1);
  });

  it('holds a listener added during a delivery until the next message', () => {
    const late: unknown[] = [];
    let added = false;
    bridge.onMessage('reentrant', 'shown', () => {
      if (!added) {
        added = true;
        bridge.onMessage('reentrant', 'shown', (data) => late.push(data));
      }
    });

    sendFromMain('reentrant', 'shown', 1);
    sendFromMain('reentrant', 'shown', 2);

    expect(late).toEqual([2]);
  });
});

describe('preload chooseFolder and openExternal', () => {
  it.each([
    {
      case: 'chooseFolder',
      channel: BRIDGE_CHANNELS.chooseFolder,
      call: () => bridge.chooseFolder(),
    },
    {
      case: 'openExternal',
      channel: BRIDGE_CHANNELS.openExternal,
      call: () => bridge.openExternal('https://example.invalid'),
    },
  ])(
    'chooseFolder_And_openExternal_MainRejects_CarryMainsText: $case',
    async ({ channel, call }) => {
      electron.handlers[channel] = () => {
        throw new Error('main said no');
      };

      await expect(call()).rejects.toThrow(/^main said no$/);
    },
  );

  it('openExternal_FileUrl_RejectsWithTheGateText', async () => {
    const open = gateExternalLinks(async () => undefined);
    electron.handlers[BRIDGE_CHANNELS.openExternal] = (url) =>
      open(url as string);

    await expect(bridge.openExternal('file:///x')).rejects.toThrow(
      /^Refused to open file:\/\/\/x: /,
    );
  });
});

describe('preload runCommand', () => {
  it('runCommand_Hop_IsTheThirdInvokeArgument', async () => {
    const invoked: unknown[][] = [];
    electron.handlers[BRIDGE_CHANNELS.commandRun] = (...args) => {
      invoked.push([BRIDGE_CHANNELS.commandRun, ...args]);
      return 'ran';
    };
    const hop: CommandHop = { callerSessionId: 'c1', reportErrors: true };

    await expect(bridge.runCommand('p.go', 3, hop)).resolves.toBe('ran');

    expect(invoked).toEqual([[BRIDGE_CHANNELS.commandRun, 'p.go', 3, hop]]);
  });
});

describe('preload onRunCommand', () => {
  function runFromMain(
    request: number,
    id: string,
    arg: unknown,
    hop?: CommandHop,
  ) {
    const added = electron.onCalls.filter(
      ([channel]) => channel === BRIDGE_CHANNELS.commandRunInPage,
    );
    added.at(-1)?.[1]({}, request, id, arg, hop);
  }

  const reportingHop: CommandHop = {
    targetSessionId: 's1',
    callerSessionId: 'c1',
    reportErrors: true,
  };

  it.each([
    {
      case: 'resolves',
      hop: undefined,
      heardHop: {},
      settle: (): Promise<CommandOutcome> => Promise.resolve('ran'),
      done: [BRIDGE_CHANNELS.commandRunDone, 7, 'ran', null],
    },
    {
      case: 'rejects',
      hop: undefined,
      heardHop: {},
      settle: (): Promise<CommandOutcome> => Promise.reject(new Error('boom')),
      done: [BRIDGE_CHANNELS.commandRunDone, 7, 'skipped', 'boom'],
    },
    {
      case: 'rejects, with a reporting hop',
      hop: reportingHop,
      heardHop: reportingHop,
      settle: (): Promise<CommandOutcome> => Promise.reject(new Error('boom')),
      done: [BRIDGE_CHANNELS.commandRunDone, 7, 'skipped', 'boom'],
    },
  ])('onRunCommand_ListenerSettles_SendsDone: $case', async (row) => {
    electron.sends.length = 0;
    const heard: unknown[][] = [];
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    bridge.onRunCommand(async (id, arg, hop) => {
      heard.push([id, arg, hop]);
      await held;
      return row.settle();
    });

    runFromMain(7, 'p.go', 3, row.hop);
    await vi.waitFor(() => {
      expect(heard).toEqual([['p.go', 3, row.heardHop]]);
    });
    expect(electron.sends).toEqual([]);

    release();

    await vi.waitFor(() => {
      expect(electron.sends).toEqual([row.done]);
    });
  });
});

describe('preload onPluginParts', () => {
  function requestFromMain(request: number, parts: PluginPartsRequest) {
    const added = electron.onCalls.filter(
      ([channel]) => channel === BRIDGE_CHANNELS.pluginParts,
    );
    added.at(-1)?.[1]({}, request, parts);
  }

  it.each([
    {
      case: 'a reply is sent with its number',
      answer: () => Promise.resolve({ stopped: ['a'] }),
      sends: [[BRIDGE_CHANNELS.pluginPartsDone, 4, { stopped: ['a'] }]],
    },
    {
      case: 'a rejecting answer sends nothing',
      answer: () => Promise.reject(new Error('boom')),
      sends: [],
    },
  ])('onPluginParts_AnswerSettles_SendsDone: $case', async (row) => {
    electron.sends.length = 0;
    const heard: PluginPartsRequest[] = [];
    let settled = false;
    bridge.onPluginParts(async (request) => {
      heard.push(request);
      try {
        return await row.answer();
      } finally {
        settled = true;
      }
    });

    requestFromMain(4, { kind: 'stop', ids: ['a'] });

    await vi.waitFor(() => {
      expect(settled).toBe(true);
    });
    // A macrotask runs once every queued reply has been sent.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(heard).toEqual([{ kind: 'stop', ids: ['a'] }]);
    expect(electron.sends).toEqual(row.sends);
  });
});
