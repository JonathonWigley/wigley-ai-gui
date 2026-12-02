import { describe, expect, it } from 'vitest';
import {
  parseSessionTasks,
  readSessionTasks,
  sessionLedgerPath,
  type IntakeRun,
} from './session-tasks';

const FIRST = {
  id: '1',
  text: 'Read the plan',
  state: 'done',
  note: 'read twice',
  updated: '2026-12-02T10:00:00Z',
};
const SECOND = {
  id: '2',
  text: 'Write the reader',
  state: 'in progress',
  note: null,
  updated: '2026-12-02T10:05:00Z',
};

function showJson(
  items: unknown,
  header: Record<string, unknown> = {},
): string {
  return JSON.stringify(
    { version: 1, ledger: 'row-7', kind: 'session', ...header, items },
    null,
    2,
  );
}

function withItem(fields: Record<string, unknown>): string {
  return showJson([FIRST, { ...SECOND, ...fields }]);
}

function withoutField(field: string): string {
  return showJson([
    Object.fromEntries(
      Object.entries(SECOND).filter(([key]) => key !== field),
    ),
  ]);
}

interface FakeRun {
  run: IntakeRun;
  calls: (readonly string[])[];
}

function fakeRun(result: {
  code: number;
  stdout?: string;
  stderr?: string;
}): FakeRun {
  const calls: (readonly string[])[] = [];
  const run: IntakeRun = (args) => {
    calls.push(args);
    return Promise.resolve({ stdout: '', stderr: '', ...result });
  };
  return { run, calls };
}

describe('parseSessionTasks', () => {
  it.each([
    {
      name: 'two items',
      json: showJson([FIRST, SECOND]),
      tasks: [FIRST, SECOND],
    },
    { name: 'an empty ledger', json: showJson([]), tasks: [] },
  ])('reads $name in order with their notes', ({ json, tasks }) => {
    expect(parseSessionTasks(json, 'row-7')).toEqual(tasks);
  });

  it.each([
    { name: 'version 2', json: showJson([], { version: 2 }), field: 'version' },
    {
      name: 'a domain ledger',
      json: showJson([], { kind: 'domain' }),
      field: 'kind',
    },
    {
      name: 'another row\'s ledger',
      json: showJson([], { ledger: 'row-8' }),
      field: 'ledger',
    },
    { name: 'non-JSON', json: '| # | Task |', field: 'JSON' },
    { name: 'items not an array', json: showJson({}), field: 'items' },
    {
      name: 'an item missing state',
      json: withoutField('state'),
      field: 'items[0].state',
    },
    {
      name: 'an unknown state',
      json: withItem({ state: 'blocked' }),
      field: 'items[1].state',
    },
    {
      name: 'a numeric note',
      json: withItem({ note: 3 }),
      field: 'items[1].note',
    },
    {
      name: 'updated missing',
      json: withoutField('updated'),
      field: 'items[0].updated',
    },
    { name: 'an empty id', json: withItem({ id: '' }), field: 'items[1].id' },
  ])('throws naming the field on $name', ({ json, field }) => {
    expect(() => parseSessionTasks(json, 'row-7')).toThrow(field);
  });
});

describe('readSessionTasks', () => {
  it('runs task show for the row and parses its items', async () => {
    const { run, calls } = fakeRun({ code: 0, stdout: showJson([SECOND]) });

    expect(await readSessionTasks(run, 'row-7')).toEqual([SECOND]);
    expect(calls).toEqual([['task', 'show', '--session', 'row-7', '--json']]);
  });
});

describe('sessionLedgerPath', () => {
  it('runs task path for the row and trims its line', async () => {
    const { run, calls } = fakeRun({
      code: 0,
      stdout: '/state/intake/sessions/row-7.jsonl\n',
    });

    expect(await sessionLedgerPath(run, 'row-7')).toBe(
      '/state/intake/sessions/row-7.jsonl',
    );
    expect(calls).toEqual([['task', 'path', '--session', 'row-7']]);
  });

  it('rejects naming task path when it prints no path', async () => {
    const { run } = fakeRun({ code: 0, stdout: '\n' });

    await expect(sessionLedgerPath(run, 'row-7')).rejects.toThrow('task path');
  });
});

describe('a non-zero intake exit', () => {
  it.each([
    {
      name: 'with stderr',
      result: { code: 2, stderr: 'intake: no such session row-7\n' },
      message: 'intake: no such session row-7',
    },
    { name: 'without stderr', result: { code: 1 }, message: 'intake exited 1' },
  ])('rejects $name from both readers', async ({ result, message }) => {
    await expect(
      readSessionTasks(fakeRun(result).run, 'row-7'),
    ).rejects.toThrow(new Error(message));
    await expect(
      sessionLedgerPath(fakeRun(result).run, 'row-7'),
    ).rejects.toThrow(new Error(message));
  });
});
