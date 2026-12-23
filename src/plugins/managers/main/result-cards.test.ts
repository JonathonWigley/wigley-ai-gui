import { describe, expect, it } from 'vitest';
import type { EventData } from '../../mailbox/contract';
import type { CardId } from '../contract';
import type { WriteOutcome } from './board-writer';
import type { CardEvent, EventTry } from './card-sync';
import {
  closesCards,
  commitsClaimOf,
  createResultCards,
  installNeededOf,
  type ResultCardsDeps,
  unpushedReasonOf,
} from './result-cards';

const I29 = 'managers/I29';
const I30 = 'managers/I30';
const RESULT = 'Status: done\nYou need to: nothing\nCommits: a1b2 (pushed)';
const INSTALL_RESULT =
  'Status: done\nYou need to: review the copy; install Auri 1.79.0\nCommits: a1b2 (pushed)';

const flush = () => new Promise<void>((settle) => setImmediate(settle));

const NOT_YET: WriteOutcome = {
  kind: 'not-yet',
  card: I29,
  reasons: ['the item changed since it was read'],
};

// One outcome or promised outcome per try, the last settling the event.
type TriesScript = readonly (WriteOutcome | Promise<WriteOutcome>)[];

// The sender's stream of `script`, each try heard once its outcome settles.
async function* triesOf(script: TriesScript): AsyncGenerator<EventTry> {
  for (const [at, outcome] of script.entries()) {
    yield {
      outcome: await outcome,
      isFirst: at === 0,
      isLast: at === script.length - 1,
    };
  }
}

function close(id: CardId, text: string = INSTALL_RESULT): CardEvent {
  return { card: id, kind: 'close', evidence: text, cause: 'result' };
}

function install(id: CardId): CardEvent {
  return { card: id, kind: 'install', text: 'install Auri 1.79.0' };
}

// Result cards recording each sync event and log line in call order; `stopping` is the app's stop. Each close tries
// as `closes` scripts for its card, `written` on its first try by default. Each install tries as `install` scripts,
// `written` on its first try by default. Each verdict tries as `verdicts` scripts for its card, `written` on its first
// try by default. `held` names the cards whose ledger the sync holds. `sent` holds each event the mailbox took.
function setup(
  options: {
    stopping?: true;
    closes?: ReadonlyMap<CardId, TriesScript>;
    install?: TriesScript;
    verdicts?: ReadonlyMap<CardId, TriesScript>;
    held?: readonly CardId[];
  } = {},
) {
  const installTries: TriesScript = options.install ?? [
    { kind: 'written', card: 'managers/I31' },
  ];
  const events: CardEvent[] = [];
  const logs: string[] = [];
  const sent: { to: readonly string[]; body: string; data: EventData }[] = [];
  const deps: ResultCardsDeps = {
    isStopping: () => options.stopping === true,
    sync: {
      event: (move) => {
        events.push(move);
        if (move.kind === 'close') {
          return triesOf(
            options.closes?.get(move.card) ?? [
              { kind: 'written', card: move.card },
            ],
          );
        }
        if (move.kind === 'verdict') {
          return triesOf(
            options.verdicts?.get(move.card) ?? [
              { kind: 'written', card: move.card },
            ],
          );
        }
        return triesOf(installTries);
      },
      isLedgerHeld: (id) => options.held?.includes(id) === true,
    },
    mailbox: {
      send: (message) => {
        if (message.data !== null) {
          sent.push({ to: message.to, body: message.body, data: message.data });
        }
        return Promise.resolve({
          ok: true,
          id: sent.length,
          receipts: Promise.resolve([]),
        });
      },
    },
    log: (line) => logs.push(line),
  };
  return { resultCards: createResultCards(deps), events, logs, sent };
}

describe('createResultCards', () => {
  // Breaks if a close is not sent, `firstWritten` names a card whose close was not written, not the first written
  // close, or a card when no close is written.
  it.each<{
    case: string;
    cards: CardId[];
    text: string;
    // An outcome is the close's first try; `later` settles a `not-yet` first try.
    closes?: [CardId, WriteOutcome | { later: WriteOutcome }][];
    events: CardEvent[];
    firstWritten: CardId | null;
  }>([
    {
      case: 'one closing card',
      cards: [I29],
      text: RESULT,
      events: [close(I29, RESULT)],
      firstWritten: I29,
    },
    {
      case: 'no closing card',
      cards: [],
      text: INSTALL_RESULT,
      events: [],
      firstWritten: null,
    },
    {
      case: 'two closing cards',
      cards: [I29, I30],
      text: INSTALL_RESULT,
      events: [close(I29), close(I30)],
      firstWritten: I29,
    },
    {
      case: 'a close written on a later try, after a first-try close',
      cards: [I29, I30],
      text: INSTALL_RESULT,
      closes: [[I29, { later: { kind: 'written', card: I29 } }]],
      events: [close(I29), close(I30)],
      firstWritten: I30,
    },
    {
      case: 'the only written close on a later try',
      cards: [I29, I30],
      text: INSTALL_RESULT,
      closes: [
        [I29, { later: { kind: 'written', card: I29 } }],
        [I30, { kind: 'unchanged', card: I30 }],
      ],
      events: [close(I29), close(I30)],
      firstWritten: I29,
    },
    {
      case: 'the first close unchanged',
      cards: [I29, I30],
      text: INSTALL_RESULT,
      closes: [[I29, { kind: 'unchanged', card: I29 }]],
      events: [close(I29), close(I30)],
      firstWritten: I30,
    },
    {
      case: 'a refused close',
      cards: [I29],
      text: INSTALL_RESULT,
      closes: [[I29, { kind: 'refused', card: I29, reasons: ['done'] }]],
      events: [close(I29)],
      firstWritten: null,
    },
  ])(
    'close_ClosesEachCardAndNamesTheFirstWrittenClose: $case',
    async ({ cards, text, closes, events: expectedEvents, firstWritten }) => {
      const { resultCards, events } = setup({
        closes: new Map(
          (closes ?? []).map(([id, closeScript]): [CardId, TriesScript] => [
            id,
            'later' in closeScript
              ? [NOT_YET, closeScript.later]
              : [closeScript],
          ]),
        ),
      });

      const closing = resultCards.close(cards, text);
      await closing.settled;

      expect({ events, firstWritten: await closing.firstWritten }).toEqual({
        events: expectedEvents,
        firstWritten,
      });
    },
  );

  // Breaks if a close written later or held for its ledger holds the first written close, or `settled` resolves
  // before every close settles.
  it.each<{
    case: string;
    // I29's tries, `written` being its write once it settles.
    script: (written: Promise<WriteOutcome>) => TriesScript;
    held: CardId[];
  }>([
    {
      case: 'written on a later try',
      script: (written) => [NOT_YET, written],
      held: [],
    },
    {
      case: 'held for its unreadable ledger',
      script: (written) => [written],
      held: [I29],
    },
  ])('close_SettlesOnceEveryCloseSettles ($case)', async ({ script, held }) => {
    let settleI29: (outcome: WriteOutcome) => void = () => undefined;
    const writtenI29 = new Promise<WriteOutcome>((resolve) => {
      settleI29 = resolve;
    });
    const { resultCards } = setup({
      closes: new Map([[I29, script(writtenI29)]]),
      held,
    });
    let firstWritten: CardId | null | undefined;
    let isSettled = false;

    const closing = resultCards.close([I29, I30], INSTALL_RESULT);
    void closing.firstWritten.then((card) => {
      firstWritten = card;
    });
    const settled = closing.settled.then(() => {
      isSettled = true;
    });
    await flush();
    const before = { firstWritten, isSettled };
    settleI29({ kind: 'written', card: I29 });
    await settled;

    expect({ before, after: { firstWritten, isSettled } }).toEqual({
      before: { firstWritten: I30, isSettled: false },
      after: { firstWritten: I30, isSettled: true },
    });
  });

  // Breaks if the install card does not open on the card given, opens while the app stops, or opens with no install
  // item, a `written` outcome logs, another outcome goes unlogged, or a try before the last one logs.
  it.each<{
    case: string;
    text: string;
    stopping?: true;
    // An outcome is the install's first try; `later` settles a `not-yet` first try.
    install?: WriteOutcome | { later: WriteOutcome } | 'never';
    events: CardEvent[];
    logs: string[];
  }>([
    {
      case: 'written',
      text: INSTALL_RESULT,
      events: [install(I29)],
      logs: [],
    },
    {
      case: 'while the app stops',
      text: INSTALL_RESULT,
      stopping: true,
      events: [],
      logs: [],
    },
    {
      case: 'no install item',
      text: RESULT,
      events: [],
      logs: [],
    },
    {
      case: 'unchanged',
      text: INSTALL_RESULT,
      install: { kind: 'unchanged', card: 'managers/I31' },
      events: [install(I29)],
      logs: ['result cards: install card for managers/I29 unchanged'],
    },
    {
      case: 'refused',
      text: INSTALL_RESULT,
      install: { kind: 'refused', card: I29, reasons: ['card is closed'] },
      events: [install(I29)],
      logs: ['result cards: install card for managers/I29 refused'],
    },
    {
      case: 'failed at the sync stop',
      text: INSTALL_RESULT,
      install: { kind: 'failed', error: 'card sync stopped' },
      events: [install(I29)],
      logs: ['result cards: install card for managers/I29 failed'],
    },
    {
      case: 'written on a later try',
      text: INSTALL_RESULT,
      install: { later: { kind: 'written', card: 'managers/I31' } },
      events: [install(I29)],
      logs: [],
    },
    {
      case: 'refused on a later try',
      text: INSTALL_RESULT,
      install: {
        later: { kind: 'refused', card: I29, reasons: ['card is closed'] },
      },
      events: [install(I29)],
      logs: ['result cards: install card for managers/I29 refused'],
    },
    {
      case: 'an install event that never resolves',
      text: INSTALL_RESULT,
      install: 'never',
      events: [install(I29)],
      logs: [],
    },
  ])(
    'openInstall_OpensTheInstallCard ($case)',
    async ({
      text,
      stopping,
      install: outcome,
      events: expectedEvents,
      logs: expectedLogs,
    }) => {
      const { resultCards, events, logs } = setup({
        stopping,
        install:
          outcome === undefined
            ? undefined
            : outcome === 'never'
              ? [new Promise<WriteOutcome>(() => {})]
              : 'later' in outcome
                ? [NOT_YET, outcome.later]
                : [outcome],
      });

      resultCards.openInstall(I29, text);
      await flush();

      expect({ events, logs }).toEqual({
        events: expectedEvents,
        logs: expectedLogs,
      });
    },
  );
});

describe('createResultCards judge', () => {
  const MANAGER = 'manager-row';
  const judged = (line: string) =>
    `Status: partial — x\nChecks: none\nJudged: ${line}\nDecided alone: none`;
  const ENTRY = 'managers/I168 changed — 2.5x (metrics/x/report.md item 3)';
  const verdict = (card: CardId): CardEvent => ({
    card,
    kind: 'verdict',
    verdict: {
      kind: 'changed',
      measured: '2.5x',
      source: 'metrics/x/report.md item 3',
    },
  });

  // Breaks if `none` or a missing line writes, an entry is not sent as its card's verdict, a bad entry or a refused
  // one does not reach the manager naming the entry, or a bad entry blocks the good ones beside it.
  it.each<{
    case: string;
    text: string;
    verdicts?: [CardId, WriteOutcome][];
    events: CardEvent[];
    refused: { entry: string; reasons: string[] }[];
  }>([
    { case: 'none', text: judged('none'), events: [], refused: [] },
    { case: 'no Judged line', text: RESULT, events: [], refused: [] },
    {
      case: 'one entry written',
      text: judged(ENTRY),
      events: [verdict('managers/I168')],
      refused: [],
    },
    {
      case: 'a bad entry beside a good one',
      text: judged(`managers/I168 maybe — 2x (r.md); ${ENTRY}`),
      events: [verdict('managers/I168')],
      refused: [
        {
          entry: 'managers/I168 maybe — 2x (r.md)',
          reasons: [
            '"maybe" is not confirmed, changed, disproved (<ledger>/I<n> confirmed|changed|disproved — <measured> (<source>))',
          ],
        },
      ],
    },
    {
      case: 'an entry intake refuses',
      text: judged(ENTRY),
      verdicts: [
        [
          'managers/I168',
          {
            kind: 'refused',
            card: 'managers/I168',
            reasons: ['item is closed'],
          },
        ],
      ],
      events: [verdict('managers/I168')],
      refused: [{ entry: ENTRY, reasons: ['item is closed'] }],
    },
  ])(
    'judge_RecordsEachEntry ($case)',
    async ({ text, verdicts, events, refused }) => {
      const {
        resultCards,
        events: sentEvents,
        sent,
      } = setup({
        verdicts: new Map(
          (verdicts ?? []).map(([card, outcome]) => [card, [outcome]]),
        ),
      });

      await resultCards.judge(MANAGER, text);
      await flush();

      expect(sentEvents).toEqual(events);
      expect(sent.map(({ data }) => data)).toEqual(
        refused.map((each) => ({ kind: 'verdict-refused', ...each })),
      );
      expect(sent.every(({ to }) => to.length === 1 && to[0] === MANAGER)).toBe(
        true,
      );
    },
  );

  it('judge_WritesNothingWhileStopping', async () => {
    const { resultCards, events, sent } = setup({ stopping: true });

    await resultCards.judge(MANAGER, judged(ENTRY));

    expect(events).toEqual([]);
    expect(sent).toEqual([]);
  });
});

describe('installNeededOf', () => {
  // Breaks if a non-first install item loses, `Install` is matched case-sensitively, `installer` counts as `install`,
  // or a line other than `You need to:` is read.
  it.each<{ text: string; expected: string | null }>([
    {
      text: 'You need to: install Auri 1.79.0',
      expected: 'install Auri 1.79.0',
    },
    {
      text: 'You need to: review the copy; Install the app from main ',
      expected: 'Install the app from main',
    },
    { text: 'You need to: install x; install y', expected: 'install x' },
    { text: 'You need to: nothing', expected: null },
    { text: 'You need to: run the installer', expected: null },
    { text: 'You need to: installer check', expected: null },
    { text: 'Install needed: x', expected: null },
    { text: 'Status: done\nYou need to: install x', expected: 'install x' },
  ])('installNeededOf_ReadsTheYouNeedToLine: $text', ({ text, expected }) => {
    expect(installNeededOf(text)).toBe(expected);
  });
});

describe('closesCards', () => {
  // Breaks if a status other than `done` closes, `done.`, `done—` or a bold `done` does not, a `You need to:` other
  // than `nothing` or installs closes, a trailing `;` fails the installs, one non-install item among installs is
  // missed, or an absent label or empty value closes.
  it.each<{ given: string; text: string; expected: boolean }>([
    {
      given: 'done, owing nothing',
      text: 'Status: done — x\nYou need to: nothing',
      expected: true,
    },
    {
      given: 'done alone, owing nothing.',
      text: 'Status: done\nYou need to: nothing.',
      expected: true,
    },
    {
      given: 'done.',
      text: 'Status: done.\nYou need to: nothing',
      expected: true,
    },
    {
      given: 'done with a dash and no space',
      text: 'Status: done—pushed\nYou need to: nothing',
      expected: true,
    },
    {
      given: 'a bold done',
      text: 'Status: **done** — x\nYou need to: nothing',
      expected: true,
    },
    {
      given: 'done, owing one install',
      text: 'Status: done — x\nYou need to: install Auri 1.94.0',
      expected: true,
    },
    {
      given: 'done, owing an install with a trailing ;',
      text: 'Status: done — x\nYou need to: install A;',
      expected: true,
    },
    {
      given: 'done, owing only a ;',
      text: 'Status: done — x\nYou need to: ;',
      expected: false,
    },
    {
      given: 'done, owing two installs',
      text: 'Status: done — x\nYou need to: install A; install B',
      expected: true,
    },
    {
      given: 'done, owing an install and a /clear',
      text: 'Status: done — x\nYou need to: install A; /clear the worker',
      expected: false,
    },
    {
      given: 'done, owing a push approval',
      text: 'Status: done — x\nYou need to: approve the push',
      expected: false,
    },
    {
      given: 'partial',
      text: 'Status: partial — x\nYou need to: nothing',
      expected: false,
    },
    {
      given: 'blocked',
      text: 'Status: blocked — x\nYou need to: nothing',
      expected: false,
    },
    { given: 'no Status: line', text: 'You need to: nothing', expected: false },
    {
      given: 'no You need to: line',
      text: 'Status: done — x',
      expected: false,
    },
    {
      given: 'an empty You need to:',
      text: 'Status: done — x\nYou need to:',
      expected: false,
    },
  ])('closesCards_ReadsStatusAndYouNeedTo ($given)', ({ text, expected }) => {
    expect(closesCards(text)).toBe(expected);
  });

  // Breaks if a sha a wrapped or listed line holds is not asked about, a word, date or number reads as a sha, a sha of
  // another line does, or a line saying commits wait reads as pushed.
  it.each<{
    given: string;
    text: string;
    named: string[];
    waiting: string | null;
  }>([
    {
      given: 'one line naming two shas',
      text: 'Commits: app fix: 1a2b3c4, 5d6e7f8a9 pushed\nChecks: 9f9f9f9',
      named: ['1a2b3c4', '5d6e7f8a9'],
      waiting: null,
    },
    {
      given: 'shas listed under the label',
      text: '  Commits:\n- **1a2b3c4** Fix\n- 5d6e7f8 Test\nPaths: src/9f9f9f9.ts',
      named: ['1a2b3c4', '5d6e7f8'],
      waiting: null,
    },
    {
      given: 'words that are not shas',
      text: 'Commits: defaced 1a2b3c 1A2B3C4 x1a2b3c4 pushed',
      named: [],
      waiting: null,
    },
    {
      given: 'a wrapped line saying commits wait',
      text: 'Commits: app fix: 1,\n  Waiting on the push\nChecks: none',
      named: [],
      waiting: 'app fix: 1, Waiting on the push',
    },
    {
      given: 'waiting on said of another line',
      text: 'Commits: none\nYou need to: nothing\nChecks: waiting on CI',
      named: [],
      waiting: null,
    },
    {
      given: 'no Commits: line',
      text: 'Status: done 1a2b3c4',
      named: [],
      waiting: null,
    },
  ])('commitsClaimOf_ReadsTheCommitsLine ($given)', (row) => {
    expect(commitsClaimOf(row.text)).toEqual({
      named: row.named,
      waiting: row.waiting,
    });
  });

  // Breaks if a reason names no commit, its old sha after a rewrite, the wrong cause, or a branch or subject it does
  // not have.
  it.each<{
    commit: Omit<Parameters<typeof unpushedReasonOf>[0], 'sha' | 'repo'>;
    line: string;
  }>([
    {
      commit: {
        latestSha: '1a2b3c4d5e6f',
        subject: 'Fix',
        branch: 'login-fix',
        state: 'unpushed',
      },
      line: 'commit 1a2b3c4d5 "Fix" on login-fix is on no remote',
    },
    {
      commit: {
        latestSha: '1a2b3c4',
        subject: null,
        branch: null,
        state: 'unpushed',
      },
      line: 'commit 1a2b3c4 is on no remote',
    },
    {
      commit: {
        latestSha: '1a2b3c4',
        subject: 'Fix',
        branch: null,
        state: 'lost',
      },
      line: 'commit 1a2b3c4 "Fix" is on no branch, and no copy of it was found',
    },
    {
      commit: {
        latestSha: '1a2b3c4',
        subject: 'Fix',
        branch: 'login-fix',
        state: 'lost',
      },
      line: 'commit 1a2b3c4 "Fix", made on login-fix, is on no branch, and no copy of it was found',
    },
    {
      commit: {
        latestSha: '1a2b3c4',
        subject: null,
        branch: null,
        state: 'unknown',
      },
      line: 'commit 1a2b3c4 is in no clone the worker used',
    },
  ])('unpushedReasonOf_SaysWhy ($line)', ({ commit, line }) => {
    expect(
      unpushedReasonOf({ sha: '9f8e7d6c5b4a', repo: null, ...commit }),
    ).toBe(line);
  });
});
