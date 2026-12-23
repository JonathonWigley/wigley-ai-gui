// The self-test script of the sample Spike workflow. It adds the sample
// declaration through the self-test hooks as it first opens, since the self-test
// home has no installed agent plugin, then runs the level script. Each group
// name starts with the workflow's label, so the workflow plugin's scripts keep
// their group names apart.

import type { Disposable } from '../../../contracts/disposable';
import type { SelfTestGroup, SelfTestScript } from '../../../contracts/plugin';
import { sampleQualified } from '../../../shared/sample-plugin';
import { sampleDeclared } from '../declared/sample-workflows';
import {
  CHECKLIST_SEND,
  type LevelSelfTestDeps,
  levelLines,
  levelSelfTestScript,
  reportSend,
  sendKeys,
} from './level-selftest-script';

const SPIKE_PROJECT_NAME = 'sample-spike-selftest';
const SPIKE_SEND = `/${sampleQualified('spike')}`;
const spike = levelLines(SPIKE_PROJECT_NAME);

const SENDS_AFTER_LAUNCH: readonly string[] = [
  SPIKE_SEND,
  reportSend('done'),
  SPIKE_SEND,
  reportSend('make'),
  CHECKLIST_SEND,
  reportSend('review'),
  reportSend('make'),
  reportSend('review'),
  reportSend('close'),
  reportSend('done'),
];

const GROUPS: SelfTestGroup[] = [
  {
    name: 'Spike: answer only',
    why: 'A session that only answers goes from Interview straight to done, with the X badge and the trail, and the No workflow tag leaves on the claim.',
    steps: [
      {
        width: 1200,
        keys: sendKeys(SPIKE_SEND),
        expect: spike.line('shows interview'),
        alsoExpect: [
          spike.anchored('level X'),
          spike.anchored('trail Interview › Make › Review › Close'),
        ],
        screenshot: 'spike-interview',
      },
      {
        keys: sendKeys(reportSend('done')),
        expect: spike.line('shows done'),
        screenshot: 'spike-answer-done',
      },
    ],
  },
  {
    name: 'Spike: full run',
    why: 'Reports move the trail through each step, the checklist draws with its count, a second Spike ask starts at Interview, and a make reported after review moves the trail back to Make. The key turns headless on and off, and the strip chip and row tag show it.',
    steps: [
      {
        keys: sendKeys(SPIKE_SEND),
        expect: spike.line('shows interview'),
      },
      {
        keys: sendKeys(reportSend('make')),
        expect: spike.line('shows build'),
      },
      {
        keys: sendKeys(CHECKLIST_SEND),
        expect: spike.line('progress 1/3'),
        screenshot: 'spike-build-checklist',
      },
      {
        keys: [' ', 'w', 'h'],
        expect: spike.line('headless on'),
        screenshot: 'spike-headless-chip-on',
      },
      { keys: [' ', 'w', 'h'], expect: spike.line('headless off') },
      {
        keys: sendKeys(reportSend('review')),
        expect: spike.line('shows check'),
      },
      {
        keys: sendKeys(reportSend('make')),
        expect: spike.line('shows build'),
        screenshot: 'spike-build-again',
      },
      {
        keys: sendKeys(reportSend('review')),
        expect: spike.line('shows check'),
      },
      {
        keys: sendKeys(reportSend('close')),
        expect: spike.line('shows land'),
      },
      {
        width: 'start',
        keys: sendKeys(reportSend('done')),
        expect: spike.line('shows done'),
        screenshot: 'spike-done',
      },
    ],
  },
];

// The Spike level script, whose first open adds the sample for the rest of the
// app's run.
export function sampleSpikeSelfTestScript(
  deps: LevelSelfTestDeps,
): SelfTestScript {
  const script = levelSelfTestScript(deps, {
    projectName: SPIKE_PROJECT_NAME,
    groups: GROUPS,
    sendsAfterLaunch: SENDS_AFTER_LAUNCH,
  });
  let added: Disposable | null = null;
  return {
    ...script,
    open(run) {
      added ??= deps.hooks.addDeclared(sampleDeclared('spike'));
      return script.open(run);
    },
  };
}
