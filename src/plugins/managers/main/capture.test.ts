import { describe, expect, it } from 'vitest';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import type { CardId } from '../contract';
import {
  type CaptureDeps,
  createCapture,
  formNotesManager,
  formNotesText,
} from './capture';

const ROW = 'row-m';
const OTHER_ROW = 'row-n';
const NOW = Date.parse('2026-12-14T10:00:00.000Z');
const SOURCE = 'chat:host-1@2026-12-14T10:00:00.000Z';
const CARD = 'managers/I7';
const FORM_NOTES = {
  roundId: 'r-1',
  heading: 'Ship plan',
  notes: [
    { label: 'Form note', text: 'Go ahead.' },
    { label: 'Question 2 "Name"', text: 'Use B:\nit reads better.' },
  ],
};
const FORM_NOTES_TEXT =
  'Notes on the form "Ship plan" (round r-1):\n' +
  'Form note: Go ahead.\n' +
  'Question 2 "Name": Use B:\nit reads better.';

const flush = () => new Promise<void>((settle) => setImmediate(settle));

function captureFor(overrides: Partial<CaptureDeps> = {}): {
  deps: CaptureDeps;
  logs: string[];
} {
  const logs: string[] = [];
  const deps: CaptureDeps = {
    isManager: (rowId) => rowId === ROW || rowId === OTHER_ROW,
    ledgerOf: () => 'managers',
    hostSessionId: () => 'host-1',
    board: { capture: () => Promise.resolve(CARD) },
    now: () => NOW,
    log: (line) => logs.push(line),
    ...overrides,
  };
  return { deps, logs };
}

describe('createCapture', () => {
  // Breaks if a slash command, a blank send, a non-manager or a pending domain
  // makes a card, if the text is not trimmed or tagged with its images, or if
  // the source loses its host session or time.
  it.each<{
    given: string;
    text: string;
    images: number;
    isManager: boolean;
    ledger: string | null;
    host: string | null;
    call: [string, string, string] | null;
    resolves: CardId | null;
    log: string | null;
  }>([
    {
      given: "a manager's typed text",
      text: '  fix the dock ',
      images: 0,
      isManager: true,
      ledger: 'managers',
      host: 'host-1',
      call: ['managers', 'fix the dock', SOURCE],
      resolves: CARD,
      log: null,
    },
    {
      given: 'text with two images',
      text: 'see these',
      images: 2,
      isManager: true,
      ledger: 'managers',
      host: 'host-1',
      call: ['managers', 'see these [2 images]', SOURCE],
      resolves: CARD,
      log: null,
    },
    {
      given: 'one image only',
      text: '',
      images: 1,
      isManager: true,
      ledger: 'managers',
      host: 'host-1',
      call: ['managers', '[1 image]', SOURCE],
      resolves: CARD,
      log: null,
    },
    {
      given: 'two images only',
      text: '',
      images: 2,
      isManager: true,
      ledger: 'managers',
      host: 'host-1',
      call: ['managers', '[2 images]', SOURCE],
      resolves: CARD,
      log: null,
    },
    {
      given: 'a slash command',
      text: '/compact',
      images: 0,
      isManager: true,
      ledger: 'managers',
      host: 'host-1',
      call: null,
      resolves: null,
      log: null,
    },
    {
      given: 'a slash command after spaces',
      text: '  /compact',
      images: 0,
      isManager: true,
      ledger: 'managers',
      host: 'host-1',
      call: null,
      resolves: null,
      log: null,
    },
    {
      given: 'a path, not a command',
      text: '/Users/x/a.ts broke',
      images: 0,
      isManager: true,
      ledger: 'managers',
      host: 'host-1',
      call: ['managers', '/Users/x/a.ts broke', SOURCE],
      resolves: CARD,
      log: null,
    },
    {
      given: 'blank',
      text: '   ',
      images: 0,
      isManager: true,
      ledger: 'managers',
      host: 'host-1',
      call: null,
      resolves: null,
      log: null,
    },
    {
      given: 'no manager',
      text: 'fix it',
      images: 0,
      isManager: false,
      ledger: 'managers',
      host: 'host-1',
      call: null,
      resolves: null,
      log: null,
    },
    {
      given: 'domain pending',
      text: 'fix it',
      images: 0,
      isManager: true,
      ledger: null,
      host: 'host-1',
      call: null,
      resolves: null,
      log: 'capture: row-m has no domain ledger; message not captured',
    },
    {
      given: 'no host session id',
      text: 'fix it',
      images: 0,
      isManager: true,
      ledger: 'managers',
      host: null,
      call: ['managers', 'fix it', 'chat:row-m@2026-12-14T10:00:00.000Z'],
      resolves: CARD,
      log: null,
    },
  ])(
    'typed_CapturesOnlyTheUsersMessagesToARealManager: $given',
    async (row) => {
      const calls: [string, string, string][] = [];
      const { deps, logs } = captureFor({
        isManager: (rowId) => row.isManager && rowId === ROW,
        ledgerOf: () => row.ledger,
        hostSessionId: () => row.host,
        board: {
          capture: (ledger, text, source) => {
            calls.push([ledger, text, source]);
            return Promise.resolve(CARD);
          },
        },
      });

      const resolved = await createCapture(deps).typed(
        ROW,
        row.text,
        row.images,
      );

      expect(resolved).toBe(row.resolves);
      expect(calls).toEqual(row.call === null ? [] : [row.call]);
      expect(logs).toEqual(row.log === null ? [] : [row.log]);
    },
  );

  it('typed_ACaptureThatFailsIsLoggedAndResolvesNull', async () => {
    const { deps, logs } = captureFor({
      board: {
        capture: () => Promise.reject(new Error('intake capture exited 1')),
      },
    });

    const resolved = await createCapture(deps).typed(ROW, 'fix it', 0);

    expect(resolved).toBeNull();
    expect(logs).toEqual([
      expect.stringContaining('capture: row-m message not captured:'),
    ]);
  });

  // Breaks if `settled` resolves before the row's capture settles, rejects
  // with it, or waits on another row's capture.
  it.each<{
    given: string;
    typedRow: string | null;
    outcome: 'resolve' | 'reject';
    settledBefore: boolean;
  }>([
    {
      given: 'no capture in flight',
      typedRow: null,
      outcome: 'resolve',
      settledBefore: true,
    },
    {
      given: 'a capture in flight',
      typedRow: ROW,
      outcome: 'resolve',
      settledBefore: false,
    },
    {
      given: 'a capture that rejects',
      typedRow: ROW,
      outcome: 'reject',
      settledBefore: false,
    },
    {
      given: "another row's capture in flight",
      typedRow: OTHER_ROW,
      outcome: 'resolve',
      settledBefore: true,
    },
  ])(
    'settled_WaitsForTheRowsCaptures: $given',
    async ({ typedRow, outcome, settledBefore }) => {
      const write = deferred<CardId>();
      const { deps } = captureFor({ board: { capture: () => write.promise } });
      const capture = createCapture(deps);
      if (typedRow !== null) {
        void capture.typed(typedRow, 'fix it', 0);
      }
      let settled = false;
      const settling = capture.settled(ROW).then(() => {
        settled = true;
      });

      await flush();
      const settledWhileInFlight = settled;
      if (outcome === 'resolve') {
        write.resolve(CARD);
      } else {
        write.reject(new Error('intake capture exited 1'));
      }
      await settling;

      expect(settledWhileInFlight).toBe(settledBefore);
      expect(settled).toBe(true);
    },
  );

  // Breaks if the card's text loses its head line, a note or their order, the
  // source loses its round or time, a demo manager or a pending domain gets a
  // card, or the capture is left out of `settled`.
  it.each<{
    given: string;
    isManager: boolean;
    ledger: string | null;
    call: [string, string, string] | null;
    log: string | null;
  }>([
    {
      given: "a real manager's form",
      isManager: true,
      ledger: 'managers',
      call: ['managers', FORM_NOTES_TEXT, 'form:r-1@2026-12-14T10:00:00.000Z'],
      log: null,
    },
    {
      given: 'a demo manager',
      isManager: false,
      ledger: 'managers',
      call: null,
      log: null,
    },
    {
      given: 'domain pending',
      isManager: true,
      ledger: null,
      call: null,
      log: 'capture: row-m has no domain ledger; form notes not captured',
    },
  ])(
    'formNotes_CapturesTheNotesAndJoinsTheSettleWait: $given',
    async (row) => {
      const write = deferred<CardId>();
      const calls: [string, string, string][] = [];
      const { deps, logs } = captureFor({
        isManager: (rowId) => row.isManager && rowId === ROW,
        ledgerOf: () => row.ledger,
        board: {
          capture: (ledger, text, source) => {
            calls.push([ledger, text, source]);
            return write.promise;
          },
        },
      });
      const capture = createCapture(deps);

      capture.formNotes(ROW, formNotesText(FORM_NOTES), 'r-1');
      let settled = false;
      const settling = capture.settled(ROW).then(() => {
        settled = true;
      });
      await flush();
      const settledWhileInFlight = settled;
      write.resolve(CARD);
      await settling;

      expect(calls).toEqual(row.call === null ? [] : [row.call]);
      expect(logs).toEqual(row.log === null ? [] : [row.log]);
      expect(settledWhileInFlight).toBe(row.call === null);
    },
  );

  // Breaks if the owner's manager wins over the presenting manager, the owner
  // is passed over when the presenter is no manager, or a form with no
  // manager on either side picks a row.
  it.each<{ given: string; managers: string[]; picked: string | null }>([
    { given: 'both managers', managers: [ROW, OTHER_ROW], picked: ROW },
    { given: 'only the presenter', managers: [ROW], picked: ROW },
    { given: 'only the owner', managers: [OTHER_ROW], picked: OTHER_ROW },
    { given: 'neither', managers: [], picked: null },
  ])(
    'formNotesManager_PicksThePresenterThenTheOwner: $given',
    ({ managers, picked }) => {
      expect(
        formNotesManager({ presenterRowId: ROW, ownerRowId: OTHER_ROW }, (rowId) =>
          managers.includes(rowId),
        ),
      ).toBe(picked);
    },
  );
});
