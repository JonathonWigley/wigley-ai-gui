import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCompare } from './compare';
import { parseLens } from './lens';
import { errorPaths } from './model.test-support';
import type { ParseResult } from './parse-result';
import { parseDiagram } from './shared';
import { parseTour } from './tour';
import { parseWalk } from './walk';

// Content validation: the skill agents write these blocks from is the subject,
// so its every example must read with the parser of the section it sits in.
const SKILL = readFileSync(
  new URL(
    '../../../../../agent-plugin/skills/explain/SKILL.md',
    import.meta.url,
  ),
  'utf8',
);

const PARSERS: Record<string, (source: string) => ParseResult<unknown>> = {
  'Shared parts': parseDiagram,
  'Decision lens': parseLens,
  'Proposal compare': parseCompare,
  'Mechanism walkthrough': parseWalk,
  'Change tour': parseTour,
};

const FENCE = '```';

// The body of each ```json block in `markdown`, under the `## ` heading it
// sits beneath (`''` above the first). A `## ` line inside a fence is code.
function jsonBlocksByHeading(markdown: string): Map<string, string[]> {
  const blocks = new Map<string, string[]>();
  let heading = '';
  let fence: { isJson: boolean; lines: string[] } | null = null;
  for (const line of markdown.split('\n')) {
    const isFenceLine = line.trimStart().startsWith(FENCE);
    if (fence !== null) {
      if (!isFenceLine) {
        fence.lines.push(line);
      } else {
        if (fence.isJson) {
          blocks.set(heading, [
            ...(blocks.get(heading) ?? []),
            fence.lines.join('\n'),
          ]);
        }
        fence = null;
      }
    } else if (isFenceLine) {
      fence = { isJson: line.trim() === `${FENCE}json`, lines: [] };
    } else if (line.startsWith('## ')) {
      heading = line.slice('## '.length).trim();
    }
  }
  return blocks;
}

describe('the explain skill examples', () => {
  const blocks = jsonBlocksByHeading(SKILL);

  it.each(Object.keys(PARSERS))(
    'skillExamples_EveryJsonBlock_ParsesWithItsHeadingsParser under %s',
    (heading) => {
      const examples = blocks.get(heading) ?? [];
      const failures = examples
        .map((example, index) => ({
          block: `${heading} block ${index + 1}`,
          paths: errorPaths(PARSERS[heading](example)),
        }))
        .filter(({ paths }) => paths.length > 0);

      expect(examples.length, `${heading} holds no json block`).toBeGreaterThan(
        0,
      );
      expect(failures, 'each failing block and its error paths').toEqual([]);
    },
  );

  it('skillExamples_EveryJsonBlock_SitsUnderAMappedHeading', () => {
    expect(
      [...blocks.keys()].toSorted(),
      'the headings holding json blocks, against the parser map',
    ).toEqual(Object.keys(PARSERS).toSorted());
  });
});
