import { createReplayRules } from './rules.ts';
import type { ReplayNonstopRun } from './nonstop.ts';
import { describe, expect, test } from 'vite-plus/test';
import type { RulesetId } from '../ruleset/definitions.ts';
import type { ReplayCourseStageEntry } from './course.ts';
import { resolveCoursePlayedRuleset } from './course-ruleset.ts';

const played = (ruleset: RulesetId) =>
  ({ played: true, replay: { play: { rules: createReplayRules(ruleset) } } }) as unknown as ReplayCourseStageEntry;
const unreached = { played: false, facts: {} } as unknown as ReplayCourseStageEntry;

describe('resolveCoursePlayedRuleset', () => {
  test('is the ruleset every played stage shares', () => {
    expect(resolveCoursePlayedRuleset({ stages: [played('lr2'), played('lr2'), unreached] })).toBe('lr2');
    expect(resolveCoursePlayedRuleset({ stages: [played('beatoraja'), played('beatoraja')] })).toBe('beatoraja');
  });

  test('is undefined when the stages were judged under different rulesets', () => {
    expect(resolveCoursePlayedRuleset({ stages: [played('lr2'), played('beatoraja')] })).toBeUndefined();
  });

  test('is the ruleset of a NONSTOP run’s stitched play', () => {
    const nonstop = { replay: { play: { rules: createReplayRules('dx') } } } as unknown as ReplayNonstopRun;
    expect(resolveCoursePlayedRuleset({ nonstop })).toBe('dx');
  });
});
