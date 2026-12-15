import { HOST_DEADLINE_FIELD } from '../../../contracts/agent-forms';
import type { PageBind } from '../../../contracts/keymap';
import type { OsName } from '../../../contracts/platform';
import type { SelfTestScript, SelfTestStep } from '../../../contracts/plugin';
import type { UserConfig } from '../../../contracts/user-config';
import { emptyUserFiles } from '../../../shared/empty-user-files';
import {
  type SessionsMainExports,
  stepToSessionRow,
  type ToolResult,
} from '../../sessions/contract';
import type { AnswersPayload } from '../contract';
import { formsCommand, formsScope } from '../ids';
import { askFixtureRound } from './fixtures';

// Exists only for the self-test, which adds it to the keymap main serves; it
// is never in the user's keymap. No step completes it: `q a x` then `b` breaks
// it, so `a` runs forms.editNotes and `x b` are typed into the Notes box.
const PAGE_BINDS: PageBind[] = [
  {
    keys: ['q', 'a', 'x', 'y'],
    scope: formsScope('forms'),
    command: formsCommand('nextItem'),
  },
];

// A which-key panel left open closes after this long, so steps can wait it
// out; long enough that the fit check under an open panel ends first.
const SETTINGS = { keys: { whichKeyTimeoutMs: 1000 } };

// The user keymap and settings files, under the self-test's temp home.
const USER_KEYMAP_FILE = '.config/wigley-ai-gui/keymap.json';
const USER_SETTINGS_FILE = '.config/wigley-ai-gui/settings.json';
// Forms' layouts folder, relative to the home.
export const FORMS_LAYOUTS_FOLDER = '.config/wigley-ai-gui/layouts/forms';

// A user keymap binding `Q`, which nothing else binds, to `command` everywhere.
function userKeymap(command: string): string {
  return JSON.stringify({
    binds: [{ keys: 'Q', scope: 'any', command }],
  });
}

// A user keymap binding `Q` to a known command with an arg it refuses, which
// refuses the whole file.
const BAD_ARG_KEYMAP = JSON.stringify({
  binds: [{ keys: 'Q', scope: 'any', command: 'forms.choose', arg: 'one' }],
});

// A user keymap moving the text box's not-applicable toggle in the form from
// <Leader>ax to <Leader>q, which nothing else binds.
const MOVED_NOT_APPLICABLE_KEYMAP = JSON.stringify({
  binds: [
    {
      keys: '<Leader>q',
      scope: 'forms.forms',
      command: 'forms.toggleNotApplicable',
      where: 'box',
    },
  ],
  unbind: [{ keys: '<Leader>ax', scope: 'forms.forms', where: 'box' }],
});

// A user keymap making `,` the leader, on the page and in a text box.
const COMMA_LEADER_KEYMAP = JSON.stringify({ leader: ',' });

// A user keymap binding the punctuation chord `<C-/>` to the key help.
const PUNCTUATION_CHORD_KEYMAP = JSON.stringify({
  binds: [{ keys: '<C-/>', scope: 'any', command: 'keys.toggleHelp' }],
});

// An unbroken run of letters wider than any pane.
const LONG_WORD = 'unbroken'.repeat(14);

// Two absolute paths a box draws as file chips on `os`, and the first with each
// letter's case toggled, as vim's `~` leaves it.
function chipPaths(os: OsName) {
  return os === 'windows'
    ? {
        one: 'C:\\chips\\one.md',
        two: 'C:\\chips\\two.md',
        oneToggled: 'c:\\CHIPS\\ONE.MD',
      }
    : {
        one: '/tmp/chips/one.md',
        two: '/tmp/chips/two.md',
        oneToggled: '/TMP/CHIPS/ONE.MD',
      };
}

type ChipPaths = ReturnType<typeof chipPaths>;

// A layout whose question card builds through the kit and throws on every
// update, whose finding card mounts its notes box and then throws, so the
// default card can mount that box only once the host has destroyed it, and
// whose notice card mounts a notes box, which a notice lacks.
const SELFTEST_LAYOUT = {
  path: 'selftest/layout.js',
  text: `export default {
  cards: {
    question(parent, input, kit) {
      const article = kit.el(parent, 'article', 'item question');
      kit.itemHead(article, 'Question');
      kit.section(article, 'Question', input.summary);
      kit.section(article, 'Context', input.context);
      kit.answerControls(kit.choiceList(article, 'recommended'));
      return {
        element: article,
        update() {
          throw new Error('selftest update throw');
        },
      };
    },
    finding(parent, input, kit) {
      const article = kit.el(parent, 'article', 'item finding');
      kit.textBox(article, 'notes');
      throw new Error('selftest throw');
    },
    notice(parent, input, kit) {
      const article = kit.el(parent, 'article', 'item notice');
      kit.textBox(article, 'notes');
      return { element: article };
    },
  },
};
`,
};

// A layout defining only a question card, which throws once it has drawn.
const SELFTEST_PARTIAL_LAYOUT = {
  path: 'selftest-partial/layout.js',
  text: `export default {
  cards: {
    question(parent, input, kit) {
      kit.el(parent, 'article', 'item question');
      throw new Error('selftest partial throw');
    },
  },
};
`,
};

// A layout defining only a notice card, which throws once it has drawn; the
// steps name it in the forms.layout setting.
const SELFTEST_USER_LAYOUT = {
  path: 'selftest-user/layout.js',
  text: `export default {
  cards: {
    notice(parent, input, kit) {
      kit.el(parent, 'article', 'item notice');
      throw new Error('selftest user throw');
    },
  },
};
`,
};

// The layouts forms' main writes into its layouts folder in the self-test
// only, each path relative to that folder (`FORMS_LAYOUTS_FOLDER` under the
// home), so the registry lists them beside `default`.
export const SELFTEST_LAYOUTS: readonly { path: string; text: string }[] = [
  SELFTEST_LAYOUT,
  SELFTEST_PARTIAL_LAYOUT,
  SELFTEST_USER_LAYOUT,
];

// A step's write saving `layout` again under the temp home, in forms' layouts
// folder; the `save` line makes each save change the file.
function layoutSave(
  layout: { path: string; text: string },
  save: number,
): { path: string; text: string } {
  return {
    path: `${FORMS_LAYOUTS_FOLDER}/${layout.path}`,
    text: `${layout.text}// save ${save}\n`,
  };
}

// The most presses a step to a row takes: past this script's other rows and
// the rows earlier scripts left open, once round the list.
const STEP_TO_ROW_PRESSES_MAX = 13;

// The preview steps run first, before any step raises a toast, so no toast
// covers their screenshots.
const PREVIEW_ROUND_STEPS: SelfTestStep[] = [
  {
    keys: [' ', 'z', 'l', 'o'],
    expect: '[sessions] activated Layout preview',
    checksFit: true,
    screenshot: 'preview-defect',
    why: 'A form opens on its first finding, the Defect.',
  },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    checksFit: true,
    screenshot: 'preview-decision',
  },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    checksFit: true,
    screenshot: 'preview-nit',
  },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    checksFit: true,
    screenshot: 'preview-memory-review',
    why: "The memory review card draws the recorded rule, its evidence, the proposed wording, If discarded beside the Record block's Possibly stale tag and the folded Sources, then Keep, Discard and Replace with the rationale under the recommended Replace.",
  },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    checksFit: true,
    screenshot: 'preview-question',
    why: 'The question card draws its summary as the headline, then the context, then the choices with the rationale under the recommended one, and no section label.',
  },
  { keys: ['j'], expect: '[page] j ran forms.nextLine' },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    checksFit: true,
    screenshot: 'preview-blind',
    why: "The blind probe card draws its choices with no Recommended tag and no rationale until the user's first pick.",
  },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    checksFit: true,
    screenshot: 'preview-settle-audit',
    why: "The settle-audit probe card hides the agent's pick until the user's first pick, as the blind card does.",
  },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    checksFit: true,
    screenshot: 'preview-reasons-recommended',
    why: 'The reasons_recommended format card draws the rationale under the recommended choice alone.',
  },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    checksFit: true,
    screenshot: 'preview-reasons-all',
    why: "The reasons_all format card draws each choice's reason under it, the recommended choice's own line before the rationale.",
  },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    checksFit: true,
    screenshot: 'preview-notices',
    why: 'The notices stop is last: one line per notice, badged Applied, Dispatched and Decided, each closed.',
  },
  {
    keys: ['Enter'],
    expect: '[page] Enter ran forms.acceptRecommendation',
    checksFit: true,
    screenshot: 'preview-notice',
    why: 'Enter on the notices stop opens the line under the cursor, the Applied notice, to its context and comment box.',
  },
];

const GALLERY_STEPS: SelfTestStep[] = [
  {
    keys: [' ', 'z', 'g'],
    expect: '[page] showed Gallery mode',
    alsoExpect: [
      /^\[gallery\] hscroller No overflow: overflow false back false forward false$/,
      /^\[gallery\] hscroller At start: overflow true back false forward true$/,
      /^\[gallery\] hscroller In the middle: overflow true back true forward true$/,
      /^\[gallery\] hscroller At end: overflow true back true forward false$/,
    ],
    why: 'Each HScroller sample shows the chevrons its scroll position calls for.',
    checksFit: true,
    screenshot: 'gallery-full-0',
  },
  {
    keys: ['<C-S-j>'],
    expect: '[gallery] scrolled the gallery down half a page',
    repeat: {
      until: '[gallery] scrolled the gallery down half a page to the bottom',
      max: 32,
    },
    screenshot: 'gallery-full',
  },
  { keys: ['G'], expect: '[gallery] scrolled the gallery to the end' },
  {
    keys: ['t'],
    expect: '[gallery] transparency reduced',
  },
  {
    keys: ['g', 'g'],
    expect: '[gallery] scrolled the gallery to the top',
    screenshot: 'gallery-reduced-0',
  },
  {
    keys: ['<C-S-j>'],
    expect: '[gallery] scrolled the gallery down half a page',
    repeat: {
      until: '[gallery] scrolled the gallery down half a page to the bottom',
      max: 32,
    },
    screenshot: 'gallery-reduced',
  },
  {
    keys: ['<C-S-k>'],
    expect: '[gallery] scrolled the gallery up half a page',
  },
  { keys: ['g', 'g'], expect: '[gallery] scrolled the gallery to the top' },
  { keys: ['<C-S-k>'], expect: '[gallery] the gallery did not scroll up' },
  { keys: ['<C-j>'], expect: '[gallery] scrolled the gallery down a line' },
  { keys: ['j'], expect: '[gallery] scrolled the gallery down a line' },
  { keys: ['k'], expect: '[gallery] scrolled the gallery up a line' },
  {
    keys: ['<C-k>'],
    expect: '[gallery] scrolled the gallery up a line to the top',
  },
  {
    keys: [' ', 'k', 's'],
    expect: '[page] showed Sessions mode',
    screenshot: 'sessions-reduced',
  },
  { keys: [' ', 'z', 'g'], expect: '[page] showed Gallery mode' },
  { keys: ['t'], expect: '[gallery] transparency full' },
  {
    keys: [' ', 'k', 's'],
    expect: '[page] showed Sessions mode',
    screenshot: 'sessions-full',
  },
  {
    keys: [' ', 'z', 's'],
    expect: '[gallery] shell layout swapped',
    screenshot: 'shell-layout-test',
  },
  {
    keys: [' ', 'z', 's'],
    expect: '[gallery] shell layout restored',
    screenshot: 'shell-layout-restored',
  },
  stepToSessionRow(
    '<A-S-o>',
    '[sessions] activated selftest',
    STEP_TO_ROW_PRESSES_MAX,
  ),
];

const FINDING_PICKS_STEPS: SelfTestStep[] = [
  {
    keys: [' ', 'k', 'k'],
    expect: '[page] k ran forms.prevLine',
    checksFit: true,
    why: 'Space k then k breaks Space k s, so the first k replays; the form opens on finding 1, its first stop, so neither k finds an item before it.',
  },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    why: 'j moves to finding 2, so the next k has an item to return to.',
  },
  {
    keys: ['k'],
    expect: '[page] k ran forms.prevLine',
    checksFit: true,
    screenshot: 'round',
    why: 'Fix now holds choices 1 and 2, then Follow-up and Leave it sit as bare headers drawn as choice rows, numbered 3 and 4 in their span.choice-number.',
  },
  { keys: ['2'], expect: '[forms] chose 2 on finding 1' },
  {
    keys: ['2'],
    expect: '[forms] cleared the choice on finding 1',
    why: 'The same number again clears the pick.',
  },
  {
    keys: ['4'],
    expect: '[forms] chose 4 on finding 1',
    why: '4 is the bare Leave it header.',
  },
  {
    keys: ['a'],
    expect: '[forms] focused notes on finding 1',
    why: 'a enters the notes box in INSERT, so the next step types at once.',
  },
  {
    keys: [...'agreed', 'Escape', ' ', 'a', '3'],
    expect: '[forms] chose 3 on finding 1',
    why: 'Space a 3 in NORMAL inside the box is the editor bind; 3 is the bare Follow-up header, replacing Leave it.',
  },
  {
    keys: ['Escape'],
    expect: '[forms] left the box',
    why: "Every Esc out of a box in NORMAL runs forms' editor bind there.",
  },
  { keys: ['j'], expect: '[page] j ran forms.nextLine', checksFit: true },
  {
    keys: ['2'],
    expect: '[forms] chose 2 on finding 2',
    why: 'A Nit offers no follow-up, so Leave it is 2.',
  },
  { keys: ['1'], expect: '[forms] chose 1 on finding 2' },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    checksFit: true,
    screenshot: 'finding-reason',
    why: 'Plan it holds the recommended choice 2, with its reason under the header.',
  },
  { keys: ['3'], expect: '[forms] chose 3 on finding 3' },
  {
    keys: ['Enter'],
    expect: '[forms] accepted the recommendation on finding 3',
    why: 'Accept replaces the Drop it pick with choice 2 and its action.',
  },
];

// In finding 3's notes box: w from a chip reaches the next word, which ~
// marks; visual l steps over a chip, so d takes it and its space and P puts
// both back; diw on a chip deletes it whole and P puts the whole path back;
// x on the last chip deletes it whole and p puts it back. A search for text
// inside the chips lands on the first chip's start, n steps past it and n
// again reaches the second, where i types z; visual f into the first chip
// selects it whole, so ~ toggles the case of the a before it and of the whole
// path.
function fileChipsSteps(chips: ChipPaths): SelfTestStep[] {
  return [
    { keys: ['a'], expect: '[forms] focused notes on finding 3' },
    {
      keys: [
        ...`a ${chips.one} b ${chips.two}`,
        'Escape',
        // w from the first chip lands on b.
        ...'0ww~',
        // Visual l from the first chip reaches the space after it.
        ...'0wvldP',
        // diw on the first chip cuts into it, and the delete takes it whole.
        ...'0wdiwP',
        // $ lands on the last chip.
        ...'$xp',
        // The search lands on the first chip, n steps past it, and n again
        // moves on to the second.
        ...'0/chips',
        'Enter',
        ...'nniz ',
        'Escape',
        // f lands inside the first chip, and the selection takes it whole.
        ...'0vfc~',
        'Escape',
      ],
      expect: '[forms] left the box',
      why: "The text the keys leave is checked in finding 3's notes once the form is sent.",
    },
  ];
}

const QUESTION_BOXES_STEPS: SelfTestStep[] = [
  { keys: ['j'], expect: '[page] j ran forms.nextLine', checksFit: true },
  { keys: ['2'], expect: '[forms] chose 2 on question 1' },
  { keys: ['a'], expect: '[forms] focused notes on question 1' },
  {
    keys: ['a', 'b', 'Escape', 'Escape'],
    expect: '[forms] left the box',
    why: 'The first Esc goes to NORMAL, the second leaves the box.',
  },
  { keys: ['d'], expect: '[forms] focused dontAskReason on question 1' },
  {
    keys: ['A', ...LONG_WORD, '<S-Tab>'],
    expect: '[forms] focused notes on question 1',
    checksFit: true,
    why: 'Shift+Tab, still in INSERT, moves back from the reason box to the notes box.',
  },
  { keys: ['Escape'], expect: '[forms] left the box' },
  { keys: ['a'], expect: '[forms] focused notes on question 1' },
  {
    keys: ['c', 'Escape', 'Escape'],
    expect: '[forms] left the box',
    why: 'a enters INSERT with the cursor at the end, so c follows ab.',
  },
  { keys: ['a'], expect: '[forms] focused notes on question 1' },
  { keys: ['Escape', ' '], expect: '[keys] which-key shows Space' },
  {
    keys: ['Escape'],
    expect: '[keys] which-key closed',
    why: 'Esc closes which-key without leaving the box, vim dropping its pending input.',
  },
  { keys: [' '], expect: '[keys] which-key shows Space' },
  {
    keys: [],
    expect: '[keys] which-key closed',
    why: 'With no key pressed, the which-key timeout closes it.',
  },
  {
    keys: ['Escape'],
    expect: '[forms] left the box',
    why: 'Esc leaving the box shows the box kept focus and its pending Space was dropped.',
  },
  { keys: ['a'], expect: '[forms] focused notes on question 1' },
  { keys: ['Escape', ' '], expect: '[keys] which-key shows Space' },
  {
    keys: ['<Tab>'],
    expect: '[keys] which-key closed',
    why: 'Tab moves to the reason box, which it focuses in INSERT, and that closes which-key.',
  },
  { keys: ['Escape', 'Escape'], expect: '[forms] left the box' },
  { keys: ['a'], expect: '[forms] focused notes on question 1' },
  {
    keys: ['Escape', 'd', '<Tab>'],
    expect: '[forms] focused dontAskReason on question 1',
    why: 'Tab moves from the notes box to the reason box.',
  },
  {
    keys: ['<S-Tab>'],
    expect: '[forms] focused notes on question 1',
    why: 'Shift+Tab moves back to the notes box.',
  },
  {
    keys: ['w', 'Escape'],
    expect: '[forms] left the box',
    why: 'w deletes nothing, since leaving the box dropped the pending d.',
  },
  {
    keys: ['<C-S-j>'],
    expect: '[forms] scrolled the form down half a page',
    repeat: {
      until: '[forms] scrolled the form down half a page to the bottom',
      max: 8,
    },
    why: "Ctrl+Shift+j scrolls the form's main column down until it reaches the bottom, since question 1's card overflows the column.",
  },
  { keys: ['a'], expect: '[forms] focused notes on question 1' },
  {
    keys: ['<C-S-k>'],
    expect: '[forms] scrolled the form up half a page',
    repeat: {
      until: '[forms] scrolled the form up half a page to the top',
      max: 8,
    },
    why: "Ctrl+Shift+k scrolls the form up to the top from inside a box, in INSERT; focusing the notes box from the bottom leaves the column off the top, since the box sits far below the card's top.",
  },
  {
    keys: ['<C-S-j>'],
    expect: '[forms] scrolled the form down half a page',
    repeat: {
      until: '[forms] scrolled the form down half a page to the bottom',
      max: 8,
    },
    why: 'Ctrl+Shift+j scrolls the form down to the bottom from inside the box, the column starting at the top.',
  },
  {
    keys: ['<C-k>'],
    expect: '[forms] scrolled the form up a line',
    why: 'Ctrl+k scrolls the form up a line from inside the box, off the bottom.',
  },
  {
    keys: ['<C-j>'],
    expect: '[forms] scrolled the form down a line to the bottom',
    why: 'Ctrl+j scrolls the form back down a line from inside the box, onto the bottom.',
  },
  {
    keys: ['Escape', 'Escape'],
    expect: '[forms] left the box',
    why: 'Esc leaving the box shows the box kept focus through the scrolls.',
  },
  {
    keys: ['<C-S-k>'],
    expect: '[forms] scrolled the form up half a page',
    repeat: {
      until: '[forms] scrolled the form up half a page to the top',
      max: 8,
    },
    why: "Ctrl+Shift+k scrolls the form's main column up until it reaches the top.",
  },
  {
    keys: ['<C-j>'],
    expect: '[forms] scrolled the form down a line',
    why: "Ctrl+j scrolls the form's main column down a line from the page.",
  },
  {
    keys: ['<C-k>'],
    expect: '[forms] scrolled the form up a line to the top',
  },
  { keys: ['a'], expect: '[forms] focused notes on question 1' },
  {
    keys: ['<C-n>'],
    expect: '[chat] picker shown: Folder',
    why: 'Ctrl+n, in INSERT inside a form box, opens the new-session prompt as it does in every view.',
  },
  { keys: ['Escape'], expect: '[chat] picker closed: Folder' },
  { keys: ['a'], expect: '[forms] focused notes on question 1' },
  { keys: ['Escape', 'Escape'], expect: '[forms] left the box' },
];

const BROKEN_BIND_STEPS: SelfTestStep[] = [
  {
    keys: ['j', 'q', 'a', 'x', 'b'],
    expect: '[page] typed xb into the editor',
    why: 'b breaks the self-test bind q a x y, so a opens the notes box and x b are typed into it.',
  },
  { keys: ['Escape', 'Escape'], expect: '[forms] left the box' },
  { keys: ['x'], expect: '[forms] not applicable on question 2' },
];

const USER_KEYMAP_STEPS: SelfTestStep[] = [
  {
    writeFile: { path: USER_KEYMAP_FILE, text: userKeymap('keys.toggleHelp') },
    keys: [],
    expect: '[config] applied a new config',
  },
  { keys: ['Q'], expect: '[page] Q ran keys.toggleHelp' },
  { keys: ['Escape'], expect: '[page] Escape ran keys.closeHelp' },
  {
    writeFile: { path: USER_KEYMAP_FILE, text: BAD_ARG_KEYMAP },
    keys: [],
    expect:
      '[config] keymap.json: "binds[0].arg": command "forms.choose" needs a number.',
  },
  {
    keys: ['Q'],
    expect: '[page] Q ran keys.toggleHelp',
    why: 'A keymap.json refused whole keeps the last good keys.',
  },
  { keys: ['Escape'], expect: '[page] Escape ran keys.closeHelp' },
  {
    writeFile: {
      path: USER_KEYMAP_FILE,
      text: userKeymap('keys.noSuchCommand'),
    },
    keys: [],
    expect:
      '[config] keymap.json: "binds[0].command" names no command "keys.noSuchCommand".',
  },
  {
    keys: ['Q', 'x'],
    expect: '[forms] applicable again on question 2',
    why: 'An unknown command drops only its bind, so Q opens no help and x still reaches the form.',
  },
  { keys: ['x'], expect: '[forms] not applicable on question 2' },
  {
    writeFile: { path: USER_KEYMAP_FILE, text: '{}' },
    keys: [],
    expect: '[config] applied a new config',
  },
  {
    writeFile: { path: USER_KEYMAP_FILE, text: MOVED_NOT_APPLICABLE_KEYMAP },
    keys: [],
    expect: '[config] applied a new config',
  },
  { keys: ['a'], expect: '[forms] focused notes on question 2' },
  {
    keys: ['Escape', ' ', 'a', 'x'],
    expect: '[page] <Leader>ax has no bind in forms.forms',
  },
  { keys: [' ', 'q'], expect: '[forms] applicable again on question 2' },
  {
    writeFile: { path: USER_KEYMAP_FILE, text: COMMA_LEADER_KEYMAP },
    keys: [],
    expect: '[config] applied a new config',
  },
  { keys: [',', 'a', 'x'], expect: '[forms] not applicable on question 2' },
  {
    writeFile: { path: USER_KEYMAP_FILE, text: '{}' },
    keys: [],
    expect: '[config] applied a new config',
  },
  {
    keys: [' ', 'a', 'x'],
    expect: '[forms] applicable again on question 2',
    why: '{} restores the Space leader and <Leader>ax, though Space was unmapped as the leader once already.',
  },
  { keys: [' ', 'a', 'x'], expect: '[forms] not applicable on question 2' },
  { keys: ['Escape'], expect: '[forms] left the box' },
  {
    writeFile: { path: USER_KEYMAP_FILE, text: PUNCTUATION_CHORD_KEYMAP },
    keys: [],
    expect: '[config] applied a new config',
  },
  { keys: ['<C-/>'], expect: '[page] <C-/> ran keys.toggleHelp' },
  { keys: ['Escape'], expect: '[page] Escape ran keys.closeHelp' },
  {
    writeFile: { path: USER_KEYMAP_FILE, text: '{}' },
    keys: [],
    expect: '[config] applied a new config',
  },
];

const CHOICES_STEPS: SelfTestStep[] = [
  { keys: ['<C-h>'], expect: '[page] <C-h> ran forms.prevItem' },
  { keys: [' '], expect: '[keys] which-key shows Space' },
  { keys: [], expect: '[keys] which-key closed' },
  {
    keys: ['2'],
    expect: '[forms] cleared the choice on question 1',
    why: 'The which-key timeout ended the Space sequence, so 2 starts a fresh one.',
  },
  { keys: ['2'], expect: '[forms] chose 2 on question 1' },
  { keys: ['c'], expect: '[forms] cleared the choice on question 1' },
  { keys: ['2'], expect: '[forms] chose 2 on question 1' },
  {
    keys: [' ', 'a', 'c'],
    expect: '[forms] cleared the choice on question 1',
    why: "Space a c clears the pick on the form's page as it does in a box's NORMAL mode.",
  },
  { keys: ['2'], expect: '[forms] chose 2 on question 1' },
  {
    keys: ['Enter'],
    expect: '[forms] accepted the recommendation on question 1',
  },
  { keys: ['j'], expect: '[page] j ran forms.nextLine' },
  { keys: ['<A-n>'], expect: '[forms] no unanswered item' },
  { keys: [' '], expect: '[keys] which-key shows Space', checksFit: true },
  { keys: ['z'], expect: '[keys] which-key shows Space z' },
  { keys: ['Escape'], expect: '[keys] which-key closed' },
];

const LEADER_SEARCH_STEPS: SelfTestStep[] = [
  { keys: [' '], expect: '[keys] which-key shows Space' },
  {
    keys: ['b'],
    expect: '[keys] which-key shows Space b',
    screenshot: 'which-key-shelf',
  },
  { keys: ['Escape'], expect: '[keys] which-key closed' },
  {
    keys: [' ', '/'],
    expect: '[keys] picker shown: Leader actions',
    screenshot: 'leader-search',
  },
  {
    keys: ['h', 'e', 'l', 'p', 'Enter'],
    expect: '[keys] leader search ran keys.toggleHelp',
  },
  { keys: ['Escape'], expect: '[page] Escape ran keys.closeHelp' },
  { keys: [' ', '/'], expect: '[keys] picker shown: Leader actions' },
  { keys: ['Escape', 'Escape'], expect: '[keys] picker list: Leader actions' },
  { keys: ['Escape'], expect: '[keys] picker closed: Leader actions' },
];

const PANE_RESIZE_STEPS: SelfTestStep[] = [
  { keys: ['<A-S-l>'], expect: '[page] <A-S-l> ran panes.resizePaneRight' },
  { keys: ['<A-S-h>'], expect: '[page] <A-S-h> ran panes.resizePaneLeft' },
];

const SECOND_SESSION_STEPS: SelfTestStep[] = [
  {
    ...stepToSessionRow(
      '<A-S-o>',
      '[sessions] activated selftest 2',
      STEP_TO_ROW_PRESSES_MAX,
    ),
    checksFit: true,
  },
  {
    keys: [' ', 'b', 'p'],
    expect: '[sessions] hid Form popup in selftest 2',
    alsoExpect: [/^\[docs\] Docs tab shown$/],
    checksFit: true,
  },
  {
    keys: ['<A-o>'],
    expect: '[sessions] no other tab in selftest 2',
    screenshot: 'popup-hidden',
    why: 'The sessions scope, not the hidden form, holds the keys.',
  },
  {
    keys: [' ', 'b', 'p'],
    expect: '[sessions] opened Form popup in selftest 2',
  },
  { keys: ['j'], expect: '[page] j ran forms.nextLine' },
  { keys: ['<A-p>'], expect: '[forms] jumped to question 1' },
  stepToSessionRow(
    '<A-S-i>',
    '[sessions] activated selftest',
    STEP_TO_ROW_PRESSES_MAX,
  ),
];

const PRESENTER_ROUTE_STEPS: SelfTestStep[] = [
  stepToSessionRow(
    '<A-S-o>',
    '[sessions] activated presenting',
    STEP_TO_ROW_PRESSES_MAX,
  ),
  {
    keys: [' ', 'b', 'p'],
    expect: '[sessions] hid Form popup in presenting',
  },
  {
    keys: [' ', 'b', 'p'],
    expect: '[sessions] opened Form popup in presenting',
  },
  stepToSessionRow(
    '<A-S-i>',
    '[sessions] activated selftest',
    STEP_TO_ROW_PRESSES_MAX,
  ),
];

const PRESENTING_HEADING = 'Presenting self-test form';

// The presenting session's popup holds the routed round, then its own.
const FORM_TABS_STEPS: SelfTestStep[] = [
  stepToSessionRow(
    '<A-S-o>',
    '[sessions] activated presenting',
    STEP_TO_ROW_PRESSES_MAX,
  ),
  {
    keys: ['g', 't'],
    expect: `[forms] form 2 of 2: ${PRESENTING_HEADING}`,
  },
  {
    keys: ['g', 'T'],
    expect: '[forms] form 1 of 2: Second self-test form',
  },
  {
    keys: ['g', 'T'],
    expect: `[forms] form 2 of 2: ${PRESENTING_HEADING}`,
    why: 'gT on the first form wraps to the last.',
  },
  {
    keys: ['<A-S-n>'],
    expect: '[forms] form 1 of 2: Second self-test form',
    why: 'Option+Shift+n on the last form wraps to the first.',
  },
  {
    click: '.session-form-tabs .form-tab-button:not(.is-active)',
    keys: [],
    expect: `[forms] form 2 of 2: ${PRESENTING_HEADING}`,
    screenshot: 'form-tabs',
  },
  {
    keys: ['<A-S-p>'],
    expect: '[forms] form 1 of 2: Second self-test form',
  },
  stepToSessionRow(
    '<A-S-i>',
    '[sessions] activated selftest',
    STEP_TO_ROW_PRESSES_MAX,
  ),
];

const SIDE_BAR_FROM_A_BOX_STEPS: SelfTestStep[] = [
  {
    keys: [' ', 'k', 's'],
    expect: '[page] side bar hidden',
    checksFit: true,
  },
  { keys: [' ', 'k', 's'], expect: '[page] side bar shown' },
  { keys: ['a'], expect: '[forms] focused notes on question 2' },
  { keys: ['<A-n>'], expect: '[forms] no unanswered item' },
  {
    keys: ['Escape', ' ', 'k', 's'],
    expect: '[page] side bar hidden',
    why: 'Space k s in NORMAL inside the box is the editor bind.',
  },
  { keys: [' ', 'k', 's'], expect: '[page] side bar shown' },
  {
    keys: ['Escape'],
    expect: '[forms] left the box',
    why: "Esc in NORMAL runs forms' editor bind.",
  },
];

const CANCELLED_PREVIEW_STEPS: SelfTestStep[] = [
  stepToSessionRow(
    '<A-S-i>',
    '[sessions] activated Layout preview',
    STEP_TO_ROW_PRESSES_MAX,
  ),
  {
    keys: ['<D-w>'],
    expect: '[sessions] activated Codex session',
    alsoExpect: [/^\[forms\] closing the session cancels Layout preview$/],
    checksFit: true,
    why: "The close key cancels the open form and closes the session at once, which selects its left neighbour in main's rows, the Codex session with no folder.",
  },
  {
    keys: ['R'],
    expect: '[docs] session index: No project folder is known for this session',
    why: "Its Docs tab's first show may have come in an earlier step passing its row, so R runs the session source again, which knows no folder.",
  },
  {
    keys: ['<A-o>'],
    expect: '[sessions] no other tab in Codex session',
    why: 'Its Docs tab is its only tab.',
  },
  stepToSessionRow(
    '<A-S-o>',
    '[sessions] activated selftest',
    STEP_TO_ROW_PRESSES_MAX,
  ),
];

const ROUND_LAYOUTS_STEPS: SelfTestStep[] = [
  {
    ...stepToSessionRow(
      '<A-S-o>',
      '[sessions] activated selftest 3',
      STEP_TO_ROW_PRESSES_MAX,
    ),
    checksFit: true,
    why: 'The form opens on its first finding, the Nit.',
  },
  { keys: ['j'], expect: '[page] j ran forms.nextLine' },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    alsoExpect: [
      /layout selftest question card update failed: selftest update throw/,
    ],
    why: "j shows question 2 first here. It names no layout, so the form's selftest draws it, and its update throws, logged once per card.",
  },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    checksFit: true,
    why: 'Question 2 is the last question, so the third j reaches the notices stop.',
  },
  {
    keys: ['Enter'],
    expect: '[page] Enter ran forms.acceptRecommendation',
    checksFit: true,
    screenshot: 'round-layout-notice',
    why: "The form's selftest notice card mounts a box a notice lacks, so the open line's body draws in default.",
  },
  {
    keys: ['k', '1'],
    expect: '[forms] chose 1 on question 2',
    why: 'k on the first notice line moves focus to question 2, the item before the stop, and 1 picks its first choice.',
  },
  {
    keys: ['1'],
    expect: '[forms] cleared the choice on question 2',
    why: 'The card still takes answers after the throwing update.',
  },
  {
    writeFile: layoutSave(SELFTEST_PARTIAL_LAYOUT, 1),
    keys: [],
    expect:
      '[forms] layout selftest-partial question card failed: selftest partial throw',
    why: "Question 1's own layout beats the form's; the partial layout loads with only a question card.",
  },
  {
    writeFile: layoutSave(SELFTEST_LAYOUT, 1),
    keys: [],
    expect: '[forms] layout selftest finding card failed: selftest throw',
    why: 'Saving selftest redraws the cards that use it.',
  },
  {
    writeFile: layoutSave(SELFTEST_LAYOUT, 2),
    keys: [],
    expect:
      '[forms] layout selftest notice card failed: notice card has no notes box',
  },
  stepToSessionRow(
    '<A-S-i>',
    '[sessions] activated selftest',
    STEP_TO_ROW_PRESSES_MAX,
  ),
  {
    writeFile: {
      path: USER_SETTINGS_FILE,
      text: '{"forms":{"layout":"selftest-user"}}',
    },
    keys: [],
    expect:
      '[forms] layout selftest-user notice card failed: selftest user throw',
    why: "The fixture form names no layout, so its notice takes the setting's layout; its other cards fall through to default.",
  },
  {
    writeFile: {
      path: USER_SETTINGS_FILE,
      text: '{"forms":{"layout":"nosuch"}}',
    },
    keys: [],
    expect: '[forms] layout nosuch not found, drawing default',
  },
  {
    writeFile: { path: USER_SETTINGS_FILE, text: '{}' },
    keys: [],
    expect: '[config] applied a new config',
    why: 'Default again for the groups after.',
  },
  {
    keys: ['k', '2'],
    expect: '[forms] chose 2 on question 1',
    why: 'The focus is still on question 2, where the group found it; k moves to question 1.',
  },
  {
    keys: ['Enter'],
    expect: '[forms] accepted the recommendation on question 1',
    why: 'The review group and the problems checks read this answer.',
  },
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    why: 'Leaves the focus where the notice comments group starts.',
  },
];

const NOTICE_COMMENT_STEPS: SelfTestStep[] = [
  {
    keys: ['j'],
    expect: '[page] j ran forms.nextLine',
    checksFit: true,
    screenshot: 'round-notices',
    why: 'Question 2 is the last question, so j reaches the notices stop.',
  },
  {
    keys: ['Enter'],
    expect: '[page] Enter ran forms.acceptRecommendation',
    why: 'Enter on the notices stop opens notice 1, the line under the cursor.',
  },
  {
    keys: ['a'],
    expect: '[forms] focused comment on notice 1',
    why: "a focuses the open line's comment box in INSERT, so the next step types at once.",
  },
  {
    keys: [...'reconsider', 'Escape', 'Escape'],
    expect: '[forms] left the box',
    checksFit: true,
    screenshot: 'round-notice-comment',
    why: 'The first Esc goes to NORMAL, the second leaves the box; the comment is checked in the result once the form is sent.',
  },
  {
    keys: ['k'],
    expect: '[page] k ran forms.prevLine',
    why: 'k on the first notice line moves focus to question 2, where the review group starts.',
  },
];

const REVIEW_STEPS: SelfTestStep[] = [
  {
    keys: [' ', ' '],
    expect: '[forms] review opened',
    checksFit: true,
    why: "Review opens only in forms' scope, so it proves the form took its scope back.",
  },
  {
    keys: ['<C-k>'],
    expect: '[forms] the form did not scroll up',
    why: "Ctrl+k reaches the review's form: the notice comments group left the main column at the top (its last k moves the focus, which scrolls it there), and opening the review puts its cursor on the first row, finding 1's, which sits in view there, so the column stays at the top.",
  },
  {
    keys: ['<C-S-k>'],
    expect: '[forms] the form did not scroll up',
    why: "Ctrl+Shift+k reaches the review's form too.",
  },
  {
    keys: [' ', '?'],
    expect: '[page]  ? ran keys.toggleHelp',
    checksFit: true,
  },
  { keys: ['j'], expect: '[keys] scrolled the key help down a line' },
  { keys: ['k'], expect: '[keys] scrolled the key help up a line to the top' },
  { keys: ['G'], expect: '[keys] scrolled the key help to the end' },
  { keys: ['g', 'g'], expect: '[keys] scrolled the key help to the top' },
  {
    keys: ['<C-S-j>'],
    expect: '[keys] scrolled the key help down half a page',
  },
  {
    keys: ['<C-S-k>'],
    expect: '[keys] scrolled the key help up half a page to the top',
  },
  { keys: ['<C-j>'], expect: '[keys] scrolled the key help down a line' },
  {
    keys: ['<C-k>'],
    expect: '[keys] scrolled the key help up a line to the top',
  },
  { keys: ['Escape'], expect: '[page] Escape ran keys.closeHelp' },
  { keys: ['C'], expect: '[page] C ran forms.askCancel', checksFit: true },
  { keys: ['n'], expect: '[page] n ran forms.dismissConfirm' },
  { keys: ['C'], expect: '[page] C ran forms.askCancel' },
  {
    keys: [' ', 'k', 'd'],
    expect: '[forms] cancel prompt dismissed: the view moved on',
  },
  { keys: [' ', 'k', 's'], expect: '[page] showed Sessions mode' },
  { keys: ['C'], expect: '[page] C ran forms.askCancel' },
  { keys: ['n'], expect: '[page] n ran forms.dismissConfirm' },
  { keys: [' ', '?'], expect: '[page]  ? ran keys.toggleHelp' },
  { keys: ['Escape'], expect: '[page] Escape ran keys.closeHelp' },
  {
    keys: ['o', 'n', 'o', 't', 'e', 'Escape', 'Escape'],
    expect: '[forms] left the box',
    checksFit: true,
    why: "o enters the Form note in INSERT at once; the second Esc runs forms' editor bind in the review's scope.",
  },
  { keys: ['Enter'], expect: '[page] Enter ran forms.reviewJump' },
  { keys: [' ', ' '], expect: '[forms] review opened' },
  { keys: ['G'], expect: '[page] G ran forms.reviewBottom' },
  { keys: ['g', 'g'], expect: '[page] gg ran forms.reviewTop' },
  { keys: ['o', '<D-Enter>'], expect: '[forms] submitted' },
];

const SAMPLE_ROUND_AGAIN_STEPS: SelfTestStep[] = [
  { keys: [' ', 'z', 'l', 'o'], expect: '[sessions] activated Layout preview' },
  { keys: ['G'], expect: '[page] G ran forms.lastItem' },
  { keys: ['g', 'g'], expect: '[page] gg ran forms.firstItem' },
];

// Code and tables scroll in their own box; a Docs tab's paths and status line
// and a notice line's title end in an ellipsis, their full text in the tooltip.
const SCROLLS_ITSELF = [
  '.md pre',
  '.md table',
  '.docs-path',
  '.docs-status',
  '.notice-line-title',
];

// Each run's fixture differs in one context line, so a later run never opens
// pre-filled from an earlier run's saved draft.
function fixtureRound(run: number) {
  return {
    heading: 'Self-test form',
    overview: 'Drives the forms view offscreen.',
    notices: [
      {
        title: 'A settled point',
        context: `Run ${run}: nothing to decide here.`,
        badge: 'Decided',
      },
    ],
    findings: [
      {
        title: `A finding titled ${LONG_WORD}`,
        origin: 'caused',
        severity: 'important',
        impact: `Callers of ${LONG_WORD} see the wrong result.`,
        finding: `- the code calls ${LONG_WORD}`,
        choices: [
          { text: 'Fix it', reason: 'It is a small change.' },
          {
            text: `Keep ${LONG_WORD}`,
            reason: `Because ${LONG_WORD} is used.`,
          },
        ],
        recommend: 1,
        recommend_action: 'fix_now',
      },
      {
        title: 'A one-solution finding',
        origin: 'nit',
        impact: 'Every call pays for a second check.',
        finding: '- the code repeats a check',
        proof: '`check()` runs twice.',
        choices: [{ text: 'Drop one', reason: 'One check is enough.' }],
        recommend: 1,
        recommend_action: 'fix_now',
      },
      {
        title: 'A design finding',
        origin: 'design',
        impact: 'Settings either follow the user or the machine.',
        finding: '- settings have no owner',
        choices: [
          { text: 'Per user', reason: 'Each user keeps their own.' },
          {
            text: 'Shared',
            reason: 'One file is simpler.',
            action: 'follow_up',
          },
        ],
        recommend: 2,
        recommend_action: 'follow_up',
        action_reasons: {
          follow_up: 'Who owns the settings needs a plan first.',
        },
      },
    ],
    questions: [
      {
        title: `First question titled ${LONG_WORD}`,
        context: [
          `- a fact naming ${LONG_WORD}`,
          '',
          `| ${Array.from({ length: 12 }, (_, column) => `column ${column}`).join(' | ')} |`,
          `|${' --- |'.repeat(12)}`,
          `|${' cell |'.repeat(12)}`,
          '',
          '```',
          `code ${LONG_WORD}`,
          '```',
        ].join('\n'),
        summary: `Pick one of ${LONG_WORD}.`,
        choices: ['One', `Two ${LONG_WORD}`, 'Three'],
        recommend: 1,
        rationale: 'The first is simplest.',
      },
      {
        title: 'Second question',
        context: '- another fact',
        summary: 'Pick one.',
        choices: ['Yes', 'No'],
        recommend: 1,
        rationale: 'Yes is the default.',
      },
    ],
  };
}

// The round the second session holds; the run never answers it. Its nine
// choices draw every pick key's prompt.
function secondRound(run: number) {
  const waiting = {
    context: `Run ${run}: waits here.`,
    summary: 'Pick one.',
    choices: ['Yes', 'No'],
    recommend: 1,
    rationale: 'Yes is the default.',
  };
  return {
    heading: 'Second self-test form',
    overview: 'Waits in the second session.',
    notices: [],
    questions: [
      { title: 'Waits', ...waiting },
      { title: 'Also waits', ...waiting },
      {
        title: 'Nine choices',
        ...waiting,
        choices: [
          'One',
          'Two',
          'Three',
          'Four',
          'Five',
          'Six',
          'Seven',
          'Eight',
          'Nine',
        ],
      },
    ],
  };
}

// The presenting session's own round, asked once the routed round shows
// there, so its popup holds two forms; the run never answers it.
function presentingRound(run: number) {
  return {
    heading: PRESENTING_HEADING,
    overview: 'Waits behind the routed form.',
    notices: [],
    questions: [
      {
        title: 'Waits',
        context: `Run ${run}: waits here.`,
        summary: 'Pick one.',
        choices: ['Yes', 'No'],
        recommend: 1,
        rationale: 'Yes is the default.',
      },
    ],
  };
}

// The round the third session holds, drawn in the self-test layouts: the
// round names selftest and question 1 names selftest-partial. Its fields copy
// the fixture round's Nit and second question.
function layoutsRound(run: number) {
  const question = {
    context: `Run ${run}: another fact.`,
    summary: 'Pick one.',
    choices: ['Yes', 'No'],
    recommend: 1,
    rationale: 'Yes is the default.',
  };
  return {
    heading: 'Layouts self-test form',
    overview: 'Draws its cards in the self-test layouts.',
    layout: 'selftest',
    notices: [
      {
        title: 'Drawn by the form layout',
        context: `Run ${run}: the form names selftest.`,
        badge: 'Decided',
      },
    ],
    findings: [
      {
        title: 'Drawn by the form layout',
        origin: 'nit',
        impact: 'Every call pays for a second check.',
        finding: '- the code repeats a check',
        proof: '`check()` runs twice.',
        choices: [{ text: 'Drop one', reason: 'One check is enough.' }],
        recommend: 1,
        recommend_action: 'fix_now',
      },
    ],
    questions: [
      {
        title: 'Drawn by its own layout',
        layout: 'selftest-partial',
        ...question,
      },
      { title: 'Drawn by the form layout', ...question },
    ],
  };
}

// A round naming a layout the folder lacks, which ask_round refuses before it
// opens anything.
function unknownLayoutRound(run: number) {
  return {
    heading: 'Unknown layout form',
    overview: `Run ${run}: names a layout the folder lacks.`,
    layout: 'nosuch',
    notices: [
      {
        title: 'Never shows',
        context: `Run ${run}: the form fails first.`,
        badge: 'Decided',
      },
    ],
  };
}

// The two results the script checks: the fixture round's answers and the
// unknown-layout round's refusal.
interface FormsSelfTestResult {
  fixture: ToolResult;
  unknownLayout: ToolResult;
}

function fixtureProblems(result: ToolResult, chips: ChipPaths): string[] {
  if (result.isError) {
    return [`ask_round failed: ${result.content[0].text}`];
  }
  return payloadProblems(
    result.structuredContent as unknown as AnswersPayload,
    chips,
  );
}

// The unknown-layout round must fail naming the unknown layout and listing
// the folder's.
function unknownLayoutProblems(result: ToolResult): string[] {
  const text = result.content[0]?.text ?? '';
  const checks: [boolean, string][] = [
    [result.isError === true, `unknown layout isError ${result.isError}`],
    [
      text.includes('nosuch'),
      `unknown layout text names no nosuch: ${JSON.stringify(text)}`,
    ],
    [
      text.includes('selftest-partial'),
      `unknown layout text lists no selftest-partial: ${JSON.stringify(text)}`,
    ],
  ];
  return checks.filter(([passed]) => !passed).map(([, problem]) => problem);
}

// What the fixture's answers must come back as after the steps.
function payloadProblems(payload: AnswersPayload, chips: ChipPaths): string[] {
  const [finding, nit, design] = payload.findings;
  const [first, second] = payload.answers;
  const checks: [boolean, string][] = [
    [payload.outcome === 'submitted', `outcome ${payload.outcome}`],
    [
      payload.summary ===
        '3 findings, 2 questions: 4 answered, 1 not applicable, 0 untouched.',
      `summary ${JSON.stringify(payload.summary)}`,
    ],
    [finding?.status === 'answered', `finding 1 status ${finding?.status}`],
    // Choice 0 and no text prove the bare Follow-up header replaced choice 2.
    [finding?.choice === 0, `finding 1 choice ${finding?.choice}`],
    [
      finding?.choice_text === '',
      `finding 1 choice_text ${JSON.stringify(finding?.choice_text)}`,
    ],
    [
      finding?.took_recommendation === false,
      `finding 1 took_recommendation ${finding?.took_recommendation}`,
    ],
    [finding?.action === 'follow_up', `finding 1 action ${finding?.action}`],
    [
      finding?.took_action_recommendation === false,
      `finding 1 took_action_recommendation ${finding?.took_action_recommendation}`,
    ],
    [
      finding?.notes === 'agreed',
      `finding 1 notes ${JSON.stringify(finding?.notes)}`,
    ],
    [nit?.status === 'answered', `finding 2 status ${nit?.status}`],
    [nit?.choice === 1, `finding 2 choice ${nit?.choice}`],
    [
      nit?.took_recommendation === true,
      `finding 2 took_recommendation ${nit?.took_recommendation}`,
    ],
    [nit?.action === 'fix_now', `finding 2 action ${nit?.action}`],
    [
      nit?.took_action_recommendation === true,
      `finding 2 took_action_recommendation ${nit?.took_action_recommendation}`,
    ],
    [design?.status === 'answered', `finding 3 status ${design?.status}`],
    // The B, the z, the toggled first path and the whole second path prove
    // the file chips group's motions, searches, deletes, pastes and case
    // toggles each took a chip as one character.
    [
      design?.notes === `A ${chips.oneToggled} B z ${chips.two}`,
      `finding 3 notes ${JSON.stringify(design?.notes)}`,
    ],
    [design?.choice === 2, `finding 3 choice ${design?.choice}`],
    [
      design?.took_recommendation === true,
      `finding 3 took_recommendation ${design?.took_recommendation}`,
    ],
    [design?.action === 'follow_up', `finding 3 action ${design?.action}`],
    [
      design?.took_action_recommendation === true,
      `finding 3 took_action_recommendation ${design?.took_action_recommendation}`,
    ],
    [first?.status === 'answered', `question 1 status ${first?.status}`],
    // Choice 1, the recommendation, proves Enter replaced the pick of 2.
    [first?.choice === 1, `question 1 choice ${first?.choice}`],
    [
      first?.took_recommendation === true,
      `question 1 took_recommendation ${first?.took_recommendation}`,
    ],
    // "abc" proves each a entered INSERT with the cursor at the end, and that
    // a d left pending in the box deleted nothing once the box was left.
    [
      first?.notes === 'abc',
      `question 1 notes ${JSON.stringify(first?.notes)}`,
    ],
    [first?.dont_ask === true, `question 1 dont_ask ${first?.dont_ask}`],
    [
      first?.dont_ask_reason === LONG_WORD,
      `question 1 dont_ask_reason ${JSON.stringify(first?.dont_ask_reason)}`,
    ],
    // "xb" proves the keys a broken sequence left over were typed into the
    // box its command focused, in INSERT.
    [
      second?.notes === 'xb',
      `question 2 notes ${JSON.stringify(second?.notes)}`,
    ],
    [
      second?.status === 'not_applicable',
      `question 2 status ${second?.status}`,
    ],
    // "note" proves o entered INSERT at once, keys typed straight after it.
    [payload.note === 'note', `note ${JSON.stringify(payload.note)}`],
    [payload.notices.length === 1, `${payload.notices.length} notices`],
    // "reconsider" proves a comment typed on the notices page reaches the
    // result as the notice's comment.
    [
      payload.notices[0]?.comment === 'reconsider',
      `notice 1 comment ${JSON.stringify(payload.notices[0]?.comment)}`,
    ],
  ];
  return checks.filter(([passed]) => !passed).map(([, problem]) => problem);
}

// Each run ends the previous run's sessions and empties both user files, since
// a run a reload cut off can leave `forms.layout` set or the leader moved; then
// it connects three sessions: a Claude and a Codex session in project
// `selftest`, and a Claude session there for the layouts round. Asks the
// fixture round in the first, a second round in the second, which the steps
// never answer, and the layouts round in the third; they show in the order
// asked, so their rows come in that order and the first is selected. Once
// `shown` has settled for all three, or an ask has rejected, which rejects the
// result, it opens a Codex session with no project
// in the background, whose row follows theirs though it never shows a round,
// and asks the unknown-layout round there through a relay joining it, which
// refuses it. The script checks the answers the first call returns and the
// unknown-layout call's refusal. The result rejects when this open's emptying
// fails. An open superseded by a later one before its files are emptied
// connects nothing, and one superseded before its rounds show opens no
// Codex session; either one's result settles only by rejecting. Beside them
// it connects a `routed` session, whose forms a presenter route sends to a
// `presenting` session, and asks the second round there: neither is a chat
// row, so the round shows at once in the presenting session's popup, labelled
// with the routed one; the route goes when a later run ends the sessions.
// Once that round shows, the presenting session asks its own round, which
// waits behind it as the popup's second form.
export function formsSelfTestScript(
  sessions: Pick<SessionsMainExports, 'connect' | 'open' | 'addPresenterRoute'>,
  userConfig: Pick<UserConfig, 'read' | 'writeSettings' | 'writeKeymap'>,
  os: OsName,
  shown: (sessionId: string, signal: AbortSignal) => Promise<void>,
): SelfTestScript {
  const chips = chipPaths(os);
  let started: { end(): void }[] = [];
  let latestOpen = 0;
  const connect = (
    sessionId: string,
    projectDir: string | null,
    harness: string,
  ) =>
    sessions.connect({
      sessionId,
      projectDir,
      harness,
      rowId: null,
      host: { [HOST_DEADLINE_FIELD]: 120 },
    });
  return {
    pageBinds: PAGE_BINDS,
    settings: SETTINGS,
    scrollsItself: SCROLLS_ITSELF,
    open(run) {
      const thisOpen = ++latestOpen;
      for (const session of started) {
        session.end();
      }
      started = [];
      const result: Promise<FormsSelfTestResult> = emptyUserFiles(
        userConfig,
      ).then(() => {
        if (thisOpen !== latestOpen) {
          return new Promise<never>(() => {});
        }
        const first = connect(`selftest-${run}`, 'selftest', 'claude');
        const second = connect(`selftest-${run}-2`, 'selftest', 'codex');
        const layouts = connect(
          `selftest-${run}-layouts`,
          'selftest',
          'claude',
        );
        const routed = connect(`selftest-${run}-routed`, 'routed', 'claude');
        const presenting = connect(
          `selftest-${run}-presenting`,
          'presenting',
          'claude',
        );
        const route = sessions.addPresenterRoute((owner) =>
          owner === routed.session.id
            ? {
                presentIn: presenting.session.id,
                reviews: true,
                hooks: [],
              }
            : null,
        );
        const asked = [first, second, layouts];
        started = [
          ...asked,
          routed,
          presenting,
          { end: () => route.dispose() },
        ];
        const fixture = askFixtureRound(first, fixtureRound(run));
        const secondAsk = askFixtureRound(second, secondRound(run));
        const layoutsAsk = askFixtureRound(layouts, layoutsRound(run));
        const routedAsk = askFixtureRound(routed, secondRound(run));
        // A session's wait ends on its round showing or its ask rejecting, so
        // a refused ask rejects the result; the waits are dropped once all
        // end.
        const waits = new AbortController();
        const showsOrRejects = (
          session: { session: { id: string } },
          ask: Promise<unknown>,
        ) =>
          Promise.race([
            shown(session.session.id, waits.signal),
            ask.then(() => new Promise<never>(() => {})),
          ]);
        const routedShown = showsOrRejects(presenting, routedAsk);
        const roundsShown = Promise.all([
          showsOrRejects(first, fixture),
          showsOrRejects(second, secondAsk),
          showsOrRejects(layouts, layoutsAsk),
          routedShown,
        ]);
        const dropWaits = () => waits.abort();
        roundsShown.then(dropWaits, dropWaits);
        const presentingAsk = routedShown.then(() =>
          thisOpen === latestOpen
            ? askFixtureRound(presenting, presentingRound(run))
            : undefined,
        );
        // Nothing else checks the second, layouts, routed and presenting
        // calls' end: a later run ends their sessions.
        secondAsk.catch(() => undefined);
        layoutsAsk.catch(() => undefined);
        routedAsk.catch(() => undefined);
        presentingAsk.catch(() => undefined);
        const unknownLayout = roundsShown.then(() => {
          if (thisOpen !== latestOpen) {
            return new Promise<never>(() => {});
          }
          const idleSessionId = `selftest-${run}-3`;
          const idle = sessions.open(
            {
              sessionId: idleSessionId,
              projectDir: null,
              harness: 'codex',
              rowId: null,
              host: { [HOST_DEADLINE_FIELD]: 120 },
            },
            { select: false },
          );
          const idleRelay = connect(idleSessionId, null, 'codex');
          started.push(idleRelay, idle);
          return askFixtureRound(idleRelay, unknownLayoutRound(run));
        });
        return Promise.all([fixture, unknownLayout]).then(
          ([fixture, unknownLayout]) => ({ fixture, unknownLayout }),
        );
      });
      return {
        shownLine: '[forms] form shown: selftest · Layouts self-test form',
        alsoShown: [
          /^\[forms\] form shown: Form from routed$/,
          new RegExp(
            `^\\[forms\\] form shown: presenting · ${PRESENTING_HEADING}$`,
          ),
        ],
        result,
      };
    },
    groups: [
      {
        name: 'preview round',
        why: "The preview's sample form opens in a session of its own after the other four and selects its row; its Defect card groups a deferral choice under Follow-up, its Decision card shows its follow-up reason, its Nit recommends a bare Leave it header with its reason, its question card draws no section labels, its blind and settle-audit cards hide the agent's pick, its two format cards draw reasons by arm, and its notices page, the last stop, opens a line with Enter.",
        steps: PREVIEW_ROUND_STEPS,
      },
      {
        name: 'gallery',
        why: "Gallery mode pages to the end and back under full and reduced transparency, j and k step it a line, Sessions mode shows under both, and the shell swaps to the gallery's test layout and back.",
        steps: GALLERY_STEPS,
      },
      {
        name: 'finding picks',
        why: 'Findings 1 to 3 number their choices and bare action headers down the card; a number picks a choice or a header and sets the action with it, the same number again clears it, Space a and a number picks from inside the notes box, and Enter takes the recommendation.',
        steps: FINDING_PICKS_STEPS,
      },
      {
        name: 'file chips',
        why: 'In a notes box a path is one character to vim: w from a chip lands on the next word, visual l steps over the chip, x and diw delete it whole, and the register holds the whole path, so P and p put it back; a search for text inside a chip lands on its start and n steps past it to the next chip, and a visual f into a chip selects it whole, so ~ toggles the case of the whole path.',
        steps: fileChipsSteps(chips),
      },
      {
        name: 'question boxes',
        why: "Question 1's notes and reason boxes enter INSERT at the end and hand focus between them, and which-key inside a box closes without leaving it; pending keys are dropped when the box is left. Ctrl+Shift+j and Ctrl+Shift+k scroll the form's main column to its bottom and top by half pages, and Ctrl+j and Ctrl+k by a line, from the page and from inside a box.",
        steps: QUESTION_BOXES_STEPS,
      },
      {
        name: 'broken bind',
        why: 'The keys a broken page bind leaves over are typed into the box its command focused, and x marks question 2 not applicable.',
        steps: BROKEN_BIND_STEPS,
      },
      {
        name: 'user keymap',
        why: "The user's keymap.json applies live; one refused whole keeps the last good keys and an unknown command drops its bind alone; it can move a box bind and change the leader, and {} restores both; a punctuation chord (<C-/>) binds and fires.",
        steps: USER_KEYMAP_STEPS,
      },
      {
        name: 'choices',
        why: "Question 1's choice clears and re-picks by key and Enter replaces the pick with the recommendation; Option+n finds no unanswered item, and which-key enters and cancels the Space z group.",
        steps: CHOICES_STEPS,
      },
      {
        name: 'leader search',
        why: 'Space b opens the session group on the shelf; Space / searches every leader action in force, Enter runs the pick, and three Escapes close the search: INSERT, the list, closed.',
        steps: LEADER_SEARCH_STEPS,
      },
      {
        name: 'pane resize',
        why: "The core's resize commands run from their default binds Option+Shift+l and Option+Shift+h in the form's popup.",
        steps: PANE_RESIZE_STEPS,
      },
      {
        name: 'second session',
        why: "The second session hides and shows its form's popup over its Docs tab, and Option+p finds its untouched question.",
        steps: SECOND_SESSION_STEPS,
      },
      {
        name: 'presenter route',
        why: "A round from a session with a presenter route shows in the presenting session's popup, labelled with the asking session, and not in its own.",
        steps: PRESENTER_ROUTE_STEPS,
      },
      {
        name: 'form tabs',
        why: 'A popup with two forms shows a tab per form; a click, gt, gT, Alt+Shift+n and Alt+Shift+p move the active form and wrap.',
        steps: FORM_TABS_STEPS,
      },
      {
        name: 'side bar from a box',
        why: 'Space k s hides and shows the side bar from the page and from inside a notes box in NORMAL, and Option+n works in INSERT.',
        steps: SIDE_BAR_FROM_A_BOX_STEPS,
      },
      {
        name: 'cancelled preview',
        why: "The close key cancels the preview form and closes its session with no prompt, selecting a Codex session with no folder, where no form keeps its scope; stepping back gives the first session's form its scope again.",
        steps: CANCELLED_PREVIEW_STEPS,
      },
      {
        name: 'round layouts',
        why: "Each card takes the first layout that defines its kind among the item's, the form's, the forms.layout setting's and default; a partial layout loads with one card; a card that throws falls back to default and the form keeps working; saving a layout redraws the cards that use it; a setting naming no layout draws default. Each save logs every card's line at once, so each step checks one.",
        steps: ROUND_LAYOUTS_STEPS,
      },
      {
        name: 'notice comments',
        why: "On the form's last stop, the notices page, Enter opens the line under the cursor, a focuses its comment box, the text typed there reaches the result as the notice's comment, and k on the first line returns to the last question.",
        steps: NOTICE_COMMENT_STEPS,
      },
      {
        name: 'review',
        why: "The review opens in forms' scope, where help scrolls on its j, k, gg, G and Ctrl keys, help and the cancel prompt open and close without leaving it, the Form note takes text, Enter jumps back to an item, and Cmd+Enter sends the form.",
        steps: REVIEW_STEPS,
      },
      {
        name: 'sample round again',
        why: 'Reopening the sample form selects its new preview session, where G and gg focus its last and first items.',
        steps: SAMPLE_ROUND_AGAIN_STEPS,
      },
    ],
    problems: (result) => {
      const { fixture, unknownLayout } = result as FormsSelfTestResult;
      return [
        ...fixtureProblems(fixture, chips),
        ...unknownLayoutProblems(unknownLayout),
      ];
    },
  };
}
