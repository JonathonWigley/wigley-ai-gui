import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asFake, FakeElement, findAll, installFakeDom } from '../test-dom';
import { createCollapsibleCard } from './card';
import {
  createToolRow,
  type ToolRowCall,
  type ToolRowHandle,
} from './tool-row';

const INPUT = { command: 'ls -la' };
const INPUT_JSON = JSON.stringify(INPUT, null, 2);

// A row built over the real collapsible.
function drawRow(call: ToolRowCall): ToolRowHandle {
  return createToolRow(call, { collapsible: createCollapsibleCard });
}

function only(root: HTMLElement, className: string): FakeElement {
  const [found] = findAll(asFake(root), className);
  return found;
}

// The head as its summary, dot status, time text and whether the time hides.
function head(row: ToolRowHandle) {
  const time = only(row.element, 'ui-tool-row-time');
  return {
    summary: only(row.element, 'ui-collapsible-summary').textContent,
    dot: only(row.element, 'ui-dot').dataset.status,
    time: time.textContent,
    timeHidden: time.hidden,
  };
}

// The body's parts in order, each as `<tag>.<class>:<text>`.
function bodyParts(row: ToolRowHandle): string[] {
  return only(row.element, 'ui-tool-row-body').children.map(
    (part) =>
      `${part.tagName.toLowerCase()}.${part.className}:${part.textContent}`,
  );
}

const inputHeader = 'h3.ui-section-header:Input';
const inputBlock = `pre.ui-tool-row-input:${INPUT_JSON}`;

describe('createToolRow', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each<{
    case: string;
    call: ToolRowCall;
    shown: ReturnType<typeof head>;
    body: string[] | null;
  }>([
    {
      case: 'running with input',
      call: {
        name: 'Bash',
        summary: 'ls -la',
        status: 'running',
        durationMs: 4200,
        input: INPUT,
      },
      shown: {
        summary: 'Bash · ls -la',
        dot: 'running',
        time: '· 4s',
        timeHidden: false,
      },
      body: [inputHeader, inputBlock, 'div.ui-tool-row-running:Running…'],
    },
    {
      case: 'success with input and result',
      call: {
        name: 'Bash',
        summary: 'ls -la',
        status: 'success',
        durationMs: 65000,
        input: INPUT,
        result: 'total 0',
      },
      shown: {
        summary: 'Bash · ls -la',
        dot: 'success',
        time: '· 1m 05s',
        timeHidden: false,
      },
      body: [
        inputHeader,
        inputBlock,
        'h3.ui-section-header:Result',
        'pre.ui-tool-row-result:total 0',
      ],
    },
    {
      case: 'error with input and result',
      call: {
        name: 'Bash',
        summary: 'false',
        status: 'error',
        durationMs: 1000,
        input: INPUT,
        result: 'exit code 1',
      },
      shown: {
        summary: 'Bash · false',
        dot: 'error',
        time: '· 1s',
        timeHidden: false,
      },
      body: [
        inputHeader,
        inputBlock,
        'h3.ui-section-header:Error',
        'pre.ui-tool-row-result:exit code 1',
      ],
    },
    {
      case: 'success with neither, flat',
      call: {
        name: 'Grep',
        summary: 'TODO',
        status: 'success',
        durationMs: 2000,
      },
      shown: {
        summary: 'Grep · TODO',
        dot: 'success',
        time: '· 2s',
        timeHidden: false,
      },
      body: null,
    },
    {
      case: 'success with a null input and no result',
      call: {
        name: 'Agent',
        summary: 'map',
        status: 'success',
        durationMs: 3000,
        input: null,
        result: null,
      },
      shown: {
        summary: 'Agent · map',
        dot: 'success',
        time: '· 3s',
        timeHidden: false,
      },
      body: [inputHeader, 'pre.ui-tool-row-input:null'],
    },
    {
      case: 'an empty summary',
      call: {
        name: 'Bash',
        summary: '',
        status: 'success',
        durationMs: 5000,
        input: INPUT,
        result: 'ok',
      },
      shown: {
        summary: 'Bash',
        dot: 'success',
        time: '· 5s',
        timeHidden: false,
      },
      body: [
        inputHeader,
        inputBlock,
        'h3.ui-section-header:Result',
        'pre.ui-tool-row-result:ok',
      ],
    },
    {
      case: 'a null duration',
      call: {
        name: 'Bash',
        summary: 'ls -la',
        status: 'success',
        durationMs: null,
        input: INPUT,
        result: 'ok',
      },
      shown: {
        summary: 'Bash · ls -la',
        dot: 'success',
        time: '',
        timeHidden: true,
      },
      body: [
        inputHeader,
        inputBlock,
        'h3.ui-section-header:Result',
        'pre.ui-tool-row-result:ok',
      ],
    },
  ])('toolRow_Call_DrawsHeadAndBody ($case)', ({ call, shown, body }) => {
    const row = drawRow(call);

    expect(head(row)).toEqual(shown);
    if (body === null) {
      const flat = asFake(row.element);
      expect(flat.className).toBe('ui-tool-row is-flat');
      expect(findAll(flat, 'ui-collapsible-head')).toEqual([]);
      expect(findAll(flat, 'codicon-chevron-right')).toEqual([]);
      flat.click();
      row.setOpen(true);
      expect(row.isOpen()).toBe(false);
      expect(findAll(flat, 'ui-tool-row-body')).toEqual([]);
      return;
    }
    expect(asFake(row.element).classList.contains('ui-tool-row')).toBe(true);
    row.setOpen(true);
    expect(bodyParts(row)).toEqual(body);
  });

  it('update_OpenRow_RefillsBodyInPlaceAndSetsDotAndTime', () => {
    const running: ToolRowCall = {
      name: 'Bash',
      summary: 'ls -la',
      status: 'running',
      durationMs: null,
      input: INPUT,
      result: null,
    };
    const row = drawRow(running);
    row.setOpen(true);
    const body = only(row.element, 'ui-tool-row-body');

    row.update({
      ...running,
      status: 'error',
      durationMs: 7000,
      result: 'denied',
    });

    expect(only(row.element, 'ui-tool-row-body')).toBe(body);
    expect(row.isOpen()).toBe(true);
    expect(head(row)).toEqual({
      summary: 'Bash · ls -la',
      dot: 'error',
      time: '· 7s',
      timeHidden: false,
    });
    expect(bodyParts(row)).toEqual([
      inputHeader,
      inputBlock,
      'h3.ui-section-header:Error',
      'pre.ui-tool-row-result:denied',
    ]);
  });

  it('update_FlatToOpenable_DrawsTheRowAgainInPlace', () => {
    const flat: ToolRowCall = {
      name: 'Read',
      summary: 'a.ts',
      status: 'success',
    };
    const before = new FakeElement('div');
    const after = new FakeElement('div');
    const collapsible = vi.fn(createCollapsibleCard);
    const row = createToolRow(flat, { collapsible });
    const flatElement = row.element;
    const parent = new FakeElement('div');
    parent.append(before, asFake(flatElement), after);

    row.update({ ...flat, durationMs: 2000, result: 'one line' });
    row.update({ ...flat, durationMs: 2000, result: 'two lines' });

    expect(collapsible).toHaveBeenCalledTimes(1);
    expect(row.element).not.toBe(flatElement);
    expect(parent.children).toEqual([before, asFake(row.element), after]);
    expect(head(row)).toEqual({
      summary: 'Read · a.ts',
      dot: 'success',
      time: '· 2s',
      timeHidden: false,
    });
    row.setOpen(true);
    expect(bodyParts(row)).toEqual([
      'h3.ui-section-header:Result',
      'pre.ui-tool-row-result:two lines',
    ]);
  });
});
