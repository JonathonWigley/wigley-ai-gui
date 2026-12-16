// The look critic's final report, read in the shape look-critic.md's prompt
// asks for:
//
//   VERDICT: pass | fail
//   REGIONS: <n> present, <n> wrong, <n> missing, <n> unknown
//   - <region>: <Present|Wrong|Missing|Unknown> — <what the render shows>
//   OVERLAP: none | <each overlap or clip, one line each>
//
// Text before the VERDICT line is ignored. The manager hands the report over
// whole, so the lines the user and the worker read are the critic's own.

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

const VERDICT_LINE = /^VERDICT:\s*(pass|fail)\s*$/;
const REGIONS_LINE = /^REGIONS:\s*(.*)$/;
const REGION_COUNTS =
  /^(\d+) present, (\d+) wrong, (\d+) missing, (\d+) unknown$/;
const REGION_LINE = /^-\s+(.+?):\s+(Present|Wrong|Missing|Unknown)\b(.*)$/;
const OVERLAP_LINE = /^OVERLAP:\s*(.*)$/;
const LIST_MARK = /^-\s+/;
const MARKS: readonly Mark[] = ['Present', 'Wrong', 'Missing', 'Unknown'];
const SHAPE =
  'VERDICT: pass|fail, then REGIONS: <n> present, <n> wrong, <n> missing, ' +
  '<n> unknown, then one `- <region>: <Mark> — <text>` line per region, ' +
  'then OVERLAP: none or each overlap';

// The report read, or the reason it is not in the critic's shape.
export function readCriticReport(text: string): CriticReport | string {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const verdictAt = lines.findIndex((line) => VERDICT_LINE.test(line));
  if (verdictAt === -1) {
    return `the report has no VERDICT: pass or VERDICT: fail line. Send the critic's final report as it wrote it: ${SHAPE}.`;
  }
  const verdict = (VERDICT_LINE.exec(lines[verdictAt]) ??
    [])[1] as CriticVerdict;
  const regionsLine = lines[verdictAt + 1] ?? '';
  const regionsMatch = REGIONS_LINE.exec(regionsLine);
  if (regionsMatch === null) {
    return `the line after VERDICT is not the REGIONS line: ${SHAPE}.`;
  }
  const counts = REGION_COUNTS.exec(regionsMatch[1].trim());
  if (counts === null) {
    return `the REGIONS line does not read "<n> present, <n> wrong, <n> missing, <n> unknown": ${regionsLine}`;
  }
  const rest = lines.slice(verdictAt + 2);
  const overlapAt = rest.findIndex((line) => OVERLAP_LINE.test(line));
  if (overlapAt === -1) {
    return `the report has no OVERLAP line: ${SHAPE}.`;
  }
  const regionLines: RegionLine[] = [];
  for (const line of rest.slice(0, overlapAt)) {
    const region = regionLineOf(line);
    if (region === null) {
      return `"${line}" is not a region line; each reads \`- <region>: <Present|Wrong|Missing|Unknown> — <text>\`.`;
    }
    regionLines.push(region);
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
  return { verdict, regions: regionsLine, checklist };
}

function regionLineOf(line: string): RegionLine | null {
  const match = REGION_LINE.exec(line);
  if (match === null) {
    return null;
  }
  return { mark: match[2] as Mark, text: line.replace(LIST_MARK, '') };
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
// line after it, its leading `- ` dropped.
function overlapsOf(lines: readonly string[]): string[] {
  const [overlapLine, ...after] = lines;
  const first = (OVERLAP_LINE.exec(overlapLine) ?? [])[1]?.trim() ?? '';
  const items = first === '' || first.toLowerCase() === 'none' ? [] : [first];
  return [...items, ...after.map((line) => line.replace(LIST_MARK, ''))];
}
