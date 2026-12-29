import type { ReplayNonstopRun } from './nonstop.ts';
import { describe, expect, test } from 'vite-plus/test';
import type { RulesetId } from '../ruleset/definitions.ts';
import type { ReplayCourseStageEntry } from './course.ts';
import { resolveCoursePlayedRuleset } from './course-ruleset.ts';

const played = (judgeRuleset?: RulesetId) =>
  ({
    played: true,
    replay: { play: judgeRuleset === undefined ? {} : { judgeRuleset } },
  }) as unknown as ReplayCourseStageEntry;
const unreached = { played: false, facts: {} } as unknown as ReplayCourseStageEntry;

describe('resolveCoursePlayedRuleset', () => {
  test('is the ruleset every played stage shares, LR2 when a stage names none', () => {
    expect(resolveCoursePlayedRuleset({ stages: [played(), played('lr2'), unreached] })).toBe('lr2');
    expect(resolveCoursePlayedRuleset({ stages: [played('beatoraja'), played('beatoraja')] })).toBe('beatoraja');
  });

  test('is undefined when the stages were judged under different rulesets', () => {
    expect(resolveCoursePlayedRuleset({ stages: [played(), played('beatoraja')] })).toBeUndefined();
  });

  test('is the ruleset of a NONSTOP run’s stitched play', () => {
    const nonstop = { replay: { play: { judgeRuleset: 'dx' } } } as unknown as ReplayNonstopRun;
    expect(resolveCoursePlayedRuleset({ nonstop })).toBe('dx');
    const unnamed = { replay: { play: {} } } as unknown as ReplayNonstopRun;
    expect(resolveCoursePlayedRuleset({ nonstop: unnamed })).toBe('lr2');
  });
});
