import type { Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';
import type {
  SelfTestGroup,
  SelfTestScript,
  SelfTestStep,
} from '../../../contracts/plugin';
import { errorText } from '../../../shared/error-text';
import { escapeRegExp } from '../../../shared/escape-reg-exp';
import {
  LABELS_FIXTURE_REFUSAL,
  LABELS_FIXTURE_REFUSE,
  writeLabelsFixture,
} from './selftest-fixture';

export interface LabelsSelfTestDeps {
  files: Files;
  paths: Paths;
  // `services.homeDir`, the self-test's temp home.
  homeDir: string;
  // Settles once the fixture main wrote at start is on disk, so a run's
  // rewrite never races it.
  started: Promise<unknown>;
  // Reads the fixture again from its first state.
  reload(): void;
}

const line = (text: string) => `[labels] ${text}`;

// A line the step's keys cause beside its `expect`, in either order.
const also = (text: string) => new RegExp(`^${escapeRegExp(line(text))}$`);

// The fixture's to-label rows, home all: ex-101, ex-103 (stale) and ex-105.
// A key whose line is a cursor log must move the cursor, so a step re-selects
// the criterion (j then k) where a write's re-read leaves the cursor on one of
// two rows: the criterion's first read puts it on a known row.
function labelsGroups(): SelfTestGroup[] {
  const open: SelfTestStep[] = [
    { keys: [' ', 'k', 'l'], expect: line('shown') },
    { keys: ['R'], expect: line('loaded 2 criteria') },
    {
      keys: ['G'],
      expect: line('criterion asks-before-guessing'),
      why: 'The first slot value put the cursor on settles-or-asks, the nearer criterion.',
    },
    {
      keys: ['g', 'g'],
      expect: line('read row'),
      alsoExpect: [also('queue ex-101')],
      why: 'The Read row is the first row, and the queue cursor starts on the first example not read yet.',
    },
    {
      keys: ['j'],
      expect: line('criterion settles-or-asks'),
      alsoExpect: [also('example ex-101')],
      checksFit: true,
      screenshot: 'criteria',
      why: 'The still shows the Read row above the criteria. The first read puts the example cursor on the first row to label.',
    },
  ];
  const examples: SelfTestStep[] = [
    { keys: ['Enter'], expect: line('examples focused') },
    { keys: ['G'], expect: line('example ex-105') },
    { keys: ['g', 'g'], expect: line('example ex-101') },
    { keys: ['j'], expect: line('example ex-103') },
    {
      keys: ['f'],
      expect: line('home private'),
      why: 'ex-103 is public, so the cursor moves to ex-101.',
    },
    { keys: ['f'], expect: line('home public') },
    { keys: ['f'], expect: line('home all') },
    { keys: ['t'], expect: line('state labelled') },
    { keys: ['t'], expect: line('state stale') },
    { keys: ['t'], expect: line('state dropped') },
    { keys: ['t'], expect: line('state all') },
    {
      keys: ['t'],
      expect: line('state toLabel'),
      why: 'The cursor row is gone at index 3, so the cursor ends on the last row, ex-105.',
    },
    { keys: ['g', 'g'], expect: line('example ex-101') },
    {
      keys: ['/', '1', '0', '5'],
      expect: line('example ex-105'),
      why: 'The filter applies as it is typed.',
    },
    { keys: ['Enter'], expect: line('filter 105') },
    {
      keys: ['/', 'Escape'],
      expect: line('filter cleared'),
      why: 'Esc clears the filter, and the cursor stays on ex-105.',
    },
  ];
  const judge: SelfTestStep[] = [
    { keys: ['g', 'g'], expect: line('example ex-101') },
    {
      keys: ['Enter'],
      expect: line('judge focused'),
      screenshot: 'judge',
      why: "The screenshot shows the grading block over the criterion's Yes and No panels and the conversation in Chat's look, its moments edged.",
    },
    { keys: ['z', 'a'], expect: line('judge text shown') },
    { keys: ['z', 'a'], expect: line('judge text hidden') },
  ];
  const grading: SelfTestStep[] = [
    { keys: ['<C-l>'], expect: line('moment 1 of 3') },
    { keys: ['<C-l>'], expect: line('moment 2 of 3') },
    { keys: ['<C-h>'], expect: line('moment 1 of 3') },
  ];
  const answer: SelfTestStep[] = [
    { keys: ['i', ...'sample note', 'Enter'], expect: line('note set ex-101') },
    {
      keys: ['y'],
      expect: line('answered ex-101 yes'),
      alsoExpect: [also('example ex-103')],
    },
    {
      keys: ['n'],
      expect: line('answered ex-103 no'),
      alsoExpect: [also('example ex-105')],
      why: 'ex-105 is next whether or not the re-read after y has landed.',
    },
    {
      keys: ['a'],
      expect: line('answered ex-105 na'),
      why: 'No cursor line: whether ex-103 still counts as to label depends on whether the re-read after n has landed.',
    },
  ];
  const undo: SelfTestStep[] = [
    {
      keys: ['u'],
      expect: line('undid ex-105'),
      why: "The undo's own read puts the cursor on ex-105.",
    },
    {
      keys: ['u'],
      expect: line('undid ex-103'),
      why: 'ex-103 is stale again, so to label shows it and the cursor is on it.',
    },
  ];
  const bad: SelfTestStep[] = [
    { keys: ['b'], expect: line('bad box open') },
    { keys: ['2'], expect: line('bad reason no-moment') },
    {
      keys: ['Enter'],
      expect: line('answered ex-103 bad no-moment'),
      alsoExpect: [also('example ex-105')],
      why: "The undo's read landed, so the next to label after ex-103 is ex-105.",
    },
    {
      keys: ['u'],
      expect: line('undid ex-103'),
      alsoExpect: [also('example ex-103')],
      why: 'The undo puts the stale ex-103 back under the cursor.',
    },
  ];
  const drop: SelfTestStep[] = [
    { keys: ['<A-h>'], expect: line('examples focused') },
    { keys: ['x'], expect: line('drop box open') },
    { keys: ['Enter'], expect: line('drop needs a reason') },
    { keys: [...'off topic', 'Enter'], expect: line('dropped ex-103') },
    { keys: ['t', 't', 't'], expect: line('state dropped') },
    { keys: ['<A-h>'], expect: line('criteria focused') },
    { keys: ['j'], expect: line('criterion asks-before-guessing') },
    {
      keys: ['k'],
      expect: line('criterion settles-or-asks'),
      alsoExpect: [also('example ex-103')],
      why: 'A fresh read with no dropped row to label puts the cursor on the first row shown.',
    },
    { keys: ['<A-l>'], expect: line('examples focused') },
    { keys: ['x'], expect: line('undropped ex-103') },
    { keys: ['t', 't'], expect: line('state toLabel') },
  ];
  const skip: SelfTestStep[] = [
    { keys: ['<A-h>'], expect: line('criteria focused') },
    { keys: ['j'], expect: line('criterion asks-before-guessing') },
    {
      keys: ['k'],
      expect: line('criterion settles-or-asks'),
      alsoExpect: [also('example ex-103')],
      why: 'ex-101 is labelled, so to label starts at the stale ex-103.',
    },
    { keys: ['<A-l>'], expect: line('examples focused') },
    {
      keys: ['s'],
      expect: line('skipped ex-103'),
      alsoExpect: [also('example ex-105')],
    },
  ];
  const acrossCriteria: SelfTestStep[] = [
    { keys: ['<A-h>'], expect: line('criteria focused') },
    {
      keys: ['j'],
      expect: line('criterion asks-before-guessing'),
      alsoExpect: [also('example ex-201')],
    },
    { keys: ['<A-l>'], expect: line('examples focused') },
    {
      keys: ['y'],
      expect: line('answered ex-201 yes'),
      alsoExpect: [also('example ex-202')],
    },
    { keys: ['<A-h>'], expect: line('criteria focused') },
    { keys: ['k'], expect: line('criterion settles-or-asks') },
    {
      keys: ['u'],
      expect: line('criterion asks-before-guessing'),
      alsoExpect: [also('undid ex-201')],
    },
  ];
  const keep: SelfTestStep[] = [
    { keys: ['<A-l>'], expect: line('examples focused') },
    {
      keys: ['t', 't', 't', 't'],
      expect: line('state all'),
      alsoExpect: [also('example ex-201')],
      why: 'Labelled moves the cursor to ex-204, stale to ex-203, dropped to none, and all to the first to label, ex-201.',
    },
    {
      keys: ['K'],
      expect: line('keep ignored: ex-201 waits for no re-confirm'),
    },
    {
      keys: ['j', 'j'],
      expect: line('example ex-203'),
      alsoExpect: [also('example ex-202')],
    },
    {
      keys: ['K'],
      expect: line('kept ex-203'),
      alsoExpect: [also('example ex-201')],
      why: 'The next to label after ex-203 wraps to ex-201.',
    },
    {
      keys: ['u'],
      expect: line('undid ex-203'),
      alsoExpect: [also('example ex-203')],
    },
    {
      keys: ['t'],
      expect: line('state toLabel'),
      why: 'ex-203 waits again and stays under the cursor.',
    },
  ];
  const refused: SelfTestStep[] = [
    {
      writeFile: { path: LABELS_FIXTURE_REFUSE, text: '' },
      keys: [],
      expect: line(`refused: ${LABELS_FIXTURE_REFUSAL}`),
      screenshot: 'refused',
      why: "The watch sees the flag under the suite folder and main's read refuses.",
    },
    {
      remove: LABELS_FIXTURE_REFUSE,
      keys: ['R'],
      expect: line('loaded 2 criteria'),
    },
  ];
  const read: SelfTestStep[] = [
    { keys: ['<A-h>'], expect: line('criteria focused') },
    {
      keys: ['g', 'g'],
      expect: line('read row'),
      alsoExpect: [also('queue ex-101')],
    },
    { keys: ['<A-l>'], expect: line('queue focused') },
    {
      keys: ['f'],
      expect: line('read ex-101 fine'),
      alsoExpect: [also('queue ex-103')],
      why: 'The cursor passes ex-102, which is read.',
    },
    {
      keys: ['s'],
      expect: line('skipped ex-103'),
      alsoExpect: [also('queue ex-105')],
    },
    {
      keys: ['u'],
      expect: line('undid read ex-101'),
      alsoExpect: [also('queue ex-101')],
    },
    {
      keys: ['Enter'],
      expect: line('read focused'),
      screenshot: 'read',
      checksFit: true,
      why: "The screenshot shows the queue header's counts over the queue, and the read view of ex-101 with no grading block and Your read under it.",
    },
    { keys: ['<A-h>', '<A-h>'], expect: line('criteria focused') },
    {
      keys: ['j'],
      expect: line('criterion settles-or-asks'),
      alsoExpect: [also('example ex-103')],
      why: 'Leaving the Read row reads the criterion fresh, and ex-101 is labelled, so the first to label is the stale ex-103.',
    },
  ];
  const end: SelfTestStep[] = [
    {
      keys: ['<A-l>'],
      expect: line('examples focused'),
      why: 'The read group left the focus on the criteria.',
    },
    { keys: ['<A-h>'], expect: line('criteria focused') },
  ];
  return [
    {
      name: 'open',
      why: 'Space k l shows Labels, the nearer criterion first, under the Read row.',
      steps: open,
    },
    {
      name: 'examples',
      why: 'The example list follows the home, state and text filters.',
      steps: examples,
    },
    {
      name: 'judge',
      why: 'The judge view shows the grading block, the conversation and the answer rows, and za opens what the judge reads.',
      steps: judge,
    },
    {
      name: 'grading',
      why: 'Ctrl+l and Ctrl+h step the moment cursor through the moments to look at.',
      steps: grading,
    },
    {
      name: 'answer',
      why: 'y, n and a write and move to the next example to label; a note rides on the next answer.',
      steps: answer,
    },
    {
      name: 'undo',
      why: 'u restores the answer before the last one and puts the cursor back on its example.',
      steps: undo,
    },
    {
      name: 'bad',
      why: 'b opens the reason pick, a number picks the reason, Enter sends the bad answer, and u undoes it.',
      steps: bad,
    },
    {
      name: 'drop',
      why: 'x needs a reason to drop, and undrops a dropped example at once.',
      steps: drop,
    },
    { name: 'skip', why: 's moves on and writes nothing.', steps: skip },
    {
      name: 'across criteria',
      why: 'u returns to the criterion of the answer it undoes.',
      steps: acrossCriteria,
    },
    {
      name: 'keep',
      why: 'K keeps only an answer waiting to be re-confirmed, and u undoes the keep.',
      steps: keep,
    },
    {
      name: 'refused',
      why: 'A doc-trial refusal shows its line, and R reads again once it is gone.',
      steps: refused,
    },
    {
      name: 'read',
      why: 'The Read row puts the queue and the read view in place: f writes a read and moves to the next unread, s skips, u undoes the read.',
      steps: read,
    },
    {
      name: 'end',
      why: 'The run leaves the state filter on to label and the home filter on all for the next run.',
      steps: end,
    },
  ];
}

// Each run writes the fixture again in its first state, once the one before it
// is written, and reads it again. The result lists what was wrong with the
// fixture, empty when nothing was.
export function labelsSelfTestScript(deps: LabelsSelfTestDeps): SelfTestScript {
  let written: Promise<unknown> = deps.started;
  return {
    pageBinds: [],
    settings: {},
    // An example row's task excerpt clips, and what the judge reads scrolls,
    // in its own box.
    scrollsItself: ['.labels-example-task', '.labels-judge-text'],
    open() {
      const fixture = written
        .catch(() => undefined)
        .then(() => writeLabelsFixture(deps, deps.homeDir));
      written = fixture;
      const result = fixture.then(
        () => {
          deps.reload();
          return [];
        },
        (error: unknown) => [`fixture not ready: ${errorText(error)}`],
      );
      return { shownLine: line('loaded 2 criteria'), result };
    },
    groups: labelsGroups(),
    problems: (result) => result as string[],
  };
}
