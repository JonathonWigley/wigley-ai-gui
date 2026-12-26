import { definePlugin } from '../../shared/define-plugin';
import { strategyControlKind } from '../contributions/contract';

// Labels mode: a plugin's doc-trial grader examples, labelled by key one
// criterion at a time, through the script the plugin's `labels` section names.
// `strategy` names the labels strategy whose script Labels runs, `''` picking
// the only one installed; `layout` names the layout Labels draws with.
// `refresh` reads the criteria again and writes nothing; the writes are channel
// calls only the page makes. The page commands that lead to one (the three
// answers, `keep`, `drop`, the two read verdicts, `undo` and `boxAccept`,
// which sends a bad answer) are risky, so a session's `run_command` of one
// runs only on the user's Allow. The page commands act on the cursor and take
// no argument, but the clicks: `selectCriterion` and `selectExample` name a
// row, `setHomeFilter` and `setStateFilter` a filter's value, so none of them
// has a key; `pickBadReason` takes a reason's number (1 to 4) and
// `goToMoment` a moment's index. `selectRead`, the Read row's click, takes no
// argument and has no key either. The `queue` and `read` scopes hold the keys
// while the Read row holds the criteria cursor.
export const labelsManifest = definePlugin({
  id: 'labels',
  label: 'Labels',
  description:
    'Adds Labels mode: label doc-trial grader examples by key, criterion by criterion.',
  dependsOn: { main: ['contributions'], page: [] },
  reads: { main: [], page: [] },
  commands: {
    refresh: { label: 'read the labels again', group: 'list', runsIn: 'main' },
    showMode: { label: 'labels', group: 'modes', runsIn: 'page' },
    listDown: { label: 'next row', group: 'list', runsIn: 'page' },
    listUp: { label: 'previous row', group: 'list', runsIn: 'page' },
    listTop: { label: 'first row', group: 'list', runsIn: 'page' },
    listBottom: { label: 'last row', group: 'list', runsIn: 'page' },
    activate: {
      label: 'focus the examples or the queue, or the judge or read view',
      group: 'list',
      runsIn: 'page',
    },
    rescan: { label: 'rescan the labels', group: 'list', runsIn: 'page' },
    cycleHome: {
      label: 'cycle the home filter',
      group: 'filters',
      runsIn: 'page',
    },
    cycleState: {
      label: 'cycle the state filter',
      group: 'filters',
      runsIn: 'page',
    },
    filter: { label: 'filter by id', group: 'filters', runsIn: 'page' },
    answerYes: {
      label: 'answer yes',
      group: 'answer',
      runsIn: 'page',
      risky: true,
    },
    answerNo: {
      label: 'answer no',
      group: 'answer',
      runsIn: 'page',
      risky: true,
    },
    answerNa: {
      label: 'answer not applicable',
      group: 'answer',
      runsIn: 'page',
      risky: true,
    },
    answerBad: {
      label: 'answer bad example: pick its reason',
      group: 'answer',
      runsIn: 'page',
    },
    pickBadReason: {
      label: 'pick this bad-example reason',
      group: 'answer',
      runsIn: 'page',
      arg: 'number',
    },
    keep: {
      label: 'keep the re-confirmed answer',
      group: 'answer',
      runsIn: 'page',
      risky: true,
    },
    readWrong: {
      label: 'read: something went wrong',
      group: 'answer',
      runsIn: 'page',
      risky: true,
    },
    readFine: {
      label: 'read: fine',
      group: 'answer',
      runsIn: 'page',
      risky: true,
    },
    skip: {
      label: 'skip to the next to label or to read',
      group: 'answer',
      runsIn: 'page',
    },
    note: {
      label: 'write a note for the next answer or read',
      group: 'answer',
      runsIn: 'page',
    },
    drop: {
      label: 'drop the example, or undrop it',
      group: 'answer',
      runsIn: 'page',
      risky: true,
    },
    undo: {
      label: 'undo the last answer, or the last read',
      group: 'answer',
      runsIn: 'page',
      risky: true,
    },
    toggleJudgeText: {
      label: 'show or hide what the judge reads',
      group: 'judge',
      runsIn: 'page',
    },
    nextMoment: {
      label: 'next moment to look at',
      group: 'judge',
      runsIn: 'page',
    },
    prevMoment: {
      label: 'previous moment to look at',
      group: 'judge',
      runsIn: 'page',
    },
    goToMoment: {
      label: 'go to this moment',
      group: 'judge',
      runsIn: 'page',
      arg: 'number',
    },
    lineDown: { label: 'scroll a line down', group: 'judge', runsIn: 'page' },
    lineUp: { label: 'scroll a line up', group: 'judge', runsIn: 'page' },
    halfPageDown: {
      label: 'scroll half a page down',
      group: 'judge',
      runsIn: 'page',
    },
    halfPageUp: {
      label: 'scroll half a page up',
      group: 'judge',
      runsIn: 'page',
    },
    scrollTop: { label: 'scroll to the top', group: 'judge', runsIn: 'page' },
    scrollEnd: { label: 'scroll to the end', group: 'judge', runsIn: 'page' },
    boxAccept: { label: 'accept', group: 'box', runsIn: 'page', risky: true },
    boxCancel: { label: 'cancel', group: 'box', runsIn: 'page' },
    selectRead: { label: 'read examples', group: 'list', runsIn: 'page' },
    selectCriterion: {
      label: 'select this criterion',
      group: 'list',
      runsIn: 'page',
      arg: 'string',
    },
    selectExample: {
      label: 'select this example',
      group: 'list',
      runsIn: 'page',
      arg: 'string',
    },
    setHomeFilter: {
      label: 'show this home',
      group: 'filters',
      runsIn: 'page',
      arg: 'string',
    },
    setStateFilter: {
      label: 'show this state',
      group: 'filters',
      runsIn: 'page',
      arg: 'string',
    },
  },
  scopes: {
    criteria: 'In the labels criteria list',
    examples: 'In the labels example list',
    judge: 'In the labels judge view',
    queue: 'In the labels read queue',
    read: 'In the labels read view',
    box: 'In a labels box',
    badReason: 'In the labels bad-example reason pick',
  },
  settings: { strategy: '', layout: 'default' },
  settingControls: {
    strategy: strategyControlKind('labels'),
    layout: 'layout',
  },
  settingInfo: {
    strategy: {
      label: 'Labels plugin',
      description:
        'The plugin whose doc-trial script Labels runs. Automatic picks the only one installed.',
    },
    layout: {
      label: 'Layout',
      description:
        "The Labels layout: a folder name in labels' layouts folder, or default.",
    },
  },
  designDocs: ['docs/features/grader-labels/design.md'],
  themeTokens: {},
});
