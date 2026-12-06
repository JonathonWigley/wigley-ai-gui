import { describe, expect, it } from 'vitest';
import type { Finding, Notice, Question } from '../../contract';
import type { MemoryReview } from '../../memory-review';
import { BUILT_IN_KINDS } from '../kinds/formats';
import { parseRound } from '../round';
import { PREVIEW_ROUND_ARGS, PREVIEW_ROUND_PROBES } from './preview-round';
import { useBuiltInFindingOrigins } from '../../finding-origins.test-support';

useBuiltInFindingOrigins();

describe('PREVIEW_ROUND_ARGS', () => {
  it('parses, and holds every card kind, every notice badge, grouped choices, action reasons and a memory review offering Replace', () => {
    const round = parseRound(BUILT_IN_KINDS, PREVIEW_ROUND_ARGS);
    const findings = round.items.finding as Finding[];
    const notices = round.items.notice as Notice[];
    const memoryReviews = round.items.memory_review as MemoryReview[];

    const groupsAChoiceOutsideFixNow = findings.some((finding) =>
      finding.choices.some((choice) => choice.action !== 'fix_now'),
    );
    const showsAFollowUpReason = findings.some(
      (finding) => finding.actionReasons.follow_up !== undefined,
    );
    const recommendsABareLeaveIt = findings.some(
      (finding) =>
        finding.actionReasons.leave_it !== undefined &&
        finding.recommend === null,
    );
    expect(notices.map((notice) => notice.badge)).toEqual(
      expect.arrayContaining(['Applied', 'Dispatched', 'Decided']),
    );
    expect(findings.map((finding) => finding.origin)).toEqual(
      expect.arrayContaining(['caused', 'design', 'nit']),
    );
    expect(round.items.question.length).toBeGreaterThan(0);
    expect(memoryReviews).toHaveLength(1);
    expect(memoryReviews[0].replacement).not.toBeNull();
    expect(groupsAChoiceOutsideFixNow).toBe(true);
    expect(showsAFollowUpReason).toBe(true);
    expect(recommendsABareLeaveIt).toBe(true);
  });
});

describe('PREVIEW_ROUND_PROBES', () => {
  const FORMAT_KINDS: (Question['kind'] | undefined)[] = ['scope', 'triage'];

  // Catches: a probe card dropped from the sample, or a sample question edited
  // so its probe no longer fits it (a settle audit without `settle_audit`, a
  // format arm without `choice_reasons`).
  it.each([
    {
      probe: 'blind',
      arm: 'blind',
      fits: (question: Question) =>
        question.kind === 'design' && question.settle_audit === undefined,
    },
    {
      probe: 'settle_audit',
      arm: 'blind',
      fits: (question: Question) =>
        question.settle_audit?.would_pick === question.recommend,
    },
    {
      probe: 'format',
      arm: 'reasons_recommended',
      fits: (question: Question) =>
        FORMAT_KINDS.includes(question.kind) &&
        question.choice_reasons !== undefined,
    },
    {
      probe: 'format',
      arm: 'reasons_all',
      fits: (question: Question) =>
        FORMAT_KINDS.includes(question.kind) &&
        question.choice_reasons !== undefined,
    },
  ])(
    'holds a $probe probe in arm $arm on a sample question that fits it',
    ({ probe, arm, fits }) => {
      const questions = parseRound(BUILT_IN_KINDS, PREVIEW_ROUND_ARGS).items
        .question as Question[];

      const drawn = PREVIEW_ROUND_PROBES.find(
        (entry) => entry.probe === probe && entry.arm === arm,
      );

      expect(drawn).toBeDefined();
      expect(fits(questions[drawn?.index ?? -1])).toBe(true);
    },
  );
});
