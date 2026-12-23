const FENCE_LINE = /^(?:\s*(?:>|[-*+]\s|\d+[.)]\s))*\s*(`{3,}|~{3,})(.*)$/;

interface Fence {
  marker: string;
  info: string;
}

function fenceOpenedBy(line: string): Fence | null {
  const match = FENCE_LINE.exec(line);
  if (match === null) {
    return null;
  }
  const [, marker, rest] = match;
  return marker[0] === '`' && rest.includes('`')
    ? null
    : { marker, info: rest.trim() };
}

function closesFence(line: string, fence: Fence): boolean {
  const match = FENCE_LINE.exec(line);
  if (match === null) {
    return false;
  }
  const [, marker, rest] = match;
  return (
    marker[0] === fence.marker[0] &&
    marker.length >= fence.marker.length &&
    rest.trim() === ''
  );
}

export function linesOutsideFences(
  text: string,
  keepsFence: (info: string) => boolean = () => false,
): string[] {
  const lines: string[] = [];
  let fence: Fence | null = null;
  for (const line of text.split('\n')) {
    if (fence !== null) {
      if (closesFence(line, fence)) {
        fence = null;
      } else if (keepsFence(fence.info)) {
        lines.push(line);
      }
      continue;
    }
    fence = fenceOpenedBy(line);
    if (fence === null) {
      lines.push(line);
    }
  }
  return lines;
}
