import { describe, expect, it } from 'vitest';
import type { Files } from '../../../contracts/files';
import { createMemoryFiles } from '../../../shared/memory-files';
import { createFormSendBacks, type FormSendBackLine } from './form-send-backs';
import { MAX_SEND_BACKS } from './look-verdicts';

const STORE = '/home/.agents/wigley-forms/form-send-backs.jsonl';

function sendBack(overrides: Partial<FormSendBackLine> = {}): FormSendBackLine {
  return {
    at: 1700000000.25,
    round: 'round-7',
    worker: 'Shop worker',
    worker_row: 'row-1',
    heading: 'Pick a name',
    action: 'send_back',
    ...overrides,
  };
}

function storeText(lines: readonly object[]): string {
  return lines.map((line) => `${JSON.stringify(line)}\n`).join('');
}

const COUNTED = storeText([sendBack()]);

describe('createFormSendBacks', () => {
  it('appendSendBack_WritesOneJsonLineInKeyOrder', async () => {
    const files = createMemoryFiles();
    const sendBacks = createFormSendBacks({ files, path: STORE });

    // Keys given out of order: the stored line still follows the pinned order.
    await sendBacks.appendSendBack({
      action: 'send_back',
      heading: 'Pick a name',
      worker_row: 'row-1',
      worker: 'Shop worker',
      round: 'round-7',
      at: 1700000000.25,
    });
    await sendBacks.appendSendBack(sendBack({ round: 'round-8' }));

    expect(await files.read(STORE)).toBe(
      '{"at":1700000000.25,"round":"round-7","worker":"Shop worker","worker_row":"row-1",' +
        '"heading":"Pick a name","action":"send_back"}\n' +
        '{"at":1700000000.25,"round":"round-8","worker":"Shop worker","worker_row":"row-1",' +
        '"heading":"Pick a name","action":"send_back"}\n',
    );
  });

  // Breaks if a line counts for another worker or form, without its
  // send_back action, or past the cap, or a bad line stops the count.
  it.each([
    { case: 'missing file', text: null, expected: 0 },
    {
      case: "another row's line",
      text: storeText([sendBack({ worker_row: 'row-2' })]),
      expected: 0,
    },
    {
      case: "another heading's line",
      text: storeText([sendBack({ heading: 'Pick a folder' })]),
      expected: 0,
    },
    {
      case: 'a line with no action',
      text: storeText([{ ...sendBack(), action: undefined }]),
      expected: 0,
    },
    {
      case: "a line with action 'pass'",
      text: storeText([{ ...sendBack(), action: 'pass' }]),
      expected: 0,
    },
    {
      case: 'a look verdict line of the same row',
      text: storeText([
        {
          ...sendBack(),
          heading: undefined,
          look: 'Pick a name',
          verdict: 'fail',
        },
      ]),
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
    'sendBacksOf_CountsOnlyThisFormsSendBacks: $case',
    async ({ text, expected }) => {
      const files = createMemoryFiles();
      if (text !== null) {
        await files.write(STORE, text);
      }
      const sendBacks = createFormSendBacks({ files, path: STORE });

      expect(await sendBacks.sendBacksOf('row-1', 'Pick a name')).toBe(
        expected,
      );
    },
  );

  it('appendSendBack_TwoCallsUnawaited_KeepCallOrder', async () => {
    const files = createMemoryFiles();
    const sendBacks = createFormSendBacks({ files, path: STORE });
    const first = sendBack({ round: 'a1' });
    const second = sendBack({ round: 'b1' });

    await Promise.all([
      sendBacks.appendSendBack(first),
      sendBacks.appendSendBack(second),
    ]);

    expect(await files.read(STORE)).toBe(storeText([first, second]));
  });

  it('sendBacksOf_StartedAfterAppend_SeesTheLine', async () => {
    const files = createMemoryFiles();
    const sendBacks = createFormSendBacks({ files, path: STORE });

    const appended = sendBacks.appendSendBack(sendBack());
    const counted = sendBacks.sendBacksOf('row-1', 'Pick a name');

    await appended;
    expect(await counted).toBe(1);
  });

  it('appendSendBack_Rejects_NextCallStillWrites', async () => {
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
    const sendBacks = createFormSendBacks({ files, path: STORE });

    const failed = sendBacks.appendSendBack(sendBack({ round: 'lost' }));
    const written = sendBacks.appendSendBack(sendBack({ round: 'kept' }));

    await expect(failed).rejects.toBe(failure);
    await written;
    expect(await memory.read(STORE)).toBe(
      storeText([sendBack({ round: 'kept' })]),
    );
    expect(await sendBacks.sendBacksOf('row-1', 'Pick a name')).toBe(1);
  });

  it('sendBacksOf_ReadFails_Rejects', async () => {
    const failure = Object.assign(new Error('permission denied'), {
      code: 'EACCES',
    });
    const sendBacks = createFormSendBacks({
      files: {
        read: async () => {
          throw failure;
        },
        append: async () => {},
      },
      path: STORE,
    });

    await expect(sendBacks.sendBacksOf('row-1', 'Pick a name')).rejects.toBe(
      failure,
    );
  });
});
