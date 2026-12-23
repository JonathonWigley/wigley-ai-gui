import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { fenceAfterLine } from '../../../shared/markdown-fence';

interface Unit {
  text: string;
  key: string;
  recordId: string | null;
  isBlock: boolean;
  heading: string | null;
}

type UnitType = 'paragraph' | 'item' | 'fence' | 'line';

const FENCE = /^(`{3,}|~{3,})(.*)$/;
const HEADING = /^#{1,6}\s/;
const TABLE_ROW = /^\|/;
const LIST_MARKER = /^(?:[-*+]|\d+[.)])\s+/;
const RECORD_ID = /^(?:[a-z0-9][a-z0-9-]*\/)?[A-Z]+\d+\b/;
const NOT_SHOWN = 'Not shown:';
const NOT_READ = 'Not read:';
const KEY_LENGTH = 60;
const NAME_LENGTH = 100;

function statusOpeningOf(text: string): string | null {
  return (
    [NOT_SHOWN, NOT_READ].find((opening) => text.startsWith(opening)) ?? null
  );
}

function unitsOf(block: string): Unit[] {
  const lines = block
    .trim()
    .split('\n')
    .map((line) => line.trimEnd());
  const title = lines[0];
  const units: Unit[] = [];
  let open = null as { type: UnitType; lines: string[] } | null;
  let blanks: string[] = [];
  let fence: string | null = null;
  let heading: string | null = null;

  function close() {
    if (open === null) {
      return;
    }
    const text = open.lines.join('\n');
    const recordId = RECORD_ID.exec(text)?.[0] ?? null;
    units.push({
      text,
      key: statusOpeningOf(text) ?? recordId ?? text.slice(0, KEY_LENGTH),
      recordId,
      isBlock: open.type === 'paragraph' || open.type === 'fence',
      heading,
    });
    open = null;
  }

  function begin(type: UnitType, line: string) {
    close();
    open = { type, lines: [line] };
  }

  function add(line: string) {
    open?.lines.push(...blanks, line);
    blanks = [];
  }

  for (const line of lines) {
    if (fence !== null) {
      add(line);
      fence = fenceAfterLine(line, fence, FENCE);
      if (fence === null && open?.type === 'fence') {
        close();
      }
    } else if (line === '') {
      if (open?.type === 'item') {
        blanks.push(line);
      } else {
        close();
      }
    } else if (open !== null && /^\s/.test(line)) {
      add(line);
      fence = fenceAfterLine(line, null, FENCE);
    } else {
      blanks = [];
      const opened = fenceAfterLine(line, null, FENCE);
      if (opened !== null) {
        begin('fence', line);
        fence = opened;
      } else if (HEADING.test(line)) {
        close();
        heading = line === title ? null : line;
        begin('line', line);
        close();
      } else if (TABLE_ROW.test(line)) {
        begin('line', line);
        close();
      } else if (LIST_MARKER.test(line)) {
        begin('item', line);
      } else if (RECORD_ID.test(line) || statusOpeningOf(line) !== null) {
        begin('line', line);
      } else if (open?.type === 'paragraph') {
        add(line);
      } else {
        begin('paragraph', line);
      }
    }
  }
  close();
  return units;
}

function nameOf(unit: Unit): string {
  const opening = unit.text.replace(/\s+/g, ' ').trim();
  return (
    unit.recordId ??
    cutToCodePoints(opening.replace(LIST_MARKER, ''), NAME_LENGTH)
  );
}

function placeOf(unit: Unit): string {
  return `${unit.heading ?? ''}\n${unit.text}`;
}

function hasOnlyLinesOf(block: string, openings: readonly string[]): boolean {
  const body = unitsOf(block).slice(1);
  return body.length > 0 && body.every((unit) => openings.includes(unit.key));
}

export function isNotShownBlock(block: string): boolean {
  return hasOnlyLinesOf(block, [NOT_SHOWN]);
}

export function isStatusBlock(block: string): boolean {
  return hasOnlyLinesOf(block, [NOT_SHOWN, NOT_READ]);
}

export function pinnedChanges(
  held: readonly string[],
  current: readonly string[],
): { changed: string; gone: string[]; isOnlyNotShown: boolean } {
  const heldUnits = held.flatMap(unitsOf);
  const currentUnits = current.flatMap(unitsOf);
  const heldPlaces = new Set(heldUnits.map(placeOf));
  const currentTexts = new Set(currentUnits.map((unit) => unit.text));
  const currentPlaces = new Set(currentUnits.map(placeOf));
  const added = new Map(
    currentUnits
      .filter((unit) => !heldPlaces.has(placeOf(unit)))
      .map((unit) => [placeOf(unit), unit]),
  );
  const addedKeys = new Set([...added.values()].map((unit) => unit.key));
  const gone = heldUnits.filter(
    (unit) =>
      !currentPlaces.has(placeOf(unit)) &&
      !addedKeys.has(unit.key) &&
      statusOpeningOf(unit.text) === null,
  );

  let changed = '';
  let isAfterBlock = false;
  let shownHeading: string | null = null;
  function append(text: string, isBlock: boolean) {
    if (changed !== '') {
      changed += isBlock || isAfterBlock ? '\n\n' : '\n';
    }
    changed += text;
    isAfterBlock = isBlock;
  }
  for (const unit of added.values()) {
    if (unit.heading !== null && unit.heading !== shownHeading) {
      shownHeading = unit.heading;
      if (unit.text !== unit.heading) {
        append(unit.heading, false);
      }
    }
    append(unit.text, unit.isBlock);
  }
  return {
    changed,
    gone: [
      ...new Set(
        gone.map((unit) =>
          currentTexts.has(unit.text)
            ? `${nameOf(unit)} (under ${unit.heading ?? 'no heading'})`
            : nameOf(unit),
        ),
      ),
    ],
    isOnlyNotShown:
      added.size > 0 &&
      gone.length === 0 &&
      !heldUnits.some(
        (unit) => unit.key === NOT_READ && !currentPlaces.has(placeOf(unit)),
      ) &&
      [...added.values()].every((unit) => unit.key === NOT_SHOWN),
  };
}
