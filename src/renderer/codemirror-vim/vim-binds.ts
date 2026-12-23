import type {
  EditorBind,
  EditorKeymap,
  EditorMode,
} from '../../contracts/keymap';
import { editorBindMode, withLeader } from '../../shared/key-hints';
import { exBindName } from './ex-command-name';

// The binds sharing one key sequence in one mode, `<Leader>` spelled as the
// leader.
export interface BindGroup {
  mode: EditorMode;
  keys: string;
  binds: EditorBind[];
}

// The keymap's binds grouped by mode and key sequence, groups in the order
// they first appear and binds in keymap order: one vim map per group.
export function bindGroups(keymap: EditorKeymap): BindGroup[] {
  const groups = new Map<string, BindGroup>();
  for (const bind of keymap.binds) {
    const mode = editorBindMode(bind);
    const keys = withLeader(bind.keys, keymap.leader);
    const id = `${mode} ${keys}`;
    const group = groups.get(id);
    if (group) {
      group.binds.push(bind);
    } else {
      groups.set(id, { mode, keys, binds: [bind] });
    }
  }
  return [...groups.values()];
}

// One non-recursive mapping vim is given: `keys` run `to` in `mode`.
export interface Noremap {
  mode: EditorMode;
  keys: string;
  to: string;
}

// Keys and target as vim's `:nnoremap` line reads them: each ends at its first
// whitespace, and the rest of the line is dropped. With no target there is no
// mapping.
function asVimReads(mode: EditorMode, keys: string, to: string): Noremap[] {
  const [lhs, rhs] = `${keys} ${to}`.trim().split(/\s+/);
  return rhs === undefined ? [] : [{ mode, keys: lhs, to: rhs }];
}

// The mappings of `keymap`'s remaps, then of its normal-mode `groups`. A bind
// to an ex command ends in <CR>, or its keys only type into the prompt.
// Insert-mode groups get none: in insert mode an ex command's keys would type
// themselves, so the host maps those groups to vim actions instead.
export function noremaps(keymap: EditorKeymap, groups: BindGroup[]): Noremap[] {
  return [
    ...keymap.remaps.flatMap((remap) =>
      asVimReads(remap.mode, withLeader(remap.keys, keymap.leader), remap.to),
    ),
    ...groups.flatMap((group, index) =>
      group.mode === 'normal'
        ? asVimReads('normal', group.keys, `:${exBindName(index)}<CR>`)
        : [],
    ),
  ];
}

// Keys such as `:w` name an ex command to vim, which maps one in no single mode
// and throws when given one.
export function namesExCommand(keys: string): boolean {
  return keys !== ':' && keys.startsWith(':');
}

// Every mapping vim holds for `keymap` and its `groups`, by mode and keys as
// vim holds them: those of `noremaps`, then the host's insert actions. The
// leader's unmap maps nothing, so it is not listed.
export function appliedMappings(
  keymap: EditorKeymap,
  groups: BindGroup[],
): { keys: string; mode: EditorMode }[] {
  return [
    ...noremaps(keymap, groups).filter(({ keys }) => !namesExCommand(keys)),
    ...groups.filter((group) => group.mode === 'insert'),
  ].map(({ keys, mode }) => ({ keys, mode }));
}
