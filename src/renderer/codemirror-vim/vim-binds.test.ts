import { describe, expect, it } from 'vitest';
import type { EditorBind, EditorKeymap } from '../../contracts/keymap';
import { exBindName } from './ex-command-name';
import { appliedMappings, bindGroups, noremaps } from './vim-binds';

function bind(keys: string, command: string): EditorBind {
  return { keys, scope: 'any', command };
}

function keymap(binds: EditorBind[]): EditorKeymap {
  return {
    leader: '<Space>',
    remaps: [
      { mode: 'insert', keys: 'jk', to: '<Esc>' },
      { mode: 'normal', keys: '<Leader>w', to: ':w' },
    ],
    binds,
  };
}

describe('bindGroups', () => {
  it('groups binds whose keys match once the leader is spelled out', () => {
    const one = bind('<Leader>x', 'a.one');
    const two = bind('<Space>x', 'a.two');

    expect(bindGroups(keymap([one, two]))).toEqual([
      { mode: 'normal', keys: '<Space>x', binds: [one, two] },
    ]);
  });

  it('groups a literal space with the <Space> spelling of the same keys', () => {
    const one = bind('g x', 'a.one');
    const two = bind('g<Space>x', 'a.two');

    expect(bindGroups(keymap([one, two]))).toEqual([
      { mode: 'normal', keys: 'g<Space>x', binds: [one, two] },
    ]);
  });

  it('orders groups by first appearance and binds by keymap order', () => {
    const first = bind('gx', 'a.first');
    const second = bind('<Leader>y', 'a.second');
    const third = bind('gx', 'a.third');

    expect(bindGroups(keymap([first, second, third]))).toEqual([
      { mode: 'normal', keys: 'gx', binds: [first, third] },
      { mode: 'normal', keys: '<Space>y', binds: [second] },
    ]);
  });

  it('keeps an insert bind apart from a normal bind on the same keys', () => {
    const normal = bind('<CR>', 'a.normal');
    const insert: EditorBind = { ...bind('<CR>', 'a.insert'), mode: 'insert' };

    expect(bindGroups(keymap([normal, insert]))).toEqual([
      { mode: 'normal', keys: '<CR>', binds: [normal] },
      { mode: 'insert', keys: '<CR>', binds: [insert] },
    ]);
  });
});

describe('noremaps', () => {
  it('maps each remap, then each group to its ex command', () => {
    const map = keymap([bind('gx', 'a.one'), bind('<Leader>y', 'a.two')]);

    expect(noremaps(map, bindGroups(map))).toEqual([
      { mode: 'insert', keys: 'jk', to: '<Esc>' },
      { mode: 'normal', keys: '<Space>w', to: ':w' },
      { mode: 'normal', keys: 'gx', to: `:${exBindName(0)}<CR>` },
      { mode: 'normal', keys: '<Space>y', to: `:${exBindName(1)}<CR>` },
    ]);
  });

  it('maps no insert group, keeping each normal group on its own index', () => {
    const insert: EditorBind = { ...bind('<CR>', 'a.one'), mode: 'insert' };
    const map = keymap([insert, bind('gx', 'a.two')]);

    expect(noremaps(map, bindGroups(map))).toEqual([
      { mode: 'insert', keys: 'jk', to: '<Esc>' },
      { mode: 'normal', keys: '<Space>w', to: ':w' },
      { mode: 'normal', keys: 'gx', to: `:${exBindName(1)}<CR>` },
    ]);
  });

  it.each([
    {
      name: 'a target keeps its spaces, each spelled <Space>',
      remap: { keys: 'Y', to: ':set nu<CR>' },
      mapped: [{ mode: 'normal', keys: 'Y', to: ':set<Space>nu<CR>' }],
    },
    {
      name: 'keys keep their spaces, each spelled <Space>',
      remap: { keys: ' g x', to: 'y$' },
      mapped: [{ mode: 'normal', keys: '<Space>g<Space>x', to: 'y$' }],
    },
    {
      name: 'a target of one space is the Space key',
      remap: { keys: 'Y', to: ' ' },
      mapped: [{ mode: 'normal', keys: 'Y', to: '<Space>' }],
    },
    {
      name: 'an empty target maps nothing',
      remap: { keys: 'Y', to: '' },
      mapped: [],
    },
  ])('$name', ({ remap, mapped }) => {
    const map: EditorKeymap = {
      leader: '<Space>',
      remaps: [{ mode: 'normal', ...remap }],
      binds: [],
    };

    expect(noremaps(map, [])).toEqual(mapped);
  });
});

describe('appliedMappings', () => {
  it('appliedMappings lists remaps then groups', () => {
    const map: EditorKeymap = {
      leader: '<Space>',
      remaps: [
        { mode: 'normal', keys: 'Y', to: 'y$' },
        { mode: 'normal', keys: ':W', to: ':w' },
        { mode: 'normal', keys: ':', to: ';' },
      ],
      binds: [
        bind('<Leader>a', 'a.one'),
        { ...bind('<CR>', 'a.two'), mode: 'insert' },
      ],
    };

    expect(appliedMappings(map, bindGroups(map))).toEqual([
      { keys: 'Y', mode: 'normal' },
      { keys: ':', mode: 'normal' },
      { keys: '<Space>a', mode: 'normal' },
      { keys: '<CR>', mode: 'insert' },
    ]);
  });
});
