import { describe, expect, it } from 'vitest';
import { type JudgedRead, judgedEntriesOf } from './judged-entries';

const SHAPE =
  '<ledger>/I<n> confirmed|changed|disproved — <measured> (<source>)';

function result(judged: string): string {
  return `Status: done — x\nChecks: none\nJudged: ${judged}\nDecided alone: none`;
}

describe('judgedEntriesOf', () => {
  // Breaks if `none` or a missing line yields an entry, the source is not the last parenthesised group, the measured
  // value keeps the dash or a paren inside it, an entry with a bad card, word, dash or source passes, or one bad
  // entry drops the rest.
  it.each<{ case: string; text: string; read: JudgedRead }>([
    {
      case: 'none',
      text: result('none'),
      read: { entries: [], unread: [] },
    },
    {
      case: 'no Judged line',
      text: 'Status: done — x',
      read: { entries: [], unread: [] },
    },
    {
      case: 'the spec example',
      text: result('managers/I168 changed — 2.5x (metrics/x/report.md item 3)'),
      read: {
        entries: [
          {
            card: 'managers/I168',
            verdict: {
              kind: 'changed',
              measured: '2.5x',
              source: 'metrics/x/report.md item 3',
            },
            text: 'managers/I168 changed — 2.5x (metrics/x/report.md item 3)',
          },
        ],
        unread: [],
      },
    },
    {
      case: 'parens in the measured value and the source, and a second entry',
      text: result(
        'auri-engine/I2 disproved – saves $19/wk (not $200) (report.md (item 1)); managers/I3 confirmed - holds (r.md)',
      ),
      read: {
        entries: [
          {
            card: 'auri-engine/I2',
            verdict: {
              kind: 'disproved',
              measured: 'saves $19/wk (not $200)',
              source: 'report.md (item 1)',
            },
            text: 'auri-engine/I2 disproved – saves $19/wk (not $200) (report.md (item 1))',
          },
          {
            card: 'managers/I3',
            verdict: { kind: 'confirmed', measured: 'holds', source: 'r.md' },
            text: 'managers/I3 confirmed - holds (r.md)',
          },
        ],
        unread: [],
      },
    },
    {
      case: 'none leading a reason',
      text: result('none — no proof ran'),
      read: { entries: [], unread: [] },
    },
    {
      case: 'an id in backticks, and an em dash with no spaces',
      text: result('`managers/I3` changed—2.5x (r.md)'),
      read: {
        entries: [
          {
            card: 'managers/I3',
            verdict: { kind: 'changed', measured: '2.5x', source: 'r.md' },
            text: '`managers/I3` changed—2.5x (r.md)',
          },
        ],
        unread: [],
      },
    },
    {
      case: 'each bad shape, read apart',
      text: result(
        'I3 confirmed — x (r.md); managers/I3 ok — x (r.md); managers/I3 confirmed x (r.md); managers/I3 confirmed — x; managers/I3 confirmed — (r.md); managers/I3 confirmed — x ()',
      ),
      read: {
        entries: [],
        unread: [
          {
            text: 'I3 confirmed — x (r.md)',
            reason: `"I3" is no card id (${SHAPE})`,
          },
          {
            text: 'managers/I3 ok — x (r.md)',
            reason: `"ok" is not confirmed, changed, disproved (${SHAPE})`,
          },
          {
            text: 'managers/I3 confirmed x (r.md)',
            reason: `no dash after "confirmed" (${SHAPE})`,
          },
          {
            text: 'managers/I3 confirmed — x',
            reason: `no source in parentheses at its end (${SHAPE})`,
          },
          {
            text: 'managers/I3 confirmed — (r.md)',
            reason: `no measured value (${SHAPE})`,
          },
          {
            text: 'managers/I3 confirmed — x ()',
            reason: `an empty source (${SHAPE})`,
          },
        ],
      },
    },
  ])('judgedEntriesOf_ReadsEachEntry ($case)', ({ text, read }) => {
    expect(judgedEntriesOf(text)).toEqual(read);
  });
});
