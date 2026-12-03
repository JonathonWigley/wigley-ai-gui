import { describe, expect, it } from 'vitest';
import type { Files } from '../../../contracts/files';
import { createMemoryFiles } from '../../../shared/memory-files';
import {
  createLookVerdicts,
  type LookVerdictLine,
  MAX_SEND_BACKS,
} from './look-verdicts';

const STORE = '/home/.agents/wigley-forms/look-verdicts.jsonl';

function verdict(overrides: Partial<LookVerdictLine> = {}): LookVerdictLine {
  return {
    at: 1700000000.25,
    round: 'round-7',
    worker: 'Shop worker',
    worker_row: 'row-1',
    look: 'Shop popup',
    verdict: 'fail',
    regions: 'header, buy button',
    action: 'send_back',
    ...overrides,
  };
}

function storeText(lines: readonly object[]): string {
  return lines.map((line) => `${JSON.stringify(line)}\n`).join('');
}

const COUNTED = storeText([verdict()]);

describe('createLookVerdicts', () => {
  it('appendVerdicts_WritesOneJsonLinePerVerdict', async () => {
    const files = createMemoryFiles();
    const verdicts = createLookVerdicts({ files, path: STORE });

    await verdicts.appendVerdicts([]);
    expect(await files.stat(STORE)).toBeNull();

    // Keys given out of order: the stored line still follows the pinned order.
    await verdicts.appendVerdicts([
      {
        action: 'pass',
        regions: 'none',
        verdict: 'pass',
        look: 'Shop popup',
        worker_row: 'row-1',
        worker: 'Shop worker',
        round: 'round-7',
        at: 1700000000.25,
      },
      verdict({ round: 'round-8', look: 'Daily reward' }),
    ]);

    expect(await files.read(STORE)).toBe(
      '{"at":1700000000.25,"round":"round-7","worker":"Shop worker","worker_row":"row-1",' +
        '"look":"Shop popup","verdict":"pass","regions":"none","action":"pass"}\n' +
        '{"at":1700000000.25,"round":"round-8","worker":"Shop worker","worker_row":"row-1",' +
        '"look":"Daily reward","verdict":"fail","regions":"header, buy button","action":"send_back"}\n',
    );
  });

  it.each([
    { case: 'missing file', text: null, expected: 0 },
    {
      case: "another row's line",
      text: storeText([verdict({ worker_row: 'row-2' })]),
      expected: 0,
    },
    {
      case: "another look's line",
      text: storeText([verdict({ look: 'Daily reward' })]),
      expected: 0,
    },
    {
      case: 'a fail with no action',
      text: storeText([{ ...verdict(), action: undefined }]),
      expected: 0,
    },
    {
      case: "a fail with action 'pass'",
      text: storeText([verdict({ action: 'pass' })]),
      expected: 0,
    },
    {
      case: "a pass with action 'send_back'",
      text: storeText([verdict({ verdict: 'pass' })]),
      expected: 0,
    },
    {
      case: 'unparsable, null, array and blank lines between two counted lines',
      text: `${COUNTED}not json\nnull\n[1]\n\n${COUNTED}`,
      expected: 2,
    },
    {
      case: 'three counted lines',
      text: COUNTED.repeat(MAX_SEND_BACKS + 1),
      expected: MAX_SEND_BACKS,
    },
  ])(
    'sendBacksOf_CountsOnlySendBackFails: $case',
    async ({ text, expected }) => {
      const files = createMemoryFiles();
      if (text !== null) {
        await files.write(STORE, text);
      }
      const verdicts = createLookVerdicts({ files, path: STORE });

      expect(await verdicts.sendBacksOf('row-1', 'Shop popup')).toBe(expected);
    },
  );

  it('appendVerdicts_TwoCallsUnawaited_KeepCallOrder', async () => {
    const files = createMemoryFiles();
    const verdicts = createLookVerdicts({ files, path: STORE });
    const first = [verdict({ round: 'a1' }), verdict({ round: 'a2' })];
    const second = [verdict({ round: 'b1' }), verdict({ round: 'b2' })];

    await Promise.all([
      verdicts.appendVerdicts(first),
      verdicts.appendVerdicts(second),
    ]);

    expect(await files.read(STORE)).toBe(storeText([...first, ...second]));
  });

  it('sendBacksOf_StartedAfterAppend_SeesTheLines', async () => {
    const files = createMemoryFiles();
    const verdicts = createLookVerdicts({ files, path: STORE });

    const appended = verdicts.appendVerdicts([verdict()]);
    const counted = verdicts.sendBacksOf('row-1', 'Shop popup');

    await appended;
    expect(await counted).toBe(1);
  });

  it('appendVerdicts_Rejects_NextCallStillWrites', async () => {
    const memory = createMemoryFiles();
    const failure = new Error('disk full');
    let appends = 0;
    const files: Pick<Files, 'read' | 'append'> = {
      read: (path) => memory.read(path),
      append: async (path, text) => {
        appends += 1;
        if (appends === 1) {
          throw failure;
        }
        await memory.append(path, text);
      },
    };
    const verdicts = createLookVerdicts({ files, path: STORE });

    const failed = verdicts.appendVerdicts([verdict({ round: 'lost' })]);
    const written = verdicts.appendVerdicts([verdict({ round: 'kept' })]);

    await expect(failed).rejects.toBe(failure);
    await written;
    expect(await memory.read(STORE)).toBe(
      storeText([verdict({ round: 'kept' })]),
    );
    expect(await verdicts.sendBacksOf('row-1', 'Shop popup')).toBe(1);
  });

  it('sendBacksOf_ReadFails_Rejects', async () => {
    const failure = Object.assign(new Error('permission denied'), {
      code: 'EACCES',
    });
    const verdicts = createLookVerdicts({
      files: {
        read: async () => {
          throw failure;
        },
        append: async () => {},
      },
      path: STORE,
    });

    await expect(verdicts.sendBacksOf('row-1', 'Shop popup')).rejects.toBe(
      failure,
    );
  });
});
