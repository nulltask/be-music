import { expect, test } from 'vite-plus/test';
import { resolveRuleset } from './definitions.ts';
import type { RulesetChartFacts } from './facts.ts';
import {
  BEATORAJA_PRACTICE_GAUGE_TYPES,
  LR2_PRACTICE_GAUGE_TYPES,
  PRACTICE_GAUGE_TYPES,
  isPracticeGaugePick,
  isPracticeGaugeType,
  practiceReadsJudgeRank,
  practiceReadsTotal,
  qualifyPracticeGaugePick,
  resolveDefaultPracticeGauge,
  resolvePracticeGaugeTypes,
  splitPracticeGaugePick,
} from './practice-gauge.ts';

test('PRACTICE lists the judge ruleset’s own gauges', () => {
  expect(resolvePracticeGaugeTypes('beatoraja')).toBe(BEATORAJA_PRACTICE_GAUGE_TYPES);
  expect(resolvePracticeGaugeTypes('lr2')).toEqual([
    'GROOVE',
    'HARD',
    'DEATH',
    'EASY',
    'P-ATTACK',
    'G-ATTACK',
    'DEATH-CORRECTED',
  ]);
  expect(resolvePracticeGaugeTypes('lr2')).toBe(LR2_PRACTICE_GAUGE_TYPES);
  expect(resolvePracticeGaugeTypes('dx')).toEqual(['ASSISTED-EASY', 'EASY', 'NORMAL', 'HARD', 'EX-HARD']);
});

test('every ruleset’s gauges are a valid stored PRACTICE gauge, each once', () => {
  expect(new Set(PRACTICE_GAUGE_TYPES).size).toBe(PRACTICE_GAUGE_TYPES.length);
  for (const ruleset of ['lr2', 'beatoraja', 'dx', 'plugout'] as const)
    for (const gauge of resolvePracticeGaugeTypes(ruleset)) {
      expect(PRACTICE_GAUGE_TYPES).toContain(gauge);
      expect(isPracticeGaugeType(gauge, ruleset)).toBe(true);
    }
  expect(isPracticeGaugeType('HAZARD')).toBe(true);
  expect(isPracticeGaugeType('HAZARD', 'lr2')).toBe(false);
  expect(isPracticeGaugeType('GROOVE', 'beatoraja')).toBe(false);
  expect(isPracticeGaugeType('hard')).toBe(false);
  expect(isPracticeGaugeType(3)).toBe(false);
});

test('each ruleset starts PRACTICE on its default recovery gauge', () => {
  expect(resolveDefaultPracticeGauge('lr2')).toBe('GROOVE');
  expect(resolveDefaultPracticeGauge('beatoraja')).toBe('NORMAL');
  expect(resolveDefaultPracticeGauge('dx')).toBe('NORMAL');
  for (const ruleset of ['lr2', 'beatoraja', 'dx', 'plugout'] as const)
    expect(isPracticeGaugeType(resolveDefaultPracticeGauge(ruleset), ruleset)).toBe(true);
});

test('JUDGERANK takes effect under LR2 and beatoraja, TOTAL except under AC rules', () => {
  const chart: RulesetChartFacts = {
    sourceFormat: 'bms',
    laneMode: '7 KEY SP',
    lnMode: 1,
    total: { value: 200, unit: 'absolute' },
    judgeRank: { rank: { value: 2, unit: 'index' } },
    notes: { normal: 100, long: { 1: 0, 2: 0, 3: 0, 4: 0 } },
  };
  for (const [ruleset, readsJudgeRank, readsTotal] of [
    ['lr2', true, true],
    ['beatoraja', true, true],
    ['dx', false, false],
    ['plugout', false, true],
  ] as const) {
    expect(practiceReadsJudgeRank(ruleset)).toBe(readsJudgeRank);
    expect(practiceReadsTotal(ruleset)).toBe(readsTotal);
    // What the rule says is what the ruleset does with the setting.
    const practise = (settings: { judgeRank?: number; total?: number }) =>
      resolveRuleset(chart, ruleset, {
        practice: {
          sourceNotes: chart.notes,
          startGauge: 20,
          gauge: resolveDefaultPracticeGauge(ruleset),
          ...settings,
        },
      });
    const plain = practise({});
    expect(JSON.stringify(practise({ judgeRank: 25 }).windows) !== JSON.stringify(plain.windows)).toBe(readsJudgeRank);
    expect(JSON.stringify(practise({ total: 900 }).gauge) !== JSON.stringify(plain.gauge)).toBe(readsTotal);
  }
});

test('a PRACTICE gauge pick names a bare gauge or another source’s, qualified with it (ADR 0019)', () => {
  expect(splitPracticeGaugePick('GROOVE')).toEqual({ source: undefined, type: 'GROOVE' });
  expect(splitPracticeGaugePick('beatoraja:ASSIST-EASY')).toEqual({ source: 'beatoraja', type: 'ASSIST-EASY' });
  expect(splitPracticeGaugePick('dx:ASSISTED-EASY')).toEqual({ source: 'dx', type: 'ASSISTED-EASY' });
  // A source's pick is on that source's own list, never a lookalike of another's.
  expect(splitPracticeGaugePick('lr2:ASSIST-EASY')).toBeUndefined();
  expect(splitPracticeGaugePick('beatoraja:GROOVE')).toBeUndefined();
  expect(splitPracticeGaugePick('unknown:HARD')).toBeUndefined();
  expect(splitPracticeGaugePick(3)).toBeUndefined();
  // A bare pick is the judge ruleset's own when one is given; a qualified one stands under every ruleset.
  expect(isPracticeGaugePick('beatoraja:ASSIST-EASY', 'lr2')).toBe(true);
  expect(isPracticeGaugePick('ASSIST-EASY', 'lr2')).toBe(false);
  expect(isPracticeGaugePick('ASSIST-EASY')).toBe(true);
  expect(isPracticeGaugePick('lr2:EX-HARD')).toBe(false);
  expect(qualifyPracticeGaugePick('beatoraja', 'ASSIST-EASY')).toBe('beatoraja:ASSIST-EASY');
});
