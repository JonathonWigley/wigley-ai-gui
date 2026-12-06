import type { DomainBlockSource } from './domain-blocks';

const HEADING = 'Research index';

export const RESEARCH_INDEX_MAX_CHARS = 16_000;

// The pinned block of a domain's research index: `Research index (<domain>)`, then `output`'s lines, its trailing
// whitespace trimmed; null when nothing is left. A block past `RESEARCH_INDEX_MAX_CHARS` code points keeps the
// heading and as many leading lines as fit beside a last line pointing at the rest.
export function researchIndexBlock(
  domain: string,
  output: string,
): string | null {
  const reports = output.trimEnd();
  if (reports === '') {
    return null;
  }
  const heading = `${HEADING} (${domain})`;
  const lines = reports.split('\n');
  const whole = [heading, ...lines].join('\n');
  if (codePointLength(whole) <= RESEARCH_INDEX_MAX_CHARS) {
    return whole;
  }
  const pointer = pointerLine(domain);
  const kept = [heading];
  let keptLength = codePointLength(heading) + 1 + codePointLength(pointer);
  for (const line of lines) {
    const lineLength = codePointLength(line) + 1;
    if (keptLength + lineLength > RESEARCH_INDEX_MAX_CHARS) {
      break;
    }
    kept.push(line);
    keptLength += lineLength;
  }
  return [...kept, pointer].join('\n');
}

// A domain's research index, read with `research cards --domain <domain>`, which prints one line per report, newest
// first; a read logs `research index <domain>: <n> reports` when the block changed.
export const RESEARCH_INDEX: DomainBlockSource = {
  program: 'research',
  runName: (domain) => `research cards ${domain}`,
  args: (domain) => ['cards', '--domain', domain],
  // `research cards` exits 0 with no output for a domain it does not know.
  knowsNoDomain: () => false,
  block: researchIndexBlock,
  changedLine: (domain, block) =>
    `research index ${domain}: ${reportCount(domain, block)} reports`,
};

function pointerLine(domain: string): string {
  return `More reports: run research cards --domain ${domain}.`;
}

function codePointLength(text: string): number {
  return [...text].length;
}

// The block's report lines, its heading and any pointer line left out; 0 for no block.
function reportCount(domain: string, block: string | null): number {
  if (block === null) {
    return 0;
  }
  const lines = block.split('\n');
  const isCut = lines[lines.length - 1] === pointerLine(domain);
  return lines.length - 1 - (isCut ? 1 : 0);
}
