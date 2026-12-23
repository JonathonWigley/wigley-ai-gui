import { describe, expect, it } from 'vitest';
import type {
  AcceleratorBind,
  DefaultKeymap,
  EditorRemap,
  KeyBind,
  Keymap,
  PageBind,
  UserKeymap,
} from '../contracts/keymap';
import type { CommandInfo, PluginManifest } from '../contracts/plugin';
import type { AppConfig } from '../contracts/settings';
import { requireUnambiguousKeymap } from './keymap-checks';
import {
  appliedRemaps,
  commandInfos,
  defaultBindLines,
  defaultBindStanding,
  dependencyOrder,
  dependentsOf,
  disabledDependencyProblem,
  type DefaultKeyLayer,
  expandBind,
  mergeKeymap,
  neededBy,
  overrideSettings,
  pluginOptionalSettings,
  pluginSettingControls,
  pluginSettingInfo,
  pluginSettings,
  pluginThemeTokens,
  requireListed,
  runtimeLayerClash,
  scopeInfos,
  withAppliedList,
  withoutPluginBinds,
  withoutUndeclaredDefaults,
  withoutUnhandledRuntimeBinds,
} from './plugin-manifests';

function manifest(
  id: string,
  overrides: Partial<PluginManifest> = {},
): PluginManifest {
  return {
    id,
    label: id,
    description: 'A test plugin.',
    dependsOn: { main: [], page: [] },
    reads: { main: [], page: [] },
    commands: {},
    scopes: {},
    settings: {},
    settingInfo: {},
    themeTokens: {},
    ...overrides,
  };
}

function defaultKeymap(overrides: Partial<DefaultKeymap> = {}): DefaultKeymap {
  return {
    leader: '<Space>',
    groups: {},
    binds: [
      { keys: '<Leader>s', scope: 'any', command: 'core.save' },
      { keys: 'q', scope: 'any', command: 'core.quit' },
    ],
    remaps: [{ mode: 'insert', keys: 'jk', to: '<Esc>' }],
    app: [{ accelerator: 'CommandOrControl+W', command: 'core.close' }],
    intercept: [{ key: 'Tab', control: true, command: 'core.next' }],
    global: [{ accelerator: 'Alt+Space', command: 'window.summon' }],
    ...overrides,
  };
}

// A default keymap holding only `binds`.
function bindsOnly(...binds: KeyBind[]): DefaultKeymap {
  return defaultKeymap({ binds });
}

// A plugin declaring only `remaps`, depending in main on `dependsOn`.
function remapper(
  id: string,
  remaps: EditorRemap[],
  dependsOn: string[] = [],
): PluginManifest {
  return manifest(id, {
    dependsOn: { main: dependsOn, page: [] },
    keys: { remaps },
  });
}

const p = manifest('p', {
  commands: { go: { label: 'Go', group: 'Moves', runsIn: 'page' } },
  scopes: { view: 'In the view' },
  keys: {
    binds: [
      { keys: 'g', scope: 'view', command: 'go' },
      { keys: 'x', scope: 'any', command: 'go' },
      { keys: '<Leader>g', scope: 'view', command: 'go', where: 'box' },
    ],
    app: [{ accelerator: 'CommandOrControl+G', command: 'go' }],
    global: [{ accelerator: 'Alt+G', command: 'go' }],
    intercept: [{ key: 'g', meta: true, command: 'go' }],
  },
});

describe('mergeKeymap', () => {
  it('qualifies plugin commands and scopes and keeps the default binds', () => {
    const defaults = defaultKeymap();

    const merged = mergeKeymap(defaults, [p], {});

    expect(merged.page).toEqual([
      { keys: [' ', 's'], scope: 'any', command: 'core.save' },
      { keys: ['q'], scope: 'any', command: 'core.quit' },
      { keys: ['g'], scope: 'p.view', command: 'p.go' },
      { keys: ['x'], scope: 'any', command: 'p.go' },
    ]);
    expect(merged.editor).toEqual({
      leader: '<Space>',
      remaps: defaults.remaps,
      binds: [
        { keys: '<Leader>s', scope: 'any', command: 'core.save' },
        { keys: '<Leader>g', scope: 'p.view', command: 'p.go' },
      ],
    });
    expect(merged.app).toEqual([
      ...defaults.app,
      { accelerator: 'CommandOrControl+G', command: 'p.go' },
    ]);
    expect(merged.global).toEqual([
      ...defaults.global,
      { accelerator: 'Alt+G', command: 'p.go' },
    ]);
    expect(merged.intercept).toEqual([
      ...defaults.intercept,
      { key: 'g', meta: true, command: 'p.go' },
    ]);
  });

  it("keeps an editor bind's any scope unqualified", () => {
    const h = manifest('p', {
      commands: { go: { label: 'Go', group: 'Moves', runsIn: 'page' } },
      keys: {
        binds: [{ keys: '<Leader>h', scope: 'any', command: 'go' }],
      },
    });

    const merged = mergeKeymap(defaultKeymap(), [h], {});

    expect(merged.editor.binds).toContainEqual({
      keys: '<Leader>h',
      scope: 'any',
      command: 'p.go',
    });
  });

  it("puts the default binds first, then each plugin's in list order", () => {
    const q = manifest('q', {
      commands: { stop: { label: 'Stop', group: 'Moves', runsIn: 'page' } },
      keys: { binds: [{ keys: 's', scope: 'any', command: 'stop' }] },
    });

    const merged = mergeKeymap(defaultKeymap(), [q, p], {});

    expect(merged.page.map((bind) => bind.command)).toEqual([
      'core.save',
      'core.quit',
      'q.stop',
      'p.go',
      'p.go',
    ]);
  });

  it("a later plugin layer replaces an earlier one's bind", () => {
    const binding = (id: string, main: string[]) =>
      manifest(id, {
        dependsOn: { main, page: [] },
        reads: { main: [], page: [] },
        commands: { go: { label: 'Go', group: 'Moves', runsIn: 'page' } },
        keys: { binds: [{ keys: 'x', scope: 'any', command: 'go' }] },
      });

    const merged = mergeKeymap(
      defaultKeymap(),
      [binding('a', ['b']), binding('b', [])],
      {},
    );

    expect(merged.page.filter((bind) => bind.keys.join(' ') === 'x')).toEqual([
      { keys: ['x'], scope: 'any', command: 'a.go' },
    ]);
  });

  it('mergeKeymap_LeaderBind_FiresOnPageAndInBox', () => {
    const merged = mergeKeymap(
      bindsOnly({ keys: '<Leader>ks', scope: 'any', command: 'c' }),
      [],
      {},
    );

    expect(merged.page).toEqual([
      { keys: [' ', 'k', 's'], scope: 'any', command: 'c' },
    ]);
    expect(merged.editor.binds).toEqual([
      { keys: '<Leader>ks', scope: 'any', command: 'c' },
    ]);
  });

  it('mergeKeymap_RawKeys_FirePageOnly', () => {
    const merged = mergeKeymap(
      bindsOnly({ keys: 'gg', scope: 'any', command: 'c' }),
      [],
      {},
    );

    expect(merged.page).toEqual([
      { keys: ['g', 'g'], scope: 'any', command: 'c' },
    ]);
    expect(merged.editor.binds).toEqual([]);
  });

  it('mergeKeymap_NamedKey_ConvertsToPageKeyName', () => {
    const merged = mergeKeymap(
      bindsOnly({ keys: '<Esc>', scope: 'x', command: 'c' }),
      [],
      {},
    );

    expect(merged.page).toEqual([
      { keys: ['Escape'], scope: 'x', command: 'c' },
    ]);
  });

  it('mergeKeymap_WhereBox_FiresInBoxOnly', () => {
    const merged = mergeKeymap(
      bindsOnly({ keys: '<CR>', scope: 'x', command: 'c', where: 'box' }),
      [],
      {},
    );

    expect(merged.page).toEqual([]);
    expect(merged.editor.binds).toEqual([
      { keys: '<CR>', scope: 'x', command: 'c' },
    ]);
  });

  it('mergeKeymap_InsertMode_IsEditorOnly', () => {
    const merged = mergeKeymap(
      bindsOnly({ keys: '<CR>', scope: 'x', command: 'c', mode: 'insert' }),
      [],
      {},
    );

    expect(merged.page).toEqual([]);
    expect(merged.editor.binds).toEqual([
      { keys: '<CR>', scope: 'x', command: 'c', mode: 'insert' },
    ]);
  });

  it('mergeKeymap_Chord_IsPageBindOnly', () => {
    const merged = mergeKeymap(
      bindsOnly({ keys: '<A-o>', scope: 'any', command: 'c' }),
      [],
      {},
    );

    expect(merged.page).toEqual([
      { keys: ['<A-o>'], scope: 'any', command: 'c' },
    ]);
    expect(merged.editor.binds).toEqual([]);
  });

  it('mergeKeymap_UserLeader_RespellsPageLeader', () => {
    const merged = mergeKeymap(
      bindsOnly({ keys: '<Leader>ks', scope: 'any', command: 'c' }),
      [],
      { leader: ',' },
    );

    expect(merged.page).toEqual([
      { keys: [',', 'k', 's'], scope: 'any', command: 'c' },
    ]);
    expect(merged.editor.leader).toBe(',');
  });

  it('replaces both halves of a leader bind when the user types the leader as a space', () => {
    const merged = mergeKeymap(
      bindsOnly({ keys: '<Leader>x', scope: 'any', command: 'c' }),
      [],
      { binds: [{ keys: ' x', where: 'both', scope: 'any', command: 'user' }] },
    );

    expect(merged.page.map((bind) => bind.command)).toEqual(['user']);
    expect(merged.editor.binds.map((bind) => bind.command)).toEqual(['user']);
  });

  it('mergeKeymap_UserBind_ReplacesBothHalves', () => {
    const merged = mergeKeymap(
      bindsOnly({ keys: '<Leader>ks', scope: 'any', command: 'c' }),
      [],
      { binds: [{ keys: '<Leader>ks', scope: 'any', command: 'user' }] },
    );

    expect(merged.page).toEqual([
      { keys: [' ', 'k', 's'], scope: 'any', command: 'user' },
    ]);
    expect(merged.editor.binds).toEqual([
      { keys: '<Leader>ks', scope: 'any', command: 'user' },
    ]);
  });

  it('mergeKeymap_UserBindOfADefaultCommand_ComesBeforeItsDefaultBinds', () => {
    const merged = mergeKeymap(
      bindsOnly(
        { keys: 'q', scope: 'any', command: 'other' },
        { keys: '<A-o>', scope: 'any', command: 'next' },
        { keys: '<Leader>n', scope: 'any', command: 'next' },
      ),
      [],
      {
        binds: [
          { keys: '<A-u>', scope: 'any', command: 'next' },
          { keys: '<Leader>u', scope: 'any', command: 'next' },
        ],
      },
    );

    expect(merged.page).toEqual([
      { keys: ['q'], scope: 'any', command: 'other' },
      { keys: ['<A-u>'], scope: 'any', command: 'next' },
      { keys: [' ', 'u'], scope: 'any', command: 'next' },
      { keys: ['<A-o>'], scope: 'any', command: 'next' },
      { keys: [' ', 'n'], scope: 'any', command: 'next' },
    ]);
    expect(merged.editor.binds).toEqual([
      { keys: '<Leader>u', scope: 'any', command: 'next' },
      { keys: '<Leader>n', scope: 'any', command: 'next' },
    ]);
  });

  it('mergeKeymap_Unbind_RemovesBothHalves', () => {
    const merged = mergeKeymap(
      bindsOnly({ keys: '<Leader>ks', scope: 'any', command: 'c' }),
      [],
      { unbind: [{ keys: '<Leader>ks', scope: 'any' }] },
    );

    expect(merged.page).toEqual([]);
    expect(merged.editor.binds).toEqual([]);
  });

  it('mergeKeymap_UnbindWhereBox_KeepsPageHalf', () => {
    const merged = mergeKeymap(
      bindsOnly({ keys: '<Leader>ks', scope: 'any', command: 'c' }),
      [],
      { unbind: [{ keys: '<Leader>ks', scope: 'any', where: 'box' }] },
    );

    expect(merged.page).toEqual([
      { keys: [' ', 'k', 's'], scope: 'any', command: 'c' },
    ]);
    expect(merged.editor.binds).toEqual([]);
  });

  it('mergeKeymap_UserGroup_ReplacesDefaultName', () => {
    const merged = mergeKeymap(
      defaultKeymap({
        groups: { '<Leader>k': 'windows', '<Leader>z': 'debug' },
      }),
      [],
      { groups: { '<Leader>k': 'panes' } },
    );

    expect(merged.groups).toEqual({
      '<Leader>k': 'panes',
      '<Leader>z': 'debug',
    });
  });

  it('mergeKeymap_ManifestGroup_LayersBetweenDefaultAndUser', () => {
    const plugin = manifest('p', {
      keys: { groups: { '<Leader>k': 'panes', '<Leader>m': 'moves' } },
    });

    const merged = mergeKeymap(
      defaultKeymap({
        groups: { '<Leader>k': 'windows', '<Leader>z': 'debug' },
      }),
      [plugin],
      { groups: { '<Leader>m': 'motions' } },
    );

    expect(merged.groups).toEqual({
      '<Leader>k': 'panes',
      '<Leader>z': 'debug',
      '<Leader>m': 'motions',
    });
  });

  // `defaultKeymap()` remaps `jk` in insert mode to `<Esc>`.
  const toEsc: EditorRemap = { mode: 'insert', keys: 'jk', to: '<Esc>' };
  const toBracket: EditorRemap = { mode: 'insert', keys: 'jk', to: '<C-[>' };
  const toCtrlC: EditorRemap = { mode: 'insert', keys: 'jk', to: '<C-c>' };
  const normalJk: EditorRemap = { mode: 'normal', keys: 'jk', to: 'gg' };

  it.each<{
    case: string;
    manifests: PluginManifest[];
    user: UserKeymap;
    expected: EditorRemap[];
  }>([
    {
      case: 'plugin replaces the default on the same mode and keys',
      manifests: [remapper('p', [toBracket])],
      user: {},
      expected: [toBracket],
    },
    {
      case: 'a dependent plugin replaces its dependency',
      manifests: [remapper('a', [toCtrlC], ['b']), remapper('b', [toBracket])],
      user: {},
      expected: [toCtrlC],
    },
    {
      case: "the user's remap replaces the plugin's",
      manifests: [remapper('p', [toBracket])],
      user: { remaps: [toCtrlC] },
      expected: [toCtrlC],
    },
    {
      case: 'another mode appends',
      manifests: [remapper('p', [normalJk])],
      user: {},
      expected: [toEsc, normalJk],
    },
  ])(
    'mergeKeymap_ManifestRemap_LayersBetweenDefaultAndUser: $case',
    ({ manifests, user, expected }) => {
      const merged = mergeKeymap(defaultKeymap(), manifests, user);

      expect(merged.editor.remaps).toEqual(expected);
    },
  );
});

describe('expandBind', () => {
  it.each([
    { where: undefined, page: true, editor: true },
    { where: 'box' as const, page: false, editor: true },
    { where: 'page' as const, page: true, editor: false },
  ])('expandBind_Arg_ReachesBothHalves: $where', ({ where, page, editor }) => {
    const halves = expandBind(
      { keys: '<Leader>x', scope: 'any', command: 'r.go', arg: 3, where },
      '<Space>',
    );

    expect(halves.page?.arg).toBe(page ? 3 : undefined);
    expect(halves.editor?.arg).toBe(editor ? 3 : undefined);
  });

  it.each(['<A-o>', '<Tab>', '<tab>'])(
    'expandBind_ChordInBox_Throws %s',
    (keys) => {
      expect(() =>
        expandBind(
          { keys, scope: 'any', command: 'c', where: 'box' },
          '<Space>',
        ),
      ).toThrow(`${keys} is a chord`);
    },
  );

  it('throws on a bind with a mode and where page', () => {
    expect(() =>
      expandBind(
        {
          keys: 'x',
          scope: 'any',
          command: 'c',
          mode: 'normal',
          where: 'page',
        },
        '<Space>',
      ),
    ).toThrow('where "page"');
  });

  it("leaves a box-only bind's keys unconverted", () => {
    expect(
      expandBind(
        { keys: 'g<Tab>', scope: 'any', command: 'c', where: 'box' },
        '<Space>',
      ),
    ).toEqual({
      page: null,
      editor: { keys: 'g<Tab>', scope: 'any', command: 'c' },
    });
  });
});

describe('defaultBindStanding', () => {
  const leader = '<Space>';

  it('defaultBindStanding_EnterSpelledCR_IsReplaced', () => {
    const user = { keys: 'g<Enter>', scope: 's', command: 'b' };

    expect(
      defaultBindStanding(
        { keys: 'g<CR>', scope: 's', command: 'a' },
        { binds: [user] },
        leader,
      ),
    ).toEqual({ page: { state: 'replaced', by: user }, editor: null });
  });

  it('defaultBindStanding_SpaceInLowerCase_IsReplaced', () => {
    const user = { keys: '<space>x', scope: 's', command: 'b' };

    expect(
      defaultBindStanding(
        { keys: '<Space>x', scope: 's', command: 'a' },
        { binds: [user] },
        leader,
      ).page,
    ).toEqual({ state: 'replaced', by: user });
  });

  it('defaultBindStanding_PageUserBindOverBoxDefault_StaysActive', () => {
    expect(
      defaultBindStanding(
        { keys: 'x', scope: 's', command: 'a', where: 'box' },
        { binds: [{ keys: 'x', scope: 's', command: 'b' }] },
        leader,
      ),
    ).toEqual({ page: null, editor: { state: 'active' } });
  });

  it('defaultBindStanding_InsertUserBindOverPageDefault_StaysActive', () => {
    expect(
      defaultBindStanding(
        { keys: '<CR>', scope: 's', command: 'a' },
        { binds: [{ keys: '<CR>', scope: 's', command: 'b', mode: 'insert' }] },
        leader,
      ),
    ).toEqual({ page: { state: 'active' }, editor: null });
  });

  it('defaultBindStanding_ModeUnbindWithoutWhere_RemovesBoxModeDefault', () => {
    const entry = { keys: '<CR>', scope: 's', mode: 'insert' as const };

    expect(
      defaultBindStanding(
        {
          keys: '<CR>',
          scope: 's',
          command: 'a',
          mode: 'insert',
          where: 'box',
        },
        { unbind: [entry] },
        leader,
      ),
    ).toEqual({ page: null, editor: { state: 'removed', by: entry } });
  });

  it('defaultBindStanding_LeaderSpelledOut_FiresOnThePageOnly', () => {
    const entry = { keys: '<Space>x', scope: 's', where: 'page' as const };

    expect(
      defaultBindStanding(
        { keys: '<Space>x', scope: 's', command: 'a' },
        { unbind: [entry] },
        leader,
      ),
    ).toEqual({ page: { state: 'removed', by: entry }, editor: null });
  });

  it('defaultBindStanding_PageUnbindOverBothDefault_RemovesPageHalf', () => {
    const entry = { keys: 'x', scope: 's' };

    expect(
      defaultBindStanding(
        { keys: 'x', scope: 's', command: 'a', where: 'both' },
        { unbind: [entry] },
        leader,
      ),
    ).toEqual({
      page: { state: 'removed', by: entry },
      editor: { state: 'active' },
    });
  });

  it('defaultBindStanding_PageUserBindOverLeaderDefault_ReplacesPageHalf', () => {
    const user = {
      keys: '<Leader>x',
      scope: 's',
      command: 'b',
      where: 'page' as const,
    };

    expect(
      defaultBindStanding(
        { keys: '<Leader>x', scope: 's', command: 'a' },
        { binds: [user] },
        leader,
      ),
    ).toEqual({
      page: { state: 'replaced', by: user },
      editor: { state: 'active' },
    });
  });

  it('defaultBindStanding_UnbindAndUserBind_IsRemoved', () => {
    const entry = { keys: 'x', scope: 's' };

    expect(
      defaultBindStanding(
        { keys: 'x', scope: 's', command: 'a' },
        { unbind: [entry], binds: [{ keys: 'x', scope: 's', command: 'b' }] },
        leader,
      ).page,
    ).toEqual({ state: 'removed', by: entry });
  });

  it('defaultBindStanding_NormalModeUnbindOverBoxDefaultWithoutMode_RemovesEditorHalf', () => {
    const entry = { keys: 'x', scope: 's', mode: 'normal' as const };

    expect(
      defaultBindStanding(
        { keys: 'x', scope: 's', command: 'a', where: 'box' },
        { unbind: [entry] },
        leader,
      ),
    ).toEqual({ page: null, editor: { state: 'removed', by: entry } });
  });

  it('defaultBindStanding_OtherScope_StaysActive', () => {
    expect(
      defaultBindStanding(
        { keys: 'x', scope: 's', command: 'a' },
        { binds: [{ keys: 'x', scope: 't', command: 'b' }] },
        leader,
      ).page,
    ).toEqual({ state: 'active' });
  });
});

describe('defaultBindLines', () => {
  const leader = '<Space>';

  it('defaultBindLines_PluginDefaultOnCoreDefaultsKeys_DropsCoreDefault', () => {
    const core = { keys: 'x', scope: 's', command: 'a' };
    const plugin = { keys: 'x', scope: 's', command: 'p.b' };

    expect(defaultBindLines([[core], [plugin]], {}, leader)).toEqual([
      { bind: plugin, page: { state: 'active' }, editor: null },
    ]);
  });

  it('defaultBindLines_PluginPageDefaultOverCoreLeaderDefault_KeepsEditorHalf', () => {
    const core = { keys: '<Leader>x', scope: 's', command: 'a' };
    const plugin = {
      keys: '<Leader>x',
      scope: 's',
      command: 'p.b',
      where: 'page' as const,
    };

    expect(defaultBindLines([[core], [plugin]], {}, leader)).toEqual([
      { bind: core, page: null, editor: { state: 'active' } },
      { bind: plugin, page: { state: 'active' }, editor: null },
    ]);
  });

  it('defaultBindLines_UserLeaderSpellsCoreKeys_DropsCoreDefault', () => {
    const core = { keys: ',x', scope: 's', command: 'a' };
    const plugin = {
      keys: '<Leader>x',
      scope: 's',
      command: 'p.b',
      where: 'page' as const,
    };

    expect(defaultBindLines([[core], [plugin]], {}, ',')).toEqual([
      { bind: plugin, page: { state: 'active' }, editor: null },
    ]);
  });

  it('defaultBindLines_SameLayer_KeepsBoth', () => {
    const first = { keys: 'x', scope: 's', command: 'a' };
    const second = { keys: 'x', scope: 's', command: 'b' };

    expect(
      defaultBindLines([[first, second]], {}, leader).map((line) => line.bind),
    ).toEqual([first, second]);
  });

  it('defaultBindLines_UserBindOverPluginDefault_ReplacesPluginDefaultOnly', () => {
    const core = { keys: 'x', scope: 's', command: 'a' };
    const plugin = { keys: 'x', scope: 's', command: 'p.b' };
    const user = { keys: 'x', scope: 's', command: 'c' };

    expect(
      defaultBindLines([[core], [plugin]], { binds: [user] }, leader),
    ).toEqual([
      { bind: plugin, page: { state: 'replaced', by: user }, editor: null },
    ]);
  });
});

describe('mergeKeymap accelerators', () => {
  it('replaces the default app and global binds on one chord spelled another way', () => {
    const merged = mergeKeymap(defaultKeymap(), [], {
      app: [{ accelerator: 'cmdorctrl+w', command: 'user.close' }],
      global: [{ accelerator: 'Option+space', command: 'user.summon' }],
    });

    expect(merged.app).toEqual([
      { accelerator: 'cmdorctrl+w', command: 'user.close' },
    ]);
    expect(merged.global).toEqual([
      { accelerator: 'Option+space', command: 'user.summon' },
    ]);
  });

  it('removes app and global binds an unbind spells another way', () => {
    const merged = mergeKeymap(defaultKeymap(), [], {
      unbind: [{ app: 'CmdOrCtrl+w' }, { global: 'option+Space' }],
    });

    expect(merged.app).toEqual([]);
    expect(merged.global).toEqual([]);
  });

  it('keeps a bind on a chord that differs by OS', () => {
    const merged = mergeKeymap(defaultKeymap(), [], {
      app: [{ accelerator: 'Command+W', command: 'user.close' }],
    });

    expect(merged.app).toEqual([
      { accelerator: 'CommandOrControl+W', command: 'core.close' },
      { accelerator: 'Command+W', command: 'user.close' },
    ]);
  });
});

describe('dependencyOrder', () => {
  it('orders plugins by dependency, ties in list order', () => {
    const ordered = dependencyOrder([
      manifest('a', { dependsOn: { main: [], page: ['c'] } }),
      manifest('b'),
      manifest('c'),
    ]);

    expect(ordered.map((each) => each.id)).toEqual(['b', 'c', 'a']);
  });

  it('takes no order and no cycle from a mutual reads', () => {
    const ordered = dependencyOrder([
      manifest('a', { reads: { main: ['b'], page: [] } }),
      manifest('b', { reads: { main: ['a'], page: [] } }),
    ]);

    expect(ordered.map((each) => each.id)).toEqual(['a', 'b']);
  });
});

describe('disabledDependencyProblem', () => {
  const chain = [
    manifest('a'),
    manifest('b', { dependsOn: { main: ['a'], page: [] } }),
    manifest('c', { dependsOn: { main: [], page: ['b'] } }),
  ];

  it.each([
    { disabled: [], expected: null },
    {
      disabled: ['a'],
      expected: '"plugins.disabled" names "a", which "b" depends on.',
    },
    {
      disabled: ['a', 'b'],
      expected: '"plugins.disabled" names "b", which "c" depends on.',
    },
    { disabled: ['a', 'b', 'c'], expected: null },
    { disabled: ['c'], expected: null },
    { disabled: ['zzz'], expected: null },
  ])('disabled $disabled → $expected', ({ disabled, expected }) => {
    expect(disabledDependencyProblem(disabled, chain)).toBe(expected);
  });

  it('is no problem for a disabled plugin named only in reads', () => {
    const readers = [
      manifest('a', { reads: { main: [], page: ['b'] } }),
      manifest('b'),
    ];

    expect(disabledDependencyProblem(['b'], readers)).toBe(null);
  });
});

describe('neededBy', () => {
  const plugins = [
    manifest('a'),
    manifest('b', { dependsOn: { main: ['a'], page: [] } }),
    manifest('c', { dependsOn: { main: [], page: ['b'] } }),
    manifest('d', { dependsOn: { main: ['a'], page: ['a'] } }),
    manifest('e', { reads: { main: [], page: ['a'] } }),
  ];

  it.each([
    { pluginId: 'a', disabled: [], expected: ['b', 'd'] },
    { pluginId: 'a', disabled: ['b'], expected: ['d'] },
    { pluginId: 'b', disabled: [], expected: ['c'] },
    { pluginId: 'c', disabled: [], expected: [] },
    { pluginId: 'zzz', disabled: [], expected: [] },
  ])(
    'neededBy $pluginId with $disabled → $expected',
    ({ pluginId, disabled, expected }) => {
      expect(neededBy(pluginId, disabled, plugins)).toEqual(expected);
    },
  );
});

describe('dependentsOf', () => {
  it.each([
    {
      case: 'ADirectDependent',
      disabled: [],
      plugins: [
        manifest('b', { dependsOn: { main: ['a'], page: [] } }),
        manifest('a'),
      ],
      expected: ['b'],
    },
    {
      case: 'ADependentOfADependent_InManifestsOrder',
      disabled: [],
      plugins: [
        manifest('a'),
        manifest('b', { dependsOn: { main: ['a'], page: [] } }),
        manifest('c', { dependsOn: { main: [], page: ['b'] } }),
      ],
      expected: ['b', 'c'],
    },
    {
      case: 'ADependentNamedOnlyInReads',
      disabled: [],
      plugins: [
        manifest('a'),
        manifest('b', { reads: { main: ['a'], page: [] } }),
      ],
      expected: [],
    },
    {
      case: 'ADependentThatIsOff_AndItsOwnDependents',
      disabled: ['b'],
      plugins: [
        manifest('a'),
        manifest('b', { dependsOn: { main: ['a'], page: [] } }),
        manifest('c', { dependsOn: { main: ['b'], page: [] } }),
      ],
      expected: [],
    },
  ])(
    'dependentsOf_ClosureOfOnDependents_$case',
    ({ disabled, plugins, expected }) => {
      expect(dependentsOf('a', disabled, plugins)).toEqual(expected);
    },
  );
});

describe('withoutPluginBinds', () => {
  function command(id: string, plugin: string): CommandInfo {
    return { id, label: id, group: 'Test', runsIn: 'page', plugin };
  }
  const commands = {
    'p.go': command('p.go', 'p'),
    'q.go': command('q.go', 'q'),
  };
  const pEditor = { keys: 'g', scope: 'any', command: 'p.go' };
  const pPage = { keys: ['g'], scope: 'any', command: 'p.go' };
  const qPage = { keys: ['h'], scope: 'any', command: 'q.go' };
  const unknownPage = { keys: ['u'], scope: 'any', command: 'gone.go' };
  const pApp = { accelerator: 'CommandOrControl+G', command: 'p.go' };
  const pIntercept = { key: 'g', meta: true, command: 'p.go' };
  const pGlobal = { accelerator: 'Alt+G', command: 'p.go' };
  const keymap: Keymap = {
    editor: { leader: '<Space>', remaps: [], binds: [pEditor] },
    page: [pPage, qPage, unknownPage],
    app: [pApp],
    intercept: [pIntercept],
    global: [pGlobal],
    groups: { '<Leader>g': 'Go' },
  };

  it.each([
    {
      side: 'page' as const,
      pluginIds: ['p'],
      expected: {
        ...keymap,
        editor: { ...keymap.editor, binds: [] },
        page: [qPage, unknownPage],
      },
    },
    {
      side: 'main' as const,
      pluginIds: ['p'],
      expected: { ...keymap, app: [], intercept: [], global: [] },
    },
    { side: 'page' as const, pluginIds: [], expected: keymap },
    { side: 'main' as const, pluginIds: [], expected: keymap },
  ])('$side without $pluginIds', ({ side, pluginIds, expected }) => {
    expect(withoutPluginBinds(keymap, commands, pluginIds, side)).toEqual(
      expected,
    );
  });
});

describe('withAppliedList', () => {
  const pApp: AcceleratorBind = { accelerator: 'Ctrl+P', command: 'p.go' };
  const qApp: AcceleratorBind = { accelerator: 'Ctrl+Q', command: 'q.go' };
  const pPage: PageBind = { keys: ['g'], scope: 'any', command: 'p.page' };
  const qPage: PageBind = { keys: ['h'], scope: 'any', command: 'q.page' };
  const command = (
    id: string,
    plugin: string,
    runsIn: 'main' | 'page',
  ): CommandInfo => ({ id, label: id, group: 'Test', runsIn, plugin });

  // Plugins `p` and `q`, each with one app bind, one page bind and one scope,
  // and the user's own `plugins.disabled` of `['p']`; nothing here reads the
  // rest.
  const config = {
    settings: { keySequenceTimeoutMs: 900, plugins: { disabled: ['p'] } },
    keymap: {
      editor: { leader: ' ', remaps: [], binds: [] },
      page: [pPage, qPage],
      app: [pApp, qApp],
      intercept: [],
      global: [],
      groups: {},
    },
    commands: {
      'p.go': command('p.go', 'p', 'main'),
      'q.go': command('q.go', 'q', 'main'),
      'p.page': command('p.page', 'p', 'page'),
      'q.page': command('q.page', 'q', 'page'),
    },
    scopes: [
      { id: 'p.view', title: 'In p', plugin: 'p' },
      { id: 'q.view', title: 'In q', plugin: 'q' },
    ],
  } as unknown as AppConfig;

  it.each([
    {
      case: 'NoneOff_ServesEmptyAndKeepsEverything',
      disabled: [],
      paused: [],
      expected: {
        disabled: [],
        app: [pApp, qApp],
        page: [pPage, qPage],
        commands: ['p.go', 'q.go', 'p.page', 'q.page'],
        scopes: ['p.view', 'q.view'],
      },
    },
    {
      case: 'OneOff_DropsItsBindsCommandsAndScopes',
      disabled: ['q'],
      paused: [],
      expected: {
        disabled: ['q'],
        app: [pApp],
        page: [pPage],
        commands: ['p.go', 'p.page'],
        scopes: ['p.view'],
      },
    },
    {
      case: 'BothOff_KeepsTheListOrderAndDropsAll',
      disabled: ['q', 'p'],
      paused: [],
      expected: {
        disabled: ['q', 'p'],
        app: [],
        page: [],
        commands: [],
        scopes: [],
      },
    },
    {
      case: 'OnePaused_DropsOnlyItsBinds',
      disabled: [],
      paused: ['q'],
      expected: {
        disabled: [],
        app: [pApp],
        page: [pPage],
        commands: ['p.go', 'q.go', 'p.page', 'q.page'],
        scopes: ['p.view', 'q.view'],
      },
    },
  ])('withAppliedList_$case', ({ disabled, paused, expected }) => {
    const served = withAppliedList(config, disabled, paused);

    expect({
      disabled: served.settings.plugins.disabled,
      app: served.keymap.app,
      page: served.keymap.page,
      commands: Object.keys(served.commands),
      scopes: served.scopes.map((info) => info.id),
    }).toEqual(expected);
  });
});

describe('appliedRemaps', () => {
  const defaults = defaultKeymap({
    remaps: [{ mode: 'insert', keys: 'jk', to: '<Esc>' }],
  });
  const manifests = [
    remapper('p', [{ mode: 'insert', keys: 'jk', to: '<C-[>' }]),
    remapper('q', [{ mode: 'normal', keys: 'Y', to: 'y$' }]),
  ];
  const userRemaps: EditorRemap[] = [{ mode: 'normal', keys: 'Y', to: 'yy' }];

  it.each<{ case: string; disabled: string[]; expected: EditorRemap[] }>([
    {
      case: 'Disabled_TheLayerUnderShowsThrough',
      disabled: ['p'],
      expected: [
        { mode: 'insert', keys: 'jk', to: '<Esc>' },
        { mode: 'normal', keys: 'Y', to: 'yy' },
      ],
    },
    {
      case: 'NoneDisabled_EveryLayerApplies',
      disabled: [],
      expected: [
        { mode: 'insert', keys: 'jk', to: '<C-[>' },
        { mode: 'normal', keys: 'Y', to: 'yy' },
      ],
    },
  ])('appliedRemaps_$case', ({ disabled, expected }) => {
    const remaps = appliedRemaps(
      defaults,
      manifests,
      disabled,
      userRemaps,
      defaults.leader,
    );

    expect(remaps).toEqual(expected);
  });
});

describe('commandInfos', () => {
  it('lists command infos with their plugin', () => {
    const q = manifest('q', {
      commands: { stop: { label: 'Stop', group: 'Halts', runsIn: 'main' } },
    });

    const infos = commandInfos(
      { 'window.summon': { label: 'Summon', group: 'Window', runsIn: 'main' } },
      [p, q],
    );

    expect(infos).toEqual({
      'window.summon': {
        id: 'window.summon',
        label: 'Summon',
        group: 'Window',
        runsIn: 'main',
        plugin: 'core',
      },
      'p.go': {
        id: 'p.go',
        label: 'Go',
        group: 'Moves',
        runsIn: 'page',
        plugin: 'p',
      },
      'q.stop': {
        id: 'q.stop',
        label: 'Stop',
        group: 'Halts',
        runsIn: 'main',
        plugin: 'q',
      },
    });
  });

  it('rejects a plugin command whose id a core command already has', () => {
    const windowPlugin = manifest('window', {
      commands: { summon: { label: 'Mine', group: 'Window', runsIn: 'page' } },
    });

    expect(() =>
      commandInfos(
        {
          'window.summon': { label: 'Summon', group: 'Window', runsIn: 'main' },
        },
        [windowPlugin],
      ),
    ).toThrow(/"window\.summon"/);
  });
});

describe('scopeInfos', () => {
  it('scopeInfos_ListsPluginScopesInOrder_ThenCoreScopes', () => {
    const a = manifest('a', { scopes: { x: 'In x', y: 'In y' } });
    const b = manifest('b', { scopes: { z: 'In z' } });

    const infos = scopeInfos(
      [{ id: 'any', title: 'Everywhere', plugin: 'core' }],
      [a, b],
    );

    expect(infos).toEqual([
      { id: 'a.x', title: 'In x', plugin: 'a' },
      { id: 'a.y', title: 'In y', plugin: 'a' },
      { id: 'b.z', title: 'In z', plugin: 'b' },
      { id: 'any', title: 'Everywhere', plugin: 'core' },
    ]);
  });
});

describe('pluginSettings', () => {
  it("collects each plugin's settings by id", () => {
    const settings = pluginSettings([
      manifest('p', { settings: { a: 1 } }),
      manifest('q', { settings: {} }),
    ]);

    expect(settings).toEqual({ p: { a: 1 }, q: {} });
  });

  it('rejects a plugin id listed twice', () => {
    expect(() =>
      pluginSettings([
        manifest('p', { settings: { a: 1 } }),
        manifest('p', { settings: { a: 2 } }),
      ]),
    ).toThrow(/"p"/);
  });
});

describe('pluginOptionalSettings', () => {
  it("qualifies each plugin's declared kinds", () => {
    const kinds = pluginOptionalSettings([
      manifest('p', {
        settings: { timeout: null, profiles: [{ dir: null }] },
        optionalSettings: { timeout: 'number', 'profiles[].dir': 'string' },
      }),
    ]);

    expect(kinds).toEqual({
      'p.timeout': 'number',
      'p.profiles[].dir': 'string',
    });
  });

  it('rejects a null default with no declared kind', () => {
    expect(() =>
      pluginOptionalSettings([manifest('p', { settings: { timeout: null } })]),
    ).toThrow(/"p".*"timeout"/);
  });

  it('rejects a nested null default with no declared kind', () => {
    expect(() =>
      pluginOptionalSettings([
        manifest('p', {
          settings: { window: { size: null }, profiles: [{ dir: null }] },
          optionalSettings: { 'window.size': 'number' },
        }),
      ]),
    ).toThrow(/"p".*"profiles\[\]\.dir"/);
  });

  it('rejects a declared kind for a setting with a value default', () => {
    expect(() =>
      pluginOptionalSettings([
        manifest('p', {
          settings: { timeout: 5 },
          optionalSettings: { timeout: 'number' },
        }),
      ]),
    ).toThrow(/"p".*"timeout"/);
  });
});

describe('pluginSettingInfo', () => {
  const info = { label: 'A', description: 'The a setting.' };

  it('qualifies each declared path with the plugin id', () => {
    const infos = pluginSettingInfo([
      manifest('p', { settings: { a: 1 }, settingInfo: { a: info } }),
    ]);

    expect(infos).toEqual({ 'p.a': info });
  });

  it('rejects a leaf setting with no declaration, naming the plugin and the path', () => {
    expect(() =>
      pluginSettingInfo([manifest('p', { settings: { a: 1 } })]),
    ).toThrow(/"p".*"a"/);
  });

  it('rejects a declaration naming no leaf setting', () => {
    expect(() =>
      pluginSettingInfo([
        manifest('p', {
          settings: { a: 1 },
          settingInfo: { a: info, b: info },
        }),
      ]),
    ).toThrow('"b"');
  });

  it('takes an array setting as one leaf, with no element paths', () => {
    const infos = pluginSettingInfo([
      manifest('p', {
        settings: { list: [{ x: 1 }] },
        settingInfo: { list: info },
      }),
    ]);

    expect(Object.keys(infos)).toEqual(['p.list']);
  });

  it('takes nested and optional settings as leaves, not their parent object', () => {
    const infos = pluginSettingInfo([
      manifest('p', {
        settings: { window: { width: 1 }, fonts: {} },
        optionalSettings: { 'fonts.ui': 'string' },
        settingInfo: { 'window.width': info, 'fonts.ui': info },
      }),
    ]);

    expect(Object.keys(infos).toSorted()).toEqual([
      'p.fonts.ui',
      'p.window.width',
    ]);
  });
});

describe('pluginSettingControls', () => {
  it('pluginSettingControls_QualifiesEachPath', () => {
    const controls = pluginSettingControls([
      manifest('p', {
        settings: { list: ['a'] },
        settingControls: { list: 'p-list' },
      }),
    ]);

    expect(controls).toEqual({ 'p.list': 'p-list' });
  });

  it('pluginSettingControls_PathNoLeaf_Throws', () => {
    expect(() =>
      pluginSettingControls([
        manifest('p', {
          settings: { list: ['a'] },
          settingControls: { nope: 'x' },
        }),
      ]),
    ).toThrow(
      'Plugin "p" settingControls names "nope", which is no leaf setting',
    );
  });
});

describe('withoutUndeclaredDefaults', () => {
  const chat = manifest('chat', {
    commands: {
      open: { label: 'Open', group: 'Chat', runsIn: 'page' },
      close: { label: 'Close', group: 'Chat', runsIn: 'main' },
    },
    scopes: { list: 'In the list' },
  });
  const commands = commandInfos(
    { 'core.quit': { label: 'Quit', group: 'App', runsIn: 'main' } },
    [chat],
  );
  const scopes = scopeInfos(
    [{ id: 'any', title: 'Everywhere', plugin: 'core' }],
    [chat],
  );
  const none = { binds: [], app: [], intercept: [], global: [] };

  it.each([
    {
      case: 'page bind with an undeclared command',
      keys: { binds: [{ keys: 'x', scope: 'any', command: 'chat.send' }] },
      kept: none,
      dropped: [
        'default bind x of chat.send dropped: its plugin declares no such command',
      ],
    },
    {
      case: 'app accelerator with an undeclared command',
      keys: { app: [{ accelerator: 'Alt+S', command: 'chat.send' }] },
      kept: none,
      dropped: [
        'default bind Alt+S of chat.send dropped: its plugin declares no such command',
      ],
    },
    {
      case: 'intercept with an undeclared command',
      keys: { intercept: [{ key: 'S', control: true, command: 'chat.send' }] },
      kept: none,
      dropped: [
        'default bind Control+S of chat.send dropped: its plugin declares no such command',
      ],
    },
    {
      case: 'page bind in an undeclared scope',
      keys: {
        binds: [{ keys: 'y', scope: 'chat.gone', command: 'chat.open' }],
      },
      kept: none,
      dropped: [
        'default bind y of chat.open dropped: its plugin declares no scope chat.gone',
      ],
    },
    {
      case: 'page bind of a main command',
      keys: { binds: [{ keys: 'v', scope: 'any', command: 'chat.close' }] },
      kept: none,
      dropped: [
        'default bind v of chat.close dropped: its plugin declares it to run in main',
      ],
    },
    {
      case: 'app accelerator of a page command',
      keys: { app: [{ accelerator: 'Alt+O', command: 'chat.open' }] },
      kept: none,
      dropped: [
        'default bind Alt+O of chat.open dropped: its plugin declares it to run in page',
      ],
    },
    {
      case: 'bind with an arg its command does not take',
      keys: {
        intercept: [{ key: 'C', alt: true, command: 'chat.close', arg: 2 }],
      },
      kept: none,
      dropped: [
        'default bind Alt+C of chat.close dropped: its plugin declares another argument: command "chat.close" takes no argument',
      ],
    },
    {
      case: 'bind in any and in a declared scope kept',
      keys: {
        binds: [
          { keys: 'z', scope: 'any', command: 'chat.open' },
          { keys: 'w', scope: 'chat.list', command: 'chat.open' },
        ],
      },
      kept: {
        ...none,
        binds: [
          { keys: 'z', scope: 'any', command: 'chat.open' },
          { keys: 'w', scope: 'chat.list', command: 'chat.open' },
        ],
      },
      dropped: [],
    },
    {
      case: 'core command kept',
      keys: { global: [{ accelerator: 'Alt+Q', command: 'core.quit' }] },
      kept: {
        ...none,
        global: [{ accelerator: 'Alt+Q', command: 'core.quit' }],
      },
      dropped: [],
    },
  ])(
    'withoutUndeclaredDefaults_DropsWhatNoPluginDeclares: $case',
    ({ keys, kept, dropped }) => {
      const defaults = defaultKeymap({ ...none, ...keys });

      const result = withoutUndeclaredDefaults(defaults, commands, scopes);

      expect(result.keymap).toEqual({ ...defaults, ...kept });
      expect(result.dropped).toEqual(dropped);
    },
  );
});

describe('pluginThemeTokens', () => {
  it("qualifies each plugin's tokens", () => {
    const tokens = pluginThemeTokens({}, [
      manifest('forms', {
        themeTokens: {
          'origin-caused': { kind: 'color', default: '#ff0000' },
        },
      }),
    ]);

    expect(tokens).toEqual({
      'forms.origin-caused': { kind: 'color', default: '#ff0000' },
    });
  });

  it('rejects a key that is not a token name', () => {
    expect(() =>
      pluginThemeTokens({}, [
        manifest('forms', {
          themeTokens: {
            originCaused: { kind: 'color', default: '#ff0000' },
          },
        }),
      ]),
    ).toThrow(/"forms".*"originCaused"/);
  });

  it("rejects a token whose CSS variable is a core token's", () => {
    expect(() =>
      pluginThemeTokens({ 'status-error': 'color' }, [
        manifest('status', {
          themeTokens: { error: { kind: 'color', default: '#ff0000' } },
        }),
      ]),
    ).toThrow(/"status\.error".*"status-error".*--wg-status-error/);
  });

  it("rejects a token whose CSS variable is another plugin token's", () => {
    expect(() =>
      pluginThemeTokens({}, [
        manifest('a-b', {
          themeTokens: { c: { kind: 'color', default: '#ff0000' } },
        }),
        manifest('a', {
          themeTokens: { 'b-c': { kind: 'color', default: '#00ff00' } },
        }),
      ]),
    ).toThrow(/"a\.b-c".*"a-b\.c".*--wg-a-b-c/);
  });
});

describe('overrideSettings', () => {
  it("changes the named settings and keeps the plugin's others", () => {
    const settings = overrideSettings(
      { p: { a: 1, b: 2 }, q: { c: 3 } },
      { p: { b: 5 } },
    );

    expect(settings).toEqual({ p: { a: 1, b: 5 }, q: { c: 3 } });
  });

  it('rejects a plugin the settings do not hold', () => {
    expect(() => overrideSettings({ p: { a: 1 } }, { r: { a: 2 } })).toThrow(
      /"r"/,
    );
  });

  it('rejects a setting the plugin does not declare', () => {
    expect(() =>
      overrideSettings({ p: { a: 1 } }, { p: { a: 2, z: 3, y: 4 } }),
    ).toThrow(/"p".*z, y/);
  });

  it('treats an id an object inherits as a plugin it does not hold', () => {
    expect(() =>
      overrideSettings({ p: { a: 1 } }, { toString: { a: 2 } }),
    ).toThrow(/"toString"/);
  });
});

describe('requireListed', () => {
  it('accepts parts whose manifests are listed', () => {
    const listed = manifest('p');

    expect(() => requireListed([{ manifest: listed }], [listed])).not.toThrow();
  });

  it('names a part whose manifest is not listed', () => {
    const listed = manifest('p');

    expect(() =>
      requireListed(
        [{ manifest: listed }, { manifest: manifest('q') }],
        [listed],
      ),
    ).toThrow(/\bq\b/);
  });
});

describe('the runtime layer', () => {
  const noBinds = defaultKeymap({
    binds: [],
    app: [],
    intercept: [],
    global: [],
  });
  const runtime = {
    binds: [{ keys: 'x', scope: 'any', command: 'r.go' }],
  };

  it('mergeKeymap_RuntimeLayer_UserBindOnSameKeyWins', () => {
    const merged = mergeKeymap(
      noBinds,
      [],
      { binds: [{ keys: 'x', scope: 'any', command: 'u.go' }] },
      runtime,
    );

    expect(merged.page.map((bind) => bind.command)).toEqual(['u.go']);
  });

  it('mergeKeymap_RuntimeLayer_Served', () => {
    const merged = mergeKeymap(noBinds, [], {}, runtime);

    expect(merged.page.map((bind) => bind.command)).toEqual(['r.go']);
  });

  it('mergeKeymap_UserUnbind_RemovesARuntimeBind', () => {
    const merged = mergeKeymap(
      noBinds,
      [],
      { unbind: [{ keys: 'x', scope: 'any' }] },
      runtime,
    );

    expect(merged.page).toEqual([]);
  });

  it('mergeKeymap_TwoArgsOnOneKeyInOneLayer_RefusedAsBoundTwice', () => {
    const user = {
      binds: [
        { keys: '1', scope: 'any', command: 'r.pick', arg: 1 },
        { keys: '1', scope: 'any', command: 'r.pick', arg: 2 },
      ],
    };

    expect(() =>
      requireUnambiguousKeymap(mergeKeymap(noBinds, [], user)),
    ).toThrow(/1/);
  });

  it('commandInfos_RuntimeDuplicate_KeepsFirstAndLogs', () => {
    const logs: string[] = [];
    const first: CommandInfo = {
      id: 'r.go',
      plugin: 'r',
      label: 'first',
      group: 'g',
      runsIn: 'main',
      runtime: true,
    };

    const infos = commandInfos(
      {},
      [],
      [first, { ...first, label: 'second' }],
      (source, message) => logs.push(`${source}: ${message}`),
    );

    expect(infos['r.go'].label).toBe('first');
    expect(logs).toEqual(['config: command r.go declared twice']);
  });

  it('withoutUnhandledRuntimeBinds_ManifestCommandStays_RuntimeWithoutHandlerGoes', () => {
    const info = (id: string, hasRuntime: boolean): CommandInfo => ({
      id,
      plugin: 'r',
      label: id,
      group: 'g',
      runsIn: 'page',
      ...(hasRuntime && { runtime: true as const }),
    });
    const keymap = mergeKeymap(
      noBinds,
      [],
      {},
      {
        binds: [
          { keys: 'a', scope: 'any', command: 'r.manifest' },
          { keys: 'b', scope: 'any', command: 'r.handled' },
          { keys: 'c', scope: 'any', command: 'r.gone' },
        ],
      },
    );

    const kept = withoutUnhandledRuntimeBinds(
      keymap,
      {
        'r.manifest': info('r.manifest', false),
        'r.handled': info('r.handled', true),
        'r.gone': info('r.gone', true),
      },
      (id) => id === 'r.handled',
      'page',
    );

    expect(kept.page.map((bind) => bind.command)).toEqual([
      'r.manifest',
      'r.handled',
    ]);
  });

  it('withoutUnhandledRuntimeBinds_OtherSidesBind_Stays', () => {
    const keymap = mergeKeymap(
      noBinds,
      [],
      {},
      {
        app: [{ accelerator: 'Alt+K', command: 'r.main' }],
      },
    );

    const kept = withoutUnhandledRuntimeBinds(
      keymap,
      {
        'r.main': {
          id: 'r.main',
          plugin: 'r',
          label: 'main',
          group: 'g',
          runsIn: 'main',
          runtime: true,
        },
      },
      () => false,
      'page',
    );

    expect(kept.app).toEqual(keymap.app);
  });

  it.each<{ case: string; layer: DefaultKeyLayer; clash: boolean }>([
    {
      case: 'distinct binds',
      layer: {
        binds: [
          { keys: 'a', scope: 'any', command: 'r.a' },
          { keys: 'b', scope: 'any', command: 'r.b' },
        ],
        app: [{ accelerator: 'Alt+K', command: 'r.a' }],
        intercept: [{ key: 'Tab', control: true, command: 'r.a' }],
      },
      clash: false,
    },
    {
      case: 'one page key twice',
      layer: {
        binds: [
          { keys: 'a', scope: 'any', command: 'r.a' },
          { keys: 'a', scope: 'any', command: 'r.b' },
        ],
      },
      clash: true,
    },
    {
      case: 'a page prefix',
      layer: {
        binds: [
          { keys: 'g', scope: 'any', command: 'r.a' },
          { keys: 'gg', scope: 'any', command: 'r.b' },
        ],
      },
      clash: true,
    },
    {
      case: 'one editor key twice',
      layer: {
        binds: [
          { keys: '<Leader>a', scope: 'any', command: 'r.a', where: 'box' },
          { keys: '<Leader>a', scope: 'any', command: 'r.b', where: 'box' },
        ],
      },
      clash: true,
    },
    {
      case: 'one app chord twice',
      layer: {
        app: [
          { accelerator: 'Alt+K', command: 'r.a' },
          { accelerator: 'Alt+K', command: 'r.b' },
        ],
      },
      clash: true,
    },
    {
      case: 'one intercept chord twice',
      layer: {
        intercept: [
          { key: 'Tab', control: true, command: 'r.a' },
          { key: 'Tab', control: true, command: 'r.b' },
        ],
      },
      clash: true,
    },
  ])(
    'runtimeLayerClash_PageEditorAppIntercept_GivesTextOrNull: $case',
    ({ layer, clash }) => {
      const text = runtimeLayerClash(layer, '<Space>');

      expect(text === null ? false : text.length > 0).toBe(clash);
    },
  );
});
