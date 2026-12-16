// The look critic's final report, read in the shape look-critic.md's prompt
// asks for:
//
//   VERDICT: pass | fail
//   REGIONS: <n> present, <n> wrong, <n> missing, <n> unknown
//   - <region>: <Present|Wrong|Missing|Unknown> — <what the render shows>
//   OVERLAP: none | <each overlap or clip, one line each>
//
// Text before the last VERDICT line, code fences, and text after the overlap
// list are ignored; keywords and marks read in any letter case and through
// `**` bold. The manager hands the report over whole, so the lines the user
// and the worker read are the critic's own.

export type CriticVerdict = 'pass' | 'fail';

export interface CriticReport {
  verdict: CriticVerdict;
  // The REGIONS line as the critic wrote it.
  regions: string;
  // Each region line that is not Present, its leading `- ` dropped, then each
  // overlap as `Overlap: <text>`; [] on a pass.
  checklist: string[];
}

type Mark = 'Present' | 'Wrong' | 'Missing' | 'Unknown';

interface RegionLine {
  mark: Mark;
  text: string;
}

// A report line: `text` as the critic wrote it, `plain` with bold markers
// dropped, for matching.
interface ReportLine {
  text: string;
  plain: string;
}

const VERDICT_LINE = /^VERDICT:\s*(pass|fail)\s*$/i;
const REGIONS_LINE = /^REGIONS:\s*(.*)$/i;
const REGION_COUNTS =
  /^(\d+) present, (\d+) wrong, (\d+) missing, (\d+) unknown\.?$/i;
const REGION_LINE = /^-\s+(.+?):\s+(Present|Wrong|Missing|Unknown)\b(.*)$/i;
const OVERLAP_LINE = /^OVERLAP:\s*(.*)$/i;
const NO_OVERLAP = /^none\W*$/i;
const LIST_MARK = /^-\s+/;
const CODE_FENCE = /^```/;
const BOLD = /\*\*/g;
const MARKS: readonly Mark[] = ['Present', 'Wrong', 'Missing', 'Unknown'];
const SHAPE =
  'VERDICT: pass|fail, then REGIONS: <n> present, <n> wrong, <n> missing, ' +
  '<n> unknown, then one `- <region>: <Mark> — <text>` line per region, ' +
  'then OVERLAP: none or each overlap';

// The report read, or the reason it is not in the critic's shape.
export function readCriticReport(text: string): CriticReport | string {
  const lines = reportLines(text);
  const verdictAt = lines.findLastIndex((line) =>
    VERDICT_LINE.test(line.plain),
  );
  if (verdictAt === -1) {
    return `the report has no VERDICT: pass or VERDICT: fail line. Send the critic's final report as it wrote it: ${SHAPE}.`;
  }
  const verdict = (VERDICT_LINE.exec(lines[verdictAt].plain) ??
    [])[1].toLowerCase() as CriticVerdict;
  const regionsLine = lines.at(verdictAt + 1) ?? { text: '', plain: '' };
  const regionsMatch = REGIONS_LINE.exec(regionsLine.plain);
  if (regionsMatch === null) {
    return `the line after VERDICT is not the REGIONS line: ${SHAPE}.`;
  }
  const counts = REGION_COUNTS.exec(regionsMatch[1].trim());
  if (counts === null) {
    return `the REGIONS line does not read "<n> present, <n> wrong, <n> missing, <n> unknown": ${regionsLine.text}`;
  }
  const rest = lines.slice(verdictAt + 2);
  const overlapAt = rest.findIndex((line) => OVERLAP_LINE.test(line.plain));
  if (overlapAt === -1) {
    return `the report has no OVERLAP line: ${SHAPE}.`;
  }
  const regionLines: RegionLine[] = [];
  for (const line of rest.slice(0, overlapAt)) {
    const region = regionLineOf(line);
    if (region === null) {
      return `"${line.text}" is not a region line; each reads \`- <region>: <Present|Wrong|Missing|Unknown> — <text>\`.`;
    }
    regionLines.push(region);
  }
  if (regionLines.length === 0) {
    return `the report lists no region lines: ${SHAPE}.`;
  }
  const countRefusal = countMismatch(regionLines, counts.slice(1, 5));
  if (countRefusal !== null) {
    return countRefusal;
  }
  const overlaps = overlapsOf(rest.slice(overlapAt));
  const checklist = [
    ...regionLines
      .filter((region) => region.mark !== 'Present')
      .map((region) => region.text),
    ...overlaps.map((overlap) => `Overlap: ${overlap}`),
  ];
  const isPassShaped = checklist.length === 0;
  if (verdict === 'pass' && !isPassShaped) {
    return 'the report says pass but lists a region that is not Present or an overlap: a pass needs every region Present and OVERLAP: none.';
  }
  if (verdict === 'fail' && isPassShaped) {
    return 'the report says fail but every region is Present and OVERLAP is none.';
  }
  return { verdict, regions: regionsLine.text, checklist };
}

// The report's non-blank lines, trimmed, code fences left out.
function reportLines(text: string): ReportLine[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !CODE_FENCE.test(line))
    .map((line) => ({ text: line, plain: line.replace(BOLD, '').trim() }));
}

function regionLineOf(line: ReportLine): RegionLine | null {
  const match = REGION_LINE.exec(line.plain);
  if (match === null) {
    return null;
  }
  return {
    mark: markOf(match[2]),
    text: line.text.replace(LIST_MARK, ''),
  };
}

function markOf(word: string): Mark {
  const lower = word.toLowerCase();
  return MARKS.find((mark) => mark.toLowerCase() === lower) ?? 'Unknown';
}

// The refusal when the region lines' marks differ from the REGIONS counts,
// or null when they agree.
function countMismatch(
  regionLines: readonly RegionLine[],
  counts: readonly string[],
): string | null {
  for (const [at, mark] of MARKS.entries()) {
    const stated = Number(counts[at]);
    const listed = regionLines.filter((region) => region.mark === mark).length;
    if (stated !== listed) {
      return `the REGIONS line counts ${String(stated)} ${mark.toLowerCase()}, but the report lists ${String(listed)} ${mark} region lines.`;
    }
  }
  return null;
}

// Each overlap: the OVERLAP line's own text unless it is `none`, then each
// `- ` line right after it, its leading `- ` dropped. The list ends at the
// first line that is not a `- ` line.
function overlapsOf(lines: readonly ReportLine[]): string[] {
  const [overlapLine, ...after] = lines;
  const first = (OVERLAP_LINE.exec(overlapLine.plain) ?? [])[1]?.trim() ?? '';
  const items = first === '' || NO_OVERLAP.test(first) ? [] : [first];
  const listEnd = after.findIndex((line) => !LIST_MARK.test(line.text));
  const listed = listEnd === -1 ? after : after.slice(0, listEnd);
  return [...items, ...listed.map((line) => line.text.replace(LIST_MARK, ''))];
}
