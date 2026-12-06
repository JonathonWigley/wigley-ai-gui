import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPartStore } from '../../../shared/page/contributed-parts';
import { installFakeDom } from '../../../shared/page/test-dom';
import type { SessionPart } from '../contract';
import { sessionRow } from '../contract.test-support';
import { sessionsPartsSetup } from './sessions-view-fakes';
import type { RowNest } from './sidebar-order';
import { mountSidebarView } from './sidebar-view';

beforeEach(() => {
  installFakeDom(vi.stubGlobal);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sidebar view', () => {
  // Breaks: a dispose that stops at the first throwing row dispose and leaves
  // the pane drawn.
  it('disposes the pane even when a drawn row refuses to dispose', () => {
    const { parts } = sessionsPartsSetup();
    let paneDisposes = 0;
    const view = mountSidebarView(
      {
        activate: () => undefined,
        toggleFavorite: () => undefined,
        toggleFold: () => undefined,
        dropped: () => undefined,
      },
      {
        ...parts,
        sideBar(parent) {
          const drawn = parts.sideBar(parent);
          return {
            ...drawn,
            dispose() {
              paneDisposes++;
              drawn.dispose();
            },
          };
        },
        row(parent, input, line) {
          const drawn = parts.row(parent, input, line);
          return {
            ...drawn,
            dispose() {
              drawn.dispose();
              throw new Error('row refused');
            },
          };
        },
      },
      { set: () => 0, clear: () => undefined },
      () => new Map(),
    );
    const row = sessionRow('a1', { project: 'alpha' });
    view.render(
      { rows: [row], selectedSessionId: null },
      {
        top: [],
        favorites: [],
        recent: [{ project: 'alpha', isFavorite: false, rows: [row] }],
        plugins: [],
      },
      () => ({
        title: null,
        activity: null,
        tags: [],
        partTooltips: () => [],
        onScreen: false,
      }),
      new Set(),
      { sessionId: null, hasKeys: false },
    );

    expect(() => view.dispose()).toThrow('row refused');

    expect(paneDisposes).toBe(1);
  });

  // Breaks: a row dispose that throws leaving the later rows undisposed, or
  // the throwing row still held, so the next dispose runs it again.
  it('disposes every other row and not the throwing one again when a row refuses', () => {
    const { parts } = sessionsPartsSetup();
    const disposes: string[] = [];
    const view = mountSidebarView(
      {
        activate: () => undefined,
        toggleFavorite: () => undefined,
        toggleFold: () => undefined,
        dropped: () => undefined,
      },
      {
        ...parts,
        row(parent, input, line) {
          const drawn = parts.row(parent, input, line);
          return {
            ...drawn,
            dispose() {
              disposes.push(input.sessionId);
              drawn.dispose();
              if (input.sessionId === 'a1') {
                throw new Error('row refused');
              }
            },
          };
        },
      },
      { set: () => 0, clear: () => undefined },
      () => new Map(),
    );
    const rows = [
      sessionRow('a1', { project: 'alpha' }),
      sessionRow('a2', { project: 'alpha' }),
    ];
    view.render(
      { rows, selectedSessionId: null },
      {
        top: [],
        favorites: [],
        recent: [{ project: 'alpha', isFavorite: false, rows }],
        plugins: [],
      },
      () => ({
        title: null,
        activity: null,
        tags: [],
        partTooltips: () => [],
        onScreen: false,
      }),
      new Set(),
      { sessionId: null, hasKeys: false },
    );

    expect(() => view.dispose()).toThrow('row refused');
    view.dispose();

    expect(disposes).toEqual(['a1', 'a2']);
  });

  // Breaks on a slim row's part left built when the row draws again.
  it('render_SlimRowAgain_DisposesThePreviousSlimBuild', () => {
    const record: string[] = [];
    const rowParts = createPartStore<SessionPart>();
    rowParts.add({
      id: 'chip',
      build: () => ({}),
      slimBuild(_parent, sessionId) {
        record.push(`build:${sessionId}`);
        return { dispose: () => record.push(`dispose:${sessionId}`) };
      },
    });
    const { parts } = sessionsPartsSetup(rowParts);
    const view = mountSidebarView(
      {
        activate: () => undefined,
        toggleFavorite: () => undefined,
        toggleFold: () => undefined,
        dropped: () => undefined,
      },
      parts,
      { set: () => 0, clear: () => undefined },
      () => new Map(),
    );
    const boss = sessionRow('m1', { project: 'alpha' });
    const worker = sessionRow('w1', { project: 'alpha' });
    const render = () =>
      view.render(
        { rows: [boss, worker], selectedSessionId: null },
        {
          top: [
            {
              section: {
                id: 'nest',
                label: 'Nest',
                order: 0,
                placement: 'top',
                claims: () => true,
                nestedLine: { id: 'nest.line', build: () => ({}) },
              },
              rows: [boss, worker],
              nests: new Map<string, RowNest>([
                ['m1', { depth: 0, parentId: null, fold: 'open' }],
                ['w1', { depth: 1, parentId: 'm1', fold: null }],
              ]),
            },
          ],
          favorites: [],
          recent: [],
          plugins: [],
        },
        () => ({
          title: null,
          activity: null,
          tags: [],
          partTooltips: () => [],
          onScreen: false,
        }),
        new Set(),
        { sessionId: null, hasKeys: false },
      );

    render();
    render();

    expect(record).toEqual(['build:w1', 'dispose:w1', 'build:w1']);
  });

  // Breaks if a section's nested row, another section's row, or a section without `briefTopRows` draws brief, or its
  // top row does not.
  it('render_BriefTopRows_OnlyTheSectionsTopRowsDrawBrief', () => {
    const { parts } = sessionsPartsSetup();
    const brief = new Map<string, boolean>();
    const view = mountSidebarView(
      {
        activate: () => undefined,
        toggleFavorite: () => undefined,
        toggleFold: () => undefined,
        dropped: () => undefined,
      },
      {
        ...parts,
        row(parent, input, line) {
          brief.set(input.sessionId, input.brief);
          return parts.row(parent, input, line);
        },
      },
      { set: () => 0, clear: () => undefined },
      () => new Map(),
    );
    const boss = sessionRow('m1', { project: 'alpha' });
    const worker = sessionRow('w1', { project: 'alpha' });
    const other = sessionRow('o1', { project: 'alpha' });
    const plain = sessionRow('r1', { project: 'alpha' });

    view.render(
      { rows: [boss, worker, other, plain], selectedSessionId: null },
      {
        top: [
          {
            section: {
              id: 'nest',
              label: 'Nest',
              order: 0,
              placement: 'top',
              claims: () => true,
              nestedLine: { id: 'nest.line', build: () => ({}) },
              briefTopRows: true,
            },
            rows: [boss, worker],
            nests: new Map<string, RowNest>([
              ['m1', { depth: 0, parentId: null, fold: 'open' }],
              ['w1', { depth: 1, parentId: 'm1', fold: null }],
            ]),
          },
          {
            section: {
              id: 'flat',
              label: 'Flat',
              order: 1,
              placement: 'top',
              claims: () => true,
            },
            rows: [other],
            nests: new Map<string, RowNest>(),
          },
        ],
        favorites: [],
        recent: [{ project: 'alpha', isFavorite: false, rows: [plain] }],
        plugins: [],
      },
      () => ({
        title: null,
        activity: null,
        tags: [],
        partTooltips: () => [],
        onScreen: false,
      }),
      new Set(),
      { sessionId: null, hasKeys: false },
    );

    expect(Object.fromEntries(brief)).toEqual({
      m1: true,
      w1: false,
      o1: false,
      r1: false,
    });
  });

  // Breaks if a folded row's brief builds miss a nested row it hides or get them out of order, or an open row hands
  // any.
  it.each<{ fold: 'open' | 'folded'; handed: string[] }>([
    { fold: 'folded', handed: ['w2', 'w1'] },
    { fold: 'open', handed: [] },
  ])('render_BriefRow_HandsTheRowsItsFoldHides ($fold)', ({ fold, handed }) => {
    const { parts } = sessionsPartsSetup();
    const folded = new Map<string, readonly string[]>();
    const view = mountSidebarView(
      {
        activate: () => undefined,
        toggleFavorite: () => undefined,
        toggleFold: () => undefined,
        dropped: () => undefined,
      },
      {
        ...parts,
        row(parent, input, line, rows) {
          folded.set(input.sessionId, rows ?? []);
          return parts.row(parent, input, line, rows);
        },
      },
      { set: () => 0, clear: () => undefined },
      () => new Map(),
    );
    const boss = sessionRow('m1', { project: 'alpha' });
    const newer = sessionRow('w2', { project: 'alpha' });
    const older = sessionRow('w1', { project: 'alpha' });

    view.render(
      { rows: [boss, newer, older], selectedSessionId: null },
      {
        top: [
          {
            section: {
              id: 'nest',
              label: 'Nest',
              order: 0,
              placement: 'top',
              claims: () => true,
              briefTopRows: true,
            },
            rows: [boss, newer, older],
            nests: new Map<string, RowNest>([
              ['m1', { depth: 0, parentId: null, fold }],
              ['w2', { depth: 1, parentId: 'm1', fold: null }],
              ['w1', { depth: 1, parentId: 'm1', fold: null }],
            ]),
          },
        ],
        favorites: [],
        recent: [],
        plugins: [],
      },
      () => ({
        title: null,
        activity: null,
        tags: [],
        partTooltips: () => [],
        onScreen: false,
      }),
      new Set(),
      { sessionId: null, hasKeys: false },
    );

    expect(folded.get('m1')).toEqual(handed);
  });
});
