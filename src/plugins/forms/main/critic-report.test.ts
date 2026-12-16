import { describe, expect, it } from 'vitest';
import { readCriticReport } from './critic-report';

const FAIL_REPORT = [
  'I compared the two images.',
  '',
  'VERDICT: fail',
  'REGIONS: 1 present, 1 wrong, 1 missing, 0 unknown',
  '- Title bar: Present — "Shop" in white, top centre',
  '- Price row: Wrong — the coin icon sits right of the price, not left',
  '- Close button: Missing — no X in the top right',
  'OVERLAP: the banner covers the first card',
  '- the footer text is cut at the bottom edge',
].join('\n');

const PASS_REPORT = [
  'VERDICT: pass',
  'REGIONS: 2 present, 0 wrong, 0 missing, 0 unknown',
  '- Title bar: Present — "Shop"',
  '- Price row: Present — coin left of 120',
  'OVERLAP: none',
].join('\n');

describe('readCriticReport', () => {
  it('fail_ReadsEachFailingRegionAndOverlapVerbatimAndLeavesOutPresentOnes', () => {
    expect(readCriticReport(FAIL_REPORT)).toEqual({
      verdict: 'fail',
      regions: 'REGIONS: 1 present, 1 wrong, 1 missing, 0 unknown',
      checklist: [
        'Price row: Wrong — the coin icon sits right of the price, not left',
        'Close button: Missing — no X in the top right',
        'Overlap: the banner covers the first card',
        'Overlap: the footer text is cut at the bottom edge',
      ],
    });
  });

  it('pass_ReadsNoChecklist', () => {
    expect(readCriticReport(PASS_REPORT)).toEqual({
      verdict: 'pass',
      regions: 'REGIONS: 2 present, 0 wrong, 0 missing, 0 unknown',
      checklist: [],
    });
  });

  it.each([
    {
      case: 'a report in a code fence',
      text: `\`\`\`\n${FAIL_REPORT}\n\`\`\``,
      checklist: [
        'Price row: Wrong — the coin icon sits right of the price, not left',
        'Close button: Missing — no X in the top right',
        'Overlap: the banner covers the first card',
        'Overlap: the footer text is cut at the bottom edge',
      ],
    },
    {
      case: 'prose after a pass',
      text: `${PASS_REPORT}\nBoth regions match.`,
      checklist: [],
    },
    {
      case: 'capitals, bold and a full stop on none',
      text: '**VERDICT:** PASS\n**REGIONS:** 1 present, 0 wrong, 0 missing, 0 unknown\n- Title: **present** — "Shop"\nOVERLAP: None.',
      checklist: [],
    },
    {
      case: 'an Unknown mark and a bare OVERLAP over a list',
      text: 'VERDICT: fail\nREGIONS: 0 present, 0 wrong, 0 missing, 1 unknown\n- Badge: Unknown — too small to read\nOVERLAP:\n- the badge covers the title\nThat is all.',
      checklist: [
        'Badge: Unknown — too small to read',
        'Overlap: the badge covers the title',
      ],
    },
    {
      case: 'an earlier draft verdict above the final one',
      text: `VERDICT: fail\nREGIONS: draft\n\n${PASS_REPORT}`,
      checklist: [],
    },
  ])('reads $case', ({ text, checklist }) => {
    const read = readCriticReport(text);
    expect(typeof read === 'string' ? read : read.checklist).toEqual(checklist);
  });

  it.each([
    {
      case: 'no region lines',
      text: 'VERDICT: pass\nREGIONS: 0 present, 0 wrong, 0 missing, 0 unknown\nOVERLAP: none',
      refusal: /lists no region lines/,
    },
    {
      case: 'a summary in place of the report',
      text: 'Fail: the price row and close button are off.',
      refusal: /no VERDICT/,
    },
    {
      case: 'no REGIONS line after VERDICT',
      text: 'VERDICT: fail\n- Title: Wrong — x\nOVERLAP: none',
      refusal: /not the REGIONS line/,
    },
    {
      case: 'REGIONS without its counts',
      text: 'VERDICT: fail\nREGIONS: title bar\n- Title: Wrong — x\nOVERLAP: none',
      refusal: /does not read/,
    },
    {
      case: 'no OVERLAP line',
      text: 'VERDICT: fail\nREGIONS: 0 present, 1 wrong, 0 missing, 0 unknown\n- Title: Wrong — x',
      refusal: /no OVERLAP line/,
    },
    {
      case: 'a summarised line among the regions',
      text: 'VERDICT: fail\nREGIONS: 0 present, 1 wrong, 0 missing, 0 unknown\n- Title: Wrong — x\nThe rest looks fine.\nOVERLAP: none',
      refusal: /"The rest looks fine\." is not a region line/,
    },
    {
      case: 'region lines dropped against the counts',
      text: 'VERDICT: fail\nREGIONS: 0 present, 2 wrong, 0 missing, 0 unknown\n- Title: Wrong — x\nOVERLAP: none',
      refusal: /counts 2 wrong, but the report lists 1 Wrong/,
    },
    {
      case: 'a pass that lists a failing region',
      text: 'VERDICT: pass\nREGIONS: 0 present, 1 wrong, 0 missing, 0 unknown\n- Title: Wrong — x\nOVERLAP: none',
      refusal: /says pass/,
    },
    {
      case: 'a fail with nothing failing',
      text: 'VERDICT: fail\nREGIONS: 1 present, 0 wrong, 0 missing, 0 unknown\n- Title: Present — x\nOVERLAP: none',
      refusal: /says fail/,
    },
  ])('refuses $case', ({ text, refusal }) => {
    const read = readCriticReport(text);
    expect(typeof read).toBe('string');
    expect(read).toMatch(refusal);
  });
});
