import { describe, expect, it } from 'vitest';
import type { Disposable } from '../../../contracts/disposable';
import type { KeyedSlotWriter } from '../../../contracts/state';
import type { DeclaredWorkflow } from '../contract';
import {
  createDeclaredRegistry,
  mergeDeclared,
  publishDeclared,
} from './declared-set';
import { sampleDeclared } from './sample-workflows';

function labelled(label: string): DeclaredWorkflow {
  const entry = sampleDeclared('spike');
  entry.decl.label = label;
  return entry;
}

describe('mergeDeclared', () => {
  it('AnAddedIdAlreadyContributed_LeavesTheContributedEntry', () => {
    const contributed = labelled('contributed');
    const merged = mergeDeclared(
      [contributed],
      [labelled('added'), sampleDeclared('build')],
    );

    expect(merged.map((entry) => [entry.id, entry.decl.label])).toEqual([
      ['wigley:spike', 'contributed'],
      ['wigley:build', sampleDeclared('build').decl.label],
    ]);
  });
});

describe('publishDeclared', () => {
  function fakeSlot() {
    const held = new Map<string, DeclaredWorkflow>();
    const writes: string[] = [];
    const slot = {
      get: (key) => held.get(key),
      all: () => new Map(held),
      set(key, value) {
        writes.push(`set ${key}`);
        held.set(key, value);
      },
      delete(key) {
        writes.push(`delete ${key}`);
        held.delete(key);
      },
      dispose: () => undefined,
    } satisfies KeyedSlotWriter<DeclaredWorkflow>;
    return { slot, writes };
  }

  it('AnUnchangedList_WritesNothingAgain', () => {
    const { slot, writes } = fakeSlot();
    publishDeclared(slot, [sampleDeclared('spike')]);
    writes.length = 0;

    publishDeclared(slot, [sampleDeclared('spike')]);

    expect(writes).toEqual([]);
  });

  it('AReorderedList_EmptiesTheSlotBeforeSettingInOrder', () => {
    const { slot } = fakeSlot();
    publishDeclared(slot, [sampleDeclared('spike'), sampleDeclared('build')]);

    publishDeclared(slot, [sampleDeclared('build'), sampleDeclared('spike')]);

    expect([...slot.all().keys()]).toEqual(['wigley:build', 'wigley:spike']);
  });
});

describe('createDeclaredRegistry', () => {
  function registry() {
    const log: string[] = [];
    const created = createDeclaredRegistry((entry): Disposable => {
      log.push(`build ${entry.id} ${entry.decl.label}`);
      return { dispose: () => log.push(`dispose ${entry.id}`) };
    });
    return { created, log };
  }

  it('AChangedEntry_DisposesTheOldAndBuildsTheNew', () => {
    const { created, log } = registry();
    created.syncList([labelled('a')]);

    created.syncList([labelled('a')]);
    created.syncList([labelled('b')]);

    expect(log).toEqual([
      'build wigley:spike a',
      'dispose wigley:spike',
      'build wigley:spike b',
    ]);
  });

  it('AnIdLeavingTheList_IsDisposed', () => {
    const { created, log } = registry();
    created.syncList([sampleDeclared('spike'), sampleDeclared('build')]);

    created.syncList([sampleDeclared('build')]);

    expect(log.at(-1)).toBe('dispose wigley:spike');
  });

  it('AnUndefinedEntry_IsDisposed', () => {
    const { created, log } = registry();
    created.sync('wigley:spike', sampleDeclared('spike'));

    created.sync('wigley:spike', undefined);

    expect(log.at(-1)).toBe('dispose wigley:spike');
  });
});
