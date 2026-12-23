import { describe, expect, it } from 'vitest';
import type { WorkflowDecl } from '../../../contracts/contributions';
import {
  SAMPLE_BUILD,
  SAMPLE_PLAN_FORMAT,
  SAMPLE_SPIKE,
  SAMPLE_SOURCE,
  SAMPLE_WORKFLOWS,
  strategyOf,
} from './sample-fixtures.test-support';
import { declaredWorkflows, workflowsReader } from './workflows-reader';

// The Build example's stage indexes the refusal rows name.
const PRIMER = 1;
const INTERVIEW = 3;
const PLAN_READY = 6;
const MAKE = 7;
const REVIEW = 8;

// A section holding the Build example after `change`.
function buildWith(change: (decl: WorkflowDecl) => void): WorkflowDecl[] {
  const decl = structuredClone(SAMPLE_BUILD);
  change(decl);
  return [decl];
}

function stage(decl: WorkflowDecl, index: number) {
  return decl.stages[index];
}

// A section holding the Build example after `change` to `planReady`'s review,
// read as JSON so a row can give a field the wrong type.
function buildReviewWith(
  change: (review: Record<string, unknown>) => void,
): WorkflowDecl[] {
  return buildWith((decl) =>
    change(
      stage(decl, PLAN_READY).review as unknown as Record<string, unknown>,
    ),
  );
}

describe('workflowsReader', () => {
  it('Read_TheSamples_Pass', () => {
    expect(workflowsReader.read(SAMPLE_WORKFLOWS, SAMPLE_SOURCE)).toEqual({
      ok: true,
      value: SAMPLE_WORKFLOWS,
    });
  });

  it.each<{ name: string; section: unknown; reason: string }>([
    {
      name: 'a claim in no skill trigger',
      section: buildWith((decl) => decl.claims.push('wigley:other')),
      reason: '[0].claims[2]: wigley:other is in 0 skill triggers, not one',
    },
    {
      name: 'a claim in two skill triggers',
      section: buildWith((decl) =>
        stage(decl, REVIEW).enter.push({ skill: 'wigley:build' }),
      ),
      reason: '[0].claims[0]: wigley:build is in 2 skill triggers, not one',
    },
    {
      name: 'a group named like a stage',
      section: buildWith((decl) => {
        decl.groups = { ...decl.groups, make: ['make'] };
      }),
      reason: '[0].groups.make: a group is named like a stage',
    },
    {
      name: 'a from naming nothing',
      section: buildWith((decl) => {
        stage(decl, INTERVIEW).enter = [
          { step: 'interview', from: ['nowhere'] },
        ];
      }),
      reason:
        '[0].stages[3].enter[0].from: nowhere is neither a stage nor a group',
    },
    {
      name: 'an auto naming an openPlan action',
      section: buildWith((decl) => {
        stage(decl, PLAN_READY).auto = 'openPlan';
      }),
      reason:
        '[0].stages[6].auto: openPlan is not a send, clearAndSend, launch, event action',
    },
    {
      name: 'reopens without finishes',
      section: buildWith((decl) => {
        stage(decl, MAKE).reopens = true;
      }),
      reason: '[0].stages[7].reopens: only a stage that finishes reopens',
    },
    {
      name: 'a send with no text',
      section: buildWith((decl) => {
        delete decl.actions?.retro?.text;
      }),
      reason: '[0].actions.retro.text: not a non-empty string',
    },
    {
      name: 'an unknown template variable',
      section: buildWith((decl) => {
        stage(decl, MAKE).progress = ' {plan.done}';
      }),
      reason: '[0].stages[7].progress: {plan.done} is not a template variable',
    },
    {
      name: '{plan} outside an action text',
      section: buildWith((decl) => {
        stage(decl, MAKE).detail = ['{plan}'];
      }),
      reason:
        "[0].stages[7].detail[0]: {plan} is only for an action's text or a review's subject",
    },
    {
      name: '{plan.file} in a stage progress',
      section: buildWith((decl) => {
        stage(decl, MAKE).progress = ' {plan.file}';
      }),
      reason:
        "[0].stages[7].progress: {plan.file} is only for a review's subject",
    },
    {
      name: '{plan.file} in an action text',
      section: buildWith((decl) => {
        const clearAndMake = decl.actions?.clearAndMake;
        if (clearAndMake !== undefined) {
          clearAndMake.text = '/wigley:build {plan.file}';
        }
      }),
      reason:
        "[0].actions.clearAndMake.text: {plan.file} is only for a review's subject",
    },
    {
      name: 'a review not an object',
      section: buildWith((decl) => {
        (stage(decl, PLAN_READY) as { review?: unknown }).review = 'held';
      }),
      reason: '[0].stages[6].review: not an object',
    },
    {
      name: 'a review with no heldActivity',
      section: buildReviewWith((review) => {
        delete review.heldActivity;
      }),
      reason: '[0].stages[6].review.heldActivity: not an object',
    },
    {
      name: 'a heldActivity of a bad tone',
      section: buildReviewWith((review) => {
        review.heldActivity = { word: 'plan approval', tone: 'loud' };
      }),
      reason:
        '[0].stages[6].review.heldActivity.tone: not one of idle, running, success, warning, attention, error',
    },
    {
      name: 'a review with no revisingWord',
      section: buildReviewWith((review) => {
        delete review.revisingWord;
      }),
      reason: '[0].stages[6].review.revisingWord: not a non-empty string',
    },
    {
      name: 'an empty revisingWord',
      section: buildReviewWith((review) => {
        review.revisingWord = '';
      }),
      reason: '[0].stages[6].review.revisingWord: not a non-empty string',
    },
    {
      name: 'a subject not a string',
      section: buildReviewWith((review) => {
        review.subject = 7;
      }),
      reason: '[0].stages[6].review.subject: not a string',
    },
    {
      name: 'a subject naming an unknown variable',
      section: buildReviewWith((review) => {
        review.subject = '{nope}';
      }),
      reason: '[0].stages[6].review.subject: {nope} is not a template variable',
    },
    {
      name: 'an empty approve',
      section: buildReviewWith((review) => {
        review.approve = [];
      }),
      reason:
        '[0].stages[6].review.approve: not a non-empty array of action ids',
    },
    {
      name: 'an approve id naming no action',
      section: buildReviewWith((review) => {
        review.approve = ['nope'];
      }),
      reason: '[0].stages[6].review.approve: nope is not an action',
    },
    {
      name: "an approve id outside the stage's actions",
      section: buildReviewWith((review) => {
        review.approve = ['resumeMake'];
      }),
      reason:
        "[0].stages[6].review.approve: resumeMake is not one of the stage's actions",
    },
    {
      name: 'an approve id of an openPlan action',
      section: buildReviewWith((review) => {
        review.approve = ['openPlan'];
      }),
      reason:
        '[0].stages[6].review.approve: openPlan is not a send, clearAndSend, launch, event action',
    },
    ...[-1, 1.5, '2'].map((sendBacks) => ({
      name: `sendBacks ${JSON.stringify(sendBacks)}`,
      section: buildReviewWith((review) => {
        review.sendBacks = sendBacks;
      }),
      reason:
        '[0].stages[6].review.sendBacks: not a whole number of at least 0',
    })),
    {
      name: 'an id with -',
      section: buildWith((decl) => {
        decl.id = 'build-plan';
      }),
      reason: '[0].id: not a letter followed by letters and digits',
    },
    {
      name: 'an action id with -',
      section: buildWith((decl) => {
        decl.actions = {
          ...decl.actions,
          'clear-all': { kind: 'send', label: 'Clear', text: '/clear' },
        };
      }),
      reason:
        '[0].actions.clear-all: the id is not a letter followed by letters and digits',
    },
    {
      name: 'order 1000',
      section: buildWith((decl) => {
        decl.order = 1000;
      }),
      reason: '[0].order: not a number below 1000',
    },
    {
      name: 'a flagsUnclaimedWork not true',
      section: buildWith((decl) => {
        (decl as { flagsUnclaimedWork?: unknown }).flagsUnclaimedWork = false;
      }),
      reason: '[0].flagsUnclaimedWork: not true',
    },
    {
      name: "a claimed skill's from without the stage a claim lands on",
      section: buildWith((decl) => {
        stage(decl, PRIMER).enter = [
          {
            skill: 'wigley:feature-primer',
            from: ['idle', 'closed', 'done', 'answered'],
          },
        ];
      }),
      reason:
        '[0].stages[1].enter[0]: the claimed skill wigley:feature-primer takes a from only when it lists where a claim lands and each finishing stage, and it leaves out primer',
    },
    {
      name: "a claimed skill's from without a finishing stage",
      section: buildWith((decl) => {
        stage(decl, PRIMER).enter = [
          {
            skill: 'wigley:feature-primer',
            from: ['primer', 'idle', 'done', 'answered'],
          },
        ];
      }),
      reason:
        '[0].stages[1].enter[0]: the claimed skill wigley:feature-primer takes a from only when it lists where a claim lands and each finishing stage, and it leaves out closed',
    },
    {
      name: "a claimed skill's trigger with when",
      section: buildWith((decl) => {
        stage(decl, PRIMER).enter = [
          { skill: 'wigley:feature-primer', when: ['idle'] },
        ];
      }),
      reason:
        '[0].stages[1].enter[0]: the claimed skill wigley:feature-primer takes no when',
    },
    ...[
      { name: 'a not of an unknown name', when: { not: 'nope' } },
      { name: 'a not with a second key', when: { not: 'idle', x: 1 } },
      { name: 'a not of a number', when: { not: 1 } },
    ].map(({ name, when }) => ({
      name,
      section: buildWith((decl) => {
        stage(decl, MAKE).enter[1] = {
          event: 'turnEnded',
          from: ['planning'],
          when: [when as never],
        };
      }),
      reason: '[0].stages[7].enter[1].when[0]: not a predicate',
    })),
    {
      name: 'a tool trigger with a step',
      section: buildWith((decl) => {
        stage(decl, INTERVIEW).enter.push({
          tool: 'ask_round',
          step: 'interview',
        } as never);
      }),
      reason:
        '[0].stages[3].enter[2]: not exactly one of skill, step, event and tool',
    },
    {
      name: 'a tool trigger with clearsPlan',
      section: buildWith((decl) => {
        stage(decl, INTERVIEW).enter.push({
          tool: 'ask_round',
          clearsPlan: true,
        } as never);
      }),
      reason:
        '[0].stages[3].enter[2].clearsPlan: a tool trigger takes no clearsPlan',
    },
    {
      name: 'an empty key',
      section: buildWith((decl) => {
        const retro = decl.actions?.retro;
        if (retro !== undefined) {
          retro.key = '';
        }
      }),
      reason: '[0].actions.retro.key: not a non-empty string',
    },
    {
      name: 'an id declared twice',
      section: [SAMPLE_SPIKE, SAMPLE_SPIKE],
      reason: '[1].id: spike is already declared at [0]',
    },
    {
      name: 'a section that is not an array',
      section: SAMPLE_SPIKE,
      reason: 'not an array of workflow declarations',
    },
  ])('Read_$name_IsRefusedWithItsPath', ({ section, reason }) => {
    expect(workflowsReader.read(section, SAMPLE_SOURCE)).toEqual({
      ok: false,
      reasons: [reason],
    });
  });

  it.each<{ name: string; section: WorkflowDecl[] }>([
    {
      name: 'a review subject of {plan}',
      section: buildReviewWith((review) => {
        review.subject = '{plan}';
      }),
    },
    {
      name: 'a review with sendBacks 0',
      section: buildReviewWith((review) => {
        review.sendBacks = 0;
      }),
    },
    {
      name: 'a review with no subject',
      section: buildReviewWith((review) => {
        delete review.subject;
      }),
    },
    {
      name: 'planStarted and a not of a counterRose in when',
      section: buildWith((decl) => {
        stage(decl, MAKE).enter[1] = {
          event: 'turnEnded',
          from: ['planning'],
          when: ['planStarted', { not: { counterRose: 'r' } }],
        };
      }),
    },
    {
      name: 'a tool trigger',
      section: buildWith((decl) => {
        stage(decl, MAKE).enter.push({ tool: 'ask_round', from: ['review'] });
      }),
    },
    {
      name: "a claimed skill's from listing the stage a claim lands on and each finishing stage",
      section: buildWith((decl) => {
        stage(decl, PRIMER).enter = [
          {
            skill: 'wigley:feature-primer',
            from: ['primer', 'closed', 'done', 'answered'],
          },
        ];
      }),
    },
    {
      name: "a claimed skill's from naming a group holding those stages",
      section: buildWith((decl) => {
        decl.groups = {
          ...decl.groups,
          start: ['primer', 'closed', 'done', 'answered'],
        };
        stage(decl, PRIMER).enter = [
          { skill: 'wigley:feature-primer', from: ['start'] },
        ];
      }),
    },
  ])('Read_$name_Passes', ({ section }) => {
    expect(workflowsReader.read(section, SAMPLE_SOURCE)).toEqual({
      ok: true,
      value: section,
    });
  });
});

describe('declaredWorkflows', () => {
  it('DeclaredWorkflows_QualifiesJoinsPlanFormatAndLeavesOutOff', () => {
    const declared = declaredWorkflows(
      [
        strategyOf('wigley', [SAMPLE_SPIKE, SAMPLE_BUILD]),
        strategyOf('acme', [SAMPLE_SPIKE]),
      ],
      [strategyOf('wigley', SAMPLE_PLAN_FORMAT)],
      ['wigley:spike'],
    );

    expect(declared).toEqual([
      {
        id: 'wigley:build',
        pluginName: 'wigley',
        decl: SAMPLE_BUILD,
        planFormat: SAMPLE_PLAN_FORMAT,
      },
      {
        id: 'acme:spike',
        pluginName: 'acme',
        decl: SAMPLE_SPIKE,
        planFormat: null,
      },
    ]);
  });
});
