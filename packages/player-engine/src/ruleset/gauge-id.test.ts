import { describe, expect, test } from 'vite-plus/test';
import type { RulesetCourseKind } from './course.ts';
import { resolveRuleset, RULESET_IDS, type ResolveRulesetOptions, type RulesetId } from './definitions.ts';
import type { RulesetChartFacts } from './facts.ts';
import { describeGauge } from './gauge-id.ts';
import type { GaugeSpec } from './gauge-tables.ts';
import { resolveGaugeTypes } from './gauge-type.ts';
import { resolvePracticeGaugeTypes } from './practice-gauge.ts';

const notes = { normal: 500, long: { 1: 0, 2: 0, 3: 0, 4: 0 } };
const facts: RulesetChartFacts = {
  sourceFormat: 'bms',
  laneMode: '7 KEY SP',
  lnMode: 1,
  judgeRank: { rank: { value: 2, unit: 'index' } },
  total: { value: 300, unit: 'absolute' },
  notes,
};

/** Every gauge a play under `ruleset` with these options may run on: the one it starts on and auto-shift's. */
function gaugesOf(ruleset: RulesetId, options: ResolveRulesetOptions): readonly GaugeSpec[] {
  const config = resolveRuleset(facts, ruleset, { gaugeAutoShift: 'BEST_CLEAR', ...options });
  return [config.gauge, ...(config.gaugeBank?.specs ?? [])];
}

describe('describeGauge', () => {
  test.each(RULESET_IDS)('tells a survival gauge from a recovery one as %s plays it', (ruleset) => {
    const courses: readonly (RulesetCourseKind | undefined)[] = [undefined, 'grade', 'expert'];
    const played = [
      ...courses.flatMap((kind) =>
        resolveGaugeTypes(ruleset).flatMap((selectedGauge) =>
          gaugesOf(ruleset, { selectedGauge, ...(kind !== undefined ? { course: { kind } } : {}) }),
        ),
      ),
      ...resolvePracticeGaugeTypes(ruleset).flatMap((gauge) =>
        gaugesOf(ruleset, { practice: { gauge, sourceNotes: notes, startGauge: 50 } }),
      ),
    ];
    for (const { id, survival } of played) expect({ id, ...describeGauge(id) }).toMatchObject({ id, survival });
  });

  test.each(RULESET_IDS)('describes a pick as it does the gauge %s plays it on', (ruleset) => {
    for (const selectedGauge of resolveGaugeTypes(ruleset)) {
      const { id } = resolveRuleset(facts, ruleset, { selectedGauge }).gauge;
      expect({ id, ...describeGauge(id) }).toEqual({ id, ...describeGauge(selectedGauge) });
    }
  });

  test('names the nearest gauge of LR2 and of beatoraja', () => {
    expect(describeGauge('EX-HARD')).toEqual({ survival: true, lr2: 'HARD', beatoraja: 'EX-HARD' });
    expect(describeGauge('ASSISTED-EASY')).toEqual({ survival: false, lr2: 'EASY', beatoraja: 'ASSIST-EASY' });
    expect(describeGauge('HAZARD')).toEqual({ survival: true, lr2: 'DEATH', beatoraja: 'HAZARD' });
    expect(describeGauge('GRADE-HAZARD')).toEqual({ survival: true, lr2: 'DEATH', beatoraja: 'EXHARDCLASS' });
  });

  test('knows no other name', () => {
    for (const name of [undefined, '', 'NOPE', 'hard', 'lr2:HARD', 'constructor'])
      expect(describeGauge(name)).toBeUndefined();
  });
});
