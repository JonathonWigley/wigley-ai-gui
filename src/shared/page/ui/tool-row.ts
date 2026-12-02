import './card.css';
import './tool-row.css';
import { formatDuration } from '../../format-duration';
import { element } from '../dom';
import type { CollapsibleCard, CollapsibleCardOptions } from './card';
import { sectionHeader } from './section-header';
import { setDotStatus, statusDot } from './status-dot';

// `running` until the call's result arrives, then `success` or `error`.
export type ToolStatus = 'running' | 'success' | 'error';

// One tool call. `summary` '' draws the name alone; `input` left out draws no
// Input section, while `null` draws Input holding `null`.
export interface ToolRowCall {
  name: string;
  summary: string;
  status: ToolStatus;
  durationMs?: number | null;
  input?: unknown;
  result?: string | null;
}

export interface ToolRowHandle {
  element: HTMLElement;
  update(next: ToolRowCall): void;
  isOpen(): boolean;
  setOpen(open: boolean): void;
}

// `collapsible` builds the openable row and appends it nowhere.
export interface ToolRowDeps {
  collapsible(options: CollapsibleCardOptions): CollapsibleCard;
}

// A call's row: openable through `deps.collapsible`, or flat while the call
// has nothing to open, turned openable in place by the `update` that gives it
// something. The body is built on the first open and refilled in place.
export function createToolRow(
  call: ToolRowCall,
  deps: ToolRowDeps,
): ToolRowHandle {
  let current = call;
  let body: HTMLElement | null = null;
  const dot = statusDot(call.status);
  const time = element('span', 'ui-tool-row-time');
  showTime(time, call.durationMs);
  const buildOpenable = () => {
    const built = deps.collapsible({
      summary: toolLine(current),
      plain: true,
      mono: true,
      leading: dot,
      trailing: time,
      body: () => {
        if (body === null) {
          body = element('div', 'ui-tool-row-body');
          fillBody(body, current);
        }
        return body;
      },
    });
    built.element.classList.add('ui-tool-row');
    return built;
  };
  let openable = hasBody(call) ? buildOpenable() : null;
  let shown = openable?.element ?? flatRow(call, dot, time);
  return {
    get element() {
      return shown;
    },
    update(next) {
      current = next;
      setDotStatus(dot, next.status);
      showTime(time, next.durationMs);
      if (openable === null && hasBody(next)) {
        openable = buildOpenable();
        shown.replaceWith(openable.element);
        shown = openable.element;
      }
      if (body !== null) {
        fillBody(body, next);
      }
    },
    isOpen: () => openable?.isOpen() ?? false,
    setOpen(open) {
      openable?.setOpen(open);
    },
  };
}

function toolLine(call: ToolRowCall): string {
  return call.summary === '' ? call.name : `${call.name} · ${call.summary}`;
}

function hasBody(call: ToolRowCall): boolean {
  const hasResult = typeof call.result === 'string';
  return call.input !== undefined || hasResult || call.status === 'running';
}

function showTime(time: HTMLElement, durationMs: number | null | undefined) {
  const isKnown = durationMs !== undefined && durationMs !== null;
  time.textContent = isKnown ? `· ${formatDuration(durationMs)}` : '';
  time.hidden = !isKnown;
}

// The head alone, the chevron's width kept empty, taking no click.
function flatRow(
  call: ToolRowCall,
  dot: HTMLElement,
  time: HTMLElement,
): HTMLElement {
  const row = element('div', 'ui-tool-row is-flat');
  const head = element('div', 'ui-tool-row-head');
  head.append(
    element('span', 'ui-tool-row-spacer'),
    dot,
    element(
      'span',
      'ui-collapsible-summary ui-collapsible-summary--mono',
      toolLine(call),
    ),
    time,
  );
  row.append(head);
  return row;
}

function fillBody(body: HTMLElement, call: ToolRowCall) {
  body.replaceChildren();
  if (call.input !== undefined) {
    body.append(
      sectionHeader('Input'),
      element(
        'pre',
        'ui-tool-row-input',
        String(JSON.stringify(call.input, null, 2)),
      ),
    );
  }
  if (call.status === 'running') {
    body.append(element('div', 'ui-tool-row-running', 'Running…'));
  }
  if (typeof call.result === 'string') {
    body.append(
      sectionHeader(call.status === 'error' ? 'Error' : 'Result'),
      element('pre', 'ui-tool-row-result', call.result),
    );
  }
}
