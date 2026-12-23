import { describe, expect, it } from 'vitest';
import { recordIdsIn } from './record-ids';

function certain(id: string) {
  return { id, isCertain: true };
}

function possible(id: string) {
  return { id, isCertain: false };
}

describe('recordIdsIn', () => {
  it.each([
    { text: 'See managers/D48 first.', ids: [certain('managers/D48')] },
    { text: 'It rests on R68.1', ids: [certain('R68.1')] },
    { text: 'It rests on R68', ids: [certain('R68')] },
    { text: 'Backed by R68.', ids: [certain('R68')] },
    { text: 'It rests on R6.1', ids: [certain('R6.1')] },
    { text: 'It rests on R30', ids: [certain('R30')] },
    { text: 'See I529 for it', ids: [certain('I529')] },
    { text: 'D48 says so', ids: [certain('D48')] },
    { text: "D27's rule", ids: [certain('D27')] },
    { text: 'The decision D7 holds', ids: [certain('D7')] },
    { text: 'Decision (D7)', ids: [certain('D7')] },
    { text: 'The decision D7 holds, so D7 stays', ids: [certain('D7')] },
    { text: 'As message #1569 says', ids: [certain('#1569')] },
    { text: ':::details Sources\n- R68\n:::', ids: [certain('R68')] },
    { text: '```explain-walk\n{"t":"R68"}\n```', ids: [certain('R68')] },
    { text: 'As handoff #5 says', ids: [certain('#5')] },
    { text: 'Rests on R68/R69', ids: [certain('R68'), certain('R69')] },
    { text: 'Rests on R68-R70.5', ids: [certain('R68'), certain('R70.5')] },
    {
      text: 'See managers/D48/D49.',
      ids: [certain('managers/D48'), certain('D49')],
    },
    { text: 'An R68-based rule', ids: [certain('R68')] },
    { text: 'It rests on _R68_.', ids: [certain('R68')] },
    { text: 'The decision _D7_ holds', ids: [certain('D7')] },
    { text: 'D7/D30 retention', ids: [possible('D7'), possible('D30')] },
    { text: 'D7 retention rose', ids: [possible('D7')] },
    { text: 'D30 ROAS', ids: [possible('D30')] },
    { text: 'D120', ids: [possible('D120')] },
    { text: 'R1', ids: [possible('R1')] },
    { text: 'I2', ids: [possible('I2')] },
    {
      text: 'D7 retention, R68 and decision D7',
      ids: [certain('D7'), certain('R68')],
    },
  ])('recordIdsIn_ finds in $text', ({ text, ids }) => {
    expect(recordIdsIn(text)).toEqual(ids);
  });

  it.each([
    '#28580',
    '#181825',
    'PR #154',
    '/a/b/R2.png',
    'R2.png',
    'docs/D48/x.md',
    'D48/x.md',
    'R68-notes.md',
    'R68/R2.png',
    '/a/D48/D49',
    'fix/I240-record-ids',
    'MAX_R68',
    'GPT-5',
    'ENG-123',
    'D3D11',
    '0fD12ab',
    '```html\n<h1>I29</h1>\n```',
  ])('recordIdsIn_ finds none in %s', (text) => {
    expect(recordIdsIn(text)).toEqual([]);
  });
});
