import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeProcesses } from '../../shared/fake-processes';
import { createMemoryFiles } from '../../shared/memory-files';
import { posixPaths } from '../../shared/paths/posix-paths';
import { scopedFiles } from '../../shared/scoped-files';
import { createActionRegistry } from './action-registry';
import { createDriveCommands } from './drive-commands';
import { type FakeAnswer, fakeDrivenWindow } from './fake-driven-window';
import { createFrameRecorder } from './frame-recorder';
import { STEP_TIMEOUT_MS } from './page-driver';

const HOME = '/run/home';
const SETTINGS = `${HOME}/.config/wigley-ai-gui/settings.json`;

// The answers a ready page gives the drive's waits: ready for keys, no start
// failure, and three frames drawn at once.
const READY_PAGE: FakeAnswer[] = [
  ['dataset.ready', () => true],
  ['dataset.startFailed', () => null],
  ['window.redrawFrames = 0', () => undefined],
  ['window.redrawFrames', () => 3],
];

// Commands over a fake window whose page log `log` gives, newest first, and
// whose config changes whenever a file under the home is written, and whose
// run log goes to `logged`; `answers` come ahead of a ready page's.
function setUp(log: () => string[], answers: FakeAnswer[] = []) {
  const fake = fakeDrivenWindow([...answers, ...READY_PAGE, ['#log li', log]]);
  const files = createMemoryFiles();
  const configListeners = new Set<() => void>();
  const logged: string[] = [];
  const quitCalls: boolean[] = [];
  const commands = createDriveCommands({
    window: fake.window,
    actions: createActionRegistry(),
    homeFiles: scopedFiles(files, HOME, posixPaths),
    runDir: '/run',
    files,
    recorder: createFrameRecorder({
      window: fake.window,
      files,
      processes: new FakeProcesses(),
      runDir: '/run',
    }),
    configChanged: (listener) => {
      configListeners.add(listener);
      return { dispose: () => configListeners.delete(listener) };
    },
    quit: (keepSessions) => quitCalls.push(keepSessions),
    log: (source, message) => logged.push(`[${source}] ${message}`),
  });
  const changeConfigOnWrite = () =>
    files.watch(HOME, () => {
      for (const listener of configListeners) {
        listener();
      }
    });
  return { fake, files, commands, changeConfigOnWrite, logged, quitCalls };
}

// A press target whose centre is at (60, 40), shown and uncovered.
const TARGET_AT_60X40: FakeAnswer = [
  'elementFromPoint',
  () => ({ x: 60, y: 40, isShown: true, isInWindow: true, cover: null }),
];

afterEach(() => {
  vi.useRealTimers();
});

describe('createDriveCommands', () => {
  it('key_LogGainsTwoLinesAfterTheKey_ReturnsBothOldestFirst', async () => {
    const { fake, commands } = setUp(() =>
      fake.inputs.length === 0
        ? ['[a] before']
        : ['[x] second', '[x] first', '[a] before'],
    );

    const result = await commands.run('key', { keys: ['j'] });

    expect(result).toEqual({ lines: ['[x] first', '[x] second'] });
  });

  it('key_PageReloadsAfterTheKeyLands_SendsItOnceAndReturnsTheReloadedLog', async () => {
    let hasReloaded = false;
    const { fake, commands } = setUp(() => {
      if (fake.inputs.length === 0) {
        return ['[a] before'];
      }
      if (!hasReloaded) {
        hasReloaded = true;
        fake.navigate();
      }
      return ['[x] reloaded'];
    });

    const result = await commands.run('key', { keys: ['j'] });

    expect(result).toEqual({ lines: ['[x] reloaded'] });
    expect(
      fake.inputs.filter((input) => input.type === 'keyDown'),
    ).toHaveLength(1);
  });

  it.each([
    {
      case: 'transparency is set at its dotted path, the rest kept, and applied',
      name: 'transparency',
      value: 'reduced',
      written: {
        transparency: 'reduced',
        workflow: { off: [] },
      },
    },
    {
      case: 'a nested new key is set at its dotted path, the rest kept, and applied',
      name: 'workflow.layout',
      value: 'mine',
      written: {
        transparency: 'full',
        workflow: { off: [], layout: 'mine' },
      },
    },
    {
      case: 'a new object is set at its dotted path, the rest kept, and applied',
      name: 'keys.whichKeyTimeoutMs',
      value: 50,
      written: {
        transparency: 'full',
        workflow: { off: [] },
        keys: { whichKeyTimeoutMs: 50 },
      },
    },
  ])('setting: $case', async ({ name, value, written }) => {
    const { files, commands, changeConfigOnWrite } = setUp(() => []);
    await files.write(
      SETTINGS,
      '{ "transparency": "full", "workflow": { "off": [] } }',
    );
    changeConfigOnWrite();

    const result = await commands.run('setting', { name, value });

    expect(JSON.parse(await files.read(SETTINGS))).toEqual(written);
    expect(result).toEqual({ lines: [], applied: true });
  });

  it.each([
    {
      case: 'a trailing dot is refused and the file is unchanged',
      name: 'workflow.',
      error: '"workflow."',
    },
    {
      case: 'a leading dot is refused and the file is unchanged',
      name: '.autoStartSeconds',
      error: '".autoStartSeconds"',
    },
    {
      case: 'a parent that is not an object is refused and the file is unchanged',
      name: 'transparency.level',
      error: 'transparency is not a JSON object',
    },
  ])('setting: $case', async ({ name, error }) => {
    const { files, commands } = setUp(() => []);
    const before = '{ "transparency": "full" }';
    await files.write(SETTINGS, before);

    await expect(commands.run('setting', { name, value: 1 })).rejects.toThrow(
      error,
    );
    expect(await files.read(SETTINGS)).toBe(before);
  });

  it('setting_ConfigNeverChanges_ResolvesNotAppliedAfterTheStepTimeout', async () => {
    vi.useFakeTimers();
    const { commands } = setUp(() => []);

    const result = commands.run('setting', { name: 'transparency', value: 1 });
    await vi.advanceTimersByTimeAsync(STEP_TIMEOUT_MS);

    expect(await result).toEqual({ lines: [], applied: false });
  });

  it('log_PageLogShorterThanSince_ReturnsEveryLineAsReloaded', async () => {
    const { commands } = setUp(() => ['[a] second', '[a] first']);

    const result = await commands.run('log', { since: 5 });

    expect(result).toEqual({
      lines: ['[a] first', '[a] second'],
      next: 2,
      reloaded: true,
    });
  });

  it('key_EmptyKeyList_RejectsNamingTheSpaceKeySpelling', async () => {
    const { fake, commands } = setUp(() => []);

    await expect(commands.run('key', { keys: [] })).rejects.toThrow(/Space/);
    expect(fake.inputs).toEqual([]);
  });

  it('run_AnyCommandButQuit_EmulatesFocusFirst', async () => {
    const { fake, commands } = setUp(() => []);

    await commands.run('ready', {});
    await commands.run('quit', {});

    expect(fake.focused.emulated).toBe(1);
  });

  it.each([
    { args: {}, outcome: 'ran', quits: [false] },
    { args: { keepSessions: true }, outcome: 'ran', quits: [true] },
    { args: { keepSessions: 'yes' }, outcome: 'rejected', quits: [] },
  ])(
    'quit_KeepSessions_PassesTheFlag ($args)',
    async ({ args, outcome, quits }) => {
      const { commands, quitCalls } = setUp(() => []);

      const ran = await commands.run('quit', args).then(
        () => 'ran',
        () => 'rejected',
      );
      await new Promise<void>((resolve) => setImmediate(resolve));

      expect(ran).toBe(outcome);
      expect(quitCalls).toEqual(quits);
    },
  );

  it('run_AnotherDebuggerHoldsThePage_RunsTheCommandAndLogsWhyFocusIsNotEmulated', async () => {
    const { fake, commands, logged } = setUp(() => []);
    fake.focused.failure = new Error('Another debugger is already attached');

    const result = await commands.run('ready', {});

    expect(result).toEqual({ ready: true, load: 0 });
    expect(logged).toEqual([
      expect.stringContaining('Another debugger is already attached'),
    ]);
  });

  it('waitLog_MatchingLineLoggedBeforeTheCall_ResolvesNotFound', async () => {
    const { commands } = setUp(() => ['[a] done']);

    const result = await commands.run('wait-log', {
      line: '[a] done',
      timeoutMs: 100,
    });

    expect(result).toEqual({ found: false });
  });

  it('waitLog_MatchingLineLoggedAfterTheCall_ResolvesFound', async () => {
    let reads = 0;
    const { commands } = setUp(() => {
      reads += 1;
      return reads <= 1 ? ['[a] done'] : ['[a] done', '[a] done'];
    });

    const result = await commands.run('wait-log', { line: '[a] done' });

    expect(result).toEqual({ found: true });
  });

  it('wait-log with a since of zero finds a line already logged', async () => {
    const { commands } = setUp(() => ['[a] done']);

    const result = await commands.run('wait-log', {
      line: '[a] done',
      since: 0,
      timeoutMs: 100,
    });

    expect(result).toEqual({ found: true });
  });

  it('wait-log with a since after the matching line does not find it', async () => {
    const { commands } = setUp(() => ['[a] other', '[a] done']);

    const result = await commands.run('wait-log', {
      line: '[a] done',
      since: 1,
      timeoutMs: 100,
    });

    expect(result).toEqual({ found: false });
  });

  it('a since at the end of the log finds the line logged after the call', async () => {
    let reads = 0;
    const { commands } = setUp(() => {
      reads += 1;
      return reads <= 1
        ? ['[a] other', '[a] first']
        : ['[a] done', '[a] other', '[a] first'];
    });

    const result = await commands.run('wait-log', {
      line: '[a] done',
      since: 2,
      timeoutMs: 1000,
    });

    expect(result).toEqual({ found: true });
  });

  it('a since past the end of the log counts every line, as after a reload', async () => {
    const { commands } = setUp(() => ['[a] other', '[a] done']);

    const result = await commands.run('wait-log', {
      line: '[a] done',
      since: 5,
      timeoutMs: 100,
    });

    expect(result).toEqual({ found: true });
  });

  it.each([
    { since: -1, error: 'wait-log since must be a whole number of 0 or more' },
    { since: 1.5, error: 'wait-log since must be a whole number of 0 or more' },
    { since: 'two', error: 'since must be a number' },
  ])(
    'wait-log rejects a since that is not a whole number ($since)',
    async ({ since, error }) => {
      const { commands } = setUp(() => []);

      await expect(
        commands.run('wait-log', { line: '[a] done', since }),
      ).rejects.toThrow(error);
    },
  );

  it('ready_PageLoadedTwice_ReturnsTheSecondLoad', async () => {
    const { fake, commands } = setUp(() => []);
    fake.navigate();
    fake.navigate();

    const result = await commands.run('ready', {});

    expect(result).toEqual({ ready: true, load: 2 });
  });

  it('ready_PageNavigatesDuringTheReadyCheck_ReturnsTheLoadAfterIt', async () => {
    let checks = 0;
    const { fake, commands } = setUp(
      () => [],
      [
        [
          'dataset.ready',
          () => {
            checks += 1;
            // The first check is the command's own wait for the page.
            if (checks === 2) {
              fake.navigate();
            }
            return true;
          },
        ],
      ],
    );
    fake.navigate();

    const result = await commands.run('ready', {});

    expect(result).toEqual({ ready: true, load: 2 });
  });

  it('ready_PageNavigatesDuringTheStartFailureRead_ReturnsTheLoadAfterIt', async () => {
    let reads = 0;
    const { fake, commands } = setUp(
      () => [],
      [
        [
          'dataset.startFailed',
          () => {
            reads += 1;
            // The first read is the command's own wait for the page.
            if (reads === 2) {
              fake.navigate();
            }
            return null;
          },
        ],
      ],
    );
    fake.navigate();

    const result = await commands.run('ready', {});

    expect(result).toEqual({ ready: true, load: 2 });
  });

  it('ready_PageNeverAnswers_RejectsSayingItNeverFinishedLoading', async () => {
    vi.useFakeTimers();
    const { commands } = setUp(
      () => [],
      [['dataset.ready', () => new Promise(() => {})]],
    );

    const result = commands.run('ready', {});
    const rejected = expect(result).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(30_000);

    await rejected;
  });

  it('ready_StaleCheckSettlesWhileTheLatestHangs_RejectsSayingItNeverFinishedLoading', async () => {
    vi.useFakeTimers();
    let checks = 0;
    const { commands } = setUp(
      () => [],
      [
        [
          'dataset.ready',
          () =>
            ++checks === 1
              ? new Promise((resolve) => setTimeout(() => resolve(false), 2500))
              : new Promise(() => {}),
        ],
      ],
    );

    const result = commands.run('ready', {});
    const rejected = expect(result).rejects.toThrow();
    // The first check passes its 2 s cap, and one poll gap later the second
    // check starts, before the first settles at 2.5 s.
    await vi.advanceTimersByTimeAsync(2050);
    expect(checks).toBe(2);
    await vi.advanceTimersByTimeAsync(28_000);

    await rejected;
  });

  it('click_NoElementMatches_RejectsNamingTheSelector', async () => {
    const { commands } = setUp(() => [], [['querySelector(', () => null]]);

    await expect(
      commands.run('click', { selector: '.missing' }),
    ).rejects.toThrow('.missing');
  });

  it('drag_WithHold_EndsOnAHeldMoveAndSendsNoMouseUp', async () => {
    const { fake, commands } = setUp(() => [], [TARGET_AT_60X40]);

    await commands.run('drag', {
      selector: '.handle',
      dx: 40,
      dy: 0,
      hold: true,
    });

    expect(fake.inputs.at(-1)).toMatchObject({
      type: 'mouseMove',
      x: 100,
      y: 40,
      modifiers: ['leftbuttondown'],
    });
    expect(fake.inputs.some((input) => input.type === 'mouseUp')).toBe(false);
  });

  it('drag_WithOffsets_AsksForThePointOffTheCentre', async () => {
    const { fake, commands } = setUp(() => [], [TARGET_AT_60X40]);
    const scripts: string[] = [];
    const run = fake.window.run;
    fake.window.run = <T>(script: string) => {
      scripts.push(script);
      return run<T>(script);
    };

    await commands.run('drag', {
      selector: '.handle',
      dx: 40,
      dy: 0,
      offsetX: 10,
      offsetY: -5,
    });

    expect(scripts.join('\n')).toContain('width / 2 + 10');
    expect(scripts.join('\n')).toContain('height / 2 + -5');
  });

  it('release_AfterAHeldDrag_SendsOneMouseUpAtTheEndPointAndReturnsItsLines', async () => {
    const { fake, commands } = setUp(
      () =>
        fake.inputs.some((input) => input.type === 'mouseUp')
          ? ['[x] dropped', '[a] before']
          : ['[a] before'],
      [TARGET_AT_60X40],
    );
    await commands.run('drag', {
      selector: '.handle',
      dx: 40,
      dy: 0,
      hold: true,
    });
    const sentBefore = fake.inputs.length;

    const result = await commands.run('release', {});

    expect(fake.inputs.slice(sentBefore)).toEqual([
      expect.objectContaining({
        type: 'mouseUp',
        button: 'left',
        x: 100,
        y: 40,
        modifiers: [],
      }),
    ]);
    expect(result).toEqual({ lines: ['[x] dropped'] });
  });

  it('clickOrDrag_WhileADragIsHeld_RejectsNamingTheHeldSelectorAndSendsNothing', async () => {
    const { fake, commands } = setUp(() => [], [TARGET_AT_60X40]);
    await commands.run('drag', {
      selector: '.handle',
      dx: 40,
      dy: 0,
      hold: true,
    });
    const sentBefore = fake.inputs.length;

    await expect(
      commands.run('click', { selector: '.button' }),
    ).rejects.toThrow('.handle');
    await expect(
      commands.run('drag', { selector: '.other', dx: 10, dy: 0 }),
    ).rejects.toThrow('.handle');
    expect(fake.inputs).toHaveLength(sentBefore);
  });

  it('release_AfterAHeldHtml5Drag_DropsItAtTheEndPointThenLiftsTheButton', async () => {
    const { fake, commands } = setUp(() => [], [TARGET_AT_60X40]);
    const send = fake.window.sendInput;
    fake.window.sendInput = (input) => {
      send(input);
      if (input.type === 'mouseMove' && fake.dragging.holding) {
        fake.dragging.isHeld = true;
      }
    };
    await commands.run('drag', {
      selector: '.handle',
      dx: 40,
      dy: 0,
      hold: true,
    });
    expect(fake.dragging.steps.map(({ step }) => step)).not.toContain('drop');

    await commands.run('release', {});

    expect(fake.dragging.steps.at(-1)).toEqual({ step: 'drop', x: 100, y: 40 });
    expect(fake.inputs.at(-1)).toMatchObject({ type: 'mouseUp', x: 100 });
    expect(fake.dragging.holding).toBe(false);
  });

  // A drop that threw left the button down and the drive holding drags.
  it('release_DropThrows_StillLiftsTheButtonAndStopsHoldingDrags', async () => {
    const { fake, commands } = setUp(() => [], [TARGET_AT_60X40]);
    await commands.run('drag', {
      selector: '.handle',
      dx: 40,
      dy: 0,
      hold: true,
    });
    fake.dragging.isHeld = true;
    fake.window.sendDrag = () => Promise.reject(new Error('drop failed'));

    await expect(commands.run('release', {})).rejects.toThrow('drop failed');

    expect(fake.inputs.at(-1)).toMatchObject({ type: 'mouseUp', x: 100 });
    expect(fake.dragging.holding).toBe(false);
  });

  it('release_NoDragHeld_RejectsSayingToDragWithHoldFirst', async () => {
    const { fake, commands } = setUp(() => []);

    await expect(commands.run('release', {})).rejects.toThrow();
    expect(fake.inputs).toEqual([]);
  });

  it('screenshot_MatchHasNoSize_RejectsSayingItIsNotShown', async () => {
    const { commands } = setUp(
      () => [],
      [['querySelector(', () => ({ x: 10, y: 20, width: 0, height: 0 })]],
    );

    await expect(
      commands.run('screenshot', { name: 'empty', selector: '.hidden' }),
    ).rejects.toThrow('.hidden');
  });

  it('record_StartNameLeavesTheVideosFolder_RejectsAndRecordsNothing', async () => {
    const { commands } = setUp(() => []);

    await expect(
      commands.run('record', { action: 'start', name: '../escape' }),
    ).rejects.toThrow('../escape');
    await expect(commands.run('record', { action: 'stop' })).rejects.toThrow();
  });
});
